using System.Globalization;
using System.Net;
using System.Text.Json;

namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>The source cannot be reached right now: the file waits, nothing is guessed.</summary>
public sealed class SourceUnavailableException : Exception
{
    /// <summary>Initializes a new instance of the <see cref="SourceUnavailableException"/> class.</summary>
    public SourceUnavailableException(string message)
        : base(message)
    {
    }
}

/// <summary>A source of title data, so that one that stops working can be replaced.</summary>
public interface IMetadataSource
{
    /// <summary>Possible titles for a search text; artist may be empty.</summary>
    Task<IReadOnlyList<Wanted>> Search(string artist, string title, CancellationToken token);

    /// <summary>Fills album, numbers, date, album artist and ISRC of a search hit.</summary>
    Task<Wanted> Details(Wanted hit, CancellationToken token);
}

/// <summary>api.deezer.com without a key: at most 5 requests per second for the whole server, cached.</summary>
public sealed class Deezer : IMetadataSource
{
    private const int PerSecond = 5;
    private const int CacheMax = 2000;

    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static readonly Queue<DateTime> Sent = new();

    private readonly HttpClient _http;
    private readonly TimeSpan _quotaWait;
    private readonly Dictionary<string, string> _cache = new();
    private readonly Dictionary<string, (long Track, long Album)> _ids = new();

    /// <summary>Initializes a new instance of the <see cref="Deezer"/> class.</summary>
    public Deezer(HttpClient http, TimeSpan? quotaWait = null)
    {
        _http = http;
        _quotaWait = quotaWait ?? TimeSpan.FromSeconds(5);
    }

    private static async Task Throttle(CancellationToken token)
    {
        await Gate.WaitAsync(token).ConfigureAwait(false);
        try
        {
            while (Sent.Count >= PerSecond)
            {
                var wait = Sent.Peek() + TimeSpan.FromSeconds(1.05) - DateTime.UtcNow;
                if (wait > TimeSpan.Zero)
                {
                    await Task.Delay(wait, token).ConfigureAwait(false);
                }

                Sent.Dequeue();
            }

            Sent.Enqueue(DateTime.UtcNow);
        }
        finally
        {
            Gate.Release();
        }
    }

    private async Task<JsonDocument> Get(string path, CancellationToken token)
    {
        lock (_cache)
        {
            if (_cache.TryGetValue(path, out var hit))
            {
                return JsonDocument.Parse(hit);
            }
        }

        for (var attempt = 0; attempt < 4; attempt++)
        {
            await Throttle(token).ConfigureAwait(false);
            string body;
            try
            {
                using var res = await _http.GetAsync("https://api.deezer.com/" + path, token).ConfigureAwait(false);
                if (res.StatusCode == HttpStatusCode.TooManyRequests)
                {
                    await Task.Delay(_quotaWait, token).ConfigureAwait(false);
                    continue;
                }

                if (!res.IsSuccessStatusCode)
                {
                    throw new SourceUnavailableException("Deezer: HTTP " + (int)res.StatusCode);
                }

                body = await res.Content.ReadAsStringAsync(token).ConfigureAwait(false);
            }
            catch (HttpRequestException ex)
            {
                throw new SourceUnavailableException("Deezer: " + ex.Message);
            }
            catch (TaskCanceledException) when (!token.IsCancellationRequested)
            {
                throw new SourceUnavailableException("Deezer: timeout");
            }

            JsonDocument doc;
            try
            {
                doc = JsonDocument.Parse(body);
            }
            catch (JsonException)
            {
                throw new SourceUnavailableException("Deezer: unreadable answer");
            }

            if (doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("error", out var error) && error.ValueKind == JsonValueKind.Object)
            {
                var quota = error.TryGetProperty("code", out var c) && c.ValueKind == JsonValueKind.Number && c.GetInt32() == 4;
                doc.Dispose();
                if (!quota)
                {
                    return JsonDocument.Parse("{}");   // e.g. "no data" for an unknown id
                }

                await Task.Delay(_quotaWait, token).ConfigureAwait(false);
                continue;
            }

            lock (_cache)
            {
                if (_cache.Count >= CacheMax)
                {
                    _cache.Clear();
                }

                _cache[path] = body;
            }

            return doc;
        }

        throw new SourceUnavailableException("Deezer: quota");
    }

    private static string Str(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? string.Empty : string.Empty;

    private static long Int(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var n) ? n : 0;

    private static JsonElement Obj(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) ? v : default;

    /// <inheritdoc />
    public async Task<IReadOnlyList<Wanted>> Search(string artist, string title, CancellationToken token)
    {
        static string Quote(string s) => "\"" + s.Replace('"', ' ') + "\"";
        var query = artist.Length > 0 ? "artist:" + Quote(artist) + " track:" + Quote(title) : title;
        var list = await Hits(query, token).ConfigureAwait(false);
        // the strict form finds nothing for small spelling differences
        return list.Count == 0 && artist.Length > 0 ? await Hits(artist + " " + title, token).ConfigureAwait(false) : list;
    }

    private async Task<List<Wanted>> Hits(string query, CancellationToken token)
    {
        using var doc = await Get("search?limit=25&q=" + Uri.EscapeDataString(query), token).ConfigureAwait(false);
        var list = new List<Wanted>();
        if (!doc.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Array)
        {
            return list;
        }

        foreach (var e in data.EnumerateArray())
        {
            var album = Obj(e, "album");
            var w = new Wanted
            {
                Title = Str(e, "title"), Artist = Str(Obj(e, "artist"), "name"), Album = Str(album, "title"),
                Seconds = Int(e, "duration"), Cover = Str(album, "cover_xl"), Source = "deezer",
            };
            if (w.Title.Length == 0)
            {
                continue;
            }

            lock (_ids)
            {
                _ids[Key(w)] = (Int(e, "id"), Int(album, "id"));
            }

            list.Add(w);
        }

        return list;
    }

    private static string Key(Wanted w) => string.Join('\n', w.Title, w.Artist, w.Album, w.Seconds.ToString(CultureInfo.InvariantCulture));

    /// <inheritdoc />
    public async Task<Wanted> Details(Wanted hit, CancellationToken token)
    {
        (long Track, long Album) id;
        lock (_ids)
        {
            if (!_ids.TryGetValue(Key(hit), out id))
            {
                return hit;
            }
        }

        using var track = await Get("track/" + id.Track.ToString(CultureInfo.InvariantCulture), token).ConfigureAwait(false);
        using var album = await Get("album/" + id.Album.ToString(CultureInfo.InvariantCulture), token).ConfigureAwait(false);
        var t = track.RootElement;
        var a = album.RootElement;
        var artists = new List<string>();
        var contributors = Obj(t, "contributors");
        if (contributors.ValueKind == JsonValueKind.Array)
        {
            artists.AddRange(contributors.EnumerateArray().Select(c => Str(c, "name")).Where(n => n.Length > 0).Distinct());
        }

        var date = Str(a, "release_date");
        return hit with
        {
            Artist = artists.Count > 0 ? string.Join(", ", artists) : hit.Artist,
            AlbumArtist = Str(Obj(a, "artist"), "name"),
            Track = (int)Int(t, "track_position"),
            Disc = (int)Int(t, "disk_number"),
            Date = date.Length > 0 ? date : Str(t, "release_date"),
            Isrc = Str(t, "isrc"),
            Cover = Str(a, "cover_xl") is { Length: > 0 } cover ? cover : hit.Cover,
        };
    }
}
