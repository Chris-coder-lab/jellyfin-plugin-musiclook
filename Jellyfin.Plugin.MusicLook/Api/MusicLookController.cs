using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Jellyfin.Plugin.MusicLook.Gaps;
using Jellyfin.Plugin.MusicLook.Inbox;
using Jellyfin.Plugin.MusicLook.Jam;
using Jellyfin.Plugin.MusicLook.Listen;
using Jellyfin.Data;
using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Enums;
using MediaBrowser.Controller.Dto;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Audio;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Playlists;
using MediaBrowser.Controller.Providers;
using MediaBrowser.Model.Dto;
using MediaBrowser.Model.Querying;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.MusicLook.Api;

/// <summary>Serves the client files and the Jam / user-list / playlist endpoints.</summary>
[ApiController]
[Route("MusicLook")]
[PerfTiming]
public class MusicLookController : ControllerBase
{
    private const int MaxCoverBytes = 2_500_000;
    private const int MaxDescriptionLength = 500;
    private const int MaxZipTracks = 2000;
    private const int MaxFirstTracks = 100;

    private static readonly SemaphoreSlim PlaylistEntryGate = new(1, 1);

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly JamService _jam;
    private readonly IUserManager _users;
    private readonly ILibraryManager _library;
    private readonly IPlaylistManager _playlists;
    private readonly IProviderManager _providers;
    private readonly IDtoService _dto;
    private readonly ILogger<MusicLookController> _logger;
    private readonly Liked.LikedStore _liked;
    private readonly Settings.SettingsStore _settings;
    private readonly ListenStore _listen;
    private readonly GapStore _gaps;
    private readonly JamRights _jamRights;

    /// <summary>Initializes a new instance of the <see cref="MusicLookController"/> class.</summary>
    public MusicLookController(
        JamService jam,
        IUserManager users,
        ILibraryManager library,
        IPlaylistManager playlists,
        IProviderManager providers,
        IDtoService dto,
        ILogger<MusicLookController> logger,
        Liked.LikedStore liked,
        Settings.SettingsStore settings,
        ListenStore listen,
        GapStore gaps,
        JamRights jamRights)
    {
        _jam = jam;
        _users = users;
        _library = library;
        _playlists = playlists;
        _providers = providers;
        _dto = dto;
        _logger = logger;
        _liked = liked;
        _settings = settings;
        _listen = listen;
        _gaps = gaps;
        _jamRights = jamRights;
    }

    /// <summary>Says that Jellyfin has started completely; until then Jellyfin answers with 503.</summary>
    [HttpGet("Ready")]
    [AllowAnonymous]
    public IActionResult Ready() => NoContent();

    /// <summary>Gets the client script.</summary>
    [HttpGet("client.js")]
    [AllowAnonymous]
    [ResponseCache(Duration = 300)]
    public IActionResult ClientJs() => Embedded("Web.musiclook.js", "application/javascript");

    /// <summary>Gets the script of the performance view (loaded only when it is opened).</summary>
    [HttpGet("perf.js")]
    [AllowAnonymous]
    [ResponseCache(Duration = 300)]
    public IActionResult PerfJs() => Embedded("Web.musiclookperf.js", "application/javascript");

    /// <summary>Gets the script that shows the last state of the page until the app is ready.</summary>
    [HttpGet("start.js")]
    [AllowAnonymous]
    [ResponseCache(Duration = 300)]
    public IActionResult StartJs() => Embedded("Web.musiclookstart.js", "application/javascript");

    /// <summary>Gets a part of the app that is loaded only when it is needed.</summary>
    [HttpGet("part/{name}.js")]
    [AllowAnonymous]
    [ResponseCache(Duration = 300)]
    public IActionResult PartJs([FromRoute] string name) =>
        name is "eq" or "spotify" or "stats" or "downloads" ? Embedded("Web.musiclook" + name + ".js", "application/javascript") : NotFound();

    /// <summary>For the performance view: size of the plugin's data files (administrators only).</summary>
    [HttpGet("Perf/Server")]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult PerfServer()
    {
        using var part = PerfTiming.Disk();
        var folder = Plugin.Instance?.DataFolderPath;
        var files = string.IsNullOrEmpty(folder) || !System.IO.Directory.Exists(folder)
            ? Array.Empty<System.IO.FileInfo>()
            : new System.IO.DirectoryInfo(folder).GetFiles("*.json");
        return JsonResult(new { files = files.OrderBy(f => f.Name, StringComparer.Ordinal).Select(f => new { name = f.Name, bytes = f.Length }).ToList() });
    }

    /// <summary>Gets the script of the Spotify-style app view.</summary>
    [HttpGet("app.js")]
    [AllowAnonymous]
    [ResponseCache(Duration = 300)]
    public IActionResult AppJs() => Embedded("Web.musiclookapp.js", "application/javascript");

    /// <summary>Gets the script of the import window (loaded only when an administrator opens it).</summary>
    [HttpGet("import.js")]
    [AllowAnonymous]
    [ResponseCache(Duration = 300)]
    public IActionResult ImportJs() => Embedded("Web.musiclookimport.js", "application/javascript");

    /// <summary>Gets the audio worklet of the equalizer (noise reduction and de-esser run in the listener's browser).</summary>
    [HttpGet("eqdsp.js")]
    [AllowAnonymous]
    [ResponseCache(Duration = 300)]
    public IActionResult EqDspJs() => Embedded("Web.eqdsp.js", "application/javascript");

    /// <summary>Gets the client stylesheet.</summary>
    [HttpGet("client.css")]
    [AllowAnonymous]
    [ResponseCache(Duration = 300)]
    public IActionResult ClientCss() => Embedded("Web.musiclook.css", "text/css");

    /// <summary>Gets the Figtree font (SIL Open Font License), served from the plugin so no external request is needed.</summary>
    [HttpGet("figtree.woff2")]
    [AllowAnonymous]
    [ResponseCache(Duration = 86400)]
    public IActionResult Font() => Embedded("Web.figtree.woff2", "font/woff2");

    /// <summary>Gets the public client configuration.</summary>
    [HttpGet("Config")]
    [Authorize]
    public IActionResult Config()
    {
        var c = Plugin.Instance?.Configuration;
        return JsonResult(new
        {
            accentColor = c?.AccentColor ?? "#1ed760",
            jamEnabled = JamAllowed(out var me),
            jamCreate = me != Guid.Empty && _jamRights.Get(me) == JamRights.Full,
            spotifyHome = c?.SpotifyHome ?? true,
            podcastKeywords = Keywords(c?.PodcastKeywords),
            audiobookKeywords = Keywords(c?.AudiobookKeywords),
            shareBaseUrl = (c?.ShareBaseUrl ?? string.Empty).Trim(),
            userDefaults = Settings.SettingsStore.Defaults(c?.UserDefaults),
            lockedSettings = Settings.SettingsStore.Locked(c?.LockedSettings)
        });
    }

    internal static string[] Keywords(string? raw) =>
        (raw ?? string.Empty)
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(k => k.Length <= 40)
            .Take(20)
            .Select(k => k.ToLowerInvariant())
            .Select(k => k == "hörbüch" ? "hörbücher" : k)   // frueherer Standardwert, der "Hörbücher" nur ueber einen Umweg traf
            .Distinct()
            .ToArray();

    /// <summary>Lists the other users (id and name) for playlist sharing.</summary>
    [HttpGet("Users")]
    [Authorize]
    public IActionResult Users()
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        var list = PerfTiming.Db(() => ListUsers().ToList())
            .Where(u => u.Id != me.Value)
            .OrderBy(u => u.Name, StringComparer.CurrentCultureIgnoreCase)
            .Select(u => new { id = u.Id, name = u.Name })
            .ToList();
        return JsonResult(list);
    }

    // Hidden and disabled accounts are left out, exactly like Jellyfin's own public user list does.
    private IEnumerable<(Guid Id, string Name)> ListUsers() =>
        AllUsers()
            .Where(u => !u.HasPermission(PermissionKind.IsHidden) && !u.HasPermission(PermissionKind.IsDisabled))
            .Select(u => (u.Id, u.Username));

    // Jellyfin 12 has GetUsers(). In 10.11 it only exists from 10.11.9 on, older servers have the property Users.
    // One DLL serves all of 10.11, so that build has to look the member up at run time.
    private IEnumerable<Jellyfin.Database.Implementations.Entities.User> AllUsers() =>
#if NET10_0_OR_GREATER
        _users.GetUsers();
#else
        (IEnumerable<Jellyfin.Database.Implementations.Entities.User>)(
            typeof(IUserManager).GetMethod("GetUsers", Type.EmptyTypes) is { } method
                ? method.Invoke(_users, null)!
                : typeof(IUserManager).GetProperty("Users")!.GetValue(_users)!);
#endif

    // ---------- Playlists ----------

    /// <summary>Lists the audio playlists the current user may see, with owner and permissions.</summary>
    [HttpGet("Playlists")]
    [Authorize]
    public IActionResult PlaylistList()
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        var covers = CoverMarkers.Snapshot();
        var names = new Dictionary<Guid, string>();
        var list = PerfTiming.Db(() => _playlists.GetPlaylists(me.Value).ToList())
            .Where(p => p.MediaType == Jellyfin.Data.Enums.MediaType.Audio)
            .Select(p => ToInfo(p, me.Value, covers, names))
            .ToList();
        return JsonResult(list);
    }

    /// <summary>Gets owner, permissions and visibility of one playlist.</summary>
    [HttpGet("Playlist/{id}")]
    [Authorize]
    public IActionResult PlaylistGet([FromRoute] Guid id)
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        var playlist = PerfTiming.Db(() => _playlists.GetPlaylistForUser(id, me.Value));
        if (playlist is null)
        {
            return NotFound();
        }

        return JsonResult(ToInfo(playlist, me.Value, CoverMarkers.Snapshot(), new Dictionary<Guid, string>()));
    }

    /// <summary>
    /// Gets the first tracks of a playlist in the format of Jellyfin's own playlist endpoint. Jellyfin loads the whole playlist
    /// for every request, whatever the limit; this one only looks up the tracks it returns.
    /// </summary>
    [HttpGet("Playlist/{id}/Tracks")]
    [Authorize]
    public ActionResult<QueryResult<BaseItemDto>> PlaylistFirstTracks([FromRoute] Guid id, [FromQuery] int limit = 40)
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        var playlist = PerfTiming.Db(() => _playlists.GetPlaylistForUser(id, me.Value));
        var user = PerfTiming.Db(() => _users.GetUserById(me.Value));
        if (playlist is null || user is null)
        {
            return NotFound();
        }

        // Dieselbe Pruefung wie in Jellyfins PlaylistsController
        if (!playlist.OpenAccess && !playlist.OwnerUserId.Equals(me.Value) && !playlist.Shares.Any(s => s.UserId.Equals(me.Value)))
        {
            return Forbid();
        }

        limit = Math.Clamp(limit, 1, MaxFirstTracks);
        var entries = new List<Guid?>();
        var items = new List<BaseItem>();
        foreach (var link in playlist.LinkedChildren)
        {
            if (items.Count == limit)
            {
                break;
            }

            // Eintraege ohne ID (nur Pfad) kann nur Jellyfin selbst aufloesen: dann nimmt die Ansicht die normale Abfrage
            if (link.ItemId is not { } itemId || itemId.Equals(Guid.Empty))
            {
                return NotFound();
            }

            var item = PerfTiming.Db(() => _library.GetItemById(itemId));
            if (item is not null && item.IsVisible(user))
            {
                entries.Add(link.ItemId);
                items.Add(item);
            }
        }

        var dtos = PerfTiming.Db(() => _dto.GetBaseItemDtos(items, new DtoOptions { Fields = Array.Empty<ItemFields>() }, user));
        for (var i = 0; i < dtos.Count && dtos.Count == entries.Count; i++)
        {
            dtos[i].PlaylistItemId = entries[i]!.Value.ToString("N");
        }

        return new QueryResult<BaseItemDto>(0, dtos.Count, dtos);
    }

    /// <summary>
    /// Moves or removes one entry of a playlist by its position (owner or editor). Jellyfin's own endpoints address entries by track id,
    /// so with a track that is in the playlist twice they move the wrong copy or remove both.
    /// </summary>
    [HttpPost("Playlist/{id}/Entry")]
    [Authorize]
    public async Task<IActionResult> PlaylistEntry([FromRoute] Guid id, [FromBody] PlaylistEntryRequest body)
    {
        var error = EditCheck(id, out _);
        var me = CurrentUserId();
        if (error is not null || me is null)
        {
            return error ?? Unauthorized();
        }

        // wie Jellyfins PlaylistManager: das Objekt aus dem Speicher der Bibliothek aendern
        var user = PerfTiming.Db(() => _users.GetUserById(me.Value));
        if (user is null || PerfTiming.Db(() => _library.GetItemById(id)) is not Playlist playlist)
        {
            return NotFound();
        }

        await PlaylistEntryGate.WaitAsync(HttpContext.RequestAborted).ConfigureAwait(false);
        try
        {
            var visible = PerfTiming.Db(() => playlist.GetManageableItems().Where(t => t.Item2.IsVisible(user)).Select(t => t.Item1).ToList());
            if (!Guid.TryParse(body.ItemId, out var itemId) || body.From < 0 || body.From >= visible.Count || visible[body.From].ItemId != itemId)
            {
                return Conflict();   // die Liste hat sich inzwischen geaendert
            }

            var entry = visible[body.From];
            var all = playlist.LinkedChildren.ToList();
            all.RemoveAll(c => ReferenceEquals(c, entry));
            visible.RemoveAt(body.From);
            if (body.To is { } to)
            {
                to = Math.Max(to, 0);
                var next = to < visible.Count ? all.FindIndex(c => ReferenceEquals(c, visible[to])) : -1;
                all.Insert(next < 0 ? all.Count : next, entry);
            }

            playlist.LinkedChildren = all.ToArray();
            await playlist.UpdateToRepositoryAsync(ItemUpdateType.MetadataEdit, CancellationToken.None).ConfigureAwait(false);
            if (playlist.IsFile)
            {
                _playlists.SavePlaylistFile(playlist);
            }

            return NoContent();
        }
        finally
        {
            PlaylistEntryGate.Release();
        }
    }

    /// <summary>Sets the description of a playlist (owner or editor).</summary>
    [HttpPost("Playlist/{id}/Details")]
    [Authorize]
    public async Task<IActionResult> PlaylistDetails([FromRoute] Guid id, [FromBody] PlaylistDetailsRequest body)
    {
        var error = EditCheck(id, out var playlist);
        if (error is not null || playlist is null)
        {
            return error ?? NotFound();
        }

        var text = (body.Description ?? string.Empty).Trim();
        if (text.Length > MaxDescriptionLength)
        {
            text = text.Substring(0, MaxDescriptionLength);
        }

        playlist.Overview = text.Length == 0 ? null : text;
        await playlist.UpdateToRepositoryAsync(ItemUpdateType.MetadataEdit, CancellationToken.None).ConfigureAwait(false);
        return NoContent();
    }

    /// <summary>
    /// Sets the cover image of a playlist (owner or editor). The body is the JPEG file, base64 encoded like in Jellyfin's own
    /// image API. Jellyfin's own endpoint is limited to administrators.
    /// </summary>
    [HttpPost("Playlist/{id}/Cover")]
    [Authorize]
    [RequestSizeLimit(MaxCoverBytes * 4 / 3 + 4096)]
    public async Task<IActionResult> PlaylistCoverSet([FromRoute] Guid id)
    {
        var error = EditCheck(id, out var playlist);
        if (error is not null || playlist is null)
        {
            return error ?? NotFound();
        }

        string text;
        using (var reader = new StreamReader(Request.Body, Encoding.ASCII))
        {
            text = await reader.ReadToEndAsync(HttpContext.RequestAborted).ConfigureAwait(false);
        }

        byte[] bytes;
        try
        {
            bytes = Convert.FromBase64String(text.Trim());
        }
        catch (FormatException)
        {
            return BadRequest(new { error = "base64_required" });
        }

        if (bytes.Length < 16 || bytes.Length > MaxCoverBytes || bytes[0] != 0xFF || bytes[1] != 0xD8 || bytes[2] != 0xFF)
        {
            return BadRequest(new { error = "jpeg_required" });
        }

        using var image = new MemoryStream(bytes, false);
        using var part = PerfTiming.Disk();
        await _providers.SaveImage(playlist, image, "image/jpeg", MediaBrowser.Model.Entities.ImageType.Primary, null, CancellationToken.None).ConfigureAwait(false);
        await playlist.UpdateToRepositoryAsync(ItemUpdateType.ImageUpdate, CancellationToken.None).ConfigureAwait(false);
        CoverMarkers.Set(id, true);
        return NoContent();
    }

    /// <summary>Removes the custom cover so the automatic cover is used again.</summary>
    [HttpDelete("Playlist/{id}/Cover")]
    [Authorize]
    public async Task<IActionResult> PlaylistCoverDelete([FromRoute] Guid id)
    {
        var error = EditCheck(id, out var playlist);
        if (error is not null || playlist is null)
        {
            return error ?? NotFound();
        }

        await playlist.DeleteImageAsync(MediaBrowser.Model.Entities.ImageType.Primary, 0).ConfigureAwait(false);
        CoverMarkers.Set(id, false);
        return NoContent();
    }

    private const int MaxSpotifyBytes = 6_000_000;

    private static readonly Regex SpotifyScriptTag = new("<script([^>]*)>(.*?)</script>", RegexOptions.Singleline | RegexOptions.IgnoreCase | RegexOptions.Compiled, TimeSpan.FromSeconds(3));
    private static readonly Regex SpotifyMetaTag = new("<meta[^>]*?(?:property|name)=\"([^\"]+)\"[^>]*?content=\"([^\"]*)\"", RegexOptions.Singleline | RegexOptions.IgnoreCase | RegexOptions.Compiled, TimeSpan.FromSeconds(3));
    private static readonly HttpClient SpotifyHttp = CreateSpotifyHttp();

    private static HttpClient CreateSpotifyHttp()
    {
        var handler = new HttpClientHandler { AllowAutoRedirect = false };
        var client = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(15) };
        client.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36");
        client.DefaultRequestHeaders.TryAddWithoutValidation("Accept-Language", "en-US,en;q=0.8");
        return client;
    }

    private static bool HostIs(Uri uri, string domain) =>
        uri.Host.Equals(domain, StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith("." + domain, StringComparison.OrdinalIgnoreCase);

    private static bool IsSpotifyPageHost(Uri uri) => HostIs(uri, "open.spotify.com");

    private static bool IsSpotifyImageHost(Uri uri) => HostIs(uri, "scdn.co") || HostIs(uri, "spotifycdn.com");

    /// <summary>Fetches a Spotify URL and follows redirects only to allowed hosts (no requests to other servers).</summary>
    private static async Task<HttpResponseMessage?> SpotifyFetch(Uri start, Func<Uri, bool> allowed, CancellationToken token)
    {
        using var part = PerfTiming.Spotify();
        var uri = start;
        for (var hop = 0; hop < 4; hop++)
        {
            var res = await SpotifyHttp.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, token).ConfigureAwait(false);
            var code = (int)res.StatusCode;
            if (code >= 300 && code < 400 && res.Headers.Location is not null)
            {
                var next = res.Headers.Location.IsAbsoluteUri ? res.Headers.Location : new Uri(uri, res.Headers.Location);
                res.Dispose();
                if (next.Scheme != Uri.UriSchemeHttps || !allowed(next))
                {
                    return null;
                }

                uri = next;
                continue;
            }

            return res;
        }

        return null;
    }

    /// <summary>
    /// Reads the public embed page of a Spotify playlist and returns its JSON data blocks and og: meta tags. The browser evaluates them,
    /// because the page layout is not documented by Spotify and may change.
    /// </summary>
    [HttpGet("Spotify/Playlist")]
    [Authorize]
    public Task<IActionResult> SpotifyPlaylist([FromQuery] string id) => SpotifyEmbed("playlist", id);

    /// <summary>Reads the public embed page of a Spotify album (used by the music import for track numbers and cover).</summary>
    [HttpGet("Spotify/Album")]
    [Authorize]
    public Task<IActionResult> SpotifyAlbum([FromQuery] string id) => SpotifyEmbed("album", id);

    private static readonly SemaphoreSlim SpotifyTrackGate = new(3, 3);

    /// <summary>
    /// Reads the public embed page of one Spotify track (title and artist). Used to resolve copied track links one by one,
    /// because the playlist page only ever lists the first 100 tracks. At most three requests run at the same time.
    /// </summary>
    [HttpGet("Spotify/Track")]
    [Authorize]
    public async Task<IActionResult> SpotifyTrack([FromQuery] string id)
    {
        await SpotifyTrackGate.WaitAsync(HttpContext.RequestAborted).ConfigureAwait(false);
        try
        {
            return await SpotifyEmbed("track", id).ConfigureAwait(false);
        }
        finally
        {
            SpotifyTrackGate.Release();
        }
    }

    private async Task<IActionResult> SpotifyEmbed(string kind, string id)
    {
        if (string.IsNullOrEmpty(id) || !Regex.IsMatch(id, "^[A-Za-z0-9]{22}$"))
        {
            return BadRequest(new { error = "bad_id" });
        }

        try
        {
            using var res = await SpotifyFetch(new Uri("https://open.spotify.com/embed/" + kind + "/" + id), IsSpotifyPageHost, HttpContext.RequestAborted).ConfigureAwait(false);
            if (res is null)
            {
                return StatusCode(502, new { error = "redirect" });
            }

            if (!res.IsSuccessStatusCode)
            {
                return StatusCode(502, new { error = "spotify_" + (int)res.StatusCode });
            }

            if (!await FitsSpotifyLimit(res, HttpContext.RequestAborted).ConfigureAwait(false))
            {
                return StatusCode(502, new { error = "too_large" });
            }

            var html = await res.Content.ReadAsStringAsync(HttpContext.RequestAborted).ConfigureAwait(false);
            var scripts = new List<string>();
            foreach (Match m in SpotifyScriptTag.Matches(html))
            {
                var attrs = m.Groups[1].Value;
                if (attrs.Contains("application/json", StringComparison.OrdinalIgnoreCase)
                    || attrs.Contains("__NEXT_DATA__", StringComparison.Ordinal)
                    || attrs.Contains("resource", StringComparison.OrdinalIgnoreCase))
                {
                    var body = m.Groups[2].Value.Trim();
                    if (body.Length > 0 && body.Length < 4_000_000)
                    {
                        scripts.Add(body);
                    }

                    if (scripts.Count >= 6)
                    {
                        break;
                    }
                }
            }

            var meta = new Dictionary<string, string>();
            foreach (Match m in SpotifyMetaTag.Matches(html))
            {
                var key = m.Groups[1].Value.ToLowerInvariant();
                if (key.StartsWith("og:", StringComparison.Ordinal) && !meta.ContainsKey(key))
                {
                    meta[key] = System.Net.WebUtility.HtmlDecode(m.Groups[2].Value);
                }
            }

            return JsonResult(new { scripts, meta });
        }
        catch (RegexMatchTimeoutException)
        {
            return StatusCode(502, new { error = "unreadable" });
        }
        catch (HttpRequestException)
        {
            return StatusCode(502, new { error = "unreachable" });
        }
        catch (TaskCanceledException) when (!HttpContext.RequestAborted.IsCancellationRequested)
        {
            return StatusCode(504, new { error = "timeout" });
        }
    }

    /// <summary>Loads a playlist cover from Spotify's image servers (only those hosts) so the browser can use it without cross-origin limits.</summary>
    [HttpGet("Spotify/Image")]
    [Authorize]
    public async Task<IActionResult> SpotifyImage([FromQuery] string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps || !IsSpotifyImageHost(uri))
        {
            return BadRequest(new { error = "bad_url" });
        }

        try
        {
            using var res = await SpotifyFetch(uri, IsSpotifyImageHost, HttpContext.RequestAborted).ConfigureAwait(false);
            if (res is null || !res.IsSuccessStatusCode)
            {
                return StatusCode(502, new { error = "image_failed" });
            }

            var type = res.Content.Headers.ContentType?.MediaType ?? string.Empty;
            if (!type.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            {
                return StatusCode(502, new { error = "not_image" });
            }

            if (!await FitsSpotifyLimit(res, HttpContext.RequestAborted).ConfigureAwait(false))
            {
                return StatusCode(502, new { error = "too_large" });
            }

            var bytes = await res.Content.ReadAsByteArrayAsync(HttpContext.RequestAborted).ConfigureAwait(false);
            return File(bytes, type);
        }
        catch (HttpRequestException)
        {
            return StatusCode(502, new { error = "unreachable" });
        }
        catch (TaskCanceledException) when (!HttpContext.RequestAborted.IsCancellationRequested)
        {
            return StatusCode(504, new { error = "timeout" });
        }
    }

    // Buffers the body, but never more than MaxSpotifyBytes (also when there is no Content-Length header).
    private static async Task<bool> FitsSpotifyLimit(HttpResponseMessage res, CancellationToken token)
    {
        using var part = PerfTiming.Spotify();
        try
        {
            await res.Content.LoadIntoBufferAsync(MaxSpotifyBytes, token).ConfigureAwait(false);
            return true;
        }
        catch (HttpRequestException ex) when (ex.HttpRequestError == HttpRequestError.ConfigurationLimitExceeded)
        {
            return false;
        }
    }

    private const int MaxSourceBytes = 4_000_000;

    /// <summary>
    /// Index of the Spotify sources (imported playlists that can be updated) of the playlists the current user may edit:
    /// id, automatic update on/off and time of the last check. Sources whose playlist no longer exists are removed here.
    /// </summary>
    [HttpGet("Spotify/Sources")]
    [Authorize]
    public IActionResult SpotifySourceIndex()
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        var result = new Dictionary<string, object>();
        var sources = SpotifySources.Snapshot();
        var mine = sources.Count == 0 ? null : PerfTiming.Db(() => _playlists.GetPlaylists(me.Value).ToList());   // once, not per source
        foreach (var entry in sources)
        {
            if (!Guid.TryParse(entry.Key, out var pid))
            {
                continue;
            }

            if (PerfTiming.Db(() => _library.GetItemById(pid)) is null)
            {
                SpotifySources.Remove(pid);
                continue;
            }

            var playlist = mine!.FirstOrDefault(p => p.Id.Equals(pid));
            if (playlist is null)
            {
                continue;
            }

            var canEdit = playlist.OwnerUserId.Equals(me.Value)
                          || playlist.Shares.Any(s => s.CanEdit && s.UserId.Equals(me.Value));
            if (!canEdit)
            {
                continue;
            }

            var auto = false;
            long at = 0;
            try
            {
                using var doc = JsonDocument.Parse(entry.Value);
                auto = doc.RootElement.TryGetProperty("auto", out var a) && a.ValueKind == JsonValueKind.True;
                at = doc.RootElement.TryGetProperty("at", out var t) && t.ValueKind == JsonValueKind.Number && t.TryGetInt64(out var n) ? n : 0;
            }
            catch (JsonException)
            {
                // an unreadable entry is listed without flags
            }

            result[pid.ToString("N")] = new { auto, at };
        }

        return JsonResult(result);
    }

    /// <summary>Gets the stored Spotify source (track list and state) of a playlist.</summary>
    [HttpGet("Spotify/Source/{id}")]
    [Authorize]
    public IActionResult SpotifySourceGet([FromRoute] Guid id)
    {
        var error = EditCheck(id, out _);
        if (error is not null)
        {
            return error;
        }

        var text = SpotifySources.Get(id);
        return text is null ? NotFound() : Content(text, "application/json");
    }

    /// <summary>Stores the Spotify source of a playlist (the browser sends the whole JSON document).</summary>
    [HttpPost("Spotify/Source/{id}")]
    [Authorize]
    [RequestSizeLimit(MaxSourceBytes + 4096)]
    public async Task<IActionResult> SpotifySourceSet([FromRoute] Guid id)
    {
        var error = EditCheck(id, out _);
        if (error is not null)
        {
            return error;
        }

        string text;
        using (var reader = new StreamReader(Request.Body, Encoding.UTF8))
        {
            text = await reader.ReadToEndAsync(HttpContext.RequestAborted).ConfigureAwait(false);
        }

        if (text.Length == 0 || text.Length > MaxSourceBytes)
        {
            return BadRequest(new { error = "size" });
        }

        try
        {
            using var doc = JsonDocument.Parse(text);
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
            {
                return BadRequest(new { error = "object_required" });
            }
        }
        catch (JsonException)
        {
            return BadRequest(new { error = "json_required" });
        }

        return SpotifySources.Set(id, text) ? NoContent() : StatusCode(StatusCodes.Status500InternalServerError, new { error = "save_failed" });
    }

    /// <summary>Removes the stored Spotify source of a playlist.</summary>
    [HttpDelete("Spotify/Source/{id}")]
    [Authorize]
    public IActionResult SpotifySourceDelete([FromRoute] Guid id)
    {
        var error = EditCheck(id, out _);
        if (error is not null)
        {
            return error;
        }

        return SpotifySources.Remove(id) ? NoContent() : StatusCode(StatusCodes.Status500InternalServerError, new { error = "save_failed" });
    }

    /// <summary>Removes the current user from the shares of a playlist (also possible without edit rights).</summary>
    [HttpPost("Playlist/{id}/Leave")]
    [Authorize]
    public async Task<IActionResult> PlaylistLeave([FromRoute] Guid id)
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        var playlist = PerfTiming.Db(() => _playlists.GetPlaylistForUser(id, me.Value));
        var share = playlist?.Shares.FirstOrDefault(s => s.UserId.Equals(me.Value));
        if (playlist is null || share is null)
        {
            return NotFound();
        }

        using (PerfTiming.Db())
        {
            await _playlists.RemoveUserFromShares(id, me.Value, share).ConfigureAwait(false);
        }

        return NoContent();
    }

    /// <summary>Streams all downloadable tracks of a playlist as a ZIP file.</summary>
    [HttpGet("Playlist/{id}/Download")]
    [Authorize]
    public async Task<IActionResult> PlaylistDownload([FromRoute] Guid id)
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        var playlist = PerfTiming.Db(() => _playlists.GetPlaylistForUser(id, me.Value));
        var user = PerfTiming.Db(() => _users.GetUserById(me.Value));
        if (playlist is null || user is null)
        {
            return NotFound();
        }

        var tracks = PerfTiming.Db(() => playlist.GetManageableItems().ToList())
            .Select(t => t.Item2)
            .OfType<Audio>()
            .Where(a => a.IsVisible(user) && a.CanDownload(user) && !string.IsNullOrEmpty(a.Path) && System.IO.File.Exists(a.Path))
            .Take(MaxZipTracks)
            .ToList();
        if (tracks.Count == 0)
        {
            return NotFound();
        }

        var fileName = InboxSorter.Sanitize(playlist.Name, "Titel") + ".zip";
        Response.ContentType = "application/zip";
        Response.Headers["Content-Disposition"] = "attachment; filename=\"playlist.zip\"; filename*=UTF-8''" + Uri.EscapeDataString(fileName);
        Response.Headers["X-Content-Type-Options"] = "nosniff";

        // ZipArchive writes synchronously; Kestrel forbids that unless it is allowed for this request.
        var bodyControl = HttpContext.Features.Get<IHttpBodyControlFeature>();
        if (bodyControl is not null)
        {
            bodyControl.AllowSynchronousIO = true;
        }

        using (var zip = new ZipArchive(Response.Body, ZipArchiveMode.Create, leaveOpen: true))
        {
            for (var i = 0; i < tracks.Count; i++)
            {
                var audio = tracks[i];
                var artist = audio.Artists.Count > 0 ? audio.Artists[0] : audio.AlbumArtists.Count > 0 ? audio.AlbumArtists[0] : string.Empty;
                var label = string.IsNullOrWhiteSpace(artist) ? audio.Name : artist + " - " + audio.Name;
                var entryName = (i + 1).ToString("D3", System.Globalization.CultureInfo.InvariantCulture) + " - " + InboxSorter.Sanitize(label, "Titel") + Path.GetExtension(audio.Path);
                FileStream file;
                try
                {
                    file = System.IO.File.OpenRead(audio.Path);
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    _logger.LogWarning(ex, "Music Look: {File} could not be read and is missing in the ZIP.", audio.Path);
                    continue;
                }

                await using (file.ConfigureAwait(false))
                {
                    var entryStream = zip.CreateEntry(entryName, CompressionLevel.NoCompression).Open();
                    await using (entryStream.ConfigureAwait(false))
                    {
                        await file.CopyToAsync(entryStream, HttpContext.RequestAborted).ConfigureAwait(false);
                    }
                }
            }
        }

        return new EmptyResult();
    }

    // Returns null when the current user may edit the playlist (owner or share with edit right).
    private IActionResult? EditCheck(Guid id, out Playlist? playlist)
    {
        playlist = null;
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        playlist = PerfTiming.Db(() => _playlists.GetPlaylistForUser(id, me.Value));
        if (playlist is null)
        {
            return NotFound();
        }

        var canEdit = playlist.OwnerUserId.Equals(me.Value)
                      || playlist.Shares.Any(s => s.CanEdit && s.UserId.Equals(me.Value));
        return canEdit ? null : Forbid();
    }

    private PlaylistInfo ToInfo(Playlist p, Guid me, ISet<Guid> covers, IDictionary<Guid, string> names)
    {
        var isOwner = p.OwnerUserId.Equals(me);
        var share = p.Shares.FirstOrDefault(s => s.UserId.Equals(me));
        if (!names.TryGetValue(p.OwnerUserId, out var ownerName))
        {
            ownerName = p.OwnerUserId == Guid.Empty ? string.Empty : PerfTiming.Db(() => _users.GetUserById(p.OwnerUserId))?.Username ?? string.Empty;
            names[p.OwnerUserId] = ownerName;
        }

        return new PlaylistInfo(
            p.Id,
            p.OwnerUserId,
            ownerName,
            isOwner,
            isOwner || (share is not null && share.CanEdit),
            p.OpenAccess,
            share is not null,
            covers.Contains(p.Id));
    }

    // ---------- Jam ----------

    /// <summary>Creates a Jam.</summary>
    [HttpPost("Jam")]
    [Authorize]
    public IActionResult JamCreate([FromQuery] string? device = null, [FromQuery] string? name = null)
    {
        if (!JamAllowed(out var me))
        {
            return NotFound();
        }

        if (_jamRights.Get(me) != JamRights.Full)
        {
            return Forbid();
        }

        var c = Plugin.Instance?.Configuration;
        var (max, autoClose) = Settings.SettingsStore.Jam(
            c?.JamMaxMembers ?? 8,
            c?.JamAutoClose ?? true,
            _settings.Effective(me, "jamMax", c?.UserDefaults, c?.LockedSettings),
            _settings.Effective(me, "jamAutoClose", c?.UserDefaults, c?.LockedSettings));
        return ToResponse(_jam.Create(me, max, autoClose, device, name));
    }

    /// <summary>Joins a Jam.</summary>
    [HttpPost("Jam/{code}/Join")]
    [Authorize]
    public IActionResult JamJoin([FromRoute] string code, [FromQuery] string? device = null, [FromQuery] string? name = null)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        return ToResponse(_jam.Join(code, me, device, name));
    }

    /// <summary>Leaves a Jam.</summary>
    [HttpPost("Jam/{code}/Leave")]
    [Authorize]
    public IActionResult JamLeave([FromRoute] string code)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        var r = _jam.Leave(code, me);
        return r.Error is null ? NoContent() : ToResponse(r);
    }

    /// <summary>Gets the Jam state; returns 204 when unchanged since <paramref name="since"/>. With <paramref name="wait"/> (seconds) the answer comes as soon as something changes.</summary>
    [HttpGet("Jam/{code}")]
    [Authorize]
    public async Task<IActionResult> JamGet([FromRoute] string code, [FromQuery] long since = 0, [FromQuery] int wait = 0, [FromQuery] string? device = null, [FromQuery] string? name = null)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        // a waiting request must not hold up Jellyfin's shutdown
        var stopping = (HttpContext.RequestServices?.GetService(typeof(IHostApplicationLifetime)) as IHostApplicationLifetime)?.ApplicationStopping ?? CancellationToken.None;
        using var end = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted, stopping);
        JamResult r;
        try
        {
            r = await _jam.Wait(code, me, since, TimeSpan.FromSeconds(Math.Clamp(wait, 0, 25)), device, name, end.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            return stopping.IsCancellationRequested ? StatusCode(StatusCodes.Status503ServiceUnavailable) : NoContent();   // NoContent: nobody listens any more
        }

        return r.Error is null && r.State is null ? NoContent() : ToResponse(r);
    }

    /// <summary>Appends tracks (comma separated ids) to the Jam queue.</summary>
    [HttpPost("Jam/{code}/Add")]
    [Authorize]
    public IActionResult JamAdd([FromRoute] string code, [FromQuery] string ids)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        return JamItems(ids, me) is { } parsed ? ToResponse(_jam.Add(code, me, parsed)) : BadRequest();
    }

    /// <summary>Plays these tracks now in the Jam (every member may do that).</summary>
    [HttpPost("Jam/{code}/Play")]
    [Authorize]
    public IActionResult JamPlay([FromRoute] string code, [FromQuery] string ids, [FromQuery] long position = 0, [FromQuery] bool paused = false)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        return JamItems(ids, me) is { } parsed ? ToResponse(_jam.Play(code, me, parsed, position, paused)) : BadRequest();
    }

    /// <summary>Chooses the device that plays the Jam; the owner of another device is asked first.</summary>
    [HttpPost("Jam/{code}/Player")]
    [Authorize]
    public IActionResult JamPlayer([FromRoute] string code, [FromQuery] string device) =>
        !JamAllowed(out var me) || !JamService.IsValidCode(code) ? NotFound() : ToResponse(_jam.Choose(code, me, device ?? string.Empty));

    /// <summary>Answers the question whether the own device may play the Jam.</summary>
    [HttpPost("Jam/{code}/Reply")]
    [Authorize]
    public IActionResult JamReply([FromRoute] string code, [FromQuery] long id, [FromQuery] bool accept) =>
        !JamAllowed(out var me) || !JamService.IsValidCode(code) ? NotFound() : ToResponse(_jam.Reply(code, me, id, accept));

    /// <summary>Host only: removes a member.</summary>
    [HttpPost("Jam/{code}/Kick")]
    [Authorize]
    public IActionResult JamKick([FromRoute] string code, [FromQuery] Guid user) =>
        !JamAllowed(out var me) || !JamService.IsValidCode(code) ? NotFound() : ToResponse(_jam.Kick(code, me, user));

    /// <summary>Host only: invites an account.</summary>
    [HttpPost("Jam/{code}/Invite")]
    [Authorize]
    public IActionResult JamInvite([FromRoute] string code, [FromQuery] Guid user)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        return PerfTiming.Db(() => ListUsers().Any(u => u.Id == user)) && _jamRights.Get(user) != JamRights.Off ? ToResponse(_jam.Invite(code, me, user)) : BadRequest();
    }

    /// <summary>The accounts that can be invited.</summary>
    [HttpGet("Jam/Guests")]
    [Authorize]
    public IActionResult JamGuests()
    {
        if (!JamAllowed(out var me))
        {
            return NotFound();
        }

        return JsonResult(PerfTiming.Db(() => ListUsers().ToList()).Where(u => u.Id != me && _jamRights.Get(u.Id) != JamRights.Off)
            .OrderBy(u => u.Name, StringComparer.CurrentCultureIgnoreCase).Select(u => new { id = u.Id, name = u.Name }).ToList());
    }

    /// <summary>The open invitations of the caller.</summary>
    [HttpGet("Jam/Invites")]
    [Authorize]
    public IActionResult JamInvites() =>
        !JamAllowed(out var me) ? NotFound() : JsonResult(_jam.Invitations(me).Select(i => new { code = i.Code, by = i.By, name = NameOfUser(i.By) }).ToList());

    /// <summary>Declines an invitation.</summary>
    [HttpPost("Jam/{code}/Decline")]
    [Authorize]
    public IActionResult JamDecline([FromRoute] string code)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        _jam.Decline(code, me);
        return NoContent();
    }

    /// <summary>Administrator: what every account may do with the Jam.</summary>
    [HttpGet("Jam/Rights")]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult JamRightsGet() =>
        JsonResult(PerfTiming.Db(() => AllUsers().ToList()).OrderBy(u => u.Username, StringComparer.CurrentCultureIgnoreCase)
            .Select(u => new { id = u.Id, name = u.Username, right = _jamRights.Get(u.Id) }).ToList());

    /// <summary>Administrator: sets the right of one account (full, join or off).</summary>
    [HttpPost("Jam/Rights/{user}")]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult JamRightsSet([FromRoute] Guid user, [FromQuery] string right)
    {
        if (PerfTiming.Db(() => _users.GetUserById(user)) is null)
        {
            return NotFound();
        }

        try
        {
            return _jamRights.Set(user, right) ? NoContent() : BadRequest();
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Music Look: jamrights.json could not be written.");
            return StatusCode(StatusCodes.Status500InternalServerError, new { error = "save_failed" });
        }
    }

    // The ids of a request, only tracks this user may see; null for anything else.
    private List<Guid>? JamItems(string? ids, Guid me)
    {
        var parsed = new List<Guid>();
        foreach (var part in (ids ?? string.Empty).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (!Guid.TryParse(part, out var id) || id == Guid.Empty || parsed.Count >= 200)
            {
                return null;
            }

            if (PerfTiming.Db(() => _library.GetItemById<Audio>(id, me)) is null)
            {
                return null;
            }

            parsed.Add(id);
        }

        return parsed;
    }

    /// <summary>Removes a queue entry.</summary>
    [HttpPost("Jam/{code}/Remove")]
    [Authorize]
    public IActionResult JamRemove([FromRoute] string code, [FromQuery] long seq)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        return ToResponse(_jam.Remove(code, me, seq));
    }

    /// <summary>Advances the queue (compare-and-set on <paramref name="from"/>).</summary>
    [HttpPost("Jam/{code}/Advance")]
    [Authorize]
    public IActionResult JamAdvance([FromRoute] string code, [FromQuery] int from, [FromQuery] int? to = null)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        return ToResponse(_jam.Advance(code, me, from, to));
    }

    /// <summary>Reports the playback position of the current Jam entry (sent by the device that plays it).</summary>
    [HttpPost("Jam/{code}/Report")]
    [Authorize]
    public IActionResult JamReport([FromRoute] string code, [FromQuery] long seq, [FromQuery] long position, [FromQuery] bool paused, [FromQuery] string? device = null, [FromQuery] long? ack = null)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        return ToResponse(_jam.Report(code, me, seq, position, paused, device, ack ?? long.MaxValue));
    }

    /// <summary>Pauses, resumes or seeks (milliseconds) the Jam for everyone (the device that plays it carries the command out).</summary>
    [HttpPost("Jam/{code}/Pause")]
    [Authorize]
    public IActionResult JamPause([FromRoute] string code, [FromQuery] bool? paused = null, [FromQuery] string? device = null, [FromQuery] long? seek = null)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        return ToResponse(_jam.Pause(code, me, paused, device, seek));
    }

    /// <summary>Host only: whether the Jam ends automatically when only one member is left.</summary>
    [HttpPost("Jam/{code}/Settings")]
    [Authorize]
    public IActionResult JamSettings([FromRoute] string code, [FromQuery] bool autoClose)
    {
        if (!JamAllowed(out var me) || !JamService.IsValidCode(code))
        {
            return NotFound();
        }

        return ToResponse(_jam.SetAutoClose(code, me, autoClose));
    }

    private bool JamAllowed(out Guid user)
    {
        user = Guid.Empty;
        if (Plugin.Instance?.Configuration.JamEnabled == false)
        {
            return false;
        }

        var id = CurrentUserId();
        if (id is null)
        {
            return false;
        }

        user = id.Value;
        return _jamRights.Get(user) != JamRights.Off;
    }

    /// <summary>Takes the plays and early leaves the client collected (used for the statistics and for the autoplay choice).</summary>
    [HttpPost("Listen")]
    [Authorize]
    [RequestSizeLimit(65536)]
    public IActionResult ListenPost([FromBody] ListenRequest body)
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        var events = (body?.Events ?? Array.Empty<ListenEvent>()).Take(200).ToList();
        if (events.Count > 0)
        {
            _listen.Add(me.Value, events);
        }

        return NoContent();
    }

    /// <summary>Gets the listening summary of the current account (own counters; other accounts only as numbers).</summary>
    [HttpGet("Listen/Me")]
    [Authorize]
    public IActionResult ListenMe()
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        return JsonResult(_listen.Summary(me.Value));
    }

    /// <summary>Deletes the listening counters of the current account.</summary>
    [HttpDelete("Listen/Me")]
    [Authorize]
    public IActionResult ListenDelete()
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        _listen.Delete(me.Value);
        return NoContent();
    }

    /// <summary>Switches the recording of the current account on or off.</summary>
    [HttpPost("Listen/Me/Recording")]
    [Authorize]
    public IActionResult ListenRecording([FromQuery] bool on)
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        _listen.SetRecording(me.Value, on);
        return NoContent();
    }

    /// <summary>Gets the settings of the current account.</summary>
    [HttpGet("Settings")]
    [Authorize]
    public IActionResult SettingsGet()
    {
        var me = CurrentUserId();
        return me is null ? Unauthorized() : JsonResult(new { values = _settings.Get(me.Value) });
    }

    /// <summary>Changes settings of the current account. Locked settings are ignored.</summary>
    [HttpPost("Settings")]
    [Authorize]
    [RequestSizeLimit(131072)]
    public IActionResult SettingsPost([FromBody] SettingsRequest body)
    {
        var me = CurrentUserId();
        if (me is null)
        {
            return Unauthorized();
        }

        if (body?.Values is null || body.Values.Count > Settings.SettingsStore.MaxKeys)
        {
            return BadRequest();
        }

        var locked = Settings.SettingsStore.Locked(Plugin.Instance?.Configuration.LockedSettings);
        return JsonResult(new { values = _settings.Update(me.Value, body.Values, locked) });
    }

    /// <summary>Gets when the current account marked its titles as favorite (title id to Unix milliseconds).</summary>
    [HttpGet("Liked")]
    [Authorize]
    public IActionResult LikedTimes()
    {
        var me = CurrentUserId();
        return me is null ? Unauthorized() : JsonResult(_liked.Times(me.Value));
    }

    /// <summary>Gets the silence (seconds at the start and at the end) of the given tracks, as far as the scheduled task has measured it.</summary>
    [HttpGet("Gaps")]
    [Authorize]
    public IActionResult GapsGet([FromQuery] string? ids)
    {
        var list = (ids ?? string.Empty)
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(x => Guid.TryParse(x, out var g) ? g.ToString("N") : null)
            .Where(x => x is not null)
            .Select(x => x!)
            .Take(100)
            .ToList();
        return JsonResult(new { gaps = _gaps.Lookup(list), analyzed = _gaps.Count });
    }

    private static readonly string[] CoverExtensions = { ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tbn" };
    private static readonly string[] SidecarExtensions = { ".nfo", ".lrc" };

    /// <summary>
    /// Deletes a duplicate file exactly like Jellyfin does (the file is removed from the disk; needs the deletion right of the user).
    /// If it was the only track of its album folder and the folder holds nothing else than cover images and sidecar files,
    /// those and the then empty album folder are removed as well. The folder is never a library root and never has sub folders or other files.
    /// </summary>
    [HttpPost("Duplicates/Delete")]
    [Authorize]
    public IActionResult DuplicateDelete([FromQuery] Guid id)
    {
        var me = CurrentUserId();
        var user = me is null ? null : PerfTiming.Db(() => _users.GetUserById(me.Value));
        if (user is null)
        {
            return Unauthorized();
        }

        var item = PerfTiming.Db(() => _library.GetItemById<Audio>(id, user));
        if (item is null)
        {
            return NotFound();
        }

        if (!item.CanDelete(user))
        {
            return StatusCode(StatusCodes.Status403Forbidden);
        }

        var file = item.Path;
        var folder = string.IsNullOrEmpty(file) ? null : System.IO.Path.GetDirectoryName(file);
        var parent = item.GetParent();
        var otherTracks = 0;
        try
        {
            using var part = PerfTiming.Db();
            otherTracks = _library.GetItemList(new InternalItemsQuery
            {
                ParentId = item.ParentId,
                IncludeItemTypes = [BaseItemKind.Audio],
                Recursive = true,
                IsVirtualItem = false
            }).Count(x => x.Id != item.Id);
        }
        catch (Exception ex)
        {
            otherTracks = 1;   // unknown: do not touch the folder
            _logger.LogWarning(ex, "Music Look: tracks next to {File} could not be counted, the folder stays.", file);
        }

        using (PerfTiming.Disk())
        {
            _library.DeleteItem(item, new DeleteOptions { DeleteFileLocation = true }, true);
        }


        var removed = 0;
        var folderRemoved = false;
        if (otherTracks == 0 && !string.IsNullOrEmpty(folder) && IsAlbumFolderSafe(folder))
        {
            try
            {
                var entries = System.IO.Directory.GetFileSystemEntries(folder);
                var onlyCovers = entries.All(e =>
                    System.IO.File.Exists(e)
                    && (CoverExtensions.Contains(System.IO.Path.GetExtension(e), StringComparer.OrdinalIgnoreCase)
                        || SidecarExtensions.Contains(System.IO.Path.GetExtension(e), StringComparer.OrdinalIgnoreCase)));
                if (onlyCovers)
                {
                    foreach (var e in entries)
                    {
                        System.IO.File.Delete(e);
                        removed++;
                    }

                    System.IO.Directory.Delete(folder, false);   // throws if something is left: then the folder stays
                    folderRemoved = true;
                }
            }
            catch (Exception ex)
            {
                // Whatever could not be removed stays; the track itself is already deleted.
                _logger.LogWarning(ex, "Music Look: {Folder} could not be removed completely.", folder);
            }
        }

        if (folderRemoved && parent is not null && parent is not CollectionFolder)
        {
            try
            {
                var left = _library.GetItemList(new InternalItemsQuery { ParentId = parent.Id, Recursive = false }).Count;
                if (left == 0)
                {
                    _library.DeleteItem(parent, new DeleteOptions { DeleteFileLocation = false }, true);
                }
            }
            catch (Exception ex)
            {
                // The next library scan removes the empty album.
                _logger.LogWarning(ex, "Music Look: the empty album of {File} could not be removed.", file);
            }
        }

        return JsonResult(new { deleted = true, folderRemoved, filesRemoved = removed });
    }

    // The folder must lie inside a library location and must not be one itself.
    private bool IsAlbumFolderSafe(string folder)
    {
        try
        {
            var full = System.IO.Path.GetFullPath(folder).TrimEnd(System.IO.Path.DirectorySeparatorChar, System.IO.Path.AltDirectorySeparatorChar);
            var inside = false;
            foreach (var root in _library.GetVirtualFolders().SelectMany(v => v.Locations))
            {
                var r = System.IO.Path.GetFullPath(root).TrimEnd(System.IO.Path.DirectorySeparatorChar, System.IO.Path.AltDirectorySeparatorChar);
                if (string.Equals(full, r, StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }

                if (full.StartsWith(r + System.IO.Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
                    || full.StartsWith(r + System.IO.Path.AltDirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                {
                    inside = true;
                }
            }

            return inside;
        }
        catch (Exception)
        {
            return false;
        }
    }

    private Guid? CurrentUserId()
    {
        // "Jellyfin-UserId" is the claim Jellyfin's own authentication handler sets.
        var claim = User.FindFirst("Jellyfin-UserId");
        return claim is not null && Guid.TryParse(claim.Value, out var id) && id != Guid.Empty ? id : null;
    }

    private IActionResult ToResponse(JamResult r)
    {
        if (r.Error is null)
        {
            return r.State is null ? NoContent() : JsonResult(WithNames(r.State));
        }

        return r.Error switch
        {
            "not_found" => NotFound(),
            "forbidden" => Forbid(),
            "rate" => StatusCode(StatusCodes.Status429TooManyRequests),
            _ => BadRequest(new { error = r.Error })
        };
    }

    // Members of one Jam see each other's names (they chose to join the same Jam); the profile picture is fetched by the client from Jellyfin by user id.
    private JamState WithNames(JamState state)
    {
        var names = new Dictionary<string, string>();
        foreach (var id in state.Members)
        {
            names[id.ToString("N")] = NameOfUser(id);
        }

        return state with { Names = names };
    }

    private string NameOfUser(Guid id)
    {
        try
        {
            return PerfTiming.Db(() => _users.GetUserById(id))?.Username ?? string.Empty;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Music Look: the name of user {User} could not be read.", id);
            return string.Empty;   // the client shows a placeholder
        }
    }

    private ContentResult JsonResult(object value) =>
        Content(JsonSerializer.Serialize(value, JsonOptions), "application/json");

    private IActionResult Embedded(string name, string contentType)
    {
        var assembly = typeof(Plugin).Assembly;
        var stream = assembly.GetManifestResourceStream($"{typeof(Plugin).Namespace}.{name}");
        if (stream is null)
        {
            return NotFound();
        }

        Response.Headers["X-Content-Type-Options"] = "nosniff";

        // Die Adresse enthaelt die Version: derselbe Inhalt muss nie wieder geholt werden, ein Update hat eine neue Adresse
        if (Request.Query["v"].ToString() is { Length: > 0 } v && v == Plugin.Instance?.Version.ToString())
        {
            Response.Headers["Cache-Control"] = "public, max-age=31536000, immutable";
        }

        var isText = contentType.StartsWith("text/", StringComparison.Ordinal) || contentType == "application/javascript";
        return File(stream, isText ? contentType + "; charset=utf-8" : contentType);
    }
}

/// <summary>Moves or removes one playlist entry.</summary>
/// <param name="ItemId">Track id expected at the position (protects against a list that has changed meanwhile).</param>
/// <param name="From">Position of the entry among the tracks the user can see.</param>
/// <param name="To">New position after the move, null removes the entry.</param>
public sealed record PlaylistEntryRequest(string? ItemId, int From, int? To);

/// <summary>Request body for the playlist description.</summary>
/// <param name="Description">The new description (empty removes it).</param>
public sealed record PlaylistDetailsRequest(string? Description);

/// <summary>Body of a settings change: key to new value, null removes the key.</summary>
public sealed record SettingsRequest(Dictionary<string, JsonElement>? Values);

/// <summary>Owner and permissions of a playlist as seen by the current user.</summary>
/// <param name="Id">Playlist id.</param>
/// <param name="OwnerId">Owner user id.</param>
/// <param name="OwnerName">Owner user name.</param>
/// <param name="IsOwner">Whether the current user owns the playlist.</param>
/// <param name="CanEdit">Whether the current user may change the playlist.</param>
/// <param name="IsPublic">Whether every user may see the playlist.</param>
/// <param name="SharedWithMe">Whether the playlist was shared with the current user.</param>
/// <param name="CustomCover">Whether the cover was set by a user (otherwise the client builds one from the tracks).</param>
public sealed record PlaylistInfo(
    Guid Id,
    Guid OwnerId,
    string OwnerName,
    bool IsOwner,
    bool CanEdit,
    bool IsPublic,
    bool SharedWithMe,
    bool CustomCover);

/// <summary>Remembers which playlists carry a user-chosen cover (Jellyfin also generates covers automatically).</summary>
internal static class CoverMarkers
{
    private static readonly object Gate = new();
    private static HashSet<Guid>? _ids;

    public static ISet<Guid> Snapshot()
    {
        lock (Gate)
        {
            return new HashSet<Guid>(Load());
        }
    }

    public static void Set(Guid id, bool present)
    {
        lock (Gate)
        {
            var ids = Load();
            var changed = present ? ids.Add(id) : ids.Remove(id);
            if (changed)
            {
                Save(ids);
            }
        }
    }

    private static string? FilePath()
    {
        var folder = Plugin.Instance?.DataFolderPath;
        return string.IsNullOrEmpty(folder) ? null : Path.Combine(folder, "custom-covers.json");
    }

    private static HashSet<Guid> Load()
    {
        if (_ids is not null)
        {
            return _ids;
        }

        var path = FilePath();
        var ids = new HashSet<Guid>();
        foreach (var text in (path is null ? null : JsonFile.Load<List<string>>(path)) ?? new List<string>())
        {
            if (Guid.TryParse(text, out var id))
            {
                ids.Add(id);
            }
        }

        _ids = ids;
        return ids;
    }

    private static void Save(HashSet<Guid> ids)
    {
        try
        {
            var path = FilePath();
            if (path is null)
            {
                return;
            }

            JsonFile.Save(path, ids.Select(i => i.ToString("N")).ToList());
        }
        catch (Exception)
        {
            // logged by JsonFile
        }
    }
}

/// <summary>
/// Keeps the Spotify source (track list and state) of imported playlists, so they can be updated later from any device.
/// One JSON document per playlist; the server stores it unchanged.
/// </summary>
internal static class SpotifySources
{
    private static readonly object Gate = new();
    private static Dictionary<string, string>? _map;

    public static IReadOnlyDictionary<string, string> Snapshot()
    {
        lock (Gate)
        {
            return new Dictionary<string, string>(Load());
        }
    }

    public static string? Get(Guid id)
    {
        lock (Gate)
        {
            return Load().TryGetValue(id.ToString("N"), out var text) ? text : null;
        }
    }

    public static bool Set(Guid id, string json)
    {
        lock (Gate)
        {
            Load()[id.ToString("N")] = json;
            return Save();
        }
    }

    public static bool Remove(Guid id)
    {
        lock (Gate)
        {
            return !Load().Remove(id.ToString("N")) || Save();
        }
    }

    private static string? FilePath()
    {
        var folder = Plugin.Instance?.DataFolderPath;
        return string.IsNullOrEmpty(folder) ? null : Path.Combine(folder, "spotify-sources.json");
    }

    private static Dictionary<string, string> Load()
    {
        if (_map is not null)
        {
            return _map;
        }

        var path = FilePath();
        var map = (path is null ? null : JsonFile.Load<Dictionary<string, string>>(path)) ?? new Dictionary<string, string>();

        _map = map;
        return map;
    }

    private static bool Save()
    {
        try
        {
            var path = FilePath();
            if (path is null || _map is null)
            {
                return false;
            }

            JsonFile.Save(path, _map);
            return true;
        }
        catch (Exception)
        {
            return false;   // logged by JsonFile
        }
    }
}
