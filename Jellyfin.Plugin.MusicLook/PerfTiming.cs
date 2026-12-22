using System.Diagnostics;
using System.Globalization;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Jellyfin.Plugin.MusicLook;

/// <summary>
/// Server side of the performance view: where one request spends its time. Only when the browser asks for it (header X-ML-Perf)
/// the answer carries a Server-Timing header; otherwise nothing is measured.
/// </summary>
internal sealed class PerfTiming
{
    private static readonly AsyncLocal<PerfTiming?> Running = new();
    private readonly long _start = Stopwatch.GetTimestamp();
    private long _db;
    private long _disk;
    private long _spotify;

    internal enum Kind
    {
        Db,
        Disk,
        Spotify
    }

    /// <summary>Starts measuring the current request.</summary>
    public static PerfTiming Start() => Running.Value = new PerfTiming();

    /// <summary>Time in the database / library (use with "using").</summary>
    public static Part Db() => new(Running.Value, Kind.Db);

    /// <summary>Time reading or writing files (use with "using").</summary>
    public static Part Disk() => new(Running.Value, Kind.Disk);

    /// <summary>Time waiting for Spotify (use with "using").</summary>
    public static Part Spotify() => new(Running.Value, Kind.Spotify);

    /// <summary>Runs one library call and counts its time.</summary>
    public static T Db<T>(Func<T> call)
    {
        using var part = Db();
        return call();
    }

    /// <summary>The value of the Server-Timing header (milliseconds).</summary>
    public string Header() => string.Format(
        CultureInfo.InvariantCulture,
        "total;dur={0:0.0}, db;dur={1:0.0}, file;dur={2:0.0}, spotify;dur={3:0.0}",
        Ms(Stopwatch.GetTimestamp() - _start),
        Ms(_db),
        Ms(_disk),
        Ms(_spotify));

    private static double Ms(long ticks) => ticks * 1000.0 / Stopwatch.Frequency;

    internal readonly struct Part : IDisposable
    {
        private readonly PerfTiming? _timing;
        private readonly Kind _kind;
        private readonly long _from;

        public Part(PerfTiming? timing, Kind kind)
        {
            _timing = timing;
            _kind = kind;
            _from = timing is null ? 0 : Stopwatch.GetTimestamp();
        }

        public void Dispose()
        {
            if (_timing is null)
            {
                return;
            }

            var ticks = Stopwatch.GetTimestamp() - _from;
            if (_kind == Kind.Db)
            {
                _timing._db += ticks;
            }
            else if (_kind == Kind.Disk)
            {
                _timing._disk += ticks;
            }
            else
            {
                _timing._spotify += ticks;
            }
        }
    }
}

/// <summary>Adds the Server-Timing header to the answers of a controller.</summary>
[AttributeUsage(AttributeTargets.Class)]
internal sealed class PerfTimingAttribute : ActionFilterAttribute
{
    /// <inheritdoc />
    public override Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var http = context.HttpContext;
        if (!http.Request.Headers.ContainsKey("X-ML-Perf"))
        {
            return next();
        }

        var timing = PerfTiming.Start();
        http.Response.OnStarting(() =>
        {
            http.Response.Headers["Server-Timing"] = timing.Header();
            return Task.CompletedTask;
        });
        return next();
    }
}
