using System.Text.Json;

namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>One title as a source (Spotify link, imported playlist, Deezer or the user) describes it.</summary>
public sealed record Wanted
{
    /// <summary>Gets the title.</summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>Gets the artists of the title, separated by ", ".</summary>
    public string Artist { get; init; } = string.Empty;

    /// <summary>Gets the album, empty if unknown.</summary>
    public string Album { get; init; } = string.Empty;

    /// <summary>Gets the album artist, empty if unknown.</summary>
    public string AlbumArtist { get; init; } = string.Empty;

    /// <summary>Gets the track number; 0 if unknown (a playlist position is never a track number).</summary>
    public int Track { get; init; }

    /// <summary>Gets the disc number; 0 if unknown.</summary>
    public int Disc { get; init; }

    /// <summary>Gets the release date (yyyy, yyyy-MM or yyyy-MM-dd).</summary>
    public string Date { get; init; } = string.Empty;

    /// <summary>Gets the length in seconds; 0 if unknown.</summary>
    public double Seconds { get; init; }

    /// <summary>Gets the address of the cover picture.</summary>
    public string Cover { get; init; } = string.Empty;

    /// <summary>Gets the Spotify id of the title.</summary>
    public string SpotifyId { get; init; } = string.Empty;

    /// <summary>Gets the ISRC.</summary>
    public string Isrc { get; init; } = string.Empty;

    /// <summary>Gets where the data comes from: spotify, playlist, deezer or manual.</summary>
    public string Source { get; init; } = string.Empty;
}

/// <summary>What is known about a file before matching.</summary>
/// <param name="Stem">File name without extension, as the user named it.</param>
/// <param name="TagTitle">Title tag.</param>
/// <param name="TagArtist">Artist tag.</param>
/// <param name="Seconds">Measured length.</param>
public sealed record FileHints(string Stem, string TagTitle, string TagArtist, double Seconds);

/// <summary>Result of the matching of one file.</summary>
/// <param name="Sure">The title that may be applied without asking, or null.</param>
/// <param name="Candidates">Possible titles, best first.</param>
public sealed record Match(Wanted? Sure, IReadOnlyList<Wanted> Candidates);

/// <summary>One entry of a Spotify link as the browser read it.</summary>
public sealed record LinkTrack(string? Title, string? Artist, double Seconds, string? Id, string? Album, string? Cover, string? Date);

/// <summary>A Spotify link: track, album or playlist.</summary>
public sealed record LinkList(string? Kind, string? Name, string? Artist, string? Cover, string? Date, IReadOnlyList<LinkTrack>? Tracks)
{
    private const int MaxTracks = 3000;

    private static string Cut(string? s) => s is null ? string.Empty : s.Length > 300 ? s[..300] : s.Trim();

    /// <summary>The titles of one stored playlist source that have no file in the library yet (empty when unreadable).</summary>
    public static IReadOnlyList<Wanted> Missing(string json)
    {
        var list = new List<Wanted>();
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("tracks", out var tracks) || tracks.ValueKind != JsonValueKind.Array)
            {
                return list;
            }

            foreach (var t in tracks.EnumerateArray())
            {
                string Get(string name) => t.ValueKind == JsonValueKind.Object && t.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? Cut(v.GetString()) : string.Empty;
                if (Get("id").Length > 0 || Get("t").Length == 0)
                {
                    continue;
                }

                var seconds = t.TryGetProperty("d", out var d) && d.ValueKind == JsonValueKind.Number ? d.GetDouble() : 0;
                list.Add(new Wanted { Title = Get("t"), Artist = Get("a"), Album = Get("al"), Seconds = seconds, SpotifyId = Get("u").Split(':', '/')[^1], Source = "playlist" });
            }
        }
        catch (JsonException)
        {
            // an unreadable source offers no titles
        }

        return list;
    }

    /// <summary>
    /// The titles of the link. Only an album gives album, album artist and track numbers: the position in a playlist is
    /// never a track number.
    /// </summary>
    public IEnumerable<Wanted> ToWanted()
    {
        var album = Kind == "album";
        return (Tracks ?? Array.Empty<LinkTrack>()).Take(MaxTracks).Select((t, i) => new Wanted
        {
            Title = Cut(t.Title),
            Artist = Cut(t.Artist),
            Album = album ? Cut(Name) : Cut(t.Album),
            AlbumArtist = album ? Cut(Artist) : string.Empty,
            Track = album ? i + 1 : 0,
            Date = Cut(t.Date) is { Length: > 0 } date ? date : album ? Cut(Date) : string.Empty,
            Seconds = t.Seconds,
            Cover = album ? Cut(Cover) : Cut(t.Cover),
            SpotifyId = Cut(t.Id),
            Source = "spotify",
        }).Where(w => w.Title.Length > 0);
    }
}
