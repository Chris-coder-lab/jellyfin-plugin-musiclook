using System.Text.Json;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.MusicLook;

/// <summary>Reading and writing of the small JSON files in the plugin data folder.</summary>
internal static class JsonFile
{
    /// <summary>Gets or sets the logger (set by the plugin).</summary>
    public static ILogger? Log { get; set; }

    /// <summary>
    /// Reads a file. Returns null if it does not exist. A file with invalid JSON is renamed to
    /// &lt;file&gt;.defekt-&lt;time&gt; and null is returned. I/O errors are thrown: the caller must not
    /// go on with empty data and overwrite the file.
    /// </summary>
    public static T? Load<T>(string path)
        where T : class
    {
        using var part = PerfTiming.Disk();
        try
        {
            string text;
            try
            {
                text = File.ReadAllText(path);
            }
            catch (Exception ex) when (ex is FileNotFoundException or DirectoryNotFoundException)
            {
                return null;
            }

            try
            {
                return JsonSerializer.Deserialize<T>(text);
            }
            catch (JsonException ex)
            {
                var aside = path + ".defekt-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmssfff", System.Globalization.CultureInfo.InvariantCulture);
                File.Move(path, aside);
                Log?.LogError(ex, "Music Look: {File} ist beschaedigt und wurde in {Aside} umbenannt.", path, aside);
                return null;
            }
        }
        catch (Exception ex)
        {
            Log?.LogError(ex, "Music Look: {File} konnte nicht gelesen werden.", path);
            throw;
        }
    }

    /// <summary>Writes a file through a temporary file, so that it is never half written.</summary>
    public static void Save<T>(string path, T value)
    {
        using var part = PerfTiming.Disk();
        var tmp = path + ".tmp";
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(tmp, JsonSerializer.Serialize(value));
            File.Move(tmp, path, true);
        }
        catch (Exception ex)
        {
            Log?.LogError(ex, "Music Look: {File} konnte nicht gespeichert werden.", path);
            try
            {
                File.Delete(tmp);
            }
            catch (Exception)
            {
                // nothing was written
            }

            throw;
        }
    }
}
