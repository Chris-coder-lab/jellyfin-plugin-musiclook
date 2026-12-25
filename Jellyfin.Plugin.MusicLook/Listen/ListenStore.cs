namespace Jellyfin.Plugin.MusicLook.Listen;

/// <summary>One finished or abandoned play of a track, as reported by the client.</summary>
/// <param name="Id">Track id.</param>
/// <param name="Done">True if the track was played to (nearly) the end.</param>
/// <param name="Seconds">Seconds listened before the track was left (ignored when done).</param>
/// <param name="Hour">Local hour of day (0-23) of the play.</param>
public sealed record ListenEvent(string? Id, bool Done, int Seconds, int Hour);

/// <summary>Request body of the listen endpoint.</summary>
/// <param name="Events">The reported plays (at most 200 are used).</param>
public sealed record ListenRequest(IReadOnlyList<ListenEvent>? Events);

/// <summary>One row of the summary: a track the user skipped at least once.</summary>
/// <param name="Id">Track id (N format).</param>
/// <param name="Plays">How often the user started the track.</param>
/// <param name="Done">How often it was played to the end.</param>
/// <param name="Skips">How often it was left early.</param>
/// <param name="Early">How often it was left within the first ten seconds.</param>
/// <param name="AvgSkip">Average seconds heard before leaving early.</param>
/// <param name="OtherUsers">How many other accounts have played the track (0 if fewer than three).</param>
/// <param name="OtherSkippers">How many of those leave it early in at least half of their plays (0 if fewer than three accounts).</param>
public sealed record ListenTrack(string Id, int Plays, int Done, int Skips, int Early, int AvgSkip, int OtherUsers, int OtherSkippers);

/// <summary>Summary of the listening behavior of one account.</summary>
/// <param name="Plays">All plays counted for the account.</param>
/// <param name="Skips">All early leaves counted for the account.</param>
/// <param name="Hours">48 numbers: plays per hour of day (0-23), then early leaves per hour of day (24-47).</param>
/// <param name="OtherAccounts">Number of other accounts with data (no names are ever returned).</param>
/// <param name="Tracks">The most skipped tracks of the account.</param>
/// <param name="Recording">False when the account has switched the recording off.</param>
public sealed record ListenSummary(int Plays, int Skips, IReadOnlyList<int> Hours, int OtherAccounts, IReadOnlyList<ListenTrack> Tracks, bool Recording);

/// <summary>Counts, per account and track, how often a track is played to the end or left early. Other accounts only ever show up as numbers.</summary>
public sealed class ListenStore : JsonStore<Dictionary<string, UserListen>>, IDisposable
{
    private const int MaxTracksPerUser = 20000;
    private const int MaxRows = 300;
    private const int MinOtherUsers = 3;   // below this a number would tell too much about single accounts

    private bool _dirty;
    private Timer? _timer;

    /// <summary>Initializes a new instance of the <see cref="ListenStore"/> class.</summary>
    /// <param name="path">Returns the file of the store, or null while the plugin is not loaded.</param>
    public ListenStore(Func<string?> path)
        : base(path)
    {
    }

    /// <summary>Adds reported plays for one account.</summary>
    public void Add(Guid user, IEnumerable<ListenEvent> events)
    {
        lock (Gate)
        {
            var data = Data;
            var key = user.ToString("N");
            if (!data.TryGetValue(key, out var mine))
            {
                mine = new UserListen();
                data[key] = mine;
            }

            if (mine.Off)
            {
                return;
            }

            foreach (var e in events)
            {
                if (e.Id is null || !Guid.TryParse(e.Id, out var track))
                {
                    continue;
                }

                var trackKey = track.ToString("N");
                if (!mine.Tracks.TryGetValue(trackKey, out var c))
                {
                    if (mine.Tracks.Count >= MaxTracksPerUser)
                    {
                        continue;
                    }

                    c = new int[5];
                    mine.Tracks[trackKey] = c;
                }

                var hour = Math.Clamp(e.Hour, 0, 23);
                c[0]++;
                mine.Hours[hour]++;
                if (e.Done)
                {
                    c[1]++;
                    continue;
                }

                var seconds = Math.Clamp(e.Seconds, 0, 36000);
                c[2]++;
                c[4] += seconds;
                if (seconds < 10)
                {
                    c[3]++;
                }

                mine.Hours[24 + hour]++;
            }

            MarkDirty();
        }
    }

    /// <summary>Switches the recording for one account on or off (saved at once).</summary>
    public void SetRecording(Guid user, bool on)
    {
        lock (Gate)
        {
            var data = Data;
            var key = user.ToString("N");
            if (!data.TryGetValue(key, out var mine))
            {
                mine = new UserListen();
                data[key] = mine;
            }

            mine.Off = !on;
            SaveNow();
        }
    }

    /// <summary>Deletes what was counted for one account; whether it is recording stays as it is.</summary>
    public void Delete(Guid user)
    {
        lock (Gate)
        {
            var data = Data;
            var key = user.ToString("N");
            if (data.TryGetValue(key, out var mine) && mine.Off)
            {
                data[key] = new UserListen { Off = true };
            }
            else
            {
                data.Remove(key);
            }

            SaveNow();
        }
    }

    /// <summary>Removes everything about a deleted account.</summary>
    public void Remove(Guid user)
    {
        lock (Gate)
        {
            if (Data.Remove(user.ToString("N")))
            {
                SaveNow();
            }
        }
    }

    /// <summary>Builds the summary for one account.</summary>
    public ListenSummary Summary(Guid user)
    {
        lock (Gate)
        {
            var data = Data;
            var key = user.ToString("N");
            var others = data.Where(kv => kv.Key != key && kv.Value.Tracks.Count > 0).Select(kv => kv.Value).ToList();
            if (!data.TryGetValue(key, out var mine))
            {
                return new ListenSummary(0, 0, new int[48], others.Count, new List<ListenTrack>(), true);
            }

            var plays = 0;
            var skips = 0;
            foreach (var c in mine.Tracks.Values)
            {
                plays += c[0];
                skips += c[2];
            }

            var rows = new List<ListenTrack>();
            foreach (var kv in mine.Tracks.Where(kv => kv.Value[2] > 0).OrderByDescending(kv => kv.Value[2]).ThenByDescending(kv => kv.Value[0]).Take(MaxRows))
            {
                var c = kv.Value;
                var users = 0;
                var skippers = 0;
                foreach (var o in others)
                {
                    if (o.Tracks.TryGetValue(kv.Key, out var oc) && oc[0] > 0)
                    {
                        users++;
                        if (oc[2] * 2 >= oc[0])
                        {
                            skippers++;
                        }
                    }
                }

                if (users < MinOtherUsers)
                {
                    users = 0;
                    skippers = 0;
                }

                rows.Add(new ListenTrack(kv.Key, c[0], c[1], c[2], c[3], c[2] > 0 ? c[4] / c[2] : 0, users, skippers));
            }

            return new ListenSummary(plays, skips, (int[])mine.Hours.Clone(), others.Count, rows, !mine.Off);
        }
    }

    /// <summary>Writes counters that are not on disk yet.</summary>
    public void SaveIfDirty()
    {
        lock (Gate)
        {
            if (_dirty && TrySave())
            {
                _dirty = false;   // after a failure the timer tries again
            }
        }
    }

    /// <inheritdoc />
    public void Dispose() => _timer?.Dispose();

    /// <inheritdoc />
    protected override void Repair(Dictionary<string, UserListen> data)
    {
        foreach (var u in data.Values)
        {
            u.Tracks ??= new Dictionary<string, int[]>();
            if (u.Hours is null || u.Hours.Length != 48)
            {
                u.Hours = new int[48];
            }
        }
    }

    // Caller holds the lock.
    private void MarkDirty()
    {
        _dirty = true;
        _timer ??= new Timer(_ => SaveIfDirty(), null, TimeSpan.FromSeconds(60), TimeSpan.FromSeconds(60));
    }

    // Caller holds the lock. For changes the user asked for: a failure is reported, and the timer tries again.
    private void SaveNow()
    {
        MarkDirty();
        if (Save())
        {
            _dirty = false;
        }
    }
}

/// <summary>Counters of one account (stored in listen.json).</summary>
public sealed class UserListen
{
    /// <summary>Gets or sets per track: plays, done, skips, early skips, seconds heard before skipping.</summary>
    public Dictionary<string, int[]> Tracks { get; set; } = new();

    /// <summary>Gets or sets plays per hour (0-23) followed by early leaves per hour (24-47).</summary>
    public int[] Hours { get; set; } = new int[48];

    /// <summary>Gets or sets a value indicating whether the account has switched the recording off.</summary>
    public bool Off { get; set; }
}
