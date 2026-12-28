using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.MusicLook.Configuration;

/// <summary>Server-side settings of the plugin.</summary>
public class PluginConfiguration : BasePluginConfiguration
{
    private string _accentColor = "#1ed760";
    private string _shareBaseUrl = string.Empty;
    private string _podcastKeywords = "podcast,predigt";
    private string _audiobookKeywords = "hörbuch,hörbücher,audiobook,hörspiel";
    private string _lockedSettings = string.Empty;
    private string _inboxPath = string.Empty;
    private string _libraryPath = string.Empty;
    private string _bookPath = string.Empty;
    private string _importExisting = "skip";
    private string _podcastPath = string.Empty;
    private int _jamMaxMembers = 8;
    private int _inboxIntervalSeconds = 60;
    private int _inboxMinAgeSeconds = 30;

    /// <summary>Gets or sets the accent colour (hex, e.g. #1ed760).</summary>
    public string AccentColor
    {
        get => _accentColor;
        set => _accentColor = ConfigRules.Color(value);
    }

    /// <summary>Gets or sets a value indicating whether the Spotify-style start page replaces the music library page.</summary>
    public bool SpotifyHome { get; set; } = true;

    /// <summary>Gets or sets the comma separated name parts that mark a library as "Podcasts".</summary>
    public string PodcastKeywords
    {
        get => _podcastKeywords;
        set => _podcastKeywords = ConfigRules.Text(value, 1000);
    }

    /// <summary>Gets or sets the comma separated name parts that mark a library as "Audiobooks".</summary>
    public string AudiobookKeywords
    {
        get => _audiobookKeywords;
        set => _audiobookKeywords = ConfigRules.Text(value, 1000);
    }

    /// <summary>Gets or sets the public address of this server used for shared links (e.g. https://music.example.com). Empty: the address the client is using.</summary>
    public string ShareBaseUrl
    {
        get => _shareBaseUrl;
        set => _shareBaseUrl = ConfigRules.Address(value);
    }

    /// <summary>Gets or sets a value indicating whether Jam sessions are enabled.</summary>
    public bool JamEnabled { get; set; } = true;

    /// <summary>Gets or sets a value indicating whether a Jam ends automatically when only one member is left (default for new Jams; the host can change it per Jam).</summary>
    public bool JamAutoClose { get; set; } = true;

    /// <summary>Gets or sets the maximum number of members per Jam (2-20).</summary>
    public int JamMaxMembers
    {
        get => _jamMaxMembers;
        set => _jamMaxMembers = Math.Clamp(value, 2, 20);
    }

    /// <summary>Gets or sets the administrator's defaults for the user settings (JSON object, key to value).</summary>
    public string UserDefaults { get; set; } = string.Empty;

    /// <summary>Gets or sets the comma separated setting keys that users cannot change.</summary>
    public string LockedSettings
    {
        get => _lockedSettings;
        set => _lockedSettings = ConfigRules.Text(value, 10000);
    }

    /// <summary>Gets or sets a value indicating whether the inbox sorter is active.</summary>
    public bool InboxEnabled { get; set; }

    /// <summary>Gets or sets the inbox folder (absolute path) where all MP3 files are dropped.</summary>
    public string InboxPath
    {
        get => _inboxPath;
        set => _inboxPath = ConfigRules.Text(value, 1000);
    }

    /// <summary>Gets or sets the music library folder (absolute path) that Jellyfin scans.</summary>
    public string LibraryPath
    {
        get => _libraryPath;
        set => _libraryPath = ConfigRules.Text(value, 1000);
    }

    /// <summary>Gets or sets the library folder for imported audiobooks.</summary>
    public string BookPath
    {
        get => _bookPath;
        set => _bookPath = ConfigRules.Text(value, 1000);
    }

    /// <summary>Gets or sets the library folder for imported podcasts.</summary>
    public string PodcastPath
    {
        get => _podcastPath;
        set => _podcastPath = ConfigRules.Text(value, 1000);
    }

    /// <summary>Gets or sets a value indicating whether the import asks Spotify and Deezer for title data.</summary>
    public bool ImportOnline { get; set; }

    /// <summary>Gets or sets what the import does with titles the library has already: skip, check (ask) or load.</summary>
    public string ImportExisting
    {
        get => _importExisting;
        set => _importExisting = value is "check" or "load" ? value : "skip";
    }

    /// <summary>Gets or sets a value indicating whether sure matches are applied without asking.</summary>
    public bool ImportAuto { get; set; } = true;

    /// <summary>Gets or sets the seconds between two sort runs (15-3600).</summary>
    public int InboxIntervalSeconds
    {
        get => _inboxIntervalSeconds;
        set => _inboxIntervalSeconds = Math.Clamp(value, 15, 3600);
    }

    /// <summary>Gets or sets the minimum file age in seconds before a file is moved (5-3600).</summary>
    public int InboxMinAgeSeconds
    {
        get => _inboxMinAgeSeconds;
        set => _inboxMinAgeSeconds = Math.Clamp(value, 5, 3600);
    }
}
