namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>Settings of one import run, read from the plugin configuration.</summary>
/// <param name="Existing">What happens to titles the library has already: skip, check or load.</param>
public sealed record ImportOptions(string Inbox, string Music, string Books, string Podcasts, bool Online, bool Auto, string Existing = "skip");

/// <summary>A title that is in the library.</summary>
public sealed record LibraryTitle(Wanted Wanted, string Path);

/// <summary>A long audiobook of the library that is cut into parts.</summary>
/// <param name="Item">Id of the item in Jellyfin.</param>
/// <param name="Path">The file; it is only read.</param>
/// <param name="InRoot">Whether the file lies directly in the library folder.</param>
/// <param name="Author">Author as Jellyfin knows it.</param>
/// <param name="Seconds">Length.</param>
public sealed record BookSource(string Item, string Path, bool InRoot, string Author, double Seconds);

/// <summary>The states of an import job (as text, because import.json and the browser use them) and the allowed changes.</summary>
public static class ImportState
{
    /// <summary>Pieces of the file are arriving.</summary>
    public const string Upload = "upload";

    /// <summary>Complete, not looked at yet.</summary>
    public const string New = "new";

    /// <summary>Waits for or is in the matching.</summary>
    public const string Match = "match";

    /// <summary>The user has to decide.</summary>
    public const string Ask = "ask";

    /// <summary>Decided, waits to be written.</summary>
    public const string Queued = "queued";

    /// <summary>Is being written.</summary>
    public const string Writing = "writing";

    /// <summary>A source could not be reached, tried again later.</summary>
    public const string Waiting = "waiting";

    /// <summary>In the library.</summary>
    public const string Done = "done";

    /// <summary>Was in the library already.</summary>
    public const string Duplicate = "duplicate";

    /// <summary>Did not work.</summary>
    public const string Failed = "failed";

    private static readonly IReadOnlyDictionary<string, IReadOnlyList<string>> Next = new Dictionary<string, IReadOnlyList<string>>
    {
        [Upload] = new[] { New },
        [New] = new[] { Match, Queued },
        [Match] = new[] { Ask, Queued, Waiting, Duplicate, Failed },
        [Ask] = new[] { Match, Queued },
        [Queued] = new[] { Writing },
        [Writing] = new[] { Done, Queued, Duplicate, Failed },   // queued: stopped or a source is offline
        [Waiting] = new[] { Match, Queued },
        [Done] = Array.Empty<string>(),
        [Duplicate] = new[] { Match },
        [Failed] = new[] { Match, Queued }
    };

    /// <summary>Whether the text is a state.</summary>
    /// <param name="state">The text.</param>
    /// <returns>True for a known state.</returns>
    public static bool Known(string? state) => state is not null && Next.ContainsKey(state);

    /// <summary>Whether a job may change from one state to another.</summary>
    /// <param name="from">Current state.</param>
    /// <param name="to">Wanted state.</param>
    /// <returns>True if the change is allowed.</returns>
    public static bool Allowed(string from, string to) => Next.TryGetValue(from, out var list) && list.Contains(to);
}

/// <summary>One file on its way into a library.</summary>
public sealed class ImportJob
{
    private string _state = ImportState.New;

    /// <summary>Gets the id chosen by the server.</summary>
    public string Id { get; init; } = string.Empty;

    /// <summary>Gets the kind: music, book or podcast.</summary>
    public string Kind { get; init; } = "music";

    /// <summary>Gets the file name as the user knows it (never used as a path).</summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>Gets the announced size.</summary>
    public long Size { get; init; }

    /// <summary>Gets the file that is worked on.</summary>
    public string Source { get; init; } = string.Empty;

    /// <summary>Gets the state, see <see cref="ImportState"/>. It changes only through <see cref="MoveTo"/>.</summary>
    public string State
    {
        get => _state;
        init => _state = ImportState.Known(value) ? value : ImportState.Failed;
    }

    /// <summary>Gets or sets the reason of the state as a short code, optionally followed by a detail.</summary>
    public string Message { get; set; } = string.Empty;

    /// <summary>Gets or sets the checksum of the original file.</summary>
    public string Sha { get; set; } = string.Empty;

    /// <summary>Gets or sets the measured length.</summary>
    public double Seconds { get; set; }

    /// <summary>Gets or sets what will be written.</summary>
    public Wanted? Proposal { get; set; }

    /// <summary>Gets or sets the data before (tags of the file), shown next to the proposal.</summary>
    public Wanted? Old { get; set; }

    /// <summary>Gets or sets possible titles.</summary>
    public IReadOnlyList<Wanted> Candidates { get; set; } = Array.Empty<Wanted>();

    /// <summary>Gets or sets a value indicating whether the sources are asked when it is applied.</summary>
    public bool Online { get; set; }

    /// <summary>Gets or sets a value indicating whether a sure match is applied without asking.</summary>
    public bool Auto { get; set; }

    /// <summary>Gets or sets a value indicating whether a long audiobook is cut into parts.</summary>
    public bool Split { get; set; }

    /// <summary>Gets or sets the group of files that were matched together.</summary>
    public string Batch { get; set; } = string.Empty;

    /// <summary>Gets the user who started the import.</summary>
    public string User { get; init; } = string.Empty;

    /// <summary>Gets or sets the files this job is creating, recorded before they are moved.</summary>
    public IReadOnlyList<string> Targets { get; set; } = Array.Empty<string>();

    /// <summary>Gets or sets how many cuts were not inside a pause.</summary>
    public int ForcedCuts { get; set; }

    /// <summary>Gets the Jellyfin item of an audiobook that is cut on the server; empty for uploads and files of the inbox.</summary>
    public string Item { get; init; } = string.Empty;

    /// <summary>Gets a value indicating whether that file lies directly in the library folder.</summary>
    public bool InRoot { get; init; }

    /// <summary>Gets the key that allows listening to this file.</summary>
    public string Token { get; init; } = string.Empty;

    /// <summary>Gets or sets the time of creation or the last upload.</summary>
    public DateTime Changed { get; set; }

    /// <summary>Gets or sets the earliest next attempt while waiting.</summary>
    public DateTime NotBefore { get; set; }

    /// <summary>Changes the state if that is allowed.</summary>
    /// <param name="state">The new state.</param>
    /// <returns>False if the change is not allowed; nothing is changed then.</returns>
    public bool MoveTo(string state)
    {
        if (!ImportState.Allowed(_state, state))
        {
            return false;
        }

        _state = state;
        return true;
    }
}

/// <summary>A file that was imported before.</summary>
public sealed record ImportDone(string Target, DateTime At, string SpotifyId);

/// <summary>A playlist that is created as soon as the library knows all its files.</summary>
public sealed record PendingPlaylist(string Batch, string User, string Name, List<string> Paths, DateTime At);

/// <summary>Content of import.json.</summary>
public sealed class ImportData
{
    /// <summary>Gets or sets the files.</summary>
    public List<ImportJob> Jobs { get; set; } = new();

    /// <summary>Gets or sets the titles of the links of a batch, as long as files of it are matched (once per batch, not per file).</summary>
    public Dictionary<string, List<Wanted>> Links { get; set; } = new();

    /// <summary>Gets or sets imported checksums.</summary>
    public Dictionary<string, ImportDone> Done { get; set; } = new();

    /// <summary>Gets or sets playlists that wait for a library scan.</summary>
    public List<PendingPlaylist> Playlists { get; set; } = new();
}
