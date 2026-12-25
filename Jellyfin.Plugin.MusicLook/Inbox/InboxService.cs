using MediaBrowser.Controller;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.MusicLook.Inbox;

/// <summary>Background service that periodically sorts the inbox folder into the music library folder.</summary>
public sealed class InboxService : BackgroundService
{
    private static readonly TimeSpan MaxScanDelay = TimeSpan.FromMinutes(10);

    private readonly ILogger<InboxService> _logger;
    private readonly ILibraryManager _library;
    private readonly Import.ImportEngine _import;
    private readonly IServerApplicationHost _server;
    private DateTime? _pendingScanSince;
    private bool _missing;

    /// <summary>Initializes a new instance of the <see cref="InboxService"/> class.</summary>
    public InboxService(ILogger<InboxService> logger, ILibraryManager library, Import.ImportEngine import, IServerApplicationHost server)
    {
        _server = server;
        _import = import;
        _logger = logger;
        _library = library;
    }

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await ServerReady.Wait(() => _server.CoreStartupHasCompleted, stoppingToken).ConfigureAwait(false);
            while (!stoppingToken.IsCancellationRequested)
            {
                var interval = TimeSpan.FromSeconds(60);
                try
                {
                    interval = RunOnce();
                }
                catch (Exception ex)
                {
                    // an exception leaving ExecuteAsync would stop the whole server
                    _logger.LogError(ex, "Music Look: Sortieren fehlgeschlagen");
                }

                await Task.Delay(interval, stoppingToken).ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException)
        {
            // shutting down
        }
    }

    private TimeSpan RunOnce()
    {
        var cfg = Plugin.Instance?.Configuration;
        var interval = TimeSpan.FromSeconds(Math.Clamp(cfg?.InboxIntervalSeconds ?? 60, 15, 3600));
        if (cfg is null || !cfg.InboxEnabled)
        {
            return interval;
        }

        var inbox = cfg.InboxPath?.Trim() ?? string.Empty;
        var library = cfg.LibraryPath?.Trim() ?? string.Empty;
        if (!Path.IsPathRooted(inbox) || !Path.IsPathRooted(library) || !Directory.Exists(inbox) || !Directory.Exists(library))
        {
            if (!_missing)
            {
                _logger.LogWarning("Music Look: Eingangs- oder Bibliotheksordner fehlt oder ist kein absoluter Pfad.");   // once, not on every run
            }

            _missing = true;
            return interval;
        }

        _missing = false;

        try
        {
            var minAge = TimeSpan.FromSeconds(Math.Clamp(cfg.InboxMinAgeSeconds, 5, 3600));
            if (cfg.ImportOnline)
            {
                // with the online check on, the import takes the files: unsure ones wait for the administrator
                _import.ScanInbox(minAge, true, string.Empty);
                return interval;
            }

            var r = InboxSorter.Run(inbox, library, minAge, false, _logger);
            if (r.Moved + r.Duplicates > 0)
            {
                _logger.LogInformation("Music Look: {Moved} einsortiert, {Dups} Duplikate, {Skipped} uebersprungen", r.Moved, r.Duplicates, r.Skipped);
            }

            // Network shares often do not report file changes, so ask Jellyfin to scan. The scan starts once the inbox
            // is quiet (a run without moves) or after at most ten minutes, so a long upload does not trigger a scan every minute.
            if (r.Moved > 0)
            {
                _pendingScanSince ??= DateTime.UtcNow;
            }

            if (_pendingScanSince is not null && (r.Moved == 0 || DateTime.UtcNow - _pendingScanSince.Value > MaxScanDelay))
            {
                _pendingScanSince = null;
                _library.QueueLibraryScan();
                _logger.LogInformation("Music Look: Bibliotheks-Scan angefordert");
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Music Look: Sortieren fehlgeschlagen");
        }

        return interval;
    }
}
