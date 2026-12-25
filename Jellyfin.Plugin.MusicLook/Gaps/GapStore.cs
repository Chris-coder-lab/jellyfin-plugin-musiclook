namespace Jellyfin.Plugin.MusicLook.Gaps;

/// <summary>Silence found at the start and at the end of one track (centiseconds) and a signature of the file it was measured on.</summary>
public sealed class GapEntry
{
    /// <summary>Gets the silence at the start in centiseconds.</summary>
    public int L { get; init; }

    /// <summary>Gets the silence at the end in centiseconds.</summary>
    public int T { get; init; }

    /// <summary>Gets the file signature (length xor last write ticks) the values belong to.</summary>
    public long S { get; init; }
}

/// <summary>Remembers the silence at the start and end of tracks (gaps.json in the plugin data folder).</summary>
public sealed class GapStore : JsonStore<Dictionary<string, GapEntry>>
{
    /// <summary>Initializes a new instance of the <see cref="GapStore"/> class.</summary>
    /// <param name="path">Returns the file of the store, or null while the plugin is not loaded.</param>
    public GapStore(Func<string?> path)
        : base(path)
    {
    }

    /// <summary>Gets the number of analyzed tracks.</summary>
    public int Count
    {
        get
        {
            lock (Gate)
            {
                return Data.Count;
            }
        }
    }

    /// <summary>Tells whether the track was measured on exactly this version of the file.</summary>
    public bool IsCurrent(string id, long signature)
    {
        lock (Gate)
        {
            return Data.TryGetValue(id, out var e) && e.S == signature;
        }
    }

    /// <summary>Stores a measurement.</summary>
    public void Set(string id, double lead, double trail, long signature)
    {
        lock (Gate)
        {
            Data[id] = new GapEntry
            {
                L = (int)Math.Round(Math.Max(0, lead) * 100),
                T = (int)Math.Round(Math.Max(0, trail) * 100),
                S = signature
            };
        }
    }

    /// <summary>Gets lead and trail in seconds for the given track ids (only tracks with a measurement).</summary>
    public IReadOnlyDictionary<string, double[]> Lookup(IEnumerable<string> ids)
    {
        var result = new Dictionary<string, double[]>();
        lock (Gate)
        {
            var data = Data;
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

    /// <summary>Drops the measurements of all tracks that are not in the given set.</summary>
    public void Keep(IReadOnlySet<string> ids)
    {
        lock (Gate)
        {
            var data = Data;
            foreach (var id in data.Keys.Where(k => !ids.Contains(k)).ToList())
            {
                data.Remove(id);
            }
        }
    }

    /// <summary>Writes the measurements to disk; after a failure the next run writes again.</summary>
    public void Write()
    {
        lock (Gate)
        {
            TrySave();
        }
    }
}
