namespace Jellyfin.Plugin.MusicLook;

/// <summary>
/// Common part of the small stores: one JSON file in the plugin data folder, read at the first use and guarded by one lock.
/// </summary>
/// <typeparam name="T">Content of the file.</typeparam>
public abstract class JsonStore<T>
    where T : class, new()
{
    private readonly Func<string?> _path;
    private T? _data;

    /// <summary>Initializes a new instance of the <see cref="JsonStore{T}"/> class.</summary>
    /// <param name="path">Returns the file of the store, or null while the plugin is not loaded.</param>
    protected JsonStore(Func<string?> path) => _path = path;

    /// <summary>Gets the lock; every access to <see cref="Data"/> and <see cref="Save"/> happens inside it.</summary>
    protected object Gate { get; } = new();

    /// <summary>Gets the content of the file. An I/O error is thrown: the file must not be overwritten with empty data.</summary>
    protected T Data
    {
        get
        {
            if (_data is not null)
            {
                return _data;
            }

            var path = _path();
            if (path is null)
            {
                return new T();
            }

            var loaded = JsonFile.Load<T>(path) ?? new T();
            Repair(loaded);
            return _data = loaded;
        }
    }

    /// <summary>Completes data of older versions right after loading.</summary>
    /// <param name="data">The loaded data.</param>
    protected virtual void Repair(T data)
    {
    }

    /// <summary>Writes the file; a failure is thrown.</summary>
    /// <returns>False while there is nothing to write or no place for it.</returns>
    protected bool Save()
    {
        if (_data is null || _path() is not { } path)
        {
            return false;
        }

        JsonFile.Save(path, _data);
        return true;
    }

    /// <summary>Writes the file; a failure is only logged (by <see cref="JsonFile"/>) and the data stays in memory.</summary>
    /// <returns>True if the file was written.</returns>
    protected bool TrySave()
    {
        try
        {
            return Save();
        }
        catch (Exception)
        {
            return false;
        }
    }
}
