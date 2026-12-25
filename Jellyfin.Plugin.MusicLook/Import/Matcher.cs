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

    private static readonly Regex Loose = new(@"\b(official\s+(music\s+)?video|official\s+audio|lyrics?\s+video|HQ|\d{2,3}\s*kbps)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex LeadNumber = new(@"^\s*(\d{1,3}\s*[-._)]\s+|\d{1,3}\.\s*(?=\D)|0\d\s+|\d-\d{2}\s*-\s*)", RegexOptions.Compiled);
    private static readonly Regex Brackets = new(@"[\(\[\{]([^\)\]\}]*)[\)\]\}]", RegexOptions.Compiled);
    private static readonly Regex Dash = new(@"\s+[-–—]\s+", RegexOptions.Compiled);
    private static readonly Regex Feat = new(@"\b(feat|ft|featuring)\b\.?.*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex Spaces = new(@"\s+", RegexOptions.Compiled);
    private static readonly Regex ArtistSplit = new(@"\s*(,|;|/|&|\+|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b|\bwith\b|\bx\b|\band\b|\bund\b|\bvs\b\.?)\s*", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // names of video channels: "ArtistVEVO", "Artist - Topic"
    private static readonly Regex Channel = new(@"(\s+-\s+topic|vevo|\s+official(\s+(channel|music))?)\s*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // words around a title that say nothing about the recording
    private static readonly HashSet<string> Filler = new(StringComparer.Ordinal) { "lyrics", "lyric", "letra", "official", "offiziell", "video", "musikvideo", "audio", "visualizer", "hd", "hq", "4k", "mv", "topic", "version", "by", "von", "mp3" };

    // what a file name cannot hold or people type differently
    private static readonly Regex Sign = new(@"(?<=\p{L})[!$](?=\p{L})", RegexOptions.Compiled);
    private static readonly Regex Part = new(@"\bpt(?=\s|\d|$)\s*", RegexOptions.Compiled);

    // versions that are never the same recording (except "remaster", see SameVersion)
    private static readonly (string Name, Regex Rule)[] Versions =
    {
        ("live", new(@"\blive\b", RegexOptions.Compiled)),
        ("remix", new(@"\b(remix|rmx|(?<!original\s)mix)\b", RegexOptions.Compiled)),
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
        foreach (var c in Sign.Replace(text, m => m.Value == "!" ? "i" : "s").Replace("&", " and ").Replace("ß", "ss").Normalize(NormalizationForm.FormD))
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
        var core = Part.Replace(Words(Feat.Replace(x, " ")), "part ").Trim();
        return core.Length > 0 ? core : Words(title);
    }

    /// <summary>Single artists of an artist text, and the whole text ("AC/DC").</summary>
    public static IReadOnlyList<string> Artists(string text) =>
        ArtistSplit.Split(text).Where((_, i) => i % 2 == 0).Append(text).Select(Words).Where(a => a.Length > 0).Distinct().ToList();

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

    /// <summary>Whether two titles are the same version (live, remix ...). A remaster counts as the same recording.</summary>
    public static bool SameVersion(string a, string b) => Version(a) == Version(b);

    private static string Version(string title) => string.Join(',', Markers(title).Split(',').Where(m => m != "remaster"));

    /// <summary>The title as written, but without brackets, "feat." and describing suffixes: for a search.</summary>
    public static string Plain(string title)
    {
        var parts = Dash.Split(Brackets.Replace(title, " "));
        var x = Spaces.Replace(Feat.Replace(string.Join(" - ", parts.Where((p, i) => i == 0 || !Describes.IsMatch(p))), " "), " ").Trim(' ', '-');
        return x.Length > 0 ? x : title.Trim();
    }

    /// <summary>Whether two artist lists have an artist in common; spaces, "The" and small spelling differences do not matter.</summary>
    public static bool SameArtist(IReadOnlyList<string> a, IReadOnlyList<string> b)
    {
        static string Key(string x) => (x.StartsWith("the ", StringComparison.Ordinal) ? x[4..] : x).Replace(" ", string.Empty, StringComparison.Ordinal);
        return a.Any(x => b.Any(y => Key(x) == Key(y) || (x.Length >= 5 && y.Length >= 5 && Similar(x, y) >= 0.85)));
    }

    // every way a file can be read: tags, "Artist - Title", "Title - Artist", the whole name
    private static List<(string Title, string Artist)> Readings(FileHints f)
    {
        var list = new List<(string, string)>();
        var artist = Channel.Replace(f.TagArtist, string.Empty).Trim();
        if (f.TagTitle.Length > 0)
        {
            Add(Clean(f.TagTitle), artist);
        }

        Add(Clean(f.Stem), string.Empty);
        return list;

        void Add(string text, string by)
        {
            list.Add((text, by));
            var parts = Dash.Split(text);
            var suffix = parts.Length >= 2 && Words(Describes.Replace(parts[^1], " ")).Length == 0;   // "Title - Live": no artist
            if (parts.Length >= (suffix ? 3 : 2))
            {
                list.Add((string.Join(" - ", parts.Skip(1)), parts[0]));
            }

            if (parts.Length >= 2 && !suffix)
            {
                list.Add((string.Join(" - ", parts.Take(parts.Length - 1)), parts[^1]));
            }
        }
    }

    /// <summary>What to ask an online source for a file, most promising first; the artist may be empty.</summary>
    public static IReadOnlyList<(string Artist, string Title)> Queries(FileHints f)
    {
        var list = new List<(string Artist, string Title)>();
        foreach (var (title, artist) in Readings(f).OrderBy(r => r.Artist.Length == 0))
        {
            var by = Organizer.FirstArtist(artist);
            var version = Version(title);
            if (version.Length > 0)
            {
                list.Add((string.Empty, (by + " " + Plain(title) + " " + version.Replace(',', ' ')).Trim()));
            }

            list.Add((by, Plain(title)));
            if (by.Length == 0)
            {
                list.Add((by, string.Join(' ', Plain(title).Split(' ').Where(w => !Filler.Contains(Words(w))))));
            }
        }

        return list.Where(q => Words(q.Title).Length > 0).DistinctBy(q => (Words(q.Artist), Words(q.Title))).Take(6).ToList();
    }

    // "Artist Title lyrics": title and artist stand in the text and only filler words are left
    private static bool Contains(string text, Known w)
    {
        var rest = " " + Words(Feat.Replace(Brackets.Replace(text, " "), " ")) + " ";
        foreach (var part in new[] { w.Core, w.Artists.OrderByDescending(a => a.Length).FirstOrDefault(a => rest.Contains(" " + a + " ", StringComparison.Ordinal)) ?? string.Empty })
        {
            var at = part.Length == 0 ? -1 : rest.IndexOf(" " + part + " ", StringComparison.Ordinal);
            if (at < 0)
            {
                return false;
            }

            rest = rest[..at] + " " + rest[(at + part.Length + 1)..];
        }

        return rest.Split(' ', StringSplitOptions.RemoveEmptyEntries).All(x => Filler.Contains(x) || Versions.Any(v => v.Rule.IsMatch(x)) || w.Artists.Contains(x))
            && string.Join(',', Versions.Where(v => v.Name != "remaster" && v.Rule.IsMatch(rest)).Select(v => v.Name)) is var left
            && (left.Length > 0 ? left : Version(text)) == Version(w.Wanted.Title);
    }

    private static string Digits(string text) => string.Join(' ', text.Split(' ').Where(x => x.All(char.IsDigit)));

    // a title of the list with everything that is compared, calculated once
    private sealed record Known(Wanted Wanted, string Core, string Markers, IReadOnlyList<string> Artists);

    /* 0 = not a candidate. Sure: same title and version, and
       - the artist fits and the length is roughly the same (videos are longer than the track of the album), or
       - the artist fits, the title has a small spelling difference and the length is the same, or
       - the file names no artist and the length is the same. */
    private static (double Score, bool Sure) Rate(FileHints f, List<(string Title, string Artist, string Core)> readings, IReadOnlyList<string> fileArtists, bool noArtist, Known w)
    {
        var artistOk = SameArtist(fileArtists, w.Artists);
        var title = 0.0;
        var exact = false;
        var near = false;
        var agree = true;
        foreach (var r in readings)
        {
            var sim = Similar(r.Core, w.Core);
            var sameVersion = Version(r.Title) == Version(w.Wanted.Title);
            exact |= sim >= 1 && sameVersion;
            near |= sim >= 0.85 && sameVersion && Digits(r.Core) == Digits(w.Core);
            agree &= sim < 0.85 || sameVersion;   // the version may stand only in the tag or only in the file name: then nothing is sure
            title = Math.Max(title, sameVersion ? sim : sim * 0.7);
        }

        if (!exact && readings.Any(r => Contains(r.Title, w)))
        {
            exact = artistOk = true;
            title = 1;
        }

        if (title < 0.5)
        {
            return (0, false);
        }

        var known = w.Wanted.Seconds > 0 && f.Seconds > 0;
        var off = known ? Math.Abs(w.Wanted.Seconds - f.Seconds) : 0;
        var roughly = off <= Math.Max(20, w.Wanted.Seconds * 0.15);
        var same = known && off <= MaxSecondsOff;
        var sure = agree && ((exact && artistOk && roughly) || (near && artistOk && same) || (exact && noArtist && same));
        var score = (title * 6) + (artistOk ? 2 : 0) + (known ? 2 - (Math.Min(off, 30) / 10) : 0) + (readings.Any(r => Markers(r.Title) == w.Markers) ? 0.2 : 0);
        return (Math.Max(score, 0.1), sure);
    }

    // no artist tag and no "a - b" name: the file names no artist
    private static bool NoArtist(FileHints f) => f.TagArtist.Trim().Length == 0 && Dash.Split(Clean(f.Stem)).Length < 2 && Dash.Split(Clean(f.TagTitle)).Length < 2;

    /// <summary>
    /// Matches all files against all titles at once. The best sure pairs come first; every title gets at most one file and every file
    /// one title. A file without an artist is only sure when no other artist has a fitting title.
    /// </summary>
    public static IReadOnlyList<Match> Assign(IReadOnlyList<FileHints> files, IReadOnlyList<Wanted> wanted)
    {
        var list = wanted.Select(w => new Known(w, Core(w.Title), Markers(w.Title), Artists(w.Artist))).ToList();
        var rated = files.Select(f =>
        {
            var readings = Readings(f).Select(r => (r.Title, r.Artist, Core: Core(r.Title))).ToList();
            var artists = readings.SelectMany(r => Artists(r.Artist)).Distinct().ToList();
            var none = NoArtist(f);
            var rates = list.Select((w, i) => (Index: i, Rate: Rate(f, readings, artists, none, w))).Where(x => x.Rate.Score > 0).OrderByDescending(x => x.Rate.Score).ToList();
            var sure = rates.Where(x => x.Rate.Sure).ToList();
            var unclear = none && sure.Any(x => !SameArtist(list[x.Index].Artists, list[sure[0].Index].Artists));
            return (All: rates, Sure: unclear ? new() : sure);
        }).ToList();
        var hits = new Wanted?[files.Count];
        var taken = new HashSet<int>();
        foreach (var (file, index, _) in rated.SelectMany((r, i) => r.Sure.Select(x => (File: i, x.Index, x.Rate.Score))).OrderByDescending(x => x.Score))
        {
            if (hits[file] is null && taken.Add(index))
            {
                hits[file] = wanted[index];
            }
        }

        return rated.Select((r, i) => new Match(hits[i], r.All.Take(MaxCandidates).Select(x => wanted[x.Index]).ToList())).ToList();
    }
}
