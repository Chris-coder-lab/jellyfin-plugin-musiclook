using System.Collections.Concurrent;
using System.Security.Cryptography;

namespace Jellyfin.Plugin.MusicLook.Jam;

/// <summary>
/// One entry of a Jam queue. Only ids are stored, never titles, so nothing leaks past library permissions.
/// <c>Seq</c> is unique per entry within a Jam, so clients can tell "the same song again" from "still the same entry".
/// </summary>
public sealed record JamEntry(Guid ItemId, Guid AddedBy, long Seq);

/// <summary>Playback position of the current entry as reported by the device that plays it (At: server time in Unix milliseconds, Device: random per-page token, not a device id).</summary>
public sealed record JamPlayback(long Seq, long PositionMs, bool Paused, long At, string Device);

/// <summary>
/// Shared pause state. <c>Cmd</c> counts the pause/play commands of the members; the device that plays the current entry carries out every command
/// it has not seen yet (<c>Device</c> is the random per-page token of the member who gave it, so that device does not repeat its own command).
/// <c>SeekCmd</c> is the number of the last command that also moved the position to <c>SeekMs</c>.
/// </summary>
public sealed record JamPause(bool Paused, long Cmd, string Device, long SeekCmd, long SeekMs);

/// <summary>A page that is open in the Jam (Id: random per-page token). Exactly one of them plays the music.</summary>
public sealed record JamDevice(string Id, Guid User, string Name);

/// <summary>Somebody wants the music on the device of somebody else, who has to agree.</summary>
public sealed record JamRequest(long Id, Guid By, string Device, Guid User);

/// <summary>How the last request ended: accepted, declined or timeout.</summary>
public sealed record JamAnswer(long Id, Guid By, Guid User, string Result);

/// <summary>An invitation of the host: open or declined.</summary>
public sealed record JamInvited(Guid User, string State);

/// <summary>An invitation as the invited account sees it.</summary>
public sealed record JamInvitation(string Code, Guid By);

/// <summary>A member of a Jam with the number of tracks this member has added and the join time (Unix milliseconds).</summary>
public sealed record JamMember(Guid Id, int Added, long Joined);

/// <summary>Snapshot of a Jam handed to clients. <c>Names</c> (user id to name) is filled in by the controller.</summary>
public sealed record JamState(
    string Code,
    Guid Host,
    long Version,
    int Index,
    IReadOnlyList<JamEntry> Queue,
    IReadOnlyList<Guid> Members,
    JamPlayback? Playback,
    JamPause Pause,
    bool AutoClose,
    long Created,
    int Played,
    IReadOnlyList<JamMember> People,
    IReadOnlyList<JamDevice> Devices,
    string Player,
    JamRequest? Request,
    JamAnswer? Answer,
    IReadOnlyList<JamInvited> Invited,
    long Now)
{
    /// <summary>Gets the display names of the members (user id in "N" format to name).</summary>
    public IReadOnlyDictionary<string, string>? Names { get; init; }
}

/// <summary>Result of a Jam operation.</summary>
public sealed record JamResult(JamState? State, string? Error);

/// <summary>In-memory Jam sessions: one shared queue, played one after another on exactly one device of the group.</summary>
public sealed class JamService
{
    private const int MaxQueue = 200;
    private const int MaxSessions = 500;
    private const int MaxSessionsPerUser = 3;
    private const int MaxFailedJoins = 10;
    private const string Alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static readonly TimeSpan Ttl = TimeSpan.FromHours(6);
    private static readonly TimeSpan FailWindow = TimeSpan.FromMinutes(5);
    private const int MaxDevicesPerUser = 5;
    private const int MaxInvites = 50;
    private const long AnswerWithin = 30_000;        // ms until a request counts as not accepted
    private const long InviteLasts = 15 * 60_000;
    private const long DeviceGone = 100_000;         // ms without a sign of life; a hidden page only calls once a minute
    private static readonly TimeSpan Silence = TimeSpan.FromMinutes(10);   // a member without a sign of life for this long is removed

    private readonly ConcurrentDictionary<string, Session> _sessions = new();
    private readonly ConcurrentDictionary<Guid, (int Count, DateTime Start)> _failedJoins = new();
    private readonly TimeProvider _time;

    /// <summary>Initializes a new instance of the <see cref="JamService"/> class.</summary>
    public JamService(TimeProvider? time = null)
    {
        _time = time ?? TimeProvider.System;
    }

    /// <summary>Checks the code format (6 chars from the allowed alphabet).</summary>
    public static bool IsValidCode(string? code)
    {
        if (code is null || code.Length != 6)
        {
            return false;
        }

        foreach (var c in code)
        {
            if (Alphabet.IndexOf(c) < 0)
            {
                return false;
            }
        }

        return true;
    }

    /// <summary>Creates a new Jam hosted by <paramref name="user"/>.</summary>
    public JamResult Create(Guid user, int maxMembers, bool autoClose = true, string? device = null, string? name = null)
    {
        Cleanup();
        if (_sessions.Count >= MaxSessions)
        {
            return new JamResult(null, "limit");
        }

        if (_sessions.Values.Count(s => s.Host == user) >= MaxSessionsPerUser)
        {
            return new JamResult(null, "limit");
        }

        for (var attempt = 0; attempt < 20; attempt++)
        {
            var code = NewCode();
            var session = new Session(code, user, Math.Clamp(maxMembers, 2, 20), autoClose, Now());
            session.Members.Add(user);
            session.Joined[user] = Now();
            session.Seen[user] = Now();
            session.LastActive = _time.GetUtcNow();
            SeeDevice(session, user, device, name);
            if (_sessions.TryAdd(code, session))
            {
                lock (session.Gate)
                {
                    return new JamResult(Snapshot(session), null);
                }
            }
        }

        return new JamResult(null, "limit");
    }

    /// <summary>Joins an existing Jam.</summary>
    public JamResult Join(string code, Guid user, string? device = null, string? name = null)
    {
        if (IsBlocked(user))
        {
            return new JamResult(null, "rate");
        }

        if (!_sessions.TryGetValue(code, out var session) || Expired(session))
        {
            RegisterFailure(user);
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!Prune(session, user))
            {
                return new JamResult(null, "not_found");
            }

            if (session.Banned.Contains(user))
            {
                return new JamResult(null, "not_found");
            }

            session.Invited.Remove(user);
            if (!session.Members.Contains(user))
            {
                if (session.Members.Count >= session.MaxMembers)
                {
                    return new JamResult(null, "full");
                }

                session.Members.Add(user);
                session.Joined[user] = Now();
                session.Seen[user] = Now();
                Touch(session);
            }

            SeeDevice(session, user, device, name);
            return new JamResult(Snapshot(session), null);
        }
    }

    /// <summary>Leaves a Jam; an empty Jam is removed, the host role moves on. With auto-close on, the last remaining member is removed too (a Jam of one is over).</summary>
    public JamResult Leave(string code, Guid user)
    {
        if (!_sessions.TryGetValue(code, out var session))
        {
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!session.Members.Contains(user))
            {
                return new JamResult(null, "forbidden");
            }

            RemoveMember(session, user);
            return new JamResult(null, null);
        }
    }

    // Caller holds the lock. Returns false when this ended the Jam.
    private bool RemoveMember(Session session, Guid user)
    {
        session.Members.Remove(user);
        if (session.Members.Count == 0 || (session.AutoClose && session.Members.Count == 1))
        {
            _sessions.TryRemove(session.Code, out _);
            Touch(session);   // wakes the waiting calls: they find no Jam
            return false;
        }

        if (session.Host == user)
        {
            session.Host = session.Members.OrderBy(m => session.Joined.GetValueOrDefault(m)).First();
        }

        session.Devices.RemoveAll(d => d.User == user);
        if (session.Request is { } r && (r.By == user || r.User == user))
        {
            session.Request = null;
        }

        FixPlayer(session);
        Touch(session);
        return true;
    }

    // Caller holds the lock. The caller of the request counts as alive; members silent for too long leave.
    // Checked on every access instead of with a timer. Returns false when this ended the Jam.
    private bool Prune(Session session, Guid caller)
    {
        var now = Now();
        if (session.Members.Contains(caller))
        {
            session.Seen[caller] = now;
        }

        foreach (var member in session.Members.Where(m => now - session.Seen[m] > (long)Silence.TotalMilliseconds).ToList())
        {
            if (!RemoveMember(session, member))
            {
                return false;
            }
        }

        // a device that is gone cannot play; the music waits (paused) on another device of the host
        if (session.Devices.RemoveAll(d => now - d.Seen > DeviceGone) > 0)
        {
            FixPlayer(session);
            Touch(session);
        }

        if (session.Request is { } r && now - r.At > AnswerWithin)
        {
            Answer(session, "timeout");
        }

        foreach (var old in session.Invited.Where(i => now - i.Value.At > InviteLasts).Select(i => i.Key).ToList())
        {
            session.Invited.Remove(old);
        }

        return true;
    }

    // Caller holds the lock. Notes a sign of life of a page; new pages are added, the first page of the Jam becomes the player.
    private void SeeDevice(Session session, Guid user, string? device, string? name)
    {
        var id = Short(device, 64);
        if (id.Length == 0)
        {
            return;
        }

        var known = session.Devices.Find(d => d.Id == id);
        if (known is not null)
        {
            if (known.User == user)
            {
                known.Seen = Now();
            }

            return;
        }

        var mine = session.Devices.Where(d => d.User == user).OrderBy(d => d.Seen).ToList();
        if (mine.Count >= MaxDevicesPerUser)
        {
            session.Devices.Remove(mine.First(d => d.Id != session.Player));
        }

        session.Devices.Add(new Device(id, user, Short(name, 60)) { Seen = Now() });
        FixPlayer(session);
        Touch(session);
    }

    private static string Short(string? text, int max)
    {
        var t = new string((text ?? string.Empty).Where(c => !char.IsControl(c)).ToArray()).Trim();
        return t.Length > max ? t[..max] : t;
    }

    // Caller holds the lock. Without a playing device the newest page of the host takes over, paused. Nobody else plays without being asked:
    // if the host has no page open, the music waits until one comes back or a member chooses a device.
    private void FixPlayer(Session session)
    {
        if (session.Devices.Exists(d => d.Id == session.Player))
        {
            return;
        }

        var had = session.Player.Length > 0;
        var next = session.Devices.Where(d => d.User == session.Host).OrderByDescending(d => d.Seen).FirstOrDefault();
        session.Player = next?.Id ?? string.Empty;
        if (had)
        {
            Freeze(session, true);
        }
    }

    // Caller holds the lock. Keeps the position of the current entry for the device that plays next.
    private void Freeze(Session session, bool paused)
    {
        session.WantPaused = paused;
        session.PauseCmd++;
        session.PauseDevice = string.Empty;
        if (session.Playback is { } pb)
        {
            session.Playback = pb with { PositionMs = PositionNow(pb), At = Now(), Paused = paused, Device = session.Player };
        }
    }

    private long PositionNow(JamPlayback pb) => pb.Paused ? pb.PositionMs : pb.PositionMs + Math.Max(0, Now() - pb.At);

    // Caller holds the lock.
    private void Answer(Session session, string result)
    {
        if (session.Request is { } r)
        {
            session.Answer = new JamAnswer(r.Id, r.By, r.User, result);
            session.Request = null;
            Touch(session);
        }
    }

    // Caller holds the lock.
    private void SetPlayer(Session session, string device)
    {
        if (session.Player != device)
        {
            session.Player = device;
            Freeze(session, session.WantPaused);
        }

        session.Request = null;
        Touch(session);
    }

    // The common start of all actions of a member: the Jam exists, silent members leave, the caller belongs to it.
    private JamResult Act(string code, Guid user, Func<Session, string?> action)
    {
        if (!_sessions.TryGetValue(code, out var session) || Expired(session))
        {
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!Prune(session, user))
            {
                return new JamResult(null, "not_found");
            }

            if (!session.Members.Contains(user))
            {
                return new JamResult(null, "forbidden");
            }

            return action(session) is { } error ? new JamResult(null, error) : new JamResult(Snapshot(session), null);
        }
    }

    /// <summary>
    /// Chooses the device that plays. The own devices are taken at once; the owner of another device is asked first.
    /// </summary>
    public JamResult Choose(string code, Guid user, string device) => Act(code, user, s =>
    {
        var target = s.Devices.Find(d => d.Id == device);
        if (target is null)
        {
            return "invalid";
        }

        if (target.User == user || s.Player == device)
        {
            SetPlayer(s, device);
            return null;
        }

        s.Request = new Pending(++s.NextRequest, user, device, target.User, Now());
        Touch(s);
        return null;
    });

    /// <summary>The asked member agrees or not; only on the device that was asked for.</summary>
    public JamResult Reply(string code, Guid user, long id, bool accept) => Act(code, user, s =>
    {
        if (s.Request is not { } r || r.Id != id)
        {
            return null;   // too late: the state tells the client
        }

        if (r.User != user)
        {
            return "forbidden";
        }

        Answer(s, accept ? "accepted" : "declined");
        if (accept)
        {
            SetPlayer(s, r.Device);
        }

        return null;
    });

    /// <summary>The host removes a member; the code no longer works for that account until the host invites it again.</summary>
    public JamResult Kick(string code, Guid user, Guid member)
    {
        var ended = false;
        var r = Act(code, user, s =>
        {
            if (s.Host != user || member == user)
            {
                return "forbidden";
            }

            if (s.Members.Contains(member))
            {
                s.Banned.Add(member);
                ended = !RemoveMember(s, member);
            }

            return null;
        });
        return ended ? new JamResult(null, "not_found") : r;
    }

    /// <summary>The host invites an account.</summary>
    public JamResult Invite(string code, Guid user, Guid guest) => Act(code, user, s =>
    {
        if (s.Host != user)
        {
            return "forbidden";
        }

        if (s.Members.Contains(guest))
        {
            return null;
        }

        if (s.Members.Count >= s.MaxMembers)
        {
            return "full";
        }

        if (s.Invited.Count >= MaxInvites && !s.Invited.ContainsKey(guest))
        {
            return "limit";
        }

        s.Banned.Remove(guest);
        s.Invited[guest] = ("open", Now());
        Touch(s);
        return null;
    });

    /// <summary>The open invitations of an account.</summary>
    public IReadOnlyList<JamInvitation> Invitations(Guid user)
    {
        var list = new List<JamInvitation>();
        foreach (var s in _sessions.Values)
        {
            lock (s.Gate)
            {
                if (!Expired(s) && s.Invited.TryGetValue(user, out var i) && i.State == "open" && Now() - i.At <= InviteLasts && !s.Members.Contains(user))
                {
                    list.Add(new JamInvitation(s.Code, s.Host));
                }
            }
        }

        return list;
    }

    /// <summary>The invited account does not want to join; the host sees it.</summary>
    public void Decline(string code, Guid user)
    {
        if (_sessions.TryGetValue(code, out var s))
        {
            lock (s.Gate)
            {
                if (s.Invited.TryGetValue(user, out var i) && i.State == "open")
                {
                    s.Invited[user] = ("declined", Now());
                    Touch(s);
                }
            }
        }
    }

    /// <summary>
    /// Plays these tracks now: they are put right behind the current entry, and the Jam moves on to the first of them.
    /// The rest of the queue follows. Played entries make room when the queue is full.
    /// </summary>
    public JamResult Play(string code, Guid user, IReadOnlyList<Guid> items, long positionMs = 0, bool paused = false) => Act(code, user, s =>
    {
        if (items.Count == 0)
        {
            return "limit";
        }

        if (s.Index >= 0 && s.Index < s.Queue.Count)
        {
            s.Played++;
        }

        var at = Math.Clamp(s.Index + 1, 0, s.Queue.Count);
        var drop = Math.Clamp(s.Queue.Count + items.Count - MaxQueue, 0, at);
        s.Queue.RemoveRange(0, drop);
        at -= drop;
        var room = items.Take(MaxQueue - s.Queue.Count).ToList();
        if (room.Count == 0)
        {
            return "limit";
        }

        s.Queue.InsertRange(at, room.Select(id => new JamEntry(id, user, ++s.NextSeq)).ToList());
        s.Added[user] = s.Added.GetValueOrDefault(user) + room.Count;
        s.Index = at;
        ResetPlayback(s);
        s.WantPaused = paused;
        if (positionMs > 0 || paused)
        {
            s.Playback = new JamPlayback(s.Queue[at].Seq, Math.Max(0, positionMs), paused, Now(), s.Player);
        }

        Touch(s);
        return null;
    });

    /// <summary>
    /// Like <see cref="Get"/>, but waits until something changes (long polling), so that pause and skip arrive at once.
    /// </summary>
    public async Task<JamResult> Wait(string code, Guid user, long since, TimeSpan max, string? device, string? name, CancellationToken token)
    {
        var end = _time.GetUtcNow() + max;
        while (true)
        {
            Task changed;
            if (!_sessions.TryGetValue(code, out var session))
            {
                return new JamResult(null, "not_found");
            }

            lock (session.Gate)
            {
                changed = session.Changed.Task;   // taken before the look, so that no change is missed
            }

            var r = Get(code, user, since, device, name);
            var left = end - _time.GetUtcNow();
            if (r.State is not null || r.Error is not null || left <= TimeSpan.Zero)
            {
                return r;
            }

            // an open request ends by itself after a while: look again then
            using var stop = CancellationTokenSource.CreateLinkedTokenSource(token);
            var pause = left < TimeSpan.FromSeconds(5) ? left : TimeSpan.FromSeconds(5);
            await Task.WhenAny(changed, Task.Delay(pause, _time, stop.Token)).ConfigureAwait(false);
            await stop.CancelAsync().ConfigureAwait(false);
            token.ThrowIfCancellationRequested();
        }
    }

    /// <summary>Returns the state; <c>null</c> state with no error means unchanged since <paramref name="since"/>.</summary>
    public JamResult Get(string code, Guid user, long since, string? device = null, string? name = null)
    {
        if (!_sessions.TryGetValue(code, out var session) || Expired(session))
        {
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!Prune(session, user))
            {
                return new JamResult(null, "not_found");
            }

            if (!session.Members.Contains(user))
            {
                return new JamResult(null, "forbidden");
            }

            session.LastActive = _time.GetUtcNow();
            SeeDevice(session, user, device, name);
            return since == session.Version ? new JamResult(null, null) : new JamResult(Snapshot(session), null);
        }
    }

    /// <summary>Appends tracks to the queue.</summary>
    public JamResult Add(string code, Guid user, IReadOnlyList<Guid> items)
    {
        if (!_sessions.TryGetValue(code, out var session) || Expired(session))
        {
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!Prune(session, user))
            {
                return new JamResult(null, "not_found");
            }

            if (!session.Members.Contains(user))
            {
                return new JamResult(null, "forbidden");
            }

            if (items.Count == 0 || session.Queue.Count + items.Count > MaxQueue)
            {
                return new JamResult(null, "limit");
            }

            var oldCount = session.Queue.Count;
            foreach (var id in items)
            {
                session.Queue.Add(new JamEntry(id, user, ++session.NextSeq));
            }

            session.Added[user] = (session.Added.TryGetValue(user, out var had) ? had : 0) + items.Count;
            if (session.Index < 0 || session.Index >= oldCount)
            {
                session.Index = oldCount;
                ResetPlayback(session);
            }

            Touch(session);
            return new JamResult(Snapshot(session), null);
        }
    }

    /// <summary>Removes a queue entry (own entries, or any entry as host).</summary>
    public JamResult Remove(string code, Guid user, long seq)
    {
        if (!_sessions.TryGetValue(code, out var session) || Expired(session))
        {
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!Prune(session, user))
            {
                return new JamResult(null, "not_found");
            }

            if (!session.Members.Contains(user))
            {
                return new JamResult(null, "forbidden");
            }

            var index = session.Queue.FindIndex(q => q.Seq == seq);
            if (index < 0)
            {
                return new JamResult(Snapshot(session), null);   // already gone
            }

            if (session.Queue[index].AddedBy != user && session.Host != user)
            {
                return new JamResult(null, "forbidden");
            }

            session.Queue.RemoveAt(index);
            if (index == session.Index)
            {
                ResetPlayback(session);
            }

            if (index < session.Index)
            {
                session.Index--;
            }

            Touch(session);
            return new JamResult(Snapshot(session), null);
        }
    }

    /// <summary>
    /// Compare-and-set advance: only moves when the current index still equals <paramref name="from"/>,
    /// so several clients reporting the end of the same track advance only once.
    /// </summary>
    public JamResult Advance(string code, Guid user, int from, int? to)
    {
        if (!_sessions.TryGetValue(code, out var session) || Expired(session))
        {
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!Prune(session, user))
            {
                return new JamResult(null, "not_found");
            }

            if (!session.Members.Contains(user))
            {
                return new JamResult(null, "forbidden");
            }

            if (session.Index == from)
            {
                var target = to ?? from + 1;
                session.Index = Math.Clamp(target, 0, session.Queue.Count);
                if (from >= 0 && from < session.Queue.Count && session.Index != from)
                {
                    session.Played++;
                }

                ResetPlayback(session);
                Touch(session);
            }

            return new JamResult(Snapshot(session), null);
        }
    }

    /// <summary>Stores the playback position reported by the device that plays the current entry; ignored when the entry is no longer current.</summary>
    public JamResult Report(string code, Guid user, long seq, long positionMs, bool paused, string? device, long ack = long.MaxValue)
    {
        if (!_sessions.TryGetValue(code, out var session) || Expired(session))
        {
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!Prune(session, user))
            {
                return new JamResult(null, "not_found");
            }

            if (!session.Members.Contains(user))
            {
                return new JamResult(null, "forbidden");
            }

            if (session.Index < 0 || session.Index >= session.Queue.Count || session.Queue[session.Index].Seq != seq)
            {
                return new JamResult(Snapshot(session), null);
            }

            var dev = device ?? string.Empty;
            if (dev.Length > 64)
            {
                dev = dev.Substring(0, 64);
            }

            // Only the chosen device plays; what another one still reports does not count.
            if (session.Player.Length > 0 && dev != session.Player)
            {
                return new JamResult(Snapshot(session), null);
            }

            // A device that has not yet carried out the latest pause/play command still reports the old state: the wanted state stays.
            if (ack < session.PauseCmd)
            {
                paused = session.WantPaused;
                if (session.SeekCmd > ack)
                {
                    return new JamResult(Snapshot(session), null);   // the new position is still on its way to the device
                }
            }
            else
            {
                session.WantPaused = paused;
            }

            session.Playback = new JamPlayback(seq, Math.Max(0, positionMs), paused, Now(), dev);
            Touch(session);
            return new JamResult(Snapshot(session), null);
        }
    }

    /// <summary>Pauses, resumes or seeks the Jam for everyone: the device that plays the current entry carries the command out when it next sees it.</summary>
    public JamResult Pause(string code, Guid user, bool? paused, string? device, long? seekMs = null)
    {
        if (!_sessions.TryGetValue(code, out var session) || Expired(session))
        {
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!Prune(session, user))
            {
                return new JamResult(null, "not_found");
            }

            if (!session.Members.Contains(user))
            {
                return new JamResult(null, "forbidden");
            }

            if (session.Index < 0 || session.Index >= session.Queue.Count)
            {
                return new JamResult(null, "invalid");
            }

            var dev = device ?? string.Empty;
            if (dev.Length > 64)
            {
                dev = dev.Substring(0, 64);
            }

            session.WantPaused = paused ?? session.WantPaused;
            session.PauseCmd++;
            session.PauseDevice = dev;
            var pb = session.Playback;
            if (seekMs is { } to)
            {
                session.SeekCmd = session.PauseCmd;
                session.SeekMs = Math.Max(0, to);
                pb = new JamPlayback(session.Queue[session.Index].Seq, session.SeekMs, true, Now(), pb?.Device ?? session.Player);
            }

            if (pb is not null)
            {
                // Show the new state at once; the position is the one the playing device would be at now.
                session.Playback = pb with { Paused = session.WantPaused, PositionMs = PositionNow(pb), At = Now() };
            }

            Touch(session);
            return new JamResult(Snapshot(session), null);
        }
    }

    /// <summary>Changes the settings of a Jam (host only): whether the Jam ends when only one member is left.</summary>
    public JamResult SetAutoClose(string code, Guid user, bool autoClose)
    {
        if (!_sessions.TryGetValue(code, out var session) || Expired(session))
        {
            return new JamResult(null, "not_found");
        }

        lock (session.Gate)
        {
            if (!Prune(session, user))
            {
                return new JamResult(null, "not_found");
            }

            if (!session.Members.Contains(user))
            {
                return new JamResult(null, "forbidden");
            }

            if (session.Host != user)
            {
                return new JamResult(null, "forbidden");
            }

            session.AutoClose = autoClose;
            Touch(session);
            return new JamResult(Snapshot(session), null);
        }
    }

    private long Now() => _time.GetUtcNow().ToUnixTimeMilliseconds();

    private bool Expired(Session s) => _time.GetUtcNow() - s.LastActive > Ttl;

    private static void ResetPlayback(Session s)
    {
        s.Playback = null;
        s.WantPaused = false;
    }

    private static string NewCode()
    {
        Span<char> buf = stackalloc char[6];
        for (var i = 0; i < buf.Length; i++)
        {
            buf[i] = Alphabet[RandomNumberGenerator.GetInt32(Alphabet.Length)];
        }

        return new string(buf);
    }

    private void Touch(Session s)
    {
        s.Version++;
        s.LastActive = _time.GetUtcNow();
        var waiting = s.Changed;
        s.Changed = new(TaskCreationOptions.RunContinuationsAsynchronously);
        waiting.TrySetResult();
    }

    private JamState Snapshot(Session s) =>
        new(
            s.Code,
            s.Host,
            s.Version,
            s.Index,
            s.Queue.ToArray(),
            s.Members.ToArray(),
            s.Playback,
            new JamPause(s.WantPaused, s.PauseCmd, s.PauseDevice, s.SeekCmd, s.SeekMs),
            s.AutoClose,
            s.Created,
            s.Played,
            s.Members.Select(m => new JamMember(m, s.Added.TryGetValue(m, out var n) ? n : 0, s.Joined.TryGetValue(m, out var j) ? j : s.Created)).ToArray(),
            s.Devices.Select(d => new JamDevice(d.Id, d.User, d.Name)).ToArray(),
            s.Player,
            s.Request is { } r ? new JamRequest(r.Id, r.By, r.Device, r.User) : null,
            s.Answer,
            s.Invited.Select(i => new JamInvited(i.Key, i.Value.State)).ToArray(),
            Now());

    private void Cleanup()
    {
        foreach (var pair in _sessions)
        {
            lock (pair.Value.Gate)
            {
                if (Expired(pair.Value))
                {
                    _sessions.TryRemove(pair.Key, out _);
                }
                else
                {
                    Prune(pair.Value, Guid.Empty);
                }
            }
        }
    }

    private bool IsBlocked(Guid user)
    {
        if (!_failedJoins.TryGetValue(user, out var f))
        {
            return false;
        }

        if (DateTime.UtcNow - f.Start > FailWindow)
        {
            _failedJoins.TryRemove(user, out _);
            return false;
        }

        return f.Count >= MaxFailedJoins;
    }

    private void RegisterFailure(Guid user)
    {
        _failedJoins.AddOrUpdate(
            user,
            _ => (1, DateTime.UtcNow),
            (_, old) => DateTime.UtcNow - old.Start > FailWindow ? (1, DateTime.UtcNow) : (old.Count + 1, old.Start));
    }

    private sealed record Pending(long Id, Guid By, string Device, Guid User, long At);

    private sealed class Device
    {
        public Device(string id, Guid user, string name)
        {
            Id = id;
            User = user;
            Name = name;
        }

        public string Id { get; }

        public Guid User { get; }

        public string Name { get; }

        public long Seen { get; set; }
    }

    private sealed class Session
    {
        public Session(string code, Guid host, int maxMembers, bool autoClose, long created)
        {
            Code = code;
            Host = host;
            MaxMembers = maxMembers;
            AutoClose = autoClose;
            Created = created;
        }

        public bool AutoClose { get; set; }

        public long Created { get; }

        public int Played { get; set; }

        public bool WantPaused { get; set; }

        public long PauseCmd { get; set; }

        public string PauseDevice { get; set; } = string.Empty;

        public long SeekCmd { get; set; }

        public long SeekMs { get; set; }

        public List<Device> Devices { get; } = new();

        public string Player { get; set; } = string.Empty;

        public Pending? Request { get; set; }

        public long NextRequest { get; set; }

        public JamAnswer? Answer { get; set; }

        public HashSet<Guid> Banned { get; } = new();

        public Dictionary<Guid, (string State, long At)> Invited { get; } = new();

        public TaskCompletionSource Changed { get; set; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Dictionary<Guid, int> Added { get; } = new();

        public Dictionary<Guid, long> Joined { get; } = new();

        public Dictionary<Guid, long> Seen { get; } = new();

        public string Code { get; }

        public Guid Host { get; set; }

        public int MaxMembers { get; }

        public HashSet<Guid> Members { get; } = new();

        public List<JamEntry> Queue { get; } = new();

        public int Index { get; set; } = -1;

        public JamPlayback? Playback { get; set; }

        public long NextSeq;

        public long Version { get; set; } = 1;

        public DateTimeOffset LastActive { get; set; }

        public object Gate { get; } = new();
    }
}
