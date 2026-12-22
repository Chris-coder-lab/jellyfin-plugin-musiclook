using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.MusicLook.Configuration;

/// <summary>Server-side settings of the plugin.</summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>Gets or sets the accent colour (hex, e.g. #1ed760).</summary>
    public string AccentColor { get; set; } = "#1ed760";

    /// <summary>Gets or sets a value indicating whether the Spotify-style start page replaces the music library page.</summary>
    public bool SpotifyHome { get; set; } = true;

    /// <summary>Gets or sets the comma separated name parts that mark a library as "Podcasts".</summary>
    public string PodcastKeywords { get; set; } = "podcast,predigt";

    /// <summary>Gets or sets the comma separated name parts that mark a library as "Audiobooks".</summary>
    public string AudiobookKeywords { get; set; } = "hörbuch,hörbücher,audiobook,hörspiel";

    /// <summary>Gets or sets the public address of this server used for shared links (e.g. https://music.example.com). Empty: the address the client is using.</summary>
    public string ShareBaseUrl { get; set; } = string.Empty;

    /// <summary>Gets or sets a value indicating whether Jam sessions are enabled.</summary>
    public bool JamEnabled { get; set; } = true;

    /// <summary>Gets or sets a value indicating whether a Jam ends automatically when only one member is left (default for new Jams; the host can change it per Jam).</summary>
    public bool JamAutoClose { get; set; } = true;

    /// <summary>Gets or sets the maximum number of members per Jam.</summary>
    public int JamMaxMembers { get; set; } = 8;

    /// <summary>Gets or sets the administrator's defaults for the user settings (JSON object, key to value).</summary>
    public string UserDefaults { get; set; } = string.Empty;

    /// <summary>Gets or sets the comma separated setting keys that users cannot change.</summary>
    public string LockedSettings { get; set; } = string.Empty;

    /// <summary>Gets or sets a value indicating whether the inbox sorter is active.</summary>
    public bool InboxEnabled { get; set; }

    /// <summary>Gets or sets the inbox folder (absolute path) where all MP3 files are dropped.</summary>
    public string InboxPath { get; set; } = string.Empty;

    /// <summary>Gets or sets the music library folder (absolute path) that Jellyfin scans.</summary>
    public string LibraryPath { get; set; } = string.Empty;

    /// <summary>Gets or sets the library folder for imported audiobooks.</summary>
    public string BookPath { get; set; } = string.Empty;

    /// <summary>Gets or sets the library folder for imported podcasts.</summary>
    public string PodcastPath { get; set; } = string.Empty;

    /// <summary>Gets or sets a value indicating whether the import asks Spotify and Deezer for title data.</summary>
    public bool ImportOnline { get; set; }

    /// <summary>Gets or sets a value indicating whether sure matches are applied without asking.</summary>
    public bool ImportAuto { get; set; } = true;

    /// <summary>Gets or sets the seconds between two sort runs (15-3600).</summary>
    public int InboxIntervalSeconds { get; set; } = 60;

    /// <summary>Gets or sets the minimum file age in seconds before a file is moved (5-3600).</summary>
    public int InboxMinAgeSeconds { get; set; } = 30;
}
