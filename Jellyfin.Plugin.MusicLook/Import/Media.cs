using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>What ffprobe says about a file.</summary>
public sealed record Probed(string Format, double Seconds, string Title, string Artist, string AlbumArtist, string Album, string Track, string Disc, IReadOnlyList<double> Chapters, bool HasPicture);

/// <summary>Calls of Jellyfin's ffmpeg and ffprobe. Audio is only ever copied, never encoded.</summary>
public sealed class Media
{
    private static readonly Regex SilenceStart = new(@"silence_start:\s*(-?[\d.]+)", RegexOptions.Compiled);
    private static readonly Regex SilenceEnd = new(@"silence_end:\s*(-?[\d.]+)", RegexOptions.Compiled);
    private static readonly Regex Time = new(@"time=(\d+):(\d+):([\d.]+)", RegexOptions.Compiled);

    private readonly Func<(string Ffmpeg, string Ffprobe)> _paths;

    /// <summary>Initializes a new instance of the <see cref="Media"/> class.</summary>
    public Media(Func<(string Ffmpeg, string Ffprobe)> paths) => _paths = paths;

    private static string Num(double v) => v.ToString("0.###", CultureInfo.InvariantCulture);

    private static async Task<(int Code, string Out, string Err)> Run(string exe, IEnumerable<string> args, CancellationToken token)
    {
        var psi = new ProcessStartInfo { FileName = exe, RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        foreach (var a in args)
        {
            psi.ArgumentList.Add(a);
        }

        using var p = Process.Start(psi) ?? throw new IOException("ffmpeg could not be started");
        try
        {
            var stdout = p.StandardOutput.ReadToEndAsync(token);
            var stderr = p.StandardError.ReadToEndAsync(token);
            await p.WaitForExitAsync(token).ConfigureAwait(false);
            return (p.ExitCode, await stdout.ConfigureAwait(false), await stderr.ConfigureAwait(false));
        }
        catch (OperationCanceledException)
        {
            try
            {
                p.Kill(true);
            }
            catch (InvalidOperationException)
            {
                // already gone
            }

            throw;
        }
    }

    private Task<(int Code, string Out, string Err)> Ffmpeg(IEnumerable<string> args, CancellationToken token) =>
        Run(_paths().Ffmpeg, new[] { "-hide_banner", "-nostdin" }.Concat(args), token);

    /// <summary>Real format and tags; null when the file is not audio.</summary>
    public async Task<Probed?> Probe(string path, CancellationToken token)
    {
        var r = await Run(_paths().Ffprobe, new[] { "-v", "error", "-show_format", "-show_streams", "-show_chapters", "-of", "json", path }, token).ConfigureAwait(false);
        if (r.Code != 0)
        {
            return null;
        }

        using var doc = JsonDocument.Parse(r.Out);
        var root = doc.RootElement;
        if (!root.TryGetProperty("format", out var format) || !root.TryGetProperty("streams", out var streams))
        {
            return null;
        }

        var tags = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        void Collect(JsonElement e)
        {
            if (e.TryGetProperty("tags", out var t))
            {
                foreach (var p in t.EnumerateObject())
                {
                    tags.TryAdd(p.Name, p.Value.GetString() ?? string.Empty);
                }
            }
        }

        Collect(format);
        var audio = false;
        var picture = false;
        foreach (var s in streams.EnumerateArray())
        {
            var type = s.TryGetProperty("codec_type", out var ct) ? ct.GetString() : null;
            if (type == "audio")
            {
                audio = true;
                Collect(s);
            }
            else if (type == "video")
            {
                // a real film is not audio; a cover picture is marked as attached
                if (!(s.TryGetProperty("disposition", out var d) && d.TryGetProperty("attached_pic", out var a) && a.GetInt32() == 1))
                {
                    return null;
                }

                picture = true;
            }
        }

        var seconds = format.TryGetProperty("duration", out var du) && double.TryParse(du.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var n) ? n : 0;
        if (!audio || seconds <= 0)
        {
            return null;
        }

        var chapters = new List<double>();
        if (root.TryGetProperty("chapters", out var ch))
        {
            foreach (var c in ch.EnumerateArray())
            {
                if (c.TryGetProperty("start_time", out var st) && double.TryParse(st.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var start))
                {
                    chapters.Add(start);
                }
            }
        }

        string Tag(string key) => tags.TryGetValue(key, out var v) ? v.Trim() : string.Empty;
        return new Probed(format.GetProperty("format_name").GetString() ?? string.Empty, seconds, Tag("title"), Tag("artist"), Tag("album_artist"), Tag("album"), Tag("track"), Tag("disc"), chapters, picture);
    }

    /// <summary>The extension that matches the real format, and whether tags can be written into it.</summary>
    public static (string Extension, bool Tags) Kind(Probed probed, string nameExtension)
    {
        var f = probed.Format;
        if (f.Contains("mp3", StringComparison.Ordinal))
        {
            return (".mp3", true);
        }

        if (f.Contains("flac", StringComparison.Ordinal))
        {
            return (".flac", true);
        }

        if (f.Contains("mp4", StringComparison.Ordinal) || f.Contains("m4a", StringComparison.Ordinal))
        {
            return (nameExtension == ".m4b" ? ".m4b" : ".m4a", true);
        }

        return (nameExtension, false);
    }

    /// <summary>Fingerprint of the decoded audio.</summary>
    public async Task<string> AudioMd5(string path, CancellationToken token)
    {
        var r = await Ffmpeg(new[] { "-v", "error", "-i", path, "-map", "0:a", "-f", "md5", "-" }, token).ConfigureAwait(false);
        return r.Code == 0 && r.Out.StartsWith("MD5=", StringComparison.Ordinal) ? r.Out.Trim() : throw new InvalidDataException("audio could not be decoded");
    }

    /// <summary>Saves the embedded cover picture of a file (or a picture file) as JPEG.</summary>
    /// <param name="maxWidth">Makes wider pictures smaller; 0 keeps the size.</param>
    public async Task<bool> ExtractPicture(string source, string target, CancellationToken token, int maxWidth = 0)
    {
        var args = new List<string> { "-v", "error", "-y", "-i", source, "-map", "0:v:0", "-frames:v", "1", "-c:v", "mjpeg", "-q:v", "2" };
        if (maxWidth > 0)
        {
            args.AddRange(new[] { "-vf", "scale='min(" + maxWidth.ToString(CultureInfo.InvariantCulture) + ",iw)':-2" });
        }

        args.Add(target);
        var r = await Ffmpeg(args, token).ConfigureAwait(false);
        return r.Code == 0 && File.Exists(target);
    }

    /// <summary>Copies the audio into a new file with these tags and, if given, this cover.</summary>
    public async Task WriteTags(string source, string target, Wanted w, string? cover, int trackTotal, CancellationToken token)
    {
        var ext = Path.GetExtension(target).ToLowerInvariant();
        var args = new List<string> { "-v", "error", "-y", "-i", source };
        if (cover is not null)
        {
            args.AddRange(new[] { "-i", cover, "-map", "0:a", "-map", "1:v", "-disposition:v:0", "attached_pic", "-metadata:s:v", "title=Album cover", "-metadata:s:v", "comment=Cover (front)" });
        }
        else
        {
            args.AddRange(new[] { "-map", "0:a", "-map", "0:v?" });
        }

        args.AddRange(new[] { "-c", "copy", "-map_metadata", "0", "-map_chapters", "0" });
        void Set(string key, string value)
        {
            args.Add("-metadata");
            args.Add(key + "=" + value);   // an empty value removes the old one
        }

        var number = w.Track > 0 ? w.Track.ToString(CultureInfo.InvariantCulture) : string.Empty;
        if (number.Length > 0 && trackTotal > 0)
        {
            number += "/" + trackTotal.ToString(CultureInfo.InvariantCulture);
        }

        Set("title", w.Title);
        Set("artist", w.Artist);
        Set("album_artist", w.AlbumArtist);
        Set("album", w.Album);
        Set("track", number);
        Set("disc", w.Disc > 0 ? w.Disc.ToString(CultureInfo.InvariantCulture) : string.Empty);
        Set("date", w.Date);
        Set(ext == ".mp3" ? "TSRC" : "ISRC", w.Isrc);
        Set("SPOTIFY_TRACK_ID", w.SpotifyId);
        if (ext == ".mp3")
        {
            args.AddRange(new[] { "-id3v2_version", "3" });
        }

        args.Add(target);
        var r = await Ffmpeg(args, token).ConfigureAwait(false);
        if (r.Code != 0)
        {
            throw new InvalidDataException("tags could not be written: " + r.Err.Trim());
        }
    }

    /// <summary>All pauses of at least <paramref name="minSeconds"/> below <paramref name="db"/> dB.</summary>
    public async Task<IReadOnlyList<Pause>> Silences(string path, int db, double minSeconds, CancellationToken token)
    {
        var r = await Ffmpeg(new[] { "-nostats", "-i", path, "-map", "0:a", "-af", "silencedetect=noise=" + db.ToString(CultureInfo.InvariantCulture) + "dB:d=" + Num(minSeconds), "-f", "null", "-" }, token).ConfigureAwait(false);
        if (r.Code != 0)
        {
            throw new InvalidDataException("pauses could not be measured");
        }

        var list = new List<Pause>();
        double? start = null;
        foreach (var line in r.Err.Split('\n'))
        {
            if (SilenceStart.Match(line) is { Success: true } s)
            {
                start = double.Parse(s.Groups[1].Value, CultureInfo.InvariantCulture);
            }
            else if (SilenceEnd.Match(line) is { Success: true } e && start is { } from)
            {
                list.Add(new Pause(from, double.Parse(e.Groups[1].Value, CultureInfo.InvariantCulture)));
                start = null;
            }
        }

        return list;
    }

    /// <summary>The quietest quarter second between two times.</summary>
    public async Task<double> Quietest(string path, double from, double to, CancellationToken token)
    {
        var r = await Ffmpeg(new[] { "-v", "error", "-ss", Num(from), "-t", Num(to - from), "-i", path, "-map", "0:a", "-af", "aresample=8000,asetnsamples=n=2000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-", "-f", "null", "-" }, token).ConfigureAwait(false);
        var best = (from + to) / 2;
        var lowest = double.MaxValue;
        var at = 0.0;
        foreach (var line in r.Out.Split('\n'))
        {
            var i = line.IndexOf("pts_time:", StringComparison.Ordinal);
            if (i >= 0)
            {
                at = double.Parse(line[(i + 9)..].Trim(), CultureInfo.InvariantCulture);
            }
            else if (line.StartsWith("lavfi.astats.Overall.RMS_level=", StringComparison.Ordinal))
            {
                var text = line[(line.IndexOf('=') + 1)..].Trim();
                var level = text == "-inf" ? double.MinValue : double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : double.MaxValue;
                if (level < lowest)
                {
                    lowest = level;
                    best = Math.Min(to, from + at + 0.125);
                }
            }
        }

        return best;
    }

    /// <summary>Cuts the audio at these times without encoding it again.</summary>
    public async Task<IReadOnlyList<string>> Segment(string source, string folder, IReadOnlyList<double> cuts, CancellationToken token)
    {
        var ext = Path.GetExtension(source);
        var r = await Ffmpeg(new[] { "-v", "error", "-y", "-i", source, "-map", "0:a", "-c", "copy", "-map_chapters", "-1", "-f", "segment", "-segment_times", string.Join(',', cuts.Select(Num)), "-reset_timestamps", "1", Path.Combine(folder, "part%04d" + (ext.Equals(".m4b", StringComparison.OrdinalIgnoreCase) ? ".m4a" : ext)) }, token).ConfigureAwait(false);
        if (r.Code != 0)
        {
            throw new InvalidDataException("the file could not be cut: " + r.Err.Trim());
        }

        return Directory.GetFiles(folder, "part*").OrderBy(f => f, StringComparer.Ordinal).ToList();
    }

    /// <summary>Decodes the whole file; returns its real length. Throws when anything does not decode.</summary>
    public async Task<double> Decode(string path, CancellationToken token)
    {
        var r = await Ffmpeg(new[] { "-v", "error", "-stats", "-xerror", "-i", path, "-map", "0:a", "-f", "null", "-" }, token).ConfigureAwait(false);
        var m = Time.Matches(r.Err).LastOrDefault();
        if (r.Code != 0 || m is null)
        {
            throw new InvalidDataException("a part does not decode: " + r.Err.Trim());
        }

        return (int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture) * 3600) + (int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture) * 60) + double.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture);
    }
}
