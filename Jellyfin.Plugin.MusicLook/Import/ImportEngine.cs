using System.Globalization;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Jellyfin.Plugin.MusicLook.Inbox;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>Thrown when a request cannot be done; the message is a short code.</summary>
public sealed class ImportException : Exception
{
    /// <summary>Initializes a new instance of the <see cref="ImportException"/> class.</summary>
    public ImportException(string code)
        : base(code)
    {
    }
}

/// <summary>Planned cuts of a long audiobook.</summary>
public sealed record SplitPreview(IReadOnlyList<double> Parts, IReadOnlyList<double> Cuts, int Forced);

/// <summary>
/// The import queue: takes uploads and files of the inbox, finds their data, writes tags into a copy and moves it into a
/// library. Files that are already in a library are never changed. No Jellyfin dependencies.
/// </summary>
public sealed class ImportEngine
{
    /// <summary>Folder inside the inbox for uploads and working copies.</summary>
    public const string WorkDir = "_Import";

    /// <summary>Folder inside the inbox that keeps the originals.</summary>
    public const string OriginalDir = "_Original";

    /// <summary>Largest accepted upload piece.</summary>
    public const int ChunkSize = 8 * 1024 * 1024;

    private const long MaxFile = 8L << 30;
    private const int MaxJobs = 2000;

    private static readonly string[] Audio = { ".mp3", ".flac", ".m4a", ".m4b", ".ogg", ".opus", ".wav", ".aac", ".wma" };
    private static readonly string[] Sidecars = { ".lrc", ".elrc", ".txt" };
    private static readonly Regex DashSplit = new(@"\s+[-–—]\s+", RegexOptions.Compiled);

    private readonly object _gate = new();
    private readonly Func<ImportOptions> _options;
    private readonly Func<string?> _file;
    private readonly Media _media;
    private readonly IMetadataSource? _online;
    private readonly Func<IReadOnlyList<Wanted>> _playlistTitles;
    private readonly Func<string, CancellationToken, Task<byte[]?>> _cover;
    private readonly Func<string, (string Volume, long? Free)> _device;
    private readonly ILogger? _log;
    private readonly Func<IReadOnlyList<LibraryTitle>>? _library;
    private ImportData? _data;
    private ILookup<string, LibraryTitle>? _titles;

    /// <summary>Initializes a new instance of the <see cref="ImportEngine"/> class.</summary>
    public ImportEngine(
        Func<ImportOptions> options,
        Func<string?> stateFile,
        Media media,
        IMetadataSource? online,
        Func<IReadOnlyList<Wanted>> playlistTitles,
        Func<string, CancellationToken, Task<byte[]?>> cover,
        ILogger? log,
        Func<string, (string Volume, long? Free)>? device = null,
        Func<IReadOnlyList<LibraryTitle>>? library = null)
    {
        _library = library;
        _options = options;
        _file = stateFile;
        _media = media;
        _online = online;
        _playlistTitles = playlistTitles;
        _cover = cover;
        _log = log;
        _device = device ?? SpaceCheck.Device;
    }

    /// <summary>Raised after files were moved into a library.</summary>
    public event Action? Imported;

    private ImportData Data()
    {
        if (_data is null)
        {
            var path = _file();
            _data = (path is null ? null : JsonFile.Load<ImportData>(path)) ?? new ImportData();
            // the server stopped in the middle: start these again
            foreach (var j in _data.Jobs.Where(j => j.State == ImportState.Writing).ToList())
            {
                j.MoveTo(ImportState.Queued);
            }
        }

        return _data;
    }

    private void Save()
    {
        if (_file() is { } path && _data is not null)
        {
            JsonFile.Save(path, _data);
        }
    }

    /// <summary>Runs an action on the state and stores it.</summary>
    public T Change<T>(Func<ImportData, T> action)
    {
        lock (_gate)
        {
            var result = action(Data());
            Save();
            return result;
        }
    }

    /// <summary>Reads from the state.</summary>
    public T Read<T>(Func<ImportData, T> action)
    {
        lock (_gate)
        {
            return action(Data());
        }
    }

    private static ImportJob Find(ImportData d, string id) => d.Jobs.FirstOrDefault(j => j.Id == id) ?? throw new ImportException("unknown");

    private static string NewId() => Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();

    private static void TryDelete(string path)
    {
        try
        {
            File.Delete(path);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or DirectoryNotFoundException)
        {
            // stays for the next cleanup
        }
    }

    private static string Root(ImportOptions o, string kind) => kind switch { "book" => o.Books, "podcast" => o.Podcasts, _ => o.Music };

    /* ---------- folders and space ---------- */

    /// <summary>Whether the inbox and a target can be used; returns a code per problem.</summary>
    public IReadOnlyList<(string Folder, string Problem, long? Free)> CheckFolders()
    {
        var o = _options();
        var list = new List<(string, string, long?)>();
        foreach (var (name, folder) in new[] { ("inbox", o.Inbox), ("music", o.Music), ("book", o.Books), ("podcast", o.Podcasts) })
        {
            if (folder.Length == 0)
            {
                list.Add((name, "unset", null));
                continue;
            }

            var problem = Problem(o, name == "inbox" ? null : folder, folder);
            list.Add((name, problem, Directory.Exists(folder) ? _device(folder).Free : null));
        }

        return list;
    }

    /// <summary>Checks one folder that was typed into the settings and is not saved yet.</summary>
    /// <param name="folder">The path.</param>
    /// <param name="inbox">The inbox folder the target must not overlap; null when the folder is the inbox itself.</param>
    /// <returns>A code (empty: usable) and the free space.</returns>
    public (string Problem, long? Free) CheckFolder(string folder, string? inbox)
    {
        if (folder.Length == 0)
        {
            return ("unset", null);
        }

        // a drive letter or \\server path means nothing to a server that does not run on Windows
        if (!Path.IsPathRooted(folder))
        {
            return ("format", null);
        }

        var problem = Problem(new ImportOptions(inbox ?? string.Empty, string.Empty, string.Empty, string.Empty, false, false), inbox is null ? null : folder, folder);
        return (problem, problem == "missing" ? null : _device(folder).Free);
    }

    private static string Problem(ImportOptions o, string? target, string folder)
    {
        if (!Path.IsPathRooted(folder) || !Directory.Exists(folder))
        {
            return "missing";
        }

        try
        {
            Directory.EnumerateFileSystemEntries(folder).FirstOrDefault();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return "unreadable";
        }

        try
        {
            var probe = Path.Combine(folder, ".musiclook-" + NewId());
            File.WriteAllBytes(probe, Array.Empty<byte>());
            File.Delete(probe);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return "readonly";
        }

        return target is not null && o.Inbox.Length > 0 && (InboxSorter.Inside(target, o.Inbox) || InboxSorter.Inside(o.Inbox, target)) ? "overlap" : string.Empty;
    }

    private void RequireInbox(ImportOptions o)
    {
        if (o.Inbox.Length == 0 || Problem(o, null, o.Inbox).Length > 0)
        {
            throw new ImportException("inbox");
        }
    }

    private void RequireTarget(ImportOptions o, string kind)
    {
        var root = Root(o, kind);
        if (root.Length == 0 || Problem(o, root, root).Length > 0)
        {
            throw new ImportException("target");
        }
    }

    /// <summary>The devices that do not have room, or cannot be read.</summary>
    public IReadOnlyList<SpaceResult> Space(IEnumerable<(string Folder, long Bytes)> needs) =>
        SpaceCheck.Check(needs, _device).Where(r => r.Free is null || r.Missing > 0).ToList();

    private static string Short(SpaceResult r) =>
        string.Join(", ", r.Folders) + ": " + r.Missing.ToString(CultureInfo.InvariantCulture);

    private void RequireSpace(IEnumerable<(string Folder, long Bytes)> needs)
    {
        if (Space(needs).FirstOrDefault(r => r.Missing > 0) is { } r)
        {
            throw new ImportException("space|" + Short(r));
        }
    }

    /* ---------- upload ---------- */

    /// <summary>Announces a file. The same file announced again continues where it stopped.</summary>
    public (string Id, long Offset) Begin(string kind, string name, long size, string batch, string user)
    {
        var o = _options();
        kind = kind is "book" or "podcast" ? kind : "music";
        var display = InboxSorter.Sanitize(name.Replace('\\', '/').Split('/')[^1], "file");
        var ext = Path.GetExtension(name).ToLowerInvariant();
        if (Sidecars.Contains(ext))
        {
            return BeginSidecar(display, ext, size, batch);
        }

        if (!Audio.Contains(ext))
        {
            throw new ImportException("type");
        }

        if (size <= 0 || size > MaxFile)
        {
            throw new ImportException("size");
        }

        RequireInbox(o);
        RequireTarget(o, kind);
        return Change(d =>
        {
            var old = d.Jobs.FirstOrDefault(j => j.State == ImportState.Upload && j.Kind == kind && j.Name == display && j.Size == size);
            if (old is not null)
            {
                old.Batch = batch;
                return (old.Id, File.Exists(old.Source) ? new FileInfo(old.Source).Length : 0);
            }

            if (d.Jobs.Count >= MaxJobs)
            {
                throw new ImportException("full");
            }

            var running = d.Jobs.Where(j => j.State == ImportState.Upload).Sum(j => j.Size - (File.Exists(j.Source) ? new FileInfo(j.Source).Length : 0));
            RequireSpace(new[] { (o.Inbox, running + (2 * size)), (Root(o, kind), size) });
            var id = NewId();
            var folder = Path.Combine(o.Inbox, WorkDir);
            Directory.CreateDirectory(folder);
            d.Jobs.Add(new ImportJob
            {
                Id = id, Kind = kind, Name = display, Size = size, Batch = batch, User = user, State = ImportState.Upload,
                Source = Path.Combine(folder, id + ext), Token = NewId(), Changed = DateTime.UtcNow,
            });
            return (id, 0L);
        });
    }

    // lyrics belong to the audio file of the same name and get its server-side name
    private (string Id, long Offset) BeginSidecar(string display, string ext, long size, string batch)
    {
        if (size < 0 || size > 1 << 20)
        {
            throw new ImportException("size");
        }

        var stem = Path.GetFileNameWithoutExtension(display);
        return Read(d =>
        {
            var owner = d.Jobs.LastOrDefault(j => j.Batch == batch && string.Equals(Path.GetFileNameWithoutExtension(j.Name), stem, StringComparison.OrdinalIgnoreCase))
                        ?? throw new ImportException("nosong");
            return (owner.Id + ext, 0L);
        });
    }

    /// <summary>Appends a piece; the offset must be what the server already has.</summary>
    public async Task<long> Append(string id, long offset, Stream body, CancellationToken token)
    {
        var dot = id.IndexOf('.');
        var sidecar = dot < 0 ? string.Empty : id[dot..].ToLowerInvariant();
        if (dot >= 0 && !Sidecars.Contains(sidecar))
        {
            throw new ImportException("type");
        }

        var (path, size, state) = Read(d =>
        {
            var j = Find(d, dot < 0 ? id : id[..dot]);
            return (j.Source, j.Size, j.State);
        });
        if (sidecar.Length > 0)
        {
            path = Path.ChangeExtension(path, sidecar);
            size = 1 << 20;
        }
        else if (state != ImportState.Upload)
        {
            throw new ImportException("state");
        }

        await using var fs = new FileStream(path, FileMode.OpenOrCreate, FileAccess.Write, FileShare.Read);
        if (fs.Length != offset)
        {
            throw new ImportException("offset|" + fs.Length.ToString(CultureInfo.InvariantCulture));
        }

        fs.Seek(offset, SeekOrigin.Begin);
        var buffer = new byte[81920];
        long got = 0;
        int n;
        while ((n = await body.ReadAsync(buffer, token).ConfigureAwait(false)) > 0)
        {
            got += n;
            if (got > ChunkSize || offset + got > size)
            {
                fs.SetLength(offset);
                throw new ImportException("size");
            }

            await fs.WriteAsync(buffer.AsMemory(0, n), token).ConfigureAwait(false);
        }

        var length = fs.Length;
        if (sidecar.Length == 0)
        {
            Change(d =>
            {
                var j = Find(d, id);
                j.Changed = DateTime.UtcNow;
                if (length == j.Size)
                {
                    j.MoveTo(ImportState.New);
                }

                return true;
            });
        }

        return length;
    }

    /// <summary>Forgets a job. Uploaded pieces are deleted; files the user put into the inbox stay where they are.</summary>
    public void Remove(string id) => Change(d =>
    {
        var j = Find(d, id);
        if (j.State == ImportState.Writing)
        {
            throw new ImportException("busy");
        }

        if (j.Item.Length > 0)
        {
            DeleteFolder(BookWork(j));
        }

        DeleteUpload(j);
        d.Jobs.Remove(j);
        return true;
    });

    private void DeleteUpload(ImportJob j)
    {
        var o = _options();
        if (o.Inbox.Length == 0 || j.Source.Length == 0 || !InboxSorter.Inside(j.Source, Path.Combine(o.Inbox, WorkDir)))
        {
            return;
        }

        TryDelete(j.Source);
        foreach (var ext in Sidecars)
        {
            TryDelete(Path.ChangeExtension(j.Source, ext));
        }
    }

    /// <summary>Removes uploads that were given up and old entries of the list.</summary>
    public void Cleanup(DateTime now) => Change(d =>
    {
        foreach (var j in d.Jobs.Where(j => j.State == ImportState.Upload && now - j.Changed > TimeSpan.FromHours(24)).ToList())
        {
            DeleteUpload(j);
            d.Jobs.Remove(j);
        }

        d.Jobs.RemoveAll(j => j.State is ImportState.Done or ImportState.Duplicate && now - j.Changed > TimeSpan.FromDays(7));
        d.Jobs.RemoveAll(j => j.State is not ImportState.Upload && !File.Exists(j.Source) && j.Targets.Count == 0 && now - j.Changed > TimeSpan.FromMinutes(1) && j.State is not (ImportState.Done or ImportState.Duplicate));
        return true;
    });

    /// <summary>Takes over audio files the user put into the inbox folder. Returns their number.</summary>
    public int ScanInbox(TimeSpan minAge, bool auto, string user)
    {
        var o = _options();
        RequireInbox(o);
        RequireTarget(o, "music");
        return Change(d =>
        {
            var known = d.Jobs.Where(j => j.State is not (ImportState.Done or ImportState.Duplicate)).Select(j => j.Source).ToHashSet(StringComparer.Ordinal);
            var batch = NewId();
            var added = 0;
            var options = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint | FileAttributes.Hidden };
            foreach (var path in Directory.EnumerateFiles(o.Inbox, "*", options).OrderBy(p => p, StringComparer.Ordinal))
            {
                var first = Path.GetRelativePath(o.Inbox, path).Split(Path.DirectorySeparatorChar)[0];
                if (first is WorkDir or OriginalDir or InboxSorter.DuplicatesDir || known.Contains(path) || d.Jobs.Count >= MaxJobs
                    || !Audio.Contains(Path.GetExtension(path).ToLowerInvariant()) || DateTime.UtcNow - File.GetLastWriteTimeUtc(path) < minAge)
                {
                    continue;
                }

                d.Jobs.Add(new ImportJob
                {
                    Id = NewId(), Kind = "music", Name = Path.GetFileName(path), Size = new FileInfo(path).Length, Source = path,
                    Batch = batch, User = user, State = ImportState.Match, Online = o.Online, Auto = auto && o.Auto, Token = NewId(), Changed = DateTime.UtcNow,
                });
                added++;
            }

            return added;
        });
    }

    /// <summary>Starts the matching of uploaded files against the titles of the given links.</summary>
    public int Match(IReadOnlyCollection<string> ids, IReadOnlyList<Wanted> wanted)
    {
        var o = _options();
        var batch = NewId();
        return Change(d =>
        {
            var jobs = d.Jobs.Where(j => ids.Contains(j.Id) && j.State is ImportState.New or ImportState.Ask or ImportState.Failed or ImportState.Duplicate).ToList();
            // matched again without a link: what an earlier link offered still counts
            var titles = wanted.Count > 0 ? wanted : jobs.SelectMany(j => j.Candidates).Where(w => w.Source == "spotify").ToList();
            // the same title from an album and a playlist: the album knows more
            d.Links[batch] = titles.OrderByDescending(w => w.Track > 0).DistinctBy(w => w.SpotifyId.Length > 0 ? w.SpotifyId : w.Title + "\n" + w.Artist).ToList();
            foreach (var j in jobs)
            {
                j.Batch = batch;
                j.MoveTo(ImportState.Match);
                j.Message = string.Empty;
                j.Online = o.Online;
                j.Auto = o.Auto;
                j.Candidates = Array.Empty<Wanted>();
                j.Changed = DateTime.UtcNow;
            }

            return jobs.Count;
        });
    }

    /// <summary>The user decided what a file is (or confirmed the proposal).</summary>
    public void Choose(string id, Wanted wanted, bool split)
    {
        var o = _options();
        Change(d =>
        {
            var j = Find(d, id);
            if (j.Item.Length > 0 || j.State is not (ImportState.Ask or ImportState.Failed or ImportState.Waiting or ImportState.New))
            {
                throw new ImportException("state");
            }

            RequireTarget(o, j.Kind);
            if (wanted.Title.Trim().Length == 0 || wanted.Artist.Trim().Length == 0)
            {
                throw new ImportException("fields");
            }

            j.Proposal = wanted;
            j.Split = split && j.Kind == "book";
            j.Online = o.Online && wanted.Source is "spotify" or "playlist";
            j.MoveTo(ImportState.Queued);
            j.Message = string.Empty;
            j.Changed = DateTime.UtcNow;
            return true;
        });
    }

    /* ---------- work ---------- */

    /// <summary>Does the next piece of work; false when there is nothing to do.</summary>
    public async Task<bool> Step(CancellationToken token)
    {
        var now = DateTime.UtcNow;
        var next = Change(d =>
        {
            foreach (var j in d.Jobs.Where(j => j.State == ImportState.Waiting && j.NotBefore <= now).ToList())
            {
                j.MoveTo(ImportState.Match);
            }

            var match = d.Jobs.FirstOrDefault(j => j.State == ImportState.Match);
            if (match is not null)
            {
                return d.Jobs.Where(j => j.State == ImportState.Match && j.Batch == match.Batch).ToList();
            }

            var queued = d.Jobs.Where(j => j.State == ImportState.Queued && j.NotBefore <= now).OrderBy(j => j.Changed).ThenBy(j => j.Name, StringComparer.OrdinalIgnoreCase).FirstOrDefault();
            if (queued is not null)
            {
                queued.MoveTo(ImportState.Writing);
                return new List<ImportJob> { queued };
            }

            return new List<ImportJob>();
        });
        if (next.Count == 0)
        {
            return false;
        }

        if (next[0].State == ImportState.Match)
        {
            await MatchBatch(next, token).ConfigureAwait(false);
        }
        else
        {
            await Write(next[0], token).ConfigureAwait(false);
        }

        return true;
    }

    private void Set(ImportJob j, string state, string message = "")
    {
        Change(_ =>
        {
            if (!j.MoveTo(state))
            {
                _log?.LogError("Music Look: Import: Wechsel von {From} nach {To} ist nicht erlaubt ({Name})", j.State, state, j.Name);
                return false;
            }

            j.Message = message;
            j.Changed = DateTime.UtcNow;
            return true;
        });
    }

    // an upload is thrown away; a file of the inbox goes to _Duplikate, like the sorter does it
    private void Duplicate(ImportJob j, string? existing, string reason = "duplicate")
    {
        var o = _options();
        if (InboxSorter.Inside(j.Source, Path.Combine(o.Inbox, WorkDir)))
        {
            DeleteUpload(j);
        }
        else if (File.Exists(j.Source))
        {
            var folder = Path.Combine(o.Inbox, InboxSorter.DuplicatesDir);
            Directory.CreateDirectory(folder);
            var kept = InboxSorter.UniquePath(Path.Combine(folder, Path.GetFileName(j.Source)));
            File.Move(j.Source, kept);
            InboxSorter.MoveSidecars(j.Source, kept, _log);
        }

        Set(j, ImportState.Duplicate, existing is null ? reason : reason + "|" + Path.GetFileName(existing));
    }

    private static async Task<string> Sha(string path, CancellationToken token)
    {
        await using var fs = File.OpenRead(path);
        return Convert.ToHexString(await SHA256.HashDataAsync(fs, token).ConfigureAwait(false));
    }

    private static FileHints Hints(ImportJob j, Probed p) => new(Path.GetFileNameWithoutExtension(j.Name), p.Title, p.Artist, p.Seconds);

    // what the file says about itself; shown as "old" and used when nothing better exists
    private static Wanted FromFile(ImportJob j, Probed p)
    {
        var (artist, title, track) = InboxSorter.ParseFilename(Matcher.Clean(Path.GetFileNameWithoutExtension(j.Name)));
        static int Number(string s) => int.TryParse(s.Split('/')[0].Trim(), out var n) && n > 0 ? n : 0;
        return new Wanted
        {
            Title = p.Title.Length > 0 ? p.Title : title, Artist = p.Artist.Length > 0 ? p.Artist : artist ?? string.Empty,
            Album = p.Album, AlbumArtist = p.AlbumArtist, Track = Number(p.Track) > 0 ? Number(p.Track) : track ?? 0, Disc = Number(p.Disc),
            Seconds = p.Seconds, Source = "file",
        };
    }

    /* ---------- titles the library has already ---------- */

    private void ReadLibrary()
    {
        var o = _options();
        _titles = o.Existing == "load" || _library is null
            ? null
            : _library().Where(x => !(o.Books.Length > 0 && InboxSorter.Inside(x.Path, o.Books)) && !(o.Podcasts.Length > 0 && InboxSorter.Inside(x.Path, o.Podcasts)))
                .ToLookup(x => Matcher.Core(x.Wanted.Title), StringComparer.Ordinal);
    }

    /// <summary>The file of the library that is the same recording (title, version, artist, length), or null.</summary>
    private string? Existing(Wanted? wanted, FileHints? file)
    {
        if (_titles is null)
        {
            return null;
        }

        static string? There(IEnumerable<LibraryTitle> list) => list.Select(x => x.Path).FirstOrDefault(File.Exists);
        if (wanted is not null)
        {
            return There(_titles[Matcher.Core(wanted.Title)].Where(x => Organizer.Fits(wanted, x.Wanted)));
        }

        if (file is null)
        {
            return null;
        }

        // not known yet what the file is: every title whose name is in the file name or in the tags is compared like a link
        var text = " " + Matcher.Words(file.Stem) + " " + Matcher.Words(file.TagTitle) + " ";
        var near = _titles.Where(g => g.Key.Length > 0 && text.Contains(" " + g.Key + " ", StringComparison.Ordinal)).SelectMany(g => g).ToList();
        if (near.Count == 0)
        {
            return null;
        }

        var one = new[] { file };
        return There(near.Where(x => Matcher.Assign(one, new[] { x.Wanted })[0].Sure is not null));
    }

    private async Task MatchBatch(List<ImportJob> jobs, CancellationToken token)
    {
        var ready = new List<(ImportJob Job, Probed Probe)>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var j in jobs)
        {
            try
            {
                var probe = await _media.Probe(j.Source, token).ConfigureAwait(false);
                if (probe is null)
                {
                    Set(j, ImportState.Failed, "notaudio");
                    continue;
                }

                var sha = await Sha(j.Source, token).ConfigureAwait(false);
                var duplicate = Read(d => d.Done.TryGetValue(sha, out var done) && File.Exists(done.Target) ? done.Target : null);
                if (duplicate is not null || !seen.Add(sha)
                    || Read(d => d.Jobs.Any(x => x != j && x.Sha == sha && x.Batch != j.Batch && x.State is ImportState.Ask or ImportState.Queued or ImportState.Writing)))
                {
                    j.Sha = sha;
                    Duplicate(j, duplicate);
                    continue;
                }

                j.Sha = sha;
                j.Seconds = probe.Seconds;
                j.Old = FromFile(j, probe);
                ready.Add((j, probe));
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _log?.LogWarning(ex, "Music Look: Import: {Name} konnte nicht gelesen werden", j.Name);
                Set(j, ImportState.Failed, "unreadable");
            }
        }

        var music = ready.Where(r => r.Job.Kind == "music").ToList();
        foreach (var (job, _) in ready.Where(r => r.Job.Kind != "music"))
        {
            // audiobooks and podcasts are never looked up: the user confirms what the file says
            job.Proposal = job.Old;
            job.Candidates = new List<Wanted>();
            Set(job, ImportState.Ask, "confirm");
        }

        if (music.Count == 0)
        {
            return;
        }

        // (jobs of an older version still carry the titles themselves)
        var batch = music[0].Job.Batch;
        var links = Read(d => d.Links.TryGetValue(batch, out var known) ? known : music[0].Job.Candidates.Where(w => w.Source == "spotify").ToList());
        var hints = music.Select(m => Hints(m.Job, m.Probe)).ToList();
        var matches = Matcher.Assign(hints, links).ToList();
        if (music[0].Job.Online)
        {
            var open = Enumerable.Range(0, music.Count).Where(i => matches[i].Sure is null).ToList();
            var second = Matcher.Assign(open.Select(i => hints[i]).ToList(), _playlistTitles());
            for (var k = 0; k < open.Count; k++)
            {
                var i = open[k];
                matches[i] = new Match(second[k].Sure, matches[i].Candidates.Concat(second[k].Candidates).Take(8).ToList());
            }
        }

        // titles of one album get the same album data before anything is written
        var sure = new List<(int Index, Wanted Wanted)>();
        var skip = _options().Existing != "check";
        var there = new Dictionary<ImportJob, string>();
        ReadLibrary();
        var titles = matches.Where(m => m.Sure is not null).Select(m => Song(m.Sure!)).ToHashSet(StringComparer.Ordinal);
        SourceUnavailableException? offline = null;
        for (var i = 0; i < music.Count; i++)
        {
            var (job, probe) = music[i];
            try
            {
                if (Existing(matches[i].Sure, hints[i]) is { } known)
                {
                    if (skip)
                    {
                        Duplicate(job, known, "exists");
                        continue;
                    }

                    there[job] = known;
                }

                if (job.Online && offline is not null)
                {
                    throw offline;   // hundreds of files must not each wait for the same timeout
                }

                var match = matches[i];
                if (match.Sure is { } hit)
                {
                    sure.Add((i, job.Online ? await Enrich(hit, token).ConfigureAwait(false) : hit));
                    job.Online = false;
                    job.Message = "sure";   // shown while the rest is still matched
                    continue;
                }

                var candidates = match.Candidates.ToList();
                var twice = false;
                if (job.Online && _online is not null)
                {
                    var found = await Lookup(hints[i], token).ConfigureAwait(false);
                    if (found.Sure is { } best)
                    {
                        best = await _online.Details(best, token).ConfigureAwait(false);
                        if (!there.ContainsKey(job) && Existing(best, null) is { } same)
                        {
                            if (skip)
                            {
                                Duplicate(job, same, "exists");
                                continue;
                            }

                            there[job] = same;
                        }

                        if (titles.Add(Song(best)))
                        {
                            sure.Add((i, best));
                            matches[i] = found;
                            job.Online = false;
                            job.Message = "sure";
                            continue;
                        }

                        twice = true;
                        candidates.Insert(0, best);
                    }

                    foreach (var f in found.Candidates.Take(3).Where(f => !ReferenceEquals(f, found.Sure)))
                    {
                        candidates.Add(await _online.Details(f, token).ConfigureAwait(false));
                    }
                }

                job.Candidates = candidates;
                job.Proposal = candidates.FirstOrDefault() ?? job.Old;
                Set(job, ImportState.Ask, there.TryGetValue(job, out var file) ? "exists|" + Path.GetFileName(file) : twice ? "twice" : candidates.Count == 0 ? "nomatch" : "choose");
            }
            catch (SourceUnavailableException ex)
            {
                if (offline is null)
                {
                    _log?.LogWarning("Music Look: Import wartet: {Reason}", ex.Message);
                }

                offline = ex;
                job.NotBefore = DateTime.UtcNow.AddMinutes(1);
                Set(job, ImportState.Waiting, "offline");
            }
        }

        var all = Organizer.Harmonize(sure.Select(s => s.Wanted).ToList());
        for (var k = 0; k < sure.Count; k++)
        {
            var job = music[sure[k].Index].Job;
            job.Proposal = all[k];
            job.Candidates = matches[sure[k].Index].Candidates.ToList();
            var asks = there.TryGetValue(job, out var file);
            Set(job, job.Auto && !asks ? ImportState.Queued : ImportState.Ask, asks ? "exists|" + Path.GetFileName(file) : job.Auto ? string.Empty : "sure");
        }

        Change(d => d.Jobs.Any(j => j.Batch == batch && j.State is ImportState.Match or ImportState.Waiting) || d.Links.Remove(batch));
    }

    private static string Song(Wanted w) => Matcher.Core(w.Title) + "|" + Matcher.Markers(w.Title) + "|" + Matcher.Words(Organizer.FirstArtist(w.Artist));

    // asks the online source in every way the file can be read, until one answer is sure
    private async Task<Match> Lookup(FileHints file, CancellationToken token)
    {
        var all = new List<Wanted>();
        foreach (var (artist, title) in Matcher.Queries(file))
        {
            var found = await _online!.Search(artist, title, token).ConfigureAwait(false);
            all.AddRange(found.Where(f => !all.Contains(f)));
            if (Matcher.Assign(new[] { file }, all)[0] is { Sure: not null } match)
            {
                return match;
            }
        }

        return all.Count == 0 ? new Match(null, all) : Matcher.Assign(new[] { file }, all)[0];
    }

    /// <summary>Adds what the online source knows about a title of Spotify.</summary>
    private async Task<Wanted> Enrich(Wanted wanted, CancellationToken token)
    {
        if (_online is null || (wanted.Album.Length > 0 && wanted.Track > 0 && wanted.AlbumArtist.Length > 0 && wanted.Isrc.Length > 0))
        {
            return wanted;
        }

        Wanted? hit = null;
        foreach (var title in new[] { wanted.Title, Matcher.Plain(wanted.Title) }.Distinct())
        {
            var found = await _online.Search(Organizer.FirstArtist(wanted.Artist), title, token).ConfigureAwait(false);
            hit ??= found.Where(f => Organizer.Fits(wanted, f))
                .OrderByDescending(f => wanted.Album.Length > 0 && Matcher.Core(f.Album) == Matcher.Core(wanted.Album))
                .FirstOrDefault();
            if (hit is not null)
            {
                break;
            }
        }

        return hit is null ? wanted : Organizer.Merge(wanted, await _online.Details(hit, token).ConfigureAwait(false));
    }

    /// <summary>Candidates of the online source for a search typed by the user.</summary>
    public async Task<IReadOnlyList<Wanted>> SearchOnline(string text, CancellationToken token)
    {
        if (_online is null || !_options().Online)
        {
            throw new ImportException("offline");
        }

        var found = await _online.Search(string.Empty, text, token).ConfigureAwait(false);
        var list = new List<Wanted>();
        foreach (var f in found.Take(5))
        {
            list.Add(await _online.Details(f, token).ConfigureAwait(false));
        }

        return list;
    }

    /* ---------- writing ---------- */

    private async Task Write(ImportJob job, CancellationToken token)
    {
        try
        {
            if (job.Item.Length > 0)
            {
                await WriteBook(job, token).ConfigureAwait(false);
                return;
            }

            var o = _options();
            RequireInbox(o);
            RequireTarget(o, job.Kind);
            var root = Path.GetFullPath(Root(o, job.Kind));
            var probe = await _media.Probe(job.Source, token).ConfigureAwait(false) ?? throw new ImportException("notaudio");
            if (job.Sha.Length == 0)
            {
                job.Sha = await Sha(job.Source, token).ConfigureAwait(false);
                if (Read(d => d.Done.TryGetValue(job.Sha, out var done) && File.Exists(done.Target)))
                {
                    Duplicate(job, null);
                    return;
                }
            }

            // a title the user picked from a link still lacks what only the online source knows
            if (job.Online && job.Kind == "music" && job.Proposal is { } chosen)
            {
                job.Proposal = SameAlbum(job, await Enrich(chosen, token).ConfigureAwait(false));
                job.Online = false;
            }
            else if (job.Kind == "music" && job.Proposal is { } given)
            {
                job.Proposal = SameAlbum(job, given);
            }

            if (job.Kind == "music" && o.Existing == "skip")
            {
                if (_titles is null)
                {
                    ReadLibrary();   // started again in between
                }

                if (Existing(job.Proposal, null) is { } known && !job.Targets.Contains(known))
                {
                    Duplicate(job, known, "exists");
                    return;
                }
            }

            // left over from a run that was stopped while moving: these are files this job created
            foreach (var old in job.Targets.Where(t => InboxSorter.Inside(t, root)))
            {
                TryDelete(old);
            }

            job.Targets = new List<string>();
            var size = new FileInfo(job.Source).Length;
            if (job.Split && job.Kind == "book" && probe.Seconds > Splitter.MaxPart)
            {
                RequireSpace(new[] { (o.Inbox, 2 * size), (root, 2 * size) });
                await WriteParts(job, o, root, probe, token).ConfigureAwait(false);
            }
            else
            {
                RequireSpace(new[] { (o.Inbox, size), (root, size) });
                if (!await WriteOne(job, o, root, probe, token).ConfigureAwait(false))
                {
                    return;
                }
            }

            var original = Path.Combine(o.Inbox, OriginalDir);
            Directory.CreateDirectory(original);
            var kept = InboxSorter.UniquePath(Path.Combine(original, InboxSorter.Sanitize(job.Name, "file")));
            File.Move(job.Source, kept);
            InboxSorter.MoveSidecars(job.Source, kept, _log);
            Change(d =>
            {
                d.Done[job.Sha] = new ImportDone(job.Targets[0], DateTime.UtcNow, job.Proposal!.SpotifyId);
                job.MoveTo(ImportState.Done);
                job.Message = job.ForcedCuts > 0 ? "forced|" + job.ForcedCuts.ToString(CultureInfo.InvariantCulture) : string.Empty;
                job.Changed = DateTime.UtcNow;
                return true;
            });
            _log?.LogInformation("Music Look: importiert: {Name} -> {Target}", job.Name, job.Targets[0]);
            Imported?.Invoke();
        }
        catch (OperationCanceledException)
        {
            Set(job, ImportState.Queued);
            throw;
        }
        catch (ImportException ex)
        {
            Set(job, ImportState.Failed, ex.Message);
        }
        catch (SourceUnavailableException ex)
        {
            _log?.LogWarning("Music Look: Import wartet: {Reason}", ex.Message);
            job.NotBefore = DateTime.UtcNow.AddMinutes(1);
            Set(job, ImportState.Queued, "offline");
        }
        catch (Exception ex)
        {
            _log?.LogWarning(ex, "Music Look: Import von {Name} fehlgeschlagen", job.Name);
            Set(job, ImportState.Failed, "error|" + ex.Message);
        }
    }

    // titles of one album that were matched together keep one album artist and one cover
    private Wanted SameAlbum(ImportJob job, Wanted w)
    {
        if (w.Album.Length == 0)
        {
            return w;
        }

        var first = Read(d => d.Jobs.FirstOrDefault(x => x != job && x.Batch == job.Batch && x.State == ImportState.Done
            && x.Proposal is { } p && Matcher.Words(p.Album) == Matcher.Words(w.Album))?.Proposal);
        return first is null ? w : w with { Album = first.Album, AlbumArtist = first.AlbumArtist, Cover = first.Cover };
    }

    private static string Work(ImportOptions o, ImportJob job, string suffix)
    {
        var folder = Path.Combine(o.Inbox, WorkDir);
        Directory.CreateDirectory(folder);
        return Path.Combine(folder, job.Id + suffix);
    }

    // the cover of the folder wins, so that an album keeps one picture
    private async Task<string?> Cover(ImportOptions o, ImportJob job, string albumFolder, CancellationToken token)
    {
        var existing = Path.Combine(albumFolder, "cover.jpg");
        if (job.Proposal!.Album.Length > 0 && File.Exists(existing))
        {
            return existing;
        }

        if (job.Proposal.Cover.Length == 0 || await _cover(job.Proposal.Cover, token).ConfigureAwait(false) is not { Length: > 0 } bytes)
        {
            return null;
        }

        var path = Work(o, job, ".cover.jpg");
        await File.WriteAllBytesAsync(path, bytes, token).ConfigureAwait(false);
        return path;
    }

    private void Record(ImportJob job, IReadOnlyList<string> targets) => Change(_ =>
    {
        job.Targets = targets.ToList();
        return true;
    });

    private static void PlaceCover(string? cover, string albumFolder, string album)
    {
        var target = Path.Combine(albumFolder, "cover.jpg");
        if (cover is not null && album.Length > 0 && !File.Exists(target))
        {
            File.Copy(cover, target);
        }
    }

    private async Task<bool> WriteOne(ImportJob job, ImportOptions o, string root, Probed probe, CancellationToken token)
    {
        var (ext, tags) = Media.Kind(probe, Path.GetExtension(job.Source).ToLowerInvariant());
        var w = job.Proposal ?? throw new ImportException("fields");
        if (job.Kind != "music")
        {
            w = AsBook(w);
        }

        job.Proposal = w;
        var (_, albumFolder, target) = Organizer.Target(root, w, ext);
        var work = Work(o, job, ".out" + ext);
        var cover = tags ? await Cover(o, job, albumFolder, token).ConfigureAwait(false) : null;
        try
        {
            var md5 = await _media.AudioMd5(job.Source, token).ConfigureAwait(false);
            if (tags)
            {
                await _media.WriteTags(job.Source, work, w, cover, 0, token).ConfigureAwait(false);
                if (await _media.AudioMd5(work, token).ConfigureAwait(false) != md5)
                {
                    throw new ImportException("audiochanged");
                }
            }
            else
            {
                File.Copy(job.Source, work, true);
            }

            if (File.Exists(target) && await _media.AudioMd5(target, token).ConfigureAwait(false) == md5)
            {
                Duplicate(job, target);
                return false;
            }

            target = InboxSorter.UniquePath(target);
            Directory.CreateDirectory(albumFolder);
            Record(job, new[] { target });
            File.Move(work, target);
            PlaceCover(cover, albumFolder, w.Album);
            InboxSorter.MoveSidecars(job.Source, target, _log);
            return true;
        }
        finally
        {
            TryDelete(work);
            TryDelete(Work(o, job, ".cover.jpg"));
        }
    }

    // author and book take the places of artist and album
    private static Wanted AsBook(Wanted w) => w with { AlbumArtist = w.Artist, Album = w.Album.Length > 0 ? w.Album : w.Title };

    private async Task<(IReadOnlyList<double> Cuts, int Forced)> PlanCuts(string source, Probed probe, CancellationToken token)
    {
        foreach (var (db, seconds) in new[] { (-35, 0.5), (-30, 0.3), (-25, 0.2) })
        {
            var pauses = await _media.Silences(source, db, seconds, token).ConfigureAwait(false);
            var last = db == -25;
            var (cuts, forced) = Splitter.Plan(probe.Seconds, probe.Chapters, pauses,
                (a, b) => last ? _media.Quietest(source, a, b, token).GetAwaiter().GetResult() : (a + b) / 2);
            if (forced.Count == 0 || last)
            {
                return (cuts, forced.Count);
            }
        }

        throw new InvalidOperationException();
    }

    /// <summary>Number and length of the parts an audiobook would be cut into.</summary>
    public async Task<SplitPreview> Preview(string id, CancellationToken token)
    {
        var source = Read(d => Find(d, id).Source);
        var probe = await _media.Probe(source, token).ConfigureAwait(false) ?? throw new ImportException("notaudio");
        var (cuts, forced) = await PlanCuts(source, probe, token).ConfigureAwait(false);
        var bounds = cuts.Prepend(0).Append(probe.Seconds).ToList();
        return new SplitPreview(Enumerable.Range(0, bounds.Count - 1).Select(i => bounds[i + 1] - bounds[i]).ToList(), cuts, forced);
    }

    // cuts the file into an empty folder and checks that every part decodes and nothing is missing
    private async Task<(IReadOnlyList<string> Parts, IReadOnlyList<double> Cuts)> Cut(ImportJob job, Probed probe, string folder, CancellationToken token)
    {
        var (cuts, forced) = await PlanCuts(job.Source, probe, token).ConfigureAwait(false);
        job.ForcedCuts = forced;
        Directory.CreateDirectory(folder);
        var parts = await _media.Segment(job.Source, folder, cuts, token).ConfigureAwait(false);
        if (parts.Count != cuts.Count + 1)
        {
            throw new ImportException("split|count");
        }

        var total = 0.0;
        foreach (var part in parts)
        {
            var length = await _media.Decode(part, token).ConfigureAwait(false);
            if (length > Splitter.MaxPart + 0.1)
            {
                throw new ImportException("split|long");
            }

            total += length;
        }

        if (Math.Abs(total - await _media.Decode(job.Source, token).ConfigureAwait(false)) > 0.1 * Math.Max(1, cuts.Count))
        {
            throw new ImportException("split|length");
        }

        return (parts, cuts);
    }

    // gives the parts their tags and names; a part is deleted as soon as its finished copy exists, so little extra space is needed
    private async Task<List<(string Work, string Name)>> NameParts(IReadOnlyList<string> parts, IReadOnlyList<double> cuts, Probed probe, Wanted w, string? cover, string folder, string ext, bool tags, int number, CancellationToken token)
    {
        var chapters = probe.Chapters.Where(c => c > 1 && c < probe.Seconds - 1).Prepend(0).OrderBy(c => c).ToList();
        var bounds = cuts.Prepend(0).ToList();
        var written = new List<(string Work, string Name)>();
        var perChapter = new Dictionary<int, int>();
        for (var i = 0; i < parts.Count; i++)
        {
            var chapter = chapters.FindLastIndex(c => c <= bounds[i] + 0.01) + 1;
            perChapter[chapter] = perChapter.GetValueOrDefault(chapter) + 1;
            var title = probe.Chapters.Count > 1
                ? string.Create(CultureInfo.InvariantCulture, $"Kapitel {chapter} - Teil {perChapter[chapter]}")
                : string.Create(CultureInfo.InvariantCulture, $"Teil {i + 1} - {w.Title}");
            number++;
            var name = InboxSorter.Sanitize(string.Create(CultureInfo.InvariantCulture, $"{number:000} - {title}"), "Teil") + ext;
            var work = Path.Combine(folder, "out" + i.ToString("0000", CultureInfo.InvariantCulture) + ext);
            if (tags)
            {
                await _media.WriteTags(parts[i], work, w with { Title = title, Track = number, Disc = 0 }, cover, 0, token).ConfigureAwait(false);
                TryDelete(parts[i]);
            }
            else
            {
                File.Move(parts[i], work);
            }

            written.Add((work, name));
        }

        return written;
    }

    private static void DeleteFolder(string folder)
    {
        if (Directory.Exists(folder))
        {
            Directory.Delete(folder, true);
        }
    }

    private async Task WriteParts(ImportJob job, ImportOptions o, string root, Probed probe, CancellationToken token)
    {
        var (ext, tags) = Media.Kind(probe, Path.GetExtension(job.Source).ToLowerInvariant());
        var w = AsBook(job.Proposal ?? throw new ImportException("fields"));
        job.Proposal = w;
        var folder = Work(o, job, ".parts");
        DeleteFolder(folder);
        try
        {
            var (parts, cuts) = await Cut(job, probe, folder, token).ConfigureAwait(false);
            var (_, albumFolder, _) = Organizer.Target(root, w, ext);
            var cover = tags ? await Cover(o, job, albumFolder, token).ConfigureAwait(false) : null;
            // the parts only get the audio: take the picture of the whole file over
            var picture = Work(o, job, ".cover.jpg");
            if (tags && cover is null && probe.HasPicture && await _media.ExtractPicture(job.Source, picture, token).ConfigureAwait(false))
            {
                cover = picture;
            }

            var number = Directory.Exists(albumFolder) ? Directory.EnumerateFiles(albumFolder).Count(f => Audio.Contains(Path.GetExtension(f).ToLowerInvariant())) : 0;
            var written = (await NameParts(parts, cuts, probe, w, cover, folder, ext, tags, number, token).ConfigureAwait(false))
                .Select(x => (x.Work, Target: InboxSorter.UniquePath(Path.Combine(albumFolder, x.Name)))).ToList();
            Directory.CreateDirectory(albumFolder);
            Record(job, written.Select(x => x.Target).ToList());
            foreach (var (work, target) in written)
            {
                File.Move(work, target);
            }

            PlaceCover(cover, albumFolder, w.Album);
            Change(d =>
            {
                var old = d.Playlists.FirstOrDefault(p => p.User == job.User && p.Name == w.Album);
                if (old is null)
                {
                    d.Playlists.Add(new PendingPlaylist(job.Batch, job.User, w.Album, written.Select(x => x.Target).ToList(), DateTime.UtcNow));
                }
                else
                {
                    old.Paths.AddRange(written.Select(x => x.Target));
                }

                return true;
            });
        }
        finally
        {
            TryDelete(Work(o, job, ".cover.jpg"));
            DeleteFolder(folder);
        }
    }

    /* ---------- audiobooks that are in the library already ---------- */

    private static string BookKey(string path) => "book|" + path;

    // where the new folder goes: next to the folder of the file; a file directly in the library stays in the library
    private static string BookParent(string path, bool inRoot)
    {
        var own = Path.GetDirectoryName(Path.GetFullPath(path))!;
        return inRoot ? own : Path.GetDirectoryName(own) ?? own;
    }

    // hidden, so Jellyfin does not read half finished parts; on the same volume, so the finished folder is only renamed
    private static string BookWork(ImportJob j) => Path.Combine(BookParent(j.Source, j.InRoot), ".musiclook-" + j.Id);

    // named like the file; if that folder exists (often it is the folder of the file itself), " (Teile)" is added
    private static string BookFolder(string path, bool inRoot)
    {
        var name = InboxSorter.Sanitize(Path.GetFileNameWithoutExtension(path), "book");
        var target = Path.Combine(BookParent(path, inRoot), name);
        for (var n = 1; Directory.Exists(target) || File.Exists(target); n++)
        {
            target = Path.Combine(BookParent(path, inRoot), name + (n == 1 ? " (Teile)" : string.Create(CultureInfo.InvariantCulture, $" (Teile {n})")));
        }

        return target;
    }

    /// <summary>The folder a book of the library was cut into, if it still exists.</summary>
    public string? CutBefore(string path) => Read(d => d.Done.TryGetValue(BookKey(path), out var done) && Directory.Exists(done.Target) ? done.Target : null);

    /// <summary>Space a book needs while it is cut: the parts, one part twice and a small cover in each.</summary>
    public static long BookNeed(long size, double seconds) =>
        size + (long)(size * Math.Min(1, Splitter.MaxPart / Math.Max(1, seconds))) + ((long)Math.Ceiling(seconds / Splitter.MinPart) * 200_000) + 10_000_000;

    /// <summary>The volume of the new folder and its free space.</summary>
    public (string Volume, long? Free) BookSpace(BookSource b) => _device(BookParent(b.Path, b.InRoot));

    /// <summary>Queues books of the library; nothing is started when the space is not enough for all of them.</summary>
    public int AddBooks(IReadOnlyList<BookSource> books, string user) => Change(d =>
    {
        var waiting = d.Jobs.Where(j => j.Item.Length > 0 && (j.State is ImportState.Queued or ImportState.Writing)).ToList();
        var add = books.DistinctBy(b => b.Path).Where(b => waiting.All(j => j.Source != b.Path)).ToList();
        if (d.Jobs.Count + add.Count > MaxJobs)
        {
            throw new ImportException("full");
        }

        if (add.Select(b => BookParent(b.Path, b.InRoot)).Distinct().FirstOrDefault(p => Problem(new ImportOptions(string.Empty, string.Empty, string.Empty, string.Empty, false, false), null, p).Length > 0) is { } bad)
        {
            throw new ImportException("bookfolder|" + bad);
        }

        RequireSpace(add.Select(b => (BookParent(b.Path, b.InRoot), BookNeed(new FileInfo(b.Path).Length, b.Seconds)))
            .Concat(waiting.Where(j => File.Exists(j.Source)).Select(j => (BookParent(j.Source, j.InRoot), BookNeed(j.Size, j.Seconds)))));
        foreach (var b in add)
        {
            d.Jobs.RemoveAll(j => j.Item.Length > 0 && j.Source == b.Path);   // an earlier try
            var name = Path.GetFileNameWithoutExtension(b.Path);
            d.Jobs.Add(new ImportJob
            {
                Id = NewId(), Kind = "book", Name = Path.GetFileName(b.Path), Size = new FileInfo(b.Path).Length, Source = b.Path, Item = b.Item, InRoot = b.InRoot,
                Seconds = b.Seconds, Split = true, User = user, State = ImportState.Queued, Token = NewId(), Changed = DateTime.UtcNow,
                Proposal = new Wanted { Title = name, Artist = b.Author, AlbumArtist = b.Author, Album = name, Source = "file" },
            });
        }

        return add.Count;
    });

    private static readonly string[] Pictures = { ".jpg", ".jpeg", ".png", ".webp" };

    // the picture of the folder: the usual names, the name of the file, or the only picture there is
    private static string? FolderCover(string path)
    {
        var all = Directory.EnumerateFiles(Path.GetDirectoryName(path)!).Where(f => Pictures.Contains(Path.GetExtension(f).ToLowerInvariant())).OrderBy(f => f, StringComparer.Ordinal).ToList();
        return new[] { Path.GetFileNameWithoutExtension(path), "cover", "folder", "poster", "front", "default" }
            .Select(n => all.FirstOrDefault(f => string.Equals(Path.GetFileNameWithoutExtension(f), n, StringComparison.OrdinalIgnoreCase)))
            .FirstOrDefault(f => f is not null) ?? (all.Count == 1 ? all[0] : null);
    }

    private async Task WriteBook(ImportJob job, CancellationToken token)
    {
        // stopped after the finished folder was put in place
        var folder = job.Targets.FirstOrDefault(Directory.Exists);
        if (folder is null)
        {
            var probe = await _media.Probe(job.Source, token).ConfigureAwait(false) ?? throw new ImportException("notaudio");
            if (probe.Seconds <= Splitter.MaxPart)
            {
                throw new ImportException("short");
            }

            var parent = BookParent(job.Source, job.InRoot);
            RequireSpace(new[] { (parent, BookNeed(new FileInfo(job.Source).Length, probe.Seconds)) });
            var (ext, tags) = Media.Kind(probe, Path.GetExtension(job.Source).ToLowerInvariant());
            var w = job.Proposal ?? throw new ImportException("fields");
            var artist = w.Artist.Length > 0 ? w.Artist : probe.Artist.Length > 0 ? probe.Artist : probe.AlbumArtist;
            job.Proposal = w = w with { Artist = artist, AlbumArtist = artist };
            var work = BookWork(job);
            DeleteFolder(work);
            try
            {
                var (parts, cuts) = await Cut(job, probe, Path.Combine(work, "parts"), token).ConfigureAwait(false);
                var ready = Path.Combine(work, "ready");
                Directory.CreateDirectory(ready);
                var cover = FolderCover(job.Source);
                if (cover is not null)
                {
                    File.Copy(cover, Path.Combine(ready, "Cover" + Path.GetExtension(cover).ToLowerInvariant()));
                }
                else if (probe.HasPicture && await _media.ExtractPicture(job.Source, Path.Combine(ready, "Cover.jpg"), token).ConfigureAwait(false))
                {
                    cover = Path.Combine(ready, "Cover.jpg");
                }

                // inside the files a smaller one is enough
                var small = Path.Combine(work, "small.jpg");
                var picture = cover is not null && await _media.ExtractPicture(cover, small, token, 600).ConfigureAwait(false) ? small : null;
                foreach (var (from, name) in await NameParts(parts, cuts, probe, w, picture, work, ext, tags, 0, token).ConfigureAwait(false))
                {
                    File.Move(from, Path.Combine(ready, name));
                }

                folder = BookFolder(job.Source, job.InRoot);
                Record(job, new[] { folder });
                Directory.Move(ready, folder);
            }
            finally
            {
                DeleteFolder(work);
            }
        }

        Change(d =>
        {
            d.Done[BookKey(job.Source)] = new ImportDone(folder, DateTime.UtcNow, string.Empty);
            job.MoveTo(ImportState.Done);
            job.Message = "cut|" + Path.GetFileName(folder);
            job.Changed = DateTime.UtcNow;
            return true;
        });
        _log?.LogInformation("Music Look: Hörbuch aufgeteilt: {Name} -> {Target}", job.Name, folder);
        Imported?.Invoke();
    }

    /* ---------- originals ---------- */

    /// <summary>Number and size of the kept originals.</summary>
    public (int Files, long Bytes) Originals()
    {
        var folder = Path.Combine(_options().Inbox, OriginalDir);
        if (_options().Inbox.Length == 0 || !Directory.Exists(folder))
        {
            return (0, 0);
        }

        var files = new DirectoryInfo(folder).GetFiles();
        return (files.Length, files.Sum(f => f.Length));
    }

    /// <summary>Deletes the kept originals (only after the user confirmed it).</summary>
    public void DeleteOriginals()
    {
        var o = _options();
        var folder = Path.Combine(o.Inbox, OriginalDir);
        if (o.Inbox.Length == 0 || !Directory.Exists(folder) || InboxSorter.IsLink(folder))
        {
            return;
        }

        foreach (var f in Directory.EnumerateFiles(folder))
        {
            TryDelete(f);
        }
    }
}
