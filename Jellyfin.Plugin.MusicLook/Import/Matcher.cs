using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>Assigns files to the titles of a list. No Jellyfin dependencies.</summary>
public static class Matcher
{
    /// <summary>Largest length difference in seconds of a sure match.</summary>
    public const double MaxSecondsOff = 3;

    private const int MaxCandidates = 6;

    // what downloaders add to file names
    private static readonly Regex Noise = new(
        @"[\(\[\{]\s*(official(\s+(music|lyric|hd|4k))?\s*(video|audio|visualizer)?|music\s+video|lyrics?(\s+video)?|audio|video|visualizer|hq|hd|4k|\d{2,3}\s*kbps|full\s+song|out\s+now|free\s+download)\s*[\)\]\}]",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex Sites = new(
        @"[\(\[]?\b(www\.)?[a-z0-9-]{2,}\.(com|net|org|to|io|cc|me|biz|info|app|site)\b[\)\]]?(\s*[-_|]\s*)?|\b(y2mate|spotdown|spotifymate|ytmp3|snappea|mp3juice[s]?|savefrom)\b(\s*[-_|]\s*)?",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex Loose = new(@"\b(official\s+(music\s+)?video|official\s+audio|lyrics?\s+video|HQ)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex LeadNumber = new(@"^\s*(\d{1,3}\s*[-._)]\s+|\d{1,3}\.\s*(?=\D)|0\d\s+|\d-\d{2}\s*-\s*)", RegexOptions.Compiled);
    private static readonly Regex Brackets = new(@"[\(\[\{]([^\)\]\}]*)[\)\]\}]", RegexOptions.Compiled);
    private static readonly Regex Dash = new(@"\s+[-–—]\s+", RegexOptions.Compiled);
    private static readonly Regex Feat = new(@"\b(feat|ft|featuring)\b\.?.*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex Spaces = new(@"\s+", RegexOptions.Compiled);
    private static readonly Regex ArtistSplit = new(@"\s*(,|;|/|&|\+|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b|\bwith\b|\bx\b|\band\b|\bund\b|\bvs\b\.?)\s*", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // versions that are never the same recording
    private static readonly (string Name, Regex Rule)[] Versions =
    {
        ("live", new(@"\blive\b", RegexOptions.Compiled)),
        ("remix", new(@"\b(remix|rmx|mix)\b", RegexOptions.Compiled)),
        ("remaster", new(@"\bremaster(ed)?\b", RegexOptions.Compiled)),
        ("karaoke", new(@"\bkaraoke\b", RegexOptions.Compiled)),
        ("instrumental", new(@"\binstrumental\b", RegexOptions.Compiled)),
        ("spedup", new(@"\b(sped\s*up|nightcore)\b", RegexOptions.Compiled)),
        ("slowed", new(@"\bslowed\b", RegexOptions.Compiled)),
        ("cover", new(@"\bcover(\s+version)?\b", RegexOptions.Compiled)),
        ("acoustic", new(@"\b(acoustic|akustik|unplugged)\b", RegexOptions.Compiled)),
        ("demo", new(@"\bdemo\b", RegexOptions.Compiled)),
    };

    // suffixes after a dash that only describe the pressing, not another recording
    private static readonly Regex Describes = new(@"\b(remaster(ed)?|version|live|edit|mix|remix|radio|single|mono|stereo|deluxe|bonus|acoustic|demo|explicit|clean|anniversary|karaoke|instrumental|sped up|slowed|cover|(19|20)\d\d)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    /// <summary>Removes what downloaders add to a file name.</summary>
    public static string Clean(string stem)
    {
        var s = stem.Replace('_', ' ');
        s = Noise.Replace(s, " ");
        s = Sites.Replace(s, " ");
        s = Loose.Replace(s, " ");
        s = LeadNumber.Replace(Spaces.Replace(s, " ").Trim(), string.Empty);
        s = Spaces.Replace(s, " ").Trim().Trim('-', '|', ' ');
        return s.Length == 0 ? stem.Trim() : s;
    }

    /// <summary>Lower case without accents and punctuation.</summary>
    public static string Words(string text)
    {
        var sb = new StringBuilder(text.Length);
        foreach (var c in text.Replace("&", " and ").Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark || c is '\'' or '’' or '‘' or '`' or '´')
            {
                continue;
            }

            sb.Append(char.IsLetterOrDigit(c) ? char.ToLowerInvariant(c) : ' ');
        }

        return Spaces.Replace(sb.ToString(), " ").Trim();
    }

    /// <summary>The version markers of a title, only from brackets and dash suffixes (a song may be called "Live and let die").</summary>
    public static string Markers(string title)
    {
        var extra = string.Join(' ', Brackets.Matches(title).Select(m => m.Groups[1].Value));
        var parts = Dash.Split(Brackets.Replace(title, " "));
        extra = (extra + ' ' + string.Join(' ', parts.Skip(1))).ToLowerInvariant();
        return string.Join(',', Versions.Where(v => v.Rule.IsMatch(extra)).Select(v => v.Name));
    }

    /// <summary>The title without brackets, "feat." and describing suffixes.</summary>
    public static string Core(string title)
    {
        var x = Brackets.Replace(title, " ");
        var parts = Dash.Split(x);
        x = string.Join(' ', parts.Where((p, i) => i == 0 || !Describes.IsMatch(p)));
        var core = Words(Feat.Replace(x, " "));
        return core.Length > 0 ? core : Words(title);
    }

    /// <summary>Single artists of an artist text.</summary>
    public static IReadOnlyList<string> Artists(string text) =>
        ArtistSplit.Split(text).Where((_, i) => i % 2 == 0).Select(Words).Where(a => a.Length > 0).Distinct().ToList();

    /// <summary>Similarity of two normalized texts from 0 to 1.</summary>
    public static double Similar(string a, string b)
    {
        if (a.Length == 0 || b.Length == 0)
        {
            return 0;
        }

        if (a == b)
        {
            return 1;
        }

        var prev = Enumerable.Range(0, b.Length + 1).ToArray();
        var cur = new int[b.Length + 1];
        for (var i = 1; i <= a.Length; i++)
        {
            cur[0] = i;
            for (var j = 1; j <= b.Length; j++)
            {
                cur[j] = Math.Min(Math.Min(prev[j] + 1, cur[j - 1] + 1), prev[j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1));
            }

            (prev, cur) = (cur, prev);
        }

        return 1 - ((double)prev[b.Length] / Math.Max(a.Length, b.Length));
    }

    private static bool SameArtist(IReadOnlyList<string> a, IReadOnlyList<string> b) =>
        a.Any(x => b.Any(y => x == y || (x.Length >= 5 && y.Length >= 5 && Similar(x, y) >= 0.85)));

    // every way a file can be read: tags, "Artist - Title", "Title - Artist", the whole name
    private static List<(string Title, string Artist)> Readings(FileHints f)
    {
        var list = new List<(string, string)>();
        var stem = Clean(f.Stem);
        var parts = Dash.Split(stem);
        if (parts.Length >= 2)
        {
            list.Add((string.Join(" - ", parts.Skip(1)), parts[0]));
            list.Add((string.Join(" - ", parts.Take(parts.Length - 1)), parts[^1]));
        }

        list.Add((stem, string.Empty));
        if (f.TagTitle.Length > 0)
        {
            list.Add((Clean(f.TagTitle), f.TagArtist));
        }

        return list;
    }

    // 0 = not a candidate. Sure: same title and version, artist fits or the file has none, length within 3 s.
    private static (double Score, bool Sure) Rate(FileHints f, List<(string Title, string Artist)> readings, Wanted w)
    {
        var core = Core(w.Title);
        var markers = Markers(w.Title);
        var artists = Artists(w.Artist);
        var fileArtists = readings.SelectMany(r => Artists(r.Artist)).Distinct().ToList();
        var artistOk = fileArtists.Count > 0 && SameArtist(fileArtists, artists);
        var title = 0.0;
        var exact = false;
        foreach (var r in readings)
        {
            var sim = Similar(Core(r.Title), core);
            var sameVersion = Markers(r.Title) == markers;
            exact |= sim >= 1 && sameVersion;
            title = Math.Max(title, sameVersion ? sim : sim * 0.7);
        }

        if (title < 0.5)
        {
            return (0, false);
        }

        // the version may also stand only in the tag or only in the file name: then they disagree and nothing is sure
        var versionsAgree = readings.Select(r => Markers(r.Title)).Where(m => m.Length > 0).All(m => m == markers);
        var off = w.Seconds > 0 && f.Seconds > 0 ? Math.Abs(w.Seconds - f.Seconds) : double.NaN;
        var sure = exact && versionsAgree && (artistOk || fileArtists.Count == 0 || NoArtist(f)) && off <= MaxSecondsOff;
        var score = (title * 6) + (artistOk ? 2 : 0) + (double.IsNaN(off) ? 0 : off <= MaxSecondsOff ? 2 : off <= 15 ? 0.5 : -1);
        return (Math.Max(score, 0.1), sure);
    }

    // no artist tag and no "a - b" name: the file names no artist
    private static bool NoArtist(FileHints f) => f.TagArtist.Trim().Length == 0 && Dash.Split(Clean(f.Stem)).Length < 2;

    /// <summary>
    /// Matches all files against all titles at once. A match is only sure when it is the only sure title of the file
    /// and the file is the only sure file of the title; so every title gets at most one file.
    /// </summary>
    public static IReadOnlyList<Match> Assign(IReadOnlyList<FileHints> files, IReadOnlyList<Wanted> wanted)
    {
        var rated = files.Select(f =>
        {
            var readings = Readings(f);
            return wanted.Select(w => (Wanted: w, Rate: Rate(f, readings, w))).Where(x => x.Rate.Score > 0).OrderByDescending(x => x.Rate.Score).ToList();
        }).ToList();
        var sureCount = rated.SelectMany(r => r.Where(x => x.Rate.Sure).Select(x => x.Wanted)).GroupBy(w => w, ReferenceEqualityComparer.Instance)
            .ToDictionary(g => g.Key!, g => g.Count(), ReferenceEqualityComparer.Instance);
        return rated.Select(r =>
        {
            var sure = r.Where(x => x.Rate.Sure).ToList();
            var only = sure.Count == 1 && sureCount[sure[0].Wanted] == 1 ? sure[0].Wanted : null;
            return new Match(only, r.Take(MaxCandidates).Select(x => x.Wanted).ToList());
        }).ToList();
    }
}
