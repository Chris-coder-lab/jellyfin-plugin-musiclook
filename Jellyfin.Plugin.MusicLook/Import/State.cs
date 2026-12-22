namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>Settings of one import run, read from the plugin configuration.</summary>
public sealed record ImportOptions(string Inbox, string Music, string Books, string Podcasts, bool Online, bool Auto);

/// <summary>One file on its way into a library.</summary>
public sealed class ImportJob
{
    /// <summary>Gets or sets the id chosen by the server.</summary>
    public string Id { get; set; } = string.Empty;

    /// <summary>Gets or sets the kind: music, book or podcast.</summary>
    public string Kind { get; set; } = "music";

    /// <summary>Gets or sets the file name as the user knows it (never used as a path).</summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>Gets or sets the announced size.</summary>
    public long Size { get; set; }

    /// <summary>Gets or sets the file that is worked on.</summary>
    public string Source { get; set; } = string.Empty;

    /// <summary>Gets or sets the state: upload, new, match, ask, queued, waiting, done, duplicate, failed.</summary>
    public string State { get; set; } = "new";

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
    public List<Wanted> Candidates { get; set; } = new();

    /// <summary>Gets or sets a value indicating whether the sources are asked when it is applied.</summary>
    public bool Online { get; set; }

    /// <summary>Gets or sets a value indicating whether a sure match is applied without asking.</summary>
    public bool Auto { get; set; }

    /// <summary>Gets or sets a value indicating whether a long audiobook is cut into parts.</summary>
    public bool Split { get; set; }

    /// <summary>Gets or sets the group of files that were matched together.</summary>
    public string Batch { get; set; } = string.Empty;

    /// <summary>Gets or sets the user who started the import.</summary>
    public string User { get; set; } = string.Empty;

    /// <summary>Gets or sets the files this job is creating, recorded before they are moved.</summary>
    public List<string> Targets { get; set; } = new();

    /// <summary>Gets or sets how many cuts were not inside a pause.</summary>
    public int ForcedCuts { get; set; }

    /// <summary>Gets or sets the key that allows listening to this file.</summary>
    public string Token { get; set; } = string.Empty;

    /// <summary>Gets or sets the time of creation or the last upload.</summary>
    public DateTime Changed { get; set; }

    /// <summary>Gets or sets the earliest next attempt while waiting.</summary>
    public DateTime NotBefore { get; set; }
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

    /// <summary>Gets or sets imported checksums.</summary>
    public Dictionary<string, ImportDone> Done { get; set; } = new();

    /// <summary>Gets or sets playlists that wait for a library scan.</summary>
    public List<PendingPlaylist> Playlists { get; set; } = new();
}
