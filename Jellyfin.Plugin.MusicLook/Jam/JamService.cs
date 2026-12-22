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
/// </summary>
public sealed record JamPause(bool Paused, long Cmd, string Device);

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
    IReadOnlyList<JamMember> People)
{
    /// <summary>Gets the display names of the members (user id in "N" format to name).</summary>
    public IReadOnlyDictionary<string, string>? Names { get; init; }
}

/// <summary>Result of a Jam operation.</summary>
public sealed record JamResult(JamState? State, string? Error);

/// <summary>In-memory Jam sessions (shared queue, nacheinander abgespielt).</summary>
public sealed class JamService
{
    private const int MaxQueue = 200;
    private const int MaxSessions = 500;
    private const int MaxSessionsPerUser = 3;
    private const int MaxFailedJoins = 10;
    private const string Alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static readonly TimeSpan Ttl = TimeSpan.FromHours(6);
    private static readonly TimeSpan FailWindow = TimeSpan.FromMinutes(5);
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
    public JamResult Create(Guid user, int maxMembers, bool autoClose = true)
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
    public JamResult Join(string code, Guid user)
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
            return false;
        }

        if (session.Host == user)
        {
            session.Host = session.Members.First();
        }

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

        return true;
    }

    /// <summary>Returns the state; <c>null</c> state with no error means unchanged since <paramref name="since"/>.</summary>
    public JamResult Get(string code, Guid user, long since)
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

            // A device that has not yet carried out the latest pause/play command still reports the old state: the wanted state stays.
            if (ack < session.PauseCmd)
            {
                paused = session.WantPaused;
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

    /// <summary>Pauses or resumes the Jam for everyone: the device that plays the current entry carries the command out when it next sees it.</summary>
    public JamResult Pause(string code, Guid user, bool paused, string? device)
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

            session.WantPaused = paused;
            session.PauseCmd++;
            session.PauseDevice = dev;
            var pb = session.Playback;
            if (pb is not null)
            {
                // Show the new state at once; the position is the one the playing device would be at now.
                var now = Now();
                var pos = pb.Paused ? pb.PositionMs : pb.PositionMs + Math.Max(0, now - pb.At);
                session.Playback = pb with { Paused = paused, PositionMs = pos, At = now };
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
    }

    private static JamState Snapshot(Session s) =>
        new(
            s.Code,
            s.Host,
            s.Version,
            s.Index,
            s.Queue.ToArray(),
            s.Members.ToArray(),
            s.Playback,
            new JamPause(s.WantPaused, s.PauseCmd, s.PauseDevice),
            s.AutoClose,
            s.Created,
            s.Played,
            s.Members.Select(m => new JamMember(m, s.Added.TryGetValue(m, out var n) ? n : 0, s.Joined.TryGetValue(m, out var j) ? j : s.Created)).ToArray());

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
