using Jellyfin.Data.Events.Users;
using MediaBrowser.Controller.Events;
using Microsoft.Extensions.Hosting;

namespace Jellyfin.Plugin.MusicLook.Listen;

/// <summary>Writes counters that are still only in memory when Jellyfin stops.</summary>
public sealed class ListenFlushService : IHostedService
{
    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    /// <inheritdoc />
    public Task StopAsync(CancellationToken cancellationToken)
    {
        ListenStore.SaveIfDirty();
        return Task.CompletedTask;
    }
}

/// <summary>Removes the counters of deleted accounts.</summary>
public sealed class ListenUserDeleted : IEventConsumer<UserDeletedEventArgs>
{
    /// <inheritdoc />
    public Task OnEvent(UserDeletedEventArgs eventArgs)
    {
        ListenStore.Remove(eventArgs.Argument.Id);
        return Task.CompletedTask;
    }
}
