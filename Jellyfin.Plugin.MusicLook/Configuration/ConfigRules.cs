namespace Jellyfin.Plugin.MusicLook.Configuration;

/// <summary>Checks for the values of the plugin configuration. A bad value never stops the plugin: it becomes a safe one.</summary>
public static class ConfigRules
{
    /// <summary>A hex colour like #1ed760, otherwise the default.</summary>
    /// <param name="value">The value.</param>
    /// <returns>A valid colour.</returns>
    public static string Color(string? value)
    {
        var v = Text(value, 7);
        return v.Length == 7 && v[0] == '#' && v.Skip(1).All(Uri.IsHexDigit) ? v : "#1ed760";
    }

    /// <summary>Trims a text; control characters or too much text make it empty.</summary>
    /// <param name="value">The value.</param>
    /// <param name="max">Most characters.</param>
    /// <returns>The text or an empty one.</returns>
    public static string Text(string? value, int max)
    {
        var v = (value ?? string.Empty).Trim();
        return v.Length > max || v.Any(char.IsControl) ? string.Empty : v;
    }

    /// <summary>The address for shared links: a host or an http(s) address without user name, otherwise empty.</summary>
    /// <param name="value">The value.</param>
    /// <returns>The address as it was typed, or empty.</returns>
    public static string Address(string? value)
    {
        var v = Text(value, 500);
        var full = v.Contains("://", StringComparison.Ordinal) ? v : "https://" + v;
        return v.Length > 0 && Uri.TryCreate(full, UriKind.Absolute, out var u) && (u.Scheme == Uri.UriSchemeHttp || u.Scheme == Uri.UriSchemeHttps)
               && u.Host.Length > 0 && u.UserInfo.Length == 0 ? v : string.Empty;
    }
}
