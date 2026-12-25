using System.Diagnostics;
using System.Globalization;
using System.Text.RegularExpressions;
using Jellyfin.Data.Enums;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.MediaEncoding;
using MediaBrowser.Model.Tasks;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.MusicLook.Gaps;

/// <summary>Scheduled task: measures the silence at the start and at the end of every music track (ffmpeg silencedetect), so the player can skip it.</summary>
public sealed class GapScanTask : IScheduledTask
{
    private const double Window = 12.0;
    private static readonly Regex StartRe = new(@"silence_start:\s*(-?[0-9.]+(?:e-?[0-9]+)?)", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex EndRe = new(@"silence_end:\s*(-?[0-9.]+(?:e-?[0-9]+)?)", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private readonly ILogger<GapScanTask> _logger;
    private readonly ILibraryManager _library;
    private readonly IMediaEncoder _encoder;
    private readonly GapStore _gaps;

    /// <summary>Initializes a new instance of the <see cref="GapScanTask"/> class.</summary>
    public GapScanTask(ILogger<GapScanTask> logger, ILibraryManager library, IMediaEncoder encoder, GapStore gaps)
    {
        _logger = logger;
        _library = library;
        _encoder = encoder;
        _gaps = gaps;
    }

    /// <inheritdoc />
    public string Name => "Measure gaps at the start and end of tracks";

    /// <inheritdoc />
    public string Key => "MusicLookGapScan";

    /// <inheritdoc />
    public string Description => "Uses ffmpeg to measure the silence at the start and end of every music track so Music Look can skip it during playback. New and changed files are measured again on every run.";

    /// <inheritdoc />
    public string Category => "Music Look";

    /// <inheritdoc />
    public IEnumerable<TaskTriggerInfo> GetDefaultTriggers()
    {
        yield return new TaskTriggerInfo
        {
            Type = TaskTriggerInfoType.DailyTrigger,
            TimeOfDayTicks = TimeSpan.FromHours(3.5).Ticks,
            MaxRuntimeTicks = TimeSpan.FromHours(5).Ticks
        };
    }

    /// <inheritdoc />
    public async Task ExecuteAsync(IProgress<double> progress, CancellationToken cancellationToken)
    {
        var ffmpeg = _encoder.EncoderPath;
        if (string.IsNullOrEmpty(ffmpeg))
        {
            _logger.LogWarning("Music Look: ffmpeg was not found, gaps are not measured.");
            return;
        }

        var items = _library.GetItemList(new InternalItemsQuery
        {
            IncludeItemTypes = new[] { BaseItemKind.Audio },
            IsVirtualItem = false,
            Recursive = true
        });

        var total = items.Count;
        var seen = 0;
        var measured = 0;
        try
        {
            foreach (var item in items)
            {
                cancellationToken.ThrowIfCancellationRequested();
                seen++;
                progress.Report(total == 0 ? 100 : seen * 100.0 / total);

                var path = item.Path;
                if (string.IsNullOrEmpty(path) || !System.IO.File.Exists(path))
                {
                    continue;
                }

                long signature;
                try
                {
                    var info = new FileInfo(path);
                    signature = info.Length ^ info.LastWriteTimeUtc.Ticks;
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    // moved or deleted while the task runs: one file must not stop the whole run
                    _logger.LogWarning(ex, "Music Look: {Path} could not be read; it is tried again on the next run.", path);
                    continue;
                }

                var id = item.Id.ToString("N");
                if (_gaps.IsCurrent(id, signature))
                {
                    continue;
                }

                var seconds = (item.RunTimeTicks ?? 0) / (double)TimeSpan.TicksPerSecond;
                var gaps = await MeasureAsync(ffmpeg, path, seconds, cancellationToken).ConfigureAwait(false);
                if (gaps is not { } found)
                {
                    _logger.LogWarning("Music Look: {Path} could not be measured; it is tried again on the next run.", path);
                    continue;
                }

                _gaps.Set(id, found.Lead, found.Trail, signature);
                measured++;
                if (measured % 100 == 0)
                {
                    _gaps.Write();
                }
            }

            // only after a complete run: forget tracks that are no longer in the library
            if (total > 0)
            {
                _gaps.Keep(items.Select(i => i.Id.ToString("N")).ToHashSet());
            }
        }
        finally
        {
            _gaps.Write();
            _logger.LogInformation("Music Look: measured gaps of {Measured} tracks, {Total} tracks in total.", measured, total);
        }
    }

    // null: ffmpeg could not measure the file
    private static async Task<(double Lead, double Trail)?> MeasureAsync(string ffmpeg, string path, double seconds, CancellationToken cancellationToken)
    {
        var head = await RunAsync(ffmpeg, path, false, cancellationToken).ConfigureAwait(false);
        if (head is null)
        {
            return null;
        }

        var lead = 0.0;
        if (head.Count > 0 && head[0].Start <= 0.1)
        {
            lead = head[0].End ?? Window;
        }

        var trail = 0.0;
        if (seconds > 1)
        {
            var length = Math.Min(Window, seconds);
            var tail = await RunAsync(ffmpeg, path, true, cancellationToken).ConfigureAwait(false);
            if (tail is null)
            {
                return null;
            }

            if (tail.Count > 0)
            {
                var last = tail[tail.Count - 1];
                if (last.End is null || last.End.Value >= length - 0.3)
                {
                    trail = Math.Max(0, length - Math.Max(0, last.Start));
                }
            }
        }

        return (Math.Min(lead, Window), Math.Min(trail, Window));
    }

    private static async Task<List<Silence>?> RunAsync(string ffmpeg, string path, bool fromEnd, CancellationToken cancellationToken)
    {
        var result = new List<Silence>();
        var psi = new ProcessStartInfo
        {
            FileName = ffmpeg,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        foreach (var arg in new[] { "-hide_banner", "-nostats", "-nostdin" })
        {
            psi.ArgumentList.Add(arg);
        }

        if (fromEnd)
        {
            psi.ArgumentList.Add("-sseof");
            psi.ArgumentList.Add("-12");
        }
        else
        {
            psi.ArgumentList.Add("-t");
            psi.ArgumentList.Add("12");
        }

        foreach (var arg in new[] { "-i", path, "-vn", "-af", "silencedetect=noise=-55dB:d=0.15", "-f", "null", "-" })
        {
            psi.ArgumentList.Add(arg);
        }

        try
        {
            using var process = new Process { StartInfo = psi };
            process.Start();
            var errors = process.StandardError.ReadToEndAsync();
            using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            limit.CancelAfter(TimeSpan.FromSeconds(60));
            try
            {
                await process.WaitForExitAsync(limit.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                try
                {
                    process.Kill(true);
                }
                catch (Exception)
                {
                    // already gone
                }

                cancellationToken.ThrowIfCancellationRequested();
                return null;   // time limit
            }

            if (process.ExitCode != 0)
            {
                return null;
            }

            foreach (var line in (await errors.ConfigureAwait(false)).Split('\n'))
            {
                var s = StartRe.Match(line);
                if (s.Success && double.TryParse(s.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var start))
                {
                    result.Add(new Silence(start, null));
                    continue;
                }

                var e = EndRe.Match(line);
                if (e.Success && result.Count > 0 && double.TryParse(e.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var end))
                {
                    result[result.Count - 1] = result[result.Count - 1] with { End = end };
                }
            }
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception)
        {
            return null;   // ffmpeg could not be started
        }

        return result;
    }

    private readonly record struct Silence(double Start, double? End);
}
