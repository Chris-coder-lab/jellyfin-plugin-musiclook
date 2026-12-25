using Jellyfin.Data.Events.Users;
using Jellyfin.Plugin.MusicLook.Jam;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Events;
using MediaBrowser.Controller.Plugins;
using MediaBrowser.Model.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.MusicLook;

/// <summary>Registers the plugin services.</summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    /// <inheritdoc />
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddSingleton<JamService>();
        serviceCollection.AddSingleton(new JamRights(() => DataFile("jamrights.json")));
        serviceCollection.AddTransient<IStartupFilter, IndexInjectionStartupFilter>();
        serviceCollection.AddSingleton(Import.ImportService.CreateEngine);
        serviceCollection.AddHostedService<Import.ImportService>();
        serviceCollection.AddHostedService<Inbox.InboxService>();
        serviceCollection.AddSingleton(_ => new Listen.ListenStore(() => DataFile("listen.json")));   // as a factory, so that it is disposed
        serviceCollection.AddHostedService<Listen.ListenFlushService>();
        serviceCollection.AddScoped<IEventConsumer<UserDeletedEventArgs>, Listen.ListenUserDeleted>();
        serviceCollection.AddSingleton(new Gaps.GapStore(() => DataFile("gaps.json")));
        serviceCollection.AddSingleton<IScheduledTask, Gaps.GapScanTask>();
        serviceCollection.AddSingleton(new Liked.LikedStore(() => DataFile("liked.json")));
        serviceCollection.AddHostedService<Liked.LikedService>();
        serviceCollection.AddScoped<IEventConsumer<UserDeletedEventArgs>, Liked.LikedUserDeleted>();
        serviceCollection.AddSingleton(new Settings.SettingsStore(() => DataFile("settings.json")));
        serviceCollection.AddScoped<IEventConsumer<UserDeletedEventArgs>, Settings.SettingsUserDeleted>();
    }

    private static string? DataFile(string name) =>
        Plugin.Instance?.DataFolderPath is { Length: > 0 } folder ? Path.Combine(folder, name) : null;
}
