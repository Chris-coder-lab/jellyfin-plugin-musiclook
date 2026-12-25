namespace Jellyfin.Plugin.MusicLook.Jam;

/// <summary>What the administrator allows single accounts (jamrights.json). An account without an entry may start and join.</summary>
public sealed class JamRights : JsonStore<Dictionary<string, string>>
{
    /// <summary>May start and join.</summary>
    public const string Full = "full";

    /// <summary>May only join.</summary>
    public const string Join = "join";

    /// <summary>No Jam at all.</summary>
    public const string Off = "off";

    /// <summary>Initializes a new instance of the <see cref="JamRights"/> class.</summary>
    /// <param name="path">Returns the file of the store, or null while the plugin is not loaded.</param>
    public JamRights(Func<string?> path)
        : base(path)
    {
    }

    /// <summary>The right of one account.</summary>
    public string Get(Guid user)
    {
        try
        {
            lock (Gate)
            {
                return Data.TryGetValue(user.ToString("N"), out var right) && right is Join or Off ? right : Full;
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return Off;   // unreadable: rather nobody than somebody who was locked out
        }
    }

    /// <summary>Stores the right of one account; false for an unknown right.</summary>
    public bool Set(Guid user, string? right)
    {
        if (right is not (Full or Join or Off))
        {
            return false;
        }

        lock (Gate)
        {
            if (right == Full)
            {
                Data.Remove(user.ToString("N"));
            }
            else
            {
                Data[user.ToString("N")] = right;
            }

            Save();
        }

        return true;
    }
}
