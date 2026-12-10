using System.Text.Json;

namespace Jellyfin.Plugin.MusicLook.Gaps;

/// <summary>Silence found at the start and at the end of one track (centiseconds) and a signature of the file it was measured on.</summary>
internal sealed class GapEntry
{
    /// <summary>Gets or sets the silence at the start in centiseconds.</summary>
    public int L { get; set; }

    /// <summary>Gets or sets the silence at the end in centiseconds.</summary>
    public int T { get; set; }

    /// <summary>Gets or sets the file signature (length xor last write ticks) the values belong to.</summary>
    public long S { get; set; }
}

/// <summary>Remembers the silence at the start and end of tracks (gaps.json in the plugin data folder).</summary>
internal static class GapStore
{
    private static readonly object Gate = new();
    private static Dictionary<string, GapEntry>? _data;

    /// <summary>Gets the number of analyzed tracks.</summary>
    public static int Count
    {
        get
        {
            lock (Gate)
            {
                return Load().Count;
            }
        }
    }

    /// <summary>Tells whether the track was measured on exactly this version of the file.</summary>
    public static bool IsCurrent(string id, long signature)
    {
        lock (Gate)
        {
            return Load().TryGetValue(id, out var e) && e.S == signature;
        }
    }

    /// <summary>Stores a measurement.</summary>
    public static void Set(string id, double lead, double trail, long signature)
    {
        lock (Gate)
        {
            Load()[id] = new GapEntry
            {
                L = (int)Math.Round(Math.Max(0, lead) * 100),
                T = (int)Math.Round(Math.Max(0, trail) * 100),
                S = signature
            };
        }
    }

    /// <summary>Gets lead and trail in seconds for the given track ids (only tracks with a measurement).</summary>
    public static Dictionary<string, double[]> Lookup(IEnumerable<string> ids)
    {
        var result = new Dictionary<string, double[]>();
        lock (Gate)
        {
            var data = Load();
            foreach (var id in ids)
            {
                if (data.TryGetValue(id, out var e))
                {
                    result[id] = new[] { e.L / 100.0, e.T / 100.0 };
                }
            }
        }

        return result;
    }

    /// <summary>Writes the measurements to disk.</summary>
    public static void Save()
    {
        lock (Gate)
        {
            if (_data is null)
            {
                return;
            }

            try
            {
                var path = FilePath();
                if (path is null)
                {
                    return;
                }

                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                System.IO.File.WriteAllText(path, JsonSerializer.Serialize(_data));
            }
            catch (Exception)
            {
                // the next run writes again
            }
        }
    }

    private static string? FilePath()
    {
        var folder = Plugin.Instance?.DataFolderPath;
        return string.IsNullOrEmpty(folder) ? null : Path.Combine(folder, "gaps.json");
    }

    private static Dictionary<string, GapEntry> Load()
    {
        if (_data is not null)
        {
            return _data;
        }

        var data = new Dictionary<string, GapEntry>();
        try
        {
            var path = FilePath();
            if (path is not null && System.IO.File.Exists(path))
            {
                data = JsonSerializer.Deserialize<Dictionary<string, GapEntry>>(System.IO.File.ReadAllText(path)) ?? data;
            }
        }
        catch (Exception)
        {
            // an unreadable file only means that the tracks are measured again
            data = new Dictionary<string, GapEntry>();
        }

        _data = data;
        return data;
    }
}
