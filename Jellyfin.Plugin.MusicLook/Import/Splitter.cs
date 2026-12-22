namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>A silent stretch of a file in seconds.</summary>
public readonly record struct Pause(double Start, double End)
{
    /// <summary>Gets the length.</summary>
    public double Length => End - Start;

    /// <summary>Gets the middle.</summary>
    public double Middle => (Start + End) / 2;
}

/// <summary>Plans where a long audiobook is cut: parts of at most five minutes, cut in the middle of pauses.</summary>
public static class Splitter
{
    /// <summary>Longest part in seconds.</summary>
    public const double MaxPart = 300;

    /// <summary>Preferred shortest part in seconds.</summary>
    public const double MinPart = 180;

    /// <summary>Shortest last part in seconds.</summary>
    public const double MinLast = 60;

    // cuts are placed a little inside the limit: copying cuts only at audio frames (some ten milliseconds)
    private const double Slack = 0.5;

    /// <summary>Returns the cut points of one section without cut points that has to be shorter parts.</summary>
    private static void CutSection(double from, double to, IReadOnlyList<Pause> pauses, Func<double, double, double> quietest, List<double> cuts, List<double> forced)
    {
        var pos = from;
        while (to - pos > MaxPart)
        {
            var low = pos + MinPart;
            var high = pos + MaxPart - Slack;
            // the last part must not become shorter than a minute
            high = Math.Min(high, to - MinLast);
            low = Math.Min(low, high - 30);
            var best = pauses.Where(p => p.Middle >= low && p.Middle <= high).OrderByDescending(p => p.Length).Select(p => (double?)p.Middle).FirstOrDefault();
            double cut;
            if (best is { } found)
            {
                cut = found;
            }
            else
            {
                cut = quietest(low, high);
                forced.Add(cut);
            }

            cuts.Add(cut);
            pos = cut;
        }
    }

    /// <summary>Plans the cuts.</summary>
    /// <param name="seconds">Length of the file.</param>
    /// <param name="chapters">Start times of the chapters; they are always cuts.</param>
    /// <param name="pauses">Detected pauses.</param>
    /// <param name="quietest">Finds the quietest moment in a range if there is no pause.</param>
    /// <returns>Cut times in order and those of them that are not inside a pause.</returns>
    public static (IReadOnlyList<double> Cuts, IReadOnlyList<double> Forced) Plan(double seconds, IReadOnlyList<double> chapters, IReadOnlyList<Pause> pauses, Func<double, double, double> quietest)
    {
        var cuts = new List<double>();
        var forced = new List<double>();
        if (seconds <= MaxPart)
        {
            return (cuts, forced);
        }

        var pos = 0.0;
        foreach (var chapter in chapters.Where(c => c > 1 && c < seconds - 1).OrderBy(c => c).Append(seconds))
        {
            CutSection(pos, chapter, pauses, quietest, cuts, forced);
            if (chapter < seconds)
            {
                cuts.Add(chapter);
            }

            pos = chapter;
        }

        return (cuts, forced);
    }
}
