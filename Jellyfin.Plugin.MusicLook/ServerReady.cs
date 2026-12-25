namespace Jellyfin.Plugin.MusicLook;

/// <summary>Waits for the end of Jellyfin's start. There is no fixed time: Jellyfin itself says when it is done.</summary>
internal static class ServerReady
{
    /// <summary>Returns as soon as Jellyfin reports its start as completed (it offers no event for this).</summary>
    /// <param name="completed">Asks Jellyfin (<c>CoreStartupHasCompleted</c>).</param>
    /// <param name="token">Ends the wait.</param>
    public static async Task Wait(Func<bool> completed, CancellationToken token)
    {
        while (!completed())
        {
            await Task.Delay(100, token).ConfigureAwait(false);
        }
    }
}
