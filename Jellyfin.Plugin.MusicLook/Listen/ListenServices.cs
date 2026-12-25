using Jellyfin.Data.Events.Users;
using MediaBrowser.Controller.Events;
using Microsoft.Extensions.Hosting;

namespace Jellyfin.Plugin.MusicLook.Listen;

/// <summary>Writes counters that are still only in memory when Jellyfin stops.</summary>
public sealed class ListenFlushService : IHostedService
{
    private readonly ListenStore _store;

    /// <summary>Initializes a new instance of the <see cref="ListenFlushService"/> class.</summary>
    /// <param name="store">The counters.</param>
    public ListenFlushService(ListenStore store) => _store = store;

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    /// <inheritdoc />
    public Task StopAsync(CancellationToken cancellationToken)
    {
        _store.SaveIfDirty();
        return Task.CompletedTask;
    }
}

/// <summary>Removes the counters of deleted accounts.</summary>
public sealed class ListenUserDeleted : IEventConsumer<UserDeletedEventArgs>
{
    private readonly ListenStore _store;

    /// <summary>Initializes a new instance of the <see cref="ListenUserDeleted"/> class.</summary>
    /// <param name="store">The counters.</param>
    public ListenUserDeleted(ListenStore store) => _store = store;

    /// <inheritdoc />
    public Task OnEvent(UserDeletedEventArgs eventArgs)
    {
        _store.Remove(eventArgs.Argument.Id);
        return Task.CompletedTask;
    }
}
