namespace Jellyfin.Plugin.MusicLook.Liked;

/// <summary>
/// Remembers per account when a title was marked as favorite (Jellyfin stores no date) and which value the user chose last,
/// so that a playback report with outdated data can be corrected.
/// </summary>
public sealed class LikedStore : JsonStore<Dictionary<string, Dictionary<string, long>>>
{
    private readonly Dictionary<(Guid User, Guid Item), bool> _chosen = new();

    /// <summary>Initializes a new instance of the <see cref="LikedStore"/> class.</summary>
    /// <param name="path">Returns the file of the store, or null while the plugin is not loaded.</param>
    public LikedStore(Func<string?> path)
        : base(path)
    {
    }

    /// <summary>Is called for every saved user data of a title.</summary>
    /// <param name="user">Account.</param>
    /// <param name="item">Title.</param>
    /// <param name="favorite">The favorite value that was just saved.</param>
    /// <param name="byUser">True if the user changed the rating, false for playback reports.</param>
    /// <param name="now">Unix time in milliseconds.</param>
    /// <returns>The value to restore, or null if the saved value is fine.</returns>
    public bool? Saved(Guid user, Guid item, bool favorite, bool byUser, long now)
    {
        lock (Gate)
        {
            if (!byUser)
            {
                return _chosen.TryGetValue((user, item), out var chosen) && chosen != favorite ? chosen : null;
            }

            _chosen[(user, item)] = favorite;
            var data = Data;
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
                TrySave();
            }

            return null;
        }
    }

    /// <summary>Gets the times of one account: title id (N format) to Unix milliseconds.</summary>
    public IReadOnlyDictionary<string, long> Times(Guid user)
    {
        lock (Gate)
        {
            return Data.TryGetValue(user.ToString("N"), out var mine) ? new Dictionary<string, long>(mine) : new Dictionary<string, long>();
        }
    }

    /// <summary>Forgets a deleted account.</summary>
    public void Remove(Guid user)
    {
        lock (Gate)
        {
            if (Data.Remove(user.ToString("N")))
            {
                TrySave();
            }
        }
    }
}
