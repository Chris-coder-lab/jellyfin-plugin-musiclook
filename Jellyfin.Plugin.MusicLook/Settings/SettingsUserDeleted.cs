using Jellyfin.Data.Events.Users;
using MediaBrowser.Controller.Events;

namespace Jellyfin.Plugin.MusicLook.Settings;

/// <summary>Removes the settings of a deleted account.</summary>
public sealed class SettingsUserDeleted : IEventConsumer<UserDeletedEventArgs>
{
    private readonly SettingsStore _store;

    /// <summary>Initializes a new instance of the <see cref="SettingsUserDeleted"/> class.</summary>
    public SettingsUserDeleted(SettingsStore store) => _store = store;

    /// <inheritdoc />
    public Task OnEvent(UserDeletedEventArgs eventArgs)
    {
        _store.Remove(eventArgs.Argument.Id);
        return Task.CompletedTask;
    }
}
