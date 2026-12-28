/* Music Look - Client. Aktiv nur im Musik-Bereich. Nutzt ausschliesslich die Jellyfin-REST-API
   und die Plugin-Endpunkte unter /MusicLook; es werden keine Token oder Daten nach aussen gesendet.
   Ausgelegt auf jellyfin-web 12.x (neues "modern"-Layout mit Reiter-Menue) und auf die alten Layouts mit Reiterleiste. */
(function () {
  'use strict';
  if (window.__musicLookLoaded) return;
  window.__musicLookLoaded = true;

  /* ---------- Aeltere Browser-Engines (z. B. Jellyfin Media Player mit QtWebEngine 5) ----------
     Fehlt Flex-"gap" (Chromium < 84) oder "aspect-ratio" (< 88), setzt das Script Klassen am <html>-Element; musiclook.css bringt dazu Ersatzregeln mit. */
  (function () {
    function run() {
      try {
        var root = document.documentElement, body = document.body;
        if (!root || !body) return;
        var probe = document.createElement('div');
        probe.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;left:-99px;top:0;visibility:hidden;';
        probe.appendChild(document.createElement('div'));
        probe.appendChild(document.createElement('div'));
        body.appendChild(probe);
        var gapOk = probe.scrollHeight === 1;
        body.removeChild(probe);
        var arOk = !!(window.CSS && CSS.supports && CSS.supports('aspect-ratio', '1 / 1'));
        if (!gapOk) root.classList.add('ml-nogap');
        if (!arOk) root.classList.add('ml-noar');
      } catch (e) { /* ohne Erkennung gilt die normale Darstellung */ }
    }
    if (document.body) run(); else document.addEventListener('DOMContentLoaded', run);
  })();

  var ID_RE = /^[0-9a-f]{32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
  var MUSIC_TYPES = ['MusicAlbum', 'MusicArtist', 'Audio', 'MusicGenre'];
  var PLUS_TYPES = ['Audio', 'MusicAlbum', 'MusicArtist'];

  /* ---------- Texte (Deutsch, sonst Englisch) ---------- */
  var STR = {
    de: {
      addTitle: 'Hinzufügen zu …', loadingTracks: 'Lade Titel …', noTracks: 'Keine Titel gefunden.', tracks1: '1 Titel', tracksN: '{0} Titel',
      toJam: '➕  Zur Jam-Warteschlange', newPlaylistPh: 'Neue Playlist – Name eingeben', createPlaylist: 'Neue Playlist erstellen',
      playlistCreated: 'Playlist „{0}“ erstellt', addedTo: 'Zu „{0}“ hinzugefügt', addFailed: 'Hinzufügen fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.', createFailed: 'Erstellen fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      loadFailed: 'Laden fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.', myPlaylists: 'Deine Playlists', noPlaylists: 'Noch keine bearbeitbaren Playlists.',
      plusTitle: 'Zu Playlist hinzufügen', share: 'Teilen', shareTitle: 'Playlist teilen',
      shareHint: 'Wähle Personen, die diese Playlist sehen dürfen. Entfernst du ein Häkchen, verliert die Person den Zugriff.',
      canEdit: 'darf bearbeiten', save: 'Speichern', noUsers: 'Keine weiteren Benutzer vorhanden.', usersFailed: 'Benutzerliste nicht verfügbar. Prüfe die Verbindung und versuche es noch einmal.',
      shareOnlyOwner: 'Nur der Besitzer kann eine Playlist teilen.', saved: 'Gespeichert', someFailed: '{0} Änderung(en) fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.', saveFailed: 'Speichern fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      jam: 'Jam', jamTitle: 'Jam', jamWhere: 'Wo läuft die Musik?', jamThis: 'dieses Gerät', jamPlaysHere: 'spielt', jamWaits: 'wartet auf Antwort', jamNoPlayer: 'Gerade spielt kein Gerät. Tippe auf eines.', jamAsked: '{0} wurde gefragt.', jamAskPlay: '{0} möchte die Musik der Jam auf diesem Gerät abspielen.', jamYes: 'Zulassen', jamNo: 'Ablehnen', jamAccepted: '{0} hat zugestimmt.', jamDeclined: '{0} hat abgelehnt. Die Musik bleibt, wo sie ist.', jamNoAnswer: '{0} hat nicht geantwortet. Die Musik bleibt, wo sie ist.', jamInvitedBy: '{0} lädt dich zu einer Jam ein.', jamInviteUsers: 'Einladen', jamInviteBtn: 'Einladen', jamInviteOpen: 'eingeladen', jamInviteNo: 'abgelehnt', jamNobody: 'Es gibt niemanden mehr zum Einladen.', jamKick: 'Entfernen', jamPrev: 'Voriger Titel', jamPlayThis: 'Diesen Titel spielen', jamRemoveTrack: 'Titel entfernen', jamTapPlay: 'Tippe einmal auf Abspielen, dann läuft die Jam auf diesem Gerät.', jamRightFull: 'Darf Jams starten und beitreten', jamRightJoin: 'Darf nur beitreten', jamRightOff: 'Keine Jams', jamRightSaved: 'Gespeichert. Gilt beim nächsten Laden der Seite.', jamRightFail: 'Speichern hat nicht geklappt. Prüfe die Verbindung und versuche es noch einmal.', jamIntro: 'Starte eine Jam: Die Musik läuft auf einem Gerät, alle fügen Titel hinzu und steuern mit.',
      jamStart: 'Jam starten', jamCodePh: 'Code oder Einladungslink', jamJoin: 'Beitreten', jamInvalid: 'Ungültiger Code', jamNotFound: 'Jam nicht gefunden oder voll',
      jamStartFail: 'Jam konnte nicht gestartet werden. Prüfe die Verbindung und versuche es noch einmal.', jamInviteHint: 'Andere scannen den QR-Code, öffnen den Link oder geben den Code unter „Jam“ ein.', jamCopy: 'Link kopieren', jamCopied: 'Link kopiert', jamShare: 'Teilen …', jamJoined: 'Jam beigetreten', jamEmpty: 'Die Warteschlange ist leer. Nutze das „+“ an Titeln und Alben.',
      jamPaused: 'Pausiert', jamUpNext: 'Als Nächstes', jamNext: 'Nächster Titel', jamLeave: 'Jam verlassen', jamEnded: 'Jam beendet', jamNotMember: 'Du bist nicht mehr in dieser Jam', jamAdded: 'Zur Jam hinzugefügt', jamAddFail: 'Jam: Hinzufügen fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      jamPeople: 'Wer ist dabei', jamHost: 'Gastgeber', jamYou: 'du', jamAddedN: '{0} Titel hinzugefügt', jamAdded1: '1 Titel hinzugefügt', jamAddedNone: 'noch nichts hinzugefügt',
      jamFacts: 'Fun Facts', jamFactRunning: 'Die Jam läuft seit {0}', jamFactPlayed: '{0} Titel schon gespielt', jamFactTop: 'Die meisten Titel hat {0} hinzugefügt ({1})', jamFactLeft: 'Noch {0} Musik in der Warteschlange',
      jamFactArtist: 'Lieblingskünstler der Jam: {0}', jamAutoClose: 'Jam beenden, wenn nur noch eine Person übrig ist', jamAutoCloseHost: 'Nur der Gastgeber kann das ändern.', jamEndedAlone: 'Die Jam wurde beendet, weil alle anderen gegangen sind.',
      jamInvTitle: 'Einladung zur Jam {0}. Melde dich an, dann trittst du automatisch bei.', jamInvApp: 'Lieber mit der Jellyfin-App? Kopiere den Code, öffne dort Music Look, dann Jam, und gib ihn ein.', jamInvCopy: 'Code kopieren', jamInvCopyOpen: 'Code kopieren und App öffnen', jamInvCopied: 'Code kopiert', jamInvNet: 'Der Server antwortet nicht. Der Beitritt zur Jam wird gleich noch einmal versucht.',
      jamPauseAll: 'Pause für alle', jamPlayAll: 'Weiter für alle', jamMin: '{0} Min.', jamHrMin: '{0} Std. {1} Min.', jamUnknown: 'Unbekannt', diagTitle: 'Diagnose', diagCopy: 'Kopieren', diagCopied: 'Bericht kopiert', diagRefresh: 'Aktualisieren', diagBusy: 'Wird erstellt …', diagOffer: 'Music Look konnte nicht vollständig geladen werden.', jamNoSession: 'Wiedergabe konnte nicht gestartet werden', jamQueueEnd: 'Ende der Warteschlange erreicht.', classicNote: 'Music Look konnte nicht starten. Die klassische Jellyfin-Ansicht ist aktiv.', classicRetry: 'Erneut versuchen', jamActFail: 'Die Jam hat nicht reagiert. Prüfe die Verbindung und tippe noch einmal.', track: 'Titel'
    },
    en: {
      addTitle: 'Add to …', loadingTracks: 'Loading tracks …', noTracks: 'No tracks found.', tracks1: '1 track', tracksN: '{0} tracks',
      toJam: '➕  Add to Jam queue', newPlaylistPh: 'New playlist – enter a name', createPlaylist: 'Create new playlist',
      playlistCreated: 'Playlist "{0}" created', addedTo: 'Added to "{0}"', addFailed: 'Could not add. Check the connection and try again.', createFailed: 'Could not create. Check the connection and try again.',
      loadFailed: 'Loading failed. Check the connection and try again.', myPlaylists: 'Your playlists', noPlaylists: 'No editable playlists yet.',
      plusTitle: 'Add to playlist', share: 'Share', shareTitle: 'Share playlist',
      shareHint: 'Choose who may see this playlist. Removing a tick removes their access.',
      canEdit: 'can edit', save: 'Save', noUsers: 'There are no other users.', usersFailed: 'User list not available. Check the connection and try again.',
      shareOnlyOwner: 'Only the owner can share a playlist.', saved: 'Saved', someFailed: '{0} change(s) failed. Check the connection and try again.', saveFailed: 'Could not save. Check the connection and try again.',
      jam: 'Jam', jamTitle: 'Jam', jamWhere: 'Where is the music playing?', jamThis: 'this device', jamPlaysHere: 'playing', jamWaits: 'waiting for an answer', jamNoPlayer: 'No device is playing right now. Tap one.', jamAsked: '{0} was asked.', jamAskPlay: '{0} would like to play the music of the Jam on this device.', jamYes: 'Allow', jamNo: 'Decline', jamAccepted: '{0} agreed.', jamDeclined: '{0} declined. The music stays where it is.', jamNoAnswer: '{0} did not answer. The music stays where it is.', jamInvitedBy: '{0} invites you to a Jam.', jamInviteUsers: 'Invite', jamInviteBtn: 'Invite', jamInviteOpen: 'invited', jamInviteNo: 'declined', jamNobody: 'There is nobody left to invite.', jamKick: 'Remove', jamPrev: 'Previous track', jamPlayThis: 'Play this track', jamRemoveTrack: 'Remove track', jamTapPlay: 'Tap play once, then the Jam plays on this device.', jamRightFull: 'May start and join Jams', jamRightJoin: 'May only join', jamRightOff: 'No Jams', jamRightSaved: 'Saved. Takes effect the next time the page is loaded.', jamRightFail: 'Saving did not work. Check the connection and try again.', jamIntro: 'Start a Jam: the music plays on one device, everyone adds tracks and controls it.',
      jamStart: 'Start Jam', jamCodePh: 'Code or invitation link', jamJoin: 'Join', jamInvalid: 'Invalid code', jamNotFound: 'Jam not found or full',
      jamStartFail: 'Could not start the Jam. Check the connection and try again.', jamInviteHint: 'Others scan the QR code, open the link or enter the code under “Jam”.', jamCopy: 'Copy link', jamCopied: 'Link copied', jamShare: 'Share …', jamJoined: 'Joined the Jam', jamEmpty: 'The queue is empty. Use the "+" on tracks and albums.',
      jamPaused: 'Paused', jamUpNext: 'Up next', jamNext: 'Next track', jamLeave: 'Leave Jam', jamEnded: 'Jam ended', jamNotMember: 'You are no longer in this Jam', jamAdded: 'Added to the Jam', jamAddFail: 'Jam: could not add. Check the connection and try again.',
      jamPeople: 'Who is in', jamHost: 'Host', jamYou: 'you', jamAddedN: '{0} tracks added', jamAdded1: '1 track added', jamAddedNone: 'nothing added yet',
      jamFacts: 'Fun facts', jamFactRunning: 'The Jam has been running for {0}', jamFactPlayed: '{0} tracks played so far', jamFactTop: '{0} added the most tracks ({1})', jamFactLeft: '{0} of music left in the queue',
      jamFactArtist: 'Favourite artist of the Jam: {0}', jamAutoClose: 'End the Jam when only one person is left', jamAutoCloseHost: 'Only the host can change this.', jamEndedAlone: 'The Jam ended because everyone else left.',
      jamInvTitle: 'Invitation to Jam {0}. Sign in and you will join automatically.', jamInvApp: 'Prefer the Jellyfin app? Copy the code, open Music Look there, then Jam, and enter it.', jamInvCopy: 'Copy code', jamInvCopyOpen: 'Copy code and open app', jamInvCopied: 'Code copied', jamInvNet: 'The server is not responding. Joining the Jam will be tried again shortly.',
      jamPauseAll: 'Pause for everyone', jamPlayAll: 'Resume for everyone', jamMin: '{0} min', jamHrMin: '{0} h {1} min', jamUnknown: 'Unknown', diagTitle: 'Diagnostics', diagCopy: 'Copy', diagCopied: 'Report copied', diagRefresh: 'Refresh', diagBusy: 'Creating …', diagOffer: 'Music Look could not be loaded completely.', jamNoSession: 'Playback could not be started', jamQueueEnd: 'End of the queue reached.', classicNote: 'Music Look could not start. The classic Jellyfin view is active.', classicRetry: 'Try again', jamActFail: 'The Jam did not respond. Check the connection and tap again.', track: 'Track'
    }
  };
  var LANG = String(navigator.language || 'en').toLowerCase().indexOf('de') === 0 ? 'de' : 'en';
  function T(key, a, b) {
    var s = (STR[LANG] && STR[LANG][key]) || STR.en[key] || key;
    if (a != null) s = s.replace('{0}', a);
    if (b != null) s = s.replace('{1}', b);
    return s;
  }

  /* ---------- Zustand ---------- */
  var typeCache = {};
  // Bekannte Musik-Elemente merkt sich der Browser, damit eine Seite sofort als Musik erkannt wird (kein Aufblitzen des alten Layouts).
  var MUS_KEY = 'ml.mus1';
  function loadKnownMusic() {
    try {
      var m = JSON.parse(window.localStorage.getItem(MUS_KEY) || '{}');
      Object.keys(m).forEach(function (k) { typeCache[k] = m[k]; });
    } catch (e) { /* ungueltig oder gesperrt */ }
  }
  function rememberMusic(item) {
    try {
      var m = JSON.parse(window.localStorage.getItem(MUS_KEY) || '{}');
      var key = String(item.Id).replace(/-/g, '').toLowerCase();
      if (m[key]) return;
      m[key] = { Id: item.Id, Type: item.Type, MediaType: item.MediaType, CollectionType: item.CollectionType };
      var keys = Object.keys(m);
      if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(function (k) { delete m[k]; });
      window.localStorage.setItem(MUS_KEY, JSON.stringify(m));
    } catch (e) { /* ignorieren */ }
  }
  // Abdeckung: solange sie liegt, bleibt die klassische Seite unsichtbar (Regel im Kopf der Seite, IndexInjection.cs)
  var cloakTimer = null;
  function cloaked() { return document.documentElement.classList.contains('ml-cloak'); }
  function cloak() {
    document.documentElement.classList.add('ml-cloak');
    clearTimeout(cloakTimer);
    cloakTimer = setTimeout(uncloak, limits.cloak);
    if (window.MLShot) window.MLShot.show();
  }
  function uncloak() {
    clearTimeout(cloakTimer);
    document.documentElement.classList.remove('ml-cloak');
    if (window.MLShot && !appOn()) { window.MLShot.drop(); if (musicOn) markMusic(true); }
  }
  var config = { accentColor: '#1ed760', shareBaseUrl: '', jamEnabled: true, spotifyHome: true, podcastKeywords: ['podcast', 'predigt'], audiobookKeywords: ['hörbuch', 'hörbücher', 'audiobook', 'hörspiel'] };
  var configLoaded = false;
  var configDone = false;
  var configWaiters = [];
  var routeInfo = { kind: 'none' };
  var resumed = false;
  var jam = { code: null, state: null, version: 0, names: {}, startedSeq: null, timer: null, busy: false, rt: null, playAt: 0, sig: '', seenSeq: null, seenAt: 0, pauseSeen: null, polledAt: 0, wait: null, startAt: 0, pauseOnStart: false, told: false, retried: null, answerSeen: 0, guests: null };
  var musicOn = false;
  var updateSeq = 0;
  var lastKey = null;

  /* ---------- Hilfsfunktionen ---------- */
  function client() {
    if (window.ApiClient) return window.ApiClient;
    var sc = window.ServerConnections;
    return sc && typeof sc.currentApiClient === 'function' ? sc.currentApiClient() : null;
  }
  function uid() { var c = client(); return c && c.getCurrentUserId ? c.getCurrentUserId() : null; }
  function nid(id) { return String(id || '').replace(/-/g, '').toLowerCase(); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    if (cls && RUN_TITLES.test(cls)) runWatch(n);
    return n;
  }

  // Zu lange Titel wandern von rechts nach links und beginnen von vorn. Bewegt wird nur, was gerade zu sehen ist.
  var RUN_TITLES = /\bml-(track|row|tile|menu|mini|full|bar|np|lyf)-title\b/, runSeen = new Set(), runIo = null;
  function runCheck(nodes) {
    var still = document.body.classList.contains('ml-p-noanim') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    // erst alles messen, dann aendern: so rechnet der Browser das Layout nur einmal
    nodes.map(function (n) { return still || !runSeen.has(n) ? 0 : n.scrollWidth - n.clientWidth; }).forEach(function (over, i) {
      var n = nodes[i], box = n.firstElementChild && n.firstElementChild.classList.contains('ml-run-in') ? n.firstElementChild : null;
      if (n.__run) { n.__run.cancel(); n.__run = null; }
      if (over < 3) { n.classList.remove('ml-run'); return; }
      if (!box) { box = el('span', 'ml-run-in'); while (n.firstChild) box.appendChild(n.firstChild); n.appendChild(box); }
      n.classList.add('ml-run');
      // 1,5 s stehen, mit 45 Pixeln je Sekunde wandern, 1,5 s am Ende stehen, von vorn
      var all = 3000 + over / 0.045, end = 'translateX(' + -over + 'px)';
      n.__run = box.animate([{ transform: 'none' }, { transform: 'none', offset: 1500 / all }, { transform: end, offset: 1 - 1500 / all }, { transform: end }], { duration: all, iterations: Infinity });
    });
  }
  function runWatch(n) {
    if (!window.IntersectionObserver || !n.animate) return;
    if (!runIo) {
      runIo = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) runSeen.add(e.target); else runSeen.delete(e.target); });
        runCheck(es.map(function (e) { return e.target; }));
      });
      var timer = 0;
      window.addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(function () { runReset(Array.from(runSeen)); }, 300); });
    }
    runIo.observe(n);
  }
  function runReset(nodes) { nodes.forEach(function (n) { n.classList.remove('ml-run'); }); runCheck(nodes); }
  // Text eines Titels setzen; gleicher Text laesst die Bewegung weiterlaufen
  function setTitle(n, text) {
    text = text == null ? '' : String(text);
    if (n.textContent === text) return;
    n.textContent = text;
    runReset([n]);
  }
  function button(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }

  function toast(msg) {
    var n = el('div', 'ml-toast', msg);
    document.body.appendChild(n);
    setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, Math.max(2600, String(msg).length * 70));
  }

  // Zeitlimits (ms): kurze Abfragen 20 s, grosse Listen und Spotify 60 s. rest/start: Ruhe der Zeitgeber und Notbremse der Ansicht.
  var limits = { short: 20000, long: 60000, pause: [600, 1500], rest: 20000, start: 6000, cloak: 15000 };
  var inFlight = {};
  // Anlegen und Loeschen: laeuft dieselbe Anfrage schon (Doppeltippen), gibt es dieselbe Antwort statt einer zweiten Anfrage
  var ONCE_RE = /^(Playlists(\/[^\/]+\/Items)?|MusicLook\/Jam(\/[^\/]+\/Add)?)$/;

  function call(type, path, params, body) {
    var method = String(type).toUpperCase();
    if (method === 'GET') return callGet(type, path, params);
    var once = method === 'DELETE' ? !/FavoriteItems\//.test(path) : method === 'POST' && ONCE_RE.test(path);
    if (!once) return send(type, path, params, body);
    var key = method + ' ' + path + ' ' + JSON.stringify([params || null, body === undefined ? null : body]);
    if (!inFlight[key]) {
      var p = inFlight[key] = send(type, path, params, body);
      var free = function () { if (inFlight[key] === p) delete inFlight[key]; };
      p.then(free, free);
      setTimeout(free, limits.long);   // eine haengende Anfrage sperrt nicht fuer immer
    }
    return inFlight[key];
  }

  // Anmeldung im Kopf der Anfrage statt als ApiKey in der Adresse (Adressen landen in Server-Protokollen); Format wie Jellyfins ApiClient
  function authHeaders(c, headers) {
    var h = headers || {};
    if (c.setRequestHeaders) c.setRequestHeaders(h); else h.Authorization = 'MediaBrowser Token="' + c.accessToken() + '"';
    return h;
  }
  /* Abbrechbare Abfrage. Jellyfins ajax kennt kein Signal und haelt einen Abbruch fuer einen Verbindungsverlust (es verbindet dann neu).
     Netzfehler und 401/403 gehen danach wie immer ueber ajax: andere Server-Adresse suchen, Abmeldung erkennen. */
  function abortable(c, opts, signal) {
    function usual() { return signal.aborted ? Promise.reject(new Error('aborted')) : c.ajax(opts); }
    return new Promise(function (resolve, reject) {
      signal.addEventListener('abort', function () { reject(new Error('aborted')); }, { once: true });
      fetch(opts.url, { method: 'GET', headers: authHeaders(c, Object.assign({}, opts.headers)), credentials: 'same-origin', signal: signal }).then(function (r) {
        if (r.status < 400) return r;
        if (r.status === 401 || r.status === 403) return usual();
        throw r;
      }, usual).then(resolve, reject);
    });
  }

  // params.Signal (AbortSignal, optional): nach dem Abbruch meldet sich die Anfrage nicht mehr, weder mit Erfolg noch mit Fehler
  function callGet(type, path, params) {
    var signal = params && params.Signal;
    if (params && 'Signal' in params) { params = Object.assign({}, params); delete params.Signal; }
    function silent() { return new Promise(function () { /* niemand wartet mehr */ }); }
    var spotify = path.indexOf('MusicLook/Spotify/') === 0;
    var ms = spotify || (params && params.Recursive && !(params.Limit <= 1000)) ? limits.long : limits.short;
    function attempt(n) {
      if (signal && signal.aborted) return silent();
      return send(type, path, params, undefined, ms, signal).then(null, function (err) {
        if (signal && signal.aborted) return silent();
        var status = err && (err.status || (err.response && err.response.status));
        var retry = !status || (!spotify && (status === 502 || status === 503 || status === 504));
        if (!retry || n >= limits.pause.length || navigator.onLine === false) throw err;
        return new Promise(function (r) { setTimeout(r, limits.pause[n]); }).then(function () { return attempt(n + 1); });
      });
    }
    return attempt(0);
  }

  function send(type, path, params, body, ms, signal) {
    var c = client();
    if (!c) return Promise.reject(new Error('no client'));
    if (api.serverDown && api.serverDown()) return Promise.reject(new Error('server down'));   // Jellyfin ist weg oder startet noch
    var opts = { type: type, url: c.getUrl(path, params || undefined) };
    if (body !== undefined) { opts.data = JSON.stringify(body); opts.contentType = 'application/json'; }
    var done = PF ? perfRequest(type, opts.url) : null;
    if (done && path.indexOf('MusicLook/') === 0) opts.headers = { 'X-ML-Perf': '1' };   // Server schickt dann Server-Timing mit
    var reply = (signal ? abortable(c, opts, signal) : c.ajax(opts)).then(function (res) {
      if (!res || typeof res.status !== 'number') { if (done) done(200); return res; }   // schon geparstes JSON
      var timing = done && res.headers && res.headers.get ? res.headers.get('server-timing') : '';
      if (res.status === 204) { if (done) done(204, 0, timing); return null; }
      var ct = res.headers && res.headers.get ? (res.headers.get('content-type') || '') : '';
      if (ct.indexOf('json') < 0) { if (done) done(res.status, 0, timing); return null; }
      if (!done) return res.json();
      return res.text().then(function (text) { done(res.status, perfBytes(text), timing); return JSON.parse(text); });
    }, function (err) {
      if (done) done(signal && signal.aborted ? -1 : (err && err.status) || 0);
      if (err && err.status >= 502 && err.status <= 504 && api.serverTrouble) api.serverTrouble();
      throw err;
    });
    if (!ms) return reply;
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error('timeout')); }, ms);
      reply.then(function (v) { clearTimeout(timer); resolve(v); }, function (e) { clearTimeout(timer); reject(e); });
    });
  }

  function chunk(arr, n) {
    var out = [];
    for (var i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  }

  function safeStore(key, value) {
    try {
      if (value === undefined) return window.localStorage.getItem(key);
      if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value);
    } catch (e) { /* Speicher kann gesperrt sein */ }
    return null;
  }

  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* ---------- Leistungsmessung: Messkern (Ansicht, Testlauf und Bericht liegen in musiclookperf.js) ----------
     Aus (Standard) ist PF null; jede Messstelle prueft nur das. Dann gibt es keinen Zeitgeber, keinen Beobachter und keine Liste.
     Die Werte bleiben in diesem Browser (localStorage), hoechstens PERF_MAX Eintraege. Gespeichert werden nur Endpunkte ohne IDs und Namen. */
  var PF = null, PERF_ON = 'ml.perf', PERF_DATA = 'ml.perf.data', PERF_MAX = 2000;
  // Nur diese Teile einer Adresse bleiben stehen; alles andere kann eine ID oder ein Name sein
  var PERF_WORDS = {};
  ('musiclook items users playlists playlist audio images primary backdrop thumb stream stream.mp3 universal lyrics remotesearch sessions playing command progress stopped stop '
    + 'system info public ping displaypreferences userviews views artists albumartists genres musicgenres albums similar instantmix latest resume favoriteitems userfavoriteitems '
    + 'useritems userdata rating playeditems userplayeditems library virtualfolders mediafolders refresh search hints counts scheduledtasks persons move download file playbackinfo '
    + 'musiclooklog usersettings ancestors capabilities full songs config spotify source sources image track tracks listen me recording jam join leave add remove advance report pause settings duplicates delete gaps cover details perf server '
    + 'client.js app.js client.css perf.js eqdsp.js figtree.woff2 shares web').split(' ').forEach(function (w) { PERF_WORDS[w] = 1; });
  function perfNow() { return window.performance && window.performance.now ? window.performance.now() : Date.now(); }
  function perfBytes(text) { try { return new Blob([text]).size; } catch (e) { return text.length; } }
  function perfPath(url) {
    var path = '', base = '', c = client();
    try { path = new URL(url, location.href).pathname; } catch (e) { return '{adresse}'; }
    try { base = new URL(c.serverAddress(), location.href).pathname.replace(/\/+$/, ''); } catch (e) { base = ''; }
    if (base && path.toLowerCase().indexOf(base.toLowerCase() + '/') === 0) path = path.slice(base.length);
    return path.split('/').filter(Boolean).map(function (s) {
      if (PERF_WORDS[s.toLowerCase()] === 1) return s;
      return /^[0-9a-f]{32}$|^[0-9a-f-]{36}$|^\d+$/i.test(s) ? '{id}' : '{name}';
    }).join('/');
  }
  // Zusammenfassung je Name (Funktionen, Zeitgeber, Ruckler): Anzahl, Summe, Maximum und die letzten 100 Dauern fuer den Median
  function perfAdd(kind, name, ms, extra) {
    if (!PF) return;
    var key = kind + '|' + name, a = PF.d.a[key];
    if (!a) a = PF.d.a[key] = { k: kind, n: name, c: 0, sum: 0, max: 0, s: [], x: extra };
    a.c++; a.sum += ms; if (ms > a.max) a.max = ms;
    a.s.push(Math.round(ms * 10) / 10); if (a.s.length > 100) a.s.shift();
  }
  function perfEntry(entry) {
    if (!PF) return;
    PF.d.e.push(entry);
    if (PF.d.e.length > PERF_MAX) PF.d.e.splice(0, PF.d.e.length - PERF_MAX);
  }
  function perfWrap(kind, name, fn, extra) {
    return function () {
      if (!PF) return fn.apply(this, arguments);
      var t0 = perfNow(), r;
      try { r = fn.apply(this, arguments); } catch (e) { perfAdd(kind, name, perfNow() - t0, extra); throw e; }
      if (r && typeof r.then === 'function') {
        return r.then(function (v) { perfAdd(kind, name, perfNow() - t0, extra); return v; }, function (e) { perfAdd(kind, name, perfNow() - t0, extra); throw e; });
      }
      perfAdd(kind, name, perfNow() - t0, extra);
      return r;
    };
  }
  function timed(name, file, fn) { return perfWrap('fn', name, fn, file); }           // teure Funktion
  function background(name, every, fn) { return perfWrap('bg', name, fn, every); }    // dauerhafter Zeitgeber oder Beobachter
  // Welche Funktionen haben die Anfrage ausgeloest? Nur Name und Zeile aus den Dateien des Plugins, nie die Adresse.
  function perfCaller() {
    var out = [];
    String(new Error().stack || '').split('\n').some(function (line) {
      var file = /\/MusicLook\/(client|app)\.js[^\s)]*?:(\d+):\d+/.exec(line);
      if (!file) return false;
      var fn = /^\s*at (?:async )?(?:new )?([\w$.]+) \(/.exec(line) || /^([\w$.]+)@/.exec(line);
      var name = fn ? fn[1].replace(/^Object\./, '') : '';
      if (!name || /^(perf\w*|tracked|call|rawCall|then|map|forEach)$/.test(name)) return false;
      out.push(name + ' (' + (file[1] === 'app' ? 'musiclookapp.js' : 'musiclook.js') + ':' + file[2] + ')');
      return out.length >= 2;
    });
    return out.join(' < ');
  }
  // Anfrage an den Server: liefert (nur bei laufender Messung) eine Funktion, die beim Ende mit Status, Bytes und Server-Timing gerufen wird
  function perfRequest(method, url) {
    if (!PF || /\/MusicLook\/Jam\/.*[?&]wait=/.test(url)) return null;   // wartet absichtlich beim Server
    var p = PF, name = String(method || 'GET').toUpperCase() + ' ' + perfPath(url), t0 = perfNow(), done = false;
    var key = name + ' ' + url;   // doppelt = dieselbe Methode und Adresse laeuft schon oder lief in den letzten 2 Sekunden
    var double = !!(p.open[key] > 0 || (p.last[key] && t0 - p.last[key] < 2000));
    p.open[key] = (p.open[key] || 0) + 1;
    var parallel = ++p.flight;
    var from = perfCaller();
    var rec = { s: t0, e: 0, n: name, dup: double, f: from };
    if (p.page) p.page.req.push(rec);
    return function (status, bytes, serverTiming) {
      if (done) return;
      done = true;
      p.flight--; p.open[key]--; p.last[key] = perfNow();
      rec.e = p.last[key];
      if (PF !== p || status === -1) return;   // -1: abgebrochen, weil die Seite verlassen wurde
      var entry = { k: 'req', n: name, t: Date.now(), d: Math.round((rec.e - t0) * 10) / 10, b: bytes || 0, c: parallel };
      if (double) entry.dup = 1;
      if (from) entry.f = from;
      if (!status || status >= 400) entry.err = status || 0;
      if (serverTiming) entry.st = String(serverTiming).slice(0, 200);
      perfEntry(entry);
    };
  }
  // Fuer die direkten fetch-Stellen
  function tracked(method, url, promise) {
    var done = perfRequest(method, url);
    if (!done) return promise;
    return promise.then(function (r) {
      done(r.status, r.headers && r.headers.get ? +r.headers.get('content-length') || 0 : 0, r.headers && r.headers.get ? r.headers.get('server-timing') : '');
      return r;
    }, function (e) { done(0); throw e; });
  }
  // Seitenaufbau: vom Klick bis der Inhalt steht (keine offene Anfrage der Seite und 300 ms keine neuen Elemente), getrennt in Warten und Aufbau
  function perfPage(type, node) {
    if (!PF || !node) return;
    var p = PF;
    perfPageEnd(true);
    var t0 = perfNow(), click = p.click && t0 - p.click < 1500 ? p.click : t0;
    var page = { type: type, node: node, t0: click, changed: t0, req: [] };
    p.click = 0;
    p.page = page;
    page.obs = new MutationObserver(function () { page.changed = perfNow(); });
    page.obs.observe(node, { childList: true, subtree: true });
    page.timer = setInterval(function () {
      var now = perfNow(), last = page.changed, open = false;
      page.req.forEach(function (r) { if (!r.e) open = true; else if (r.e > last) last = r.e; });
      if ((!open && now - last >= 300) || now - page.t0 > 15000) perfPageEnd(false);
    }, 100);
  }
  function perfPageEnd(interrupted) {
    var p = PF, page = p && p.page;
    if (!page) return;
    p.page = null;
    clearInterval(page.timer); page.obs.disconnect();
    var end = page.changed, open = false;
    var req = page.req.filter(function (r) { return r.n !== 'GET Sessions'; });   // die laufende Player-Abfrage gehoert nicht zur Seite
    req.forEach(function (r) { if (!r.e) open = true; else if (r.e > end) end = r.e; });
    if (interrupted && open) return;   // weitergeklickt, bevor die Seite fertig war: nicht werten
    if (end - page.t0 > 15000) end = page.t0 + 15000;
    var done = req.filter(function (r) { return r.e; }).sort(function (a, b) { return a.s - b.s; });
    var wait = 0, upto = page.t0, chain = 0, chainEnd = 0;
    done.forEach(function (r) {
      var from = Math.max(r.s, upto), to = Math.min(r.e, end);
      if (to > from) { wait += to - from; upto = to; }
    });
    done.slice().sort(function (a, b) { return a.e - b.e; }).forEach(function (r) { if (r.s >= chainEnd) { chain++; chainEnd = r.e; } });
    var list = 0, listName = '';
    Array.prototype.forEach.call(page.node.getElementsByTagName('*'), function (n) {
      if (n.childElementCount > list) { list = n.childElementCount; listName = String(n.className && n.className.baseVal === undefined ? n.className : n.tagName).split(' ')[0]; }
    });
    var d = Math.max(0, end - page.t0);
    var entry = { k: 'page', n: page.type, t: Date.now(), d: Math.round(d), w: Math.round(Math.min(wait, d)), nr: done.length, chain: chain,
      dom: document.getElementsByTagName('*').length, list: list, ln: listName,
      req: done.slice(0, 40).map(function (r) { var x = { n: r.n, s: Math.round(r.s - page.t0), d: Math.round(r.e - r.s) }; if (r.dup) x.dup = 1; if (r.f) x.f = r.f; return x; }) };
    perfEntry(entry);
    if (p.atLoad && !p.firstDone) { p.firstDone = true; p.d.first = Math.round(end); perfResources(); }
    if (p.onPage) p.onPage(entry);
  }
  // Groesse und Dauer der Plugin-Dateien (aus den Aufzeichnungen des Browsers)
  function perfResources() {
    if (!PF || !window.performance || !window.performance.getEntriesByType) return;
    window.performance.getEntriesByType('resource').forEach(function (r) {
      var m = /\/MusicLook\/(client\.js|app\.js|client\.css|perf\.js)(\?|$)/.exec(r.name);
      if (!m) return;
      PF.d.load[m[1]] = { ms: Math.round(r.duration), transfer: r.transferSize || 0, body: r.encodedBodySize || 0, full: r.decodedBodySize || 0 };
    });
  }
  function perfRead() {
    var d = null;
    try { d = JSON.parse(window.localStorage.getItem(PERF_DATA) || 'null'); } catch (e) { d = null; }
    return d && Array.isArray(d.e) && d.a && d.load ? d : { e: [], a: {}, load: {}, ms: 0, first: 0, method: '' };
  }
  function perfSave() {
    if (!PF) return;
    var now = perfNow();
    PF.d.ms += now - PF.since; PF.since = now;
    var text = JSON.stringify(PF.d);
    while (text.length > 800000 && PF.d.e.length > 100) { PF.d.e.splice(0, Math.ceil(PF.d.e.length / 4)); text = JSON.stringify(PF.d); }
    try { window.localStorage.setItem(PERF_DATA, text); } catch (e) { /* Speicher voll: Werte bleiben bis zum Schliessen im Speicher */ }
  }
  function perfStart(atLoad) {
    if (PF) return;
    var p = PF = { d: perfRead(), since: perfNow(), flight: 0, open: {}, last: {}, page: null, click: 0, atLoad: !!atLoad, firstDone: false, onPage: null };
    p.onClick = function () { p.click = perfNow(); };
    p.onHide = function () { if (document.hidden) perfSave(); };
    document.addEventListener('pointerdown', p.onClick, true);
    document.addEventListener('keydown', p.onClick, true);
    document.addEventListener('visibilitychange', p.onHide);
    window.addEventListener('pagehide', perfSave);
    var types = window.PerformanceObserver && window.PerformanceObserver.supportedEntryTypes;
    if (types && types.indexOf('longtask') >= 0) {
      p.d.method = 'longtask';
      p.long = new window.PerformanceObserver(function (list) { list.getEntries().forEach(function (e) { perfAdd('long', 'longtask', e.duration); }); });
      p.long.observe({ entryTypes: ['longtask'] });
    } else {
      p.d.method = 'timer';   // Firefox, Safari: Verspaetung eines Zeitgebers
      var last = perfNow();
      p.lag = setInterval(function () {
        var now = perfNow(), late = now - last - 100;
        last = now;
        if (late > 50 && late < 5000 && !document.hidden) perfAdd('long', 'timer', late);
      }, 100);
    }
  }
  function perfStop() {
    var p = PF;
    if (!p) return;
    perfPageEnd(true);
    perfSave();
    PF = null;
    if (p.long) p.long.disconnect();
    if (p.lag) clearInterval(p.lag);
    document.removeEventListener('pointerdown', p.onClick, true);
    document.removeEventListener('keydown', p.onClick, true);
    document.removeEventListener('visibilitychange', p.onHide);
    window.removeEventListener('pagehide', perfSave);
  }
  var perf = {
    on: function () { return !!PF; },
    // keep: false = nur fuer diesen Testlauf einschalten, nicht merken
    start: function (keep) { if (keep !== false) safeStore(PERF_ON, '1'); perfStart(false); },
    stop: function () { safeStore(PERF_ON, null); perfStop(); },
    reset: function () {
      safeStore(PERF_DATA, null);
      if (PF) { PF.d = perfRead(); PF.since = perfNow(); }
    },
    data: function () { if (PF) { perfResources(); perfSave(); return PF.d; } return perfRead(); },
    page: perfPage,
    onPage: function (fn) { if (PF) PF.onPage = fn; }
  };
  if (safeStore(PERF_ON) === '1') perfStart(true);

  /* ---------- Musik-Kontext erkennen ---------- */
  function hashParts() {
    var h = location.hash || '';
    var q = h.indexOf('?');
    var path = (q >= 0 ? h.slice(0, q) : h).toLowerCase().replace(/\/+$/, '');
    var params = {};
    if (q >= 0) {
      h.slice(q + 1).split('&').forEach(function (kv) {
        var i = kv.indexOf('=');
        if (i <= 0) return;
        try { params[kv.slice(0, i).toLowerCase()] = decodeURIComponent(kv.slice(i + 1)); } catch (e) { /* ungueltige Kodierung */ }
      });
    }
    return { path: path, params: params };
  }

  function isLibraryRoute() { return hashParts().path === '#/music'; }

  function currentItemId() {
    var p = hashParts().params;
    var id = p.id || p.parentid || p.topparentid;
    return id && ID_RE.test(id) ? id : null;
  }

  var looking = {};   // laufendes Nachschlagen je ID: popstate und hashchange fragen gleichzeitig, es geht nur eine Anfrage raus
  function resolveItem(id) {
    id = String(id).replace(/-/g, '').toLowerCase();
    if (typeCache[id]) return Promise.resolve(typeCache[id]);
    if (looking[id]) return looking[id];
    var p = looking[id] = call('GET', 'Items', { Ids: id, UserId: uid(), Fields: 'ParentId', EnableImages: false, EnableUserData: false })
      .then(function (r) {
        var item = r && r.Items && r.Items[0];
        if (item) { typeCache[id] = item; if (isMusicItem(item)) rememberMusic(item); }
        return item;
      }, function (err) {
        // Ohne Server: heruntergeladene Playlists und Alben (die App-Ansicht liefert eine Beschreibung dafuer) lassen sich trotzdem oeffnen
        var off = api.offlineItem && api.offlineItem(id);
        if (off) return off;
        throw err;
      });
    var free = function () { delete looking[id]; };
    p.then(free, free);
    return p;
  }

  function isMusicItem(item) {
    if (!item) return false;
    if (item.CollectionType === 'music') return true;
    if (MUSIC_TYPES.indexOf(item.Type) >= 0) return true;
    return item.Type === 'Playlist' && item.MediaType === 'Audio';
  }

  function contextKey() { return location.hash + '|' + (client() && uid() ? uid() : ''); }

  // Schlaegt das Erkennen der Seite fehl (z. B. kurzer Netzwerkfehler beim Geraetewechsel), wird es mehrmals wiederholt,
  // statt die Spotify-Ansicht dauerhaft zu verlieren.
  var retryTimer = null, retryN = 0, retryKey = '';
  function retryLater() {
    clearTimeout(retryTimer);
    var waits = [700, 1500, 3000, 6000, 10000, 15000];
    if (retryN >= waits.length) return;
    var key = contextKey();
    retryTimer = setTimeout(function () { if (contextKey() === key) updateContext(); }, waits[retryN++]);
    lastKey = null;   // auch das naechste DOM-Ereignis darf einen neuen Versuch ausloesen
  }

  var inviteTimer = null;
  function updateContext() {
    var seq = ++updateSeq;
    var ck = contextKey();
    if (ck !== retryKey) { retryKey = ck; retryN = 0; clearTimeout(retryTimer); }
    lastKey = ck;
    inviteCard();
    if (!client() || !uid()) {
      setMusic(false);
      // Beim Start ist die Anmeldung noch nicht bereit: abgedeckt warten, statt kurz die klassische Ansicht zu zeigen
      if (cloaked() && (isLibraryRoute() || hashParts().path === '#/details')) return;
      emitRoute({ kind: 'none' });
      return;
    }
    watchRemoteStop();
    maybeResumeJam();
    maybeJoinInvite();
    checkInvites();
    if (!inviteTimer) inviteTimer = every(background('Jam-Einladungen', 10000, checkInvites), 10000);
    accountBox();
    var hp = hashParts();
    if (isLibraryRoute()) {
      setMusic(true);
      var lib = hp.params.topparentid || hp.params.parentid;
      emitRoute({ kind: 'library', id: lib && ID_RE.test(lib) ? lib : null, params: hp.params });
      return;
    }
    // Nur die Bibliotheksseite (#/music) und Detailseiten (#/details) sind Musik-Seiten. Andere Seiten wie die Jellyfin-Suche
    // (#/search?parentId=<Musikbibliothek>) tragen zwar die ID der Bibliothek im Link, bleiben aber Jellyfin-Standard.
    if (hp.path !== '#/details') { setMusic(false); emitRoute({ kind: 'none' }); return; }
    var id = currentItemId();
    if (!id) { setMusic(false); emitRoute({ kind: 'none' }); return; }
    // Fehler beim Abfragen: bleibt dieselbe Seite offen, bleibt die Ansicht stehen; in jedem Fall wird es erneut versucht.
    var fail = function () {
      if (seq !== updateSeq) return;
      var same = routeInfo && routeInfo.kind === 'details' && nid(routeInfo.id) === nid(id);
      // Steht die Spotify-Ansicht schon, bleibt sie bei den ersten Versuchen stehen (kein Umspringen bei einem kurzen Aussetzer)
      var hold = (appOn() || cloaked()) && retryN < 4;
      if (!same && !hold) { setMusic(false); emitRoute({ kind: 'none' }); }
      retryLater();
    };
    resolveItem(id).then(function (item) {
      if (seq !== updateSeq) return;
      // Ein Titel (z. B. aus der Suche) oeffnet das Album in der Spotify-Ansicht, der Titel wird dort markiert.
      if (item && item.Type === 'Audio' && isMusicItem(item)) {
        var cand = String(item.AlbumId || item.ParentId || '').replace(/-/g, '').toLowerCase();
        if (ID_RE.test(cand)) {
          resolveItem(cand).then(function (alb) {
            if (seq !== updateSeq) return;
            if (alb && alb.Type === 'MusicAlbum') {
              location.replace(location.href.split('#')[0] + '#/details?id=' + alb.Id + '&mltrack=' + item.Id);
            } else fail();
          }, fail);
          return;
        }
        fail();
        return;
      }
      retryN = 0;
      var music = isMusicItem(item);
      setMusic(music);
      emitRoute(music ? { kind: 'details', id: id, item: item, params: hp.params } : { kind: 'none' });
    }, fail);
  }

  // Meldet die aktuelle Seite an die App-Ansicht (musiclookapp.js), falls sie geladen ist.
  function emitRoute(route) {
    routeInfo = route;
    if (!route || route.kind === 'none') uncloak();
    else if (!appOn() && config.spotifyHome !== false && !classicChosen()) cloak();   // showApp/hideApp nehmen sie wieder weg
    watchView(route);
    if (api.app && typeof api.app.route === 'function') {
      try { api.app.route(route); } catch (e) { if (window.console) console.error('Music Look app route', e); }
    }
  }

  function appOn() { return document.body.classList.contains('ml-app-on'); }
  function classicChosen() { try { return window.sessionStorage.getItem('ml.classic') === '1'; } catch (e) { return false; } }

  function markMusic(on) {
    document.documentElement.classList.toggle('ml-music', on);
    document.body.classList.toggle('ml-music', on);
  }
  function setMusic(on) {
    if (on === musicOn) { if (on) decorate(); return; }
    musicOn = on;
    if (on || !(window.MLShot && window.MLShot.active())) markMusic(on);
    if (on) { loadConfig(); decorate(); } else { removeChips(); }
    ensureJamButton();
  }

  function applyConfig(c) {
    config.userDefaults = c.userDefaults && typeof c.userDefaults === 'object' ? c.userDefaults : {};
    config.lockedSettings = Array.isArray(c.lockedSettings) ? c.lockedSettings.map(String) : [];
    if (/^#[0-9a-fA-F]{6}$/.test(c.accentColor || '')) {
      config.accentColor = c.accentColor;
      document.documentElement.style.setProperty('--ml-accent', c.accentColor);
    }
    config.jamEnabled = c.jamEnabled !== false;
    config.jamCreate = c.jamCreate !== false;
    config.spotifyHome = c.spotifyHome !== false;
    config.shareBaseUrl = typeof c.shareBaseUrl === 'string' ? c.shareBaseUrl : '';
    if (Array.isArray(c.podcastKeywords)) config.podcastKeywords = c.podcastKeywords.map(String);
    if (Array.isArray(c.audiobookKeywords)) config.audiobookKeywords = c.audiobookKeywords.map(String).map(function (k) { return k.toLowerCase() === 'hörbüch' ? 'hörbücher' : k; });
    if (api.app && api.app.prefs) { try { api.app.prefs(); } catch (e) { dlog('Vorgaben: ' + (e && e.message)); } }
  }
  // Die Einstellungen werden gemerkt: ohne Server (offline) startet die Ansicht trotzdem mit den zuletzt bekannten Werten.
  var CFG_KEY = 'ml.cfg1';
  function loadConfig() {
    if (configLoaded) return;
    configLoaded = true;
    // Mit den zuletzt bekannten Einstellungen sofort anfangen; die Antwort des Servers gleicht danach ab
    var known = null;
    try { known = JSON.parse(window.localStorage.getItem(CFG_KEY) || 'null'); } catch (e) { known = null; }
    if (known && typeof known === 'object' && !configDone) { applyConfig(known); finishConfig(); }
    call('GET', 'MusicLook/Config').then(function (c) {
      if (!c) { finishConfig(); return; }
      var home = config.spotifyHome, early = configDone;
      applyConfig(c);
      if (early && home !== config.spotifyHome) setTimeout(updateContext, 0);   // Ansicht wurde inzwischen ein- oder ausgeschaltet
      try { window.localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (e) { /* Speicher gesperrt */ }
      finishConfig();
      ensureJamButton();
    }, function () {
      configLoaded = false;
    });
  }

  function finishConfig() {
    configDone = true;
    var waiters = configWaiters; configWaiters = [];
    waiters.forEach(function (fn) { try { fn(config); } catch (e) { dlog('Fehler in der Ansicht: ' + (e && e.message)); } });   // der Kern laeuft weiter
  }

  // Ruft fn auf, sobald die Konfiguration geladen ist (sofort, wenn sie schon da ist).
  function whenConfig(fn) {
    if (configDone) fn(config); else { configWaiters.push(fn); if (musicOn) loadConfig(); }
  }

  /* ---------- Sheet ---------- */
  // Haelt eine Vollbild-Ebene (Sheet-Hintergrund) im sichtbaren Bereich. Die Bildschirmtastatur verkleinert auf Handys nur den
  // "visual viewport"; ohne diese Anpassung liegt ein unten verankertes Sheet unter der Tastatur. Gibt eine Aufraeum-Funktion zurueck.
  function fitViewport(node) {
    var vv = window.visualViewport;
    if (!vv || !node) return function () { /* nichts zu tun */ };
    function apply() {
      node.style.bottom = 'auto';
      node.style.top = Math.round(vv.offsetTop) + 'px';
      node.style.height = Math.round(vv.height) + 'px';
      node.style.setProperty('--ml-vvh', Math.round(vv.height) + 'px');
    }
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    apply();
    return function () { vv.removeEventListener('resize', apply); vv.removeEventListener('scroll', apply); };
  }

  function openSheet(title) {
    var backdrop = el('div', 'ml-backdrop');
    var sheet = el('div', 'ml-sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', title);
    sheet.appendChild(el('h3', null, title));
    backdrop.appendChild(sheet);
    var unfit = null;
    function close() {
      if (unfit) { unfit(); unfit = null; }
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      document.removeEventListener('keydown', onKey, true);
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    backdrop.addEventListener('click', function (e) { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);
    unfit = fitViewport(backdrop);
    return { sheet: sheet, close: close };
  }

  function rowButton(label, sub, onClick) {
    var b = button('ml-row-item');
    b.appendChild(el('span', 'ml-grow', label));
    if (sub) b.appendChild(el('span', 'ml-muted', sub));
    b.addEventListener('click', onClick);
    return b;
  }

  /* ---------- Titel-IDs ermitteln ---------- */
  function trackIds(id) {
    return resolveItem(id).then(function (item) {
      if (!item) return [];
      if (item.Type === 'Audio') return [item.Id];
      var params = { UserId: uid(), IncludeItemTypes: 'Audio', Recursive: true, Fields: '', EnableImages: false, EnableUserData: false };
      if (item.Type === 'MusicArtist') params.ArtistIds = item.Id;
      else if (item.Type === 'MusicGenre') params.GenreIds = item.Id;
      else { params.ParentId = item.Id; params.SortBy = 'ParentIndexNumber,IndexNumber,SortName'; }
      return call('GET', 'Items', params).then(function (r) {
        return ((r && r.Items) || []).map(function (i) { return i.Id; });
      });
    });
  }

  /* ---------- Plus: zu Playlist hinzufuegen ---------- */
  function addToPlaylist(playlistId, ids) {
    return chunk(ids, 80).reduce(function (p, part) {
      return p.then(function () {
        return call('POST', 'Playlists/' + playlistId + '/Items', { Ids: part.join(','), UserId: uid() });
      });
    }, Promise.resolve());
  }

  function createPlaylist(name, ids) {
    var parts = chunk(ids, 80);
    // IsPublic muss ausdruecklich false sein: Jellyfin legt Playlists sonst oeffentlich an.
    return call('POST', 'Playlists', null, { Name: name, Ids: parts[0] || [], UserId: uid(), MediaType: 'Audio', IsPublic: false })
      .then(function (r) {
        var pid = r && (r.Id || r.id);
        if (!pid) throw new Error('no playlist id');
        return addToPlaylist(pid, [].concat.apply([], parts.slice(1))).then(function () { return pid; });
      });
  }

  // Liefert nur Playlists, die der Benutzer bearbeiten darf (Besitzer oder mit Bearbeitungsrecht geteilt).
  function editablePlaylists() {
    var me = uid();
    return call('GET', 'Items', { UserId: me, IncludeItemTypes: 'Playlist', Recursive: true, SortBy: 'SortName', Fields: 'ChildCount' })
      .then(function (r) {
        var lists = ((r && r.Items) || []).filter(function (p) { return p.MediaType === 'Audio' || !p.MediaType; });
        return Promise.all(lists.slice(0, 60).map(function (p) {
          return call('GET', 'Playlists/' + p.Id + '/Users/' + me).then(function (perm) {
            return perm && perm.CanEdit ? p : null;
          }, function () { return null; });
        })).then(function (checked) { return checked.filter(Boolean); });
      });
  }

  function openPlusSheet(itemId) {
    if (api.app && typeof api.app.addToPlaylist === 'function') {
      trackIds(itemId).then(function (ids) {
        if (ids.length) api.app.addToPlaylist(ids); else toast(T('noTracks'));
      }, function () { toast(T('loadFailed')); });
      return;
    }
    var ui = openSheet(T('addTitle'));
    var status = el('div', 'ml-muted', T('loadingTracks'));
    ui.sheet.appendChild(status);

    trackIds(itemId).then(function (ids) {
      if (!ids.length) { status.textContent = T('noTracks'); return; }
      status.textContent = ids.length === 1 ? T('tracks1') : T('tracksN', ids.length);

      if (jam.code) {
        ui.sheet.appendChild(rowButton(T('toJam'), null, function () {
          call('POST', 'MusicLook/Jam/' + jam.code + '/Add', { ids: ids.slice(0, 200).join(',') }).then(function (s) {
            if (s) applyJamState(s);
            toast(T('jamAdded')); ui.close();
          }, function () { toast(T('jamAddFail')); });
        }));
      }

      var nameInput = el('input', 'ml-field');
      nameInput.type = 'text'; nameInput.maxLength = 100; nameInput.placeholder = T('newPlaylistPh');
      ui.sheet.appendChild(nameInput);
      var create = button('ml-pill ml-primary', T('createPlaylist'));
      create.addEventListener('click', function () {
        var name = nameInput.value.trim();
        if (!name) { nameInput.focus(); return; }
        create.disabled = true;
        createPlaylist(name, ids).then(function () { toast(T('playlistCreated', name)); ui.close(); },
          function () { create.disabled = false; toast(T('createFailed')); });
      });
      ui.sheet.appendChild(create);

      ui.sheet.appendChild(el('div', 'ml-subtitle', T('myPlaylists')));
      var list = el('div');
      ui.sheet.appendChild(list);
      editablePlaylists().then(function (playlists) {
        if (!playlists.length) { list.appendChild(el('div', 'ml-muted', T('noPlaylists'))); return; }
        playlists.forEach(function (p) {
          list.appendChild(rowButton(p.Name, p.ChildCount != null ? T('tracksN', p.ChildCount) : null, function () {
            addToPlaylist(p.Id, ids).then(function () { toast(T('addedTo', p.Name)); ui.close(); },
              function () { toast(T('addFailed')); });
          }));
        });
      }, function () { list.appendChild(el('div', 'ml-muted', T('loadFailed'))); });
    }, function () { status.textContent = T('loadFailed'); });
  }

  /* ---------- Playlist teilen ---------- */
  function openShareSheet(playlistId) {
    var ui = openSheet(T('shareTitle'));
    ui.sheet.appendChild(el('div', 'ml-muted', T('shareHint')));
    var list = el('div');
    ui.sheet.appendChild(list);

    // Nur der Besitzer darf die Freigaben lesen (sonst 403) - so erkennen wir auch gleich die Berechtigung.
    Promise.all([
      call('GET', 'Playlists/' + playlistId + '/Users'),
      call('GET', 'MusicLook/Users')
    ]).then(function (res) {
      var shares = res[0] || [];
      var users = res[1] || [];
      var current = {};   // userId (normalisiert) -> canEdit
      shares.forEach(function (s) { current[nid(s.UserId)] = !!s.CanEdit; });
      var boxes = [];

      if (!users.length) { list.appendChild(el('div', 'ml-muted', T('noUsers'))); return; }

      users.forEach(function (u) {
        var key = nid(u.id);
        var row = el('label', 'ml-row-item');
        var box = el('input'); box.type = 'checkbox'; box.checked = key in current;
        var edit = el('input'); edit.type = 'checkbox'; edit.checked = current[key] !== false;
        edit.disabled = !box.checked;
        box.addEventListener('change', function () { edit.disabled = !box.checked; });
        row.appendChild(box);
        row.appendChild(el('span', 'ml-grow', u.name));
        var editWrap = el('span', 'ml-muted');
        editWrap.appendChild(edit);
        editWrap.appendChild(document.createTextNode(' ' + T('canEdit')));
        row.appendChild(editWrap);
        list.appendChild(row);
        boxes.push({ id: u.id, key: key, box: box, edit: edit });
      });

      var go = button('ml-pill ml-primary', T('save'));
      go.addEventListener('click', function () {
        // Die ganze Freigabeliste geht in einer einzigen Anfrage an den Server. Der Einzel-Aufruf (POST Playlists/{id}/Users/{Nutzer})
        // sucht die Playlist mit der Kennung des NEUEN Nutzers; der darf eine private Playlist noch nicht sehen, und der Server bricht ab.
        var shown = {}, out = [], changed = false;
        boxes.forEach(function (b) { shown[b.key] = true; });
        shares.forEach(function (sh) { if (!shown[nid(sh.UserId)]) out.push({ UserId: sh.UserId, CanEdit: !!sh.CanEdit }); });   // Nutzer, die diese Liste nicht anzeigt, bleiben wie sie sind
        boxes.forEach(function (b) {
          var had = b.key in current;
          if (b.box.checked) out.push({ UserId: b.id, CanEdit: !!b.edit.checked });
          if (b.box.checked !== had || (had && b.box.checked && current[b.key] !== b.edit.checked)) changed = true;
        });
        if (!changed) { ui.close(); return; }
        go.disabled = true;
        call('POST', 'Playlists/' + playlistId, null, { Users: out }).then(function () {
          go.disabled = false;
          toast(T('saved'));
          ui.close();
        }, function () {
          go.disabled = false;
          toast(T('saveFailed'));
        });
      });
      ui.sheet.appendChild(go);
    }, function (err) {
      list.appendChild(el('div', 'ml-muted', err && err.status === 403 ? T('shareOnlyOwner') : T('usersFailed')));
    });
  }

  /* ---------- Buttons einfuegen ---------- */
  var DONE = 'ml-done';
  function makePlus(cls, id) {
    var b = button('ml-plus ' + cls, '+');
    b.title = T('plusTitle'); b.setAttribute('aria-label', T('plusTitle'));
    b.dataset.mlId = id;
    return b;
  }

  function decorate() {
    if (!musicOn || appOn()) return;
    var i, nodes;

    nodes = qsa('.card[data-id][data-type]:not(.' + DONE + ')');
    for (i = 0; i < nodes.length; i++) {
      var card = nodes[i];
      var type = card.getAttribute('data-type');
      var cid = card.getAttribute('data-id');
      card.classList.add(DONE);
      if (PLUS_TYPES.indexOf(type) < 0 || !ID_RE.test(cid || '')) continue;
      var host = card.querySelector('.cardScalable') || card.querySelector('.cardBox');
      if (!host) continue;
      host.appendChild(makePlus('ml-card', cid));
      card.classList.add('ml-has-plus');
    }

    nodes = qsa('.listItem[data-id]:not(.' + DONE + ')');
    for (i = 0; i < nodes.length; i++) {
      var row = nodes[i];
      var rtype = row.getAttribute('data-type');
      var rid = row.getAttribute('data-id');
      row.classList.add(DONE);
      if ((rtype && PLUS_TYPES.indexOf(rtype) < 0) || !ID_RE.test(rid || '')) continue;
      var buttons = row.querySelector('.listViewUserDataButtons');
      var plus = makePlus('ml-row', rid);
      if (buttons) buttons.insertBefore(plus, buttons.firstChild); else row.appendChild(plus);
      row.classList.add('ml-has-plus');
    }

    decorateDetail();
    syncChips();
  }

  function decorateDetail() {
    var id = currentItemId();
    var page = document.querySelector('#itemDetailPage:not(.hide), .itemDetailPage:not(.hide)');
    if (!id || !page || hashParts().path !== '#/details') return;
    var bar = page.querySelector('.mainDetailButtons');
    if (!bar || bar.querySelector('.ml-detail-wrap[data-ml-for="' + id + '"]')) return;
    qsa('.ml-detail-wrap', bar).forEach(function (n) { n.remove(); });
    resolveItem(id).then(function (item) {
      if (!isMusicItem(item) || bar.querySelector('.ml-detail-wrap') || currentItemId() !== id) return;
      var wrap = el('span', 'ml-detail-wrap');
      wrap.dataset.mlFor = id;
      if (item.Type === 'Playlist') {
        var share = button('ml-pill', T('share'));
        share.addEventListener('click', function () { openShareSheet(id); });
        wrap.appendChild(share);
      } else if (PLUS_TYPES.indexOf(item.Type) >= 0) {
        wrap.appendChild(makePlus('ml-detail', id));
      }
      bar.appendChild(wrap);
    }, function () { /* ignorieren */ });
  }

  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('.ml-plus') : null;
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var id = b.dataset.mlId;
    if (id && ID_RE.test(id)) openPlusSheet(id);
  }, true);

  /* ---------- Reiter: Chips (modern) und Wischen ---------- */
  // Neues Layout: die Reiter stecken in einem Menue (#library-view-menu). Altes Layout: Reiterleiste.
  function libraryTabs() {
    var menu = document.getElementById('library-view-menu');
    var items = menu ? qsa('[role="menuitem"]', menu) : [];
    if (items.length > 1) {
      return items.map(function (n) {
        return { el: n, label: (n.textContent || '').trim(), active: n.classList.contains('Mui-selected') || n.getAttribute('aria-selected') === 'true' };
      });
    }
    var tabs = qsa('.emby-tabs-slider .emby-tab-button').filter(function (b) { return b.offsetParent !== null; });
    return tabs.map(function (n) {
      return { el: n, label: (n.textContent || '').trim(), active: n.classList.contains('emby-tab-button-active'), legacy: true };
    });
  }

  function removeChips() {
    qsa('.ml-chips').forEach(function (n) { n.remove(); });
    document.body.classList.remove('ml-chips-on');
  }

  function syncChips() {
    if (!musicOn || !isLibraryRoute() || appOn()) { removeChips(); return; }
    var tabs = libraryTabs();
    var host = document.querySelector('header.MuiAppBar-root');
    if (!host || tabs.length < 2 || tabs[0].legacy) { removeChips(); return; }

    var signature = tabs.map(function (t) { return t.label + (t.active ? '*' : ''); }).join('|');
    var chips = host.querySelector('.ml-chips');
    if (chips && chips.getAttribute('data-sig') === signature) return;
    if (chips) chips.remove();

    chips = el('div', 'ml-chips');
    chips.setAttribute('data-sig', signature);
    chips.setAttribute('role', 'tablist');
    tabs.forEach(function (tab, index) {
      var chip = button('ml-chip' + (tab.active ? ' ml-active' : ''), tab.label);
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', tab.active ? 'true' : 'false');
      chip.addEventListener('click', function () { gotoTab(index); });
      chips.appendChild(chip);
    });
    host.insertBefore(chips, host.children[1] || null);
    document.body.classList.add('ml-chips-on');
    var active = chips.querySelector('.ml-active');
    if (active && active.scrollIntoView) { try { active.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) { /* alte Browser */ } }
  }

  function gotoTab(index) {
    var tabs = libraryTabs();
    if (tabs[index]) tabs[index].el.click();
  }

  var touch = null;
  function scrollsHorizontally(node) {
    while (node && node !== document.body && node.nodeType === 1) {
      if (node.scrollWidth > node.clientWidth + 4) {
        var ox = getComputedStyle(node).overflowX;
        if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') return true;
      }
      if (node.matches && node.matches('input, textarea, select, [role="slider"], .ml-sheet, .MuiPopover-root, .nowPlayingBar')) return true;
      node = node.parentElement;
    }
    return false;
  }

  document.addEventListener('touchstart', function (e) {
    if (!musicOn || !isLibraryRoute() || appOn() || e.touches.length !== 1 || document.querySelector('.ml-backdrop') || scrollsHorizontally(e.target)) { touch = null; return; }
    touch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });

  document.addEventListener('touchend', function (e) {
    if (!touch || !musicOn) return;
    var p = e.changedTouches[0];
    var dx = p.clientX - touch.x, dy = p.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return;
    var tabs = libraryTabs();
    var cur = -1;
    tabs.forEach(function (t, i) { if (t.active) cur = i; });
    if (cur < 0) return;
    var next = cur + (dx < 0 ? 1 : -1);
    if (next >= 0 && next < tabs.length) tabs[next].el.click();
  }, { passive: true });

  /* ---------- Jam ---------- */
  function ensureJamButton() {
    var b = document.querySelector('.ml-jam-fab');
    if (!config.jamEnabled) { if (b) b.remove(); return; }
    if (!uid() || !document.body) return;
    if (!b) {
      b = button('ml-pill ml-primary ml-jam-fab');
      b.addEventListener('click', openJamSheet);
      document.body.appendChild(b);
    }
    b.textContent = jam.code ? '● ' + T('jam') + ' ' + jam.code : T('jam');
    b.style.display = musicOn && !appOn() ? '' : 'none';
  }

  function currentEntry() {
    var s = jam.state;
    return s && s.index >= 0 && s.index < s.queue.length ? s.queue[s.index] : null;
  }

  /* Genau ein Geraet der Gruppe spielt (state.player). Alle anderen zeigen nur an und schicken Befehle an den Server; das spielende Geraet
     erfaehrt sie sofort, weil seine Abfrage beim Server wartet, bis sich etwas aendert (pollJam). */
  function isPlayer() { return !!jam.state && jam.state.player === deviceKey(); }
  function jamRuns() { return !!(jam.code && currentEntry()); }
  function jamCall(path, params) { return call('POST', 'MusicLook/Jam/' + jam.code + '/' + path, params); }
  function jamSig(s) {
    return JSON.stringify([s.code, s.index, s.queue.map(function (q) { return q.seq; }), s.members, s.host, !!s.autoClose, s.played || 0, s.player, (s.devices || []).map(function (d) { return d.id; }), s.request, s.invited]);
  }
  // opts.silent: nach einem Neuladen der Seite nicht von selbst weiterspielen
  function applyJamState(s, opts) {
    if (!s || (jam.code === s.code && s.version < jam.version)) return;   // eine aeltere Antwort kam spaeter an
    var fresh = jam.code !== s.code, was = isPlayer();
    jam.state = s; jam.version = s.version; jam.code = s.code;
    if (s.playback) jam.playAt = Date.now() - Math.max(0, s.now - s.playback.at);
    safeStore('ml.jamCode', s.code);
    var cur = currentEntry(), pc = s.pause || { cmd: 0 };
    if (cur && jam.seenSeq !== cur.seq) { jam.seenSeq = cur.seq; jam.seenAt = Date.now(); }
    if (fresh) { jam.pauseSeen = pc.cmd; jam.answerSeen = s.answer ? s.answer.id : 0; }
    if (opts && opts.silent && cur && isPlayer() && !jamAudio()) {
      jam.startedSeq = cur.seq;
      if (!pc.paused) jamCall('Pause', { paused: true, device: deviceKey() }).then(applyJamState, function () { /* naechster Abgleich */ });
    }
    var sig = jamSig(s), changed = sig !== jam.sig;
    if (changed) {
      jam.sig = sig;
      dlog('Jam: Eintrag ' + (s.index + 1) + '/' + s.queue.length + (cur ? ' (Seq ' + cur.seq + ', ' + nid(cur.itemId).slice(0, 6) + ')' : '') + ', ' + s.members.length + ' Teilnehmer, ' + (isPlayer() ? 'dieses Geraet spielt' : 'ein anderes Geraet spielt'));
      fire('ml-jam');
    }
    ensureJamButton();
    startPolling();
    if (isPlayer()) { if (!was) jam.startedSeq = opts && opts.silent && cur ? cur.seq : null; applyCommand(pc); follow(); }
    else { jam.pauseSeen = pc.cmd; hush(); }
    fire('ml-jamplay');
    jamAsk();
    var open = document.querySelector('.ml-jam-body');
    if (open && (changed || open.dataset.sig !== sig)) renderJamBody(open);
  }
  function fire(name) { try { window.dispatchEvent(new Event(name)); } catch (e) { /* aeltere Browser */ } }

  // In einer laufenden Jam ist jedes andere Geraet still
  function hush() {
    if (!jamRuns() || isPlayer()) return;
    qsa('audio.mediaPlayerAudio').forEach(function (a) { if (!a.paused) { dlog('Jam: hier still, ein anderes Geraet spielt'); a.pause(); } });
    if (api.app && api.app.jamHush) api.app.jamHush();
  }
  // Pause, Weiter und Spulen eines Mitglieds: das spielende Geraet fuehrt jeden Befehl aus, den es noch nicht kennt
  function applyCommand(pc) {
    if (jam.pauseSeen == null) { jam.pauseSeen = pc.cmd; return; }
    if (pc.cmd <= jam.pauseSeen) return;
    var seen = jam.pauseSeen, a = jamAudio();
    jam.pauseSeen = pc.cmd;
    if (!a) { if (!pc.paused && pc.device !== deviceKey()) jam.startedSeq = null; return; }   // noch nicht geladen: follow() startet an der richtigen Stelle
    if (pc.seekCmd > seen) {
      if (api.app && api.app.jamSeekHere) api.app.jamSeekHere(pc.seekMs / 1000); else a.currentTime = pc.seekMs / 1000;
    }
    if (pc.device && pc.device === deviceKey()) return;   // diesen Befehl hat diese Seite selbst gegeben
    if (!!a.paused !== !!pc.paused) setAudio(a, !!pc.paused);
  }
  function setAudio(a, paused) {
    try {
      var r = paused ? a.pause() : a.play();
      if (r && r.catch) r.catch(function (e) { dlog('Jam: Abspielen verweigert (' + (e && e.name) + ')'); if (e && e.name === 'NotAllowedError') toast(T('jamTapPlay')); });
    } catch (e) { dlog('Jam: Befehl nicht ausgefuehrt'); }
  }
  // Pause/Weiter fuer alle. Auf dem spielenden Geraet wirkt es sofort am Audio-Element und wird dann gemeldet.
  function setPaused(paused) {
    if (!jamRuns()) return Promise.resolve(false);
    paused = !!paused;
    if (isPlayer()) {
      var a = jamAudio();
      if (a) { setAudio(a, paused); return Promise.resolve(true); }
      if (!paused) { jam.state.pause.paused = false; startEntry(currentEntry()); }
    } else guess(paused, null);
    return jamCall('Pause', { paused: paused, device: deviceKey() }).then(function (st) { applyJamState(st); return true; }, undo);
  }
  function seekJam(ms) {
    if (!jamRuns()) return Promise.resolve(false);
    ms = Math.max(0, Math.round(ms));
    guess(null, ms);
    return jamCall('Pause', { seek: ms, device: deviceKey() }).then(function (st) { applyJamState(st); return true; }, undo);
  }
  // Anzeige sofort umstellen; die Antwort des Servers bestaetigt es
  function guess(paused, ms) {
    var s = jam.state, e = currentEntry(), lv = live();
    if (!e || !lv) return;
    var p = paused == null ? lv.paused : paused;
    s.pause = Object.assign({}, s.pause, { paused: p });
    s.playback = { seq: e.seq, positionMs: ms == null ? lv.posMs : ms, paused: p, at: 0, device: s.player };
    jam.playAt = Date.now();
    fire('ml-jamplay');
  }
  function undo(err) { jam.version = 0; stopWaiting(); pollJam(); throw err; }

  function leaveLocal(quiet) {
    if (quiet && isPlayer()) { var a = jamAudio(); if (a) a.pause(); }
    jam.code = null; jam.state = null; jam.version = 0; jam.startedSeq = null; jam.sig = ''; jam.pauseSeen = null; jam.pauseOnStart = false;
    rep = { seq: null, pos: 0, at: 0, paused: null };
    safeStore('ml.jamCode', null);
    if (jam.timer) { clearInterval(jam.timer); jam.timer = null; }
    if (jam.rt) { clearInterval(jam.rt); jam.rt = null; }
    stopWaiting();
    jamAsk();
    fire('ml-jam'); fire('ml-jamplay');
    ensureJamButton();
    var open = document.querySelector('.ml-jam-body');
    if (open) renderJamBody(open);
  }

  function startPolling() {
    if (!jam.timer) jam.timer = setInterval(background('pollJam', 1500, pollJam), 1500);
    if (!jam.rt) jam.rt = setInterval(background('Jam-Meldung', 1000, reportTick), 1000);
  }

  /* ---------- Das spielende Geraet ----------
     Es meldet Position und Pause an den Server (bei Aenderung sofort, sonst alle 8 s); daraus entsteht die Anzeige der anderen. */
  var rep = { seq: null, pos: 0, at: 0, paused: null };
  // Zufaellige Kennung dieser Seite (keine Geraete-Kennung: sie sehen auch die anderen Mitglieder). Sie uebersteht ein Neuladen.
  var tabKey = '';
  try { tabKey = window.sessionStorage.getItem('ml.jamDev') || ''; } catch (e) { /* kein Speicher */ }
  if (!/^[a-z0-9]{8,20}$/.test(tabKey)) {
    tabKey = (Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10)).replace(/[^a-z0-9]/g, '') + 'jam';
    try { window.sessionStorage.setItem('ml.jamDev', tabKey); } catch (e) { /* nur bis zum Neuladen */ }
  }
  function deviceKey() { return tabKey; }
  function deviceParams(q) {
    var c = client(), name = '';
    try { name = c.deviceName ? c.deviceName() : ''; } catch (e) { name = ''; }
    return Object.assign({ device: deviceKey(), name: String(name || 'Browser').slice(0, 60) }, q);
  }
  function jamAudio() {
    var e = currentEntry(), a = document.querySelector('audio.mediaPlayerAudio');
    if (e && a && nid(a.currentSrc || a.src || '').indexOf(nid(e.itemId)) >= 0) return a;
    return (e && api.app && api.app.jamLocalAudio && api.app.jamLocalAudio(nid(e.itemId))) || null;   // ohne Fernsteuerung spielt das Plugin selbst
  }
  function follow() {
    var e = currentEntry();
    if (e && jam.startedSeq !== e.seq) startEntry(e);
  }
  // Startet den aktuellen Titel hier, an der Stelle, an der die Jam gerade ist
  function startEntry(e) {
    var s = jam.state, p = s.playback, a = jamAudio();
    jam.startedSeq = e.seq; jam.startAt = Date.now(); jam.told = false;
    if (a && !a.ended) { if (!!a.paused !== !!s.pause.paused) setAudio(a, !!s.pause.paused); return; }   // laeuft hier schon (Jam aus laufender Musik gestartet)
    var pos = p && p.seq === e.seq ? p.positionMs + (p.paused ? 0 : Date.now() - jam.playAt) : 0;
    jam.pauseOnStart = !!s.pause.paused;
    if (jam.pauseOnStart) return;   // pausiert uebernommen: beim naechsten "Weiter" geht es hier los
    dlog('Jam: spiele Seq ' + e.seq + ' (' + nid(e.itemId).slice(0, 6) + ') ab ' + Math.round(pos / 1000) + ' s');
    var go = api.app && api.app.jamPlayHere ? api.app.jamPlayHere(e.itemId, pos) : mySession().then(function (sess) {
      if (!sess) throw new Error('no session');
      var q = { playCommand: 'PlayNow', itemIds: e.itemId };
      if (pos > 1000) q.startPositionTicks = Math.round(pos * 10000);
      return call('POST', 'Sessions/' + sess.Id + '/Playing', q);
    });
    go.then(null, function () { toast(T('jamNoSession')); });
  }
  function reportTick() {
    if (!jam.code || !jam.state) return;
    if (!isPlayer()) { hush(); return; }
    var e = currentEntry(), a = jamAudio(), now = Date.now();
    if (!e) return;
    if (!a) {
      if (jam.startedSeq === e.seq && !jam.state.pause.paused && now - jam.startAt > 8000 && jam.retried !== e.seq) { jam.retried = e.seq; dlog('Jam: Titel laeuft nicht an, zweiter Start'); startEntry(e); }
      return;
    }
    if (!isFinite(a.currentTime) || a.ended) return;
    if (!a.classList.contains('mediaPlayerAudio')) { a.__jamSeq = e.seq; if (!a.__jam) { a.__jam = true; a.addEventListener('ended', function () { ended(a.__jamSeq); }); } }
    var paused = !!a.paused;
    if (paused && now - jam.startAt < 3000 && !jam.state.pause.paused) return;   // laedt noch
    if (paused && !jam.state.pause.paused && !jam.told && rep.seq !== e.seq) { jam.told = true; toast(T('jamTapPlay')); }   // der Browser verlangt einen Tipp
    var pos = Math.round(a.currentTime * 1000);
    var exp = rep.seq === e.seq && rep.paused === false ? rep.pos + (now - rep.at) : rep.pos;
    if (rep.seq === e.seq && rep.paused === paused && Math.abs(pos - exp) <= 1500 && now - rep.at <= 8000) return;
    if (rep.seq !== e.seq || rep.paused !== paused) dlog('Jam: melde Seq ' + e.seq + (paused ? ' pausiert' : ' spielt') + ' bei ' + Math.round(pos / 1000) + ' s');
    rep = { seq: e.seq, pos: pos, at: now, paused: paused };
    jam.state.pause.paused = paused;
    var q = { seq: e.seq, position: pos, paused: paused, device: deviceKey() };
    if (jam.pauseSeen != null) q.ack = jam.pauseSeen;   // so weiss der Server, ob dieses Geraet den letzten Befehl schon ausgefuehrt hat
    jamCall('Report', q).then(applyJamState, function () { rep.at = 0; });
  }
  // Knopf, Kopfhoerer, Sperrbildschirm: jede Aenderung am Audio-Element sofort melden
  ['play', 'pause', 'seeked'].forEach(function (n) {
    document.addEventListener(n, function (ev) {
      var a = ev.target;
      if (!jam.code || !a || !a.classList || !a.classList.contains('mediaPlayerAudio')) return;
      if (n === 'play' && !isPlayer()) { hush(); return; }
      if (a.ended || a !== jamAudio()) return;
      if (n === 'play' && jam.pauseOnStart) { jam.pauseOnStart = false; }
      if (n === 'pause') jam.startAt = 0;
      setTimeout(reportTick, 0);
    }, true);
  });
  // Was gerade laeuft, aus Sicht eines Geraets, das nicht spielt (sonst null)
  function live() {
    var s = jam.state, e = currentEntry();
    if (!e || isPlayer()) return null;
    var p = s.playback, mine = p && p.seq === e.seq, paused = mine ? !!p.paused : !!(s.pause && s.pause.paused);
    var pos = mine ? p.positionMs + (paused ? 0 : Date.now() - jam.playAt) : paused ? 0 : Date.now() - jam.seenAt;
    var d = (jam.names[nid(e.itemId)] || {}).d;
    return { itemId: e.itemId, seq: e.seq, posMs: d > 0 ? Math.min(d, pos) : pos, paused: paused };
  }
  function goTo(to) { return jamRuns() ? jamCall('Advance', { from: jam.state.index, to: to }).then(applyJamState) : Promise.resolve(); }
  function advanceNow() { return jamRuns() ? goTo(jam.state.index + 1) : Promise.resolve(); }
  // Wie bei einem Titel allein: erst an den Anfang, dann zum vorigen
  function backNow() {
    var a = jamAudio(), lv = live(), pos = lv ? lv.posMs : a ? a.currentTime * 1000 : 0;
    return pos > 3000 || !jam.state || jam.state.index < 1 ? seekJam(0) : goTo(jam.state.index - 1);
  }
  // Titel antippen: laeuft in der Jam, auf dem Geraet, das gerade spielt
  function playInJam(ids, start) {
    return jamCall('Play', { ids: ids.slice(start || 0, (start || 0) + 100).join(',') }).then(function (st) { applyJamState(st); return true; });
  }
  function devicesOfJam() {
    var s = jam.state;
    return !s ? [] : (s.devices || []).map(function (d) {
      return { id: d.id, name: d.name, user: d.user, userName: nid(d.user) === nid(uid()) ? T('jamYou') : personName(s, d.user), here: d.id === deviceKey(), active: d.id === s.player, asked: !!(s.request && s.request.device === d.id) };
    }).sort(function (a, b) { return b.active - a.active || b.here - a.here; });
  }
  function chooseDevice(d) {
    return jamCall('Player', { device: d.id }).then(function (st) {
      applyJamState(st);
      if (st && st.request && st.request.device === d.id) toast(T('jamAsked', d.userName));
    }, function () { toast(T('jamActFail')); });
  }

  // Folgende Titel (Namen werden bei Bedarf nachgeladen)
  function upcoming() {
    var s = jam.state;
    if (!s) return Promise.resolve([]);
    var list = s.queue.slice(Math.max(0, s.index + 1));
    function out() { return list.map(function (q) { var i = jam.names[nid(q.itemId)] || {}; return { id: q.itemId, name: i.n || T('track'), artist: i.a || '', img: i.img || null, by: q.addedBy, byName: personName(s, q.addedBy), seq: q.seq }; }); }
    return itemNames(list.map(function (q) { return q.itemId; })).then(out, out);
  }

  function stopWaiting() { if (jam.wait) { jam.wait.abort(); jam.wait = null; } jam.busy = false; }
  /* Die Abfrage bleibt bis zu 15 s offen und kommt zurueck, sobald sich etwas aendert; dann folgt gleich die naechste. */
  function pollJam() {
    if (!jam.code) return;
    if (jam.busy && Date.now() - jam.polledAt < 40000) return;
    if (jam.busy) stopWaiting();   // Verbindung ist eingeschlafen
    // Im Hintergrund wartet nur das spielende Geraet; fuer die anderen reicht ein Lebenszeichen je Minute.
    var hidden = document.hidden && !isPlayer();
    if (hidden && Date.now() - jam.polledAt < 59000) return;
    var t0 = jam.polledAt = Date.now(), code = jam.code, ctl = typeof AbortController === 'function' ? new AbortController() : null;
    jam.busy = true; jam.wait = ctl;
    var q = deviceParams({ since: jam.version, wait: hidden ? 0 : 15 });
    if (ctl) q.Signal = ctl.signal;
    call('GET', 'MusicLook/Jam/' + code, q).then(function (s) {
      if (jam.code !== code) return;
      jam.busy = false; jam.wait = null;
      if (s) applyJamState(s);
      if (!hidden && (s || Date.now() - t0 > 5000)) setTimeout(pollJam, 30);
    }, function (err) {
      if (jam.code !== code) return;
      jam.busy = false; jam.wait = null;
      if (err && err.status === 403) { leaveLocal(true); toast(T('jamNotMember')); }
      else if (err && err.status === 404) { toast(T(jam.state && jam.state.members.length <= 2 && jam.state.autoClose ? 'jamEndedAlone' : 'jamEnded')); leaveLocal(); }
    });
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { pollJam(); checkInvites(); } });

  /* ---------- Karten: Einladung annehmen, Wiedergabe auf diesem Geraet erlauben ---------- */
  function card(kind, key, text, yes, no, onYes, onNo) {
    var old = document.querySelector('.ml-ask-' + kind);
    if (old && old.dataset.key === key) return;
    if (old) old.remove();
    if (!key) return;
    var b = el('div', 'ml-offer ml-ask ml-ask-' + kind);
    b.dataset.key = key; b.setAttribute('role', 'alertdialog'); b.setAttribute('aria-label', text);
    b.appendChild(el('span', null, text));
    [[yes, onYes, ' ml-primary'], [no, onNo, '']].forEach(function (x) {
      var bt = button('ml-pill' + x[2], x[0]);
      bt.addEventListener('click', function () { b.remove(); x[1](); });
      b.appendChild(bt);
    });
    document.body.appendChild(b);
  }
  function jamAsk() {
    var s = jam.state, r = s && s.request, an = s && s.answer;
    if (r && r.device === deviceKey()) {
      var reply = function (ok) { jamCall('Reply', { id: r.id, accept: ok }).then(applyJamState, function () { toast(T('jamActFail')); }); };
      card('play', s.code + r.id, T('jamAskPlay', personName(s, r.by)), T('jamYes'), T('jamNo'), function () { reply(true); }, function () { reply(false); });
    } else card('play', '');
    if (an && an.id > (jam.answerSeen || 0)) {
      jam.answerSeen = an.id;
      if (nid(an.by) === nid(uid())) toast(T(an.result === 'accepted' ? 'jamAccepted' : an.result === 'declined' ? 'jamDeclined' : 'jamNoAnswer', personName(s, an.user)));
    }
    if (jam.code) card('invite', '');
  }
  var invitesOff = false, inviteAt = 0;
  function checkInvites() {
    if (invitesOff || jam.code || !uid() || document.hidden || config.jamEnabled === false || Date.now() - inviteAt < 4000 || qsa('video').some(function (v) { return !v.paused; })) return;
    inviteAt = Date.now();
    call('GET', 'MusicLook/Jam/Invites').then(function (list) {
      var i = !jam.code && list && list[0];
      if (!i) { card('invite', ''); return; }
      card('invite', i.code, T('jamInvitedBy', i.name || T('jamUnknown')), T('jamJoin'), T('jamNo'), function () { joinCode(i.code); }, function () {
        call('POST', 'MusicLook/Jam/' + i.code + '/Decline').then(null, function () { /* laeuft von selbst ab */ });
      });
    }, function (e) { if (e && e.status === 404) invitesOff = true; });   // Jam ist fuer dieses Konto aus
  }
  function joinCode(code) {
    return call('POST', 'MusicLook/Jam/' + code + '/Join', deviceParams()).then(function (st) {
      applyJamState(st); toast(T('jamJoined'));
      return showMusic(20).then(function () { if (!document.querySelector('.ml-jam-body')) openJamSheet(); });
    }, function (e) { toast(T('jamNotFound')); throw e; });
  }

  function idTag(id) { id = String(id || ''); return id ? id.slice(0, 4) + '..' + id.length + '..' + id.slice(-3) : '-'; }
  // Nach einem Konto-Wechsel meldet die Android-App den Steuerkanal (WebSocket) manchmal unter einer anderen Geraete-Kennung als die Anfragen des
  // Web-Clients (Server: Kennung aus dem Geraete-Eintrag, kein Header am Socket). Die Schwester-Sitzung (gleiche App, gleiches Geraet, Kennung beginnt
  // gleich) hat dann den Kanal: Befehle gehen dorthin (Id), der Zustand (Titel, Position) bleibt der der eigenen Sitzung. Rueckfall: Notweg.
  var sib = { own: '', id: '', at: 0 };
  function withSibling(s, me) {
    function merged(id) { var m = {}; for (var k in s) m[k] = s[k]; m.Id = id; m.OwnId = s.Id; m.SupportsRemoteControl = true; m.SupportsMediaControl = true; return m; }
    if (sib.own === s.Id && Date.now() - sib.at < 60000) return Promise.resolve(sib.id ? merged(sib.id) : s);
    function done(id) { var neu = sib.own !== s.Id || sib.id !== id; sib = { own: s.Id, id: id, at: Date.now() }; if (id && neu) dlog('Fernsteuerung ueber Schwester-Sitzung ' + id.slice(0, 6) + ' (eigene ' + String(s.Id).slice(0, 6) + ', Kennung ' + idTag(s.DeviceId) + ')'); return id ? merged(id) : s; }
    function pick(all) {
      return (all || []).filter(function (x) {
        return x.Id !== s.Id && nid(x.UserId) === me && x.Client === s.Client && x.DeviceName === s.DeviceName && x.DeviceId && s.DeviceId &&
          (x.DeviceId.indexOf(s.DeviceId) === 0 || s.DeviceId.indexOf(x.DeviceId) === 0);
      }).sort(function (a, b) { return String(b.LastActivityDate || '') < String(a.LastActivityDate || '') ? -1 : 1; }).slice(0, 3);
    }
    return call('GET', 'Sessions').then(function (all) {
      var cand = pick(all), ready = cand.filter(function (x) { return x.SupportsRemoteControl !== false; })[0];
      if (ready) return done(ready.Id);
      var cp = s.Capabilities || {}, body = { PlayableMediaTypes: cp.PlayableMediaTypes || ['Audio', 'Video'], SupportedCommands: cp.SupportedCommands || [], SupportsMediaControl: true, SupportsPersistentIdentifier: false };
      return Promise.all(cand.map(function (x) { return call('POST', 'Sessions/Capabilities/Full', { id: x.Id }, body).catch(function () { /* naechste */ }); })).then(function () {
        return call('GET', 'Sessions');
      }).then(function (again) {
        var ok = pick(again).filter(function (x) { return x.SupportsRemoteControl !== false; })[0];
        return done(ok ? ok.Id : '');
      });
    }).catch(function () { return s; });
  }
  // Fuehrt der Server mehrere Sitzungen mit der Kennung dieses Geraets, muessen Befehle und Anzeige dieselbe nehmen: zuerst fernsteuerbar,
  // dann der Client-Name dieser Seite, dann die zuletzt aktive.
  function pickSession(list) {
    var c = client(), app = c && c.appName ? c.appName() : '';
    function rank(s) { return (s.SupportsRemoteControl !== false ? 2 : 0) + (app && s.Client === app ? 1 : 0); }
    return list.slice().sort(function (a, b) {
      return rank(b) - rank(a) || (String(b.LastActivityDate || '') < String(a.LastActivityDate || '') ? -1 : 1);
    })[0] || null;
  }
  function mySession() {
    var c = client(), me = nid(uid());
    return call('GET', 'Sessions', { deviceId: c.deviceId() }).then(function (r) {
      var list = (r || []).filter(function (s) { return nid(s.UserId) === me; });
      var s = pickSession(list);
      return s && s.SupportsRemoteControl === false ? withSibling(s, me) : s;
    });
  }

  // Titelende: nur das spielende Geraet schaltet weiter. "ended" des Web-Clients blubbert nicht, daher Capture.
  function ended(seq) {
    var e = currentEntry();
    if (!e || !isPlayer() || e.seq !== seq) return;
    dlog('Jam: Titelende (Seq ' + seq + ')');
    advanceNow().then(null, function () { /* naechster Abgleich */ });
  }
  document.addEventListener('ended', function (ev) {
    var a = ev.target, e = currentEntry();
    if (e && a && a.classList && a.classList.contains('mediaPlayerAudio') && nid(a.currentSrc || a.src || '').indexOf(nid(e.itemId)) >= 0) ended(e.seq);
  }, true);

  function imgOf(id, tag) {
    var c = client();
    return c && id ? c.getUrl('Items/' + id + '/Images/Primary', tag ? { maxWidth: 96, quality: 90, tag: tag } : { maxWidth: 96, quality: 90 }) : null;
  }
  function coverUrl(i) {
    var tags = i.ImageTags || {};
    if (tags.Primary) return imgOf(i.Id, tags.Primary);
    if (i.AlbumId && i.AlbumPrimaryImageTag) return imgOf(i.AlbumId, i.AlbumPrimaryImageTag);
    return null;
  }
  function userImg(id) {
    var c = client();
    return c && id ? c.getUrl('Users/' + id + '/Images/Primary', { maxWidth: 96, quality: 90 }) : null;
  }
  // Kleines rundes Profilbild (Anfangsbuchstabe, bis das Bild geladen ist oder wenn es keins gibt)
  function avatarEl(id, name) {
    var a = el('span', 'ml-avatar ml-jam-avatar');
    a.title = name || '';
    a.appendChild(el('span', 'ml-avatar-initial', String(name || '?').charAt(0).toUpperCase()));
    var u = userImg(id);
    if (u) {
      var i = el('img'); i.alt = '';
      i.addEventListener('error', function () { if (i.parentNode) i.parentNode.removeChild(i); });
      i.src = u; a.appendChild(i);
    }
    return a;
  }
  function personName(s, id) {
    var n = s && s.names && s.names[nid(id)];
    return n || T('jamUnknown');
  }
  function itemNames(ids) {
    var missing = ids.filter(function (id) { return !jam.names[nid(id)]; });
    if (!missing.length) return Promise.resolve();
    return call('GET', 'Items', { UserId: uid(), Ids: missing.slice(0, 200).join(','), Fields: '' }).then(function (r) {
      ((r && r.Items) || []).forEach(function (i) {
        jam.names[nid(i.Id)] = { n: i.Name, a: (i.Artists && i.Artists[0]) || i.AlbumArtist || '', d: i.RunTimeTicks ? i.RunTimeTicks / 1e4 : 0, img: coverUrl(i) };
      });
    });
  }

  function fmtSpan(ms) {
    var m = Math.max(1, Math.round(ms / 60000));
    return m >= 60 ? T('jamHrMin', Math.floor(m / 60), m % 60) : T('jamMin', m);
  }
  // Wer ist dabei (Profilbild, Name, Gastgeber, Anzahl hinzugefuegter Titel), Fun Facts und die Einstellung "Jam beenden, wenn nur noch einer uebrig ist"
  function jamPeopleBox(s) {
    var box = el('div', 'ml-jam-people'), me = nid(uid());
    box.appendChild(el('div', 'ml-muted ml-jam-sub', T('jamPeople')));
    var people = s.people && s.people.length ? s.people : s.members.map(function (m) { return { id: m, added: 0 }; });
    people.forEach(function (p) {
      var row = el('div', 'ml-jam-person');
      row.appendChild(avatarEl(p.id, personName(s, p.id)));
      var tx = el('div', 'ml-jam-person-text');
      var nm = personName(s, p.id) + (nid(p.id) === me ? ' (' + T('jamYou') + ')' : '');
      var line = el('div', 'ml-jam-person-name', nm);
      if (nid(p.id) === nid(s.host)) line.appendChild(el('span', 'ml-jam-badge', T('jamHost')));
      tx.appendChild(line);
      tx.appendChild(el('div', 'ml-muted ml-jam-person-sub', p.added ? (p.added === 1 ? T('jamAdded1') : T('jamAddedN', p.added)) : T('jamAddedNone')));
      row.appendChild(tx);
      if (nid(s.host) === me && nid(p.id) !== me) {
        var out = button('ml-pill ml-jam-kick', T('jamKick'));
        out.addEventListener('click', function () { out.disabled = true; jamCall('Kick', { user: p.id }).then(applyJamState, function (e) { out.disabled = false; if (!e || e.status !== 404) toast(T('jamActFail')); }); });
        row.appendChild(out);
      }
      box.appendChild(row);
    });
    var facts = el('div', 'ml-jam-facts');
    facts.appendChild(el('div', 'ml-muted ml-jam-sub', T('jamFacts')));
    var list = el('ul', 'ml-jam-fact-list');
    function fact(txt) { list.appendChild(el('li', null, txt)); }
    if (s.created) fact(T('jamFactRunning', fmtSpan(Date.now() - s.created)));
    if (s.played) fact(T('jamFactPlayed', s.played));
    var best = people.slice().sort(function (a, b) { return b.added - a.added; })[0];
    if (best && best.added > 0 && people.length > 1) fact(T('jamFactTop', personName(s, best.id), best.added));
    var rest = 0, known = true, byArtist = {};
    s.queue.forEach(function (q, i) {
      var nmI = jam.names[nid(q.itemId)];
      if (!nmI) { known = false; return; }
      if (i >= s.index) rest += nmI.d || 0;
      if (nmI.a) byArtist[nmI.a] = (byArtist[nmI.a] || 0) + 1;
    });
    if (known && rest > 0) fact(T('jamFactLeft', fmtSpan(rest)));
    var topA = Object.keys(byArtist).sort(function (a, b) { return byArtist[b] - byArtist[a]; })[0];
    if (known && topA && byArtist[topA] > 1) fact(T('jamFactArtist', topA));
    if (list.children.length) { facts.appendChild(list); box.appendChild(facts); }
    var lab = el('label', 'ml-jam-auto'), cb = el('input');
    cb.type = 'checkbox'; cb.checked = !!s.autoClose; cb.className = 'ml-jam-auto-cb';
    var isHost = nid(s.host) === me;
    cb.disabled = !isHost;
    cb.addEventListener('change', function () {
      cb.disabled = true;
      call('POST', 'MusicLook/Jam/' + s.code + '/Settings', { autoClose: cb.checked }).then(function (st) { applyJamState(st); }, function () { cb.checked = !cb.checked; toast(T('saveFailed')); }).then(function () { cb.disabled = !isHost; });
    });
    lab.appendChild(cb);
    var lt = el('span', null, T('jamAutoClose'));
    lab.appendChild(lt);
    box.appendChild(lab);
    if (!isHost) box.appendChild(el('div', 'ml-muted ml-jam-auto-note', T('jamAutoCloseHost')));
    return box;
  }
  function fmtMs(ms) { var t = Math.max(0, Math.round(ms / 1000)); return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2); }
  // Eine neue Jam; laeuft auf diesem Geraet schon Musik, geht sie mit hinein
  function createJam(withMusic) {
    return call('POST', 'MusicLook/Jam', deviceParams()).then(function (st) {
      applyJamState(st, { silent: true });
      var now = withMusic && api.app && api.app.jamNow ? api.app.jamNow() : null;
      return now ? jamCall('Play', { ids: now.ids.slice(0, 50).join(','), position: Math.round(now.posMs), paused: now.paused }).then(applyJamState) : null;
    });
  }
  function symbol(name, fallback) {
    var tools = api.app && api.app.importTools;
    return tools ? tools.icon(name) : document.createTextNode(fallback);
  }
  function jamSection(body, title) { var x = el('div', 'ml-jam-sec'); x.appendChild(el('div', 'ml-muted ml-jam-sub', title)); body.appendChild(x); return x; }

  function renderJamBody(body) {
    var s = jam.state, keep = body.dataset.sig && s ? body.parentNode.scrollTop : 0;
    body.textContent = '';
    body.dataset.sig = s ? jamSig(s) : '';
    if (!jam.code || !s) { renderJamStart(body); return; }
    var nowBox = el('div'), queue = el('div');
    body.appendChild(nowBox);
    function invite() { if (nid(s.host) === nid(uid())) body.appendChild(jamGuestBox(s)); body.appendChild(jamInviteBox(s.code)); }
    var alone = s.members.length < 2;
    if (alone) invite();   // noch niemand da: Einladen zuerst

    var dev = jamSection(body, T('jamWhere'));
    devicesOfJam().forEach(function (d) {
      var row = button('ml-row-item ml-jam-dev' + (d.active ? ' ml-current' : ''));
      row.appendChild(avatarEl(d.user, d.userName));
      row.appendChild(el('span', 'ml-grow', d.userName + ' · ' + d.name + (d.here ? ' (' + T('jamThis') + ')' : '')));
      row.appendChild(el('span', 'ml-muted', d.active ? T('jamPlaysHere') : d.asked ? T('jamWaits') : ''));
      row.addEventListener('click', function () { if (!d.active) chooseDevice(d); });
      dev.appendChild(row);
    });
    if (!s.player) dev.appendChild(el('div', 'ml-muted', T('jamNoPlayer')));

    var people = el('div');
    body.appendChild(people);
    people.appendChild(jamPeopleBox(s));
    body.appendChild(queue);
    if (!alone) invite();
    var leave = button('ml-pill', T('jamLeave'));
    leave.addEventListener('click', function () {
      function done() { leaveLocal(); }
      jamCall('Leave').then(done, done);
    });
    body.appendChild(leave);

    itemNames(s.queue.map(function (q) { return q.itemId; })).then(function () {
      if (!body.isConnected || jam.state !== s && jam.sig !== body.dataset.sig) return;
      people.textContent = ''; people.appendChild(jamPeopleBox(s));
      var cur = currentEntry();
      if (cur) nowBox.appendChild(jamNowBox(jam.names[nid(cur.itemId)] || { n: T('track'), a: '', d: 0 }));
      s.queue.forEach(function (q, idx) {
        if (idx < s.index - 1) return;   // nur der vorige Titel, damit die Liste kurz bleibt
        var info = jam.names[nid(q.itemId)] || { n: T('track'), a: '' };
        if (idx === s.index + 1) queue.appendChild(el('div', 'ml-muted ml-jam-sub', T('jamUpNext')));
        var row = el('div', 'ml-row-item' + (idx === s.index ? ' ml-current' : '') + (idx < s.index ? ' ml-played' : ''));
        var th = el('span', 'ml-jam-thumb');
        if (info.img) { var im = el('img'); im.alt = ''; im.addEventListener('error', function () { if (im.parentNode) im.parentNode.removeChild(im); }); im.src = info.img; th.appendChild(im); }
        row.appendChild(th);
        row.appendChild(el('span', 'ml-grow', info.n + (info.a ? ' – ' + info.a : '')));
        row.appendChild(avatarEl(q.addedBy, personName(s, q.addedBy)));
        var jump = button('ml-pill', '▶'); jump.setAttribute('aria-label', T('jamPlayThis'));
        jump.addEventListener('click', function () { goTo(jam.state.queue.findIndex(function (x) { return x.seq === q.seq; })).then(null, function () { toast(T('jamActFail')); }); });
        row.appendChild(jump);
        if (nid(q.addedBy) === nid(uid()) || nid(s.host) === nid(uid())) {
          var rm = button('ml-pill', '✕'); rm.setAttribute('aria-label', T('jamRemoveTrack'));
          rm.addEventListener('click', function () { jamCall('Remove', { seq: q.seq }).then(applyJamState, function () { toast(T('jamActFail')); }); });
          row.appendChild(rm);
        }
        queue.appendChild(row);
      });
      if (!s.queue.length) queue.appendChild(el('div', 'ml-muted', T('jamEmpty')));
      else if (s.index >= s.queue.length) queue.appendChild(el('div', 'ml-muted', T('jamQueueEnd')));
      if (keep) body.parentNode.scrollTop = keep;
    }, function () { queue.appendChild(el('div', 'ml-muted', T('loadFailed'))); });
  }
  function renderJamStart(body) {
    body.appendChild(el('div', 'ml-muted', T('jamIntro')));
    if (config.jamCreate !== false) {
      var start = button('ml-pill ml-primary', T('jamStart'));
      start.addEventListener('click', function () { start.disabled = true; createJam(true).then(null, function () { start.disabled = false; toast(T('jamStartFail')); }); });
      body.appendChild(start);
    }
    var input = el('input', 'ml-field'); input.placeholder = T('jamCodePh'); input.setAttribute('aria-label', T('jamCodePh'));
    input.setAttribute('autocapitalize', 'characters'); input.setAttribute('autocomplete', 'off');
    var busy = false;
    function join(manual) {
      var m = INVITE_RE.exec(input.value), code = (m ? m[1] : input.value.trim()).toUpperCase();
      if (busy) return;
      if (!CODE_RE.test(code)) { if (manual) toast(T('jamInvalid')); return; }
      busy = true;
      joinCode(code).then(null, function () { busy = false; });
    }
    input.addEventListener('input', function () { join(false); });   // vollstaendiger Code oder eingefuegter Link: gleich beitreten
    body.appendChild(input);
    var go = button('ml-pill', T('jamJoin'));
    go.addEventListener('click', function () { join(true); });
    body.appendChild(go);
  }
  function jamNowBox(ci) {
    var nb = el('div', 'ml-jam-now');
    nb.appendChild(el('div', 'ml-jam-now-title', ci.n + (ci.a ? ' – ' + ci.a : '')));
    var bar = el('div', 'ml-jam-bar'), fill = el('i'); bar.appendChild(fill); nb.appendChild(bar);
    var stt = el('div', 'ml-muted ml-jam-now-state'); nb.appendChild(stt);
    var row = el('div', 'ml-jam-ctl'), paused = false;
    function ctl(cls, icon, sign, label, run) {
      var b = button('ml-pill ' + cls); b.setAttribute('aria-label', label); b.appendChild(symbol(icon, sign));
      b.addEventListener('click', function () { run().then(paint, function () { toast(T('jamActFail')); }); });
      row.appendChild(b);
      return b;
    }
    ctl('ml-jam-prev', 'prev', '⏮', T('jamPrev'), backNow);
    var all = ctl('ml-primary ml-jam-all', 'pause', '⏸', T('jamPauseAll'), function () { var p = setPaused(!paused); paint(); return p; });
    ctl('ml-jam-next', 'next', '⏭', T('jamNext'), advanceNow);
    nb.appendChild(row);
    var shown = null;
    function paint() {
      var lv = live(), a = jamAudio(), pos = 0;
      if (lv) { pos = lv.posMs; paused = lv.paused; } else if (a && isFinite(a.currentTime)) { pos = a.currentTime * 1000; paused = !!a.paused; } else paused = true;
      if (shown !== paused) { shown = paused; all.textContent = ''; all.appendChild(symbol(paused ? 'play' : 'pause', paused ? '▶' : '⏸')); all.setAttribute('aria-label', T(paused ? 'jamPlayAll' : 'jamPauseAll')); }
      fill.style.width = (ci.d > 0 ? Math.min(100, pos / ci.d * 100) : 0) + '%';
      stt.textContent = (paused ? T('jamPaused') + ' · ' : '') + fmtMs(pos) + (ci.d > 0 ? ' / ' + fmtMs(ci.d) : '');
    }
    paint();
    var iv = setInterval(function () { if (!nb.isConnected) { clearInterval(iv); return; } paint(); }, 500);
    return nb;
  }
  // Nur der Gastgeber: Konten einladen. Die Einladung erscheint dort, sobald Music Look offen ist.
  function jamGuestBox(s) {
    var box = el('div', 'ml-jam-sec'), list = el('div');
    box.appendChild(el('div', 'ml-muted ml-jam-sub', T('jamInviteUsers')));
    box.appendChild(list);
    (jam.guests ? Promise.resolve(jam.guests) : call('GET', 'MusicLook/Jam/Guests')).then(function (all) {
      jam.guests = Array.isArray(all) ? all : [];
      var here = {}, state = {};
      s.members.forEach(function (m) { here[nid(m)] = 1; });
      (s.invited || []).forEach(function (i) { state[nid(i.user)] = i.state; });
      var rest = jam.guests.filter(function (u) { return !here[nid(u.id)]; });
      if (!rest.length) list.appendChild(el('div', 'ml-muted', T('jamNobody')));
      rest.forEach(function (u) {
        var row = el('div', 'ml-row-item'), st = state[nid(u.id)];
        row.appendChild(avatarEl(u.id, u.name));
        row.appendChild(el('span', 'ml-grow', u.name));
        if (st === 'open') row.appendChild(el('span', 'ml-muted', T('jamInviteOpen')));
        else {
          if (st === 'declined') row.appendChild(el('span', 'ml-muted', T('jamInviteNo')));
          var b = button('ml-pill ml-jam-inv', T('jamInviteBtn'));
          b.addEventListener('click', function () { b.disabled = true; jamCall('Invite', { user: u.id }).then(applyJamState, function () { b.disabled = false; toast(T('jamActFail')); }); });
          row.appendChild(b);
        }
        list.appendChild(row);
      });
    }, function () { box.remove(); });
    return box;
  }

  // Einladung: Link, der beim Oeffnen automatisch der Jam beitritt, dazu QR-Code zum Scannen (kein Code zum Eintippen noetig)
  function jamLink(code) {
    if (api.app && typeof api.app.jamLink === 'function') { try { return api.app.jamLink(code); } catch (e) { /* Rueckfall */ } }
    return location.href.split('#')[0] + '#/home?mljam=' + code;
  }
  function jamInviteBox(code) {
    var link = jamLink(code);
    var box = el('div', 'ml-jam-invite');
    box.appendChild(el('div', 'ml-sheet-note ml-center', T('jamInviteHint')));
    var svg = null;
    try { svg = api.app && typeof api.app.qrSvg === 'function' ? api.app.qrSvg(link) : null; } catch (e) { svg = null; }
    if (svg) {
      var q = el('div', 'ml-qr'), frame = el('div', 'ml-qr-code');
      frame.appendChild(svg); q.appendChild(frame); box.appendChild(q);
    }
    box.appendChild(el('div', 'ml-jam-code', code));
    var inp = el('input', 'ml-field ml-share-url');
    inp.type = 'text'; inp.readOnly = true; inp.value = link; inp.setAttribute('aria-label', T('jamCopy'));
    inp.addEventListener('focus', function () { try { inp.select(); } catch (e) { /* ignorieren */ } });
    box.appendChild(inp);
    var row = el('div', 'ml-jam-invite-btns');
    var copy = button('ml-pill', T('jamCopy'));
    copy.addEventListener('click', function () {
      copyPlain(link).then(function () { toast(T('jamCopied')); }, function () { try { inp.focus(); inp.select(); } catch (e) { /* ignorieren */ } });
    });
    row.appendChild(copy);
    if (navigator.share) {
      var share = button('ml-pill', T('jamShare'));
      share.addEventListener('click', function () { navigator.share({ title: 'Jam', text: T('jamInviteHint'), url: link }).then(null, function () { /* abgebrochen */ }); });
      row.appendChild(share);
    }
    box.appendChild(row);
    return box;
  }

  // Einladungslink (#/home?mljam=CODE): der Code wird gemerkt (auch wenn erst die Anmeldung kommt), aus der Adresse genommen und nach der Anmeldung beigetreten.
  // Nach der Umleitung zur Anmeldung steht er verschluesselt in deren Adresse (#/login?url=%2Fhome%3Fmljam%3DCODE).
  var INVITE_RE = /(?:[?&]|%3F|%26)mljam(?:=|%3D)([A-Za-z0-9]{6})(?![A-Za-z0-9])/i;
  function captureInvite() {
    var m = INVITE_RE.exec(location.hash || '');
    if (!m) return;
    var code = m[1].toUpperCase();
    if (CODE_RE.test(code)) safeStore('ml.jamInvite', code + '|' + Date.now());
    try { history.replaceState(null, '', location.href.replace(/([?&])mljam=[^&]*&?/, '$1').replace(/(?:%3F|%26)mljam%3D[A-Za-z0-9]{6}/i, '').replace(/[?&]$/, '')); } catch (e) { /* Code bleibt sichtbar */ }
  }
  // Gueltige Einladung oder ''
  function pendingInvite() {
    var raw = safeStore('ml.jamInvite');
    if (!raw) return '';
    var parts = String(raw).split('|');
    if (CODE_RE.test(parts[0]) && Date.now() - (+parts[1] || 0) < 3600000) return parts[0];
    safeStore('ml.jamInvite', null);
    return '';
  }
  var inviteBusy = false;
  function maybeJoinInvite() {
    if (!uid() || inviteBusy) return;
    var code = pendingInvite();
    if (!code) return;
    inviteBusy = true;
    inviteCard();
    call('POST', 'MusicLook/Jam/' + code + '/Join', deviceParams()).then(function (st) {
      safeStore('ml.jamInvite', null); inviteBusy = false;
      applyJamState(st); toast(T('jamJoined'));
      showMusic(20).then(openJamSheet);
    }, function (err) {
      if (err && (err.status || err.response)) { safeStore('ml.jamInvite', null); inviteBusy = false; toast(T('jamNotFound')); return; }
      toast(T('jamInvNet'));   // Server nicht erreicht: der Code bleibt, naechster Versuch in 15 s oder beim naechsten Laden
      setTimeout(function () { inviteBusy = false; maybeJoinInvite(); }, 15000);
    });
  }
  // Von der Jellyfin-Startseite in die Musik wechseln (die App-Ansicht laedt evtl. noch)
  function showMusic(tries) {
    if (appOn() || config.spotifyHome === false || classicChosen()) return Promise.resolve();
    if (api.app && api.app.openStart) return api.app.openStart().then(function () { return new Promise(function (r) { setTimeout(r, 600); }); });
    if (tries <= 0) return Promise.resolve();
    return new Promise(function (r) { setTimeout(r, 500); }).then(function () { return showMusic(tries - 1); });
  }
  /* Hinweis auf der Anmeldeseite. Ein Browser kann nicht pruefen, ob die Jellyfin-App installiert ist, und die Apps uebernehmen keinen Code aus
     einem Link (Stand 12/2026). Darum geht es im Browser automatisch weiter, und fuer die App gibt es den Code zum Kopieren. */
  function inviteCard() {
    var old = document.querySelector('.ml-invite'), code = uid() ? '' : pendingInvite();
    var show = code && /^#\/(login|selectserver|addserver)/i.test(hashParts().path);
    if (old && show && old.dataset.code === code) return;
    if (old) old.remove();
    if (!show || !document.body) return;
    var b = el('div', 'ml-offer ml-invite');
    b.dataset.code = code;
    var txt = el('span');
    txt.appendChild(el('strong', null, T('jamInvTitle', code)));
    b.appendChild(txt);
    if (!window.NativeShell) {
      txt.appendChild(el('div', 'ml-invite-app', T('jamInvApp')));
      var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
      var c = button('ml-pill', T(ios ? 'jamInvCopyOpen' : 'jamInvCopy'));
      c.addEventListener('click', function () {
        copyPlain(code).then(function () { toast(T('jamInvCopied')); }, function () { toast(code); });
        if (ios) location.href = 'org.jellyfin.expo://';   // oeffnet die Jellyfin-App; ist sie nicht installiert, bleibt die Seite stehen
      });
      b.appendChild(c);
    }
    var x = button('ml-pill', '×');
    x.addEventListener('click', function () { safeStore('ml.jamInvite', null); b.remove(); });
    b.appendChild(x);
    document.body.appendChild(b);
  }

  /* Jam-Rechte in Jellyfins Kontoseite (Dashboard, Benutzer, Profil). Jellyfin 12: #/dashboard/users/<id>/profile, 10.11: #/dashboard/users/profile?userId=<id> */
  function accountBox() {
    var h = location.hash, m = /^#\/dashboard\/users\/([0-9a-f-]{32,36})\/profile/i.exec(h) || /^#\/dashboard\/users\/profile\?(?:.*&)?userId=([0-9a-f-]{32,36})/i.exec(h);
    var old = document.querySelector('.ml-account'), id = m ? nid(m[1]) : '';
    if (old && old.dataset.user === id && old.isConnected) return;
    if (old) old.remove();
    if (!id) return;
    call('GET', 'MusicLook/Jam/Rights').then(function (list) {
      var u = (list || []).filter(function (x) { return nid(x.id) === id; })[0], tries = 0;
      if (!u) return;
      (function place() {
        if (location.hash !== h || document.querySelector('.ml-account')) return;
        var host = qsa('#usersEditPage .content-primary, .page:not(.hide) .content-primary').filter(function (x) { return x.querySelector('form, input'); })[0];
        if (!host) { if (tries++ < 30) setTimeout(place, 300); return; }
        var box = el('div', 'ml-account verticalSection'), sel = el('select'), note = el('div', 'fieldDescription');
        box.dataset.user = id;
        box.appendChild(el('h2', null, 'Music Look: Jam'));
        [['full', 'jamRightFull'], ['join', 'jamRightJoin'], ['off', 'jamRightOff']].forEach(function (r) { var o = el('option', null, T(r[1])); o.value = r[0]; sel.appendChild(o); });
        sel.value = u.right; sel.setAttribute('aria-label', 'Jam');
        sel.addEventListener('change', function () {
          call('POST', 'MusicLook/Jam/Rights/' + id, { right: sel.value }).then(function () { u.right = sel.value; note.textContent = T('jamRightSaved'); }, function () { sel.value = u.right; note.textContent = T('jamRightFail'); });
        });
        box.appendChild(sel); box.appendChild(note);
        host.appendChild(box);
      })();
    }, function () { /* kein Administrator oder Server nicht erreichbar */ });
  }

  function openJamSheet() {
    var ui = openSheet(T('jamTitle'));
    var body = el('div', 'ml-jam-body');
    ui.sheet.appendChild(body);
    renderJamBody(body);
  }

  // Nach einem Neuladen der Seite der zuletzt genutzten Jam wieder beitreten (ohne den Titel neu zu starten).
  function maybeResumeJam() {
    if (resumed || !uid()) return;
    resumed = true;
    var code = safeStore('ml.jamCode');
    if (!code || !CODE_RE.test(code)) return;
    call('POST', 'MusicLook/Jam/' + code + '/Join', deviceParams()).then(function (st) { applyJamState(st, { silent: true }); }, function () { safeStore('ml.jamCode', null); });
  }

  // Fuegt Titel einer Jam hinzu; startet vorher eine neue Jam, falls noch keine laeuft.
  function jamAddIds(ids) {
    if (!config.jamEnabled) return Promise.reject(new Error('jam disabled'));
    var ensure = jam.code ? Promise.resolve() : createJam(false);
    return ensure.then(function () {
      return call('POST', 'MusicLook/Jam/' + jam.code + '/Add', { ids: ids.slice(0, 200).join(',') });
    }).then(function (s) { if (s) applyJamState(s); });
  }

  /* ---------- Ereignisprotokoll und Diagnose ----------
     Das Protokoll liegt nur im Speicher der Seite (nichts wird gesendet). Die Diagnose zeigt Sitzungen, Ladezeiten und Layout und laesst
     sich kopieren: damit lassen sich Probleme auf einzelnen Geraeten (Laden, Abspielen, Seitenwechsel) nachvollziehen. */
  var dlogBuf = [], dlogT0 = Date.now(), dlogSinks = [];
  // Bereinigt eine Protokollzeile, bevor sie irgendwo gespeichert wird: keine Zugangsdaten, keine Server-Adressen, keine Steuerzeichen.
  function dlogClean(msg) {
    var x = String(msg == null ? '' : msg);
    x = x.replace(/https?:\/\/[^\/\s"']+/gi, '');                                        // Server-Adresse (Host und Port)
    x = x.replace(/([?&;,\s]|^)(api_?key|access_?token|token|x-emby-token|x-mediabrowser-token|authorization|password|passwd|pw|secret|key)\s*[=:]\s*("[^"]*"|'[^']*'|[^\s&,;]+)/gi, '$1$2=***');
    x = x.replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/g, 'Bearer ***');
    x = x.replace(/MediaBrowser\s+[^\n]*/g, 'MediaBrowser ***');
    x = x.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '***@***');                              // E-Mail-Adressen
    x = x.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ');
    return x.slice(0, 220);
  }
  function dlog(msg) {
    var now = Date.now(), clean = dlogClean(msg);
    dlogBuf.push(((now - dlogT0) / 1000).toFixed(1) + ' s  ' + clean);
    if (dlogBuf.length > 140) dlogBuf.shift();
    for (var i = 0; i < dlogSinks.length; i++) { try { dlogSinks[i](now, clean); } catch (e) { /* Senke darf nie stoeren */ } }
  }
  // Die App haengt hier das dauerhafte Protokoll an; schon vorhandene Zeilen werden nachgereicht.
  function dlogSink(fn) {
    if (typeof fn !== 'function') return;
    dlogSinks.push(fn);
    var base = dlogT0;
    dlogBuf.forEach(function (line) { var m = /^(\d+(?:\.\d)?) s {2}([\s\S]*)$/.exec(line); if (m) { try { fn(base + Math.round(parseFloat(m[1]) * 1000), m[2]); } catch (e) { /* egal */ } } });
  }
  dlog('Start ' + location.hash.slice(0, 80));
  try {
    window.addEventListener('error', function (e) {
      var t = e && e.target;
      if (t && t !== window && (t.src || t.href)) dlog('Laden fehlgeschlagen: ' + String(t.src || t.href).split('?')[0].split('/').slice(-2).join('/'));
      else dlog('Fehler: ' + (e && e.message) + ' @' + String((e && e.filename) || '').split('/').pop() + ':' + (e && e.lineno));
    }, true);
    window.addEventListener('unhandledrejection', function (e) { dlog('Abgelehnt: ' + String((e && e.reason && (e.reason.message || e.reason.status)) || (e && e.reason) || '?') + (e && e.reason && e.reason.url ? ' ' + String(e.reason.url).replace(/^https?:\/\/[^/]+/, '').replace(/[0-9a-f]{32}/g, 'id').slice(0, 90) : '')); });
    window.addEventListener('hashchange', function () { dlog('Adresse: ' + location.hash.slice(0, 80)); });
    document.addEventListener('visibilitychange', function () { dlog(document.hidden ? 'Seite im Hintergrund' : 'Seite wieder sichtbar'); });
    window.addEventListener('pagehide', function (e) { dlog('pagehide' + (e && e.persisted ? ' (Cache)' : '')); });
    window.addEventListener('pageshow', function (e) { if (e.isTrusted) dlog('pageshow' + (e && e.persisted ? ' (aus Cache)' : '')); });
    window.addEventListener('online', function () { dlog('Browser: online'); });
    window.addEventListener('offline', function () { dlog('Browser: offline'); });
    document.addEventListener('error', function (e) {
      var a = e && e.target;
      if (!a || !a.tagName || !/^(AUDIO|VIDEO)$/.test(a.tagName)) return;
      var src = String(a.currentSrc || a.src || ''), kind = /^blob:/.test(src) ? 'lokal' : (src ? 'Stream' : 'leer');
      var id = (/\/Audio\/([0-9a-f]{32})\//i.exec(src) || /\/Items\/([0-9a-f]{32})\//i.exec(src) || [])[1] || '';
      dlog('Audio-Fehler: Code ' + (a.error ? a.error.code : '?') + (a.error && a.error.message ? ' (' + String(a.error.message).slice(0, 60) + ')' : '') + ' | ' + kind + (id ? ' | Titel ' + id : '') + ' | networkState ' + a.networkState + ' readyState ' + a.readyState);
    }, true);
    document.addEventListener('freeze', function () { dlog('Seite eingefroren'); });
    document.addEventListener('resume', function () { dlog('Seite fortgesetzt'); });
  } catch (e) { /* ohne Protokoll */ }

  // WebSocket-Ereignisse ins Protokoll (nur Pfad, Zeitpunkt und Schliess-Code; keine Adresse, kein Schluessel): zeigt, warum die Fernsteuerung fehlt.
  // Der Ersatz wirkt auf ganz Jellyfin und ist deshalb nur bei eingeschaltetem Protokoll aktiv.
  var NativeWS = window.WebSocket, WrappedWS = null, wsLogOn = false;
  function wsNote(msg) { if (wsLogOn) dlog(msg); }
  function wsLog(on) {
    wsLogOn = !!on;
    try {
      if (!on) { if (WrappedWS && window.WebSocket === WrappedWS) window.WebSocket = NativeWS; return; }
      if (!NativeWS || window.WebSocket.__mlWrapped) return;
      NativeWS = window.WebSocket;
      WrappedWS = function (url, protocols) {
        var ws = protocols !== undefined ? new NativeWS(url, protocols) : new NativeWS(url);
        var path = '?';
        try { path = new URL(String(url), location.href).pathname; } catch (e) { path = '?'; }
        var t0 = Date.now();
        wsNote('WebSocket neu: ' + path);
        ws.addEventListener('open', function () { wsNote('WebSocket offen: ' + path); });
        ws.addEventListener('error', function () { wsNote('WebSocket Fehler: ' + path + ' nach ' + Math.round((Date.now() - t0) / 1000) + ' s'); });
        ws.addEventListener('close', function (e) { wsNote('WebSocket zu: ' + path + ' Code ' + (e && e.code) + (e && e.reason ? ' (' + String(e.reason).slice(0, 40) + ')' : '') + ' nach ' + Math.round((Date.now() - t0) / 1000) + ' s'); });
        return ws;
      };
      WrappedWS.prototype = NativeWS.prototype;
      ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) { try { WrappedWS[k] = NativeWS[k]; } catch (e) { /* nur lesbare Konstante */ } });
      WrappedWS.__mlWrapped = true;
      window.WebSocket = WrappedWS;
    } catch (e) { dlog('WebSocket-Protokoll nicht moeglich: ' + (e && e.message)); }
  }
  wsLog(safeStore('ml.log.on') !== '0');

  // Stopp von einem anderen Geraet merken (sonst wuerde die Luecken-Rettung den Titel neu starten). Haengt an der Verteilung des
  // Jellyfin-Clients: 12 bietet apiClient.subscribe, 10.11 das Ereignis "message" (Jellyfins Events legt die Liste in _callbacks an).
  function onPlaystate(msg) {
    if (!msg || !msg.Data || !window.MusicLook) return;
    if (msg.Data.Command === 'Stop') window.MusicLook.remoteStopAt = Date.now();
    var app = window.MusicLook.app;
    if (app && app.playstate) { try { app.playstate(msg.Data); } catch (e) { dlog('Fernbefehl: ' + (e && e.message)); } }
  }
  function watchRemoteStop() {
    var c = client();
    if (!c) return;
    try {
      if (!c.__mlSub && typeof c.subscribe === 'function') { c.subscribe(['Playstate'], onPlaystate); c.__mlSub = true; }
      if (!c.__mlMsg) {
        c._callbacks = c._callbacks || {};
        (c._callbacks.message = c._callbacks.message || []).push(function (e, msg) { if (msg && msg.MessageType === 'Playstate') onPlaystate(msg); });
        c.__mlMsg = true;
      }
    } catch (e) { dlog('Stopp-Erkennung nicht moeglich: ' + (e && e.message)); }
  }

  function scriptVersion() {
    var sc = document.querySelector('script[src*="MusicLook/client.js"]');
    var m = sc && /[?&]v=([^&]+)/.exec(sc.src);
    return m ? decodeURIComponent(m[1]) : '?';
  }
  function insets() {
    try {
      var d = el('div'); d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
      document.body.appendChild(d);
      var cs = getComputedStyle(d), r = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].join('/');
      document.body.removeChild(d);
      return r;
    } catch (e) { return '?'; }
  }
  function rectOf(sel) {
    var n = document.querySelector(sel);
    if (!n) return 'fehlt';
    var r = n.getBoundingClientRect(), cs = getComputedStyle(n);
    return Math.round(r.width) + 'x' + Math.round(r.height) + ' @' + Math.round(r.left) + ',' + Math.round(r.top) + (n.hidden || cs.display === 'none' || cs.visibility === 'hidden' ? ' (versteckt)' : '');
  }
  function ping(url) {
    var t = Date.now();
    return new Promise(function (resolve) {
      var done = false, to = setTimeout(function () { if (!done) { done = true; resolve('>6000 ms'); } }, 6000);
      fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + '_=' + Date.now(), { cache: 'no-store', credentials: 'omit' }).then(function (r) {
        if (!done) { done = true; clearTimeout(to); resolve((Date.now() - t) + ' ms (HTTP ' + r.status + ')'); }
      }, function () { if (!done) { done = true; clearTimeout(to); resolve('Fehler'); } });
    });
  }
  function diagReport() {
    var c = client(), L = [];
    function add(x) { L.push(x); }
    add('Music Look Diagnose  ' + new Date().toISOString());
    add('Plugin: client ' + scriptVersion() + ' | App-Skript: ' + (api.app ? 'geladen' : 'NICHT geladen') + ' | Musik-Seite: ' + (musicOn ? 'ja' : 'nein') + ' | Route: ' + routeInfo.kind);
    add('Seite: ' + location.protocol + ' secure=' + window.isSecureContext + ' | online=' + navigator.onLine + (navigator.connection ? ' | Netz=' + (navigator.connection.effectiveType || '?') + ' ' + (navigator.connection.downlink || '?') + 'Mbit' : ''));
    add('Browser: ' + navigator.userAgent);
    var vv = window.visualViewport;
    add('Anzeige: innen ' + window.innerWidth + 'x' + window.innerHeight + ' | visual ' + (vv ? Math.round(vv.width) + 'x' + Math.round(vv.height) : '?') + ' | Bildschirm ' + screen.width + 'x' + screen.height + ' (verfuegbar ' + screen.availWidth + 'x' + screen.availHeight + ') | Faktor ' + window.devicePixelRatio + ' | Rand(oben/rechts/unten/links) ' + insets());
    add('Layout: Body "' + document.body.className.slice(0, 120) + '" | App ' + rectOf('#ml-app') + ' | Navigation ' + rectOf('.ml-nav') + ' | Mini ' + rectOf('.ml-mini') + ' | Jellyfin-Leiste ' + rectOf('.nowPlayingBar'));
    var sheets = qsa('link[rel=stylesheet]').map(function (l) { return String(l.href).replace(/^https?:\/\/[^/]+/, '').split('?')[0]; });
    add('Stylesheets: ' + sheets.join(', ').slice(0, 400));
    try {
      var res = (performance.getEntriesByType('resource') || []).filter(function (r) { return /MusicLook\//.test(r.name); }).slice(-8);
      add('Ladezeiten: ' + (res.length ? res.map(function (r) { return r.name.split('?')[0].split('/').slice(-1)[0] + ' ' + Math.round(r.duration) + ' ms ' + (r.transferSize ? Math.round(r.transferSize / 1024) + ' KB' : '') + (r.responseStatus ? ' HTTP ' + r.responseStatus : ''); }).join(' | ') : 'keine Daten'));
    } catch (e) { add('Ladezeiten: ?'); }
    if (!c) { add('ApiClient: FEHLT'); return Promise.resolve(L.concat(['', 'Protokoll:'], dlogBuf).join('\n')); }
    var here = '';
    try { here = c.deviceId(); } catch (e) { here = ''; }
    add('Client: ' + (c.appName ? c.appName() : '?') + ' ' + (c.appVersion ? c.appVersion() : '?') + ' | Geraet "' + (c.deviceName ? c.deviceName() : '?') + '" Kennung ' + String(here).slice(0, 8) + '… | Kennung-Laenge ' + String(here).length + ' | angemeldet ' + (uid() ? 'ja' : 'NEIN'));
    return Promise.all([
      ping(c.getUrl('System/Info/Public')), ping(c.getUrl('System/Info/Public')), ping(c.getUrl('System/Info/Public')),
      call('GET', 'Sessions', { ControllableByUserId: uid() }).then(function (r) { return r || []; }, function (e) { return 'Fehler ' + (e && e.status); }),
      Promise.resolve(api.app && api.app.diagExtra ? api.app.diagExtra() : [])
    ]).then(function (r) {
      add('Server-Antwortzeit (3 Anfragen): ' + r[0] + ' | ' + r[1] + ' | ' + r[2]);
      if (typeof r[3] === 'string') add('Sitzungen: ' + r[3]);
      else {
        var me = nid(uid());
        var own = r[3].filter(function (x) { return nid(x.UserId) === me; });
        add('Sitzungen des Kontos (' + own.length + '):');
        own.forEach(function (x) {
          var np = x.NowPlayingItem;
          add('  ' + (x.DeviceId === here ? '[DIESES GERAET] ' : '') + (x.DeviceName || '?') + ' / ' + (x.Client || '?') + ' ' + (x.ApplicationVersion || '') + ' | Fernsteuerung ' + x.SupportsRemoteControl + ' | spielbar ' + ((x.PlayableMediaTypes || []).join('+') || '?') + ' | aktiv vor ' + (x.LastActivityDate ? Math.round((Date.now() - Date.parse(x.LastActivityDate)) / 1000) + ' s' : '?') + ' | ' + (np ? 'spielt ' + (np.MediaType || '?') + ': ' + String(np.Name || '').slice(0, 40) + (x.PlayState && x.PlayState.IsPaused ? ' (Pause)' : '') : 'spielt nichts'));
        });
        if (!own.some(function (x) { return x.DeviceId === here; })) add('  ACHTUNG: keine Sitzung fuer dieses Geraet gefunden (Abspielen kann nicht funktionieren)');
      }
      (r[4] || []).forEach(function (x) { add(x); });
      add('');
      add('Protokoll (' + dlogBuf.length + '):');
      dlogBuf.forEach(function (x) { add(x); });
      return L.join('\n');
    });
  }
  function copyPlain(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = el('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
      document.body.appendChild(ta); ta.select();
      try { if (document.execCommand('copy')) resolve(); else reject(new Error('copy')); } catch (e) { reject(e); }
      if (ta.parentNode) ta.parentNode.removeChild(ta);
    });
  }
  function showDiag() {
    var ui = openSheet(T('diagTitle'));
    var pre = el('pre', 'ml-diag', T('diagBusy'));
    ui.sheet.appendChild(pre);
    var row = el('div', 'ml-diag-row');
    var copy = button('ml-pill ml-primary', T('diagCopy')), again = button('ml-pill', T('diagRefresh'));
    row.appendChild(copy); row.appendChild(again);
    ui.sheet.appendChild(row);
    var last = '';
    function run() {
      pre.textContent = T('diagBusy');
      diagReport().then(function (txt) { last = txt; pre.textContent = txt; }, function (e) { last = 'Fehler: ' + e; pre.textContent = last; });
    }
    copy.addEventListener('click', function () { copyPlain(last || pre.textContent).then(function () { toast(T('diagCopied')); }, function () { try { var rg = document.createRange(); rg.selectNodeContents(pre); var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(rg); } catch (e) { /* ignorieren */ } }); });
    again.addEventListener('click', run);
    run();
    return ui;
  }
  var offerShown = false;
  function offerDiag() {
    if (offerShown || !document.body) return;
    offerShown = true;
    var b = el('div', 'ml-offer');
    b.appendChild(el('span', null, T('diagOffer')));
    var go = button('ml-pill ml-primary', T('diagTitle'));
    go.addEventListener('click', function () { if (b.parentNode) b.parentNode.removeChild(b); showDiag(); });
    var x = button('ml-pill', '×');
    x.addEventListener('click', function () { if (b.parentNode) b.parentNode.removeChild(b); });
    b.appendChild(go); b.appendChild(x);
    document.body.appendChild(b);
  }

  // Das App-Skript (musiclookapp.js) wird mit der Seite geladen. Kommt es nicht an (Verbindung kurz weg, Server ausgelastet), bleibt sonst das alte Layout
  // oder eine halbe Ansicht stehen: darum wird es nach Verzoegerung erneut angefordert (mehrfaches Laden schadet nicht, die App startet nur einmal).
  var appTries = 0;
  function watchApp() {
    function chk() {
      if (api.app) return;
      if (document.hidden || navigator.onLine === false) { setTimeout(chk, 4000); return; }
      if (appTries >= 4) { dlog('App-Skript nach ' + appTries + ' Versuchen nicht geladen'); offerDiag(); return; }
      var base = document.querySelector('script[src*="MusicLook/client.js"]');
      if (!base) { if (appTries++ < 40) setTimeout(chk, 4000); return; }
      appTries++;
      var src = base.src.replace(/client\.js/, 'app.js');
      src += (src.indexOf('?') >= 0 ? '&' : '?') + 'r=' + appTries + '-' + Date.now();
      dlog('App-Skript fehlt, Versuch ' + appTries);
      var sc = document.createElement('script');
      sc.src = src;
      sc.onerror = function () { dlog('App-Skript Versuch ' + appTries + ' fehlgeschlagen'); };
      sc.onload = function () { dlog('App-Skript Versuch geladen, App ' + (api.app ? 'bereit' : 'nicht bereit')); };
      document.body.appendChild(sc);
      setTimeout(chk, 9000);
    }
    setTimeout(chk, 8000);
  }

  /* ---------- Zeitgeber ruhen, solange die Seite verborgen ist und nichts laeuft ---------- */
  var sleepers = [], busyChecks = [], wakers = [], dozers = [], asleep = false, restTimer = null;
  function idle() {
    if (!document.hidden || jam.code) return false;
    if (qsa('audio, video').some(function (m) { return !m.paused && !m.ended; })) return false;
    return !busyChecks.some(function (f) { return f(); });
  }
  function every(fn, ms) {
    var s = { fn: fn, ms: ms, id: asleep ? null : setInterval(fn, ms) };
    sleepers.push(s);
    return s;
  }
  function stopEvery(s) {
    if (!s) return;
    clearInterval(s.id);
    var i = sleepers.indexOf(s);
    if (i >= 0) sleepers.splice(i, 1);
  }
  function wake() {
    if (!asleep) return;
    asleep = false;
    sleepers.forEach(function (s) { s.id = setInterval(s.fn, s.ms); });
    wakers.forEach(function (f) { try { f(); } catch (e) { dlog('Fehler beim Aufwachen: ' + (e && e.message)); } });
  }
  // Ruhe erst nach einer Schonzeit: beim Titelwechsel ist kurz nichts zu hoeren, und eine Pause soll noch gemerkt werden.
  function syncTimers() {
    clearTimeout(restTimer); restTimer = null;
    if (!idle()) { wake(); return; }
    if (asleep) return;
    restTimer = setTimeout(function () {
      if (!idle()) { syncTimers(); return; }
      asleep = true;
      sleepers.forEach(function (s) { clearInterval(s.id); s.id = null; });
      dozers.forEach(function (f) { f(); });   // geplante Einzel-Abrufe verwerfen
    }, limits.rest);
  }
  document.addEventListener('visibilitychange', syncTimers);
  ['play', 'playing', 'pause', 'ended'].forEach(function (ev) { document.addEventListener(ev, syncTimers, true); });

  /* ---------- Notbremse: faellt die Ansicht aus, bleibt Jellyfin benutzbar ---------- */
  var viewTimer = null, viewKey = '', noteShown = false, appRan = false;   // appRan: app.js ist ausgefuehrt oder nicht ladbar
  (function () {
    var tag = document.querySelector('script[src*="MusicLook/app.js"]'), ran = function () { appRan = true; };
    if (tag) { tag.addEventListener('load', ran); tag.addEventListener('error', ran); } else ran();
  })();
  // Nach dem Oeffnen einer Musik-Seite muss die Ansicht innerhalb von 6 s stehen.
  function watchView(route) {
    if (!route || route.kind === 'none') { clearTimeout(viewTimer); viewKey = ''; return; }
    if (viewKey === contextKey()) return;
    viewKey = contextKey();
    clearTimeout(viewTimer);
    var since = Date.now();
    viewTimer = setTimeout(function check() {
      if (!api.app && !appRan && Date.now() - since < limits.cloak - 1000) { viewTimer = setTimeout(check, 1000); return; }   // app.js laedt noch
      if (document.hidden) { viewTimer = setTimeout(check, limits.start); return; }
      if (config.spotifyHome === false || (api.app && api.app.healthy && api.app.healthy())) return;
      classicFallback('Ansicht nicht innerhalb von 6 s gestartet');
    }, limits.start);
  }
  function classicFallback(why) {
    dlog('Klassische Ansicht: ' + why);
    try { window.sessionStorage.setItem('ml.classic', '1'); } catch (e) { /* gilt dann nur bis zum Neuladen */ }
    try { if (api.app && api.app.classic) api.app.classic(true); } catch (e) { dlog('Umschalten: ' + (e && e.message)); }
    ['ml-app-on', 'ml-app-wide', 'ml-mini-on', 'ml-full-on'].forEach(function (c) { document.body.classList.remove(c); });
    var root = document.getElementById('ml-app');
    if (root) root.hidden = true;
    uncloak();
    if (noteShown) return;
    noteShown = offerShown = true;
    qsa('.ml-offer').forEach(function (n) { n.remove(); });
    var b = el('div', 'ml-offer');
    b.appendChild(el('span', null, T('classicNote')));
    var again = button('ml-pill ml-primary', T('classicRetry')), diag = button('ml-pill', T('diagTitle')), x = button('ml-pill', '×');
    again.addEventListener('click', function () {
      try { window.sessionStorage.removeItem('ml.classic'); } catch (e) { /* ohne Speicher nichts zu entfernen */ }
      location.reload();
    });
    diag.addEventListener('click', function () { b.remove(); showDiag(); });
    x.addEventListener('click', function () { b.remove(); });
    b.appendChild(again); b.appendChild(diag); b.appendChild(x);
    document.body.appendChild(b);
  }

  decorate = timed('decorate', 'musiclook.js', decorate);

  /* ---------- Schnittstelle fuer musiclookapp.js ---------- */
  var api = {
    version: 2,
    app: null,
    ID_RE: ID_RE,
    call: call, authHeaders: authHeaders, el: el, setTitle: setTitle, button: button, toast: toast, chunk: chunk, qsa: qsa, safeStore: safeStore,
    uid: uid, nid: nid, client: client, hashParts: hashParts, resolveItem: resolveItem, T: T,
    openSheet: openSheet, fitViewport: fitViewport, rowButton: rowButton, openShareSheet: openShareSheet, openJamSheet: openJamSheet,
    config: function () { return config; }, whenConfig: whenConfig, setLang: function (l) { LANG = l === 'de' ? 'de' : 'en'; },
    route: function () { return routeInfo; },
    isMusic: function () { return musicOn; },
    jamAddIds: jamAddIds, mySession: mySession, pickSession: pickSession,
    jamState: function () { return { code: jam.code, state: jam.state }; },
    jamLive: live, jamRuns: jamRuns, jamIsPlayer: isPlayer, jamNext: advanceNow, jamPrev: backNow, jamSeek: seekJam, jamPlay: playInJam, jamDevices: devicesOfJam, jamChoose: chooseDevice,
    jamCan: function () { return config.jamEnabled && (!!jam.code || config.jamCreate !== false); }, jamUpcoming: upcoming, jamPause: setPaused, avatarEl: avatarEl,
    refresh: function () { updateContext(); },
    forceMusic: function (on) { musicOn = null; setMusic(!!on); },
    uncloak: uncloak,
    perf: perf, timed: timed, background: background, tracked: tracked,
    limits: limits, every: every, stopEvery: stopEvery, syncTimers: syncTimers, busy: function (fn) { busyChecks.push(fn); }, onWake: function (fn) { wakers.push(fn); }, onSleep: function (fn) { dozers.push(fn); },
    asleep: function () { return asleep; }, wsLog: wsLog, classicFallback: classicFallback,
    dlog: dlog, dlogSink: dlogSink, dlogClean: dlogClean, copyPlain: copyPlain, idTag: idTag, showDiag: showDiag, diagReport: diagReport, scriptVersion: scriptVersion
  };
  window.MusicLook = api;
  loadKnownMusic();

  /* ---------- Start ---------- */
  var scheduled = false;
  function scheduleDecorate() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(function () {
      scheduled = false;
      // ApiClient/Anmeldung koennen erst nach dem Laden dieses Scripts bereitstehen
      if (contextKey() !== lastKey) updateContext(); else decorate();
      if (api.app && typeof api.app.layout === 'function') { try { api.app.layout(); } catch (e) { /* ignorieren */ } }
    }, 200);
  }

  function init() {
    window.addEventListener('hashchange', updateContext);
    window.addEventListener('popstate', updateContext);
    document.addEventListener('viewshow', updateContext);
    new MutationObserver(background('Seiten-Beobachter (body)', 0, function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        // Klassenaenderungen nur im Reiter-Menue beachten (dort wechselt die Auswahl), alles andere nur bei neuen Knoten.
        if (m.type === 'childList' || (m.target && m.target.closest && m.target.closest('#library-view-menu'))) { scheduleDecorate(); return; }
      }
    })).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-selected'] });
    updateContext();
    // Waechter: prueft regelmaessig und nach Rueckkehr in den Tab, ob die Seite noch zur Ansicht passt, und baut sie sonst neu auf.
    function guard() {
      try {
        if (!client() || !uid()) return;
        if (contextKey() !== lastKey && lastKey !== null) { updateContext(); return; }
        if (lastKey === null || (isLibraryRoute() && routeInfo.kind === 'none')) { updateContext(); return; }
        if (api.app && typeof api.app.ensure === 'function') api.app.ensure();
      } catch (e) { /* naechster Durchlauf */ }
    }
    every(background('Waechter', 2000, function () { if (!document.hidden) { watchRemoteStop(); guard(); } }), 2000);
    ['visibilitychange', 'focus', 'pageshow', 'online', 'resume'].forEach(function (ev) {
      (ev === 'visibilitychange' ? document : window).addEventListener(ev, function () { setTimeout(guard, 150); });
    });
    api.guard = guard;
  }

  captureInvite();
  window.addEventListener('hashchange', captureInvite);
  if (cloaked()) cloak();   // ab hier wacht der Kern ueber die Abdeckung aus dem Kopf der Seite
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);
  watchApp();
  if (/[?&]mldiag=1/.test(location.hash)) setTimeout(function () { try { showDiag(); } catch (e) { /* ignorieren */ } }, 2500);
})();
