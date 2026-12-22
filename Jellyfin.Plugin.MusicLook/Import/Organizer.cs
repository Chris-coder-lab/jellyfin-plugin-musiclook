using System.Globalization;
using System.Text.RegularExpressions;
using Jellyfin.Plugin.MusicLook.Inbox;

namespace Jellyfin.Plugin.MusicLook.Import;

/// <summary>Folder names, album consistency and merging of sources. No Jellyfin dependencies.</summary>
public static class Organizer
{
    /// <summary>Album artist of compilations.</summary>
    public const string Various = "Various Artists";

    private static readonly Regex Guests = new(@"\s*(?:,|;|/|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b)\s*", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    /// <summary>The first artist of an artist text, as written ("Simon &amp; Garfunkel" stays whole).</summary>
    public static string FirstArtist(string text) => Guests.Split(text).Select(s => s.Trim()).FirstOrDefault(s => s.Length > 0) ?? string.Empty;

    private static string? MostCommon(IEnumerable<string> values) =>
        values.Where(v => v.Length > 0).GroupBy(v => v, StringComparer.OrdinalIgnoreCase).OrderByDescending(g => g.Count()).Select(g => g.First()).FirstOrDefault();

    /// <summary>Gives all titles of one album the same album name, album artist, date and cover. Titles without album are unchanged.</summary>
    public static IReadOnlyList<Wanted> Harmonize(IReadOnlyList<Wanted> titles)
    {
        var result = titles.ToArray();
        foreach (var group in Enumerable.Range(0, titles.Count).Where(i => titles[i].Album.Length > 0).GroupBy(i => Matcher.Words(titles[i].Album)))
        {
            var list = group.Select(i => titles[i]).ToList();
            var albumArtist = MostCommon(list.Select(w => w.AlbumArtist));
            if (albumArtist is null)
            {
                var firsts = list.Select(w => FirstArtist(w.Artist)).Where(a => a.Length > 0).ToList();
                var common = MostCommon(firsts);
                var onAll = common is not null && list.All(w => Matcher.Artists(w.Artist).Contains(Matcher.Words(common)));
                albumArtist = onAll || firsts.Distinct(StringComparer.OrdinalIgnoreCase).Count() < 3 ? common : Various;
            }

            var album = MostCommon(list.Select(w => w.Album)) ?? string.Empty;
            var cover = MostCommon(list.Select(w => w.Cover)) ?? string.Empty;
            var date = MostCommon(list.Select(w => w.Date)) ?? string.Empty;
            foreach (var i in group)
            {
                result[i] = titles[i] with { Album = album, AlbumArtist = albumArtist ?? string.Empty, Cover = cover, Date = date };
            }
        }

        return result;
    }

    /// <summary>
    /// Adds what a search hit knows. Title, artist and cover of Spotify are never replaced. Numbers and album artist are only
    /// taken when the hit is on the same album.
    /// </summary>
    public static Wanted Merge(Wanted wanted, Wanted hit)
    {
        var sameAlbum = wanted.Album.Length == 0 || Matcher.Core(wanted.Album) == Matcher.Core(hit.Album);
        static string Or(string a, string b) => a.Length > 0 ? a : b;
        return wanted with
        {
            Album = Or(wanted.Album, hit.Album),
            AlbumArtist = sameAlbum ? Or(wanted.AlbumArtist, hit.AlbumArtist) : wanted.AlbumArtist,
            Track = sameAlbum && hit.Track > 0 ? hit.Track : wanted.Track,
            Disc = sameAlbum && hit.Disc > 0 ? hit.Disc : wanted.Disc,
            Date = sameAlbum ? Or(wanted.Date, hit.Date) : wanted.Date,
            Isrc = Or(wanted.Isrc, hit.Isrc),
            Cover = Or(wanted.Cover, hit.Cover),
        };
    }

    /// <summary>Whether a search hit is the same recording: title and version equal, an artist in common, length within 3 s.</summary>
    public static bool Fits(Wanted wanted, Wanted hit) =>
        Matcher.Core(wanted.Title) == Matcher.Core(hit.Title)
        && Matcher.Markers(wanted.Title) == Matcher.Markers(hit.Title)
        && Matcher.Artists(wanted.Artist).Intersect(Matcher.Artists(hit.Artist)).Any()
        && (wanted.Seconds <= 0 || hit.Seconds <= 0 || Math.Abs(wanted.Seconds - hit.Seconds) <= Matcher.MaxSecondsOff);

    /// <summary>Target of a title below a library folder: album artist / album / file, reusing existing folders in any case.</summary>
    public static (string ArtistDir, string AlbumDir, string Path) Target(string root, Wanted w, string extension)
    {
        var albumArtist = w.AlbumArtist.Length > 0 ? w.AlbumArtist : FirstArtist(w.Artist);
        static string? Opt(string s) => s.Length > 0 ? s : null;
        var tags = new Id3Tags(
            Opt(w.Title), Opt(w.Artist), Opt(albumArtist), Opt(w.Album),
            w.Track > 0 ? w.Track.ToString(CultureInfo.InvariantCulture) : null,
            w.Disc > 0 ? w.Disc.ToString(CultureInfo.InvariantCulture) : null);
        // the stem only matters when the title is missing
        var (artistDir, albumDir, file) = InboxSorter.Plan(tags, "_", extension);
        var a = InboxSorter.FindDir(root, artistDir);
        var b = InboxSorter.FindDir(a, albumDir);
        var target = Path.Combine(b, file);
        if (!InboxSorter.Inside(target, root) || InboxSorter.IsLink(a) || InboxSorter.IsLink(b))
        {
            throw new IOException("unsafe target path");
        }

        return (a, b, target);
    }
}
