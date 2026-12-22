namespace Jellyfin.Plugin.MusicLook.Liked;

/// <summary>
/// Remembers per account when a title was marked as favorite (Jellyfin stores no date) and which value the user chose last,
/// so that a playback report with outdated data can be corrected.
/// </summary>
public sealed class LikedStore
{
    private readonly object _gate = new();
    private readonly Func<string?> _path;
    private readonly Dictionary<(Guid User, Guid Item), bool> _chosen = new();
    private Dictionary<string, Dictionary<string, long>>? _data;

    /// <summary>Initializes a new instance of the <see cref="LikedStore"/> class.</summary>
    /// <param name="path">Returns the file of the store, or null while the plugin is not loaded.</param>
    public LikedStore(Func<string?> path) => _path = path;

    /// <summary>Is called for every saved user data of a title.</summary>
    /// <param name="user">Account.</param>
    /// <param name="item">Title.</param>
    /// <param name="favorite">The favorite value that was just saved.</param>
    /// <param name="byUser">True if the user changed the rating, false for playback reports.</param>
    /// <param name="now">Unix time in milliseconds.</param>
    /// <returns>The value to restore, or null if the saved value is fine.</returns>
    public bool? Saved(Guid user, Guid item, bool favorite, bool byUser, long now)
    {
        lock (_gate)
        {
            if (!byUser)
            {
                return _chosen.TryGetValue((user, item), out var chosen) && chosen != favorite ? chosen : null;
            }

            _chosen[(user, item)] = favorite;
            var data = Load();
            var key = user.ToString("N");
            if (!data.TryGetValue(key, out var mine))
            {
                mine = new Dictionary<string, long>();
                data[key] = mine;
            }

            var id = item.ToString("N");
            var changed = favorite ? mine.TryAdd(id, now) : mine.Remove(id);
            if (changed)
            {
                Save();
            }

            return null;
        }
    }

    /// <summary>Gets the times of one account: title id (N format) to Unix milliseconds.</summary>
    public Dictionary<string, long> Times(Guid user)
    {
        lock (_gate)
        {
            return Load().TryGetValue(user.ToString("N"), out var mine) ? new Dictionary<string, long>(mine) : new Dictionary<string, long>();
        }
    }

    /// <summary>Forgets a deleted account.</summary>
    public void Remove(Guid user)
    {
        lock (_gate)
        {
            if (Load().Remove(user.ToString("N")))
            {
                Save();
            }
        }
    }

    private Dictionary<string, Dictionary<string, long>> Load()
    {
        if (_data is not null)
        {
            return _data;
        }

        var path = _path();
        if (path is null)
        {
            return new Dictionary<string, Dictionary<string, long>>();
        }

        // An I/O error is thrown: we must not overwrite the file with empty data.
        return _data = JsonFile.Load<Dictionary<string, Dictionary<string, long>>>(path) ?? new Dictionary<string, Dictionary<string, long>>();
    }

    private void Save()
    {
        var path = _path();
        if (path is null || _data is null)
        {
            return;
        }

        try
        {
            JsonFile.Save(path, _data);
        }
        catch (Exception)
        {
            // already logged by JsonFile; the order stays in memory until the next change
        }
    }
}
