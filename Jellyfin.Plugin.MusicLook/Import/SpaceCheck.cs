namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>Space on one storage device.</summary>
public sealed record SpaceResult(IReadOnlyList<string> Folders, long Needed, long? Free)
{
    /// <summary>Gets how many bytes are missing; 0 when it fits or cannot be read.</summary>
    public long Missing => Free is { } f && f < Needed ? Needed - f : 0;
}

/// <summary>Checks the free space before anything is started.</summary>
public static class SpaceCheck
{
    /// <summary>Space that stays free.</summary>
    public const long Reserve = 1L << 30;

    /// <summary>Adds up what folders on the same device need, plus the reserve once per device.</summary>
    public static IReadOnlyList<SpaceResult> Check(IEnumerable<(string Folder, long Bytes)> needs, Func<string, (string Volume, long? Free)> probe) =>
        needs.Select(n => (n.Folder, n.Bytes, Probe: probe(n.Folder)))
            .GroupBy(n => n.Probe.Volume)
            .Select(g => new SpaceResult(g.Select(n => n.Folder).Distinct().ToList(), g.Sum(n => n.Bytes) + Reserve, g.First().Probe.Free))
            .ToList();

    /// <summary>The device a folder is on (longest mount point) and its free space.</summary>
    public static (string Volume, long? Free) Device(string folder)
    {
        var path = Path.GetFullPath(folder);
        while (!Directory.Exists(path) && Path.GetDirectoryName(path) is { Length: > 0 } parent)
        {
            path = parent;
        }

        var volume = path;
        try
        {
            volume = DriveInfo.GetDrives()
                .Select(d => d.Name)
                .Where(m => Inbox.InboxSorter.Inside(path, m))
                .OrderByDescending(m => m.Length)
                .FirstOrDefault() ?? path;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // without the list every folder counts on its own
        }

        try
        {
            return (volume, new DriveInfo(path).AvailableFreeSpace);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return (volume, null);
        }
    }
}
