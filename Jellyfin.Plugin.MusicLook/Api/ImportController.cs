using System.Text.Json;
using Jellyfin.Plugin.MusicLook.Configuration;
using Jellyfin.Plugin.MusicLook.Import;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.MusicLook.Api;

/// <summary>The music import. Administrators only; listening and cover pictures use the key of the single file.</summary>
[ApiController]
[Route("MusicLook/Import")]
[Authorize(Policy = "RequiresElevation")]
public class ImportController : ControllerBase
{
    private const int MaxBody = 2_000_000;

    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
    private static readonly HttpClient Covers = new(new SocketsHttpHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(20), MaxResponseContentBufferSize = 10 * 1024 * 1024 };

    private readonly ImportEngine _engine;

    /// <summary>Initializes a new instance of the <see cref="ImportController"/> class.</summary>
    public ImportController(ImportEngine engine) => _engine = engine;

    private ContentResult Reply(object value) => Content(JsonSerializer.Serialize(value, Web), "application/json");

    private IActionResult Fail(Exception ex) => ex switch
    {
        ImportException => BadRequest(new { error = ex.Message }),
        SourceUnavailableException => StatusCode(StatusCodes.Status502BadGateway, new { error = "offline" }),
        JsonException => BadRequest(new { error = "json" }),
        IOException or UnauthorizedAccessException or InvalidDataException => StatusCode(StatusCodes.Status500InternalServerError, new { error = "error|" + ex.Message }),
        _ => throw ex,
    };

    private async Task<IActionResult> Try(Func<Task<IActionResult>> action)
    {
        try
        {
            return await action().ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is ImportException or SourceUnavailableException or JsonException or IOException or UnauthorizedAccessException or InvalidDataException)
        {
            return Fail(ex);
        }
    }

    private Task<IActionResult> Try(Func<IActionResult> action) => Try(() => Task.FromResult(action()));

    private string UserId() => User.FindFirst("Jellyfin-UserId")?.Value ?? string.Empty;

    private async Task<T> Body<T>()
    {
        using var buffer = new MemoryStream();
        var block = new byte[81920];
        int n;
        while ((n = await Request.Body.ReadAsync(block, HttpContext.RequestAborted).ConfigureAwait(false)) > 0)
        {
            buffer.Write(block, 0, n);
            if (buffer.Length > MaxBody)
            {
                throw new ImportException("size");
            }
        }

        return JsonSerializer.Deserialize<T>(buffer.ToArray(), Web) ?? throw new ImportException("json");
    }

    /// <summary>The list of files with their state.</summary>
    [HttpGet("State")]
    public Task<IActionResult> State() => Try(() =>
    {
        var c = Plugin.Instance?.Configuration;
        var (files, bytes) = _engine.Originals();
        var jobs = _engine.Read(d => d.Jobs.Select(j => new
        {
            j.Id, j.Kind, j.Name, j.State, j.Message, j.Size, j.Seconds, j.Proposal, j.Old, j.Split, j.Token,
            candidates = j.State is ImportState.Ask or ImportState.Failed ? j.Candidates.Take(8).ToList() : new List<Wanted>(),
        }).ToList());
        return Reply(new { online = c?.ImportOnline ?? false, auto = c?.ImportAuto ?? true, jobs, originals = new { files, bytes } });
    });

    /// <summary>Folders: present, readable, writable, free space.</summary>
    [HttpGet("Check")]
    public Task<IActionResult> Check() => Try(() => Reply(_engine.CheckFolders().Select(x => new { folder = x.Folder, problem = x.Problem, free = x.Free })));

    /// <summary>The same check for one folder that is typed in but not saved yet.</summary>
    [HttpPost("Check")]
    public Task<IActionResult> CheckFolder() => Try(async () =>
    {
        var r = await Body<FolderRequest>().ConfigureAwait(false);
        var (problem, free) = _engine.CheckFolder(ConfigRules.Text(r.Path, 1000), r.Inbox is null ? null : ConfigRules.Text(r.Inbox, 1000));
        return Reply(new { problem, free, windows = OperatingSystem.IsWindows() });
    });

    /// <summary>Announces a file; answers with its id and where to continue.</summary>
    [HttpPost("Upload")]
    public Task<IActionResult> Begin() => Try(async () =>
    {
        var r = await Body<UploadRequest>().ConfigureAwait(false);
        var (id, offset) = _engine.Begin(r.Kind ?? "music", r.Name ?? string.Empty, r.Size, r.Batch ?? string.Empty, UserId());
        return Reply(new { id, offset });
    });

    /// <summary>One piece of a file (at most 8 MB).</summary>
    [HttpPut("Upload/{id}")]
    [RequestSizeLimit(ImportEngine.ChunkSize + 1024)]
    public Task<IActionResult> Append([FromRoute] string id, [FromQuery] long offset) => Try(async () =>
        Reply(new { offset = await _engine.Append(id, offset, Request.Body, HttpContext.RequestAborted).ConfigureAwait(false) }));

    /// <summary>Removes an entry; library files are never touched.</summary>
    [HttpDelete("Job/{id}")]
    public Task<IActionResult> Remove([FromRoute] string id) => Try(() =>
    {
        _engine.Remove(id);
        return NoContent();
    });

    /// <summary>Takes over the files of the import folder.</summary>
    [HttpPost("Scan")]
    public Task<IActionResult> Scan() => Try(() => Reply(new { added = _engine.ScanInbox(TimeSpan.FromSeconds(5), true, UserId()) }));

    /// <summary>Matches files against the titles of the given links.</summary>
    [HttpPost("Match")]
    public Task<IActionResult> Match() => Try(async () =>
    {
        var r = await Body<MatchRequest>().ConfigureAwait(false);
        var wanted = (r.Lists ?? Array.Empty<LinkList>()).Take(20).SelectMany(l => l.ToWanted()).ToList();
        return Reply(new { files = _engine.Match(r.Ids ?? Array.Empty<string>(), wanted) });
    });

    /// <summary>The administrator confirms or corrects what a file is.</summary>
    [HttpPost("Job/{id}/Apply")]
    public Task<IActionResult> Apply([FromRoute] string id) => Try(async () =>
    {
        var r = await Body<ApplyRequest>().ConfigureAwait(false);
        _engine.Choose(id, r.Wanted ?? throw new ImportException("fields"), r.Split);
        return NoContent();
    });

    /// <summary>Own search at the online source.</summary>
    [HttpGet("Search")]
    public Task<IActionResult> Search([FromQuery] string q) => Try(async () =>
        string.IsNullOrWhiteSpace(q) || q.Length > 200
            ? Reply(Array.Empty<Wanted>())
            : Reply(await _engine.SearchOnline(q, HttpContext.RequestAborted).ConfigureAwait(false)));

    /// <summary>Number and length of the parts of a long audiobook.</summary>
    [HttpGet("Job/{id}/Preview")]
    public Task<IActionResult> Preview([FromRoute] string id) => Try(async () => Reply(await _engine.Preview(id, HttpContext.RequestAborted).ConfigureAwait(false)));

    /// <summary>Deletes the kept originals.</summary>
    [HttpDelete("Originals")]
    public Task<IActionResult> DeleteOriginals() => Try(() =>
    {
        _engine.DeleteOriginals();
        return NoContent();
    });

    private ImportJob? ByToken(string id, string token) =>
        string.IsNullOrEmpty(token) ? null : _engine.Read(d => d.Jobs.FirstOrDefault(j => j.Id == id && j.Token == token));

    /// <summary>The file before it is confirmed (the audio element cannot send a login, so the key of the file is used).</summary>
    [HttpGet("Job/{id}/Audio")]
    [AllowAnonymous]
    public IActionResult Audio([FromRoute] string id, [FromQuery] string token)
    {
        var job = ByToken(id, token);
        if (job is null || job.State == ImportState.Upload || !System.IO.File.Exists(job.Source))
        {
            return NotFound();
        }

        var type = Path.GetExtension(job.Source).ToLowerInvariant() switch
        {
            ".mp3" => "audio/mpeg", ".flac" => "audio/flac", ".m4a" or ".m4b" => "audio/mp4", ".ogg" or ".opus" => "audio/ogg", ".wav" => "audio/wav", _ => "application/octet-stream",
        };
        return PhysicalFile(job.Source, type, true);
    }

    /// <summary>Cover of the proposal (i = -1) or of a candidate, loaded by the server.</summary>
    [HttpGet("Job/{id}/Cover")]
    [AllowAnonymous]
    public async Task<IActionResult> Cover([FromRoute] string id, [FromQuery] string token, [FromQuery] int i = -1)
    {
        var job = ByToken(id, token);
        var wanted = job is null ? null : i < 0 ? job.Proposal : job.Candidates.ElementAtOrDefault(i);
        var bytes = wanted is null ? null : await ImportService.LoadCover(Covers, wanted.Cover, HttpContext.RequestAborted).ConfigureAwait(false);
        return bytes is null ? NotFound() : File(bytes, "image/jpeg");
    }

    /// <summary>A folder to check; Inbox is null for the inbox folder itself.</summary>
    public sealed record FolderRequest(string? Path, string? Inbox);

    /// <summary>Announcement of a file.</summary>
    public sealed record UploadRequest(string? Kind, string? Name, long Size, string? Batch);

    /// <summary>Files and the links they belong to.</summary>
    public sealed record MatchRequest(string[]? Ids, LinkList[]? Lists);

    /// <summary>What a file is.</summary>
    public sealed record ApplyRequest(Wanted? Wanted, bool Split);
}
