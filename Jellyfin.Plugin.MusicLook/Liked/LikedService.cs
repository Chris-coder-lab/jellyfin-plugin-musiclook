using Jellyfin.Data.Events.Users;
using MediaBrowser.Controller.Entities.Audio;
using MediaBrowser.Controller.Events;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.MusicLook.Liked;

/// <summary>
/// Watches saved user data of titles. While a title is playing, Jellyfin keeps an old copy of its data: the next playback report
/// would take back a heart that was set in the meantime. This service restores the value the user chose.
/// </summary>
public sealed class LikedService : IHostedService
{
    private readonly IUserDataManager _userData;
    private readonly IUserManager _users;
    private readonly LikedStore _store;
    private readonly ILogger<LikedService> _logger;

    /// <summary>Initializes a new instance of the <see cref="LikedService"/> class.</summary>
    public LikedService(IUserDataManager userData, IUserManager users, LikedStore store, ILogger<LikedService> logger)
    {
        _userData = userData;
        _users = users;
        _store = store;
        _logger = logger;
    }

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken)
    {
        _userData.UserDataSaved += OnSaved;
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task StopAsync(CancellationToken cancellationToken)
    {
        _userData.UserDataSaved -= OnSaved;
        return Task.CompletedTask;
    }

    private void OnSaved(object? sender, UserDataSaveEventArgs e)
    {
        try
        {
            if (e.Item is not Audio item || e.UserData is null)
            {
                return;
            }

            var byUser = e.SaveReason is UserDataSaveReason.UpdateUserRating or UserDataSaveReason.UpdateUserData or UserDataSaveReason.Import;
            var restore = _store.Saved(e.UserId, item.Id, e.UserData.IsFavorite, byUser, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            var user = restore is null ? null : _users.GetUserById(e.UserId);
            if (user is null)
            {
                return;
            }

            e.UserData.IsFavorite = restore!.Value;
            // Same item object as the playback report: saving through it also refreshes its old copy.
            _userData.SaveUserData(user, item, e.UserData, UserDataSaveReason.UpdateUserRating, CancellationToken.None);
        }
        catch (Exception ex)
        {
            // Never let this break a playback report.
            _logger.LogError(ex, "Music Look: Lieblingssong konnte nicht gesichert werden.");
        }
    }
}

/// <summary>Removes the data of deleted accounts.</summary>
public sealed class LikedUserDeleted : IEventConsumer<UserDeletedEventArgs>
{
    private readonly LikedStore _store;

    /// <summary>Initializes a new instance of the <see cref="LikedUserDeleted"/> class.</summary>
    public LikedUserDeleted(LikedStore store) => _store = store;

    /// <inheritdoc />
    public Task OnEvent(UserDeletedEventArgs eventArgs)
    {
        _store.Remove(eventArgs.Argument.Id);
        return Task.CompletedTask;
    }
}
