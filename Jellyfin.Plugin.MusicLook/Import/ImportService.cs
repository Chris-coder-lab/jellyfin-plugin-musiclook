using Jellyfin.Data.Enums;
using Jellyfin.Plugin.MusicLook.Api;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Audio;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.MediaEncoding;
using MediaBrowser.Controller.Playlists;
using MediaBrowser.Model.Playlists;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>Runs the import queue: one file after the other.</summary>
public sealed class ImportService : BackgroundService
{
    private const int MaxCover = 10 * 1024 * 1024;

    private readonly ImportEngine _engine;
    private readonly ILibraryManager _library;
    private readonly IPlaylistManager _playlists;
    private readonly ILogger<ImportService> _logger;
    private readonly IServerApplicationHost _server;
    private bool _imported;

    /// <summary>Initializes a new instance of the <see cref="ImportService"/> class.</summary>
    public ImportService(ImportEngine engine, ILibraryManager library, IPlaylistManager playlists, ILogger<ImportService> logger, IServerApplicationHost server)
    {
        _server = server;
        _engine = engine;
        _library = library;
        _playlists = playlists;
        _logger = logger;
        engine.Imported += () => _imported = true;
    }

    private static bool IsCoverHost(Uri u) =>
        u.Scheme == Uri.UriSchemeHttps && new[] { "scdn.co", "spotifycdn.com", "dzcdn.net" }.Any(h => u.Host == h || u.Host.EndsWith("." + h, StringComparison.OrdinalIgnoreCase));

    private static HttpClient NewClient()
    {
        var http = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, PooledConnectionLifetime = TimeSpan.FromMinutes(5) })
        {
            Timeout = TimeSpan.FromSeconds(20),
            MaxResponseContentBufferSize = MaxCover,
        };
        // says who asks; no e-mail address and no disguise
        http.DefaultRequestHeaders.UserAgent.ParseAdd("MusicLook/" + typeof(Plugin).Assembly.GetName().Version + " (+https://github.com/Chris-coder-lab/jellyfin-plugin-musiclook)");
        return http;
    }

    /// <summary>A JPEG picture from the image servers of Spotify or Deezer, or null.</summary>
    internal static async Task<byte[]?> LoadCover(HttpClient http, string address, CancellationToken token)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var uri) || !IsCoverHost(uri))
        {
            return null;
        }

        try
        {
            using var res = await http.GetAsync(uri, token).ConfigureAwait(false);
            return res.IsSuccessStatusCode && res.Content.Headers.ContentType?.MediaType == "image/jpeg"
                ? await res.Content.ReadAsByteArrayAsync(token).ConfigureAwait(false)
                : null;
        }
        catch (HttpRequestException)
        {
            return null;
        }
        catch (TaskCanceledException) when (!token.IsCancellationRequested)
        {
            return null;
        }
    }

    // every title Jellyfin knows, to recognize what is there already
    private static List<LibraryTitle> Titles(ILibraryManager library) =>
        library.GetItemList(new InternalItemsQuery { IncludeItemTypes = new[] { BaseItemKind.Audio }, IsVirtualItem = false, Recursive = true })
            .OfType<Audio>().Where(a => !string.IsNullOrEmpty(a.Path) && !string.IsNullOrEmpty(a.Name))
            .Select(a => new LibraryTitle(
                new Wanted { Title = a.Name, Artist = string.Join(", ", a.Artists.Count > 0 ? a.Artists : a.AlbumArtists), Seconds = (a.RunTimeTicks ?? 0) / 1e7 }, a.Path))
            .ToList();

    /// <summary>Builds the engine with Jellyfin's ffmpeg and the plugin configuration.</summary>
    public static ImportEngine CreateEngine(IServiceProvider services)
    {
        var encoder = services.GetRequiredService<IMediaEncoder>();
        var http = NewClient();
        return new ImportEngine(
            () =>
            {
                var c = Plugin.Instance?.Configuration;
                return new ImportOptions(
                    c?.InboxPath?.Trim() ?? string.Empty, c?.LibraryPath?.Trim() ?? string.Empty, c?.BookPath?.Trim() ?? string.Empty,
                    c?.PodcastPath?.Trim() ?? string.Empty, c?.ImportOnline ?? false, c?.ImportAuto ?? true, c?.ImportExisting ?? "skip");
            },
            () => Plugin.Instance?.DataFolderPath is { Length: > 0 } folder ? Path.Combine(folder, "import.json") : null,
            new Media(() => (encoder.EncoderPath, encoder.ProbePath)),
            new Deezer(http),
            () => SpotifySources.Snapshot().Values.SelectMany(LinkList.Missing).DistinctBy(w => (w.Title, w.Artist)).ToList(),
            (address, token) => LoadCover(http, address, token),
            services.GetRequiredService<ILogger<ImportEngine>>(),
            null,
            () => Titles(services.GetRequiredService<ILibraryManager>()));
    }

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await ServerReady.Wait(() => _server.CoreStartupHasCompleted, stoppingToken).ConfigureAwait(false);
            var cleanup = DateTime.MinValue;
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    if (DateTime.UtcNow - cleanup > TimeSpan.FromHours(1))
                    {
                        cleanup = DateTime.UtcNow;
                        _engine.Cleanup(cleanup);
                    }

                    while (await _engine.Step(stoppingToken).ConfigureAwait(false))
                    {
                    }

                    if (_imported)
                    {
                        _imported = false;
                        _library.QueueLibraryScan();
                    }

                    await CreatePlaylists().ConfigureAwait(false);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    // an exception leaving ExecuteAsync would stop the whole server
                    _logger.LogError(ex, "Music Look: Import fehlgeschlagen");
                }

                await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken).ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException)
        {
            // shutting down
        }
    }

    // the parts of an audiobook become a private playlist of the importing user once the scan knows them
    private async Task CreatePlaylists()
    {
        foreach (var pending in _engine.Read(d => d.Playlists.ToList()))
        {
            var ids = pending.Paths.Select(p => _library.FindByPath(p, false)?.Id).ToList();
            var complete = ids.All(i => i is not null);
            if (!complete && DateTime.UtcNow - pending.At < TimeSpan.FromHours(24))
            {
                continue;
            }

            if (complete && Guid.TryParse(pending.User, out var user))
            {
                await _playlists.CreatePlaylist(new PlaylistCreationRequest
                {
                    Name = pending.Name,
                    ItemIdList = ids.Select(i => i!.Value).ToList(),
                    MediaType = MediaType.Audio,
                    UserId = user,
                    Public = false,
                }).ConfigureAwait(false);
                _logger.LogInformation("Music Look: Playlist '{Name}' mit {Count} Teilen angelegt", pending.Name, ids.Count);
            }

            _engine.Change(d => d.Playlists.Remove(pending));
        }
    }
}
