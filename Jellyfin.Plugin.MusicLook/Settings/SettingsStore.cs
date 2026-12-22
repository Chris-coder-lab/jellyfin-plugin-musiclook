using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Jellyfin.Plugin.MusicLook.Settings;

/// <summary>
/// The settings of the accounts (settings.json). The server does not know what a key means: the client checks every value
/// against its table. Here only the shape and the size are limited, and locked keys are never stored.
/// </summary>
public sealed class SettingsStore
{
    /// <summary>Most keys one account can have.</summary>
    public const int MaxKeys = 200;

    private const int MaxText = 500;

    private static readonly Regex KeyRule = new("^[a-z][a-zA-Z0-9]{0,40}\\z", RegexOptions.CultureInvariant);

    private readonly object _gate = new();
    private readonly Func<string?> _path;
    private Dictionary<string, Dictionary<string, JsonElement>>? _data;

    /// <summary>Initializes a new instance of the <see cref="SettingsStore"/> class.</summary>
    /// <param name="path">Returns the file of the store, or null while the plugin is not loaded.</param>
    public SettingsStore(Func<string?> path) => _path = path;

    /// <summary>Reads the comma separated list of locked keys of the plugin configuration.</summary>
    public static string[] Locked(string? raw) =>
        (raw ?? string.Empty).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(k => KeyRule.IsMatch(k)).Distinct().Take(MaxKeys).ToArray();

    /// <summary>Reads the administrator's defaults of the plugin configuration; broken text means none.</summary>
    public static Dictionary<string, JsonElement> Defaults(string? raw)
    {
        var result = new Dictionary<string, JsonElement>();
        try
        {
            using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(raw) ? "{}" : raw);
            if (doc.RootElement.ValueKind == JsonValueKind.Object)
            {
                foreach (var p in doc.RootElement.EnumerateObject())
                {
                    if (KeyRule.IsMatch(p.Name) && Simple(p.Value) && result.Count < MaxKeys)
                    {
                        result[p.Name] = p.Value.Clone();
                    }
                }
            }
        }
        catch (JsonException)
        {
            // broken text: no defaults
        }

        return result;
    }

    /// <summary>The text value that counts for one account: a lock beats the account, the account beats the default.</summary>
    public string? Effective(Guid user, string key, string? defaultsRaw, string? lockedRaw)
    {
        var mine = Get(user);
        if (!Locked(lockedRaw).Contains(key) && mine.TryGetValue(key, out var own) && own.ValueKind == JsonValueKind.String)
        {
            return own.GetString();
        }

        return Defaults(defaultsRaw).TryGetValue(key, out var d) && d.ValueKind == JsonValueKind.String ? d.GetString() : null;
    }

    /// <summary>Combines the Jam limits of the server with the wishes of the host.</summary>
    public static (int Max, bool AutoClose) Jam(int serverMax, bool serverAutoClose, string? max, string? autoClose)
    {
        // A member count below the server limit is allowed, never above it.
        var wanted = int.TryParse(max, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) && n >= 2 ? Math.Min(n, serverMax) : serverMax;
        return (wanted, autoClose == "1" || (autoClose != "0" && serverAutoClose));
    }

    /// <summary>Gets the values of one account.</summary>
    public Dictionary<string, JsonElement> Get(Guid user)
    {
        lock (_gate)
        {
            return Load().TryGetValue(user.ToString("N"), out var mine) ? new Dictionary<string, JsonElement>(mine) : new Dictionary<string, JsonElement>();
        }
    }

    /// <summary>Changes values of one account (null removes one) and returns all of them.</summary>
    public Dictionary<string, JsonElement> Update(Guid user, IReadOnlyDictionary<string, JsonElement> values, IReadOnlyCollection<string> locked)
    {
        lock (_gate)
        {
            var data = Load();
            var key = user.ToString("N");
            var mine = data.TryGetValue(key, out var stored) ? new Dictionary<string, JsonElement>(stored) : new Dictionary<string, JsonElement>();
            var changed = false;
            foreach (var (name, value) in values.Take(MaxKeys))
            {
                if (!KeyRule.IsMatch(name) || locked.Contains(name))
                {
                    continue;
                }

                if (value.ValueKind == JsonValueKind.Null)
                {
                    changed |= mine.Remove(name);
                }
                else if (Simple(value) && (mine.ContainsKey(name) || mine.Count < MaxKeys))
                {
                    mine[name] = value.Clone();
                    changed = true;
                }
            }

            if (changed)
            {
                data[key] = mine;
                Save();
            }

            return new Dictionary<string, JsonElement>(mine);
        }
    }

    /// <summary>Forgets a deleted account.</summary>
    public void Remove(Guid user)
    {
        lock (_gate)
        {
            if (Load().Remove(user.ToString("N")))
            {
                Save();
            }
        }
    }

    private static bool Simple(JsonElement v) => v.ValueKind switch
    {
        JsonValueKind.True or JsonValueKind.False or JsonValueKind.Number => true,
        JsonValueKind.String => v.GetString()!.Length <= MaxText,
        _ => false
    };

    private Dictionary<string, Dictionary<string, JsonElement>> Load()
    {
        if (_data is not null)
        {
            return _data;
        }

        var path = _path();
        if (path is null)
        {
            return new Dictionary<string, Dictionary<string, JsonElement>>();
        }

        // An I/O error is thrown: we must not overwrite the file with empty data.
        return _data = JsonFile.Load<Dictionary<string, Dictionary<string, JsonElement>>>(path) ?? new Dictionary<string, Dictionary<string, JsonElement>>();
    }

    private void Save()
    {
        var path = _path();
        if (path is not null && _data is not null)
        {
            // A failed write is reported to the caller: the browser sends the values again later.
            JsonFile.Save(path, _data);
        }
    }
}
