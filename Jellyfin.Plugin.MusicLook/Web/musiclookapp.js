/* Music Look - App-Ansicht (Spotify-Stil) fuer Musikbibliotheken.
   Baut auf musiclook.js (window.MusicLook) auf. Nutzt nur die Jellyfin-REST-API und die Plugin-Endpunkte unter
   /MusicLook; es werden keine Token oder Daten nach aussen gesendet. Icons: Material Design Icons (Apache-2.0). */
(function () {
  'use strict';
  var ML = window.MusicLook;
  if (!ML || ML.app || (ML.version || 0) < 2) return;

  var rawCall = ML.call, timed = ML.timed, background = ML.background, tracked = ML.tracked, el = ML.el, btn = ML.button, toast = ML.toast, uid = ML.uid, nid = ML.nid, ID_RE = ML.ID_RE;

  // Anmeldung im Kopf der Anfrage statt als ApiKey in der Adresse (Adressen landen in Server-Protokollen); Format wie Jellyfins ApiClient
  function authHeaders(c, headers) {
    var h = headers || {};
    if (c.setRequestHeaders) c.setRequestHeaders(h); else h.Authorization = 'MediaBrowser Token="' + c.accessToken() + '"';
    return h;
  }
  // Senden beim Schliessen der Seite (statt sendBeacon, das keinen Kopf kennt). false: nicht angenommen (ueber 64 KiB oder zu alter
  // Browser); sonst ein Versprechen, failed() laeuft, wenn der Versand doch scheitert.
  function sendOnExit(c, url, body, failed) {
    if (!window.fetch || new Blob([body]).size > 65536) return false;
    return window.fetch(url, { method: 'POST', keepalive: true, headers: authHeaders(c, { 'Content-Type': 'application/json' }), body: body }).then(null, failed || function () { });
  }

  // Songtext aus der Jellyfin-Antwort (Audio/{id}/Lyrics): { lines: [{ t (Sekunden oder null), text }], synced } oder null.
  // "Zeitgenau" richtet sich nach den Zeitmarken der Zeilen. Das Feld Metadata.IsSynced ist bei Jellyfin optional und fehlt je nach Version
  // auch bei einer .lrc-Datei; nur ein ausdrückliches "false" gilt als reiner Text. Reiner Text hat keine Zeitmarken (oder lauter gleiche).
  function lyricsFrom(r) {
    var lines = ((r && r.Lyrics) || []).map(function (l) { return { t: l && l.Start != null ? l.Start / 1e7 : null, text: String(l && l.Text != null ? l.Text : '') }; });
    if (!lines.some(function (l) { return l.text.trim(); })) return null;
    return lyricsFix({ lines: lines, synced: false }, r && r.Metadata ? r.Metadata.IsSynced : undefined);
  }
  function lyricsFix(ly, flag) {
    if (!ly || !ly.lines) return ly;
    var seen = {}, distinct = 0, timed = 0, allTimed = true, sorted = true, last = -1;
    ly.lines.forEach(function (l) {
      if (l.t == null) { allTimed = false; return; }
      timed++;
      if (!seen[l.t]) { seen[l.t] = 1; distinct++; }
      if (l.t < last) sorted = false;
      last = l.t;
    });
    ly.synced = flag !== false && timed >= 2 && distinct >= 2;
    // Mehrere Zeitmarken pro Zeile in einer .lrc koennen die Reihenfolge durcheinanderbringen: nach Zeit ordnen
    if (ly.synced && allTimed && !sorted) {
      ly.lines = ly.lines.map(function (l, i) { return { l: l, i: i }; }).sort(function (a, b) { return a.l.t - b.l.t || a.i - b.i; }).map(function (x) { return x.l; });
    }
    return ly;
  }

  /* ---------- Verbindung zum Server ----------
     navigator.onLine reicht nicht: Ist ein VPN aktiv, aber ohne Internet, meldet der Browser "online", und Anfragen haengen.
     Darum wird der Server selbst geprueft (kleine Anfrage, kurz zwischengespeichert). Ausserdem gibt es einen Schalter "Offline-Modus". */
  var Net = (function () {
    var forced = false, down = false, fails = 0, probing = false, timer = 0, started = false, listeners = [];
    try { forced = window.localStorage.getItem('ml.offmode') === '1'; } catch (e) { forced = false; }
    function offline() { return forced || down || navigator.onLine === false; }
    function emit() {
      try { ML.dlog('Netz: ' + (offline() ? 'offline' : 'online') + (forced ? ' (Offline-Modus)' : '') + (down ? ' (Server nicht erreichbar)' : '')); } catch (e) { /* nur Protokoll */ }
      try { document.body.classList.toggle('ml-offline', offline()); } catch (e) { /* Seite noch nicht bereit */ }
      listeners.slice().forEach(function (f) { try { f(offline()); } catch (e) { /* Zuhoerer darf nichts blockieren */ } });
    }
    function probeUrl() {
      var c = ML.client();
      return c ? c.getUrl('System/Info/Public') : '';
    }
    function schedule(ms) { clearTimeout(timer); timer = setTimeout(background('Verbindung prüfen', 20000, probe), ms); }
    function result(ok) {
      probing = false;
      var was = offline();
      if (ok) { fails = 0; down = false; } else { fails++; if (fails >= 2) down = true; }
      if (was !== offline()) emit();
      schedule(ok ? 20000 : (down ? 6000 : 2500));
    }
    function probe() {
      if (probing) return;
      if (document.hidden) { if (!ML.asleep()) schedule(8000); return; }
      var url = probeUrl();
      if (!url || typeof fetch !== 'function') { schedule(url ? 20000 : 3000); return; }
      probing = true;
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var to = setTimeout(function () { if (ctrl) ctrl.abort(); result(false); }, 4500);
      var done = false;
      function fin(ok) { if (done) return; done = true; clearTimeout(to); result(ok); }
      tracked('GET', url, fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + '_=' + Date.now(), { cache: 'no-store', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined }))
        .then(function (r) { fin(!!r); }, function () { fin(false); });
    }
    function start() {
      if (started) return;
      started = true;
      ML.onWake(probe);
      window.addEventListener('online', function () { fails = 0; probe(); emit(); });
      window.addEventListener('offline', function () { emit(); probe(); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) probe(); });
      emit();
      probe();
    }
    return {
      start: start, offline: offline, probeNow: function () { fails = Math.max(fails, 1); probe(); },
      // Schnelle Einzelpruefung (z. B. vor dem Spulen): true = Server antwortet innerhalb von ms. Bei Misserfolg gilt die Pruefung als fehlgeschlagen.
      quick: function (ms) {
        if (offline()) return Promise.resolve(false);
        return new Promise(function (resolve) {
          var url = probeUrl();
          if (!url || typeof fetch !== 'function') { resolve(true); return; }
          var ctrl = typeof AbortController === 'function' ? new AbortController() : null, done = false;
          function fin(ok) {
            if (done) return; done = true; clearTimeout(to);
            if (!ok) { fails = Math.max(fails, 1); probe(); }
            resolve(ok);
          }
          var to = setTimeout(function () { if (ctrl) ctrl.abort(); fin(false); }, ms || 1500);
          fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + '_=' + Date.now(), { cache: 'no-store', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
            .then(function (r) { fin(!!r); }, function () { fin(false); });
        });
      },
      // Eine fehlgeschlagene Anfrage ohne HTTP-Antwort: Server vermutlich nicht erreichbar -> bald pruefen.
      suspect: function () { if (!down && !probing) schedule(300); },
      forced: function () { return forced; },
      setForced: function (on) {
        forced = !!on;
        try { window.localStorage.setItem('ml.offmode', forced ? '1' : '0'); } catch (e) { /* nur fuer diese Sitzung */ }
        emit();
        if (!forced) { fails = 0; probe(); }
      },
      onChange: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; }
    };
  })();
  function offlineError() { var e = new Error('offline'); e.offline = true; return e; }
  function mySession() { return Net.offline() ? Promise.reject(offlineError()) : ML.mySession(); }
  // Anfragen an den Server: ohne Verbindung sofort abgelehnt (statt minutenlang zu haengen); ein Netzfehler loest eine Pruefung aus.
  function call() {
    if (Net.offline()) return Promise.reject(offlineError());
    return rawCall.apply(null, arguments).then(null, function (err) {
      if (err && typeof err.status !== 'number' && !(err.response && err.response.status)) Net.suspect();
      throw err;
    });
  }
  var NAV_LANG = String(navigator.language || 'en').toLowerCase().indexOf('de') === 0 ? 'de' : 'en';
  var LANG = NAV_LANG;

  /* ---------- Einstellungen (Version 3.2) ----------
     ALLE Einstellungen stehen in dieser Tabelle; die Seite "Einstellungen" und die Vorgaben im Dashboard entstehen daraus.
     Es gewinnt: Sperre des Administrators, dann dieses Geraet, dann das Benutzerkonto (auf dem Server), dann die Vorgabe
     des Administrators, dann die Vorgabe hier. Die Vorgabe ist immer das bisherige Verhalten. Ungueltiges faellt zurueck. */
  var Cfg = (function () {
    var GROUPS = [['look', 'Aussehen', 'Appearance'], ['home', 'Startseite', 'Home'], ['nav', 'Navigation', 'Navigation'], ['lists', 'Listen', 'Lists'],
      ['player', 'Player', 'Player'], ['play', 'Wiedergabe', 'Playback'], ['lyrics', 'Songtexte', 'Lyrics'], ['books', 'Hörbücher und Podcasts', 'Audiobooks and podcasts'],
      ['offline', 'Downloads', 'Downloads'], ['jam', 'Jam', 'Jam'], ['privacy', 'Datenschutz', 'Privacy'], ['extra', 'Erweitert', 'Advanced']];
    var SIZE = [['small', 'Klein', 'Small'], ['normal', 'Normal', 'Normal'], ['large', 'Groß', 'Large']];
    var SPEED = [['0.5', '0,5×', '0.5×'], ['0.75', '0,75×', '0.75×'], ['1', '1×', '1×'], ['1.25', '1,25×', '1.25×'], ['1.5', '1,5×', '1.5×'], ['2', '2×', '2×']];
    var SEEK = [['5', '5 s', '5 s'], ['10', '10 s', '10 s'], ['15', '15 s', '15 s'], ['30', '30 s', '30 s'], ['60', '60 s', '60 s']];
    var ROWS = [['quick', 'Schnellzugriff', 'Quick access'], ['played', 'Zuletzt gespielt', 'Recently played'], ['today', 'Empfehlungen', 'Recommendations'],
      ['user', 'Deine Mixe', 'Your mixes'], ['stations', 'Sender', 'Stations'], ['top', 'Top-Mixtapes', 'Top mixes'], ['likedAlbums', 'Alben mit Lieblingssongs', 'Albums with liked songs'],
      ['mine', 'Deine Playlists', 'Your playlists'], ['shared', 'Mit dir geteilt', 'Shared with you'], ['discover', 'Entdecken', 'Discover'], ['added', 'Zuletzt hinzugefügt', 'Recently added'], ['media', 'Podcasts und Hörbücher', 'Podcasts and audiobooks']];
    var MENU = [['smarts', 'Intelligente Playlists', 'Smart playlists'], ['genres', 'Genres', 'Genres'], ['stats', 'Statistik', 'Statistics'], ['aliases', 'Such-Aliasse', 'Search aliases'],
      ['spotify', 'Spotify-Import', 'Spotify import'], ['jam', 'Jam', 'Jam'], ['offline', 'Downloads und Offline', 'Downloads and offline'], ['sleep', 'Einschlaf-Timer', 'Sleep timer'], ['eq', 'Equalizer', 'Equalizer']];
    var BUTTONS = [['shuffle', 'Zufall', 'Shuffle'], ['repeat', 'Wiederholen', 'Repeat'], ['fav', 'Herz', 'Like'], ['devices', 'Geräte', 'Devices'], ['share', 'Teilen', 'Share'], ['queue', 'Warteschlange', 'Queue'], ['lyrics', 'Songtext', 'Lyrics'], ['speed', 'Geschwindigkeit', 'Speed']];
    function on(v) { return v !== '0'; }
    // [Schluessel, Gruppe, Art, Vorgabe, Deutsch, Englisch, Zusaetze]
    var TABLE = [
      ['accent', 'look', 'color', '', 'Akzentfarbe', 'Accent colour', { hd: 'Leer: Farbe aus dem Dashboard', he: 'Empty: colour from the dashboard' }],
      ['coverColors', 'look', 'bool', true, 'Farbe aus dem Cover', 'Colour from the cover'],
      ['fontSize', 'look', 'choice', 'normal', 'Schriftgröße', 'Font size', { o: SIZE, dev: 1 }],
      ['density', 'look', 'choice', 'normal', 'Abstände', 'Spacing', { o: [['compact', 'Kompakt', 'Compact'], ['normal', 'Normal', 'Normal'], ['large', 'Groß', 'Large']], dev: 1 }],
      ['radius', 'look', 'choice', 'normal', 'Ecken', 'Corners', { o: [['square', 'Eckig', 'Square'], ['normal', 'Normal', 'Normal'], ['round', 'Rund', 'Round']] }],
      ['tileSize', 'look', 'choice', 'normal', 'Kachelgröße', 'Tile size', { o: SIZE, dev: 1 }],
      ['animations', 'look', 'bool', true, 'Animationen', 'Animations', { dev: 1 }],
      ['background', 'look', 'choice', 'color', 'Hintergrund', 'Background', { o: [['color', 'Mit Farbverlauf', 'Gradient'], ['black', 'Schwarz', 'Black']] }],
      ['language', 'look', 'choice', 'auto', 'Sprache', 'Language', { o: [['auto', 'Wie der Browser', 'Like the browser'], ['de', 'Deutsch', 'Deutsch'], ['en', 'English', 'English']], dev: 1, hd: 'Manche Beschriftungen erst nach dem Neuladen', he: 'Some labels only after a reload' }],
      ['homeRows', 'home', 'order', ROWS.map(function (r) { return r[0]; }).join(','), 'Reihen und Reihenfolge', 'Rows and order', { o: ROWS }],
      ['homeCount', 'home', 'choice', '0', 'Einträge je Reihe', 'Entries per row', { o: [['0', 'Standard', 'Default'], ['6', '6', '6'], ['10', '10', '10'], ['15', '15', '15'], ['20', '20', '20']] }],
      ['startView', 'nav', 'choice', 'home', 'Startansicht', 'Start view', { o: [['home', 'Start', 'Home'], ['search', 'Suche', 'Search'], ['library', 'Bibliothek', 'Library']] }],
      ['hideMenu', 'nav', 'set', '', 'Sichtbare Menüpunkte', 'Visible menu entries', { o: MENU }],
      ['barTap', 'nav', 'choice', 'open', 'Antippen der unteren Leiste', 'Tapping the bottom player bar', { o: [['open', 'Nur öffnen', 'Open only'], ['play', 'Öffnen und abspielen', 'Open and play']] }],
      ['previewButton', 'lists', 'bool', false, '„Reinhören“ auf Künstlerseiten', '"Preview" on artist pages'],
      ['rowCovers', 'lists', 'bool', true, 'Albumcover in Titelzeilen', 'Album covers in track rows'],
      ['colAlbum', 'lists', 'bool', true, 'Spalte Album (Computer)', 'Album column (desktop)'],
      ['colDuration', 'lists', 'bool', true, 'Spalte Dauer (Computer)', 'Duration column (desktop)'],
      ['libView', 'lists', 'choice', 'list', 'Ansicht der Bibliothek', 'Library view', { o: [['compact', 'Kompakt', 'Compact'], ['list', 'Liste', 'List'], ['grid-s', 'Kleines Raster', 'Small grid'], ['grid-l', 'Großes Raster', 'Large grid']], dev: 1, old: 'ml.libview' }],
      ['albumSort', 'lists', 'choice', 'auto', 'Sortierung der Alben eines Künstlers', 'Sorting of an artist’s albums', { o: [['auto', 'Automatisch', 'Automatic'], ['num', 'Nummer', 'Number'], ['new', 'Neueste zuerst', 'Newest first'], ['old', 'Älteste zuerst', 'Oldest first'], ['az', 'A–Z', 'A–Z']], dev: 1, old: 'ml.albsort' }],
      ['hideButtons', 'player', 'set', '', 'Sichtbare Knöpfe', 'Visible buttons', { o: BUTTONS }],
      ['rightPanel', 'player', 'bool', true, 'Rechte Spalte (Computer)', 'Right column (desktop)', { dev: 1, old: 'ml.np', conv: on }],
      ['swipe', 'player', 'bool', true, 'Wischen zum Weiterschalten', 'Swipe to skip', { dev: 1 }],
      ['seekStep', 'player', 'choice', '10', 'Sprungweite beim Spulen', 'Seek step', { o: SEEK, hd: 'Sperrbildschirm und Medientasten', he: 'Lock screen and media keys' }],
      ['speed', 'player', 'choice', '1', 'Geschwindigkeit', 'Speed', { o: SPEED, dev: 1, old: 'ml.speed', conv: String }],
      ['autoplay', 'play', 'bool', true, 'Autoplay nach dem letzten Titel', 'Autoplay after the last track', { dev: 1, old: 'ml.autoplay', conv: on }],
      ['gapSkip', 'play', 'bool', true, 'Stille zwischen Titeln überspringen', 'Skip silence between tracks', { dev: 1, old: 'ml.gapskip', conv: on, hd: 'Lücken am Anfang und Ende eines Titels', he: 'Gaps at the start and end of a track' }],
      ['gapMin', 'play', 'choice', '0.5', 'Stille überspringen ab', 'Skip silence from', { o: [['0.5', '0,5 s', '0.5 s'], ['1', '1 s', '1 s'], ['2', '2 s', '2 s'], ['3', '3 s', '3 s'], ['5', '5 s', '5 s']] }],
      ['resume', 'play', 'bool', true, 'Stand für „Weiterhören“ speichern', 'Save the position for "Continue listening"'],
      ['sleepDefault', 'play', 'choice', '0', 'Einschlaf-Timer: Vorgabe', 'Sleep timer: default', { o: [['0', 'Keine', 'None'], ['15', '15 min', '15 min'], ['30', '30 min', '30 min'], ['45', '45 min', '45 min'], ['60', '60 min', '60 min']] }],
      ['lyricsSize', 'lyrics', 'choice', 'normal', 'Schriftgröße', 'Font size', { o: SIZE, dev: 1 }],
      ['lyricsAlign', 'lyrics', 'choice', 'left', 'Ausrichtung', 'Alignment', { o: [['left', 'Links', 'Left'], ['center', 'Mitte', 'Centre']] }],
      ['lyricsScroll', 'lyrics', 'bool', true, 'Automatisch mitscrollen', 'Scroll automatically'],
      ['lyricsHighlight', 'lyrics', 'bool', true, 'Aktuelle Zeile hervorheben', 'Highlight the current line'],
      ['bookSpeed', 'books', 'choice', '0', 'Geschwindigkeit', 'Speed', { o: [['0', 'Wie bei Musik', 'Same as music']].concat(SPEED) }],
      ['bookSeek', 'books', 'choice', '0', 'Sprungweite beim Spulen', 'Seek step', { o: [['0', 'Wie bei Musik', 'Same as music']].concat(SEEK) }],
      ['bookNoGap', 'books', 'bool', true, 'Sprechpausen nie überspringen', 'Never skip pauses in speech'],
      ['dlQuality', 'offline', 'choice', 'orig', 'Qualität', 'Quality', { o: [['orig', 'Original', 'Original'], ['mp3', 'MP3 (kleiner)', 'MP3 (smaller)']], dev: 1, old: 'ml.offq' }],
      ['dlLimit', 'offline', 'choice', '0', 'Speichergrenze', 'Storage limit', { o: [['0', 'Keine', 'None'], ['1', '1 GB', '1 GB'], ['2', '2 GB', '2 GB'], ['5', '5 GB', '5 GB'], ['10', '10 GB', '10 GB'], ['20', '20 GB', '20 GB']], dev: 1 }],
      ['dlCleanup', 'offline', 'bool', false, 'Bei voller Grenze die ältesten Einzeltitel entfernen', 'At the limit, remove the oldest single tracks', { dev: 1 }],
      ['jamAutoClose', 'jam', 'choice', '', 'Jam automatisch beenden', 'End Jam automatically', { o: [['', 'Wie vom Server vorgegeben', 'As set by the server'], ['1', 'Ja', 'Yes'], ['0', 'Nein', 'No']] }],
      ['jamMax', 'jam', 'choice', '0', 'Teilnehmer in deiner Jam', 'People in your Jam', { o: [['0', 'Wie vom Server vorgegeben', 'As set by the server'], ['2', '2', '2'], ['4', '4', '4'], ['6', '6', '6'], ['8', '8', '8'], ['12', '12', '12'], ['20', '20', '20']], hd: 'Nie mehr als der Administrator erlaubt', he: 'Never more than the administrator allows' }],
      ['jamAvatars', 'jam', 'bool', true, 'Profilbilder in der Jam', 'Profile pictures in the Jam'],
      ['autoStats', 'privacy', 'bool', true, 'Hörstatistik für automatische Playlists nutzen', 'Use listening statistics for automatic playlists', { dev: 1, old: 'ml.autostats', conv: on }]
    ];
    var list = TABLE.map(function (r) {
      var x = r[6] || {};
      return { k: r[0], g: r[1], type: r[2], def: r[3], de: r[4], en: r[5], o: x.o, dev: !!x.dev, old: x.old, conv: x.conv, hd: x.hd, he: x.he, local: !!x.local };
    });
    var byKey = {};
    list.forEach(function (e) { byKey[e.k] = e; });
    function has(e, v) { return e.o.some(function (o) { return o[0] === v; }); }
    // Prueft und vereinheitlicht einen Wert; undefined = ungueltig.
    function valid(e, v) {
      if (!e || v === undefined || v === null) return undefined;
      if (e.type === 'bool') return typeof v === 'boolean' ? v : undefined;
      if (typeof v !== 'string' || v.length > 500) return undefined;
      if (e.type === 'choice') return has(e, v) ? v : undefined;
      if (e.type === 'color') return v === '' || /^#[0-9a-fA-F]{6}$/.test(v) ? v : undefined;
      // set / order: bekannte Werte, jeder hoechstens einmal
      var seen = {};
      return v.split(',').filter(function (p) { if (!has(e, p) || seen[p]) return false; seen[p] = 1; return true; }).join(',');
    }
    function parse(text) { try { var o = JSON.parse(text); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
    function read(name) { try { return window.localStorage.getItem(name); } catch (e) { return null; } }
    function write(name, text) { try { window.localStorage.setItem(name, text); } catch (e) { /* nur fuer diese Sitzung */ } }
    var owner = null, user = {}, device = {}, listeners = [];
    // Laedt die beiden Ebenen des angemeldeten Kontos; beim ersten Mal werden bisherige Einstellungen dieses Geraets uebernommen.
    function sync() {
      var id = uid() || '';
      if (owner === id) return;
      owner = id;
      user = parse(read('ml.cfg.user.' + id));
      device = parse(read('ml.cfg.dev.' + id));
      if (!read('ml.cfg.moved.' + id)) {
        list.forEach(function (e) {
          var old = e.old ? read(e.old) : null;
          if (old === null || device[e.k] !== undefined) return;
          var v = valid(e, e.conv ? e.conv(old) : old);
          if (v !== undefined) device[e.k] = v;
        });
        write('ml.cfg.dev.' + id, JSON.stringify(device));
        write('ml.cfg.moved.' + id, '1');
      }
    }
    function adminDefault(k) { var c = ML.config().userDefaults; return c ? valid(byKey[k], c[k]) : undefined; }
    function locked(k) { var l = ML.config().lockedSettings; return !!l && l.indexOf(k) >= 0; }
    function fallback(k) { var a = adminDefault(k); return a === undefined ? byKey[k].def : a; }
    function get(k) {
      var e = byKey[k];
      if (!e) return undefined;
      sync();
      if (locked(k)) return fallback(k);
      var v = valid(e, device[k]);
      if (v === undefined && !e.local) v = valid(e, user[k]);
      return v === undefined ? fallback(k) : v;
    }
    var sendQueue = {}, sendTimer = 0;
    function send() {
      var values = sendQueue;
      sendQueue = {};
      call('POST', 'MusicLook/Settings', null, { values: values }).then(adopt, function () {
        // nicht angekommen: beim naechsten Aendern oder Laden noch einmal
        Object.keys(values).forEach(function (k) { if (!(k in sendQueue)) sendQueue[k] = values[k]; });
        write('ml.cfg.unsent.' + owner, JSON.stringify(sendQueue));
      });
    }
    function push(k, v) {
      sendQueue[k] = v;
      clearTimeout(sendTimer);
      sendTimer = setTimeout(send, 400);
    }
    // Stand vom Server uebernehmen (Konto-Ebene); noch nicht Gesendetes bleibt obenauf.
    function adopt(r) {
      if (!r || !r.values || (uid() || '') !== owner) return;
      var next = {};
      Object.keys(r.values).forEach(function (k) { next[k] = r.values[k]; });
      Object.keys(sendQueue).forEach(function (k) { if (sendQueue[k] === null) delete next[k]; else next[k] = sendQueue[k]; });
      var changed = JSON.stringify(next) !== JSON.stringify(user);
      user = next;
      write('ml.cfg.user.' + owner, JSON.stringify(user));
      write('ml.cfg.unsent.' + owner, '{}');
      if (changed) emit();
    }
    var loadedFor = '';
    function load() {
      sync();
      if (!owner || loadedFor === owner) return Promise.resolve();
      loadedFor = owner;
      var unsent = parse(read('ml.cfg.unsent.' + owner));
      Object.keys(unsent).forEach(function (k) { push(k, unsent[k]); });
      return call('GET', 'MusicLook/Settings').then(adopt, function () { loadedFor = ''; });
    }
    function emit(k) { listeners.forEach(function (f) { try { f(k); } catch (e) { ML.dlog('Einstellung ' + k + ': ' + (e && e.message)); } }); }
    function saveDevice() { write('ml.cfg.dev.' + owner, JSON.stringify(device)); }
    function set(k, v) {
      var e = byKey[k];
      if (!e) return false;
      sync();
      v = valid(e, v);
      if (v === undefined || locked(k)) return false;
      if (e.local || device[k] !== undefined) { device[k] = v; saveDevice(); }
      else { user[k] = v; write('ml.cfg.user.' + owner, JSON.stringify(user)); push(k, v); }
      emit(k);
      return true;
    }
    // "Nur auf diesem Geraet": der Wert bekommt hier eine eigene Ebene.
    function setOnDevice(k, onDevice) {
      var e = byKey[k];
      if (!e || !e.dev || locked(k)) return;
      sync();
      if (onDevice) device[k] = get(k); else delete device[k];
      saveDevice();
      emit(k);
    }
    function reset(k) {
      var e = byKey[k];
      if (!e || locked(k)) return;
      sync();
      if (device[k] !== undefined) { delete device[k]; saveDevice(); }
      if (user[k] !== undefined) { delete user[k]; write('ml.cfg.user.' + owner, JSON.stringify(user)); push(k, null); }
      emit(k);
    }
    function changed(k) { sync(); return !locked(k) && (device[k] !== undefined || user[k] !== undefined) && get(k) !== fallback(k); }
    function exportAll() {
      var values = {};
      list.forEach(function (e) { if (changed(e.k)) values[e.k] = get(e.k); });
      return JSON.stringify({ musiclook: 1, values: values }, null, 2);
    }
    // Liest eine gesicherte Datei: jeder Wert wird einzeln geprueft. Liefert die Zahl der uebernommenen Werte oder -1.
    function importAll(text) {
      var doc = parse(text);
      if (doc.musiclook !== 1 || !doc.values || typeof doc.values !== 'object') return -1;
      sync();
      list.forEach(function (e) { if (!e.local) reset(e.k); });
      var n = 0;
      Object.keys(doc.values).forEach(function (k) { if (byKey[k] && set(k, doc.values[k])) n++; });
      return n;
    }
    return {
      groups: GROUPS, table: list, byKey: function (k) { return byKey[k]; }, get: get, set: set, reset: reset, changed: changed, locked: locked, valid: function (k, v) { return valid(byKey[k], v); },
      onDevice: function (k) { sync(); return device[k] !== undefined; }, setOnDevice: setOnDevice, load: load, on: function (f) { listeners.push(f); }, exportAll: exportAll, importAll: importAll
    };
  })();
  ML.settings = Cfg;

  /* ---------- Texte ---------- */
  var STR = {
    de: {
      tabHome: 'Start', tabSearch: 'Suche', tabLibrary: 'Bibliothek',
      chipAll: 'Alle', chipMusic: 'Musik', chipPodcasts: 'Podcasts', chipAudiobooks: 'Hörbücher',
      greetMorning: 'Guten Morgen', greetDay: 'Guten Tag', greetEvening: 'Guten Abend',
      liked: 'Lieblingssongs', yourPlaylists: 'Deine Playlists', sharedPlaylists: 'Mit dir geteilt', recentlyPlayed: 'Zuletzt gespielt',
      recentlyAdded: 'Neu hinzugefügt', newPlaylist: 'Neue Playlist', latestEpisodes: 'Neueste Folgen', shows: 'Sendungen',
      audiobooksShelf: 'Hörbücher', loading: 'Lade …', loadFailed: 'Laden fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.', retry: 'Erneut versuchen', nothingYet: 'Hier ist noch nichts.',
      noPodcastLib: 'Keine Podcast-Bibliothek gefunden. Bibliotheken, deren Name „{0}“ enthält, erscheinen hier (einstellbar in den Plugin-Einstellungen).',
      noAudiobookLib: 'Keine Hörbuch-Bibliothek gefunden. Bibliotheken, deren Name „{0}“ enthält, erscheinen hier (einstellbar in den Plugin-Einstellungen).',
      noPlaylistsYet: 'Du hast noch keine Playlists. Lege deine erste an.',
      playlist: 'Playlist', album: 'Album', artist: 'Künstler', song: 'Titel', songs: 'Titel', albums: 'Alben', artists: 'Künstler', playlists: 'Playlists',
      tracks1: '1 Titel', tracksN: '{0} Titel', ownerLine: 'Playlist • {0}', albumLine: 'Album • {0}',
      play: 'Wiedergabe', pause: 'Pause', shuffle: 'Zufallswiedergabe', download: 'Herunterladen', share: 'Teilen', more: 'Mehr', back: 'Zurück',
      close: 'Schließen', cancel: 'Abbrechen', save: 'Speichern', del: 'Löschen', done: 'Fertig', jam: 'Jam', next: 'Weiter', prev: 'Zurück',
      privateBadge: 'Privat', publicBadge: 'Öffentlich', sharedBadge: 'Mit dir geteilt', invite: 'Mitwirkende einladen',
      mShare: 'Teilen', mAddHere: 'Zu dieser Playlist hinzufügen', mEdit: 'Playlist bearbeiten', mDetails: 'Name und Details', mCover: 'Cover ändern',
      mDelete: 'Playlist löschen', mDownload: 'Herunterladen', mQueue: 'Zur Warteschlange hinzufügen', mAddOther: 'Zu einer anderen Playlist hinzufügen',
      mInvite: 'Mitwirkende einladen', mJam: 'Jam starten', mJamAdd: 'Zur Jam hinzufügen', mLeave: 'Aus meiner Bibliothek entfernen', mPrivate: 'Auf privat umstellen', mPublic: 'Öffentlich machen',
      mAddToPlaylist: 'Zu Playlist hinzufügen', mEditMeta: 'Metadaten bearbeiten', mDeleteFile: 'Datei löschen', delFileTitle: 'Datei löschen?', delFileText: '„{0}“ wird vom Server gelöscht, auch die Datei auf der Festplatte. Das lässt sich nicht rückgängig machen.', delAlbumText: 'Das Album „{0}“ wird mit allen Titeln vom Server gelöscht, auch die Dateien auf der Festplatte. Das lässt sich nicht rückgängig machen.', delFileDone: 'Gelöscht', delNoRight: 'Keine Berechtigung, diesen Eintrag zu löschen', editSaved: 'Gespeichert', editNoImg: 'Bild entfernen', fArtists: 'Künstler (mehrere mit ; trennen)', fAlbum: 'Album', fAlbumArtists: 'Album-Künstler (mehrere mit ; trennen)', fIndex: 'Titelnummer', fDisc: 'CD-Nummer', fYear: 'Jahr', fGenres: 'Genres (mehrere mit ; trennen)', mRemoveFromPlaylist: 'Aus dieser Playlist entfernen', mAlbum: 'Album anzeigen', mArtist: 'Künstler*in aufrufen',
      mSpeed: 'Geschwindigkeit ändern', mRadio: 'Zum Song-Radio', mInfo: 'Songinfos', mUnlike: 'Aus Lieblingssongs entfernen', mLike: 'Zu Lieblingssongs hinzufügen',
      mClassic: 'Klassische Ansicht', mSpotify: 'Spotify-Ansicht', mNewPlaylist: 'Neue Playlist erstellen',
      copyLink: 'Link kopieren', linkCopied: 'Link kopiert', shareNative: 'Teilen …', shareQr: 'QR-Code anzeigen', shareQrHide: 'QR-Code ausblenden', shareQrHint: 'Die andere Person scannt den Code mit der Handy-Kamera. Der Link öffnet die Jellyfin-Webseite im Browser (Anmeldung nötig).', shareQrFail: 'Der Link ist für einen QR-Code zu lang. Kopiere ihn stattdessen.',
      shareHint: 'Den Link können nur Personen öffnen, die Zugriff auf die Playlist haben. Gib den Zugriff unten frei.',
      shareLinkTrack: 'Der Link öffnet das Album des Titels.', sharePeople: 'Personen mit Zugriff',
      detailsTitle: 'Details bearbeiten', nameLabel: 'Name', descLabel: 'Beschreibung', descPh: 'Beschreibung hinzufügen',
      chooseImage: 'Bild auswählen', removeImage: 'Bild entfernen', coverSaved: 'Cover gespeichert', coverRemoved: 'Cover entfernt', coverFailed: 'Cover konnte nicht gespeichert werden. Versuche es mit einem anderen Bild.',
      coverHint: 'Ohne eigenes Bild entsteht das Cover aus vier Alben-Covern der Titel.', detailsSaved: 'Gespeichert', detailsFailed: 'Speichern fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      deleteTitle: 'Playlist löschen?', deleteText: 'Die Playlist „{0}“ wird gelöscht. Die Titel selbst bleiben in deiner Bibliothek erhalten.', deleted: 'Playlist gelöscht', deleteFailed: 'Löschen fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      dlTitle: 'Playlist herunterladen', dlText: 'Alle Titel werden als ZIP-Datei auf dein Gerät geladen und lassen sich dort mit jeder Musik-App abspielen. Vorausgesetzt ist die Berechtigung zum Herunterladen.',
      dlStart: 'ZIP herunterladen', dlStarted: 'Download gestartet',
      editTitle: 'Playlist bearbeiten', moveUp: 'Nach oben', moveDown: 'Nach unten', dragHandle: 'Ziehen zum Verschieben', removeTrack: 'Entfernen', editFailed: 'Änderung fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      addSongsTitle: 'Titel hinzufügen', searchSongsPh: 'Titel, Alben oder Künstler suchen', added: 'Hinzugefügt', addFailed: 'Hinzufügen fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      addToTitle: 'Zu Playlist hinzufügen', addedTo: 'Zu „{0}“ hinzugefügt', wrongName: 'Falsche Aufnahmen', mWrong: 'Falsche Aufnahme merken', wrongHave: 'Steht schon in „{0}“', playlistCreated: 'Playlist „{0}“ erstellt', createFailed: 'Erstellen fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      newPlaylistPh: 'Name der neuen Playlist', createPlaylist: 'Erstellen', toJam: 'Zur Jam-Warteschlange', jamUpNext: 'Als Nächstes', jamAddedBy: 'Hinzugefügt von {0}', jamViewOnly: 'Der Jam läuft auf einem anderen Gerät. Zum Mithören öffne den Jam und tippe auf „Hier mithören“.', jamAdded: 'Zur Jam hinzugefügt', jamFailed: 'Jam: Aktion fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      queued: 'Zur Warteschlange hinzugefügt', playFailed: 'Wiedergabe konnte nicht gestartet werden. Tippe noch einmal auf Play.', playNoStart: 'Der Titel startet nicht. Verbindung prüfen, App neu öffnen oder Diagnose im Menü ansehen.', left: 'Aus deiner Bibliothek entfernt', leaveFailed: 'Entfernen fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      madePrivate: 'Playlist ist jetzt privat', madePublic: 'Playlist ist jetzt öffentlich', visibilityFailed: 'Umstellen fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.',
      searchPh: 'Was möchtest du hören?', searchHint: 'Suche nach Titeln, Alben, Künstlern und Playlists.', noResults: 'Keine Treffer für „{0}“.',
      loadMore: 'Mehr laden', libSortRecent: 'Zuletzt', libSortCustom: 'Eigene Reihenfolge', libDragHint: 'Zeilen ziehen oder Alt + Pfeil hoch/runter drücken, um sie zu verschieben.', libSortAlpha: 'A–Z', libSortHint: 'Sortierung und Ansicht', libPlaylists: 'Playlists', libAlbums: 'Alben', libArtists: 'Künstler', yourLibrary: 'Deine Bibliothek',
      nowPlaying: 'Wiedergabe', queue: 'Warteschlange', queueEmpty: 'Die Warteschlange ist leer.', speedTitle: 'Geschwindigkeit', speedNormal: 'Normal',
      volume: 'Lautstärke', repeat: 'Wiederholen', repeatOne: 'Titel wiederholen', repeatOff: 'Wiederholen aus', noPlayer: 'Es läuft gerade nichts.',
      infoTitle: 'Songinfos', iTitle: 'Titel', iArtist: 'Künstler', iAlbum: 'Album', iYear: 'Jahr', iLength: 'Länge', iFormat: 'Format', iBitrate: 'Bitrate',
      iSampleRate: 'Abtastrate', iSize: 'Größe', iGenre: 'Genre', iTrack: 'Titelnummer', radioFailed: 'Song-Radio nicht verfügbar. Versuche es mit einem anderen Titel.', radioMusicOnly: 'Song-Radio gibt es nur für Musik.',
      pickArtist: 'Künstler*in wählen', hours: 'Std.', minutes: 'Min.', seconds: 'Sek.', byOwner: 'von {0}'
    },
    en: {
      tabHome: 'Home', tabSearch: 'Search', tabLibrary: 'Library',
      chipAll: 'All', chipMusic: 'Music', chipPodcasts: 'Podcasts', chipAudiobooks: 'Audiobooks',
      greetMorning: 'Good morning', greetDay: 'Good afternoon', greetEvening: 'Good evening',
      liked: 'Liked Songs', yourPlaylists: 'Your playlists', sharedPlaylists: 'Shared with you', recentlyPlayed: 'Recently played',
      recentlyAdded: 'Recently added', newPlaylist: 'New playlist', latestEpisodes: 'Latest episodes', shows: 'Shows',
      audiobooksShelf: 'Audiobooks', loading: 'Loading …', loadFailed: 'Loading failed. Check the connection and try again.', retry: 'Try again', nothingYet: 'Nothing here yet.',
      noPodcastLib: 'No podcast library found. Libraries whose name contains "{0}" show up here (configurable in the plugin settings).',
      noAudiobookLib: 'No audiobook library found. Libraries whose name contains "{0}" show up here (configurable in the plugin settings).',
      noPlaylistsYet: 'You have no playlists yet. Create your first one.',
      playlist: 'Playlist', album: 'Album', artist: 'Artist', song: 'Song', songs: 'Songs', albums: 'Albums', artists: 'Artists', playlists: 'Playlists',
      tracks1: '1 track', tracksN: '{0} tracks', ownerLine: 'Playlist • {0}', albumLine: 'Album • {0}',
      play: 'Play', pause: 'Pause', shuffle: 'Shuffle', download: 'Download', share: 'Share', more: 'More', back: 'Back',
      close: 'Close', cancel: 'Cancel', save: 'Save', del: 'Delete', done: 'Done', jam: 'Jam', next: 'Next', prev: 'Previous',
      privateBadge: 'Private', publicBadge: 'Public', sharedBadge: 'Shared with you', invite: 'Invite collaborators',
      mShare: 'Share', mAddHere: 'Add to this playlist', mEdit: 'Edit playlist', mDetails: 'Name and details', mCover: 'Change cover',
      mDelete: 'Delete playlist', mDownload: 'Download', mQueue: 'Add to queue', mAddOther: 'Add to another playlist',
      mInvite: 'Invite collaborators', mJam: 'Start a Jam', mJamAdd: 'Add to Jam', mLeave: 'Remove from my library', mPrivate: 'Make private', mPublic: 'Make public',
      mAddToPlaylist: 'Add to playlist', mEditMeta: 'Edit metadata', mDeleteFile: 'Delete file', delFileTitle: 'Delete file?', delFileText: '"{0}" will be deleted from the server, including the file on disk. This cannot be undone.', delAlbumText: 'The album "{0}" and all its tracks will be deleted from the server, including the files on disk. This cannot be undone.', delFileDone: 'Deleted', delNoRight: 'No permission to delete this item', editSaved: 'Saved', editNoImg: 'Remove image', fArtists: 'Artists (separate with ;)', fAlbum: 'Album', fAlbumArtists: 'Album artists (separate with ;)', fIndex: 'Track number', fDisc: 'Disc number', fYear: 'Year', fGenres: 'Genres (separate with ;)', mRemoveFromPlaylist: 'Remove from this playlist', mAlbum: 'Go to album', mArtist: 'Go to artist',
      mSpeed: 'Change speed', mRadio: 'Go to song radio', mInfo: 'Song info', mUnlike: 'Remove from Liked Songs', mLike: 'Add to Liked Songs',
      mClassic: 'Classic view', mSpotify: 'Spotify view', mNewPlaylist: 'Create new playlist',
      copyLink: 'Copy link', linkCopied: 'Link copied', shareNative: 'Share …', shareQr: 'Show QR code', shareQrHide: 'Hide QR code', shareQrHint: 'The other person scans the code with their phone camera. The link opens the Jellyfin web page in the browser (sign-in required).', shareQrFail: 'The link is too long for a QR code. Copy it instead.',
      shareHint: 'Only people with access to the playlist can open the link. Grant access below.',
      shareLinkTrack: 'The link opens the album of the track.', sharePeople: 'People with access',
      detailsTitle: 'Edit details', nameLabel: 'Name', descLabel: 'Description', descPh: 'Add a description',
      chooseImage: 'Choose image', removeImage: 'Remove image', coverSaved: 'Cover saved', coverRemoved: 'Cover removed', coverFailed: 'Could not save the cover. Try a different picture.',
      coverHint: 'Without your own image the cover is built from four album covers.', detailsSaved: 'Saved', detailsFailed: 'Could not save. Check the connection and try again.',
      deleteTitle: 'Delete playlist?', deleteText: 'The playlist "{0}" will be deleted. The tracks themselves stay in your library.', deleted: 'Playlist deleted', deleteFailed: 'Could not delete. Check the connection and try again.',
      dlTitle: 'Download playlist', dlText: 'All tracks are downloaded to your device as a ZIP file and can be played there with any music app. You need the permission to download.',
      dlStart: 'Download ZIP', dlStarted: 'Download started',
      editTitle: 'Edit playlist', moveUp: 'Move up', moveDown: 'Move down', dragHandle: 'Drag to move', removeTrack: 'Remove', editFailed: 'Change failed. Check the connection and try again.',
      addSongsTitle: 'Add tracks', searchSongsPh: 'Search tracks, albums or artists', added: 'Added', addFailed: 'Could not add. Check the connection and try again.',
      addToTitle: 'Add to playlist', addedTo: 'Added to "{0}"', wrongName: 'Wrong recordings', mWrong: 'Mark as wrong recording', wrongHave: 'Already in "{0}"', playlistCreated: 'Playlist "{0}" created', createFailed: 'Could not create. Check the connection and try again.',
      newPlaylistPh: 'Name of the new playlist', createPlaylist: 'Create', toJam: 'Add to Jam queue', jamUpNext: 'Up next', jamAddedBy: 'Added by {0}', jamViewOnly: 'The Jam is playing on another device. To listen along, open the Jam and tap “Listen here”.', jamAdded: 'Added to the Jam', jamFailed: 'Jam: action failed. Check the connection and try again.',
      queued: 'Added to queue', playFailed: 'Playback could not be started. Tap play again.', playNoStart: 'The track does not start. Check the connection, reopen the app or see Diagnostics in the menu.', left: 'Removed from your library', leaveFailed: 'Could not remove. Check the connection and try again.',
      madePrivate: 'Playlist is now private', madePublic: 'Playlist is now public', visibilityFailed: 'Could not change. Check the connection and try again.',
      searchPh: 'What do you want to listen to?', searchHint: 'Search for tracks, albums, artists and playlists.', noResults: 'No results for "{0}".',
      loadMore: 'Load more', libSortRecent: 'Recents', libSortCustom: 'Custom order', libDragHint: 'Drag rows or press Alt + Arrow up/down to move them.', libSortAlpha: 'A–Z', libSortHint: 'Sort order and view', libPlaylists: 'Playlists', libAlbums: 'Albums', libArtists: 'Artists', yourLibrary: 'Your library',
      nowPlaying: 'Now playing', queue: 'Queue', queueEmpty: 'The queue is empty.', speedTitle: 'Speed', speedNormal: 'Normal',
      volume: 'Volume', repeat: 'Repeat', repeatOne: 'Repeat track', repeatOff: 'Repeat off', noPlayer: 'Nothing is playing.',
      infoTitle: 'Song info', iTitle: 'Title', iArtist: 'Artist', iAlbum: 'Album', iYear: 'Year', iLength: 'Length', iFormat: 'Format', iBitrate: 'Bitrate',
      iSampleRate: 'Sample rate', iSize: 'Size', iGenre: 'Genre', iTrack: 'Track number', radioFailed: 'Song radio not available. Try another track.', radioMusicOnly: 'Song radio is only available for music.',
      pickArtist: 'Choose artist', hours: 'hr', minutes: 'min', seconds: 'sec', byOwner: 'by {0}'
    }
  };
  function t(key, a, b) {
    var s = (STR[LANG] && STR[LANG][key]) || STR.en[key] || key;
    if (a != null) s = s.replace('{0}', a);
    if (b != null) s = s.replace('{1}', b);
    return s;
  }
  function countText(n) { return n === 1 ? t('tracks1') : t('tracksN', n); }

  /* ---------- Icons (Material Design Icons, Apache-2.0) ---------- */
  var ICONS = {
    play: 'M8 5v14l11-7z',
    pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
    apps: 'M4 8h4V4H4v4zm6 12h4v-4h-4v4zm-6 0h4v-4H4v4zm0-6h4v-4H4v4zm6 0h4v-4h-4v4zm6-10v4h4V4h-4zm-6 4h4V4h-4v4zm6 6h4v-4h-4v4zm0 6h4v-4h-4v4z',
    next: 'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
    prev: 'M6 6h2v12H6zm3.5 6l8.5 6V6z',
    shuffle: 'M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z',
    repeat: 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z',
    repeat_one: 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z',
    heart: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
    heart_o: 'M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z',
    more: 'M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
    more_v: 'M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
    add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
    back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
    down: 'M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z',
    open_in_full: 'M21 11V3h-8l3.29 3.29-10 10L3 13v8h8l-3.29-3.29 10-10z',
    close_fullscreen: 'M22 3.41 16.71 8.7 20 12h-8V4l3.29 3.29L20.59 2 22 3.41zM3.41 22l5.29-5.29L12 20v-8H4l3.29 3.29L2 20.59 3.41 22z',
    search: 'M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
    home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
    library: 'M20 2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 5h-3v5.5c0 1.38-1.12 2.5-2.5 2.5S10 13.88 10 12.5s1.12-2.5 2.5-2.5c.57 0 1.08.19 1.5.51V5h4v2zM4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6z',
    download: 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',
    person_add: 'M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
    qr: 'M3 11h8V3H3v8zm2-6h4v4H5V5zM3 21h8v-8H3v8zm2-6h4v4H5v-4zM13 3v8h8V3h-8zm6 6h-4V5h4v4zM13 13h2v2h-2zm2 2h2v2h-2zm-2 2h2v2h-2zm2 2h2v2h-2zm2-2h2v2h-2zm0-4h2v2h-2zm2 2h2v2h-2zm0 4h2v2h-2z',
    share: 'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z',
    queue: 'M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z',
    playlist_add: 'M14 10H2v2h12v-2zm0-4H2v2h12V6zm4 8v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zM2 16h8v-2H2v2z',
    edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
    del: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    album: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 14.5c-2.49 0-4.5-2.01-4.5-4.5S9.51 7.5 12 7.5s4.5 2.01 4.5 4.5-2.01 4.5-4.5 4.5zm0-5.5c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1z',
    settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
    person: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
    speed: 'M20.38 8.57l-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z',
    info: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z',
    radio: 'M3.24 6.15C2.51 6.43 2 7.17 2 8v12c0 1.1.89 2 2 2h16c1.11 0 2-.9 2-2V8c0-1.11-.89-2-2-2H8.3l8.26-3.34L15.88 1 3.24 6.15zM7 20c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm13-8h-2v-2h-2v2H4V8h16v4z',
    group: 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z',
    lock: 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z',
    public: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z',
    check: 'M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
    close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    remove: 'M7 11v2h10v-2H7zm5-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z',
    drag: 'M11 18c0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2 2 .9 2 2zm-2-8c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 4c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
    up_arrow: 'M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z',
    down_arrow: 'M20 12l-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8 8-8z',
    volume: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
    note: 'M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z',
    link: 'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z',
    camera: 'M9 2L7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z',
    chevron: 'M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
    phone: 'M17 1.01L7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99zM17 19H7V5h10v14z',
    computer: 'M20 18c1.1 0 1.99-.9 1.99-2L22 6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z',
    tv: 'M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z',
    devices: 'M4 6h18V4H4c-1.1 0-2 .9-2 2v11H0v3h14v-3H4V6zm19 2h-6c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h6c.55 0 1-.45 1-1V9c0-.55-.45-1-1-1zm-1 9h-4v-7h4v7z'
  };

  ICONS.expand = 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z';
  ICONS.clock = 'M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm0 18c-4.4 0-8-3.6-8-8s3.6-8 8-8 8 3.6 8 8-3.6 8-8 8zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7V7z';
  ICONS.mic = 'M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z';
  ICONS.volume_off = 'M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z';
  ICONS.volume_low = 'M18.5 12A4.5 4.5 0 0 0 16 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z';
  ICONS.sort = 'M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z';
  ICONS.equalizer = 'M10 20h4V4h-4v16zm-6 0h4v-8H4v8zM16 9v11h4V9h-4z';
  ICONS.plus_circle = 'M13 7h-2v4H7v2h4v4h2v-4h4v-2h-4V7zm-1-5C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z';
  ICONS.check_circle = 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z';
  ICONS.book = 'M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z';
  ICONS.folder = 'M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z';

  /* Kontur-Symbole im Stil von Spotify (Zufallswiedergabe, Wiederholen). */
  var STROKE_ICONS = {
    shuffle: 'M3 7h2.6c1.6 0 3.1.8 4 2.1l4.1 5.8c.9 1.3 2.4 2.1 4 2.1H21M3 17h2.6c1.4 0 2.7-.6 3.6-1.7M13.6 8.8C14.5 7.7 15.8 7 17.3 7H21M18.4 4.3L21 7l-2.6 2.7M18.4 14.3L21 17l-2.6 2.7',
    repeat: 'M3.5 12v-1.5A4.5 4.5 0 0 1 8 6h12.5M17.6 3.1L20.5 6l-2.9 2.9M20.5 12v1.5A4.5 4.5 0 0 1 16 18H3.5M6.4 15.1L3.5 18l2.9 2.9',
    repeat_one: 'M3.5 12v-1.5A4.5 4.5 0 0 1 8 6h12.5M17.6 3.1L20.5 6l-2.9 2.9M20.5 12v1.5A4.5 4.5 0 0 1 16 18H3.5M6.4 15.1L3.5 18l2.9 2.9M10.4 10.4l1.9-1.4V15'
  };

  function icon(name, cls) {
    var s = el('span', 'ml-ic' + (cls ? ' ' + cls : ''));
    if (STROKE_ICONS[name]) {
      s.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' + STROKE_ICONS[name] + '"></path></svg>';
      s.classList.add('ml-ic-stroke');
      return s;
    }
    s.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="' + (ICONS[name] || ICONS.note) + '"></path></svg>';
    return s;
  }
  function iconBtn(name, label, cls, onClick) {
    var b = btn('ml-icon-btn' + (cls ? ' ' + cls : ''));
    b.setAttribute('aria-label', label);
    b.title = label;
    b.appendChild(icon(name));
    if (onClick) b.addEventListener('click', function (e) { e.stopPropagation(); onClick(e); });
    return b;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) { if (arguments[i]) parent.appendChild(arguments[i]); }
    return parent;
  }

  /* ---------- Hilfsfunktionen ---------- */
  // Ab 900 px Breite (Browser am Computer, Tablet quer) gilt die Desktop-Ansicht mit Seitenleiste und Player-Leiste.
  var wideMq = window.matchMedia ? window.matchMedia('(min-width: 900px)') : null;
  function isWide() { return !!(wideMq && wideMq.matches); }
  function fmtLong(ticks) {
    var sec = Math.round((ticks || 0) / 1e7);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h > 0) return h + ' ' + t('hours') + ' ' + m + ' ' + t('minutes');
    if (m > 0) return m + ' ' + t('minutes') + ' ' + s + ' ' + t('seconds');
    return s + ' ' + t('seconds');
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var ss = (s < 10 ? '0' : '') + s;
    return h > 0 ? h + ':' + (m < 10 ? '0' : '') + m + ':' + ss : m + ':' + ss;
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function shuffled(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var x = a[i]; a[i] = a[j]; a[j] = x;
    }
    return a;
  }
  function debounce(fn, ms) {
    var timer = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }
  function greeting() {
    var h = new Date().getHours();
    return t(h < 11 ? 'greetMorning' : h < 18 ? 'greetDay' : 'greetEvening');
  }
  function firstArtist(item) {
    if (!item) return '';
    if (item.Artists && item.Artists.length) return item.Artists.join(', ');
    return item.AlbumArtist || '';
  }
  // Kuenstler eines Albums: bei mehr als zwei Album-Kuenstlern (Sammelordner) "Verschiedene Kuenstler", nie eine endlose Liste.
  function albumArtistLine(item) {
    if (!item) return '';
    var names = (item.AlbumArtists || []).map(function (a) { return a.Name; }).filter(Boolean);
    if (!names.length && item.AlbumArtist) names = [item.AlbumArtist];
    if (!names.length) names = item.Artists || [];
    if (names.length > 2) return t('variousArtists');
    return names.join(', ');
  }
  function albumArtistItems(item) {
    if (!item) return [];
    if (item.AlbumArtists && item.AlbumArtists.length) return item.AlbumArtists;
    return item.ArtistItems || [];
  }

  /* ---------- Bilder und Links ---------- */
  function imgUrl(id, tag, w) {
    var c = ML.client();
    if (!c || !id) return null;
    var p = { maxWidth: w || 300, quality: 90 };
    if (tag) p.tag = tag;
    return c.getUrl('Items/' + id + '/Images/Primary', p);
  }
  // Cover eines Eintrags: eigenes Bild, bei Titeln das Album-Cover.
  function itemImg(item, w) {
    if (!item) return null;
    if (item.__cover) return item.__cover;   // Titel vom Geraet: Cover liegt als lokale Datei vor
    var tags = item.ImageTags || {};
    if (tags.Primary) return imgUrl(item.Id, tags.Primary, w);
    if (item.AlbumId && item.AlbumPrimaryImageTag) return imgUrl(item.AlbumId, item.AlbumPrimaryImageTag, w);
    return null;
  }
  function hintImg(h, w) {
    if (!h) return null;
    if (h.PrimaryImageTag) return imgUrl(h.ItemId || h.Id, h.PrimaryImageTag, w);
    if (h.Type === 'Audio' && h.AlbumId) return imgUrl(h.AlbumId, null, w);
    return null;
  }
  function userImgUrl(userId) {
    var c = ML.client();
    return c && userId ? c.getUrl('Users/' + userId + '/Images/Primary', { maxWidth: 96, quality: 90 }) : null;
  }
  function serverId() {
    var c = ML.client();
    var info = c && c.serverInfo ? c.serverInfo() : null;
    return (info && info.Id) || '';
  }
  // Wie der Web-Client: Alben, Playlists, Künstler und Einzeltitel -> Detailseite, Ordner -> Liste, Musikbibliothek -> Musik.
  function hrefFor(item) {
    var sid = item.ServerId || serverId();
    var tail = sid ? '&serverId=' + sid : '';
    if (item.CollectionType === 'music') return '#/music?topParentId=' + item.Id + '&collectionType=music';
    if (item.Type === 'MusicGenre') return '#/list?musicGenreId=' + item.Id + tail;
    if (['Playlist', 'MusicAlbum', 'MusicArtist'].indexOf(item.Type) >= 0) return '#/details?id=' + item.Id + tail;
    if (item.IsFolder && item.Id) return '#/list?parentId=' + item.Id + tail;
    return '#/details?id=' + item.Id + tail;
  }
  // Offene Ebenen (Player, Menues) werden zuerst geschlossen; erst dann wechselt die Seite.
  function go(href) {
    var target = href.charAt(0) === '#' ? href : '#' + href;
    OV.closeAll(function () { location.hash = target; });
  }

  // Verlaesst die Spotify-Ansicht Richtung Jellyfin (Startseite / alle Bibliotheken) und prueft das Ergebnis nach, weil ein Browser
  // (Firefox) den Seitenwechsel nach dem Schliessen der Ebenen verschlucken kann. Reihenfolge: Adresse erneut setzen,
  // Ansicht zwangsweise ausblenden, zuletzt die Seite einmalig neu laden (das, was man sonst von Hand mit F5 tun muesste).
  var leaveSeq = 0;
  function goJellyfin(href) {
    var target = href.charAt(0) === '#' ? href : '#' + href;
    var from = location.hash, seq = ++leaveSeq;
    function same() { return String(location.hash || '').toLowerCase() === target.toLowerCase(); }
    function appShown() {
      var r = document.getElementById('ml-app');
      return document.body.classList.contains('ml-app-on') || !!(r && !r.hidden);
    }
    function blank() {
      var n = 0, kids = document.body.children;
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k.id === 'ml-app' || /^(SCRIPT|STYLE|LINK)$/.test(k.tagName) || (k.classList && (k.classList.contains('ml-toast') || k.classList.contains('ml-full')))) continue;
        n += String(k.innerText || '').replace(/\s+/g, '').length;
      }
      return n < 8;
    }
    // Die Spotify-Ansicht ist beim Verlassen ohnehin beendet (die Wiedergabe der Ansicht stoppt); darum darf die Seite neu geladen werden,
    // wenn sie sonst haengen bleibt. Hoechstens einmal pro Minute, damit keine Schleife entsteht.
    function reloadOnce(force) {
      if (!force) {
        var au = document.querySelectorAll('audio');
        for (var i = 0; i < au.length; i++) if (!au[i].paused && !au[i].ended) return;
        if (typeof OFFPLAY !== 'undefined' && OFFPLAY.active()) return;
      }
      var now = Date.now(), last = 0;
      try { last = +window.sessionStorage.getItem('ml.leaveReload') || 0; window.sessionStorage.setItem('ml.leaveReload', String(now)); } catch (e) { /* ohne Speicher */ }
      if (now - last < 60000) return;
      try { if (typeof ML.app === 'object' && ML.app && ML.app.resumeSave) ML.app.resumeSave(); } catch (e) { /* ignorieren */ }
      try { location.reload(); } catch (e) { /* ignorieren */ }
    }
    var moved = false;   // hat sich die Adresse seit dem Klick geaendert? (dann ist der Nutzer selbst weitergegangen)
    function onNav() { if (location.hash !== from) moved = true; }
    window.addEventListener('hashchange', onNav);
    window.addEventListener('popstate', onNav);
    function done() { window.removeEventListener('hashchange', onNav); window.removeEventListener('popstate', onNav); }
    function leave() {
      if (ML.app && typeof ML.app.forceLeave === 'function') { try { ML.app.forceLeave(); } catch (e) { /* naechster Versuch */ } }
      else { try { ML.refresh(); } catch (e) { /* naechster Versuch */ } }
    }
    function check(step) {
      if (seq !== leaveSeq) { done(); return; }
      if (step >= 4) done();
      if (!same()) {
        // Nur kurz nach dem Klick und nur, wenn die Adresse unveraendert blieb: der Seitenwechsel ist verloren gegangen, also erneut.
        if (step <= 2 && !moved && location.hash === from) {
          try { location.assign(location.href.split('#')[0] + target); } catch (e) { location.hash = target; }
        }
        // Jellyfin hat die Adresse selbst weitergeleitet (z. B. mit Zusatz wie "?tab=0"), die Ansicht steht aber noch: ebenfalls beenden
        if (step >= 3 && appShown() && !/^#\/music/i.test(location.hash || '')) { leave(); reloadOnce(true); }
        return;
      }
      if (appShown()) {
        leave();
        // Bleibt die Ansicht trotz richtiger Adresse stehen (Browser haben das Ereignis verschluckt), hilft nur ein Neuladen wie mit F5.
        if (step >= 3) reloadOnce(true);
        return;
      }
      if (step >= 2 && blank()) reloadOnce(false);
    }
    // Ohne offene Ebenen sofort wechseln (kein Warten auf Verlaufsereignisse); mit offenen Ebenen erst nach deren Abbau.
    if (OV.pending()) go(target); else location.hash = target;
    [120, 450, 1100, 2200, 3600].forEach(function (ms, i) { setTimeout(function () { check(i); }, ms); });
  }

  /* ---------- Verlauf fuer Ebenen ----------
     Jede Ebene (Player-Seite, Warteschlange, Menues) bekommt einen eigenen Eintrag im Browser-Verlauf. "Zurueck" (Geraetetaste,
     Wischgeste, Browser) schliesst dadurch erst die Ebene und bleibt auf der Playlist, statt die Seite zu verlassen. */
  var OV = (function () {
    var stack = [];        // offene Ebenen: { close: function (fromHistory), hasEntry, closed }
    var applied = 0;       // so viele eigene Verlaufseintraege liegen aktuell ueber der Seite
    var queue = [], busy = false, timer = null, expected = -1, hashAtBack = '';

    function depthOf(st) { return st && typeof st.mlOv === 'number' ? st.mlOv : 0; }
    function entryCount() { return stack.filter(function (e) { return e.hasEntry; }).length; }
    function next() {
      if (busy) return;
      var op = queue.shift();
      if (op) op();
    }
    function finish() { busy = false; expected = -1; clearTimeout(timer); next(); }
    function back(n) {
      if (n <= 0) { next(); return; }
      busy = true;
      hashAtBack = location.hash;
      expected = applied - n;
      applied = expected;
      clearTimeout(timer);
      timer = setTimeout(finish, 600);   // falls das Ereignis ausbleibt
      try { window.history.go(-n); } catch (e) { finish(); }
    }
    function sync() {
      // Eintraege abbauen, die zu keiner offenen Ebene mehr gehoeren.
      queue.push(function () { back(applied - entryCount()); });
      next();
    }

    function push(close) {
      var e = { close: close, hasEntry: false, closed: false };
      stack.push(e);
      queue.push(function () {
        if (e.closed) { next(); return; }
        try {
          var st = {};
          var cur = window.history.state || {};
          Object.keys(cur).forEach(function (k) { st[k] = cur[k]; });
          st.mlOv = applied + 1;
          window.history.pushState(st, '');
          applied++;
          e.hasEntry = true;
        } catch (err) { /* ohne Verlaufseintrag */ }
        next();
      });
      next();
      return e;
    }
    // Die Ebene wurde per Knopf geschlossen (oder durch eine uebergeordnete Ebene).
    function release(e) {
      if (!e || e.closed) return;
      e.closed = true;
      var i = stack.indexOf(e);
      if (i >= 0) stack.splice(i, 1);
      sync();
    }
    function closeAll(then) {
      var open = stack.splice(0);
      open.reverse().forEach(function (e) { e.closed = true; e.close(true); });
      queue.push(function () { back(applied - entryCount()); });
      // Erst nach dem Ereignis des Verlaufs ausfuehren: Firefox verschluckt sonst den Seitenwechsel, der mitten im popstate-Ereignis ausgeloest wird.
      if (then) queue.push(function () { setTimeout(function () { try { then(); } finally { next(); } }, 40); });
      next();
    }

    /* Die Jellyfin-App ruft bei der Zurueck-Taste appRouter.back() auf (window.Emby.Page): Das merkt sich ein Versprechen (promiseShow) und
       wartet auf das Verlaufs-Ereignis des Routers. Schlucken wir das Ereignis (Ebene schliessen), bliebe das Versprechen offen, und jede
       weitere Zurueck-Taste wuerde fuer immer darauf warten: "Zurueck" geht dann nicht mehr. Darum wird es hier freigegeben. */
    function releaseRouter() {
      try {
        var r = window.Emby && window.Emby.Page;
        if (r && r.promiseShow) r.promiseShow = null;
      } catch (e) { /* kein Router */ }
    }

    window.addEventListener('popstate', function (ev) {
      var st = window.history.state;
      var d = depthOf(st);
      // Ein Seitenwechsel ueber die Adresse (andere Adresse als beim Zurueckgehen) darf nie verschluckt werden, sonst bleibt Jellyfin stehen.
      if (busy && location.hash !== hashAtBack) { applied = 0; busy = false; clearTimeout(timer); queue.length = 0; var rest = stack.splice(0); rest.reverse().forEach(function (e) { e.closed = true; e.close(true); }); return; }
      if (busy && d === expected && (st || expected === 0)) { ev.stopImmediatePropagation(); finish(); return; }
      if (!applied && !stack.length) return;            // keine Ebene betroffen
      if (st == null) {                                  // Seitenwechsel ueber die Adresse: Ebenen wegraeumen
        var all = stack.splice(0);
        all.reverse().forEach(function (e) { e.closed = true; e.close(true); });
        applied = 0; busy = false; clearTimeout(timer); queue.length = 0;
        return;
      }
      if (d < applied) {                                 // Nutzer ist zurueckgegangen
        ev.stopImmediatePropagation();
        releaseRouter();
        var keep = 0, drop = [];
        stack.forEach(function (e) {
          if (e.hasEntry) { keep++; if (keep > d) drop.push(e); } else drop.push(e);
        });
        drop.reverse().forEach(function (e) {
          var i = stack.indexOf(e); if (i >= 0) stack.splice(i, 1);
          e.closed = true; e.close(true);
        });
        applied = d;
        return;
      }
      if (d > applied) {                                 // vorwaerts in eine nicht mehr vorhandene Ebene
        ev.stopImmediatePropagation();
        releaseRouter();
        applied = d; sync();
      }
    }, true);

    return { push: push, release: release, closeAll: closeAll, count: function () { return stack.length; }, pending: function () { return stack.length > 0 || busy || queue.length > 0 || applied > 0; } };
  })();

  /* ---------- Teilen: Adresse des Servers ---------- */
  function hostLooksPublic(host) {
    return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(host) && !/^\d+(\.\d+){3}$/.test(host);
  }
  // Basis fuer Links: Einstellung "Link-Adresse", sonst die Adresse des Servers (nicht die der App).
  function shareBase() {
    var custom = String((ML.config() || {}).shareBaseUrl || '').trim().replace(/\s+/g, '');
    var root = '';
    if (custom) {
      root = /^https?:\/\//i.test(custom) ? custom : 'https://' + custom;
      root = root.replace(/[#?].*$/, '').replace(/\/+$/, '').replace(/\/web(\/index\.html)?$/i, '');
    } else {
      var here = location.href.split('#')[0];
      var okHere = /^https?:\/\//i.test(here) && !/^https?:\/\/(appassets\.androidplatform\.net|localhost|127\.0\.0\.1)(:|\/|$)/i.test(here);
      if (okHere) return here;
      var c = ML.client();
      try { root = String((c && c.serverAddress && c.serverAddress()) || '').replace(/\/+$/, ''); } catch (e) { root = ''; }
      if (!root) return here;
    }
    return root + '/web/index.html';
  }
  function linkFor(id) { return shareBase() + '#/details?id=' + id + (serverId() ? '&serverId=' + serverId() : ''); }
  function shareHostIsPublic() {
    try { return hostLooksPublic(new URL(shareBase()).hostname); } catch (e) { return false; }
  }

  // Cover-Kachel mit Platzhalter; das Bild legt sich darueber und verschwindet bei Ladefehlern wieder.
  function cover(url, cls) {
    var d = el('div', 'ml-cover' + (cls ? ' ' + cls : ''));
    d.appendChild(icon('note', 'ml-cover-ph'));
    if (url) {
      var i = el('img');
      i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.draggable = false;
      i.addEventListener('error', function () { if (i.parentNode) i.parentNode.removeChild(i); });
      i.src = url;
      d.appendChild(i);
    }
    return d;
  }

  /* Farbpalette aus dem Cover (wie bei Spotify: kraeftige, abgedunkelte Tinte der Cover-Farbe).
     Liefert null, wenn das Bild nicht lesbar ist. */
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, h = 0, s = 0, d = mx - mn;
    if (d > 0) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: s, l: l };
  }
  function hslCss(h, s, l) { return 'hsl(' + Math.round(h) + ',' + Math.round(s * 100) + '%,' + Math.round(l * 100) + '%)'; }
  function coverPalette(img) {
    try {
      var N = 16;
      var c = document.createElement('canvas');
      c.width = N; c.height = N;
      var g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, N, N);
      var d = g.getImageData(0, 0, N, N).data;
      var r = 0, gr = 0, b = 0, w = 0;
      for (var i = 0; i < d.length; i += 4) {
        var mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
        var weight = 1 + (mx - mn) / 48;            // kraeftige Farben zaehlen mehr als Grau
        if (mx < 28 || mn > 228) weight *= 0.15;     // fast Schwarz / fast Weiss kaum beachten
        r += d[i] * weight; gr += d[i + 1] * weight; b += d[i + 2] * weight; w += weight;
      }
      if (!w) return null;
      var hsl = rgbToHsl(r / w, gr / w, b / w);
      var sat = hsl.s < 0.08 ? hsl.s : clamp(hsl.s * 1.15, 0.3, 0.72);   // Graue Cover bleiben grau
      return { base: hslCss(hsl.h, sat, 0.3), deep: hslCss(hsl.h, sat * 0.75, 0.1), card: hslCss(hsl.h, sat, 0.4) };
    } catch (e) { return null; }
  }
  function setPalette(host, pal) {
    if (!pal || !Cfg.get('coverColors')) { ['--ml-hero', '--ml-hero-deep', '--ml-hero-card'].forEach(function (k) { host.style.removeProperty(k); }); return; }
    host.style.setProperty('--ml-hero', pal.base);
    host.style.setProperty('--ml-hero-deep', pal.deep);
    host.style.setProperty('--ml-hero-card', pal.card);
  }
  function applyHeroColor(host, img) {
    function run() { var pal = coverPalette(img); if (pal) setPalette(host, pal); }
    if (img.complete && img.naturalWidth) run(); else img.addEventListener('load', run, { once: true });
  }
  /* ---------- Speicher pro Benutzer (Version 1.6) ----------
     Kleine Einstellungen und Listen (manuelle Verknuepfungen, intelligente Playlists) werden in Jellyfins eigenen
     Anzeige-Einstellungen des Benutzers abgelegt (DisplayPreferences, eigene Kennung "musiclook"). Das ist eine offizielle
     Schnittstelle, gilt fuer jedes Geraet desselben Benutzers und braucht keinen eigenen Server-Code.
     Jeder Schluessel liegt unter dem Namen ml_<schluessel> als JSON-Text. Beim Schreiben wird erst frisch gelesen und dann
     alles zurueckgeschrieben (Jellyfin ersetzt beim Speichern die gesamte Menge). Zusaetzlich gibt es eine lokale Kopie, damit
     die Daten auch ohne Verbindung lesbar bleiben. */
  var Store = (function () {
    var ID = 'musiclook', CLIENT = 'musiclook', PREFIX = 'ml_';
    var doc = null, docAt = 0, chain = Promise.resolve();
    function params() { return { userId: uid(), client: CLIENT }; }
    function lsKey(key) { return 'ml.store.' + uid() + '.' + key; }
    function lsGet(key) { try { var v = window.localStorage.getItem(lsKey(key)); return v == null ? null : v; } catch (e) { return null; } }
    function lsSet(key, text) { try { if (text == null) window.localStorage.removeItem(lsKey(key)); else window.localStorage.setItem(lsKey(key), text); } catch (e) { /* nur ohne lokale Kopie */ } }
    function parse(text, def) {
      if (text == null || text === '') return def;
      try { var v = JSON.parse(text); return v == null ? def : v; } catch (e) { return def; }
    }
    // Frischer Stand vom Server (nur Schluessel mit Praefix; Jellyfins eigene Eintraege werden nie zurueckgeschrieben).
    function fetchDoc() {
      return call('GET', 'DisplayPreferences/' + ID, params()).then(function (r) {
        var cp = (r && r.CustomPrefs) || {}, out = {};
        Object.keys(cp).forEach(function (k) { if (k.indexOf(PREFIX) === 0 && cp[k] != null) out[k] = String(cp[k]); });
        doc = out; docAt = Date.now();
        return out;
      });
    }
    function push(map) {
      return call('POST', 'DisplayPreferences/' + ID, params(), { Id: ID, CustomPrefs: map }).then(function () { doc = map; docAt = Date.now(); });
    }
    // Wert lesen: Server, sonst lokale Kopie, sonst Vorgabe. Faellt nie mit einem Fehler heraus.
    function get(key, def, force) {
      var p = doc && !force ? Promise.resolve(doc) : fetchDoc();
      return p.then(function (d) {
        var text = d[PREFIX + key];
        if (text != null) { lsSet(key, text); return parse(text, def); }
        return parse(lsGet(key), def);
      }, function () { return parse(lsGet(key), def); });
    }
    // Lesen-Aendern-Schreiben, nacheinander (nie zwei Schreibvorgaenge gleichzeitig). fn bekommt den aktuellen Wert und liefert den neuen.
    function update(key, def, fn) {
      var run = function () {
        return fetchDoc().then(function (d) {
          var next = fn(parse(d[PREFIX + key], parse(lsGet(key), def)));
          var map = {};
          Object.keys(d).forEach(function (k) { map[k] = d[k]; });
          var text = JSON.stringify(next);
          map[PREFIX + key] = text;
          lsSet(key, text);
          return push(map).then(function () { return next; });
        });
      };
      var res = chain.then(run, run);
      chain = res.then(function () { /* weiter */ }, function () { /* Fehler stoppen die Kette nicht */ });
      return res;
    }
    function set(key, value) { return update(key, null, function () { return value; }); }
    // Beim Schliessen der Seite: Wert sofort lokal merken und, soweit der letzte Stand vom Server frisch ist, noch zum Server schicken
    // (normale Anfragen werden beim Schliessen oft abgebrochen). Best-Effort, ohne Rueckmeldung.
    function beacon(key, value) {
      var text = JSON.stringify(value);
      lsSet(key, text);
      try {
        var c = ML.client();
        if (!doc || Date.now() - docAt > 60000 || !c || !c.accessToken) return false;
        var map = {};
        Object.keys(doc).forEach(function (k) { map[k] = doc[k]; });
        map[PREFIX + key] = text;
        var url = c.getUrl('DisplayPreferences/' + ID, { userId: uid(), client: CLIENT });
        return !!sendOnExit(c, url, JSON.stringify({ Id: ID, CustomPrefs: map }));
      } catch (e) { return false; }
    }
    return { get: get, set: set, update: update, beacon: beacon, reset: function () { doc = null; } };
  })();
  /* ---------- Version 2.5: dauerhaftes Protokoll (pro Benutzer, auf dem Jellyfin-Server) ----------
     Das Ereignisprotokoll des Kerns (Abspielen, Fortsetzen, Verbindung, Fehler) lebt nur im Speicher der Seite und ist nach einem
     Neustart der App weg. Genau dann braucht man es aber: wenn ein Titel haengt und die App neu geoeffnet wurde. Darum wird es hier
     zusaetzlich in den Anzeige-Einstellungen des Benutzers abgelegt (eigener Eintrag "musiclooklog", also getrennt von den uebrigen
     Einstellungen). Sicherheit:
       - nur fuer das eigene Konto lesbar (Jellyfin liefert Anzeige-Einstellungen nur dem Benutzer selbst),
       - Zeilen werden vor dem Speichern bereinigt (siehe dlogClean im Kern: keine Schluessel/Token, keine Server-Adresse, keine E-Mail),
       - begrenzt auf 400 Zeilen, 14 Tage und rund 48 KB, danach faellt das Aelteste weg,
       - jederzeit abschaltbar und loeschbar; "aus" gilt fuer alle Geraete des Benutzers,
       - geschrieben wird gebuendelt (hoechstens alle 5 Sekunden), nie bei jedem Ereignis. */
  (function () {
    var extra = {
      de: {
        logTitle: 'Protokoll', logMenu: 'Protokoll (Fehlersuche)', perfMenu: 'Leistung', impMenu: 'Musik importieren', impLoadFail: 'Der Import konnte nicht geladen werden. Lade die Seite neu.', perfLoadFail: 'Die Leistungsansicht konnte nicht geladen werden. Lade die Seite neu.',
        logIntro: 'Hier werden technische Ereignisse aufgezeichnet (Abspielen, Weiter hören, Verbindung, Fehler), damit sich Probleme nachvollziehen lassen. Gespeichert wird nur für dein Konto in deinen Anzeige-Einstellungen auf dem Jellyfin-Server, höchstens 400 Zeilen und 14 Tage. Passwörter, Zugangsschlüssel und Server-Adressen werden nie gespeichert. Andere Benutzer sehen dein Protokoll nicht; wer den Server verwaltet, hat technisch wie bei allen Einstellungen Zugriff auf die Daten.',
        logOn: 'Aufzeichnen: an', logOff: 'Aufzeichnen: aus', logRefresh: 'Aktualisieren', logCopy: 'Kopieren', logClear: 'Löschen',
        logCopied: 'Protokoll kopiert', logCleared: 'Protokoll gelöscht', logEmpty: 'Noch keine Einträge.', logBusy: 'Lade …', logLoadFailed: 'Das gespeicherte Protokoll konnte nicht gelesen werden. Angezeigt werden nur die Einträge dieser Sitzung.',
        logReset: 'Wiedergabe zurücksetzen', logResetDone: 'Wiedergabe dieses Geräts zurückgesetzt', logResetFailed: 'Zurücksetzen hat nicht geklappt. Prüfe die Verbindung und versuche es noch einmal.',
        logForget: 'Weiter-hören-Stand löschen', logForgot: 'Weiter-hören-Stand gelöscht',
        logRecoverHint: 'Hängt ein Titel? „Wiedergabe zurücksetzen“ stoppt die Sitzung dieses Geräts; „Weiter-hören-Stand löschen“ entfernt den gemerkten Titel.'
      },
      en: {
        logTitle: 'Log', logMenu: 'Log (troubleshooting)', perfMenu: 'Performance', impMenu: 'Import music', impLoadFail: 'The import could not be loaded. Reload the page.', perfLoadFail: 'Could not load the performance view. Reload the page.',
        logIntro: 'Technical events (playback, resume, connection, errors) are recorded here so problems can be traced. They are stored only for your account, in your display preferences on the Jellyfin server, at most 400 lines and 14 days. Passwords, access keys and server addresses are never stored. Other users cannot see your log; whoever administers the server can technically access the data, as with all settings.',
        logOn: 'Recording: on', logOff: 'Recording: off', logRefresh: 'Refresh', logCopy: 'Copy', logClear: 'Delete',
        logCopied: 'Log copied', logCleared: 'Log deleted', logEmpty: 'No entries yet.', logBusy: 'Loading …', logLoadFailed: 'The saved log could not be read. Only this session’s entries are shown.',
        logReset: 'Reset playback', logResetDone: 'Playback on this device was reset', logResetFailed: 'Reset did not work. Check the connection and try again.',
        logForget: 'Delete resume point', logForgot: 'Resume point deleted',
        logRecoverHint: 'A track stuck? “Reset playback” stops this device’s session; “Delete resume point” removes the remembered track.'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  var Plog = (function () {
    var ID = 'musiclooklog', CLIENT = 'musiclook', KEYE = 'ml_log', KEYON = 'ml_on';
    var MAX_N = 400, MAX_AGE = 14 * 86400000, MAX_BYTES = 48000, MAX_PEND = 200, FLUSH_MS = 5000;
    var pend = [], timer = null, busy = false, on = true, loaded = false, last = [], lastMsg = '', lastTs = 0, tagTxt = '';
    try { on = window.localStorage.getItem('ml.log.on') !== '0'; } catch (e) { on = true; }

    function params() { return { userId: uid(), client: CLIENT }; }
    function tag() {
      if (tagTxt) return tagTxt;
      var c = null;
      try { c = ML.client(); } catch (e) { c = null; }
      if (!c || !c.deviceId) return '?';   // Client noch nicht bereit: nicht merken, beim naechsten Mal erneut versuchen
      try {
        tagTxt = (ML.dlogClean ? ML.dlogClean(c.deviceName ? c.deviceName() : '?') : '?').replace(/[\[\]\/]/g, '').slice(0, 18) + '/' + String(c.deviceId()).replace(/[^\w]/g, '').slice(0, 4);
      } catch (e2) { return '?'; }
      return tagTxt;
    }
    function parseEntries(text) {
      if (!text) return [];
      try {
        var v = JSON.parse(text), e = v && v.e;
        if (!Array.isArray(e)) return [];
        return e.filter(function (x) { return Array.isArray(x) && typeof x[0] === 'number' && typeof x[2] === 'string'; }).map(function (x) { return [x[0], String(x[1] || '').slice(0, 24), x[2].slice(0, 220)]; });
      } catch (e2) { return []; }
    }
    // Zusammenfuehren: doppelte Zeilen entfernen, nach Zeit ordnen, nach Alter, Anzahl und Groesse kuerzen.
    function merge(a, b) {
      var seen = {}, out = [], limit = Date.now() - MAX_AGE;
      a.concat(b).forEach(function (x) {
        var k = x[0] + '|' + x[1] + '|' + x[2];
        if (seen[k] || x[0] < limit) return;
        seen[k] = 1; out.push(x);
      });
      out.sort(function (p, q) { return p[0] - q[0]; });
      if (out.length > MAX_N) out = out.slice(out.length - MAX_N);
      while (out.length > 20 && JSON.stringify({ v: 1, e: out }).length > MAX_BYTES) out.shift();
      return out;
    }
    function schedule(ms) { if (timer || !on) return; timer = setTimeout(flush, ms || FLUSH_MS); }
    function offline() { try { return Net.offline(); } catch (e) { return false; } }
    function mapFrom(cp) {
      var map = {};
      Object.keys(cp || {}).forEach(function (k) { if (k.indexOf('ml_') === 0 && cp[k] != null) map[k] = String(cp[k]); });
      return map;
    }
    function setOnLocal(v) { on = !!v; try { window.localStorage.setItem('ml.log.on', on ? '1' : '0'); } catch (e) { /* nur diese Sitzung */ } ML.wsLog(on); if (!on) pend = []; }
    function flush() {
      clearTimeout(timer); timer = null;
      if (!on || !pend.length) return Promise.resolve();
      if (busy) { schedule(5000); return Promise.resolve(); }
      if (offline() || !ML.client()) { schedule(30000); return Promise.resolve(); }
      if (ML.perf.testing) { schedule(30000); return Promise.resolve(); }   // der Testlauf der Leistungsansicht aendert keine Daten
      busy = true;
      var batch = pend.splice(0);
      return call('GET', 'DisplayPreferences/' + ID, params()).then(function (r) {
        var cp = (r && r.CustomPrefs) || {};
        if (cp[KEYON] === '0') { setOnLocal(false); return null; }   // auf einem anderen Geraet ausgeschaltet
        var all = merge(parseEntries(cp[KEYE]), batch), map = mapFrom(cp);
        map[KEYE] = JSON.stringify({ v: 1, e: all });
        last = all; loaded = true;
        return call('POST', 'DisplayPreferences/' + ID, params(), { Id: ID, CustomPrefs: map });
      }).then(function () { busy = false; if (pend.length) schedule(); }, function () {
        busy = false;
        pend = batch.concat(pend).slice(-MAX_PEND);
        schedule(60000);
      });
    }
    // Beim Schliessen der Seite: nur wenn der Serverstand schon einmal gelesen wurde (sonst wuerde die Vorgeschichte ueberschrieben),
    // sonst ein normaler Schreibversuch.
    function leave() {
      if (!on || !pend.length) return;
      try {
        var c = ML.client();
        if (loaded && !busy && c && c.accessToken && !offline()) {
          var all = merge(last, pend), map = {};
          map[KEYE] = JSON.stringify({ v: 1, e: all });
          var url = c.getUrl('DisplayPreferences/' + ID, { userId: uid(), client: CLIENT }), mine = pend.slice();
          if (sendOnExit(c, url, JSON.stringify({ Id: ID, CustomPrefs: map }), function () { pend = mine.concat(pend); schedule(); })) { last = all; pend = []; return; }
        }
      } catch (e) { /* normaler Weg */ }
      flush();
    }
    function add(ts, msg) {
      if (!on || ML.perf.testing) return;
      if (msg === lastMsg && ts - lastTs < 5000) return;   // dieselbe Zeile in kurzer Folge nur einmal
      lastMsg = msg; lastTs = ts;
      pend.push([ts, tag(), msg]);
      if (pend.length > MAX_PEND) pend.shift();
      schedule();
    }
    // Gespeicherte Eintraege frisch vom Server plus die noch nicht gesendeten dieser Sitzung
    function read() {
      var mine = pend.slice();
      return call('GET', 'DisplayPreferences/' + ID, params()).then(function (r) {
        var cp = (r && r.CustomPrefs) || {};
        if (cp[KEYON] === '0' && on) setOnLocal(false);
        last = parseEntries(cp[KEYE]); loaded = true;
        return { entries: merge(last, mine), ok: true };
      }, function () { return { entries: merge([], mine), ok: false }; });
    }
    function clear() {
      pend = []; last = [];
      return call('GET', 'DisplayPreferences/' + ID, params()).then(function (r) {
        var map = mapFrom(r && r.CustomPrefs);
        delete map[KEYE];
        loaded = true;
        return call('POST', 'DisplayPreferences/' + ID, params(), { Id: ID, CustomPrefs: map });
      });
    }
    function setOn(v) {
      setOnLocal(v);
      return call('GET', 'DisplayPreferences/' + ID, params()).then(function (r) {
        var map = mapFrom(r && r.CustomPrefs);
        map[KEYON] = v ? '1' : '0';
        return call('POST', 'DisplayPreferences/' + ID, params(), { Id: ID, CustomPrefs: map });
      }, function () { /* gilt zumindest auf diesem Geraet */ });
    }
    function two(n) { return n < 10 ? '0' + n : '' + n; }
    function fmt(entries) {
      return entries.map(function (x) {
        var d = new Date(x[0]);
        return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()) + ' [' + x[1] + '] ' + x[2];
      }).join('\n');
    }
    function start() {
      if (typeof ML.dlogSink === 'function') ML.dlogSink(add);
      window.addEventListener('pagehide', leave);
      document.addEventListener('visibilitychange', function () { if (document.hidden) leave(); });
      window.addEventListener('online', function () { if (pend.length) schedule(3000); });
    }
    start();
    return { read: read, clear: clear, setOn: setOn, isOn: function () { return on; }, fmt: fmt, flush: flush, pending: function () { return pend.length; } };
  })();

  // Ansicht "Protokoll": Hinweis, Schalter, Zeilen, Kopieren, Loeschen und zwei Notausgaenge fuer einen haengenden Titel.
  function openLog() {
    var ui = makeSheet({ cls: 'ml-plog', title: t('logTitle') });
    sheetTitle(ui, t('logTitle'));
    ui.sheet.appendChild(el('div', 'ml-plog-intro', t('logIntro')));
    var onBtn = btn('ml-pill', t(Plog.isOn() ? 'logOn' : 'logOff'));
    var pre = el('pre', 'ml-plog-pre', t('logBusy'));
    var note = el('div', 'ml-plog-note');
    note.hidden = true;
    var row1 = el('div', 'ml-plog-row'), row2 = el('div', 'ml-plog-row');
    var again = btn('ml-pill', t('logRefresh')), copy = btn('ml-pill ml-primary', t('logCopy')), clr = btn('ml-pill', t('logClear'));
    row1.appendChild(onBtn); row1.appendChild(again); row1.appendChild(copy); row1.appendChild(clr);
    var reset = btn('ml-pill', t('logReset')), forget = btn('ml-pill', t('logForget'));
    row2.appendChild(reset); row2.appendChild(forget);
    ui.sheet.appendChild(row1); ui.sheet.appendChild(note); ui.sheet.appendChild(pre);
    ui.sheet.appendChild(el('div', 'ml-plog-hint', t('logRecoverHint')));
    ui.sheet.appendChild(row2);
    var text = '';
    function run() {
      pre.textContent = t('logBusy');
      Plog.read().then(function (r) {
        text = Plog.fmt(r.entries);
        pre.textContent = text || t('logEmpty');
        note.textContent = t('logLoadFailed'); note.hidden = r.ok;
        pre.scrollTop = pre.scrollHeight;
      });
    }
    onBtn.addEventListener('click', function () { Plog.setOn(!Plog.isOn()); onBtn.textContent = t(Plog.isOn() ? 'logOn' : 'logOff'); });
    again.addEventListener('click', function () { Plog.flush(); setTimeout(run, 300); });
    copy.addEventListener('click', function () {
      ML.copyPlain(text || pre.textContent).then(function () { toast(t('logCopied')); }, function () {
        try { var rg = document.createRange(); rg.selectNodeContents(pre); var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(rg); } catch (e) { /* Auswahl ist nur eine Hilfe */ }
      });
    });
    clr.addEventListener('click', function () { Plog.clear().then(function () { toast(t('logCleared')); run(); }, function () { toast(t('logResetFailed')); }); });
    reset.addEventListener('click', function () {
      ML.dlog('Wiedergabe zurücksetzen (von Hand)');
      try { OFFPLAY.stop(); } catch (e) { /* nichts lokal */ }
      withSession(function (s) { return sessionCall(s, 'Playing/Stop'); }).then(function () { toast(t('logResetDone')); Player.kick(); }, function () { toast(t('logResetFailed')); });
    });
    forget.addEventListener('click', function () {
      ML.dlog('Weiter-hören-Stand gelöscht (von Hand)');
      Resume.clear().then(function () { toast(t('logForgot')); Player.repaint(); }, function () { toast(t('logResetFailed')); });
    });
    run();
    return ui;
  }
  /* ---------- Offline-Speicher (IndexedDB im Browser des Geräts; gemeinsam für die Spotify-Ansicht und die Offline-App) ---------- */
  // Speichern: tracks (Metadaten), blobs (Audiodatei), covers (Bild), colls (Alben/Playlists/Mixe, die geladen wurden).
  // Ein Titel gehört zu null oder mehr Sammlungen (colls) und ist ggf. einzeln geladen (explicit). Er wird erst gelöscht,
  // wenn weder das eine noch das andere zutrifft.
  var MLOff = (function () {
    // Je Konto eine eigene Datenbank. Die fruehere gemeinsame ("musiclook-offline") uebernimmt einmalig das Konto, das nach dem Update
    // zuerst angemeldet ist.
    var OLD_DB = 'musiclook-offline', STORES = ['tracks', 'blobs', 'covers', 'colls'];
    var dbp = null, dbUser = '', noSpace = false;
    function ls(key, value) {
      try { if (value !== undefined) window.localStorage.setItem(key, value); return window.localStorage.getItem(key); } catch (e) { return null; }
    }
    // Wem die Downloads gerade gehoeren; ohne Anmeldung (offline) gilt die zuletzt bekannte Kennung
    function owner() {
      var id = '';
      try { id = nk(uid()); } catch (e) { id = ''; }
      if (!id) return ls('ml.off.user') || '';
      if (ls('ml.off.user') !== id) ls('ml.off.user', id);
      return id;
    }
    function openDb(name) {
      return new Promise(function (resolve, reject) {
        if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
        var r = window.indexedDB.open(name, 1);
        r.onupgradeneeded = function () {
          var d = r.result;
          if (!d.objectStoreNames.contains('tracks')) d.createObjectStore('tracks', { keyPath: 'id' });
          if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
          if (!d.objectStoreNames.contains('covers')) d.createObjectStore('covers');
          if (!d.objectStoreNames.contains('colls')) d.createObjectStore('colls', { keyPath: 'key' });
        };
        r.onsuccess = function () {
          var d = r.result;
          d.onversionchange = function () { d.close(); dbp = null; };
          resolve(d);
        };
        r.onerror = function () { reject(r.error || new Error('open failed')); };
        r.onblocked = function () { reject(new Error('blocked')); };
      });
    }
    function deleteDb(name) {
      return new Promise(function (resolve) {
        var r = window.indexedDB.deleteDatabase(name);
        r.onsuccess = r.onerror = function () { resolve(); };
      });
    }
    // Die alte Datenbank oeffnen, ohne sie anzulegen (null: es gibt keine)
    function openOld() {
      return new Promise(function (resolve, reject) {
        if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
        var r = window.indexedDB.open(OLD_DB), fresh = false;
        r.onupgradeneeded = function () { fresh = true; r.transaction.abort(); };
        r.onsuccess = function () { resolve(r.result); };
        r.onerror = function (e) { if (!fresh) { reject(r.error || new Error('open failed')); return; } if (e && e.preventDefault) e.preventDefault(); resolve(null); };
      });
    }
    // Satz fuer Satz kopieren, damit auch grosse Hoerbuecher nicht alle zugleich im Speicher liegen
    function copyDb(from, to) {
      function req(db, store, mode, fn) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction(store, mode), r = fn(t.objectStore(store));
          t.oncomplete = function () { resolve(r.result); };
          t.onerror = t.onabort = function () { reject(t.error || r.error || new Error('transaction failed')); };
        });
      }
      return STORES.reduce(function (done, store) {
        return done.then(function () { return req(from, store, 'readonly', function (os) { return os.getAllKeys(); }); }).then(function (keys) {
          return keys.reduce(function (chain, key) {
            return chain.then(function () { return req(from, store, 'readonly', function (os) { return os.get(key); }); }).then(function (value) {
              return req(to, store, 'readwrite', function (os) { return os.keyPath ? os.put(value) : os.put(value, key); });
            });
          }, Promise.resolve());
        });
      }, Promise.resolve());
    }
    // Name der Datenbank dieses Kontos; beim ersten Konto nach dem Update werden vorher die alten Downloads uebernommen. Die alte
    // Datenbank wird erst geloescht, wenn alles kopiert ist; bis dahin arbeitet dieses Konto weiter mit ihr.
    function dbName(user) {
      var mine = OLD_DB + '-' + user;
      if ((ls('ml.off.heir') || ls('ml.off.heir', user)) !== user) return Promise.resolve(mine);
      return openOld().then(function (old) {
        if (!old) return mine;
        function finish() { old.close(); window.indexedDB.deleteDatabase(OLD_DB); return mine; }
        if (ls('ml.off.moved') === '1') return finish();   // schon kopiert, nur das Loeschen stand noch aus
        return deleteDb(mine).then(function () { return openDb(mine); }).then(function (to) {
          return copyDb(old, to).then(function () { ls('ml.off.moved', '1'); to.close(); return finish(); }, function (e) {
            to.close(); old.close();
            noSpace = /quota/i.test(e ? e.name + ' ' + e.message : '');
            try { ML.dlog('Downloads: Umstellen nicht moeglich (' + (e && e.name) + '), die bisherigen bleiben'); } catch (e2) { /* nur Protokoll */ }
            return deleteDb(mine).then(function () { return OLD_DB; });
          });
        });
      });
    }
    function open() {
      var user = owner();
      if (!user) return Promise.reject(new Error('no user'));
      if (dbp && dbUser === user) return dbp;
      if (dbp) dbp.then(function (d) { d.close(); }, function () { });   // Konto gewechselt: alte Verbindung schliessen
      dbUser = user;
      function go() { return dbName(user).then(openDb); }
      var p = dbp = navigator.locks && navigator.locks.request ? navigator.locks.request('ml-offline', go) : go();   // nicht in zwei Tabs zugleich
      p.then(null, function () { if (dbp === p) dbp = null; });
      return p;
    }
    function takeNoSpace() { var v = noSpace; noSpace = false; return v; }
    // fn(tx, set): set(v) legt das Ergebnis fest; aufgelöst wird erst, wenn die Transaktion abgeschlossen ist.
    function run(stores, mode, fn) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var out, t = db.transaction(stores, mode);
          t.oncomplete = function () { resolve(out); };
          t.onerror = function () { reject(t.error || new Error('transaction failed')); };
          t.onabort = function () { reject(t.error || new Error('transaction aborted')); };
          try { fn(t, function (v) { out = v; }); } catch (e) { try { t.abort(); } catch (e2) { /* schon beendet */ } reject(e); }
        });
      });
    }
    function nk(id) { return String(id || '').replace(/-/g, '').toLowerCase(); }

    function allTracks() { return run(['tracks'], 'readonly', function (t, set) { var r = t.objectStore('tracks').getAll(); r.onsuccess = function () { set(r.result || []); }; }); }
    function allColls() { return run(['colls'], 'readonly', function (t, set) { var r = t.objectStore('colls').getAll(); r.onsuccess = function () { set(r.result || []); }; }); }
    function getTrack(id) { return run(['tracks'], 'readonly', function (t, set) { var r = t.objectStore('tracks').get(nk(id)); r.onsuccess = function () { set(r.result || null); }; }); }
    function getBlob(id) { return run(['blobs'], 'readonly', function (t, set) { var r = t.objectStore('blobs').get(nk(id)); r.onsuccess = function () { set(r.result || null); }; }); }
    function getCover(key) { return run(['covers'], 'readonly', function (t, set) { var r = t.objectStore('covers').get(String(key)); r.onsuccess = function () { set(r.result || null); }; }); }

    // Speichert (oder ergänzt) einen Titel. meta.colls / meta.explicit werden mit dem Vorhandenen zusammengeführt.
    function saveTrack(meta, blob, coverKey, coverBlob) {
      meta.id = nk(meta.id);
      return run(['tracks', 'blobs', 'covers'], 'readwrite', function (t) {
        var ts = t.objectStore('tracks');
        var g = ts.get(meta.id);
        g.onsuccess = function () {
          var old = g.result;
          var rec = {};
          Object.keys(meta).forEach(function (k) { rec[k] = meta[k]; });
          var colls = (old && old.colls ? old.colls.slice() : []);
          (meta.colls || []).forEach(function (c) { if (colls.indexOf(c) < 0) colls.push(c); });
          rec.colls = colls;
          rec.explicit = !!((old && old.explicit) || meta.explicit);
          rec.added = old && old.added ? old.added : (meta.added || Date.now());
          if (blob) { rec.size = blob.size; t.objectStore('blobs').put(blob, meta.id); }
          else if (old) { rec.size = old.size; }
          if (coverKey && coverBlob) { rec.coverKey = String(coverKey); rec.coverSize = coverBlob.size; t.objectStore('covers').put(coverBlob, String(coverKey)); }
          ts.put(rec);
        };
      });
    }
    // Hängt vorhandene Titel an eine Sammlung / markiert sie als einzeln geladen.
    function linkTracks(ids, collKey, explicit) {
      return run(['tracks'], 'readwrite', function (t) {
        var ts = t.objectStore('tracks');
        ids.forEach(function (id) {
          var g = ts.get(nk(id));
          g.onsuccess = function () {
            var rec = g.result;
            if (!rec) return;
            if (collKey && rec.colls.indexOf(collKey) < 0) rec.colls.push(collKey);
            if (explicit) rec.explicit = true;
            ts.put(rec);
          };
        });
      });
    }
    // Ergaenzt Felder eines vorhandenen Titels (z. B. Songtext), ohne die Audiodatei anzufassen.
    function updateTrack(id, patch) {
      return run(['tracks'], 'readwrite', function (t) {
        var ts = t.objectStore('tracks');
        var g = ts.get(nk(id));
        g.onsuccess = function () {
          var rec = g.result;
          if (!rec) return;
          Object.keys(patch).forEach(function (k) { rec[k] = patch[k]; });
          ts.put(rec);
        };
      });
    }
    function saveColl(c) { return run(['colls'], 'readwrite', function (t) { t.objectStore('colls').put(c); }); }

    // Löst einen Titel aus einer Sammlung (collKey) bzw. aus "einzeln geladen" (collKey = null) und löscht ihn, wenn er nirgends mehr gebraucht wird.
    function unlink(t, id, collKey) {
      var ts = t.objectStore('tracks');
      var g = ts.get(nk(id));
      g.onsuccess = function () {
        var rec = g.result;
        if (!rec) return;
        if (collKey === true) rec.colls = [];   // ganz entfernen, auch wenn der Titel ueber Listen geladen wurde
        else if (collKey) rec.colls = (rec.colls || []).filter(function (c) { return c !== collKey; });
        if (!collKey || collKey === true) rec.explicit = false;
        if (!rec.colls.length && !rec.explicit) {
          ts.delete(rec.id); t.objectStore('blobs').delete(rec.id);
          if (rec.coverKey) dropCoverIfUnused(t, rec.coverKey, rec.id);
        } else ts.put(rec);
      };
    }
    function dropCoverIfUnused(t, coverKey, exceptId) {
      var r = t.objectStore('tracks').getAll();
      r.onsuccess = function () {
        var used = (r.result || []).some(function (x) { return x.id !== exceptId && x.coverKey === coverKey; });
        if (!used) t.objectStore('covers').delete(coverKey);
      };
    }
    // Bei mehreren Titeln einer Sammlung wird erst am Ende (nach allen unlink-Läufen) aufgeräumt: Titel zählen einzeln.
    function removeColl(key) {
      return run(['tracks', 'blobs', 'covers', 'colls'], 'readwrite', function (t) {
        var cs = t.objectStore('colls');
        var g = cs.get(key);
        g.onsuccess = function () {
          var c = g.result;
          if (!c) return;
          // Titel, die nur in dieser Sammlung liegen, samt Bildern löschen; die übrigen nur aus der Sammlung lösen.
          var ts = t.objectStore('tracks');
          var all = ts.getAll();
          all.onsuccess = function () {
            var recs = all.result || [], gone = {};
            recs.forEach(function (rec) {
              if ((rec.colls || []).indexOf(key) < 0) return;
              rec.colls = rec.colls.filter(function (x) { return x !== key; });
              if (!rec.colls.length && !rec.explicit) { gone[rec.id] = true; ts.delete(rec.id); t.objectStore('blobs').delete(rec.id); }
              else ts.put(rec);
            });
            var keep = {};
            recs.forEach(function (rec) { if (!gone[rec.id] && rec.coverKey) keep[rec.coverKey] = true; });
            recs.forEach(function (rec) { if (gone[rec.id] && rec.coverKey && !keep[rec.coverKey]) { t.objectStore('covers').delete(rec.coverKey); keep[rec.coverKey] = true; } });
            cs.delete(key);
          };
        };
      });
    }
    function removeTrack(id, all) {
      return run(['tracks', 'blobs', 'covers'], 'readwrite', function (t) { unlink(t, id, all ? true : null); });
    }
    // Entfernt Titel aus einer Sammlung (z. B. wenn sie in der Playlist nicht mehr vorkommen).
    function dropFromColl(ids, key) {
      return run(['tracks', 'blobs', 'covers'], 'readwrite', function (t) { ids.forEach(function (id) { unlink(t, id, key); }); });
    }
    function clearAll() {
      return run(['tracks', 'blobs', 'covers', 'colls'], 'readwrite', function (t) {
        ['tracks', 'blobs', 'covers', 'colls'].forEach(function (s) { t.objectStore(s).clear(); });
      });
    }
    // Belegter Platz der Downloads (Audio + Bilder) und Anzahlen.
    function usage() {
      return Promise.all([allTracks(), allColls()]).then(function (res) {
        var tracks = res[0], colls = res[1], audio = 0, covers = 0, seen = {};
        tracks.forEach(function (x) {
          audio += x.size || 0;
          if (x.coverKey && !seen[x.coverKey]) { seen[x.coverKey] = true; covers += x.coverSize || 0; }
        });
        return { audio: audio, covers: covers, bytes: audio + covers, tracks: tracks.length, colls: colls.length };
      });
    }
    // Schätzung des Browsers: gesamter belegter Platz dieser Website und der verfügbare Rahmen.
    function estimate() {
      var s = navigator.storage;
      if (!s || !s.estimate) return Promise.resolve(null);
      return s.estimate().then(function (e) { return { usage: e.usage || 0, quota: e.quota || 0 }; }, function () { return null; });
    }
    function persisted() { var s = navigator.storage; return s && s.persisted ? s.persisted().then(function (v) { return !!v; }, function () { return false; }) : Promise.resolve(false); }
    function persist() { var s = navigator.storage; return s && s.persist ? s.persist().then(function (v) { return !!v; }, function () { return false; }) : Promise.resolve(false); }

    return {
      open: open, owner: owner, takeNoSpace: takeNoSpace, nk: nk, allTracks: allTracks, allColls: allColls, getTrack: getTrack, getBlob: getBlob, getCover: getCover,
      saveTrack: saveTrack, updateTrack: updateTrack, linkTracks: linkTracks, saveColl: saveColl, removeColl: removeColl, removeTrack: removeTrack,
      dropFromColl: dropFromColl, clearAll: clearAll, usage: usage, estimate: estimate, persisted: persisted, persist: persist
    };
  })();
  if (typeof module !== 'undefined' && module.exports) module.exports = MLOff;
  /* ---------- Audio-DSP: Rauschunterdrückung und De-Esser (läuft im Browser des Hörers, nicht auf dem Server) ---------- */
  // mode 'denoise': spektrale Rauschunterdrückung (STFT, adaptive Rauschschätzung, Gewinn nach "decision-directed" Wiener-Regel)
  // mode 'deess'  : Split-Band-De-Esser (Linkwitz-Riley 4. Ordnung bei 5,5 kHz; nur das Höhenband wird abgesenkt, wenn es überwiegt)
  // process(inputs, outputs, n): inputs/outputs sind Listen von Float32Array-Kanälen (wie bei einem AudioWorklet).
  function MLDspCreate(sr, mode) {
    var PI2 = 2 * Math.PI;

    function biquadCoef(type, fc, q) {
      var w0 = PI2 * fc / sr, c = Math.cos(w0), s = Math.sin(w0), al = s / (2 * q), a0 = 1 + al, b0, b1, b2;
      if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; } else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
      return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0 };
    }

    /* ---- De-Esser ---- */
    function makeDeess() {
      var q = 0.70710678, lp = biquadCoef('lp', 5500, q), hp = biquadCoef('hp', 5500, q);
      var THR = 0.28;          // Anteil der Höhen-Leistung an der Gesamtleistung, ab dem abgesenkt wird
      var EXP = 0.375;         // entspricht Verhältnis 4:1
      var GMIN = 0.35;         // höchstens etwa -9 dB
      var aTot = 1 - Math.exp(-1 / (0.15 * sr)), aAtk = 1 - Math.exp(-1 / (0.001 * sr)), aRel = 1 - Math.exp(-1 / (0.03 * sr));
      var gAtk = 1 - Math.exp(-1 / (0.0007 * sr)), gRel = 1 - Math.exp(-1 / (0.04 * sr));
      var st = [new Float64Array(8), new Float64Array(8)];   // je Kanal: lp1, lp2, hp1, hp2 (z1, z2)
      var pTot = 0, pHF = 0, g = 1, lo = [0, 0], hi = [0, 0];
      return function (inp, out, n) {
        var nch = Math.min(inp.length, out.length, 2);
        if (!nch) return;
        for (var i = 0; i < n; i++) {
          var xx = 0, hh = 0;
          for (var c = 0; c < nch; c++) {
            var z = st[c], x = inp[c][i], y;
            y = lp.b0 * x + z[0]; z[0] = lp.b1 * x - lp.a1 * y + z[1]; z[1] = lp.b2 * x - lp.a2 * y;
            var l = y;
            y = lp.b0 * l + z[2]; z[2] = lp.b1 * l - lp.a1 * y + z[3]; z[3] = lp.b2 * l - lp.a2 * y;
            lo[c] = y;
            y = hp.b0 * x + z[4]; z[4] = hp.b1 * x - hp.a1 * y + z[5]; z[5] = hp.b2 * x - hp.a2 * y;
            var h = y;
            y = hp.b0 * h + z[6]; z[6] = hp.b1 * h - hp.a1 * y + z[7]; z[7] = hp.b2 * h - hp.a2 * y;
            hi[c] = y;
            xx += x * x; hh += y * y;
          }
          xx /= nch; hh /= nch;
          pTot += aTot * (xx - pTot);
          pHF += (hh > pHF ? aAtk : aRel) * (hh - pHF);
          var tgt = 1;
          if (pTot > 1e-7) {
            var frac = pHF / pTot;
            if (frac > THR) { tgt = Math.pow(THR / frac, EXP); if (tgt < GMIN) tgt = GMIN; }
          }
          g += (tgt < g ? gAtk : gRel) * (tgt - g);
          for (var c2 = 0; c2 < nch; c2++) out[c2][i] = lo[c2] + g * hi[c2];
        }
        for (var c3 = nch; c3 < out.length; c3++) out[c3].set(out[0].subarray(0, n));
      };
    }

    /* ---- Rauschunterdrückung ---- */
    function makeDenoise() {
      var N = 1024, H = 512, K = N / 2 + 1;
      var win = new Float64Array(N), cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2), rev = new Uint16Array(N);
      var i, bits = 10;
      for (i = 0; i < N; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos(PI2 * i / N));
      for (i = 0; i < N / 2; i++) { cosT[i] = Math.cos(PI2 * i / N); sinT[i] = Math.sin(PI2 * i / N); }
      for (i = 0; i < N; i++) { var r = 0, v = i; for (var b = 0; b < bits; b++) { r = (r << 1) | (v & 1); v >>= 1; } rev[i] = r; }
      var re = new Float64Array(N), im = new Float64Array(N);
      function fft() {
        var a, j, k, size, half, step, tr, ti, wr, wi;
        for (a = 0; a < N; a++) { j = rev[a]; if (j > a) { tr = re[a]; re[a] = re[j]; re[j] = tr; tr = im[a]; im[a] = im[j]; im[j] = tr; } }
        for (size = 2; size <= N; size <<= 1) {
          half = size >> 1; step = N / size;
          for (a = 0; a < N; a += size) {
            for (j = 0, k = 0; j < half; j++, k += step) {
              wr = cosT[k]; wi = -sinT[k];
              var p = a + j, q2 = p + half;
              tr = re[q2] * wr - im[q2] * wi; ti = re[q2] * wi + im[q2] * wr;
              re[q2] = re[p] - tr; im[q2] = im[p] - ti; re[p] += tr; im[p] += ti;
            }
          }
        }
      }
      var A_PS = 0.6;                                  // Glättung der Leistung
      var RISE = Math.pow(10, 3 / 10 / (sr / H));      // Rauschschätzung darf mit ca. 3 dB/s ansteigen
      var BIAS = 1.5;                                  // Ausgleich: das Minimum unterschätzt das mittlere Rauschen
      var DD = 0.92, GMIN = 0.25;                      // Entscheidungsgesteuerte Glättung, höchstens ca. -12 dB
      var chans = [];
      function mk() {
        return {
          x: new Float32Array(N), acc: new Float32Array(N), wp: 0, hop: 0, first: true,
          ps: new Float64Array(K), nz: new Float64Array(K), a2: new Float64Array(K), g: new Float64Array(K), gs: new Float64Array(K)
        };
      }
      function frame(s) {
        var k, p, idx = s.wp;
        for (var a = 0; a < N; a++) { re[a] = s.x[idx] * win[a]; im[a] = 0; if (++idx === N) idx = 0; }
        fft();
        for (k = 0; k < K; k++) {
          p = re[k] * re[k] + im[k] * im[k];
          if (s.first) { s.ps[k] = p; s.nz[k] = Math.max(p, 1e-9); s.a2[k] = 0; }
          else {
            s.ps[k] = A_PS * s.ps[k] + (1 - A_PS) * p;
            var nz = s.nz[k], ps = s.ps[k];
            if (ps < nz) nz += 0.2 * (ps - nz); else nz = Math.min(ps, nz * RISE);
            s.nz[k] = nz = Math.max(nz, 1e-9);
          }
          var nT = s.nz[k] * BIAS, gam = p / nT, xi = DD * s.a2[k] / nT + (1 - DD) * Math.max(gam - 1, 0);
          var gk = xi / (1 + xi);
          if (gk < GMIN) gk = GMIN;
          s.g[k] = gk;
          s.a2[k] = gk * gk * p;
        }
        s.first = false;
        // Gewinn glätten: über die Frequenz (3 Punkte) und in der Zeit (schnell hoch, langsamer runter)
        for (k = 0; k < K; k++) {
          var l = k > 0 ? s.g[k - 1] : s.g[k], rr = k < K - 1 ? s.g[k + 1] : s.g[k];
          var sm = 0.25 * l + 0.5 * s.g[k] + 0.25 * rr;
          s.gs[k] += (sm > s.gs[k] ? 0.7 : 0.35) * (sm - s.gs[k]);
        }
        for (k = 0; k < K; k++) { re[k] *= s.gs[k]; im[k] *= s.gs[k]; }
        for (k = 1; k < N / 2; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; }
        // Rücktransformation (Konjugations-Trick)
        for (k = 0; k < N; k++) im[k] = -im[k];
        fft();
        idx = s.wp;
        for (var b2 = 0; b2 < N; b2++) { s.acc[idx] += re[b2] / N * win[b2]; if (++idx === N) idx = 0; }
      }
      return function (inp, out, n) {
        var nch = Math.min(inp.length, out.length, 2);
        if (!nch) return;
        while (chans.length < nch) chans.push(mk());
        for (var c = 0; c < nch; c++) {
          var s = chans[c], xin = inp[c], xout = out[c];
          for (var i2 = 0; i2 < n; i2++) {
            xout[i2] = s.acc[s.wp];
            s.acc[s.wp] = 0;
            s.x[s.wp] = xin[i2];
            if (++s.wp === N) s.wp = 0;
            if (++s.hop === H) { s.hop = 0; frame(s); }
          }
        }
        for (var c3 = nch; c3 < out.length; c3++) out[c3].set(out[0].subarray(0, n));
      };
    }

    return { process: mode === 'deess' ? makeDeess() : makeDenoise() };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = MLDspCreate;

  /* ---------- Equalizer (laeuft im Browser per Web Audio, nicht auf dem Server) ---------- */
  var EQ = (function () {
    var BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    var BAND_LABEL = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
    var MAXDB = 12;
    var PRESETS = [
      { id: 'flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], deess: false, denoise: false },
      { id: 'music', bands: [3, 2.5, 1.5, 0, -0.5, -0.5, 0, 1.5, 2.5, 2], deess: false, denoise: false },
      { id: 'sermon', bands: [-12, -8, -3, 0, 1, 2.5, 3, 2, -1, -4], deess: true, denoise: true },
      { id: 'audiobook', bands: [-5, -3, 0, 1, 1.5, 2, 2, 1, -1, -3], deess: true, denoise: false },
      { id: 'bass', bands: [6, 5, 3, 1, 0, 0, 0, 0, 0, 0], deess: false, denoise: false },
      { id: 'treble', bands: [0, 0, 0, 0, 0, 0, 1, 3, 5, 6], deess: false, denoise: false }
    ];
    var KEY = 'ml.eq';
    var AC = window.AudioContext || window.webkitAudioContext;

    function isIOS() {
      var ua = String(navigator.userAgent || '');
      return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
    }
    function supported() { return !!AC && !isIOS() && typeof WeakMap === 'function'; }

    function clampBand(v) {
      v = Number(v);
      if (!isFinite(v)) v = 0;
      v = Math.round(v * 2) / 2;
      return Math.max(-MAXDB, Math.min(MAXDB, v));
    }
    function sane(s) {
      var out = { bands: [], deess: !!(s && s.deess), denoise: !!(s && s.denoise), lift: s && (+s.lift === 4 || +s.lift === 7) ? +s.lift : 0 };
      for (var i = 0; i < BANDS.length; i++) out.bands.push(clampBand(s && s.bands ? s.bands[i] : 0));
      return out;
    }
    function copy(s) { return sane(s); }
    function same(a, b) {
      if (!!a.deess !== !!b.deess || !!a.denoise !== !!b.denoise || (a.lift || 0) !== (b.lift || 0)) return false;
      for (var i = 0; i < BANDS.length; i++) if (clampBand(a.bands[i]) !== clampBand(b.bands[i])) return false;
      return true;
    }
    function flat() { return sane(PRESETS[0]); }
    function bandsActive(s) { for (var i = 0; i < s.bands.length; i++) if (s.bands[i] !== 0) return true; return false; }
    function isActive(s) { return bandsActive(s) || !!s.deess || !!s.denoise || s.lift > 0; }
    function presetOf(s) {
      var plain = Object.assign({}, s, { lift: 0 });   // die Lautheit gehoert nicht zur Voreinstellung
      for (var i = 0; i < PRESETS.length; i++) if (same(plain, PRESETS[i])) return PRESETS[i].id;
      return 'custom';
    }

    function load() {
      try {
        var r = JSON.parse(window.localStorage.getItem(KEY) || 'null');
        if (r && r.b) return sane({ bands: r.b, deess: !!r.d, denoise: !!r.n, lift: r.l });
      } catch (e) { /* kein Speicher */ }
      return flat();
    }
    function save(s) {
      try {
        if (!isActive(s)) window.localStorage.removeItem(KEY);
        else window.localStorage.setItem(KEY, JSON.stringify({ b: s.bands, d: s.deess ? 1 : 0, n: s.denoise ? 1 : 0, l: s.lift || 0 }));
      } catch (e) { /* kein Speicher */ }
    }

    var applied = load(), live = copy(applied);
    var rigs = [], byEl = supported() ? new WeakMap() : null, building = null, retryArmed = false, listeners = [], dspFailed = false;

    function workletUrl() {
      var s = document.querySelector('script[src*="MusicLook/app.js"]');
      var v = '';
      if (s) { var m = /[?&]v=([^&]+)/.exec(s.getAttribute('src') || ''); if (m) v = '?v=' + m[1]; }
      var base = s ? s.src.replace(/app\.js(\?.*)?$/, '') : new URL('../MusicLook/', document.baseURI).href;
      return base + 'eqdsp.js' + v;
    }

    /* ---- Graph je Audio-Element ---- */
    function disc(n) { try { n.disconnect(); } catch (e) { /* war nicht verbunden */ } }

    function ensureEqNodes(rig) {
      if (rig.eq) return;
      var ctx = rig.ctx;
      rig.eq = BANDS.map(function (f, i) {
        var n = ctx.createBiquadFilter();
        n.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking';
        n.frequency.value = i === 0 ? 45 : i === BANDS.length - 1 ? 11000 : f;
        if (n.type === 'peaking') n.Q.value = 1.4;
        n.gain.value = 0;
        return n;
      });
      rig.trim = ctx.createGain();
      rig.trim.gain.value = 1;
      for (var i = 0; i < rig.eq.length - 1; i++) rig.eq[i].connect(rig.eq[i + 1]);
      rig.eq[rig.eq.length - 1].connect(rig.trim);
    }

    // Lautheit anheben: Verstaerkung, davor/danach um K verschoben, damit der Begrenzer (Schwelle <= 0 dB) auf den Pegel NACH Jellyfins eigener
    // Verstaerkung (Angleichung) wirkt: Ausgang darf nicht ueber -1 dBFS steigen. Jellyfins Knoten steht hinter diesem Teil der Kette.
    function ensureLiftNodes(rig) {
      if (rig.lift) return;
      var ctx = rig.ctx;
      rig.lift = ctx.createGain();
      rig.lim = ctx.createDynamicsCompressor();
      rig.lim.knee.value = 0; rig.lim.ratio.value = 20; rig.lim.attack.value = 0.003; rig.lim.release.value = 0.1;
      rig.liftBack = ctx.createGain();
      rig.lift.connect(rig.lim); rig.lim.connect(rig.liftBack);
    }
    function jellyGainDb(rig) {
      for (var i = 0; i < rig.dests.length; i++) {
        var g = rig.dests[i] && rig.dests[i].gain;
        if (g && typeof g.value === 'number' && g.value > 0) return 20 * Math.log10(g.value);
      }
      return 0;
    }
    function applyLift(rig, fresh) {
      if (!rig.lift || !(live.lift > 0)) return;
      var c = -1 - jellyGainDb(rig), k = Math.max(0, c);
      var th = Math.max(-100, Math.min(0, c - k));
      // Der Kompressor-Knoten hebt seinen Ausgang selbst an (Web-Audio-Vorgabe: (1/Ausgang bei 0 dBFS)^0,6); das wird hier abgezogen.
      var makeup = -0.6 * (th + (0 - th) / 20);
      var gl = Math.pow(10, (live.lift - k) / 20), gb = Math.pow(10, (k - makeup) / 20);
      if (fresh) { rig.lift.gain.value = gl; rig.liftBack.gain.value = gb; rig.lim.threshold.value = th; }
      else { setParam(rig.lift.gain, gl, rig.ctx); setParam(rig.liftBack.gain, gb, rig.ctx); setParam(rig.lim.threshold, th, rig.ctx); }
    }

    // Betrag (dB) eines Filters der Kette bei der Frequenz f (RBJ-Formeln wie in der Web-Audio-Spezifikation)
    function filterDb(type, f0, q, gainDb, f, sr) {
      var A = Math.pow(10, gainDb / 40), w0 = 2 * Math.PI * f0 / sr, cs = Math.cos(w0), sn = Math.sin(w0), b0, b1, b2, a0, a1, a2, al, sa;
      if (type === 'peaking') {
        al = sn / (2 * q);
        b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A;
      } else {
        al = sn / Math.SQRT2; sa = 2 * Math.sqrt(A) * al;
        if (type === 'lowshelf') {
          b0 = A * ((A + 1) - (A - 1) * cs + sa); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - sa);
          a0 = (A + 1) + (A - 1) * cs + sa; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - sa;
        } else {
          b0 = A * ((A + 1) + (A - 1) * cs + sa); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - sa);
          a0 = (A + 1) - (A - 1) * cs + sa; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - sa;
        }
      }
      var w = 2 * Math.PI * f / sr, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
      var nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2), dr = a0 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
      return 10 * Math.log((nr * nr + ni * ni) / (dr * dr + di * di)) / Math.LN10;
    }

    // Vorverstaerkung: gleicht die groesste Anhebung der Kurve aus, damit nichts uebersteuert (aus den Sollwerten berechnet)
    function trimFor(rig, s) {
      var peak = 0, N = 64, sr = rig.ctx.sampleRate || 44100;
      for (var i = 0; i < N; i++) {
        var f = 20 * Math.pow(1000, i / (N - 1)), sum = 0;
        for (var k = 0; k < BANDS.length; k++) {
          if (!s.bands[k]) continue;
          var last = k === BANDS.length - 1;
          sum += filterDb(k === 0 ? 'lowshelf' : last ? 'highshelf' : 'peaking', k === 0 ? 45 : last ? 11000 : BANDS[k], 1.4, s.bands[k], f, sr);
        }
        if (sum > peak) peak = sum;
      }
      return Math.pow(10, -0.8 * Math.min(peak, 24) / 20);
    }

    function setParam(p, v, ctx) {
      try { p.setTargetAtTime(v, ctx.currentTime, 0.02); } catch (e) { p.value = v; }
    }

    function configure(rig) {
      var s = live, ctx = rig.ctx;
      if (bandsActive(s)) {
        var fresh = !rig.eq;
        ensureEqNodes(rig);
        for (var i = 0; i < rig.eq.length; i++) {
          if (fresh) rig.eq[i].gain.value = s.bands[i]; else setParam(rig.eq[i].gain, s.bands[i], ctx);
        }
        var tr = trimFor(rig, s);
        if (fresh) rig.trim.gain.value = tr; else setParam(rig.trim.gain, tr, ctx);
      }
      if (s.lift > 0) { var freshL = !rig.lift; ensureLiftNodes(rig); applyLift(rig, freshL); }
      if (s.denoise && !rig.A) startDsp(rig, 'denoise');
      if (s.deess && !rig.B) startDsp(rig, 'deess');
      wire(rig);
    }

    function wire(rig) {
      var s = live, k, head;
      disc(rig.in); disc(rig.out);
      if (rig.trim) disc(rig.trim);   // die Filterkette selbst bleibt verbunden; nur Anfang und Ende werden neu gesetzt
      if (rig.A) disc(rig.A);
      if (rig.B) disc(rig.B);
      if (rig.liftBack) disc(rig.liftBack);
      var useA = s.denoise && rig.A, useEq = bandsActive(s) && rig.eq, useB = s.deess && rig.B, useL = s.lift > 0 && rig.lift;
      if (!useA && !useEq && !useB && !useL) rig.in.connect(rig.out);
      else {
        head = rig.in;
        if (useA) { head.connect(rig.A); head = rig.A; }
        if (useEq) { head.connect(rig.eq[0]); head = rig.trim; }
        if (useB) { head.connect(rig.B); head = rig.B; }
        if (useL) { head.connect(rig.lift); head = rig.liftBack; }
        head.connect(rig.out);
      }
      for (k = 0; k < rig.dests.length; k++) { try { rig.out.connect(rig.dests[k]); } catch (e) { /* anderer Kontext */ } }
    }

    function startDsp(rig, mode) {
      var ctx = rig.ctx, slot = mode === 'denoise' ? 'A' : 'B', flag = '_' + slot;
      if (rig[flag]) return;
      rig[flag] = true;
      function fallback() {
        if (typeof ctx.createScriptProcessor !== 'function') throw new Error('kein ScriptProcessor');
        var sp = ctx.createScriptProcessor(2048, 2, 2), dsp = MLDspCreate(ctx.sampleRate, mode);
        sp.onaudioprocess = function (e) {
          var ib = e.inputBuffer, ob = e.outputBuffer;
          var ins = [ib.getChannelData(0), ib.getChannelData(ib.numberOfChannels > 1 ? 1 : 0)];
          var outs = [ob.getChannelData(0), ob.getChannelData(ob.numberOfChannels > 1 ? 1 : 0)];
          dsp.process(ins, outs, ib.length);
        };
        rig.dspKind = 'script';
        return sp;
      }
      var p;
      if (ctx.audioWorklet && typeof AudioWorkletNode === 'function') {
        if (!rig.wlp) rig.wlp = ctx.audioWorklet.addModule(workletUrl());
        p = rig.wlp.then(function () {
          var n = new AudioWorkletNode(ctx, 'ml-dsp', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: { mode: mode } });
          rig.dspKind = 'worklet';
          return n;
        }).then(null, function () { return fallback(); });
      } else {
        p = new Promise(function (resolve) { resolve(fallback()); });
      }
      p.then(function (node) {
        rig[slot] = node;
        wire(rig);
      }, function () {
        rig[flag] = false;
        dspFailed = true;
        rig.dspKind = 'none';
        listeners.forEach(function (fn) { try { fn('dsp-failed'); } catch (e) { /* ignorieren */ } });
      });
    }

    function adopt(mediaEl, ctx, node, own) {
      var rig = { el: mediaEl, ctx: ctx, src: node, dests: [], own: !!own, in: ctx.createGain(), out: ctx.createGain(), eq: null, trim: null, A: null, B: null, dspKind: '' };
      var origConnect = node.connect, origDisconnect = node.disconnect;
      origConnect.call(node, rig.in);
      node.connect = function (dest) {
        if (dest && dest.context === ctx && typeof dest.connect === 'function') {
          if (rig.dests.indexOf(dest) < 0) rig.dests.push(dest);
          wire(rig);
          return dest;
        }
        return origConnect.apply(node, arguments);
      };
      node.disconnect = function (dest) {
        if (dest === undefined) rig.dests.length = 0;
        else {
          var i = rig.dests.indexOf(dest);
          if (i < 0) return origDisconnect.apply(node, arguments);
          rig.dests.splice(i, 1);
        }
        wire(rig);
      };
      byEl.set(mediaEl, rig);
      rigs.push(rig);
      wire(rig);
      configure(rig);
      return rig;
    }

    function patch() {
      if (!AC || !AC.prototype || typeof AC.prototype.createMediaElementSource !== 'function' || !byEl) return;
      if (AC.prototype.createMediaElementSource.__ml) return;
      var orig = AC.prototype.createMediaElementSource;
      var wrapped = function (mediaEl) {
        var known = mediaEl && byEl.get(mediaEl);
        if (known) return known.src;   // Element ist schon verbunden: denselben Knoten zurueckgeben statt eines Fehlers
        var node = orig.apply(this, arguments);
        try {
          if (mediaEl && mediaEl.classList && mediaEl.classList.contains('mediaPlayerAudio')) adopt(mediaEl, this, node, false);
        } catch (e) { if (window.console) console.error('Music Look Equalizer', e); }
        return node;
      };
      wrapped.__ml = true;
      AC.prototype.createMediaElementSource = wrapped;
    }

    function findEl() { return document.querySelector('audio.mediaPlayerAudio'); }

    // Verbindet das Audio-Element mit einem eigenen Kontext (falls Jellyfin das nicht schon getan hat).
    // Nur wenn der Kontext laeuft: ein Element, das einmal in einen stehenden Kontext geleitet wurde, bliebe stumm.
    function ensureRig() {
      if (!supported()) return Promise.resolve(null);
      var el = findEl();
      if (!el) return Promise.resolve(null);
      var known = byEl.get(el);
      if (known) return Promise.resolve(known);
      if (building) return building;
      building = new Promise(function (resolve) {
        var ctx, done = false;
        try { ctx = new AC({ latencyHint: 'playback' }); } catch (e) { try { ctx = new AC(); } catch (e2) { resolve(null); return; } }
        function go() {
          if (done) return;
          done = true;
          var have = byEl.get(el);
          if (have) { try { ctx.close(); } catch (e) { /* ignorieren */ } resolve(have); return; }
          if (ctx.state !== 'running') { try { ctx.close(); } catch (e) { /* ignorieren */ } armRetry(); resolve(null); return; }
          try {
            var node = ctx.createMediaElementSource(el);
            var rig = byEl.get(el);
            if (!rig) { rig = adopt(el, ctx, node, true); }
            rig.own = true;
            node.connect(ctx.destination);
            resolve(rig);
          } catch (e) {
            try { ctx.close(); } catch (e3) { /* ignorieren */ }
            resolve(null);
          }
        }
        if (ctx.state === 'running') { go(); return; }
        var p = ctx.resume && ctx.resume();
        if (p && p.then) p.then(go, go);
        setTimeout(go, 450);
      }).then(function (r) { building = null; return r; });
      return building;
    }

    function armRetry() {
      if (retryArmed) return;
      retryArmed = true;
      function again() {
        document.removeEventListener('pointerdown', again, true);
        document.removeEventListener('keydown', again, true);
        retryArmed = false;
        if (isActive(live)) ensureRig();
      }
      document.addEventListener('pointerdown', again, true);
      document.addEventListener('keydown', again, true);
    }

    function refresh() {
      rigs.forEach(function (rig) { configure(rig); });
      if (isActive(live)) {
        ensureRig().then(function (r) { if (r) configure(r); });
      }
    }

    function notify(what) { listeners.forEach(function (fn) { try { fn(what); } catch (e) { /* ignorieren */ } }); }

    function setLive(s) { live = sane(s); refresh(); }
    function commit(s) { applied = sane(s); save(applied); live = copy(applied); refresh(); notify('applied'); }
    function revert() { live = copy(applied); refresh(); }

    // Gespeicherte Einstellung wirkt, sobald das Audio-Element zu spielen beginnt (Jellyfin bekommt kurz Zeit, es selbst zu verbinden)
    function onPlay(e) {
      var t0 = e && e.target;
      if (!t0 || !t0.classList || !t0.classList.contains('mediaPlayerAudio') || !isActive(live)) return;
      rigs.forEach(function (r) { applyLift(r); });   // Jellyfin hat fuer den neuen Titel seine Verstaerkung gesetzt: Begrenzer nachfuehren
      setTimeout(function () { if (isActive(live)) ensureRig().then(function (r) { if (r) configure(r); }); }, 500);
    }

    if (supported()) {
      patch();
      document.addEventListener('play', onPlay, true);
    }

    return {
      supported: supported, isIOS: isIOS, PRESETS: PRESETS, BANDS: BANDS, BAND_LABEL: BAND_LABEL, MAXDB: MAXDB,
      load: function () { return copy(applied); }, live: function () { return copy(live); },
      setLive: setLive, commit: commit, revert: revert,
      same: same, isActive: isActive, presetOf: presetOf, flat: flat, copy: copy, clampBand: clampBand,
      onChange: function (fn) { listeners.push(fn); },
      status: function () {
        var kind = '';
        rigs.forEach(function (r) { if (r.dspKind) kind = r.dspKind; });
        return { supported: supported(), ios: isIOS(), rigs: rigs.length, dsp: kind, dspFailed: dspFailed, ctx: rigs.length ? rigs[rigs.length - 1].ctx.state : '' };
      },
      _rigs: rigs, _ensure: ensureRig
    };
  })();

  /* ---------- Equalizer: Bedienung ---------- */
  function openEqualizer() {
    var applied = EQ.load(), draft = EQ.load(), committed = false;
    var ui2 = makeSheet({
      cls: 'ml-menu ml-eq', title: t('eqTitle'),
      onClose: function () { if (!committed) EQ.revert(); }
    });
    var sheet = ui2.sheet;
    var head = el('div', 'ml-menu-head');
    head.appendChild(icon('equalizer'));
    var txt = el('div', 'ml-menu-text');
    txt.appendChild(el('div', 'ml-menu-title', t('eqTitle')));
    head.appendChild(txt);
    sheet.appendChild(head);

    var okEngine = EQ.supported();
    var note = el('div', 'ml-sheet-note ml-eq-note');
    function setNote() {
      var m = '';
      if (!okEngine) m = EQ.isIOS() ? t('eqIOS') : t('eqUnsupported');
      else if (typeof Player !== 'undefined' && Player.targetId && Player.targetId()) m = t('eqRemote');
      else if (EQ.status().dspFailed) m = t('eqNoDsp');
      else m = t('eqSub');
      note.textContent = m;
    }
    setNote();
    sheet.appendChild(note);

    var body = el('div', 'ml-eq-body' + (okEngine ? '' : ' ml-eq-off'));
    sheet.appendChild(body);

    // Voreinstellungen
    var chips = el('div', 'ml-eq-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', t('eqPresets'));
    var chipBtns = {};
    EQ.PRESETS.forEach(function (p) {
      var b = btn('ml-eq-chip');
      b.textContent = t('eq_' + p.id);
      b.addEventListener('click', function () {
        var keepLift = draft.lift;
        draft = EQ.copy(p); draft.lift = keepLift;   // Voreinstellungen aendern die Lautheit nicht
        syncAll();
        changed();
      });
      chipBtns[p.id] = b;
      chips.appendChild(b);
    });
    var customChip = el('span', 'ml-eq-chip ml-eq-custom', t('eq_custom'));
    chips.appendChild(customChip);
    body.appendChild(chips);

    // Baender
    var bandsBox = el('div', 'ml-eq-bands');
    bandsBox.setAttribute('role', 'group');
    var sliders = [];
    function fmtDb(v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(Math.abs(v % 1) ? 1 : 0).replace('.', LANG === 'de' ? ',' : '.'); }
    EQ.BANDS.forEach(function (f, i) {
      var col = el('div', 'ml-eq-band');
      var val = el('div', 'ml-eq-val', '0');
      var sl = el('div', 'ml-eq-slider');
      sl.tabIndex = okEngine ? 0 : -1;
      sl.setAttribute('role', 'slider');
      sl.setAttribute('aria-orientation', 'vertical');
      sl.setAttribute('aria-valuemin', String(-EQ.MAXDB));
      sl.setAttribute('aria-valuemax', String(EQ.MAXDB));
      sl.setAttribute('aria-label', EQ.BAND_LABEL[i] + ' Hz');
      var rail = el('div', 'ml-eq-rail');
      var fill = el('div', 'ml-eq-fill');
      var knob = el('div', 'ml-eq-knob');
      add(rail, fill, knob);
      sl.appendChild(rail);
      var lab = el('div', 'ml-eq-freq', EQ.BAND_LABEL[i]);
      add(col, val, sl, lab);
      bandsBox.appendChild(col);
      var o = { sl: sl, val: val, fill: fill, knob: knob, i: i };
      sliders.push(o);

      function paintBand() {
        var v = draft.bands[i], pct = (EQ.MAXDB - v) / (2 * EQ.MAXDB) * 100;
        knob.style.top = pct + '%';
        if (v >= 0) { fill.style.top = pct + '%'; fill.style.bottom = '50%'; } else { fill.style.top = '50%'; fill.style.bottom = (100 - pct) + '%'; }
        val.textContent = fmtDb(v);
        sl.setAttribute('aria-valuenow', String(v));
        sl.setAttribute('aria-valuetext', fmtDb(v) + ' dB');
        val.classList.toggle('ml-zero', v === 0);
      }
      o.paint = paintBand;
      function fromPointer(e) {
        var r = rail.getBoundingClientRect();
        var y = Math.max(0, Math.min(r.height, e.clientY - r.top));
        draft.bands[i] = EQ.clampBand(EQ.MAXDB - y / r.height * 2 * EQ.MAXDB);
        paintBand();
      }
      var dragging = false;
      sl.addEventListener('pointerdown', function (e) {
        if (!okEngine || (e.button !== undefined && e.button > 0)) return;
        dragging = true;
        try { sl.setPointerCapture(e.pointerId); } catch (err) { /* ignorieren */ }
        sl.classList.add('ml-drag');
        fromPointer(e);
        e.preventDefault();
        sl.focus({ preventScroll: true });
      });
      sl.addEventListener('pointermove', function (e) { if (dragging) fromPointer(e); });
      function release() {
        if (!dragging) return;
        dragging = false;
        sl.classList.remove('ml-drag');
        syncChips();
        changed();   // erst nach dem Loslassen wird die Aenderung hoerbar
      }
      sl.addEventListener('pointerup', release);
      sl.addEventListener('pointercancel', release);
      sl.addEventListener('lostpointercapture', release);
      sl.addEventListener('dblclick', function () { if (!okEngine) return; draft.bands[i] = 0; paintBand(); syncChips(); changed(); });
      var keyTimer = null;
      sl.addEventListener('keydown', function (e) {
        if (!okEngine) return;
        var d = 0, step = e.shiftKey ? 3 : 0.5;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') d = step;
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') d = -step;
        else if (e.key === 'PageUp') d = 3; else if (e.key === 'PageDown') d = -3;
        else if (e.key === 'Home') { draft.bands[i] = EQ.MAXDB; d = 0; paintBand(); }
        else if (e.key === 'End') { draft.bands[i] = -EQ.MAXDB; d = 0; paintBand(); }
        else return;
        e.preventDefault();
        if (d) draft.bands[i] = EQ.clampBand(draft.bands[i] + d);
        paintBand(); syncChips();
        clearTimeout(keyTimer);
        keyTimer = setTimeout(changed, 350);
      });
    });
    body.appendChild(bandsBox);

    // Schalter
    function makeSwitch(key, titleKey, subKey) {
      var row = btn('ml-eq-switch');
      row.setAttribute('role', 'switch');
      var tx = el('div', 'ml-eq-switch-text');
      tx.appendChild(el('div', 'ml-eq-switch-title', t(titleKey)));
      tx.appendChild(el('div', 'ml-eq-switch-sub', t(subKey)));
      var knobWrap = el('span', 'ml-eq-toggle');
      knobWrap.appendChild(el('span', 'ml-eq-toggle-dot'));
      add(row, tx, knobWrap);
      row.addEventListener('click', function () {
        if (!okEngine) return;
        draft[key] = !draft[key];
        paintSwitch();
        syncChips();
        changed();
      });
      function paintSwitch() {
        row.setAttribute('aria-checked', draft[key] ? 'true' : 'false');
        row.classList.toggle('ml-on', !!draft[key]);
      }
      row._paint = paintSwitch;
      body.appendChild(row);
      return row;
    }
    var swDeess = makeSwitch('deess', 'eqDeess', 'eqDeessSub');
    var swDenoise = makeSwitch('denoise', 'eqDenoise', 'eqDenoiseSub');

    // Lautheit anheben (Aus / +4 dB wie Spotify / +7 dB laut)
    var liftBox = el('div', 'ml-eq-lift');
    liftBox.appendChild(el('div', 'ml-eq-switch-title', t('eqLift')));
    liftBox.appendChild(el('div', 'ml-eq-switch-sub', t('eqLiftSub')));
    var liftRow = el('div', 'ml-eq-chips');
    liftRow.setAttribute('role', 'group');
    liftRow.setAttribute('aria-label', t('eqLift'));
    var liftBtns = [[0, 'eqLiftOff'], [4, 'eqLift4'], [7, 'eqLift7']].map(function (o) {
      var b = btn('ml-eq-chip'); b.textContent = t(o[1]); b.dataset.lift = o[0];
      b.addEventListener('click', function () { if (!okEngine) return; draft.lift = o[0]; paintLift(); changed(); });
      liftRow.appendChild(b);
      return b;
    });
    function paintLift() {
      liftBtns.forEach(function (b) { var on = +b.dataset.lift === (draft.lift || 0); b.classList.toggle('ml-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    }
    liftBox.appendChild(liftRow);
    body.appendChild(liftBox);

    // Luecken ueberspringen (Stille am Anfang/Ende der Titel); wirkt sofort und gilt fuer dieses Geraet
    var gapRow = btn('ml-eq-switch ml-gap-switch');
    gapRow.setAttribute('role', 'switch');
    var gapTx = el('div', 'ml-eq-switch-text');
    gapTx.appendChild(el('div', 'ml-eq-switch-title', t('gapTitle')));
    var gapSub = el('div', 'ml-eq-switch-sub', t('gapSub'));
    gapTx.appendChild(gapSub);
    var gapKnob = el('span', 'ml-eq-toggle');
    gapKnob.appendChild(el('span', 'ml-eq-toggle-dot'));
    add(gapRow, gapTx, gapKnob);
    function paintGap() { gapRow.setAttribute('aria-checked', Gapskip.on() ? 'true' : 'false'); gapRow.classList.toggle('ml-on', Gapskip.on()); }
    gapRow.addEventListener('click', function () { Gapskip.set(!Gapskip.on()); paintGap(); });
    paintGap();
    body.appendChild(gapRow);
    Gapskip.status().then(function (n) { gapSub.textContent = t('gapSub') + ' ' + (n == null ? t('gapNoServer') : t('gapMeasured', n)); });

    // Aktionen
    var actions = el('div', 'ml-eq-actions');
    var bReset = btn('ml-eq-btn ml-eq-reset'); bReset.textContent = t('eqReset');
    var bCancel = btn('ml-eq-btn ml-eq-cancel'); bCancel.textContent = t('cancel');
    var bApply = btn('ml-eq-btn ml-eq-apply'); bApply.textContent = t('eqApply');
    add(actions, bReset, el('span', 'ml-eq-spacer'), bCancel, bApply);
    sheet.appendChild(actions);

    function syncChips() {
      var id = EQ.presetOf(draft);
      Object.keys(chipBtns).forEach(function (k) {
        chipBtns[k].classList.toggle('ml-on', k === id);
        chipBtns[k].setAttribute('aria-pressed', k === id ? 'true' : 'false');
      });
      customChip.hidden = id !== 'custom';
    }
    function syncAll() {
      sliders.forEach(function (o) { o.paint(); });
      swDeess._paint(); swDenoise._paint();
      paintLift();
      syncChips();
    }
    function changed() {
      draft = EQ.copy(draft);
      if (okEngine) EQ.setLive(draft);
      var dirty = !EQ.same(draft, applied);
      bApply.disabled = !dirty;
      bApply.classList.toggle('ml-disabled', !dirty);
      setNote();
    }
    bReset.addEventListener('click', function () {
      if (!okEngine) return;
      draft = EQ.flat();
      syncAll();
      changed();
    });
    bCancel.addEventListener('click', function () { ui2.close(); });
    bApply.addEventListener('click', function () {
      if (!okEngine || EQ.same(draft, applied)) { ui2.close(); return; }
      EQ.commit(draft);
      committed = true;
      toast(t('eqApplied'));
      ui2.close();
    });
    if (!okEngine) { bReset.disabled = true; bApply.disabled = true; bApply.classList.add('ml-disabled'); }
    syncAll();
    changed();
    // changed() hat bei unveraenderten Werten nichts zu tun; sicherheitshalber Live-Zustand = gespeicherter Zustand
    if (okEngine) EQ.setLive(draft);
  }

  /* ---------- QR-Code (lokal erzeugt, ohne Anfrage ins Netz) ----------
     Byte-Modus, Fehlerkorrektur L oder M, Version 1-40. Gibt eine Matrix aus true/false zurueck bzw. ein SVG. */
  var QR = (function () {
    var ECC_PER_BLOCK = {
      L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
      M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28]
    };
    var NUM_BLOCKS = {
      L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
      M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49]
    };
    var FORMAT_BITS = { L: 1, M: 0 };

    function rawModules(v) {
      var r = (16 * v + 128) * v + 64;
      if (v >= 2) { var n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
      return r;
    }
    function dataCodewords(v, e) { return Math.floor(rawModules(v) / 8) - ECC_PER_BLOCK[e][v] * NUM_BLOCKS[e][v]; }

    // Reed-Solomon ueber GF(256), Polynom 0x11D
    function gfMul(x, y) { var z = 0; for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z & 255; }
    function rsGenerator(deg) {
      var res = [], i, j;
      for (i = 0; i < deg - 1; i++) res.push(0);
      res.push(1);
      var root = 1;
      for (i = 0; i < deg; i++) {
        for (j = 0; j < res.length; j++) { res[j] = gfMul(res[j], root); if (j + 1 < res.length) res[j] ^= res[j + 1]; }
        root = gfMul(root, 2);
      }
      return res;
    }
    function rsRemainder(data, gen) {
      var res = gen.map(function () { return 0; });
      data.forEach(function (b) {
        var f = b ^ res.shift();
        res.push(0);
        gen.forEach(function (c, i) { res[i] ^= gfMul(c, f); });
      });
      return res;
    }

    function utf8(str) {
      var out = [], s = unescape(encodeURIComponent(String(str)));
      for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
      return out;
    }

    function build(text, level) {
      var e = level === 'M' ? 'M' : 'L', bytes = utf8(text), v, bits;
      for (v = 1; v <= 40; v++) {
        var cap = dataCodewords(v, e) * 8, ccBits = v < 10 ? 8 : 16;
        if (4 + ccBits + bytes.length * 8 <= cap) break;
      }
      if (v > 40) return null;
      bits = [];
      function put(val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
      put(4, 4); put(bytes.length, v < 10 ? 8 : 16);
      bytes.forEach(function (b) { put(b, 8); });
      var capBits = dataCodewords(v, e) * 8;
      put(0, Math.min(4, capBits - bits.length));
      while (bits.length % 8) bits.push(0);
      for (var pad = 0xEC; bits.length < capBits; pad ^= 0xEC ^ 0x11) put(pad, 8);
      var data = [];
      for (var i = 0; i < bits.length; i += 8) { var byte = 0; for (var k = 0; k < 8; k++) byte = (byte << 1) | bits[i + k]; data.push(byte); }

      // Bloecke, Fehlerkorrektur, Verschraenkung
      var nb = NUM_BLOCKS[e][v], eccLen = ECC_PER_BLOCK[e][v], raw = Math.floor(rawModules(v) / 8);
      var shortCount = nb - raw % nb, shortLen = Math.floor(raw / nb), blocks = [], gen = rsGenerator(eccLen), pos = 0, b;
      for (b = 0; b < nb; b++) {
        var len = shortLen - eccLen + (b < shortCount ? 0 : 1), d = data.slice(pos, pos + len);
        pos += len;
        blocks.push({ d: d, ecc: rsRemainder(d, gen) });
      }
      var all = [], maxLen = shortLen - eccLen + 1;
      for (i = 0; i < maxLen; i++) blocks.forEach(function (bl) { if (i < bl.d.length) all.push(bl.d[i]); });
      for (i = 0; i < eccLen; i++) blocks.forEach(function (bl) { all.push(bl.ecc[i]); });

      // Matrix
      var size = v * 4 + 17, m = [], fn = [], r, c;
      for (r = 0; r < size; r++) { m.push(new Array(size).fill(false)); fn.push(new Array(size).fill(false)); }
      function setF(x, y, dark) { if (x >= 0 && y >= 0 && x < size && y < size) { m[y][x] = dark; fn[y][x] = true; } }
      for (i = 0; i < size; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
      function finder(cx, cy) {
        for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
          var dist = Math.max(Math.abs(dx), Math.abs(dy));
          setF(cx + dx, cy + dy, dist !== 2 && dist !== 4);
        }
      }
      finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
      var apos = [];
      if (v > 1) {
        var na = Math.floor(v / 7) + 2, step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (na * 2 - 2)) * 2;
        apos = [6];
        for (var p = size - 7; apos.length < na; p -= step) apos.splice(1, 0, p);
      }
      apos.forEach(function (ax, i1) {
        apos.forEach(function (ay, i2) {
          if ((i1 === 0 && i2 === 0) || (i1 === 0 && i2 === apos.length - 1) || (i1 === apos.length - 1 && i2 === 0)) return;
          for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) setF(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        });
      });
      function formatBits(mask) {
        var d = (FORMAT_BITS[e] << 3) | mask, rem = d, q;
        for (q = 0; q < 10; q++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        return ((d << 10) | rem) ^ 0x5412;
      }
      function drawFormat(mask) {
        var f = formatBits(mask), q;
        for (q = 0; q <= 5; q++) setF(8, q, ((f >>> q) & 1) !== 0);
        setF(8, 7, ((f >>> 6) & 1) !== 0); setF(8, 8, ((f >>> 7) & 1) !== 0); setF(7, 8, ((f >>> 8) & 1) !== 0);
        for (q = 9; q < 15; q++) setF(14 - q, 8, ((f >>> q) & 1) !== 0);
        for (q = 0; q < 8; q++) setF(size - 1 - q, 8, ((f >>> q) & 1) !== 0);
        for (q = 8; q < 15; q++) setF(8, size - 15 + q, ((f >>> q) & 1) !== 0);
        setF(8, size - 8, true);
      }
      drawFormat(0);
      if (v >= 7) {
        var vr = v, q;
        for (q = 0; q < 12; q++) vr = (vr << 1) ^ ((vr >>> 11) * 0x1F25);
        var vb = (v << 12) | vr;
        for (q = 0; q < 18; q++) {
          var bit = ((vb >>> q) & 1) !== 0, a = size - 11 + q % 3, bb = Math.floor(q / 3);
          setF(a, bb, bit); setF(bb, a, bit);
        }
      }
      // Daten im Zickzack
      var ai = 0;
      for (var right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (var vert = 0; vert < size; vert++) {
          for (var j = 0; j < 2; j++) {
            var x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;
            if (!fn[y][x] && ai < all.length * 8) { m[y][x] = ((all[ai >>> 3] >>> (7 - (ai & 7))) & 1) !== 0; ai++; }
          }
        }
      }
      // Maske waehlen
      function applyMask(mask) {
        for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {
          var inv;
          switch (mask) {
            case 0: inv = (x + y) % 2 === 0; break;
            case 1: inv = y % 2 === 0; break;
            case 2: inv = x % 3 === 0; break;
            case 3: inv = (x + y) % 3 === 0; break;
            case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
            case 5: inv = x * y % 2 + x * y % 3 === 0; break;
            case 6: inv = (x * y % 2 + x * y % 3) % 2 === 0; break;
            default: inv = ((x + y) % 2 + x * y % 3) % 2 === 0;
          }
          if (!fn[y][x] && inv) m[y][x] = !m[y][x];
        }
      }
      function penalty() {
        var score = 0, y, x, run, k2;
        function lineScore(get) {
          var s = 0, i2, n = size, runColor = false, runLen = 0;
          for (i2 = 0; i2 < n; i2++) {
            var col = get(i2);
            if (i2 > 0 && col === runColor) { runLen++; if (runLen === 5) s += 3; else if (runLen > 5) s++; }
            else { runColor = col; runLen = 1; }
          }
          return s;
        }
        for (y = 0; y < size; y++) score += lineScore(function (i2) { return m[y][i2]; });
        for (x = 0; x < size; x++) score += lineScore(function (i2) { return m[i2][x]; });
        for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
        var pat = [true, false, true, true, true, false, true, false, false, false, false], pat2 = pat.slice().reverse();
        function finderLike(get) {
          var s = 0;
          for (var i2 = 0; i2 + 11 <= size; i2++) {
            var a1 = true, a2 = true;
            for (k2 = 0; k2 < 11; k2++) { var g = get(i2 + k2); if (g !== pat[k2]) a1 = false; if (g !== pat2[k2]) a2 = false; }
            if (a1) s += 40; if (a2) s += 40;
          }
          return s;
        }
        for (y = 0; y < size; y++) score += finderLike(function (i2) { return m[y][i2]; });
        for (x = 0; x < size; x++) score += finderLike(function (i2) { return m[i2][x]; });
        var dark = 0;
        for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (m[y][x]) dark++;
        run = Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1;
        return score + Math.max(0, run) * 10;
      }
      var best = 0, bestScore = Infinity;
      for (var mask = 0; mask < 8; mask++) {
        applyMask(mask); drawFormat(mask);
        var sc = penalty();
        if (sc < bestScore) { bestScore = sc; best = mask; }
        applyMask(mask);   // zurueck (XOR)
      }
      applyMask(best); drawFormat(best);
      return { size: size, version: v, modules: m };
    }

    // SVG mit weissem Rand (4 Module); level 'L' (weniger dicht, besser zu scannen) oder 'M'
    function svg(text, opts) {
      opts = opts || {};
      var q = build(text, opts.level || 'L');
      if (!q) return null;
      var quiet = 4, n = q.size + quiet * 2, d = [];
      for (var y = 0; y < q.size; y++) for (var x = 0; x < q.size; x++) if (q.modules[y][x]) d.push('M' + (x + quiet) + ',' + (y + quiet) + 'h1v1h-1z');
      var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
      s.setAttribute('viewBox', '0 0 ' + n + ' ' + n);
      s.setAttribute('shape-rendering', 'crispEdges');
      s.setAttribute('role', 'img');
      var bg = document.createElementNS(ns, 'rect');
      bg.setAttribute('width', n); bg.setAttribute('height', n); bg.setAttribute('fill', '#fff');
      var p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d.join('')); p.setAttribute('fill', '#000');
      s.appendChild(bg); s.appendChild(p);
      return s;
    }
    return { build: build, svg: svg };
  })();

  /* ---------- Daten ---------- */
  var libCache = { at: 0, list: null, all: [] };
  var plCache = { at: 0, list: null }, plPending = null;

  /* Such-Aliasse (pro Konto, in den Einstellungen anlegbar): Gruppen gleichbedeutender Begriffe, z. B. "drei ???" = "drei Fragezeichen".
     Enthaelt eine Suche einen Begriff einer Gruppe, wird zusaetzlich mit jedem anderen Begriff der Gruppe gesucht und alles zusammengefuehrt;
     das gilt in beide Richtungen. */
  var Aliases = (function () {
    var groups = null, loading = null, MAXV = 6;
    function clean(v) {
      var out = [];
      (Array.isArray(v) ? v : []).forEach(function (g) {
        var terms = (Array.isArray(g) ? g : []).map(function (x) { return String(x == null ? '' : x).trim(); }).filter(Boolean);
        var seen = {};
        terms = terms.filter(function (x) { var k = x.toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; });
        if (terms.length > 1) out.push(terms);
      });
      return out;
    }
    function load() {
      if (groups) return Promise.resolve(groups);
      if (!loading) loading = Store.get('aliases', []).then(function (v) { groups = clean(v); return groups; }, function () { groups = []; return groups; });
      return loading;
    }
    function save(list) { groups = clean(list); loading = null; return Store.set('aliases', groups).then(function () { return groups; }); }
    // Suchbegriffe: der eigene zuerst, danach je einer pro Alias (Treffer ohne Beachtung der Gross-/Kleinschreibung)
    function variants(q) {
      var out = [q], lower = String(q).toLowerCase();
      (groups || []).forEach(function (g) {
        g.forEach(function (term) {
          var at = lower.indexOf(term.toLowerCase());
          if (at < 0) return;
          g.forEach(function (other) {
            if (other === term) return;
            var v = q.slice(0, at) + other + q.slice(at + term.length);
            if (out.indexOf(v) < 0 && out.length < MAXV) out.push(v);
          });
        });
      });
      return out;
    }
    return { load: load, save: save, variants: variants, list: function () { return groups || []; } };
  })();
  // Fuehrt die Ergebnisse der Suchvarianten zusammen (je Id einmal, Reihenfolge der Varianten)
  function mergeLists(lists, idOf) {
    var seen = {}, out = [];
    lists.forEach(function (l) { (l || []).forEach(function (x) { var k = nid(idOf(x)); if (k && seen[k]) return; if (k) seen[k] = 1; out.push(x); }); });
    return out;
  }
  // GET mit Such-Aliassen: params[termKey] ist der Suchbegriff, listKey das Feld der Antwort mit den Treffern
  function searchCall(path, params, termKey, listKey, idOf) {
    return Aliases.load().then(function () {
      var vs = Aliases.variants(params[termKey]);
      if (vs.length < 2) return call('GET', path, params);
      return Promise.all(vs.map(function (v, i) {
        var p = {};
        Object.keys(params).forEach(function (k) { p[k] = params[k]; });
        p[termKey] = v;
        return call('GET', path, p).catch(function (e) { if (i === 0) throw e; return null; });
      })).then(function (rs) {
        var base = rs[0] || {}, merged = mergeLists(rs.map(function (r) { return r && r[listKey]; }), idOf);
        if (params.Limit && merged.length > params.Limit) merged = merged.slice(0, params.Limit);
        var out = {};
        Object.keys(base).forEach(function (k) { out[k] = base[k]; });
        out[listKey] = merged;
        if (out.TotalRecordCount != null) out.TotalRecordCount = merged.length;
        return out;
      });
    });
  }
  function getItems(params) {
    var p = { UserId: uid() }, alias = true;
    Object.keys(params || {}).forEach(function (k) { if (k === 'NoAlias') alias = !params[k]; else p[k] = params[k]; });
    var req = alias && p.SearchTerm ? searchCall('Items', p, 'SearchTerm', 'Items', function (x) { return x.Id; }) : call('GET', 'Items', p);
    return req.then(function (r) {
      return r ? { items: r.Items || [], total: r.TotalRecordCount || 0 } : { items: [], total: 0 };
    });
  }
  function itemsOf(params) { return getItems(params).then(function (r) { return r.items; }); }

  // Ladeanzeige wie bei Spotify: duenner gruener Ring statt Jellyfins Kreisel (small: kleiner Ring ohne Abstand, z. B. in Menues)
  function loaderEl(small) {
    var box = el('div', 'ml-loader' + (small ? ' ml-loader-s' : ''));
    box.setAttribute('role', 'status');
    box.setAttribute('aria-label', t('loading'));
    box.appendChild(el('div', 'ml-spin'));
    return box;
  }

  function categoryOf(lib) {
    var cfg = ML.config();
    // Umlaute werden aufgeloest, damit "Hörbücher" und "Hoerbuecher" gleich behandelt werden.
    function norm(s) { return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss'); }
    var name = norm(lib.Name);
    function hit(list) { return (list || []).some(function (k) { return k && name.indexOf(norm(k)) >= 0; }); }
    if (hit(cfg.podcastKeywords)) return 'podcasts';
    if (hit(cfg.audiobookKeywords)) return 'audiobooks';
    return lib.CollectionType === 'music' ? 'music' : null;
  }

  // Alle Bibliotheken, die zu einem der Reiter Musik / Podcasts / Hörbücher gehören.
  function loadLibraries() {
    if (libCache.list && Date.now() - libCache.at < 120000) return Promise.resolve(libCache.list);
    return call('GET', 'Users/' + uid() + '/Views').then(function (r) {
      var out = [], all = [];
      ((r && r.Items) || []).forEach(function (lib) {
        var cat = categoryOf(lib);
        all.push({ id: lib.Id, name: lib.Name, type: lib.CollectionType || '', cat: cat || '' });
        if (cat) out.push({ id: lib.Id, name: lib.Name, type: lib.CollectionType || '', cat: cat });
      });
      libCache = { at: Date.now(), list: out, all: all };
      if (plCache.list) storeLists();
      return out;
    });
  }

  // Playlists, die der Benutzer sehen darf, samt Besitzer und Rechten (Plugin-Endpunkt) und Namen/Beschreibung (Jellyfin).
  function loadPlaylists(force) {
    if (!force && plCache.list && Date.now() - plCache.at < 30000) return Promise.resolve(plCache.list);
    if (plPending && plPending.uid === uid()) return plPending.p;   // Seite und Seitenleiste fragen gleichzeitig
    var mine = plPending = { uid: uid() };
    function done() { if (plPending === mine) plPending = null; }
    mine.p = Promise.all([
      call('GET', 'MusicLook/Playlists').catch(function () { return []; }),
      itemsOf({ IncludeItemTypes: 'Playlist', Recursive: true, MediaTypes: 'Audio', SortBy: 'SortName', Fields: 'Overview,ChildCount,DateCreated' })
    ]).then(function (res) {
      var meta = {};
      (res[0] || []).forEach(function (m) { meta[nid(m.id)] = m; });
      var list = res[1].map(function (it) {
        var m = meta[nid(it.Id)] || { ownerId: '', ownerName: '', isOwner: false, canEdit: false, isPublic: false, sharedWithMe: false, customCover: false };
        return { id: it.Id, item: it, info: m };
      });
      if (plPending === mine) { plCache = { at: Date.now(), list: list }; storeLists(); }   // inzwischen geaendert: nicht als aktuell merken
      return list;
    });
    mine.p.then(done, done);
    return mine.p;
  }

  /* ---------- Sofort anzeigen, im Hintergrund auffrischen ----------
     Waehrend eines Bibliotheksscans antwortet der Server langsam. Damit die Ansicht trotzdem sofort steht, merkt sich die App
     Playlists und Bibliotheken im Browser und zeigt beim naechsten Oeffnen zuerst den letzten Stand. */
  function storeLists() {
    try {
      var data = JSON.stringify({ uid: uid(), pls: plCache.list || [], all: libCache.all || [] });
      if (data.length < 600000) window.localStorage.setItem('ml.lists1', data);
    } catch (e) { /* Speicher voll oder gesperrt */ }
  }
  function storedLists() {
    try {
      var s = JSON.parse(window.localStorage.getItem('ml.lists1') || 'null');
      if (s && s.uid === uid() && Array.isArray(s.pls)) return s;
    } catch (e) { /* ungueltig */ }
    return null;
  }
  // Letzter bekannter Stand (Speicher oder Browser) oder null.
  /* Gefolgte Kuenstler: Jellyfin-Favoriten vom Typ Kuenstler. Sie stehen mit den Playlists in "Deine Bibliothek". */
  var followCache = { at: 0, list: null };
  function loadFollowed() {
    if (followCache.list && Date.now() - followCache.at < 30000) return Promise.resolve(followCache.list);
    return call('GET', 'Artists', { UserId: uid(), IsFavorite: true, SortBy: 'SortName', Fields: 'DateCreated' }).then(function (r) {
      followCache = { at: Date.now(), list: ((r && r.Items) || []).filter(function (a) { return a && ID_RE.test(nid(a.Id)); }) };
      return followCache.list;
    });
  }
  function followSig(list) { return (list || []).map(function (a) { return nid(a.Id) + '|' + a.Name + '|' + JSON.stringify(a.ImageTags || {}); }).join(';'); }
  function setFollow(artist, on) {
    return setFavorite(artist.Id, on).then(function () {
      artist.UserData = Object.assign({}, artist.UserData, { IsFavorite: on });
      followCache.at = 0;
      invalidatePlaylists();
    });
  }
  function peekLists() {
    var pls = plCache.list, all = libCache.all && libCache.all.length ? libCache.all : null;
    if (!pls || !all) {
      var st = storedLists();
      if (!st) return null;
      pls = pls || st.pls; all = all || st.all;
    }
    var libs = all.filter(function (l) { return l.cat; });
    return { pls: pls, libs: libs };
  }
  function plSig(list) {
    return (list || []).map(function (p) {
      return [p.id, p.item.Name, p.item.ChildCount || 0, JSON.stringify(p.item.ImageTags || {}), p.info.customCover ? 1 : 0, p.info.isOwner ? 1 : 0, p.info.isPublic ? 1 : 0].join('|');
    }).join(';');
  }
  function libSig(list) { return (list || []).map(function (l) { return l.id + '|' + l.name + '|' + l.cat; }).join(';'); }
  // pid: nur dieses Playlist-Cover neu bestimmen (z. B. nach dem Hinzufuegen eines Titels); ohne pid nur die Liste.
  function invalidatePlaylists(pid) {
    plCache.at = 0; plPending = null;
    sideDirty = true;
    scheduleSide();
    if (pid) forgetCover(pid);
  }

  // Die ersten Titel einer Playlist (eigene, schnelle Abfrage); null: nicht verfuegbar, dann zaehlt nur die ganze Liste
  var FIRST_TRACKS = 40;
  function firstTracks(id) {
    return call('GET', 'MusicLook/Playlist/' + id + '/Tracks', { limit: FIRST_TRACKS }).then(function (r) {
      return r && Array.isArray(r.Items) && r.Items.length ? r.Items : null;
    }, function () { return null; });
  }
  // Was nach den schon gezeigten Titeln kommt (fuer die Warteschlange). all: Promise der ganzen Liste
  function restIds(shown, all) {
    var have = {};
    shown.forEach(function (x) { have[nid(x.Id)] = 1; });
    return all.then(function (list) {
      var same = shown.every(function (x, i) { return list[i] && list[i].Id === x.Id; });
      return idsOf(same ? list.slice(shown.length) : list.filter(function (x) { return !have[nid(x.Id)]; }));
    });
  }
  function loadPlaylistTracks(id) {
    var out = [];
    function page(start) {
      return call('GET', 'Playlists/' + id + '/Items', { UserId: uid(), StartIndex: start, Limit: 500 }).then(function (r) {
        var items = (r && r.Items) || [];
        out = out.concat(items);
        var total = (r && r.TotalRecordCount) || 0;
        return items.length >= 500 && out.length < total && out.length < 5000 ? page(start + 500) : out;
      });
    }
    return page(0);
  }
  function loadAlbumTracks(id) {
    return itemsOf({ ParentId: id, IncludeItemTypes: 'Audio', Recursive: true, SortBy: 'ParentIndexNumber,IndexNumber,SortName', Limit: 1000 });
  }
  // libIds: nur Titel dieser Bibliotheken (z. B. nur Musik); ohne Angabe alle Lieblinge, auch Hoerbuecher und Podcasts
  // Zuletzt geherzt steht oben. Der Server merkt sich den Zeitpunkt; aeltere Herzen folgen nach Hinzufuege-Datum der Datei.
  function likedOrder(tracks, times) {
    function at(x) { return times[nid(x.Id)] || 0; }
    function added(x) { return Date.parse(x.DateCreated || '') || 0; }
    return tracks.map(function (x, i) { return { x: x, i: i }; })
      .sort(function (a, b) { return at(b.x) - at(a.x) || added(b.x) - added(a.x) || a.i - b.i; })
      .map(function (w) { return w.x; });
  }
  function loadLikedTracks(libIds) {
    var times = call('GET', 'MusicLook/Liked').then(function (r) { return r || {}; }, function () { return {}; });
    return Promise.all([loadLikedItems(libIds), times]).then(function (res) { return likedOrder(res[0], res[1]); });
  }
  function loadLikedItems(libIds) {
    var base = { IsFavorite: true, IncludeItemTypes: 'Audio,AudioBook', Recursive: true, SortBy: 'DateCreated,SortName', SortOrder: 'Descending,Ascending', Limit: 2000, Fields: 'ParentId,DateCreated' };
    if (!libIds || !libIds.length) return itemsOf(base);
    return Promise.all(libIds.map(function (id) {
      var p = {};
      Object.keys(base).forEach(function (k) { p[k] = base[k]; });
      p.ParentId = id;
      return itemsOf(p).catch(function () { return []; });
    })).then(function (lists) { return [].concat.apply([], lists); });
  }
  function loadItem(id, fields) {
    return itemsOf({ Ids: id, Fields: fields || 'Overview,ChildCount,Genres' }).then(function (a) { return a[0] || null; });
  }
  function idsOf(tracks) { return tracks.map(function (x) { return x.Id; }); }

  /* ---------- Wiedergabe (ueber die Sitzung des Web-Clients) ---------- */
  var sessCache = { at: 0, s: null }, noRemoteAt = 0;   // noRemoteAt: wann zuletzt festgestellt wurde, dass die Sitzung nicht fernsteuerbar ist
  function getSession(force) {
    // Steuert der Player gerade ein anderes Geraet (Geraete-Wechsel), gehen alle Befehle dorthin.
    var remote = typeof Player !== 'undefined' && Player && Player.commandId ? Player.commandId() : null;
    if (remote) return Promise.resolve({ Id: remote, remote: true });
    if (!force && sessCache.s && Date.now() - sessCache.at < 20000) return Promise.resolve(sessCache.s);
    return mySession().then(function (s) {
      // Direkt nach dem Oeffnen der App (oder bei kurz gestoerter Verbindung) meldet die Sitzung noch keine Fernsteuerung: dann wartet der Befehl
      // bis zu 6 Sekunden, statt ins Leere zu gehen (der Server nimmt ihn an, das Geraet fuehrt ihn aber nicht aus).
      if (!s || s.SupportsRemoteControl !== false) return s;
      if (Date.now() - noRemoteAt < 45000) return s;   // eben erst festgestellt: nicht noch einmal warten
      var tries = 4;
      ML.dlog('Sitzung ' + String(s.Id || '').slice(0, 6) + ' meldet keine Fernsteuerung');
      return (function again() {
        return new Promise(function (r) { setTimeout(r, 750); }).then(mySession).then(function (n) {
          if (n && n.SupportsRemoteControl !== false) return n;
          return tries-- > 0 ? again() : (noRemoteAt = Date.now(), n || s);
        }, function () { return tries-- > 0 ? again() : s; });
      })();
    }).then(function (s) { sessCache = { at: Date.now(), s: s }; return s; });
  }
  // Fuehrt fn mit der eigenen Sitzung aus; bei Fehlern einmal mit frisch ermittelter Sitzung.
  function withSession(fn) {
    return getSession().then(function (s) {
      if (!s) throw new Error('no session');
      return fn(s);
    }).catch(function () {
      return getSession(true).then(function (s) {
        if (!s) throw new Error('no session');
        return fn(s);
      });
    });
  }
  function sessionCall(s, path, params) { return call('POST', 'Sessions/' + s.Id + '/' + path, params || null); }

  var playIntent = null;   // { key, ids, from, row }: zuletzt von hier gestartete Playlist
  var lastUserPlayAt = 0;  // wann du zuletzt selbst etwas zum Abspielen gewaehlt hast (dann ist ein Titelwechsel kein "Ueberspringen")
  var gapNextAt = 0;       // wann der Lueckenspringer zuletzt zum naechsten Titel geschaltet hat (zaehlt als zu Ende gehoert)
  var PLAY_CHUNK = 150;   // Die Titel stehen in der Adresse; so bleibt sie unter ca. 5 KB.

  // Jellyfins Player holt die Titel eines Befehls mit Items?Ids=...: ein doppelter Titel kommt dort nur einmal zurueck, und alle Nummern
  // dahinter verrutschen. Deshalb steht in jedem Befehl jeder Titel hoechstens einmal; das zweite Exemplar beginnt einen neuen Befehl.
  function sendChunks(ids) {
    var out = [], part = [], seen = {};
    ids.forEach(function (id) {
      if (seen[nid(id)] || part.length >= PLAY_CHUNK) { out.push(part); part = []; seen = {}; }
      seen[nid(id)] = 1; part.push(id);
    });
    if (part.length) out.push(part);
    return out;
  }
  // Erster Befehl: die Titel um start herum ohne Doppelte -> { from, to } (Ausschnitt der Liste)
  function firstWindow(ids, start) {
    var seen = {}, a = start, b = start;
    while (b < ids.length && b - start < PLAY_CHUNK && !seen[nid(ids[b])]) seen[nid(ids[b++])] = 1;
    if (ids.length <= PLAY_CHUNK) while (a > 0 && !seen[nid(ids[a - 1])]) seen[nid(ids[--a])] = 1;
    return { from: a, to: b };
  }

  // Jellyfin 12.x meldet die neue Warteschlange erst beim naechsten Titelwechsel. Bis dahin gilt die hier gestartete Liste.
  var sent = null, lastServer = { ids: [], title: '' };
  function queueOf(s) { return ((s && s.NowPlayingQueue) || []).map(function (x) { return nid(x.Id); }); }
  function sameList(a, b) { return a.length === b.length && a.every(function (x, i) { return x === b[i]; }); }
  function sentRemember(gen, ids, at, s) {
    if (sent && sent.gen === gen) return;   // zweiter Startversuch derselben Liste
    var prev = [lastServer.title, sent && sent.start].filter(Boolean);   // was direkt nach dem Start noch laufen kann
    sent = ML.jamState().code ? null : { gen: gen, ids: ids.map(nid), start: nid(ids[at]), old: lastServer.ids, prev: prev, sid: s.Id, own: s.OwnId || s.Id, started: false, moved: false };
  }
  function sentAppend(ids) { if (sent) sent.ids = sent.ids.concat(ids.map(nid)); }
  // Liefert die gemerkte Liste oder null (dann gilt, was der Server meldet).
  function sentQueue(s, np) {
    var m = sent, cur = nid(np.Id), server = queueOf(s);
    if (!m) return null;
    if (s.jam || s.Id === 'local' || ML.jamState().code || (s.Id !== m.sid && s.Id !== m.own && s.OwnId !== m.own)) { sent = null; return null; }
    if (m.ids.indexOf(cur) < 0) {
      if (!m.started && m.prev.indexOf(cur) >= 0) return null;   // noch der alte Titel
      sent = null; return null;
    }
    if (cur === m.start) m.started = true;
    else if (m.started || m.prev.indexOf(cur) < 0) m.started = m.moved = true;
    // Der Server ist aktuell (wie 10.11), oder er meldet nach einem Titelwechsel eine andere als die alte Liste: ab jetzt gilt nur er.
    // (Vor dem ersten Titelwechsel kann er nur eine aeltere Liste melden.)
    if (sameList(server, m.ids) || (m.moved && server.length && !sameList(server, m.old))) { sent = null; return null; }
    return m.ids;
  }

  // Wartet, bis der erste Titel laeuft, damit nachfolgende "PlayLast"-Befehle die Warteschlange erweitern statt neu zu starten.
  function waitForPlaying(id, tries) {
    var look = typeof Player !== 'undefined' && Player && Player.sessionNow ? Player.sessionNow : mySession;
    return look().then(function (s) {
      var np = s && s.NowPlayingItem;
      if (np && nid(np.Id) === nid(id)) return true;
      if (tries <= 0) return false;
      return new Promise(function (r) { setTimeout(r, 500); }).then(function () { return waitForPlaying(id, tries - 1); });
    }, function () { return false; });
  }

  // Spielt die Titel ab dem Index start; sehr lange Listen werden ab start nachgeladen.
  // opts.positionTicks: Startposition im ersten Titel (Geraete-Wechsel).
  var streamNoted = false;
  var playGen = 0;   // zaehlt jeden Start; Wiederholungen aelterer Starts (z. B. Weiter hoeren) brechen ab, sobald ein neuer Start dazukommt
  function playGeneration() { return playGen; }
  function playIds(ids, start, opts) {
    ids = (ids || []).filter(function (id) { return ID_RE.test(id); });
    opts = opts || {};
    if (!ids.length) return Promise.resolve();
    start = clamp(start || 0, 0, ids.length - 1);
    // opts.more: die restlichen Titel laden noch. Zufall braucht die ganze Liste, sonst geht es sofort los und der Rest wird angehaengt.
    if (opts.more && (opts.shuffle || Player.shuffleOn())) {
      var gen0 = playGen, all = Object.assign({}, opts, { more: null });
      return opts.more.then(null, function () { return []; }).then(function (add) { return gen0 === playGen ? playIds(ids.concat(add), start, all) : false; });
    }
    // Zufallswiedergabe: die Liste ab einem zufaelligen Titel senden und danach den Zufallsmodus einschalten. So leuchtet der
    // Knopf auf allen Geraeten, und "Zufall aus" spielt wieder in Listenreihenfolge weiter.
    var wasShuffle = !opts.quiet && typeof Player !== 'undefined' && !!(Player && Player.shuffleOn && Player.shuffleOn());
    var shuffle = !!opts.shuffle || wasShuffle;
    if (opts.shuffle) { var from = Math.floor(Math.random() * ids.length); ids = ids.slice(from).concat(ids.slice(0, from)); start = 0; }
    var myGen = ++playGen, t0 = Date.now();
    function shuffleMode(s, on) {
      return call('POST', 'Sessions/' + s.Id + '/Command', null, { Name: 'SetShuffleQueue', Arguments: { ShuffleMode: on ? 'Shuffle' : 'Sorted' } }).then(null, function () { /* Wiedergabe laeuft trotzdem */ });
    }
    ML.dlog('Abspielen: ' + ids.length + ' Titel ab Nr. ' + (start + 1) + ' (' + ids[start] + ')' + (opts.quiet ? ' [still]' : '') + (opts.positionTicks > 0 ? ' ab ' + Math.round(opts.positionTicks / 1e7) + ' s' : '') + (Net.offline() ? ' [offline]' : ''));
    // Ohne Verbindung spielen die geladenen Titel vom Gerät; mit Verbindung ersetzt die Serverwiedergabe die lokale.
    if (typeof OFFPLAY !== 'undefined') {
      if (Net.offline()) {
        sent = null;
        var loc = OFFPLAY.offlineIds(ids, start);
        if (!loc.ids.length) { ML.dlog('Offline: Titel nicht geladen'); toast(t('offNotAvail')); return Promise.resolve(false); }
        return OFFPLAY.startIds(loc.ids, loc.start, { name: opts.name || '', ctx: opts.ctx || '', shuffle: opts.shuffle ? true : undefined }).then(function (ok) { clearPending(); return ok; });
      }
      OFFPLAY.stop();
    }
    // Merkt, aus welcher Playlist (oder Lieblingssongs) hier gestartet wird; so ist die gruene Markierung auf diesem Geraet eindeutig.
    if (!opts.quiet) lastUserPlayAt = Date.now();
    var mark = opts.ctx || opts.mark;   // mark: nur fuer die Knopf-Anzeige, ohne Eintrag unter "Zuletzt gespielt"
    var win = firstWindow(ids, start);
    // from: Zeile der Liste, bei der die Warteschlange beginnt; row: angetippte Zeile (nur ohne Zufall bekannt)
    playIntent = mark ? { key: String(mark), ids: ids.slice(win.from), at: Date.now(), from: win.from, row: opts.shuffle ? -1 : start } : null;
    if (Player.expectAt) Player.expectAt(ids[start], start - win.from);
    if (opts.ctx && typeof Recent !== 'undefined') Recent.note(opts.ctx);
    if (typeof Player !== 'undefined' && Player && Player.releaseAuto) Player.releaseAuto(true);   // das beobachtete Geraet wird erst gestoppt, wenn der Titel hier laeuft
    if (opts.track && !remoteNow() && typeof Player !== 'undefined' && Player && Player.preview) Player.preview(opts.track);   // sofort anzeigen, nicht erst auf die Sitzung warten
    markPlaying();
    var head, startIndex, rest = [];
    head = ids.slice(win.from, win.to); startIndex = start - win.from;
    rest = sendChunks(ids.slice(win.to));
    // Bis der neue Titel in der Sitzung steht, zeigt der Server noch den alten: das darf den gemerkten Stand nicht ueberschreiben.
    try { Resume.expect(head[startIndex]); } catch (e) { /* Weiterhoeren ist nur eine Zugabe */ }
    function playNow(s) {
      ML.dlog('Sitzung: ' + String(s.Id || '').slice(0, 6) + (s.remote ? ' (anderes Geraet)' : '') + ' Fernsteuerung=' + s.SupportsRemoteControl + (s.OwnId ? ' (eigene ' + String(s.OwnId).slice(0, 6) + ')' : '') + ' Kennung ' + ML.idTag(ML.client().deviceId()) + ' / ' + ML.idTag(s.DeviceId) + ' | Befehl nach ' + (Date.now() - t0) + ' ms');
      var first = { playCommand: 'PlayNow', itemIds: head.join(','), startIndex: startIndex };
      if (opts.positionTicks > 0) first.startPositionTicks = Math.round(opts.positionTicks);
      if (myGen === playGen) sentRemember(myGen, [].concat.apply(head, rest), startIndex, s);
      used = s;
      // Ein neuer Start bei eingeschaltetem Zufall: erst sortieren, sonst merkt sich Jellyfin die alte Liste fuer "Zufall aus".
      return (wasShuffle ? shuffleMode(s, false) : Promise.resolve()).then(function () { return sessionCall(s, 'Playing', first); });
    }
    var streamed = false, used = null;
    function canStream() { return typeof OFFPLAY !== 'undefined' && OFFPLAY.startStream && !Net.offline() && !remoteNow(); }
    function streamIt(why) {
      ML.dlog('Notweg: ' + why + ' - spiele direkt auf diesem Geraet');
      sent = null;
      return OFFPLAY.startStream(head, startIndex, { name: opts.name || '', ctx: opts.ctx || '', positionSec: opts.positionTicks > 0 ? opts.positionTicks / 1e7 : 0 }).then(function (ok) {
        if (!ok) throw new Error('stream');
        streamed = true;
        if (!opts.quiet && !streamNoted) { streamNoted = true; toast(t('streamFallback')); }
        rest.reduce(function (p, part) { return p.then(function () { return OFFPLAY.addIds(part, false); }); }, Promise.resolve());
        return null;
      });
    }
    function appendMore() {
      opts.more.then(function (add) {
        if (!add.length) return null;
        return waitForPlaying(head[startIndex], 40).then(function () {
          if (myGen !== playGen) return null;   // inzwischen laeuft etwas anderes
          if (playIntent) playIntent.ids = playIntent.ids.concat(add);
          if (streamed) return OFFPLAY.addIds(add, false);
          sentAppend(add);
          return sendChunks(add).reduce(function (p, part) {
            return p.then(function () { return myGen === playGen ? sessionCall(used, 'Playing', { playCommand: 'PlayLast', itemIds: part.join(',') }) : null; });
          }, Promise.resolve());
        });
      }).then(function () { Player.kick(); }, function (e) { ML.dlog('Restliche Titel nicht angehaengt: ' + (e && (e.message || e.status))); });
    }
    return withSession(function (s) {
      // Ohne Fernsteuerung kommt der Befehl nie an: dann spielt das Plugin den Titel selbst (direkt vom Server, auf diesem Geraet).
      if (!s.remote && s.SupportsRemoteControl === false && canStream()) return streamIt('Sitzung ' + String(s.Id || '').slice(0, 6) + ' ohne Fernsteuerung');
      return playNow(s).then(function () {
        if (!rest.length) return null;
        return waitForPlaying(head[startIndex], 16).then(function () {
          return rest.reduce(function (p, part) {
            return p.then(function () { return sessionCall(s, 'Playing', { playCommand: 'PlayLast', itemIds: part.join(',') }); });
          }, Promise.resolve());
        });
      });
    }).then(null, function (e) {
      if (!streamed && e && e.message === 'no session' && canStream()) return streamIt('keine Sitzung fuer dieses Geraet');
      throw e;
    }).then(function () {
      Player.kick();
      if (opts.more) appendMore();
      if (shuffle && !opts.quiet) {
        if (streamed) OFFPLAY.setShuffle(true);
        else if (used && myGen === playGen) {
          var s = used;
          if (Player.expectShuffle) Player.expectShuffle(true);
          // Erst wenn der Titel laeuft, kennt der Web-Client die neue Liste; vorher wuerde er die alte mischen.
          waitForPlaying(head[startIndex], 40).then(function (ok) {
            if (!ok) return null;
            return new Promise(function (r) { setTimeout(r, rest.length ? 1500 : 600); }).then(function () { if (myGen === playGen) return shuffleMode(s, true); });
          });
        }
      }
      if (streamed || opts.quiet || remoteNow() || !Player.verifyStarted) { try { Player.finishRelease(true); } catch (e0) { /* nichts freizugeben */ } }
      if (!streamed && !opts.quiet && !remoteNow() && Player.verifyStarted) {
        var firstId = head[startIndex];
        Player.verifyStarted(firstId, 10000).then(function (ok) {
          if (ok) { ML.dlog('Titel läuft: ' + firstId + ' nach ' + (Date.now() - t0) + ' ms'); try { Player.finishRelease(true); } catch (e0) { /* nichts freizugeben */ } return null; }
          if (Net.offline() || myGen !== playGen) { try { Player.finishRelease(false); } catch (e0) { /* egal */ } return null; }
          // Der Web-Client hat den Befehl nicht ausgefuehrt (z. B. haengt noch der vorige, nicht abspielbare Titel): Sitzung stoppen, neu starten.
          ML.dlog('Titel startet nicht: ' + firstId + ' - Sitzung wird gestoppt, zweiter Start');
          return withSession(function (s) {
            return sessionCall(s, 'Playing/Stop').then(null, function () { /* war schon still */ }).then(function () {
              return new Promise(function (r) { setTimeout(r, 900); });
            }).then(function () { if (myGen !== playGen) return null; return playNow(s); });
          }).then(function () { return myGen === playGen ? Player.verifyStarted(firstId, 10000) : true; }, function () { return false; }).then(function (ok2) {
            if (ok2) { ML.dlog('Titel läuft nach zweitem Start: ' + firstId); return; }
            ML.dlog('Titel startet auch nach zweitem Start nicht: ' + firstId);
            if (sent && sent.gen === myGen) sent = null;
            try { Player.finishRelease(false); } catch (e0) { /* nichts freizugeben */ }
            if (myGen === playGen) Player.dropPreview();
            if (!Net.offline() && myGen === playGen) {
              var ja = document.querySelector('audio.mediaPlayerAudio');
              ML.dlog('Audio-Element: ' + (ja ? (ja.paused ? 'pausiert' : 'spielt') + ', Fehler ' + (ja.error ? ja.error.code : '-') + ', Quelle ' + (ja.currentSrc ? 'ja' : 'leer') : 'fehlt'));
              mySession().then(function (ms) {
                if (!ms) { ML.dlog('Sitzung dieses Geraets: nicht gefunden'); return; }
                var age = ms.LastActivityDate ? Math.round((Date.now() - Date.parse(ms.LastActivityDate)) / 1000) : '?';
                ML.dlog('Sitzung dieses Geraets: Fernsteuerung=' + ms.SupportsRemoteControl + ' | spielt=' + (ms.NowPlayingItem ? nid(ms.NowPlayingItem.Id) : '-') + ' | letzte Aktivitaet vor ' + age + ' s | ' + String(ms.Client || '?').slice(0, 20) + ' ' + String(ms.ApplicationVersion || '').slice(0, 10));
              }, function () { /* nur Protokoll */ });
              toast(t('playNoStart'));
            }
          });
        });
      }
      return true;
    }, function (e) { if (sent && sent.gen === myGen) sent = null; try { Resume.expect(''); Player.finishRelease(false); if (myGen === playGen) Player.dropPreview(); } catch (e2) { /* egal */ } ML.dlog('Abspielen fehlgeschlagen: ' + (e && (e.message || e.status))); if (!opts.quiet) toast(t('playFailed')); return false; });
  }
  function remoteNow() { try { return !!(typeof Player !== 'undefined' && Player && Player.targetId && Player.targetId()); } catch (e) { return false; } }

  function queueIds(ids) {
    ids = (ids || []).filter(function (id) { return ID_RE.test(id); });
    if (!ids.length) return Promise.resolve();
    if (typeof OFFPLAY !== 'undefined' && OFFPLAY.streaming && OFFPLAY.streaming()) return OFFPLAY.addIds(ids, false).then(function () { toast(t('queued')); Player.kick(); });
    return withSession(function (s) {
      return sendChunks(ids).reduce(function (p, part) {
        return p.then(function () { return sessionCall(s, 'Playing', { playCommand: 'PlayLast', itemIds: part.join(',') }); });
      }, Promise.resolve());
    }).then(function () { sentAppend(ids); toast(t('queued')); Player.kick(); }, function () { toast(t('playFailed')); });
  }

  // Herz: neue Route (ab Jellyfin 10.9), bei Fehlern die alte; die Antwort des Servers wird geprueft.
  function setFavorite(id, on) {
    var verb = on ? 'POST' : 'DELETE';
    return call(verb, 'UserFavoriteItems/' + id, { userId: uid() }).catch(function () {
      return call(verb, 'Users/' + uid() + '/FavoriteItems/' + id);
    }).then(function (r) {
      if (r && typeof r.IsFavorite === 'boolean' && r.IsFavorite !== on) throw new Error('not saved');
      likedDirty = true; likedVer++;
      return r;
    });
  }
  var likedDirty = false, likedVer = 0;
  function setFavorites(ids, on) {
    return ids.reduce(function (p, id) { return p.then(function () { return setFavorite(id, on); }); }, Promise.resolve());
  }

  // Laeuft schon eine Jam, kommen die Titel dazu. Sonst startet die Jam jetzt und zeigt gleich QR-Code und Link zum Einladen.
  function jamWith(ids) {
    var had = !!ML.jamState().code;
    return ML.jamAddIds(ids).then(function () { if (had) toast(t('jamAdded')); else ML.openJamSheet(); }, function () { toast(t('jamFailed')); });
  }
  function jamLabel() { return t(ML.jamState().code ? 'mJamAdd' : 'mJam'); }

  // Empfehlungen: aehnliche Titel zu einem oder mehreren Ausgangstiteln. Zuerst die eigene Stilbewertung (Taste), nur wenn sie nichts
  // Brauchbares liefert (zu kleine Bibliothek, Fehler, Zeitueberschreitung) Jellyfins Sofortmix.
  function instantMix(id, limit) {
    return call('GET', 'Songs/' + id + '/InstantMix', { UserId: uid(), Limit: limit || 30 }).then(function (r) {
      return ((r && r.Items) || []).filter(function (i) { return i && ID_RE.test(String(i.Id || '')) && (i.Type === 'Audio' || i.MediaType === 'Audio' || !i.Type); });
    });
  }
  function loadSongMix(ids, limit, opts) {
    var seeds = Array.isArray(ids) ? ids : [ids];
    var o = { n: limit || 30 };
    Object.keys(opts || {}).forEach(function (k) { o[k] = opts[k]; });
    return Taste.similar(seeds, o).then(function (list) {
      if (list && list.length >= 8) return list;
      return instantMix(seeds[0], limit).then(onlyMusic);
    });
  }

  /* ---------- Musik, Podcasts und Hoerbuecher bleiben getrennt ---------- */
  // Zu welcher Art Bibliothek ein Titel gehoert: 'music' | 'podcasts' | 'audiobooks' | '' (unbekannt). Gemerkt je Titel.
  var catMemo = {};
  function itemCat(id) {
    var k = nid(id);
    if (catMemo[k] !== undefined) return Promise.resolve(catMemo[k]);
    if (Taste.has(k)) return Promise.resolve((catMemo[k] = 'music'));
    return Promise.all([loadLibraries(), call('GET', 'Items/' + k + '/Ancestors', { userId: uid() })]).then(function (r) {
      var cats = {};
      r[0].forEach(function (l) { cats[nid(l.id)] = l.cat; });
      var cat = '';
      (r[1] || []).forEach(function (a) { if (!cat && a && cats[nid(a.Id)]) cat = cats[nid(a.Id)]; });
      if (cat) catMemo[k] = cat;
      return cat;
    }, function () { return ''; });
  }
  function isMusicCat(cat) { return !cat || cat === 'music'; }   // unbekannt zaehlt wie Musik (bisheriges Verhalten)
  // Aus einer Liste (z. B. Jellyfins Sofortmix, das Bibliotheken nicht unterscheidet) alles entfernen, was nicht zur Musik gehoert.
  function onlyMusic(items) {
    items = items || [];
    var rest = items.filter(function (i) { return i && !Taste.has(i.Id) && catMemo[nid(i.Id)] === undefined; }).slice(0, 80);
    var jobs = [], k = 0;
    function worker() {
      if (k >= rest.length) return Promise.resolve();
      var i = rest[k++];
      return itemCat(i.Id).then(worker);
    }
    jobs.push(worker(), worker(), worker(), worker());
    return Promise.all(jobs).then(function () {
      return items.filter(function (i) { return i && (Taste.has(i.Id) || isMusicCat(catMemo[nid(i.Id)])); });
    });
  }
  /* ---------- Hoerverlauf: wie oft ein Titel zu Ende gehoert oder frueh verlassen wird ----------
     Der Player meldet jeden verlassenen Titel (zu Ende / nach x Sekunden weitergeschaltet). Der Server zaehlt das je Konto (und, nur als Zahl, ob
     auch andere Konten den Titel ueberspringen). Die Auswertung steht in der Statistik und waehlt beim Autoplay die naechsten Titel mit aus. */
  var Listen = (function () {
    var queue = [], stats = null, statsAt = 0, loading = null, timer = 0, dead = false, sess = {}, TTL = 10 * 60000;
    var sending = Promise.resolve(), gen = 0;   // gen steigt, wenn die Warteschlange verworfen wird
    function empty() { return { plays: 0, skips: 0, hours: new Array(48).fill(0), otherAccounts: 0, tracks: [], byId: {}, recording: null }; }
    function note(ev) {
      var k = nid(ev.id);
      if (!ID_RE.test(k)) return;
      var s = sess[k] || (sess[k] = { plays: 0, skips: 0, early: 0 });
      s.plays++;
      if (!ev.done) { s.skips++; if (ev.seconds < 10) s.early++; }
      queue.push({ id: k, done: !!ev.done, seconds: Math.max(0, Math.round(ev.seconds || 0)), hour: ev.hour });
      if (queue.length > 400) queue.shift();
      if (!timer) timer = setTimeout(function () { timer = 0; flush(); }, 20000);
    }
    function flush(beacon) {
      if (!queue.length || dead) return Promise.resolve();
      var batch = queue.splice(0, 200);
      if (beacon) {
        try {
          var c = ML.client();
          if (c && c.accessToken) {
            var g0 = gen, p = sendOnExit(c, c.getUrl('MusicLook/Listen'), JSON.stringify({ events: batch }), function () { if (g0 === gen) queue = batch.concat(queue).slice(-400); });
            if (p) { sending = Promise.all([sending, p]); return Promise.resolve(); }
          }
        } catch (e) { /* normaler Weg */ }
      }
      var g = gen;
      sending = call('POST', 'MusicLook/Listen', null, { events: batch }).then(function () { if (queue.length && g === gen) return flush(); }, function (e) {
        if (e && (e.status === 404 || e.status === 405)) { dead = true; ML.dlog('Hoerverlauf: Server kennt die Funktion nicht (altes Plugin)'); return; }
        if (g === gen) queue = batch.concat(queue).slice(-400);   // spaeter noch einmal
      });
      return sending;
    }
    function discard() { queue = []; sess = {}; gen++; }
    // Eigene Daten loeschen: Warteschlange im Browser leeren, eine laufende Meldung abwarten, dann auf dem Server loeschen
    function erase() {
      discard();
      return sending.then(function () { return call('DELETE', 'MusicLook/Listen/Me'); }).then(function () { stats = null; });
    }
    function record(on) {
      discard();
      return sending.then(function () { return call('POST', 'MusicLook/Listen/Me/Recording', { on: on }); }).then(function () { stats = null; });
    }
    function load(force) {
      if (!force && stats && Date.now() - statsAt < TTL) return Promise.resolve(stats);
      if (loading) return loading;
      loading = flush().then(function () { return call('GET', 'MusicLook/Listen/Me'); }).then(function (r) {
        var d = empty();
        if (r) {
          d.plays = r.plays || 0; d.skips = r.skips || 0; d.otherAccounts = r.otherAccounts || 0; d.recording = r.recording !== false;
          if (r.hours && r.hours.length === 48) d.hours = r.hours;
          d.tracks = (r.tracks || []).map(function (x) { var o = { id: nid(x.id), plays: x.plays, done: x.done, skips: x.skips, early: x.early, avg: x.avgSkip, others: x.otherUsers, otherSkippers: x.otherSkippers }; d.byId[o.id] = o; return o; });
        }
        stats = d; statsAt = Date.now(); sess = {};
        return d;
      }, function () { return stats || empty(); }).then(function (d) { loading = null; return d; }, function () { loading = null; return empty(); });
      return loading;
    }
    // Stand fuer die Auswahl beim Autoplay: Zahlen vom Server plus das, was in dieser Sitzung seitdem dazukam
    function byId() {
      var out = {}, base = stats ? stats.byId : {};
      Object.keys(base).forEach(function (k) { out[k] = { plays: base[k].plays, skips: base[k].skips, early: base[k].early }; });
      Object.keys(sess).forEach(function (k) {
        var o = out[k] || (out[k] = { plays: 0, skips: 0, early: 0 });
        o.plays += sess[k].plays; o.skips += sess[k].skips; o.early += sess[k].early;
      });
      return out;
    }
    window.addEventListener('pagehide', function () { flush(true); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) flush(true); });
    return { note: note, flush: flush, load: load, byId: byId, erase: erase, record: record, ready: function () { return !!stats; } };
  })();
  // Ordnet Autoplay-Kandidaten (in der Reihenfolge der Aehnlichkeit) nach dem, was du hoerst: Lieblinge und oft Gehoertes nach vorn,
  // oft Uebersprungenes und gerade erst Gespieltes nach hinten bzw. ganz heraus; derselbe Kuenstler nicht direkt hintereinander.
  function autoStatsOn() { return Cfg.get('autoStats'); }
  function setAutoStats(on) { Cfg.set('autoStats', on); }
  rankByHistory = timed('rankByHistory', 'musiclookapp.js', rankByHistory);
  function rankByHistory(items, hist, now) {
    items = items || [];
    var n = items.length, dropped = 0;
    var scored = [];
    items.forEach(function (it, i) {
      var ud = it.UserData || {}, s = hist[nid(it.Id)];
      var score = (n - i) / (n || 1);
      if (ud.IsFavorite) score += 0.35;
      score += Math.min(0.3, 0.08 * Math.log(1 + (ud.PlayCount || 0)) / Math.LN2);
      if (s && s.skips) {
        var rate = s.skips / Math.max(1, s.plays);
        score -= 0.9 * rate;
        if (s.early >= 2 && rate >= 0.5) score -= 0.4;
        if (s.skips >= 3 && rate >= 0.6) { dropped++; return; }   // du ueberspringst ihn fast immer: gar nicht erst vorschlagen
      }
      if (ud.LastPlayedDate) {
        var age = (now - Date.parse(ud.LastPlayedDate)) / 3600000;
        if (age >= 0 && age < 6) score -= 0.5; else if (age >= 0 && age < 48) score -= 0.15;
      }
      scored.push({ it: it, score: score });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    var out = [], lastArtist = '';
    while (scored.length) {
      var pick = 0;
      if (lastArtist) for (var j = 0; j < Math.min(6, scored.length); j++) if (firstArtist(scored[j].it) !== lastArtist) { pick = j; break; }
      var x = scored.splice(pick, 1)[0];
      lastArtist = firstArtist(x.it);
      out.push(x.it);
    }
    out.dropped = dropped;
    return out;
  }
  if (window.__mlTest) window.__mlRank = rankByHistory;   // nur fuer die automatischen Tests
  function rankedForAuto(items) {
    if (!autoStatsOn()) return Promise.resolve(items);
    return Listen.load().then(function () {
      var r = rankByHistory(items, Listen.byId(), Date.now());
      ML.dlog('Autoplay: nach Statistik geordnet (' + r.length + ' Titel, ' + r.dropped + ' oft uebersprungene aussortiert)');
      return r;
    }, function () { return items; });
  }
  /* ---------- Luecken ueberspringen: Stille am Anfang/Ende der Titel (gemessen von der geplanten Aufgabe des Servers) ---------- */
  var Gapskip = (function () {
    var cache = {}, cacheAt = 0, inflight = {}, off = false, blockedUntil = 0, analyzed = null, TTL = 10 * 60000;
    var asked = {};
    function on() { return Cfg.get('gapSkip'); }
    function set(v) { Cfg.set('gapSkip', !!v); }
    // undefined = noch nicht gefragt, null = nicht gemessen, [Anfang, Ende] in Sekunden
    function get(id) { return cache[nid(id)]; }
    function load(ids) {
      if (off || Date.now() < blockedUntil || Net.offline()) return Promise.resolve();
      if (Date.now() - cacheAt > TTL) { cache = {}; cacheAt = Date.now(); }
      var need = [], seen = {};
      ids.forEach(function (id) { var k = nid(id); if (ID_RE.test(k) && cache[k] === undefined && !inflight[k] && !seen[k]) { seen[k] = 1; need.push(k); } });
      need = need.slice(0, 100);
      if (!need.length) return Promise.resolve();
      need.forEach(function (k) { inflight[k] = 1; });
      return call('GET', 'MusicLook/Gaps', { ids: need.join(',') }).then(function (r) {
        var g = (r && r.gaps) || {};
        if (r && r.analyzed != null) analyzed = r.analyzed;
        need.forEach(function (k) { cache[k] = g[k] || null; delete inflight[k]; });
      }, function (e) {
        need.forEach(function (k) { delete inflight[k]; });
        if (e && (e.status === 404 || e.status === 405)) off = true; else blockedUntil = Date.now() + 30000;
      });
    }
    function status() {
      return call('GET', 'MusicLook/Gaps', { ids: '' }).then(function (r) { analyzed = r && r.analyzed != null ? r.analyzed : null; return analyzed; }, function () { return null; });
    }
    return { on: on, set: set, get: get, load: load, status: status };
  })();
  // Autoplay: nach dem letzten Titel geht es mit passenden Titeln weiter (Standard: an).
  function autoplayOn() { return Cfg.get('autoplay'); }
  function setAutoplay(on) { Cfg.set('autoplay', on); }
  // Titel fuer die Fortsetzung nach dem letzten Titel: zuerst passende (Sofortmix), und wenn es keine neuen gibt, zufaellige Musik
  // aus der Bibliothek. Besser irgendein Titel als Stille. Gibt Titel-IDs zurueck, die noch nicht in der Warteschlange (have) sind.
  function autoNext(seeds, have) {
    function fresh(items) {
      var out = [], seen = {};
      (items || []).forEach(function (i) { var k = nid(i.Id); if (!have[k] && !seen[k] && out.length < 25) { seen[k] = 1; out.push(i.Id); } });
      return out;
    }
    return loadSongMix(seeds, 40).then(null, function () { return []; }).then(rankedForAuto).then(function (items) {
      var ids = fresh(items);
      if (ids.length) return ids;
      return musicLibsOnly().then(function (libs) {
        return perLibrary(libs, { IncludeItemTypes: 'Audio', Recursive: true, SortBy: 'Random', Limit: 80, Fields: 'ParentId' }, null, 0);
      }).then(function (any) { ML.dlog('Autoplay: keine aehnlichen Titel, nehme zufaellige Musik (' + (any || []).length + ')'); return rankedForAuto(any).then(fresh); }, function () { return []; });
    });
  }

  function songRadio(track) {
    return itemCat(track.Id).then(function (cat) {
      if (!isMusicCat(cat)) { toast(t('radioMusicOnly')); return null; }
      return loadSongMix(track.Id, 100, { own: 6 });
    }).then(function (items) {
      if (!items) return;
      var ids = items.map(function (i) { return i.Id; }).filter(function (id) { return nid(id) !== nid(track.Id); });
      if (!ids.length) { toast(t('radioFailed')); return; }
      return playIds([track.Id].concat(ids), 0);
    }, function () { toast(t('radioFailed')); });
  }

  /* ---------- Sheets und Menues ---------- */
  function makeSheet(opts) {
    opts = opts || {};
    var backdrop = el('div', 'ml-backdrop' + (opts.top ? ' ml-top' : ''));
    var sheet = el('div', 'ml-sheet' + (opts.cls ? ' ' + opts.cls : ''));
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    if (opts.title) sheet.setAttribute('aria-label', opts.title);
    backdrop.appendChild(sheet);
    var closed = false, unfit = null, entry = null;
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    function close(fromHistory) {
      if (closed) return;
      closed = true;
      if (unfit) { unfit(); unfit = null; }
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      document.removeEventListener('keydown', onKey, true);
      if (fromHistory !== true) OV.release(entry);
      if (opts.onClose) opts.onClose();
    }
    backdrop.addEventListener('click', function (e) { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);
    entry = OV.push(close);
    // Die Bildschirmtastatur verkleinert nur den sichtbaren Bereich; das Sheet bleibt dadurch ueber der Tastatur.
    if (ML.fitViewport) unfit = ML.fitViewport(backdrop);
    // Eingabefelder bleiben sichtbar: oben ausgerichtete Dialoge + Feld in die Mitte des sichtbaren Bereichs rollen.
    backdrop.addEventListener('focusin', function (e) {
      var f = e.target;
      if (!f || (f.tagName !== 'INPUT' && f.tagName !== 'TEXTAREA')) return;
      [60, 350].forEach(function (ms) {
        setTimeout(function () { try { f.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch (err) { /* ignorieren */ } }, ms);
      });
    });
    return { sheet: sheet, close: close };
  }

  function sheetTitle(ui, text, sub) {
    ui.sheet.appendChild(el('h3', 'ml-sheet-title', text));
    if (sub) ui.sheet.appendChild(el('div', 'ml-sheet-sub', sub));
  }

  // Kontextmenue im Spotify-Stil: Kopf mit Cover und Titel, darunter Eintraege mit Symbol.
  function openMenu(head, entries) {
    var ui = makeSheet({ cls: 'ml-menu', title: head.title });
    var top = el('div', 'ml-menu-head');
    if (head.coverEl) { head.coverEl.classList.add('ml-menu-cover'); top.appendChild(head.coverEl); }
    else top.appendChild(cover(head.cover, 'ml-menu-cover' + (head.round ? ' ml-round' : '')));
    var text = el('div', 'ml-menu-text');
    text.appendChild(el('div', 'ml-menu-title', head.title));
    if (head.subtitle) text.appendChild(el('div', 'ml-menu-sub', head.subtitle));
    top.appendChild(text);
    ui.sheet.appendChild(top);
    entries.forEach(function (e) {
      if (!e || e.hidden) return;
      var b = btn('ml-menu-item' + (e.danger ? ' ml-danger' : ''));
      b.appendChild(icon(e.icon || 'note'));
      b.appendChild(el('span', 'ml-menu-label', e.label));
      b.addEventListener('click', function () { ui.close(); e.run(); });
      ui.sheet.appendChild(b);
    });
    return ui;
  }

  function confirmSheet(title, text, label, danger) {
    return new Promise(function (resolve) {
      var answered = false;
      var ui = makeSheet({ title: title, onClose: function () { if (!answered) resolve(false); } });
      sheetTitle(ui, title);
      ui.sheet.appendChild(el('p', 'ml-sheet-text', text));
      var row = el('div', 'ml-sheet-actions');
      var no = btn('ml-pill ml-flat', t('cancel'));
      var yes = btn('ml-pill ' + (danger ? 'ml-danger-pill' : 'ml-primary'), label);
      no.addEventListener('click', function () { ui.close(); });
      yes.addEventListener('click', function () { answered = true; ui.close(); resolve(true); });
      add(row, no, yes);
      ui.sheet.appendChild(row);
    });
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = el('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
      document.body.appendChild(ta);
      ta.select();
      try { if (document.execCommand('copy')) resolve(); else reject(new Error('copy')); } catch (e) { reject(e); }
      if (ta.parentNode) ta.parentNode.removeChild(ta);
    });
  }

  // Teilen: Link kopieren oder ueber das Teilen-Menue des Geraets; bei eigenen Playlists zusaetzlich Personen einladen.
  function openShare(opts) {
    var ui = makeSheet({ cls: 'ml-menu', title: t('share') });
    var top = el('div', 'ml-menu-head');
    top.appendChild(cover(opts.cover, 'ml-menu-cover'));
    var text = el('div', 'ml-menu-text');
    text.appendChild(el('div', 'ml-menu-title', opts.title));
    if (opts.subtitle) text.appendChild(el('div', 'ml-menu-sub', opts.subtitle));
    top.appendChild(text);
    ui.sheet.appendChild(top);

    function row(ic, label, fn) {
      var b = btn('ml-menu-item');
      b.appendChild(icon(ic));
      b.appendChild(el('span', 'ml-menu-label', label));
      b.addEventListener('click', fn);
      ui.sheet.appendChild(b);
    }
    var urlBox = el('input', 'ml-field ml-share-url');
    urlBox.type = 'text'; urlBox.readOnly = true; urlBox.value = opts.url; urlBox.setAttribute('aria-label', t('copyLink'));
    urlBox.addEventListener('focus', function () { try { urlBox.select(); } catch (e) { /* ignorieren */ } });
    ui.sheet.appendChild(urlBox);
    row('link', t('copyLink'), function () {
      copyText(opts.url).then(function () { toast(t('linkCopied')); ui.close(); }, function () { try { urlBox.focus(); urlBox.select(); } catch (e) { /* ignorieren */ } toast(t('copyManual')); });
    });
    if (navigator.share) {
      row('share', t('shareNative'), function () {
        navigator.share({ title: opts.title, text: opts.subtitle || opts.title, url: opts.url }).then(function () { ui.close(); }, function () { /* abgebrochen */ });
      });
    }
    var qrBox = null, qrRow = null;
    qrRow = (function () {
      var b = btn('ml-menu-item');
      var lab = el('span', 'ml-menu-label', t('shareQr'));
      b.appendChild(icon('qr')); b.appendChild(lab);
      b.addEventListener('click', function () {
        if (qrBox) { if (qrBox.parentNode) qrBox.parentNode.removeChild(qrBox); qrBox = null; lab.textContent = t('shareQr'); return; }
        var svg = null;
        try { svg = QR.svg(opts.url, { level: 'L' }); } catch (e) { svg = null; }
        if (!svg) { toast(t('shareQrFail')); return; }
        qrBox = el('div', 'ml-qr');
        var frame = el('div', 'ml-qr-code');
        frame.appendChild(svg);
        qrBox.appendChild(frame);
        qrBox.appendChild(el('div', 'ml-qr-link', opts.url));
        qrBox.appendChild(el('div', 'ml-sheet-note ml-center', t('shareQrHint')));
        if (b.nextSibling) b.parentNode.insertBefore(qrBox, b.nextSibling); else b.parentNode.appendChild(qrBox);
        lab.textContent = t('shareQrHide');
        try { qrBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ohne Scrollen */ }
      });
      ui.sheet.appendChild(b);
      return b;
    })();
    if (opts.invite) row('person_add', t('mInvite'), function () { ui.close(); ML.openShareSheet(opts.invite); });
    ui.sheet.appendChild(el('div', 'ml-sheet-note', opts.note || t('shareHint')));
    if (!shareHostIsPublic()) ui.sheet.appendChild(el('div', 'ml-sheet-note ml-warn', t('shareLinkWarn')));
  }

  /* ---------- Zu Playlist hinzufuegen ---------- */
  function createPlaylistWith(name, ids) {
    var parts = ML.chunk(ids, 80);
    // IsPublic muss ausdruecklich false sein: Jellyfin legt Playlists sonst oeffentlich an.
    return call('POST', 'Playlists', null, { Name: name, Ids: parts[0] || [], UserId: uid(), MediaType: 'Audio', IsPublic: false }).then(function (r) {
      var pid = r && (r.Id || r.id);
      if (!pid) throw new Error('no id');
      return parts.slice(1).reduce(function (p, part) { return p.then(function () { return addToPlaylistIds(pid, part); }); }, Promise.resolve()).then(function () {
        invalidatePlaylists(pid);
        return pid;
      });
    });
  }
  function addToPlaylistIds(pid, ids) {
    return ML.chunk(ids, 80).reduce(function (p, part) {
      return p.then(function () { return call('POST', 'Playlists/' + pid + '/Items', { Ids: part.join(','), UserId: uid() }); });
    }, Promise.resolve()).then(function (r) { forgetCover(pid); plCache.at = 0; plPending = null; return r; });
  }

  function playlistRow(label, sub, img, onClick, coverEl) {
    var b = btn('ml-list-row');
    b.appendChild(coverEl || cover(img, 'ml-row-cover'));
    var txt = el('div', 'ml-row-text');
    txt.appendChild(el('div', 'ml-row-title', label));
    if (sub) txt.appendChild(el('div', 'ml-row-sub', sub));
    b.appendChild(txt);
    b.addEventListener('click', onClick);
    return b;
  }

  function playlistCoverUrl(pl, w) {
    var tags = pl.item.ImageTags || {};
    return pl.info.customCover && tags.Primary ? imgUrl(pl.id, tags.Primary, w || 120) : null;
  }

  // Dialog fuer den Namen einer neuen Playlist. Oben ausgerichtet, damit die Bildschirmtastatur ihn nie verdeckt.
  function newPlaylistDialog(ids, opts) {
    opts = opts || {};
    var ui = makeSheet({ cls: 'ml-dialog', top: true, title: t('mNewPlaylist') });
    sheetTitle(ui, t('mNewPlaylist'), ids && ids.length ? countText(ids.length) : '');
    var input = el('input', 'ml-field ml-field-box');
    input.type = 'text'; input.maxLength = 100; input.placeholder = t('newPlaylistPh'); input.setAttribute('autocomplete', 'off');
    ui.sheet.appendChild(input);
    if (!(ids && ids.length)) {
      var imp = btn('ml-sp-link', t('spMenu'));
      imp.addEventListener('click', function () { ui.close(); openSpotifyImport(); });
      ui.sheet.appendChild(imp);
    }
    var row = el('div', 'ml-sheet-actions');
    var no = btn('ml-pill ml-flat', t('cancel'));
    var make = btn('ml-pill ml-primary', t('createPlaylist'));
    no.addEventListener('click', function () { ui.close(); });
    add(row, no, make);
    ui.sheet.appendChild(row);
    function submit() {
      var name = input.value.trim();
      if (!name) { input.focus(); return; }
      if (make.disabled) return;   // laeuft schon (Enter oder zweites Tippen)
      make.disabled = true;
      createPlaylistWith(name, ids || []).then(function (pid) {
        ui.close(); toast(t('playlistCreated', name));
        if (opts.onCreated) opts.onCreated(pid); else if (opts.onDone) opts.onDone();
      }, function () { make.disabled = false; toast(t('createFailed')); });
    }
    make.addEventListener('click', submit);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
    setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }, 150);
  }

  // Auswahl: neue Playlist oder eine vorhandene (nur bearbeitbare), bei laufender Jam auch deren Warteschlange.
  function addToPlaylist(ids, opts) {
    ids = (ids || []).filter(function (id) { return ID_RE.test(id); });
    if (!ids.length) return;
    opts = opts || {};
    var ui = makeSheet({ title: t('addToTitle') });
    sheetTitle(ui, t('addToTitle'), countText(ids.length));

    var jamState = ML.jamState();
    if (jamState.code) {
      var jb = btn('ml-menu-item');
      jb.appendChild(icon('group'));
      jb.appendChild(el('span', 'ml-menu-label', t('toJam')));
      jb.addEventListener('click', function () { ui.close(); jamWith(ids); });
      ui.sheet.appendChild(jb);
    }

    var create = btn('ml-menu-item');
    create.appendChild(icon('add'));
    create.appendChild(el('span', 'ml-menu-label', t('mNewPlaylist')));
    create.addEventListener('click', function () { ui.close(); newPlaylistDialog(ids, opts); });
    ui.sheet.appendChild(create);

    var likeRow = btn('ml-menu-item');
    likeRow.appendChild(icon('heart'));
    likeRow.appendChild(el('span', 'ml-menu-label', t('liked')));
    likeRow.addEventListener('click', function () {
      likeRow.disabled = true;
      setFavorites(ids, true).then(function () {
        toast(t('addedTo', t('liked'))); ui.close();
        ids.forEach(function (id) { Player.refreshFavorite(id, true); });
        if (opts.onDone) opts.onDone();
      }, function () { likeRow.disabled = false; toast(t('addFailed')); });
    });
    ui.sheet.appendChild(likeRow);

    var list = el('div', 'ml-sheet-list');
    ui.sheet.appendChild(list);
    list.appendChild(loaderEl(true));
    loadPlaylists(true).then(function (all) {
      list.textContent = '';
      all.filter(function (p) { return p.info.canEdit && (!opts.excludeId || nid(p.id) !== nid(opts.excludeId)); }).forEach(function (p) {
        var sub = p.item.ChildCount != null ? countText(p.item.ChildCount) : '';
        list.appendChild(playlistRow(p.item.Name, sub, null, function () {
          addToPlaylistIds(p.id, ids).then(function () {
            invalidatePlaylists(p.id); toast(t('addedTo', p.item.Name)); ui.close(); if (opts.onDone) opts.onDone();
          }, function () { toast(t('addFailed')); });
        }, playlistCover(p, 'ml-row-cover', 120)));
      });
    }, function () { list.textContent = ''; list.appendChild(el('div', 'ml-sheet-note', t('loadFailed'))); });
  }

  /* ---------- Falsche Aufnahme: Titel mit richtigem Namen, aber anderem Ton, in die Playlist "Falsche Aufnahmen" legen (wird beim ersten Mal angelegt) ---------- */
  function markWrongRecording(ids) {
    ids = (ids || []).filter(function (id) { return ID_RE.test(id); });
    if (!ids.length) return;
    var name = t('wrongName');
    loadPlaylists(true).then(function (all) {
      var pl = all.filter(function (p) { return p.info.canEdit && p.item.Name === name; })[0];
      if (!pl) return createPlaylistWith(name, ids).then(function () { toast(t('addedTo', name)); });
      return spPlaylistIds(pl.id).then(function (have) {
        var inList = {};
        have.forEach(function (id) { inList[id] = 1; });
        var add = ids.filter(function (id) { return !inList[nid(id)]; });
        if (!add.length) { toast(t('wrongHave', name)); return null; }
        return addToPlaylistIds(pl.id, add).then(function () { invalidatePlaylists(pl.id); toast(t('addedTo', name)); });
      });
    }).catch(function () { toast(t('addFailed')); });
  }

  /* ---------- Titel zu einer Playlist (oder zu den Lieblingssongs) hinzufuegen (Suche) ---------- */
  // target: Playlist { id, item } oder { liked: true } fuer die Lieblingssongs (Herz).
  function openAddSongs(target, onChanged) {
    var changed = false, liked = !!target.liked;
    var title = liked ? t('liked') : target.item.Name;
    var ui = makeSheet({ cls: 'ml-tall', title: t('addSongsTitle'), onClose: function () { if (changed && onChanged) onChanged(); } });
    sheetTitle(ui, t('addSongsTitle'), title);
    var input = el('input', 'ml-field ml-search-field');
    input.type = 'search'; input.placeholder = t('searchSongsPh'); input.setAttribute('autocomplete', 'off');
    ui.sheet.appendChild(input);
    var list = el('div', 'ml-sheet-list');
    ui.sheet.appendChild(list);
    var seq = 0;

    function show(items) {
      list.textContent = '';
      items.forEach(function (it) {
        var row = el('div', 'ml-list-row ml-static');
        row.appendChild(cover(itemImg(it, 96), 'ml-row-cover'));
        var txt = el('div', 'ml-row-text');
        txt.appendChild(el('div', 'ml-row-title', it.Name));
        txt.appendChild(el('div', 'ml-row-sub', firstArtist(it)));
        row.appendChild(txt);
        var on = liked && !!(it.UserData && it.UserData.IsFavorite);
        var b = iconBtn(liked ? (on ? 'heart' : 'heart_o') : 'add', liked ? (on ? t('mUnlike') : t('mLike')) : t('mAddToPlaylist'), 'ml-add-btn' + (on ? ' ml-on' : ''));
        b.addEventListener('click', function () {
          b.disabled = true;
          if (liked) {
            var want = !on;
            setFavorite(it.Id, want).then(function () {
              on = want; changed = true;
              it.UserData = it.UserData || {}; it.UserData.IsFavorite = on;
              b.disabled = false; b.classList.toggle('ml-on', on);
              b.textContent = ''; b.appendChild(icon(on ? 'heart' : 'heart_o'));
              Player.refreshFavorite(it.Id, on);
            }, function () { b.disabled = false; toast(t('addFailed')); });
            return;
          }
          addToPlaylistIds(target.id, [it.Id]).then(function () {
            b.textContent = ''; b.appendChild(icon('check')); b.classList.add('ml-on'); changed = true;
            hintCover(target.id, it);
          }, function () { b.disabled = false; toast(t('addFailed')); });
        });
        row.appendChild(b);
        list.appendChild(row);
      });
      if (!items.length) list.appendChild(el('div', 'ml-sheet-note', t('nothingYet')));
    }
    function run() {
      var q = input.value.trim();
      var my = ++seq;
      var params = q ? { SearchTerm: q, Limit: 40 } : { SortBy: 'DateCreated', SortOrder: 'Descending', Limit: 30 };
      params.IncludeItemTypes = 'Audio'; params.Recursive = true;
      // Wie ueberall: nur der gewaehlte Reiter (Musik / Podcasts / Hoerbuecher), im Reiter "Alle" alles
      var scoped = state.chip === 'all' ? Promise.resolve(null) : loadLibraries().then(function (libs) { return chipLibIds(libs, state.chip); }, function () { return null; });
      scoped.then(function (ids) {
        if (!ids || !ids.length) return itemsOf(params);
        if (!q) params.Fields = 'DateCreated';
        return perLibrary(ids, params, q ? null : function (a, b) { return (a.DateCreated || '') < (b.DateCreated || '') ? 1 : -1; }, params.Limit);
      }).then(function (items) { if (my === seq) show(items); }, function () {
        if (my === seq) { list.textContent = ''; list.appendChild(el('div', 'ml-sheet-note', t('loadFailed'))); }
      });
    }
    input.addEventListener('input', debounce(run, 300));
    run();
  }

  /* ---------- Songinfos ---------- */
  function openSongInfo(track) {
    var ui = makeSheet({ title: t('infoTitle') });
    sheetTitle(ui, t('infoTitle'));
    var table = el('div', 'ml-info');
    ui.sheet.appendChild(table);
    function line(label, value) {
      if (value == null || value === '') return;
      var r = el('div', 'ml-info-row');
      r.appendChild(el('span', 'ml-info-k', label));
      r.appendChild(el('span', 'ml-info-v', String(value)));
      table.appendChild(r);
    }
    function render(it) {
      table.textContent = '';
      var src = (it.MediaSources && it.MediaSources[0]) || {};
      var stream = (src.MediaStreams || []).filter(function (s) { return s.Type === 'Audio'; })[0] || {};
      line(t('iTitle'), it.Name);
      line(t('iArtist'), firstArtist(it));
      line(t('iAlbum'), it.Album);
      line(t('iTrack'), it.IndexNumber != null ? ((it.ParentIndexNumber ? it.ParentIndexNumber + '-' : '') + it.IndexNumber) : '');
      line(t('iYear'), it.ProductionYear);
      line(t('iGenre'), (it.Genres || []).join(', '));
      line(t('iLength'), it.RunTimeTicks ? fmtClock(it.RunTimeTicks / 1e7) : '');
      line(t('iFormat'), String(src.Container || stream.Codec || '').toUpperCase());
      line(t('iBitrate'), (stream.BitRate || src.Bitrate) ? Math.round((stream.BitRate || src.Bitrate) / 1000) + ' kbit/s' : '');
      line(t('iSampleRate'), stream.SampleRate ? (stream.SampleRate / 1000) + ' kHz' : '');
      line(t('iSize'), src.Size ? (src.Size / 1048576).toFixed(1) + ' MB' : '');
    }
    render(track);
    loadItem(track.Id, 'MediaSources,Genres').then(function (it) { if (it) render(it); }, function () { /* Basisdaten bleiben */ });
  }

  /* ---------- Geschwindigkeit ---------- */
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  var speed = 1;
  function playingBook() {
    var id = typeof Player !== 'undefined' && Player && Player.currentId ? Player.currentId() : '';
    if (!id) return false;
    var cat = catMemo[nid(id)];
    if (cat === undefined) { itemCat(id).then(function (c) { if (c) applySpeed(); }, function () { /* zaehlt wie Musik */ }); return false; }
    return !isMusicCat(cat);
  }
  function applySpeed() {
    var own = Cfg.get('bookSpeed');
    speed = +(own !== '0' && playingBook() ? own : Cfg.get('speed')) || 1;
    var list = [document.querySelector('audio.mediaPlayerAudio'), typeof OFFPLAY !== 'undefined' ? OFFPLAY.audio() : null];
    list.forEach(function (a) {
      if (!a) return;
      try { a.defaultPlaybackRate = speed; a.playbackRate = speed; a.preservesPitch = true; if ('mozPreservesPitch' in a) a.mozPreservesPitch = true; } catch (e) { /* ignorieren */ }
    });
  }
  function openSpeed() {
    var ui = makeSheet({ title: t('speedTitle') });
    sheetTitle(ui, t('speedTitle'));
    SPEEDS.forEach(function (v) {
      var b = btn('ml-menu-item' + (v === speed ? ' ml-on' : ''));
      b.appendChild(icon(v === speed ? 'check' : 'speed'));
      b.appendChild(el('span', 'ml-menu-label', v === 1 ? t('speedNormal') : v + '×'));
      b.addEventListener('click', function () {
        Cfg.set(Cfg.get('bookSpeed') !== '0' && playingBook() ? 'bookSpeed' : 'speed', String(v)); applySpeed(); ui.close();
      });
      ui.sheet.appendChild(b);
    });
  }

  /* ---------- Geschmack: Mixe, Sender und Mixtapes, die bei einer Stilrichtung bleiben ----------
     Jellyfins "Sofortmix" nimmt zufaellige Titel mit IRGENDEINEM der Genres des Ausgangstitels. Ist ein Genre grob (z. B. "Christlich"),
     steht im Mix alles durcheinander. Hier wird stattdessen die Aehnlichkeit pro Titel bewertet: seltene Genres zaehlen mehr als haeufige,
     dazu kommen gleiche Kuenstler/Alben, Kuenstler, die in deinen Playlists zusammen vorkommen, die Playlists selbst und das Erscheinungsjahr.
     Titel unter einer Mindestaehnlichkeit kommen gar nicht erst in den Mix. */
  var TasteCore = (function () {
    var STOP = { musik: 1, music: 1, unknown: 1, other: 1, sonstige: 1, sonstiges: 1, '': 1 };
    function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').trim(); }
    function uniq(a) { var seen = {}, out = []; a.forEach(function (x) { if (x && !seen[x]) { seen[x] = 1; out.push(x); } }); return out; }

    // songs: Titel im Format der Server-Antwort; lists: [{ key, ids }] (Playlists, Lieblingssongs)
    function build(songs, lists) {
      var recs = [], byId = {}, df = {};
      songs.forEach(function (it) {
        var id = nid(it.Id);
        if (!id || byId[id]) return;
        var g = uniq((it.Genres || []).map(norm).filter(function (x) { return !STOP[x]; }));
        var arts = uniq(((it.Artists && it.Artists.length) ? it.Artists : (it.AlbumArtist ? [it.AlbumArtist] : [])).map(norm));
        var r = { it: it, id: id, g: g, a: arts, alb: it.AlbumId ? nid(it.AlbumId) : (it.Album ? 'n:' + norm(it.Album) + '|' + (arts[0] || '') : ''), y: +it.ProductionYear || 0, pls: [] };
        byId[id] = r; recs.push(r);
        g.forEach(function (x) { df[x] = (df[x] || 0) + 1; });
      });
      // Gemeinsam gehoerte Titel: aufeinanderfolgend gespielt (Pause < 45 min) zaehlt wie eine Playlist
      var played = recs.filter(function (r) { return r.it.UserData && r.it.UserData.LastPlayedDate; }).sort(function (a, b) {
        return a.it.UserData.LastPlayedDate < b.it.UserData.LastPlayedDate ? -1 : 1;
      });
      var sessions = [], curS = [], lastT = 0;
      played.forEach(function (r) {
        var tm = Date.parse(r.it.UserData.LastPlayedDate) || 0;
        if (curS.length && tm - lastT > 45 * 60000) { sessions.push(curS); curS = []; }
        curS.push(r.id); lastT = tm;
      });
      if (curS.length) sessions.push(curS);
      lists = (lists || []).concat(sessions.filter(function (x) { return x.length >= 3 && x.length <= 120; }).map(function (x, i) { return { key: 's' + i, ids: x }; }));
      var N = recs.length, idf = {};
      Object.keys(df).forEach(function (g) { idf[g] = Math.max(0.02, Math.log((N + 1) / (df[g] + 0.5))); });
      var plSize = [], plArt = [];
      (lists || []).forEach(function (l) {
        var members = [], seen = {};
        (l.ids || []).forEach(function (id) { var r = byId[nid(id)]; if (r && !seen[r.id]) { seen[r.id] = 1; members.push(r); } });
        if (members.length < 3 || members.length > Math.max(60, N * 0.5)) return;   // zu klein oder "alles"-Liste: kein Signal
        var j = plSize.length, arts = {};
        plSize.push(members.length);
        members.forEach(function (r) { r.pls.push(j); r.a.forEach(function (a) { arts[a] = (arts[a] || 0) + 1; }); });
        plArt.push(arts);
      });
      return { recs: recs, byId: byId, idf: idf, N: N, plSize: plSize, plArt: plArt, at: Date.now() };
    }
    // Wie "spezifisch" ein Genre ist: sehr haeufige Tags (z. B. "Pop" bei jedem sechsten Titel) sagen wenig, seltene viel.
    function spec(ix, g) { var v = (ix.idf[g] - 1.0) / 1.5; return v < 0 ? 0 : v > 1 ? 1 : v; }
    function plW(ix, j) { return 1 / Math.log(2.5 + ix.plSize[j]); }

    // Profil der Ausgangstitel (ein Titel oder mehrere, z. B. alle eines Kuenstlers)
    function profile(ix, seeds) {
      var k = seeds.length, gw = {}, aw = {}, albs = {}, pw = {}, ys = [], nb = {};
      seeds.forEach(function (s) {
        s.g.forEach(function (g) { gw[g] = (gw[g] || 0) + 1 / k; });
        s.a.forEach(function (a) { aw[a] = (aw[a] || 0) + 1 / k; });
        if (s.alb) albs[s.alb] = (albs[s.alb] || 0) + 1 / k;
        s.pls.forEach(function (j) { pw[j] = (pw[j] || 0) + 1 / k; });
        if (s.y) ys.push(s.y);
      });
      var pnorm = 0, maxNb = 0;
      Object.keys(pw).forEach(function (j) {
        var w = pw[j] * plW(ix, +j);
        pnorm += w;
        var arts = ix.plArt[+j], tot = ix.plSize[+j];
        Object.keys(arts).forEach(function (a) { var v = w * arts[a] / tot; nb[a] = (nb[a] || 0) + v; if (nb[a] > maxNb) maxNb = nb[a]; });
      });
      if (maxNb > 0) Object.keys(nb).forEach(function (a) { nb[a] = nb[a] / maxNb; });
      var gn = 0, topSpec = 0;
      Object.keys(gw).forEach(function (g) { var sp = spec(ix, g); gn += sp * gw[g]; if (sp > topSpec) topSpec = sp; });
      ys.sort(function (a, b) { return a - b; });
      return { gw: gw, aw: aw, albs: albs, pw: pw, nb: nb, pnorm: pnorm, gmass: gn, topSpec: topSpec, y: ys.length ? ys[Math.floor(ys.length / 2)] : 0, seedIds: seeds.map(function (s) { return s.id; }) };
    }
    function score(ix, pr, c) {
      var g = 0;
      if (pr.gmass > 0 && c.g.length) {
        var shared = 0;
        c.g.forEach(function (x) { if (pr.gw[x]) shared += spec(ix, x) * pr.gw[x]; });
        g = shared / (pr.gmass + 0.5);
      }
      var a = 0;
      if (c.alb && pr.albs[c.alb]) a = 1;
      c.a.forEach(function (x) {
        if (pr.aw[x]) a = Math.max(a, 0.85 * Math.min(1, pr.aw[x] * 2));
        else if (pr.nb[x]) a = Math.max(a, 0.6 * pr.nb[x]);
      });
      var p = 0;
      if (pr.pnorm > 0 && c.pls.length) {
        c.pls.forEach(function (j) { if (pr.pw[j]) p += pr.pw[j] * plW(ix, j); });
        p = Math.min(1, p / pr.pnorm);
      }
      var y = pr.y && c.y ? Math.exp(-Math.abs(c.y - pr.y) / 8) : 0.5;
      var wg = pr.topSpec > 0.2 ? 0.40 : 0.10, wa = 0.30, wp = pr.pnorm > 0 ? 0.25 : 0, wy = 0.10;
      return (wg * g + wa * a + wp * p + wy * y) / (wg + wa + wp + wy);
    }

    // seedIds: Titel-IDs; opts: { n, own (max. Titel der Ausgangskuenstler), per (max. je anderem Kuenstler), min, rnd, skip (IDs ausschliessen), keepSeeds }
    // Es wird zuerst streng ausgewaehlt (nur wirklich aehnliche Titel); reicht das nicht fuer einen brauchbaren Mix, wird stufenweise gelockert.
    function similar(ix, seedIds, opts) {
      opts = opts || {};
      var n = opts.n || 40, per = opts.per || Math.max(3, Math.ceil(n / 8)), min = opts.min != null ? opts.min : 0.30, rnd = opts.rnd != null ? opts.rnd : 0.35;
      var want = opts.want || Math.min(n, 24);
      var seeds = seedIds.map(function (id) { return ix.byId[nid(id)]; }).filter(Boolean);
      if (!seeds.length) return [];
      var pr = profile(ix, seeds), skip = {}, own = {};
      (opts.skip || []).forEach(function (id) { skip[nid(id)] = 1; });
      if (!opts.keepSeeds) pr.seedIds.forEach(function (id) { skip[id] = 1; });
      seeds.forEach(function (s) { s.a.forEach(function (a) { own[a] = 1; }); });
      var ownMax = opts.own != null ? opts.own : per;
      var cand = [];
      ix.recs.forEach(function (c) {
        if (skip[c.id]) return;
        cand.push({ r: c, s: score(ix, pr, c) });
      });
      cand.sort(function (a, b) { return b.s - a.s; });
      var tiers = [[min, 0.5], [min * 0.8, 0.4], [min * 0.65, 0.35]], out = [];
      for (var ti = 0; ti < tiers.length; ti++) {
        var abs = tiers[ti][0], rel = cand.length ? cand[0].s * tiers[ti][1] : 0;
        var ok = cand.filter(function (x) { return x.s >= abs && x.s >= rel; });
        // Etwas Abwechslung: die besten 2n werden mit leichtem Zufall neu geordnet, danach gilt die Obergrenze je Kuenstler.
        var pool = ok.slice(0, n * 2).map(function (x) { return { r: x.r, s: x.s, k: x.s * (1 - rnd / 2 + rnd * Math.random()) }; });
        pool.sort(function (a, b) { return b.k - a.k; });
        var cnt = {};
        out = [];
        pool.forEach(function (x) {
          if (out.length >= n) return;
          var key = x.r.a[0] || x.r.id, isOwn = x.r.a.some(function (a) { return own[a]; });
          var cap = isOwn ? ownMax : per;
          if ((cnt[key] || 0) >= cap) return;
          cnt[key] = (cnt[key] || 0) + 1;
          out.push(x);
        });
        if (out.length >= want) break;
      }
      return out.map(function (x) { return { it: x.r.it, s: x.s }; });
    }
    // Name der Stilrichtung: das seltenste Genre, das in den meisten Titeln des Mixes vorkommt
    function label(ix, recs) {
      var cnt = {}, n = recs.length;
      if (!n) return '';
      recs.forEach(function (r) { var s = ix.byId[nid(r.Id)]; if (s) s.g.forEach(function (g) { cnt[g] = (cnt[g] || 0) + 1; }); });
      var best = '', bestV = 0;
      Object.keys(cnt).forEach(function (g) {
        var cov = cnt[g] / n;
        if (cov < 0.5 || ix.idf[g] < 0.7) return;
        var v = cov * ix.idf[g];
        if (v > bestV) { bestV = v; best = g; }
      });
      if (!best) return '';
      // Anzeigename wie im Original (Gross-/Kleinschreibung) aus dem ersten Titel mit diesem Genre
      for (var i = 0; i < recs.length; i++) {
        var found = (recs[i].Genres || []).filter(function (x) { return norm(x) === best; })[0];
        if (found) return found;
      }
      return best;
    }
    return { build: build, profile: profile, score: score, similar: similar, label: label, norm: norm };
  })();

  var Taste = (function () {
    var ix = null, loadP = null, TTL = 30 * 60000, MAX = 6000, PAGE = 1500, genreName = {};
    function songPages(libIds) {
      var ids = libIds && libIds.length ? libIds : [null];
      return Promise.all(ids.map(function (lib) {
        function params(start, limit) {
          var p = { IncludeItemTypes: 'Audio', Recursive: true, Fields: 'Genres,ParentId', StartIndex: start, Limit: limit, SortBy: 'SortName' };
          if (lib) p.ParentId = lib;
          return p;
        }
        return getItems(params(0, PAGE)).then(function (first) {
          var out = first.items.slice(), total = Math.min(first.total, MAX);
          var starts = [];
          for (var s = PAGE; s < total; s += PAGE) starts.push(s);
          return starts.reduce(function (p, s) {
            return p.then(function () { return getItems(params(s, Math.min(PAGE, total - s))).then(function (r) { out = out.concat(r.items); }); });
          }, Promise.resolve()).then(function () { return out; });
        });
      })).then(function (lists) { return [].concat.apply([], lists); });
    }
    function plItems(id) {
      return call('GET', 'Playlists/' + id + '/Items', { UserId: uid(), Limit: 1500, Fields: '', EnableImages: false, EnableUserData: false }).then(function (r) {
        return ((r && r.Items) || []).map(function (x) { return x.Id; });
      }, function () { return []; });
    }
    function load(force) {
      if (!force && ix && Date.now() - ix.at < TTL && ix.uid === uid()) return Promise.resolve(ix);
      if (loadP) return loadP;
      loadP = Promise.all([loadLibraries().then(function (libs) { return musicLibIds(libs); }, function () { return []; }), loadPlaylists(false).then(null, function () { return []; })]).then(function (r) {
        return songPages(r[0]).then(function (songs) {
          var pls = (r[1] || []).filter(function (p) { var n = p.item.ChildCount; return n == null || n >= 3; }).slice(0, 30);
          var lists = [], i = 0;
          function worker() {
            if (i >= pls.length) return Promise.resolve();
            var p = pls[i++];
            return plItems(p.id).then(function (ids) { lists.push({ key: nid(p.id), ids: ids }); }).then(worker);
          }
          return Promise.all([worker(), worker(), worker(), worker()]).then(function () {
            var liked = songs.filter(function (s) { return s.UserData && s.UserData.IsFavorite; }).map(function (s) { return s.Id; });
            if (liked.length >= 3) lists.push({ key: 'liked', ids: liked });
            ix = TasteCore.build(songs, lists);
            ix.uid = uid();
            return ix;
          });
        });
      }).then(function (v) { loadP = null; return v; }, function (e) { loadP = null; throw e; });
      return loadP;
    }
    // Aehnliche Titel zu den gegebenen Ausgangstitel-IDs; Fehler/leer: null (Aufrufer nimmt dann Jellyfins Sofortmix)
    function similar(seedIds, opts) {
      var timeout = new Promise(function (res) { setTimeout(function () { res(null); }, opts && opts.wait || 12000); });
      return Promise.race([load().then(function (index) {
        if (index.N < 25) return null;
        var list = TasteCore.similar(index, seedIds, opts);
        return list.map(function (x) { return x.it; });
      }, function () { return null; }), timeout]);
    }
    function labelOf(tracks) { return ix ? TasteCore.label(ix, tracks) : ''; }
    // Ausgangstitel eines Kuenstlers: seine meistgehoerten bzw. ersten Titel
    function artistSeeds(artistId, max) {
      return load().then(function (index) {
        var out = [];
        index.recs.forEach(function (r) { if ((r.it.ArtistItems || []).some(function (a) { return nid(a.Id) === nid(artistId); })) out.push(r); });
        out.sort(function (a, b) { return ((b.it.UserData && b.it.UserData.PlayCount) || 0) - ((a.it.UserData && a.it.UserData.PlayCount) || 0); });
        return out.slice(0, max || 10).map(function (r) { return r.it.Id; });
      }, function () { return []; });
    }
    function has(id) { return !!(ix && ix.byId[nid(id)]); }
    return { has: has, load: load, similar: similar, label: labelOf, artistSeeds: artistSeeds, core: TasteCore, ready: function () { return !!ix; } };
  })();
  /* ---------- Spotify-Import: Titelliste lesen und mit der Bibliothek abgleichen ----------
     Reiner Rechenteil ohne Oberflaeche: Spotify-Seite/CSV/Text -> Titelliste, Abgleich mit den Titeln der Jellyfin-Bibliothek
     (Titel + Kuenstler, tolerant bei "Remastered", "feat." und Klammern), Tabelle fuer Excel. */
  var SPCore = (function () {
    function fold(s) {
      var x = String(s == null ? '' : s);
      try { x = x.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* ohne normalize */ }
      // Apostrophe fallen weg ("Don't" = "Dont", "D'Angelo" = "Dangelo"), damit Schreibweisen der Bibliothek trotzdem passen
      return x.toLowerCase().replace(/[’‘ʼ'`´]/g, '').replace(/ /g, ' ');
    }
    function words(s) { return fold(s).replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
    var VERS = /(remaster|version|live|edit|mix|radio|single|mono|stereo|deluxe|bonus|acoustic|demo|explicit|clean|anniversary|\b(19|20)\d\d\b)/;
    // Kern des Titels: ohne Klammern, ohne "- Remastered 2011", ohne "feat. ..."
    function coreTitle(s) {
      var raw = fold(s).replace(/&/g, ' and ');
      var x = raw.replace(/\s*[(\[][^)\]]*[)\]]/g, ' ');
      var parts = x.split(/\s+[-–—]\s+/);
      if (parts.length > 1) {
        var keep = [parts[0]];
        for (var i = 1; i < parts.length; i++) if (!VERS.test(parts[i])) keep.push(parts[i]);
        x = keep.join(' ');
      }
      x = x.replace(/\b(feat|ft|featuring)\b\.?.*$/, ' ');
      x = x.replace(/\bpt\.?(?=\s|\d)/g, 'part').replace(/\bvol\.?(?=\s|\d)/g, 'volume');
      x = x.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      return x || words(s);
    }
    function artistList(v) {
      var arr = Array.isArray(v) ? v : [v];
      var out = [], seen = {};
      arr.forEach(function (a) {
        fold(a).replace(/&/g, ',').split(/\s*(?:,|;|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b|\band\b)\s*/).forEach(function (p) {
          var w = p.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
          if (w && !seen[w]) { seen[w] = 1; out.push(w); }
        });
      });
      return out;
    }
    function lev(a, b) {
      if (a === b) return 0;
      var n = a.length, m = b.length;
      if (!n) return m;
      if (!m) return n;
      var prev = [], cur = [], i, j;
      for (j = 0; j <= m; j++) prev[j] = j;
      for (i = 1; i <= n; i++) {
        cur[0] = i;
        for (j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
        var t = prev; prev = cur; cur = t;
      }
      return prev[m];
    }
    function titleSim(a, b) {
      if (!a || !b) return 0;
      if (a === b) return 1;
      var ratio = 1 - lev(a, b) / Math.max(a.length, b.length);
      // gleiche Woerter in anderer Reihenfolge / ein Titel steht im anderen
      var ta = a.split(' '), tb = b.split(' '), set = {}, common = 0;
      tb.forEach(function (w) { set[w] = 1; });
      ta.forEach(function (w) { if (set[w]) common++; });
      var dice = 2 * common / (ta.length + tb.length);
      return Math.max(ratio, dice >= 1 ? 0.97 : dice * 0.9);
    }
    function artistScore(sp, lib) {
      if (!sp.length) return 0.5;
      if (!lib.length) return 0.2;
      var best = 0;
      sp.forEach(function (a) {
        lib.forEach(function (b) {
          var s = 0;
          if (a === b) s = 1;
          else if (a.length >= 4 && b.length >= 4 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0)) s = 0.8;
          else if (a.length >= 5 && b.length >= 5 && 1 - lev(a, b) / Math.max(a.length, b.length) >= 0.85) s = 0.8;
          if (s > best) best = s;
        });
      });
      return best;
    }

    /* ---------- Spotify-Seite -> { name, description, cover, tracks } ---------- */
    function tryParse(s) {
      if (s == null) return null;
      var str = String(s).trim();
      if (!str) return null;
      var tries = [function () { return str; }, function () { return decodeURIComponent(str); }, function () { return atob(str); }];
      for (var i = 0; i < tries.length; i++) {
        try { var o = JSON.parse(tries[i]()); if (o && typeof o === 'object') return o; } catch (e) { /* naechster Versuch */ }
      }
      return null;
    }
    function isTrackObj(o) {
      if (!o || typeof o !== 'object') return false;
      var x = o.track && typeof o.track === 'object' ? o.track : o.item && typeof o.item === 'object' ? o.item : o;
      if (typeof x.title === 'string' && (typeof x.subtitle === 'string' || Array.isArray(x.artists))) return true;
      return typeof x.name === 'string' && Array.isArray(x.artists);
    }
    function findTracks(doc) {
      var best = null;
      (function walk(node, path, depth) {
        if (!node || typeof node !== 'object' || depth > 14) return;
        if (Array.isArray(node)) {
          if (node.length && node.slice(0, 3).every(isTrackObj) && (!best || node.length > best.arr.length)) {
            // Besitzer: der naechste uebergeordnete Eintrag mit Namen (die Playlist selbst)
            var owner = null;
            for (var i = path.length - 1; i >= 0 && !owner; i--) if (typeof path[i].name === 'string' || typeof path[i].title === 'string') owner = path[i];
            best = { arr: node, owner: owner || path[path.length - 1] || null };
          }
          node.forEach(function (c) { walk(c, path, depth + 1); });
          return;
        }
        var np = path.concat([node]);
        Object.keys(node).forEach(function (k) { walk(node[k], np, depth + 1); });
      })(doc, [], 0);
      return best;
    }
    // Bilder des Besitzers, der Kuenstler usw. gehoeren nicht zum Cover (sonst wird oft das Profilbild die "groesste" Grafik)
    var NOT_COVER = /^(trackList|tracks|owner|ownerV2|owners|author|authors|creator|creators|user|users|avatar|avatars|profile|artists|artist|contributors|collaborators|related|recommendations)$/i;
    function bestImage(o) {
      var cands = [];
      (function walk(n, depth) {
        if (!n || typeof n !== 'object' || depth > 6) return;
        if (Array.isArray(n)) { if (n.length && isTrackObj(n[0])) return; n.forEach(function (c) { walk(c, depth + 1); }); return; }
        if (typeof n.url === 'string' && /^https?:/.test(n.url)) cands.push({ url: n.url, w: +n.width || +n.maxWidth || 0 });
        Object.keys(n).forEach(function (k) { if (!NOT_COVER.test(k)) walk(n[k], depth + 1); });
      })(o, 0);
      cands.sort(function (a, b) { return b.w - a.w; });
      try {
        ML.dlog('Spotify-Cover: ' + cands.length + ' Bilder in den Playlist-Daten' + cands.slice(0, 4).map(function (c) { var h = '?'; try { h = new URL(c.url).host; } catch (e) { /* ? */ } return ' [' + c.w + ' px, ' + h + ', …' + c.url.slice(-8) + ']'; }).join(''));
      } catch (e) { /* nur Protokoll */ }
      return cands.length ? cands[0].url : '';
    }
    function clean(s) { return String(s == null ? '' : s).replace(/ /g, ' ').replace(/\s+/g, ' ').trim(); }
    function trackFrom(o) {
      var x = o.track && typeof o.track === 'object' ? o.track : o.item && typeof o.item === 'object' ? o.item : o;
      var title = clean(x.title != null ? x.title : x.name);
      var artist = typeof x.subtitle === 'string' ? clean(x.subtitle) : (x.artists || []).map(function (a) { return clean(a && a.name != null ? a.name : a); }).filter(Boolean).join(', ');
      var dur = +x.duration || +x.duration_ms || +x.durationMs || 0;
      var album = x.album && x.album.name ? clean(x.album.name) : '';
      return { title: title, artist: artist, album: album, dur: dur > 1000 ? dur / 1000 : dur, uri: x.uri || '' };
    }
    function dateOf(o) {
      var d = o && o.releaseDate;
      var m = /^\d{4}(-\d{2}-\d{2})?/.exec(String((d && d.isoString) || (typeof d === 'string' ? d : '')));
      return m ? m[0] : '';
    }
    // resp: Antwort des Plugins { scripts: [...], meta: { 'og:title': ..., 'og:image': ... } }
    function parseSpotify(resp) {
      var meta = (resp && resp.meta) || {};
      var found = null;
      ((resp && resp.scripts) || []).forEach(function (s) {
        var doc = tryParse(s);
        if (!doc) return;
        var f = findTracks(doc);
        if (f && (!found || f.arr.length > found.arr.length)) found = f;
      });
      if (!found) return null;
      var owner = found.owner || {};
      var tracks = found.arr.map(trackFrom).filter(function (t) { return t.title; });
      var name = clean(owner.name || owner.title || '');
      if (!name) name = clean(String(meta['og:title'] || '').replace(/\s*[|–-]\s*Spotify\s*$/i, ''));
      var desc = typeof owner.description === 'string' ? clean(owner.description.replace(/<[^>]*>/g, ' ')) : '';
      var cover = bestImage(owner) || meta['og:image'] || '';
      var artist = typeof owner.subtitle === 'string' ? clean(owner.subtitle) : '';
      return { name: name, description: desc, cover: cover, tracks: tracks, artist: artist, date: dateOf(owner) };
    }
    function playlistId(text) {
      var m = /playlist[\/:]([A-Za-z0-9]{22})/.exec(String(text || ''));
      return m ? m[1] : '';
    }

    /* ---------- Text / CSV -> Titel ---------- */
    function parseCsvRows(text) {
      var rows = [], row = [], cell = '', q = false, i, c;
      var sep = (function () {
        var first = String(text).split(/\r?\n/)[0] || '';
        var n = { ',': 0, ';': 0, '\t': 0 };
        first.replace(/[,;\t]/g, function (ch) { n[ch]++; return ch; });
        return n[';'] > n[','] && n[';'] >= n['\t'] ? ';' : n['\t'] > n[','] ? '\t' : ',';
      })();
      text = String(text).replace(/^﻿/, '');
      for (i = 0; i < text.length; i++) {
        c = text.charAt(i);
        if (q) {
          if (c === '"') { if (text.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false; } else cell += c;
        } else if (c === '"') q = true;
        else if (c === sep) { row.push(cell); cell = ''; }
        else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (c !== '\r') cell += c;
      }
      if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
      return rows.filter(function (r) { return r.some(function (x) { return String(x).trim(); }); });
    }
    function colIndex(head, names) {
      var hs = head.map(function (h) { return fold(h).replace(/[^a-z0-9]+/g, ' ').trim(); });
      for (var j = 0; j < names.length; j++) {
        for (var i = 0; i < hs.length; i++) if (hs[i] === names[j]) return i;
        for (i = 0; i < hs.length; i++) if (hs[i].indexOf(names[j] + ' ') === 0) return i;
      }
      return -1;
    }
    /* ---------- M3U / M3U8 (Playlist-Datei anderer Player) ---------- */
    // "#EXTINF:215,Kuenstler - Titel" und/oder nur Dateipfade ("…/01 - Kuenstler - Titel.mp3"). Richtung ist nicht sicher -> swap
    function parseM3U(text) {
      var tracks = [], pending = null;
      String(text).replace(/^\uFEFF/, '').split(/\r?\n/).forEach(function (line) {
        line = line.trim();
        if (!line) return;
        if (line.charAt(0) === '#') {
          var m = /^#EXTINF:\s*(-?\d+(?:[.,]\d+)?)\s*(?:,\s*(.*))?$/i.exec(line);
          pending = m ? { dur: Math.max(0, parseFloat(m[1].replace(',', '.')) || 0), label: clean(m[2] || '') } : pending;
          return;
        }
        var label = pending && pending.label ? pending.label : '';
        if (!label) {
          var file = line.replace(/[?#].*$/, '').split(/[\\/]/).pop() || '';
          label = clean(file.replace(/\.[A-Za-z0-9]{2,5}$/, '').replace(/^\d{1,3}\s*[-._)]\s*/, '').replace(/_/g, ' '));
        }
        var parts = label.split(/\s+[-–—]\s+/);
        var a = clean(parts[0]), b = parts.length > 1 ? clean(parts.slice(1).join(' - ')) : '';
        if (a) tracks.push({ title: a, artist: b, album: '', dur: pending ? pending.dur : 0, uri: '' });
        pending = null;
      });
      return { tracks: tracks, swap: true };
    }
    // Gegenstueck: Titel einer Playlist als M3U8-Text. entries: [{ secs, artist, title, path }]; rep = { from, to } ersetzt den Pfadanfang
    function toM3U(entries, rep) {
      var from = rep && rep.from ? String(rep.from) : '', to = rep && rep.to != null ? String(rep.to) : '';
      var sep = to.indexOf('\\') >= 0 ? '\\' : '/';
      var lines = ['#EXTM3U'];
      entries.forEach(function (e) {
        var path = String(e.path || '');
        if (from && path.toLowerCase().indexOf(from.toLowerCase()) === 0) {
          var rest = path.slice(from.length).replace(/[\\/]+/g, sep).replace(/^[\\/]+/, '');
          path = to.replace(/[\\/]+$/, '') + (to ? sep : '') + rest;
        }
        if (!path) path = (e.artist ? e.artist + ' - ' : '') + e.title;
        lines.push('#EXTINF:' + Math.round(e.secs || 0) + ',' + (e.artist ? e.artist + ' - ' : '') + e.title, path);
      });
      return lines.join('\r\n') + '\r\n';
    }
    // Liefert { tracks, swap }: swap = true, wenn nicht klar ist, was Titel und was Kuenstler ist (beide Richtungen pruefen)
    function parseList(text) {
      if (/^\s*#EXTM3U|^\s*#EXTINF:/m.test(String(text))) return parseM3U(text);
      var rows = parseCsvRows(text);
      if (!rows.length) return { tracks: [], swap: false };
      var head = rows[0];
      var ti = colIndex(head, ['track name', 'title', 'titel', 'song', 'track', 'name']);
      var ai = colIndex(head, ['artist name s', 'artist names', 'artist', 'artists', 'kunstler', 'kuenstler', 'interpret']);
      var bi = colIndex(head, ['album name', 'album']);
      var di = colIndex(head, ['duration ms', 'duration', 'dauer']);
      var ui = colIndex(head, ['track uri', 'spotify uri', 'uri', 'track url', 'spotify url']);
      if (ti >= 0 && ai >= 0 && ti !== ai) {
        var tr = rows.slice(1).map(function (r) {
          var d = parseFloat(String(r[di] || '').replace(',', '.')) || 0;
          return { title: clean(r[ti]), artist: clean(r[ai]), album: bi >= 0 ? clean(r[bi]) : '', dur: d > 1000 ? d / 1000 : d, uri: ui >= 0 ? clean(r[ui]) : '' };
        }).filter(function (t) { return t.title; });
        return { tracks: tr, swap: false };
      }
      // ohne Kopfzeile: je Zeile "A - B" oder zwei Spalten
      var tracks = [];
      String(text).split(/\r?\n/).forEach(function (line) {
        line = clean(line.replace(/^\s*\d+\s*[.)]\s+/, ''));
        if (!line || /^https?:\/\//.test(line)) return;
        var parts = line.split(/\t|;|\s+[-–—]\s+/);
        if (parts.length < 2) parts = line.split(/,(?=[^,]*$)/);
        if (parts.length < 2) { tracks.push({ title: clean(parts[0]), artist: '', album: '', dur: 0, uri: '' }); return; }
        tracks.push({ title: clean(parts[0]), artist: clean(parts[1]), album: '', dur: 0, uri: '' });
      });
      return { tracks: tracks, swap: true };
    }
    function swapped(tracks) { return tracks.map(function (t) { return { title: t.artist, artist: t.title, album: t.album, dur: t.dur, uri: t.uri }; }); }


    /* ---------- Vollstaendige Listen: Spotify-Datenexport, Titel-Links, Zusammenfuehren ---------- */
    function uriId(u) { var m = /track[:\/]([A-Za-z0-9]{22})/.exec(String(u || '')); return m ? m[1] : ''; }
    function keyOf(t) { return coreTitle(t.title) + '|' + (artistList(t.artist)[0] || ''); }
    // Datei aus "Deine Daten herunterladen" (Playlist1.json): { playlists: [ { name, description, items: [ { track: { trackName, artistName, albumName, trackUri } } ] } ] }
    function parseExport(text) {
      var doc;
      try { doc = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { return null; }
      var arr = Array.isArray(doc) ? doc : doc && Array.isArray(doc.playlists) ? doc.playlists : null;
      if (!arr) return null;
      var out = [];
      arr.forEach(function (pl) {
        if (!pl || !Array.isArray(pl.items)) return;
        var tracks = [];
        pl.items.forEach(function (it) {
          if (!it || it.episode) return;
          var x = it.track || it.localTrack || it;
          var title = clean(x.trackName != null ? x.trackName : x.track != null && typeof x.track === 'string' ? x.track : x.name);
          if (!title) return;
          tracks.push({ title: title, artist: clean(x.artistName != null ? x.artistName : x.artist), album: clean(x.albumName != null ? x.albumName : x.album), dur: 0, uri: String(x.trackUri || x.uri || '') });
        });
        out.push({ name: clean(pl.name), description: clean(pl.description), tracks: tracks });
      });
      return out.length ? out : null;
    }
    // Alle Titel-Links in einem eingefuegten Text (Strg+A, Strg+C in Spotify liefert eine Zeile pro Titel)
    function trackLinkIds(text) {
      var re = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/g, m, seen = {}, out = [];
      while ((m = re.exec(String(text || '')))) if (!seen[m[1]]) { seen[m[1]] = 1; out.push(m[1]); }
      return out;
    }
    function onlyLinks(text) {
      return !/[\p{L}\p{N}]/u.test(String(text || '').replace(/\S*(?:open\.spotify\.com|spotify:)\S*/g, ' '));
    }
    // Einzelner Titel aus der Embed-Seite eines Titels (oder null)
    function parseSpotifyTrack(resp) {
      var meta = (resp && resp.meta) || {}, hit = null;
      ((resp && resp.scripts) || []).forEach(function (s) {
        if (hit) return;
        var doc = tryParse(s);
        if (!doc) return;
        (function walk(n, depth) {
          if (hit || !n || typeof n !== 'object' || depth > 14) return;
          if (!Array.isArray(n) && isTrackObj(n) && (Array.isArray(n.artists) || typeof n.subtitle === 'string')) { hit = trackFrom(n); hit.date = dateOf(n); hit.cover = bestImage(n); return; }
          Object.keys(n).forEach(function (k) { walk(n[k], depth + 1); });
        })(doc, 0);
      });
      if (hit && hit.title) return hit;
      var title = clean(String(meta['og:title'] || '').replace(/\s*[|–-]\s*Spotify\s*$/i, ''));
      var desc = clean(String(meta['og:description'] || '').replace(/^.*?\bon Spotify\.\s*/i, ''));
      var artist = desc.indexOf(' · ') > 0 ? clean(desc.split(' · ')[0]) : '';
      return title && artist ? { title: title, artist: artist, album: '', dur: 0, uri: '' } : null;
    }
    // Anzahl der Titel laut Beschreibung der Spotify-Seite (z. B. "Playlist · 543 items"), sonst 0
    function totalHint(resp) {
      var d = String(((resp && resp.meta) || {})['og:description'] || '');
      var m = /(\d[\d.,]*)\s*(?:items?|songs?|tracks?|titel|lieder|elemente)\b/i.exec(d);
      return m ? parseInt(m[1].replace(/[.,]/g, ''), 10) || 0 : 0;
    }
    // base + alles aus extra, was in base noch nicht vorkommt (gleiche Titel-ID oder gleicher Titel + erster Kuenstler)
    function mergeTracks(base, extra) {
      var ids = {}, keys = {};
      function note(t) { var i = uriId(t.uri); if (i) ids[i] = 1; keys[keyOf(t)] = 1; }
      base.forEach(note);
      var out = base.slice();
      (extra || []).forEach(function (t) {
        var i = uriId(t.uri);
        if ((i && ids[i]) || keys[keyOf(t)]) return;
        note(t); out.push(t);
      });
      return out;
    }

    /* ---------- Abgleich ---------- */
    function buildLib(items) {
      var recs = [], byCore = {}, tok = {}, byId = {};
      (items || []).forEach(function (it) {
        if (!it || !it.Id) return;
        var arts = (it.Artists && it.Artists.length ? it.Artists : []).concat(it.AlbumArtist ? [it.AlbumArtist] : []);
        (it.ArtistItems || []).forEach(function (a) { if (a && a.Name) arts.push(a.Name); });
        var r = { it: it, core: coreTitle(it.Name), art: artistList(arts), alb: it.Album ? coreTitle(it.Album) : '', dur: it.RunTimeTicks ? it.RunTimeTicks / 1e7 : 0 };
        var i = recs.length;
        recs.push(r);
        byId[String(it.Id)] = i;
        (byCore[r.core] = byCore[r.core] || []).push(i);
        r.core.split(' ').forEach(function (w, k, all) {
          if (w.length >= 3 || all.length === 1) (tok[w] = tok[w] || []).push(i);
        });
      });
      return { recs: recs, byCore: byCore, tok: tok, byId: byId };
    }
    function candidates(lib, core) {
      var set = {}, out = [], i;
      (lib.byCore[core] || []).forEach(function (x) { set[x] = 1; });
      var ws = core.split(' ').filter(function (w) { return lib.tok[w]; });
      ws.sort(function (a, b) { return lib.tok[a].length - lib.tok[b].length; });
      ws.slice(0, 2).forEach(function (w) { lib.tok[w].slice(0, 300).forEach(function (x) { set[x] = 1; }); });
      for (i in set) out.push(+i);
      return out;
    }
    // Ergebnis je Titel: { src, hit (Jellyfin-Titel oder null), q: 'sure' | 'maybe' | 'none', score }
    function matchOne(lib, t) {
      var core = coreTitle(t.title), arts = artistList(t.artist), best = null;
      if (!core) return { src: t, hit: null, q: 'none', score: 0 };
      candidates(lib, core).forEach(function (i) {
        var r = lib.recs[i];
        if (Math.abs(r.core.length - core.length) > Math.max(4, 0.3 * Math.max(r.core.length, core.length))) return;
        var ts = titleSim(core, r.core);
        if (ts < 0.84) return;
        var as = artistScore(arts, r.art);
        if (arts.length && as < 0.5) return;
        var dd = t.dur && r.dur ? Math.abs(t.dur - r.dur) : -1;
        var db = dd < 0 ? 0.5 : dd <= 3 ? 1 : dd <= 10 ? 0.6 : dd <= 30 ? 0.2 : 0;
        // Album nur als Zusatz: gleicher Titel auf Single/Album/Sampler -> das Album des Originals gewinnt
        var ab = t.album && r.alb ? titleSim(coreTitle(t.album), r.alb) : 0;
        var score = 0.56 * ts + 0.3 * as + 0.08 * db + 0.06 * (ab >= 0.84 ? ab : 0);
        if (!best || score > best.score) best = { r: r, score: score, ts: ts, as: as };
      });
      if (!best) return { src: t, hit: null, q: 'none', score: 0 };
      var sure = best.ts >= 0.97 && (best.as >= 0.8 || !arts.length);
      return { src: t, hit: best.r.it, q: sure ? 'sure' : 'maybe', score: best.score };
    }
    // Manuelle Verknuepfung: Schluessel ist die Spotify-Titel-ID, sonst Titel|Kuenstler (keyOf). links = { schluessel: Jellyfin-Id }
    function linkFor(links, t) {
      if (!links) return '';
      var id = uriId(t.uri);
      return (id && links[id]) || links[keyOf(t)] || '';
    }
    function matchAll(tracks, lib, links) {
      var used = {};
      return tracks.map(function (t) {
        var lk = linkFor(links, t), at = lk && lib.byId ? lib.byId[String(lk)] : undefined;
        var m = at !== undefined ? { src: t, hit: lib.recs[at].it, q: 'sure', score: 1, manual: true } : matchOne(lib, t);
        if (m.hit) {
          var k = String(m.hit.Id);
          if (used[k]) { m.dup = true; } else used[k] = 1;
        }
        return m;
      });
    }
    // Derselbe Titel? Gleiche Spotify-ID, sonst gleicher Titelkern und passender Kuenstler (fuer "nicht mehr bei Spotify" und die Reihenfolge)
    function sameTrack(a, b) {
      var ia = uriId(a.uri), ib = uriId(b.uri);
      if (ia && ib) return ia === ib;
      var ca = coreTitle(a.title), cb = coreTitle(b.title);
      if (!ca || !cb || titleSim(ca, cb) < 0.9) return false;
      var aa = artistList(a.artist), ab = artistList(b.artist);
      return !aa.length || !ab.length || artistScore(aa, ab) >= 0.8;
    }
    function count(res) { return res.filter(function (m) { return m.hit && !m.dup; }).length; }

    /* ---------- Tabelle (CSV fuer Excel: Semikolon, UTF-8 mit BOM) ---------- */
    function csvCell(v) { var s = String(v == null ? '' : v); return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
    function toCSV(res, labels) {
      var lines = [['Nr', 'Titel (Spotify)', 'Künstler (Spotify)', 'Album (Spotify)', 'Status', 'Gefunden: Titel', 'Gefunden: Künstler', 'Übernommen'].map(csvCell).join(';')];
      res.forEach(function (m, i) {
        var h = m.hit;
        lines.push([i + 1, m.src.title, m.src.artist, m.src.album || '', labels[m.q] || m.q, h ? h.Name : '', h ? (h.Artists || []).join(', ') : '', m.hit && !m.dup && m.on !== false ? 'ja' : 'nein'].map(csvCell).join(';'));
      });
      return '﻿' + lines.join('\r\n') + '\r\n';
    }
    return { parseExport: parseExport, trackLinkIds: trackLinkIds, onlyLinks: onlyLinks, parseSpotifyTrack: parseSpotifyTrack, totalHint: totalHint, mergeTracks: mergeTracks, uriId: uriId, keyOf: keyOf, parseSpotify: parseSpotify, playlistId: playlistId, parseList: parseList, swapped: swapped, buildLib: buildLib, matchOne: matchOne, matchAll: matchAll, linkFor: linkFor, sameTrack: sameTrack, parseM3U: parseM3U, toM3U: toM3U, count: count, toCSV: toCSV, coreTitle: coreTitle, artistList: artistList, titleSim: titleSim };
  })();

  /* ---------- Downloads: Titel auf das Gerät laden (Verwaltung in der Spotify-Ansicht) ---------- */
  var OFF = (function () {
    var D = MLOff;
    var have = {};          // Titel-ID -> Größe in Byte (geladene Titel)
    var single = {};        // Titel-ID -> true, wenn einzeln geladen
    var colls = {};         // Schlüssel -> Sammlung
    var jobs = {};          // Schlüssel -> laufender Auftrag
    var listeners = [];
    var loadP = null, persistAsked = false, ownerId = '';
    var CONC = 2;
    // Zaehler fuer die Anzeige oben (Tempo, Restzeit): alle geladenen Bytes mit Zeitmarken der letzten Sekunden
    var flow = { bytes: 0, marks: [] };
    function noteBytes(n) {
      flow.bytes += n;
      var now = Date.now(), last = flow.marks[flow.marks.length - 1];
      if (!last || now - last[0] >= 250) flow.marks.push([now, flow.bytes]); else last[1] = flow.bytes;
      while (flow.marks.length > 2 && now - flow.marks[0][0] > 6000) flow.marks.shift();
    }
    function rate() {
      var m = flow.marks, now = Date.now();
      if (m.length < 2 || now - m[m.length - 1][0] > 3000) return 0;
      var span = (m[m.length - 1][0] - m[0][0]) / 1000;
      return span >= 1 ? (m[m.length - 1][1] - m[0][1]) / span : 0;
    }

    function emit() { listeners.slice().forEach(function (f) { try { f(); } catch (e) { /* Zuhörer darf nichts blockieren */ } }); }
    function available() { return !!(window.indexedDB && window.fetch); }
    // Anderes Konto angemeldet: laufende Downloads und die Wiedergabe vom Geraet beenden, dann dessen Downloads laden
    function watch() {
      var user = D.owner();
      if (!user || user === ownerId) return;
      if (ownerId) {
        cancelAll(); if (OFFPLAY && OFFPLAY.active()) OFFPLAY.stop();
        jobs = {}; have = {}; single = {}; colls = {}; backfilled = false; emit();
      }
      ownerId = user;
      load(true);
    }
    function load(force) {
      if (loadP && !force) return loadP;
      var user = D.owner();
      loadP = Promise.all([D.allTracks(), D.allColls()]).then(function (r) {
        if (user !== D.owner()) return;   // inzwischen anderes Konto
        if (D.takeNoSpace()) toast(t('offMoveNoSpace'));
        // unvollstaendige Eintraege duerfen die Ansicht nicht stoppen
        have = {}; single = {}; r[0].forEach(function (x) { if (!x || !x.id) return; have[x.id] = x.size || 0; if (x.explicit) single[x.id] = true; });
        colls = {}; r[1].forEach(function (c) { if (!c || !c.key) return; if (!Array.isArray(c.ids)) c.ids = []; colls[c.key] = c; });
        emit();
        setTimeout(backfillLyrics, 4000);
      }, function (e) { loadP = null; ML.dlog('Offline-Speicher nicht lesbar: ' + (e && e.message)); });
      return loadP;
    }
    function quality() { return Cfg.get('dlQuality'); }
    function setQuality(q) { Cfg.set('dlQuality', q === 'mp3' ? 'mp3' : 'orig'); emit(); }
    // Speichergrenze: false, wenn kein weiterer Titel geladen werden darf. Auf Wunsch weichen vorher die aeltesten Einzeltitel.
    function room() {
      var limit = +Cfg.get('dlLimit') * 1e9;
      if (!limit) return Promise.resolve(true);
      function used() { return Object.keys(have).reduce(function (n, id) { return n + (have[id] || 0); }, 0); }
      if (used() < limit) return Promise.resolve(true);
      if (!Cfg.get('dlCleanup')) return Promise.resolve(false);
      return D.allTracks().then(function (all) {
        var old = all.filter(function (x) { return x.explicit && !(x.colls && x.colls.length); }).sort(function (a, b) { return (a.added || 0) - (b.added || 0); });
        return old.reduce(function (p, x) {
          return p.then(function () {
            var id = nid(x.id);
            if (used() < limit) return null;
            return D.removeTrack(id, true).then(function () { delete have[id]; delete single[id]; });
          });
        }, Promise.resolve()).then(function () { return used() < limit; });
      });
    }

    function audioUrl(id, q) {
      var c = ML.client();
      if (q === 'mp3') return c.getUrl('Audio/' + id + '/stream.mp3', { audioCodec: 'mp3', audioBitRate: 192000 });
      return c.getUrl('Audio/' + id + '/stream', { static: true });
    }
    function canPlayMime(mime) {
      if (!mime || /octet-stream|^text\//i.test(mime)) return true;
      try { return document.createElement('audio').canPlayType(mime) !== ''; } catch (e) { return true; }
    }
    // Lädt eine Audiodatei als Blob. Kann das Gerät das Original-Format nicht abspielen (z. B. FLAC/Opus auf älteren Geräten), wird MP3 geladen.
    function fetchAudio(id, q, signal, onBytes) {
      var from = audioUrl(id, q);
      return tracked('GET', from, fetch(from, { signal: signal, credentials: 'omit', headers: authHeaders(ML.client()) })).then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        var mime = String(res.headers.get('content-type') || '').split(';')[0].trim();
        if (q === 'orig' && !canPlayMime(mime)) {
          try { res.body && res.body.cancel(); } catch (e) { /* egal */ }
          return fetchAudio(id, 'mp3', signal, onBytes);
        }
        var total = +res.headers.get('content-length') || 0;
        if (!res.body || !res.body.getReader) return res.blob().then(function (b) { return { blob: b, mime: mime, q: q }; });
        // Speicherschonend: Stuecke werden laufend zu Blobs gebuendelt (das Geraet haelt sie ausserhalb des Skript-Speichers). Bei grossen
        // Hoerbuechern waere sonst die ganze Datei doppelt im Speicher, sobald sie zusammengesetzt wird (das schliesst die App).
        var reader = res.body.getReader(), chunks = [], parts = [], pending = 0, got = 0, FLUSH = 4 * 1024 * 1024;
        function flush() { if (chunks.length) { parts.push(new Blob(chunks)); chunks = []; pending = 0; } }
        function pump() {
          return reader.read().then(function (r) {
            if (r.done) { flush(); return { blob: new Blob(parts, { type: mime || 'audio/mpeg' }), mime: mime, q: q }; }
            chunks.push(r.value); got += r.value.length; pending += r.value.length;
            if (pending >= FLUSH) flush();
            if (onBytes) onBytes(got, total);
            return pump();
          });
        }
        return pump();
      });
    }
    function metaOf(tr) {
      return {
        id: nid(tr.Id), name: tr.Name || '', artist: firstArtist(tr) || '', album: tr.Album || '', albumId: tr.AlbumId ? nid(tr.AlbumId) : '',
        ticks: tr.RunTimeTicks || 0, year: tr.ProductionYear || 0, index: tr.IndexNumber || 0,
        artists: (tr.Artists || []).slice(0, 8), albumArtist: tr.AlbumArtist || '', genres: (tr.Genres || []).slice(0, 8), disc: tr.ParentIndexNumber || 0
      };
    }
    function fetchCover(tr, signal) {
      var pr = pairOf(tr);
      if (!pr) return Promise.resolve(null);
      var c = ML.client();
      var url = c.getUrl('Items/' + pr[0] + '/Images/Primary', { maxWidth: 400, quality: 85, tag: pr[1] });
      return tracked('GET', url, fetch(url, { signal: signal, credentials: 'omit', headers: authHeaders(c) })).then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) { return b && b.size ? { key: nid(pr[0]), blob: b } : null; }, function () { return null; });
    }
    // Songtext wie ihn die Player-Ansicht braucht: { lines: [{ t, text }], synced } oder null (keiner vorhanden); undefined = nicht ermittelbar.
    function fetchLyrics(id) {
      return call('GET', 'Audio/' + id + '/Lyrics').then(function (r) {
        return lyricsFrom(r);
      }, function (err) { return err && err.status === 404 ? null : undefined; });
    }
    function lyricsOf(id) { return D.getTrack(id).then(function (r) { return r && r.lyrics ? lyricsFix(r.lyrics) : null; }, function () { return null; }); }
    // Bereits geladene Titel ohne gespeicherten Songtext: bei Verbindung im Hintergrund nachladen (einmal je Titel).
    var backfilled = false;
    function backfillLyrics() {
      if (backfilled || Net.offline() || !available()) return;
      backfilled = true;
      D.allTracks().then(function (all) {
        var todo = all.filter(function (x) { return !x.lyr; }).map(function (x) { return x.id; });
        function next() {
          if (!todo.length || Net.offline()) return Promise.resolve();
          var id = todo.shift();
          return fetchLyrics(id).then(function (ly) {
            if (ly === undefined) return;
            return D.updateTrack(id, { lyrics: ly, lyr: 1 });
          }).then(next, next);
        }
        return Promise.all([next(), next()]);
      }).then(null, function () { backfilled = false; });
    }
    function isQuota(e) { return !!e && (e.name === 'QuotaExceededError' || /quota/i.test(String(e.message || e))); }

    // Lädt die Titel; collMeta = { key, type, name, sub } (Sammlung) oder null (einzelne Titel). Gibt ein Versprechen auf { ok, failed, cancelled } zurück.
    function start(tracks, collMeta, jobName) {
      if (!available()) { toast(t('offUnsupported')); return Promise.resolve({ ok: 0, failed: 0, cancelled: false }); }
      var list = [], seen = {};
      (tracks || []).forEach(function (tr) { if (tr && ID_RE.test(String(tr.Id || '')) && !seen[nid(tr.Id)]) { seen[nid(tr.Id)] = 1; list.push(tr); } });
      if (!list.length) return Promise.resolve({ ok: 0, failed: 0, cancelled: false });
      var key = collMeta ? collMeta.key : 'tracks:' + Date.now();
      if (jobs[key]) return jobs[key].promise;
      if (!persistAsked) { persistAsked = true; D.persist(); }
      var ctrl = typeof AbortController === 'function' ? new AbortController() : { signal: undefined, abort: function () { } };
      var job = { user: D.owner(), key: key, name: jobName || (collMeta && collMeta.name) || '', total: list.length, done: 0, failed: 0, part: 0, cancelled: false, ctrl: ctrl, noSpace: false, doneBytes: 0, doneTracks: 0, active: {} };
      jobs[key] = job;
      var q = quality(), coverMemo = {}, existing = [], next = 0, idsAll = list.map(function (x) { return nid(x.Id); });
      var firstCover = '';
      var coll = null;
      if (collMeta) {
        var prev = colls[collMeta.key];
        coll = { key: collMeta.key, type: collMeta.type, name: collMeta.name, sub: collMeta.sub || '', ids: idsAll, coverKey: '', href: collMeta.href || (prev && prev.href) || '', added: prev ? prev.added : Date.now() };
        var pr0 = pairOf(list[0]);
        if (pr0) coll.coverKey = nid(pr0[0]);
        colls[collMeta.key] = coll;
        D.saveColl(coll).then(null, function () { /* wird am Ende erneut versucht */ });
      }
      emit();
      function oneTrack(tr) {
        var id = nid(tr.Id);
        if (have[id] != null) { existing.push(id); job.done++; emit(); return Promise.resolve(); }
        var cur = job.active[id] = { got: 0, total: 0 };
        return room().then(function (free) {
          if (!free) { if (!job.cancelled) toast(t('offLimit')); job.cancelled = true; var full = new Error('limit'); full.name = 'AbortError'; throw full; }
          return fetchAudio(tr.Id, q, ctrl.signal, function (got, total) {
            job.part = total ? got / total : 0;
            if (got >= cur.got) noteBytes(got - cur.got);   // fiel das Laden auf MP3 zurueck, beginnt der Zaehler neu
            cur.got = got; cur.total = total;
          });
        }).then(function (a) {
          var pr = pairOf(tr), cp = Promise.resolve(null);
          if (pr) { var ck = nid(pr[0]); cp = coverMemo[ck] || (coverMemo[ck] = fetchCover(tr, ctrl.signal)); }
          return Promise.all([cp, fetchLyrics(tr.Id)]).then(function (both) {
            if (job.user !== D.owner()) return;
            var cv = both[0], ly = both[1];
            var meta = metaOf(tr);
            if (ly !== undefined) { meta.lyrics = ly; meta.lyr = 1; }
            meta.mime = a.mime; meta.q = a.q; meta.added = Date.now();
            if (collMeta) meta.colls = [collMeta.key]; else meta.explicit = true;
            return D.saveTrack(meta, a.blob, cv ? cv.key : '', cv ? cv.blob : null).then(function () {
              have[id] = a.blob.size; job.done++; job.part = 0; job.doneBytes += a.blob.size; job.doneTracks++; delete job.active[id]; emit();
            });
          });
        }).then(null, function (e) {
          delete job.active[id];
          if (job.cancelled || (e && e.name === 'AbortError')) return;
          if (isQuota(e)) { job.noSpace = true; job.cancelled = true; try { ctrl.abort(); } catch (e2) { /* egal */ } return; }
          job.failed++; job.done++; emit();
        });
      }
      function worker() {
        if (job.cancelled || next >= list.length) return Promise.resolve();
        var tr = list[next++];
        return oneTrack(tr).then(worker);
      }
      var workers = [];
      for (var w = 0; w < CONC; w++) workers.push(worker());
      job.promise = Promise.all(workers).then(function () {
        var fin = existing.length && job.user === D.owner() ? D.linkTracks(existing, collMeta ? collMeta.key : null, !collMeta) : Promise.resolve();
        return fin.then(null, function () { /* wird beim nächsten Laden ergänzt */ });
      }).then(function () {
        if (jobs[key] === job) delete jobs[key];
        return load(true);
      }).then(function () {
        if (job.noSpace) toast(t('offNoSpace'));
        else if (!job.cancelled) toast(job.failed ? t('offDoneSome', job.total - job.failed, job.failed) : t('offDone', job.total));
        emit();
        return { ok: job.total - job.failed, failed: job.failed, cancelled: job.cancelled };
      });
      return job.promise;
    }

    function cancel(key) { var j = jobs[key]; if (!j) return; j.cancelled = true; try { j.ctrl.abort(); } catch (e) { /* egal */ } emit(); }
    function cancelAll() { Object.keys(jobs).forEach(cancel); }
    function removeColl(key) { cancel(key); return D.removeColl(key).then(function () { return load(true); }); }
    function removeTrack(id, all) { return D.removeTrack(id, all).then(function () { return load(true); }); }
    function clearAll() { cancelAll(); return D.clearAll().then(function () { return load(true); }); }

    // Zustand einer Sammlung: none | busy | partial | done
    function collState(key) {
      if (jobs[key]) return 'busy';
      var c = colls[key];
      if (!c) return 'none';
      return c.ids.every(function (id) { return have[id] != null; }) ? 'done' : 'partial';
    }
    function progressOf(key) {
      var j = jobs[key];
      return j ? { done: j.done, total: j.total, fraction: Math.min(1, (j.done + (j.part || 0)) / Math.max(1, j.total)) } : null;
    }
    // Zusammenfassung aller laufenden Downloads fuer die Anzeige oben: Titel, Prozent, Tempo, geschaetzte Restzeit (null = nichts laeuft)
    function stats() {
      var list = Object.keys(jobs).map(function (k) { return jobs[k]; });
      if (!list.length) return null;
      var total = 0, done = 0, failed = 0, doneBytes = 0, doneTracks = 0, got = 0, known = 0, knownCount = 0, part = 0;
      list.forEach(function (j) {
        total += j.total; done += j.done; failed += j.failed; doneBytes += j.doneBytes || 0; doneTracks += j.doneTracks || 0;
        Object.keys(j.active || {}).forEach(function (k) {
          var a = j.active[k]; got += a.got;
          if (a.total > 0) { known += a.total; knownCount++; part += a.got / a.total; }
        });
      });
      var avg = doneTracks + knownCount ? (doneBytes + known) / (doneTracks + knownCount) : 0;   // mittlere Titelgroesse
      var loaded = doneBytes + got, left = total - done;
      var r = rate();
      var eta = avg && r > 20000 ? Math.max(0, (avg * left - got)) / r : null;
      return {
        jobs: list.length, name: list.length === 1 ? list[0].name : '', total: total, done: done, failed: failed,
        fraction: Math.min(1, (done + part) / Math.max(1, total)), loaded: loaded, estTotal: avg ? Math.max(loaded, Math.round(avg * (doneTracks + left))) : 0,
        rate: r, eta: eta, cancelled: list.every(function (j) { return j.cancelled; })
      };
    }
    // Wurde eine geladene Playlist geändert (Titel dazu/weg), zieht der Download nach.
    function syncIfDownloaded(meta, tracks) {
      var c = colls[meta.key];
      if (!c || jobs[meta.key] || !available() || Net.offline()) return;
      var ids = tracks.map(function (x) { return nid(x.Id); });
      var same = ids.length === c.ids.length && ids.every(function (id, i) { return c.ids[i] === id; });
      if (same) return;
      var inNew = {}; ids.forEach(function (id) { inNew[id] = 1; });
      var removed = c.ids.filter(function (id) { return !inNew[id]; });
      var wasDone = c.ids.every(function (id) { return have[id] != null; });
      var drop = removed.length ? D.dropFromColl(removed, meta.key) : Promise.resolve(), user = D.owner();
      drop.then(null, function () { /* nächstes Mal */ }).then(function () {
        if (user !== D.owner()) return;
        if (!wasDone) { c.ids = ids; return D.saveColl(c).then(function () { return load(true); }); }
        return start(tracks, meta);   // lädt nur, was fehlt, und schreibt die Sammlung neu
      });
    }
    function listen(fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; }

    return {
      available: available, load: load, watch: watch, listen: listen, quality: quality, setQuality: setQuality,
      has: function (id) { return have[nid(id)] != null; },
      isSingle: function (id) { return !!single[nid(id)]; },
      collState: collState, coll: function (key) { return colls[key] || null; }, allColls: function () { return Object.keys(colls).map(function (k) { return colls[k]; }); },
      progress: progressOf, stats: stats, jobList: function () { return Object.keys(jobs).map(function (k) { return jobs[k]; }); },
      sizeOf: function (id) { return have[nid(id)] || 0; },
      downloadColl: function (meta, tracks) { return start(tracks, meta); },
      downloadTrack: function (tr) { return start([tr], null, tr.Name); },
      removeColl: removeColl, removeTrack: removeTrack, clearAll: clearAll, cancel: cancel, cancelAll: cancelAll,
      syncIfDownloaded: syncIfDownloaded, lyricsOf: lyricsOf, backfillLyrics: backfillLyrics,
      usage: D.usage, estimate: D.estimate, persisted: D.persisted, persist: D.persist, tracks: D.allTracks
    };
  })();
  OFF.watch();
  ML.every(background('Konto-Wechsel prüfen', 2000, OFF.watch), 2000);
  ML.onWake(OFF.watch);
  ML.busy(function () { return OFFPLAY.active() && !!OFFPLAY.audio() && !OFFPLAY.audio().paused; });

  /* ---------- Download ---------- */
  function startDownload(url, filename, title, itemId) {
    var item = { url: url, itemId: itemId, serverId: serverId(), title: title, filename: filename };
    var shell = window.NativeShell;
    if (shell && shell.downloadFiles) { shell.downloadFiles([item]); return; }
    if (shell && shell.downloadFile) { shell.downloadFile(item); return; }
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click();
    if (a.parentNode) a.parentNode.removeChild(a);
  }

  function openDownload(pl) {
    var ui = makeSheet({ title: t('dlTitle') });
    sheetTitle(ui, t('dlTitle'), pl.item.Name);
    ui.sheet.appendChild(el('p', 'ml-sheet-text', t('dlText')));
    var go = btn('ml-pill ml-primary', t('dlStart'));
    go.addEventListener('click', function () {
      var c = ML.client();
      var url = c.getUrl('MusicLook/Playlist/' + pl.id + '/Download', { ApiKey: c.accessToken() });
      startDownload(url, pl.item.Name + '.zip', pl.item.Name, pl.id);
      toast(t('dlStarted'));
      ui.close();
    });
    ui.sheet.appendChild(go);
  }

  /* ---------- Cover und Details bearbeiten ---------- */
  function postText(path, text) {
    var c = ML.client();
    var to = c.getUrl(path);
    return tracked('POST', to, c.ajax({ type: 'POST', url: to, data: text, contentType: 'text/plain' }));
  }

  // Quadratischer Ausschnitt, hoechstens 800 x 800, als JPEG (base64 ohne Praefix).
  function imageFileToJpeg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth, h = img.naturalHeight;
          if (!w || !h) throw new Error('empty image');
          var side = Math.min(w, h), out = Math.min(800, side);
          var cv = document.createElement('canvas');
          cv.width = out; cv.height = out;
          var g = cv.getContext('2d');
          g.fillStyle = '#000'; g.fillRect(0, 0, out, out);
          g.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out);
          var data = cv.toDataURL('image/jpeg', 0.86);
          URL.revokeObjectURL(url);
          resolve({ base64: data.slice(data.indexOf(',') + 1), preview: data });
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('unreadable image')); };
      img.src = url;
    });
  }

  function openDetails(ctx, opts) {
    var pl = ctx.pl;
    var pending = null, removeCover = false;
    var ui = makeSheet({ cls: 'ml-tall', title: t('detailsTitle') });
    sheetTitle(ui, t('detailsTitle'));

    var file = el('input');
    file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
    var preview = el('button', 'ml-cover-edit');
    preview.type = 'button';
    preview.setAttribute('aria-label', t('chooseImage'));
    function showPreview(url, noCustom) {
      preview.textContent = '';
      preview.appendChild(url ? cover(url, 'ml-cover-edit-img') : noCustom ? mosaic(ctx.tracks, 'ml-cover-edit-img') : coverFor(ctx, 'ml-cover-edit-img'));
      preview.appendChild(el('span', 'ml-cover-edit-badge')).appendChild(icon('camera'));
    }
    showPreview(null);
    preview.addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      var f = file.files && file.files[0];
      if (!f) return;
      imageFileToJpeg(f).then(function (r) { pending = r.base64; removeCover = false; showPreview(r.preview); refresh(); }, function () { toast(t('coverFailed')); });
    });
    ui.sheet.appendChild(file);
    ui.sheet.appendChild(preview);
    ui.sheet.appendChild(el('div', 'ml-sheet-note ml-center', t('coverHint')));

    var nameLabel = el('label', 'ml-label', t('nameLabel'));
    var name = el('input', 'ml-field ml-field-box');
    name.type = 'text'; name.maxLength = 100; name.value = pl.item.Name || '';
    var descLabel = el('label', 'ml-label', t('descLabel'));
    var desc = el('textarea', 'ml-field ml-field-box ml-textarea');
    desc.maxLength = 500; desc.rows = 3; desc.placeholder = t('descPh'); desc.value = pl.item.Overview || '';
    add(ui.sheet, nameLabel, name, descLabel, desc);

    var row = el('div', 'ml-sheet-actions');
    var drop = btn('ml-pill ml-flat', t('removeImage'));
    var save = btn('ml-pill ml-primary', t('save'));
    drop.addEventListener('click', function () { pending = null; removeCover = true; showPreview(null, true); refresh(); });
    function refresh() { drop.hidden = !((pl.info.customCover && !removeCover) || pending); }
    refresh();
    add(row, drop, save);
    ui.sheet.appendChild(row);

    save.addEventListener('click', function () {
      var newName = name.value.trim();
      if (!newName) { name.focus(); return; }
      save.disabled = true;
      var job = Promise.resolve();
      if (newName !== pl.item.Name) job = job.then(function () { return call('POST', 'Playlists/' + pl.id, null, { Name: newName }); });
      if (desc.value.trim() !== (pl.item.Overview || '').trim()) job = job.then(function () { return call('POST', 'MusicLook/Playlist/' + pl.id + '/Details', null, { description: desc.value }); });
      if (pending) job = job.then(function () { return postText('MusicLook/Playlist/' + pl.id + '/Cover', pending); });
      else if (removeCover && pl.info.customCover) job = job.then(function () { return call('DELETE', 'MusicLook/Playlist/' + pl.id + '/Cover'); });
      job.then(function () {
        invalidatePlaylists();
        toast(t('detailsSaved'));
        ui.close();
        ctx.reload();
      }, function () { save.disabled = false; toast(pending ? t('coverFailed') : t('detailsFailed')); });
    });
    if (opts && opts.pickCover) file.click();
  }

  /* ---------- Titel-Zeilen ---------- */
  function openArtist(artists) {
    if (!artists || !artists.length) return;
    if (artists.length === 1) { go('#/details?id=' + artists[0].Id + (serverId() ? '&serverId=' + serverId() : '')); return; }
    openMenu({ title: t('pickArtist'), cover: null }, artists.map(function (a) {
      return { icon: 'person', label: a.Name, run: function () { go('#/details?id=' + a.Id + (serverId() ? '&serverId=' + serverId() : '')); } };
    }));
  }

  // Herz eines Titels umschalten; Liste und Player werden aktualisiert.
  function toggleLike(track, ctx, index, heartBtn) {
    var was = !!(track.UserData && track.UserData.IsFavorite);
    if (heartBtn) heartBtn.disabled = true;
    return setFavorite(track.Id, !was).then(function () {
      track.UserData = track.UserData || {};
      track.UserData.IsFavorite = !was;
      Player.refreshFavorite(track.Id, !was);
      toast(t(!was ? 'likedAdded' : 'likedRemoved'));
      if (ctx && ctx.kind === 'liked' && was) {
        var i = ctx.tracks.indexOf(track);
        if (i >= 0) ctx.tracks.splice(i, 1);
        ctx.renderTracks();
      } else if (heartBtn) {
        heartBtn.disabled = false;
        heartBtn.classList.toggle('ml-on', !was);
        heartBtn.textContent = '';
        heartBtn.appendChild(icon(!was ? 'heart' : 'heart_o'));
      }
    }, function () { if (heartBtn) heartBtn.disabled = false; toast(t('likedFailed')); });
  }

  function trackMenu(track, ctx, index) {
    if (Net.offline() || track.__local) {   // ohne Server: nur, was auf dem Geraet geht
      openMenu({ title: track.Name, subtitle: firstArtist(track), cover: itemImg(track, 120) }, [
        offTrackEntry(track),
        { icon: 'speed', label: t('mSpeed'), run: openSpeed },
        { icon: 'moon', label: t('sleepMenu'), run: function () { Sleep.open(); } }
      ]);
      return;
    }
    var liked = !!(track.UserData && track.UserData.IsFavorite);
    var inPlaylist = ctx.kind === 'playlist' && ctx.canEdit && track.PlaylistItemId;
    openMenu({ title: track.Name, subtitle: firstArtist(track), cover: itemImg(track, 120) }, [
      { icon: 'share', label: t('mShare'), run: function () {
        openShare({ url: linkFor(track.AlbumId || track.Id), title: track.Name, subtitle: firstArtist(track), cover: itemImg(track, 120), note: t('shareLinkTrack') });
      } },
      { icon: 'playlist_add', label: t('mAddToPlaylist'), run: function () { addToPlaylist([track.Id]); } },
      { icon: 'info', label: t('mWrong'), run: function () { markWrongRecording([track.Id]); } },
      { icon: liked ? 'heart' : 'heart_o', label: liked ? t('mUnlike') : t('mLike'), run: function () { toggleLike(track, ctx, index); } },
      { hidden: !inPlaylist, icon: 'remove', label: t('mRemoveFromPlaylist'), run: function () {
        whenFull(ctx, function () { changeEntry(ctx, track, null); });
      } },
      { icon: 'queue', label: t('mQueue'), run: function () { queueIds([track.Id]); } },
      offTrackEntry(track),
      { hidden: !track.AlbumId, icon: 'album', label: t('mAlbum'), run: function () {
        go('#/details?id=' + track.AlbumId + (serverId() ? '&serverId=' + serverId() : ''));
      } },
      { hidden: !(track.ArtistItems && track.ArtistItems.length), icon: 'person', label: t('mArtist'), run: function () { openArtist(track.ArtistItems); } },
      { icon: 'speed', label: t('mSpeed'), run: openSpeed },
      { icon: 'moon', label: t('sleepMenu'), run: function () { Sleep.open(); } },
      { hidden: !ML.config().jamEnabled, icon: 'group', label: jamLabel(), run: function () { jamWith([track.Id]); } },
      { hidden: !isMusicCat(catMemo[nid(track.Id)]), icon: 'radio', label: t('mRadio'), run: function () { songRadio(track); } },
      { icon: 'info', label: t('mInfo'), run: function () { openSongInfo(track); } },
      editEntry(track, function () { if (ctx.reload) ctx.reload(); }),
      deleteFileEntry(track, function () {
        if (ctx.tracks && ctx.tracks[index] === track && ctx.renderTracks) { ctx.tracks.splice(index, 1); ctx.renderTracks(); } else if (ctx.reload) ctx.reload();
      })
    ]);
  }

  /* Titeltabelle am Computer: # | Titel | Album | Dauer (wie bei Spotify) */
  function tableHead(ctx) {
    if (!isWide() || ctx.edit) return null;
    var h = el('div', 'ml-thead' + (ctx.kind === 'album' ? ' ml-trow-2' : ''));
    h.appendChild(el('div', 'ml-trow-num', t('colNum')));
    h.appendChild(el('div', null, t('colTitle')));
    if (ctx.kind !== 'album') h.appendChild(el('div', null, t('colAlbum')));
    var d = el('div', 'ml-trow-dur'); d.appendChild(icon('clock')); d.title = t('colDuration');
    h.appendChild(d);
    h.appendChild(el('div')); h.appendChild(el('div'));
    return h;
  }

  // Kuenstlername in einer Titelzeile: Antippen oeffnet den Kuenstler (ohne den Titel zu starten), wie beim Album.
  var lastPointer = '';
  document.addEventListener('pointerdown', function (e) { lastPointer = e.pointerType || ''; }, true);
  function artistLink(track, name) {
    var ai = track.ArtistItems || [];
    var first = ai.filter(function (a) { return a && a.Name === name && ID_RE.test(String(a.Id || '')); })[0] || ai.filter(function (a) { return a && ID_RE.test(String(a.Id || '')); })[0];
    if (!first) return document.createTextNode(name);
    var a = el('span', 'ml-track-artist', name);
    a.setAttribute('role', 'link');
    // Mit dem Finger (Tablet) gehoert die ganze Zeile zum Titel, wie am Handy; zum Kuenstler geht es dann ueber das Menue "..."
    a.addEventListener('click', function (e) { if (lastPointer === 'touch') return; e.stopPropagation(); openArtist([first]); });
    return a;
  }

  function trackRowWide(track, i, ctx) {
    var row = el('div', 'ml-track ml-trow' + (ctx.kind === 'album' ? ' ml-trow-2' : ''));
    row.dataset.id = track.Id;
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    var num = el('div', 'ml-trow-num');
    num.appendChild(el('span', 'ml-trow-n', String(i + 1)));
    num.appendChild(icon('play', 'ml-trow-play'));
    row.appendChild(num);
    var main = el('div', 'ml-trow-main');
    if (ctx.kind !== 'album') main.appendChild(cover(itemImg(track, 96), 'ml-trow-cover'));
    var tx = el('div', 'ml-trow-text');
    tx.appendChild(el('div', 'ml-track-title', track.Name));
    var sub = firstArtist(track);
    var subEl = el('div', 'ml-track-sub');
    var bd = offBadge(); bd.hidden = !OFF.has(track.Id); subEl.appendChild(bd);
    if (sub) subEl.appendChild(artistLink(track, sub));
    tx.appendChild(subEl);
    main.appendChild(tx);
    row.appendChild(main);
    if (ctx.kind !== 'album') {
      var alb = el('div', 'ml-trow-album');
      if (track.AlbumId && track.Album) {
        var al = btn('ml-trow-albumlink', track.Album);
        al.addEventListener('click', function (e) { e.stopPropagation(); go('#/details?id=' + track.AlbumId + (serverId() ? '&serverId=' + serverId() : '')); });
        alb.appendChild(al);
      } else alb.textContent = track.Album || '';
      row.appendChild(alb);
    }
    row.appendChild(el('div', 'ml-trow-dur', track.RunTimeTicks ? fmtClock(track.RunTimeTicks / 1e7) : ''));
    var isLiked = !!(track.UserData && track.UserData.IsFavorite);
    var heart = iconBtn(isLiked ? 'heart' : 'heart_o', isLiked ? t('mUnlike') : t('mLike'), 'ml-track-heart' + (isLiked ? ' ml-on' : ''));
    heart.addEventListener('click', function (e) { e.stopPropagation(); toggleLike(track, ctx, i, heart); });
    row.appendChild(heart);
    row.appendChild(iconBtn('more_v', t('more'), 'ml-track-more', function () { trackMenu(track, ctx, i); }));
    function play() { playIds(idsOf(ctx.tracks), i, { ctx: ctxKeyOf(ctx), track: track, more: moreOf(ctx) }); }
    row.addEventListener('click', play);
    row.addEventListener('dblclick', play);
    row.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target === row) { e.preventDefault(); play(); } });
    return row;
  }

  trackRow = timed('trackRow', 'musiclookapp.js', trackRow);
  function trackRow(track, i, ctx) {
    if (isWide() && !ctx.edit) return trackRowWide(track, i, ctx);
    var row = el('div', 'ml-track');
    row.dataset.id = track.Id;
    var main = el('div', 'ml-track-main');
    main.appendChild(el('div', 'ml-track-title', track.Name));
    var sub = firstArtist(track);
    var subEl = el('div', 'ml-track-sub');
    var bd = offBadge(); bd.hidden = !OFF.has(track.Id); subEl.appendChild(bd);
    // Am Handy ist der Name nur Text: ein Tipp darauf spielt den Titel (zum Kuenstler geht es ueber das Menue "...").
    if (sub) subEl.appendChild(document.createTextNode(sub));
    main.appendChild(subEl);

    if (ctx.edit) {
      row.classList.add('ml-editing');
      var rm = iconBtn('remove', t('removeTrack'), 'ml-remove-btn', function () {
        changeEntry(ctx, track, null);
      });
      row.dataset.idx = String(i);
      var grip = iconBtn('drag', t('dragHandle'), 'ml-drag-handle');
      grip.tabIndex = -1;
      add(row, grip, rm, cover(itemImg(track, 96), 'ml-track-cover'), main);
      var up = iconBtn('up_arrow', t('moveUp'), '', function () { moveTrack(ctx, i, -1); });
      var down = iconBtn('down_arrow', t('moveDown'), '', function () { moveTrack(ctx, i, 1); });
      up.disabled = i === 0; down.disabled = i === ctx.tracks.length - 1;
      add(row, up, down);
      return row;
    }

    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    row.appendChild(cover(itemImg(track, 96), 'ml-track-cover'));
    row.appendChild(main);
    var isLiked = !!(track.UserData && track.UserData.IsFavorite);
    if (ctx.kind === 'liked' || isWide()) {
      var heart = iconBtn(isLiked ? 'heart' : 'heart_o', isLiked ? t('mUnlike') : t('mLike'), 'ml-track-heart' + (isLiked ? ' ml-on' : ''));
      heart.addEventListener('click', function (e) { e.stopPropagation(); toggleLike(track, ctx, i, heart); });
      row.appendChild(heart);
    }
    var more = iconBtn('more_v', t('more'), 'ml-track-more', function () { trackMenu(track, ctx, i); });
    row.appendChild(more);
    function play() { playIds(idsOf(ctx.tracks), i, { ctx: ctxKeyOf(ctx), track: track, more: moreOf(ctx) }); }
    row.addEventListener('click', play);
    row.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target === row) { e.preventDefault(); play(); } });
    return row;
  }

  function moveTrack(ctx, i, dir) { moveTrackTo(ctx, i, i + dir); }
  /* Titel an Position to verschieben oder entfernen (to = null). Die Ansicht aendert sich sofort, die Anfragen laufen nacheinander; bei einem Fehler
     wird der Stand des Servers neu geladen. Jellyfin kennt Eintraege nur ueber die Titel-ID: sind Titel doppelt in der Liste, geht es ueber die Position. */
  function changeEntry(ctx, track, to) {
    var i = ctx.tracks.indexOf(track), seen = {}, base = 'Playlists/' + ctx.pl.id + '/Items';
    if (i < 0) return Promise.resolve();
    var twins = ctx.tracks.some(function (x) { var k = nid(x.Id); if (seen[k]) return true; seen[k] = 1; return false; });
    ctx.tracks.splice(i, 1);
    if (to != null) ctx.tracks.splice(to, 0, track);
    ctx.renderTracks();
    ctx.job = (ctx.job || Promise.resolve()).then(function () {
      if (twins) return call('POST', 'MusicLook/Playlist/' + ctx.pl.id + '/Entry', null, { ItemId: track.Id, From: i, To: to });
      return to == null ? call('DELETE', base, { entryIds: track.PlaylistItemId }) : call('POST', base + '/' + track.PlaylistItemId + '/Move/' + to);
    }).then(function () { invalidatePlaylists(); }, function () { toast(t('editFailed')); ctx.reload(); });
    return ctx.job;
  }
  function moveTrackTo(ctx, i, j) {
    if (i === j || i < 0 || j < 0 || i >= ctx.tracks.length || j >= ctx.tracks.length) { ctx.renderTracks(); return Promise.resolve(); }
    return changeEntry(ctx, ctx.tracks[i], j);
  }

  /* ---------- Cover einer Detailseite ---------- */
  // Mosaik aus vier verschiedenen Album-Covern; bei weniger Covern das erste, sonst ein Platzhalter.
  function mosaic(tracks, cls) {
    var seen = {}, urls = [];
    for (var i = 0; i < tracks.length && urls.length < 4; i++) {
      var key = tracks[i].AlbumId || tracks[i].__cover || tracks[i].Id;
      if (seen[key]) continue;
      var u = itemImg(tracks[i], 300);
      if (!u) continue;
      seen[key] = true; urls.push(u);
    }
    if (urls.length >= 4) {
      var g = el('div', 'ml-mosaic' + (cls ? ' ' + cls : ''));
      urls.forEach(function (u2) { g.appendChild(cover(u2, 'ml-mosaic-cell')); });
      return g;
    }
    return cover(urls[0] || null, cls);
  }

  function coverFor(ctx, cls) {
    if (ctx.kind === 'liked') {
      var h = el('div', 'ml-cover ml-liked-cover' + (cls ? ' ' + cls : ''));
      h.appendChild(icon('heart'));
      return h;
    }
    if (ctx.kind === 'album') {
      var au = itemImg(ctx.album, 600);
      return au ? cover(au, cls) : mosaic(ctx.tracks, cls);
    }
    if (ctx.kind === 'mix') return mosaic(ctx.tracks, cls);
    var pl = ctx.pl;
    var custom = playlistCoverUrl(pl, 600);
    return custom ? cover(custom, cls) : mosaic(ctx.tracks, cls);
  }

  function avatar(userId, name) {
    var a = el('span', 'ml-avatar');
    a.appendChild(el('span', 'ml-avatar-initial', String(name || '?').charAt(0).toUpperCase()));
    var u = userImgUrl(userId);
    if (u) {
      var i = el('img');
      i.alt = ''; i.addEventListener('error', function () { if (i.parentNode) i.parentNode.removeChild(i); });
      i.src = u;
      a.appendChild(i);
    }
    return a;
  }

  var meCache = null;
  function loadMe() {
    if (!meCache) meCache = call('GET', 'Users/' + uid()).then(function (u) {
      var po = u.Policy || {};
      meNow = { admin: !!po.IsAdministrator, del: !!(po.EnableContentDeletion || (po.EnableContentDeletionFromFolders || []).length) };
      return { id: u.Id, name: u.Name, admin: meNow.admin };
    }, function () { meCache = null; return { id: uid(), name: '' }; });
    return meCache;
  }

  /* ---------- Metadaten bearbeiten, Bild ersetzen, Datei loeschen (Titel, Alben, Kuenstler) ----------
     Der Server erlaubt Metadaten und Bilder nur Administratoren (POST Items/{id}, Items/{id}/Images/...), das Loeschen jedem mit Loeschrecht
     fuer den Eintrag (DELETE Items/{id} loescht auch die Datei). meNow: Rechte des Kontos, fuer Menues ohne Warten lesbar. */
  var meNow = { admin: false, del: false };
  function editEntry(item, done) {
    loadMe();
    return { hidden: !meNow.admin, icon: 'edit', label: t('mEditMeta'), run: function () { openItemEdit(item.Id, done); } };
  }
  function deleteFileEntry(item, done) {
    return { hidden: !meNow.del, icon: 'del', danger: true, label: t('mDeleteFile'), run: function () {
      call('GET', 'Items/' + item.Id, { userId: uid() }).then(function (it) {
        if (!it || !it.CanDelete) { toast(t('delNoRight')); return null; }
        return confirmSheet(t('delFileTitle'), t(it.Type === 'MusicAlbum' ? 'delAlbumText' : 'delFileText', it.Name), t('mDeleteFile'), true).then(function (yes) {
          return yes ? call('DELETE', 'Items/' + item.Id).then(function () { toast(t('delFileDone')); if (done) done(); }) : null;
        });
      }).catch(function () { toast(t('deleteFailed')); });
    } };
  }
  function openItemEdit(id, done) {
    call('GET', 'Items/' + id, { userId: uid() }).then(function (it) {
      var pending = null, noImg = false, F = {};
      var ui = makeSheet({ cls: 'ml-tall ml-edit-item', title: t('mEditMeta') });
      sheetTitle(ui, t('mEditMeta'), it.Name);
      var file = el('input');
      file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
      var preview = el('button', 'ml-cover-edit');
      preview.type = 'button';
      preview.setAttribute('aria-label', t('chooseImage'));
      function show(url) {
        preview.textContent = '';
        preview.appendChild(cover(url, 'ml-cover-edit-img'));
        preview.appendChild(el('span', 'ml-cover-edit-badge')).appendChild(icon('camera'));
      }
      show(itemImg(it, 300));
      preview.addEventListener('click', function () { file.click(); });
      file.addEventListener('change', function () {
        var f = file.files && file.files[0];
        if (f) imageFileToJpeg(f).then(function (r) { pending = r.base64; noImg = false; show(r.preview); }, function () { toast(t('coverFailed')); });
      });
      var noB = btn('ml-pill ml-flat ml-edit-noimg', t('editNoImg'));
      noB.addEventListener('click', function () { pending = null; noImg = true; show(null); });
      var noRow = el('div', 'ml-sheet-note ml-center');
      noRow.appendChild(noB);
      add(ui.sheet, file, preview, noRow);
      function names(a) { return (a || []).map(function (x) { return x.Name; }).join('; '); }
      function listOf(v) { return v.split(';').map(function (x) { return x.trim(); }).filter(Boolean); }
      function field(key, label, value, num) {
        var inp = el('input', 'ml-field ml-field-box');
        inp.type = 'text'; inp.value = value == null ? '' : String(value); inp.dataset.f = key;
        if (num) inp.inputMode = 'numeric';
        add(ui.sheet, el('label', 'ml-label', label), inp);
        F[key] = inp;
      }
      var song = it.Type === 'Audio', artist = it.Type === 'MusicArtist';
      field('name', t('nameLabel'), it.Name);
      if (song) { field('artists', t('fArtists'), names(it.ArtistItems)); field('album', t('fAlbum'), it.Album); }
      if (!artist) field('albumArtists', t('fAlbumArtists'), names(it.AlbumArtists));
      if (song) { field('index', t('fIndex'), it.IndexNumber, true); field('disc', t('fDisc'), it.ParentIndexNumber, true); }
      if (!artist) { field('year', t('fYear'), it.ProductionYear, true); field('genres', t('fGenres'), (it.Genres || []).join('; ')); }
      function num(inp) { var n = parseInt(inp.value, 10); return isNaN(n) ? null : n; }
      var row = el('div', 'ml-sheet-actions');
      var no = btn('ml-pill ml-flat', t('cancel')), save = btn('ml-pill ml-primary', t('save'));
      no.addEventListener('click', function () { ui.close(); });
      save.addEventListener('click', function () {
        if (!F.name.value.trim()) { F.name.focus(); return; }
        save.disabled = true;
        // Der Server uebernimmt den ganzen Eintrag: deshalb wird der vollstaendig gelesene Eintrag mit den geaenderten Feldern zurueckgeschickt.
        it.Name = F.name.value.trim();
        if (F.artists) { it.Artists = listOf(F.artists.value); it.ArtistItems = it.Artists.map(function (n) { return { Name: n }; }); }
        if (F.album) it.Album = F.album.value.trim();
        if (F.albumArtists) { it.AlbumArtists = listOf(F.albumArtists.value).map(function (n) { return { Name: n }; }); it.AlbumArtist = it.AlbumArtists.length ? it.AlbumArtists[0].Name : ''; }
        if (F.index) { it.IndexNumber = num(F.index); it.ParentIndexNumber = num(F.disc); }
        if (F.year) { it.ProductionYear = num(F.year); it.Genres = listOf(F.genres.value); }
        var c = ML.client();
        call('POST', 'Items/' + id, null, it).then(function () {
          if (pending) return c.ajax({ type: 'POST', url: c.getUrl('Items/' + id + '/Images/Primary'), data: pending, contentType: 'image/jpeg' });
          return noImg ? call('DELETE', 'Items/' + id + '/Images/Primary') : null;
        }).then(function () { toast(t('editSaved')); ui.close(); if (done) done(); }, function () { save.disabled = false; toast(t('editFailed')); });
      });
      add(row, no, save);
      ui.sheet.appendChild(row);
    }, function () { toast(t('loadFailed')); });
  }

  /* ---------- Playlist-Menue ---------- */
  function playlistMenu(ctx) {
    if (ctx.full) { whenFull(ctx, function () { playlistMenu(ctx); }); return; }
    var pl = ctx.pl, info = pl ? pl.info : null;
    var ids = idsOf(ctx.tracks);
    var title = ctx.kind === 'liked' ? t('liked') : ctx.kind === 'album' ? ctx.album.Name : ctx.kind === 'mix' ? ctx.mix.title : pl.item.Name;
    var sub = ctx.kind === 'playlist' ? t('ownerLine', info.ownerName || '') : ctx.kind === 'album' ? t('albumLine', albumArtistLine(ctx.album)) : ctx.kind === 'mix' ? ctx.mix.label : t('playlist');
    var entries = [];
    var jamOk = ML.config().jamEnabled;

    if (ctx.offline) {   // ohne Server: nur Abspielen und Entfernen des Downloads
      var mk = offMetaOf(ctx);
      entries = [{ hidden: !mk, icon: 'del', label: t('offRemove'), danger: true, run: function () {
        confirmSheet(t('offRemoveTitle'), t('offRemoveText', mk.name), t('offRemove'), true).then(function (yes) {
          if (yes) OFF.removeColl(mk.key).then(function () { toast(t('offRemoved')); leaveDetail(); });
        });
      } }];
    } else if (ctx.kind === 'playlist') {
      entries = [
        { icon: 'share', label: t('mShare'), run: function () { shareList(ctx); } },
        { hidden: !info.canEdit, icon: 'playlist_add', label: t('mAddHere'), run: function () { openAddSongs(pl, ctx.reload); } },
        { hidden: !info.canEdit, icon: 'edit', label: t('mEdit'), run: function () { ctx.edit = true; ctx.renderAll(); } },
        { hidden: !info.canEdit, icon: 'edit', label: t('mDetails'), run: function () { openDetails(ctx); } },
        { hidden: !info.canEdit, icon: 'camera', label: t('mCover'), run: function () { openDetails(ctx, { pickCover: true }); } },
        { hidden: !info.isOwner, icon: 'del', label: t('mDelete'), danger: true, run: function () { deletePlaylist(ctx); } },
        { icon: 'download', label: t('mDownload'), run: function () { openDownload(pl); } },
        { icon: 'download', label: t('m3uMenu'), run: function () { openM3uExport(pl); } },
        { icon: 'queue', label: t('mQueue'), run: function () { queueIds(ids); } },
        { icon: 'playlist_add', label: t('mAddOther'), run: function () { addToPlaylist(ids, { excludeId: pl.id }); } },
        { hidden: !info.isOwner, icon: 'person_add', label: t('mInvite'), run: function () { ML.openShareSheet(pl.id); } },
        { hidden: !jamOk, icon: 'group', label: jamLabel(), run: function () { jamWith(ids); } },
        { hidden: !(info.sharedWithMe && !info.isOwner), icon: 'close', label: t('mLeave'), run: function () { leavePlaylist(ctx); } },
        { hidden: !info.isOwner, icon: info.isPublic ? 'lock' : 'public', label: info.isPublic ? t('mPrivate') : t('mPublic'), run: function () { toggleVisibility(ctx); } }
      ];
    } else if (ctx.kind === 'album') {
      entries = [
        { hidden: ctx.book && ctx.album.Type !== 'MusicAlbum', icon: 'share', label: t('mShare'), run: function () {
          openShare({ url: linkFor(ctx.album.Id), title: ctx.album.Name, subtitle: albumArtistLine(ctx.album), cover: itemImg(ctx.album, 120), note: '' });
        } },
        { icon: 'playlist_add', label: t('mAddToPlaylist'), run: function () { addToPlaylist(ids); } },
        { icon: 'queue', label: t('mQueue'), run: function () { queueIds(ids); } },
        { hidden: !jamOk, icon: 'group', label: jamLabel(), run: function () { jamWith(ids); } },
        { hidden: !albumArtistItems(ctx.album).length, icon: 'person', label: t('mArtist'), run: function () { openArtist(albumArtistItems(ctx.album)); } },
        editEntry(ctx.album, function () { if (ctx.reload) ctx.reload(); }),
        deleteFileEntry(ctx.album, leaveDetail)
      ];
    } else {
      var isMix = ctx.kind === 'mix' && ctx.mix, isSmart = isMix && ctx.mix.kind === 'smart', dyn = isMix && (ctx.mix.kind === 'smart' || ctx.mix.kind === 'genre');
      entries = [
        { hidden: !isSmart, icon: 'tune', label: t('smartEdit'), run: function () { Smart.byId(ctx.mix.id).then(function (r) { if (r) Smart.edit(r, function () { if (ctx.reload) ctx.reload(); }); }); } },
        { hidden: !dyn, icon: 'repeat', label: t('smartRefresh'), run: function () { if (ctx.reload) ctx.reload(); } },
        { hidden: !isMix || !ids.length, icon: 'playlist_add', label: t('smartToPlaylist'), run: function () {
          newPlaylistDialog(ids, { onCreated: function (pid) { invalidatePlaylists(); go('#/details?id=' + pid + (serverId() ? '&serverId=' + serverId() : '')); } });
        } },
        { icon: 'queue', label: t('mQueue'), run: function () { queueIds(ids); } },
        { icon: 'playlist_add', label: t('mAddToPlaylist'), run: function () { addToPlaylist(ids); } },
        { hidden: !jamOk, icon: 'group', label: jamLabel(), run: function () { jamWith(ids); } },
        { hidden: !isSmart, icon: 'del', label: t('smartDelete'), danger: true, run: function () { Smart.byId(ctx.mix.id).then(function (r) { if (r) Smart.confirmRemove(r, leaveDetail); }); } }
      ];
    }
    if (!ctx.offline) entries.unshift(offLocalEntry(ctx));
    openMenu({ title: title, subtitle: sub, cover: null, coverEl: coverFor(ctx, '') }, entries);
  }

  function shareList(ctx) {
    var pl = ctx.pl;
    openShare({
      url: linkFor(pl.id), title: pl.item.Name, subtitle: t('ownerLine', pl.info.ownerName || ''),
      cover: playlistCoverUrl(pl, 120) || itemImg(ctx.tracks[0], 120), invite: pl.info.isOwner ? pl.id : null
    });
  }

  function deletePlaylist(ctx) {
    var pl = ctx.pl;
    confirmSheet(t('deleteTitle'), t('deleteText', pl.item.Name), t('del'), true).then(function (yes) {
      if (!yes) return;
      // Stock-Endpunkt: loescht nur die Playlist, nie die verlinkten Titel.
      call('DELETE', 'Items/' + pl.id).then(function () {
        invalidatePlaylists(); toast(t('deleted')); leaveDetail();
      }, function () { toast(t('deleteFailed')); });
    });
  }

  function leavePlaylist(ctx) {
    call('POST', 'MusicLook/Playlist/' + ctx.pl.id + '/Leave').then(function () {
      invalidatePlaylists(); toast(t('left')); leaveDetail();
    }, function () { toast(t('leaveFailed')); });
  }

  function toggleVisibility(ctx) {
    var pl = ctx.pl, makePublic = !pl.info.isPublic;
    call('POST', 'Playlists/' + pl.id, null, { IsPublic: makePublic }).then(function () {
      pl.info.isPublic = makePublic; invalidatePlaylists();
      toast(t(makePublic ? 'madePublic' : 'madePrivate'));
      ctx.renderAll();
    }, function () { toast(t('visibilityFailed')); });
  }

  // Zurueck zur vorherigen Ansicht der App (Browser-Verlauf), sonst zur Musik-Startseite.
  function leaveDetail() {
    var lib = state.libraryId;
    if (state.trail.length > 1 && window.history.length > 1) window.history.back();
    else go('#/music' + (lib ? '?topParentId=' + lib + '&collectionType=music' : ''));
  }

  /* ---------- Zusatztexte ---------- */
  (function () {
    var extra = {
      de: {
        forYouToday: 'Für heute empfohlen', forYouSub: 'Passend zu dem, was du zuletzt gehört hast', forUser: 'Für {0}', forUserSub: 'Deine Mixe – passend zu deinem Geschmack', stations: 'Empfohlene Sender', stationsSub: 'Radio zu Künstlern, die du magst',
        topMixes: 'Deine Top-Mixtapes', topMixesSub: 'Zu deinen meistgehörten Künstlern', likedAlbums: 'Alben mit Songs, die dir gefallen', likedAlbumsSub: 'Mit deinen Lieblingssongs', mixN: 'Mix {0}', mixLbl: 'Mix', mixtapeLbl: 'Mixtape', radioLbl: 'Radio', mixtapeOf: '{0} Mixtape', mixtapeSub: 'Ausgehend von „{0}“', andMore: ' und mehr', autoplayIsOn: 'Autoplay ist an', autoplayIsOff: 'Autoplay ist aus', autoQueue: 'Empfohlen – Autoplay', eqTitle: 'Equalizer', eqSub: 'Wirkt auf Musik, die in diesem Browser abgespielt wird. Die Bearbeitung läuft auf deinem Gerät, nicht auf dem Server. Änderungen sind nach dem Loslassen sofort zu hören.', eqPresets: 'Voreinstellungen', eq_flat: 'Flach', eq_music: 'Musik', eq_sermon: 'Predigt', eq_audiobook: 'Hörbuch', eq_bass: 'Bass', eq_treble: 'Höhen', eq_custom: 'Eigene', eqDeess: 'De-Esser', eqDeessSub: 'Dämpft scharfe S-Laute bei Sprache.', eqDenoise: 'Rauschunterdrückung', eqDenoiseSub: 'Automatisch, für Sprache und alte Aufnahmen. Bei Musik besser aus.', eqReset: 'Zurücksetzen', eqApply: 'Übernehmen', eqApplied: 'Equalizer übernommen', eqIOS: 'Auf iPhone und iPad ist der Equalizer im Browser nicht verfügbar: Jellyfin selbst vermeidet dort Web Audio, weil es Tempo und Tonhöhe der Wiedergabe stört.', eqUnsupported: 'Dieser Browser unterstützt Web Audio nicht.', eqRemote: 'Gerade läuft die Musik auf einem anderen Gerät. Der Equalizer wirkt erst, wenn du hier abspielst.', eqNoDsp: 'Rauschunterdrückung und De-Esser konnten in diesem Browser nicht gestartet werden.', eqLift: 'Lautheit anheben', eqLiftSub: 'Jellyfins Angleichung zielt auf −18 LUFS, Spotify auf −14. Ein Begrenzer verhindert Übersteuern.', eqLiftOff: 'Aus', eqLift4: '+4 dB · wie Spotify', eqLift7: '+7 dB · laut',
        jellyfinHome: 'Jellyfin-Startseite', allLibs: 'Alle Bibliotheken', allLibsHint: 'Zurück zu Jellyfin: Filme, Serien und mehr', appMenu: 'Menü', emptyPlaylist: 'Diese Playlist ist leer.', addFirstSongs: 'Titel hinzufügen',
        upNext: 'Als Nächstes', openPlayer: 'Wiedergabe öffnen', collapse: 'Minimieren', seekLabel: 'Position', queueNow: 'Läuft gerade',
        backToSpotify: 'Spotify-Ansicht', likedSub: 'Playlist • {0}', moreTracks: 'Weitere Titel', noPlaylistsShared: 'Noch nichts mit dir geteilt.',
        playingFrom: 'Wiedergabe', shuffleOn: 'Zufall an', shuffleOff: 'Zufall aus', speedBadge: '{0}×', unknownArtist: 'Unbekannter Künstler',
        yourLibraryTitle: 'Deine Bibliothek', createdBy: 'von {0}', mute: 'Stumm', invitePeople: 'Personen hinzufügen',
        variousArtists: 'Verschiedene Künstler',
        mixedNote: 'Dieser Ordner enthält Titel aus {0} verschiedenen Alben (laut Tags). Jellyfin fasst sie zu einem Album zusammen, deshalb sind sie hier nach Album gruppiert.',
        allSongs: 'Alle Titel', playAllSongs: 'Alle abspielen', shuffleAllSongs: 'Zufällig abspielen', songsOfSearch: 'Titel',
        popularSongs: 'Beliebte Titel', showMore: 'Mehr anzeigen', showLess: 'Weniger anzeigen', artistAlbums: 'Alben',
        aboutArtist: 'Über den Künstler', artistPage: 'Künstlerseite', albumsCount1: '1 Album', albumsCountN: '{0} Alben',
        devices: 'Geräte', thisDevice: 'Dieses Gerät', deviceIdle: 'Bereit', devicePlaying: 'Spielt: {0}', deviceActive: 'Aktives Gerät',
        devicesNone: 'Keine weiteren Geräte gefunden. Melde dich auf einem anderen Gerät mit diesem Konto an und öffne Jellyfin.',
        deviceSwitched: 'Wiedergabe auf „{0}“', deviceFailed: 'Wechsel fehlgeschlagen. Prüfe, ob das Gerät eingeschaltet und verbunden ist.', deviceSwitching: 'Wird übertragen …', remoteIdle: 'Nichts wird abgespielt', remoteIdleHint: 'Verbunden mit „{0}“ – zum Wechseln Geräte antippen', devicesLoading: 'Suche Geräte …',
        deviceNote: 'Lautsprecher und Bluetooth dieses Geräts stellst du in den Systemeinstellungen des Geräts ein.',
        connectedTo: 'Auf {0}', devicePick: 'Wiedergabegerät wählen',
        lyrics: 'Songtext', lyricsNone: 'Kein Songtext vorhanden. Lege eine .lrc- oder .txt-Datei mit exakt dem gleichen Namen wie die Musikdatei in deren Ordner.',
        lyricsMore: 'Songtext anzeigen', lyricsLoading: 'Lade Songtext …', lyricsShow: 'Songtext anzeigen', lyricsHide: 'Songtext ausblenden', queueShow: 'Warteschlange anzeigen', queueHide: 'Warteschlange ausblenden',
        credits: 'Credits', fromAlbum: 'Aus dem Album', openQueue: 'Warteschlange öffnen', fullInfo: 'Songinfos',
        roleComposer: 'Komponist*in', roleLyricist: 'Texter*in', roleProducer: 'Produzent*in', roleArranger: 'Arrangeur*in', roleConductor: 'Dirigent*in',
        roleArtist: 'Interpret*in', roleAlbumArtist: 'Album-Künstler*in', roleGenre: 'Genre', roleYear: 'Jahr', roleAlbum: 'Album',
        addPlus: 'Zu Playlist hinzufügen', shareTrack: 'Teilen', queueTitle: 'Warteschlange', nextFrom: 'Als Nächstes aus der Warteschlange'
      },
      en: {
        forYouToday: 'Recommended for today', forYouSub: 'Based on what you listened to lately', forUser: 'Made for {0}', forUserSub: 'Your mixes – picked for your taste', stations: 'Recommended stations', stationsSub: 'Radio for artists you like',
        topMixes: 'Your top mixtapes', topMixesSub: 'For your most played artists', likedAlbums: 'Albums with songs you like', likedAlbumsSub: 'With your liked songs', mixN: 'Mix {0}', mixLbl: 'Mix', mixtapeLbl: 'Mixtape', radioLbl: 'Radio', mixtapeOf: '{0} mixtape', mixtapeSub: 'Starting from "{0}"', andMore: ' and more', autoplayIsOn: 'Autoplay is on', autoplayIsOff: 'Autoplay is off', autoQueue: 'Recommended – Autoplay', eqTitle: 'Equalizer', eqSub: 'Applies to music played in this browser. Processing runs on your device, not on the server. Changes are audible as soon as you let go.', eqPresets: 'Presets', eq_flat: 'Flat', eq_music: 'Music', eq_sermon: 'Sermon', eq_audiobook: 'Audiobook', eq_bass: 'Bass', eq_treble: 'Treble', eq_custom: 'Custom', eqDeess: 'De-esser', eqDeessSub: 'Tames harsh S sounds in speech.', eqDenoise: 'Noise reduction', eqDenoiseSub: 'Automatic, for speech and old recordings. Better off for music.', eqReset: 'Reset', eqApply: 'Apply', eqApplied: 'Equalizer applied', eqIOS: 'The equalizer is not available in the browser on iPhone and iPad: Jellyfin itself avoids Web Audio there because it disturbs playback speed and pitch.', eqUnsupported: 'This browser does not support Web Audio.', eqRemote: 'Music is playing on another device. The equalizer only takes effect when you play here.', eqNoDsp: 'Noise reduction and de-esser could not be started in this browser.', eqLift: 'Raise loudness', eqLiftSub: "Jellyfin's normalization targets −18 LUFS, Spotify −14. A limiter prevents clipping.", eqLiftOff: 'Off', eqLift4: '+4 dB · like Spotify', eqLift7: '+7 dB · loud',
        jellyfinHome: 'Jellyfin home', allLibs: 'All libraries', allLibsHint: 'Back to Jellyfin: movies, shows and more', appMenu: 'Menu', emptyPlaylist: 'This playlist is empty.', addFirstSongs: 'Add tracks',
        upNext: 'Up next', openPlayer: 'Open player', collapse: 'Collapse', seekLabel: 'Position', queueNow: 'Playing now',
        backToSpotify: 'Spotify view', likedSub: 'Playlist • {0}', moreTracks: 'More tracks', noPlaylistsShared: 'Nothing shared with you yet.',
        playingFrom: 'Playing', shuffleOn: 'Shuffle on', shuffleOff: 'Shuffle off', speedBadge: '{0}×', unknownArtist: 'Unknown artist',
        yourLibraryTitle: 'Your library', createdBy: 'by {0}', mute: 'Mute', invitePeople: 'Add people',
        variousArtists: 'Various artists',
        mixedNote: 'This folder contains tracks from {0} different albums (according to their tags). Jellyfin merges them into one album, so they are grouped by album here.',
        allSongs: 'All tracks', playAllSongs: 'Play all', shuffleAllSongs: 'Shuffle play', songsOfSearch: 'Tracks',
        popularSongs: 'Popular tracks', showMore: 'Show more', showLess: 'Show less', artistAlbums: 'Albums',
        aboutArtist: 'About the artist', artistPage: 'Artist page', albumsCount1: '1 album', albumsCountN: '{0} albums',
        devices: 'Devices', thisDevice: 'This device', deviceIdle: 'Ready', devicePlaying: 'Playing: {0}', deviceActive: 'Active device',
        devicesNone: 'No other devices found. Sign in with this account on another device and open Jellyfin.',
        deviceSwitched: 'Playing on "{0}"', deviceFailed: 'Could not switch. Check that the device is on and connected.', deviceSwitching: 'Switching …', remoteIdle: 'Nothing is playing', remoteIdleHint: 'Connected to "{0}" - tap devices to switch', devicesLoading: 'Looking for devices …',
        deviceNote: 'Speakers and Bluetooth of this device are chosen in the system settings of the device.',
        connectedTo: 'On {0}', devicePick: 'Choose playback device',
        lyrics: 'Lyrics', lyricsNone: 'No lyrics available. Put a .lrc or .txt file with exactly the same name as the music file in its folder.',
        lyricsMore: 'Show lyrics', lyricsLoading: 'Loading lyrics …', lyricsShow: 'Show lyrics', lyricsHide: 'Hide lyrics', queueShow: 'Show queue', queueHide: 'Hide queue',
        credits: 'Credits', fromAlbum: 'From the album', openQueue: 'Open queue', fullInfo: 'Song info',
        roleComposer: 'Composer', roleLyricist: 'Lyricist', roleProducer: 'Producer', roleArranger: 'Arranger', roleConductor: 'Conductor',
        roleArtist: 'Performed by', roleAlbumArtist: 'Album artist', roleGenre: 'Genre', roleYear: 'Year', roleAlbum: 'Album',
        addPlus: 'Add to playlist', shareTrack: 'Share', queueTitle: 'Queue', nextFrom: 'Next from queue'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  /* ---------- Zusatztexte (Version 1.0.1) ---------- */
  (function () {
    var more = {
      de: {
        shareLinkWarn: 'Hinweis: Diese Adresse sieht nicht wie eine öffentliche Internetadresse aus. Messenger wie WhatsApp zeigen solche Links oft nicht als anklickbar an. Trage in den Plugin-Einstellungen unter „Link-Adresse“ die öffentliche Adresse deines Servers ein (z. B. https://musik.deinedomain.de).',
        copyManual: 'Kopieren nicht möglich – bitte den markierten Link von Hand kopieren',
        likedAdded: 'Zu Lieblingssongs hinzugefügt', likedRemoved: 'Aus Lieblingssongs entfernt', likedFailed: 'Herz konnte nicht gespeichert werden. Prüfe die Verbindung und versuche es noch einmal.',
        emptyLiked: 'Tippe bei einem Titel auf das Herz, dann erscheint er hier.',
        likedHint: 'Playlist • {0}',
        colNum: '#', colTitle: 'Titel', colAlbum: 'Album', colDuration: 'Dauer', colAdded: 'Hinzugefügt am',
        yourLib: 'Deine Bibliothek', dashboardLbl: 'Dashboard', settingsLbl: 'Einstellungen', holdSeek: 'Gedrückt halten zum Spulen', accountLbl: 'Konto', accountSettings: 'Jellyfin-Kontoeinstellungen', signOut: 'Abmelden', nextTrack: 'Nächster Titel', fromQueue: 'Aus der Warteschlange', nothingPlaying: 'Es läuft gerade nichts.',
        openFullView: 'Vollbild-Ansicht', hideRight: 'Ansicht ausblenden', showRight: 'Wiedergabe-Ansicht einblenden',
        bookLabel: 'Hörbuch', chapters: 'Kapitel', chapter1: '1 Kapitel', chaptersN: '{0} Kapitel', openFolder: 'Ordner öffnen',
        audiobookDiag: 'Gefundene Bibliotheken auf deinem Server:', diagNone: 'Keine Bibliothek gefunden.',
        diagHow: 'Eine Bibliothek zählt als Hörbuch-Bibliothek, wenn ihr Name einen dieser Begriffe enthält: {0}. Zusätzlich werden Musik-Alben mit dem Genre „Hörbuch“, „Hörspiel“ oder „Audiobook“ gezeigt.',
        diagType: 'Typ', diagUnknownType: 'gemischt', books: 'Bücher', otherItems: 'Weitere Einträge', playBook: 'Hörbuch abspielen', continueBook: 'Weiterhören',
        genreShelf: 'Hörbücher (nach Genre)', folderEmpty: 'Dieser Ordner enthält keine abspielbaren Dateien.'
      },
      en: {
        shareLinkWarn: 'Note: this address does not look like a public internet address. Messengers such as WhatsApp often do not make such links clickable. Enter the public address of your server under "Link address" in the plugin settings (e.g. https://music.yourdomain.com).',
        copyManual: 'Copy failed – please copy the selected link by hand',
        likedAdded: 'Added to Liked Songs', likedRemoved: 'Removed from Liked Songs', likedFailed: 'Could not save the heart. Check the connection and try again.',
        emptyLiked: 'Tap the heart on a track and it will show up here.',
        likedHint: 'Playlist • {0}',
        colNum: '#', colTitle: 'Title', colAlbum: 'Album', colDuration: 'Length', colAdded: 'Date added',
        yourLib: 'Your library', dashboardLbl: 'Dashboard', settingsLbl: 'Settings', holdSeek: 'Hold to fast-forward or rewind', accountLbl: 'Account', accountSettings: 'Jellyfin account settings', signOut: 'Sign out', nextTrack: 'Next track', fromQueue: 'From the queue', nothingPlaying: 'Nothing is playing.',
        openFullView: 'Full screen view', hideRight: 'Hide view', showRight: 'Show now playing view',
        bookLabel: 'Audiobook', chapters: 'Chapters', chapter1: '1 chapter', chaptersN: '{0} chapters', openFolder: 'Open folder',
        audiobookDiag: 'Libraries found on your server:', diagNone: 'No library found.',
        diagHow: 'A library counts as an audiobook library when its name contains one of these terms: {0}. In addition, music albums with the genre "Audiobook", "Hörbuch" or "Hörspiel" are shown.',
        diagType: 'Type', diagUnknownType: 'mixed', books: 'Books', otherItems: 'More items', playBook: 'Play audiobook', continueBook: 'Continue',
        genreShelf: 'Audiobooks (by genre)', folderEmpty: 'This folder contains no playable files.'
      }
    };
    Object.keys(more).forEach(function (l) { Object.keys(more[l]).forEach(function (k) { STR[l][k] = more[l][k]; }); });
  })();

  /* ---------- Zustand ---------- */
  var state = { libraryId: null, tab: 'home', chip: 'all', libSeg: 'playlists', libSort: 'recent', libView: 'list', classic: false, key: '', view: 0, trail: [] };
  // Die klassische Ansicht gilt nur bis zum Neustart der App/des Tabs (sessionStorage); ein alter, dauerhaft gespeicherter Wert wird entfernt.
  ML.safeStore('ml.classic', null);
  try { if (window.sessionStorage.getItem('ml.classic') === '1') state.classic = true; } catch (e) { /* ohne Speicher: Spotify-Ansicht */ }
  var scrollMem = {};
  var sideDirty = true;
  var root = null, scroller = null, content = null, nav = null, bottomBar = null, classicFab = null;
  var latestRoute = null;

  function bodyCls(name, on) { document.body.classList.toggle(name, !!on); }

  function homeHash() {
    return '#/music' + (state.libraryId ? '?topParentId=' + state.libraryId + '&collectionType=music' : '');
  }
  function ensureLibrary() {
    if (state.libraryId) return Promise.resolve(state.libraryId);
    return loadLibraries().then(function (libs) {
      var m = libs.filter(function (l) { return l.cat === 'music' && l.type === 'music'; })[0];
      if (m) state.libraryId = m.id;
      return state.libraryId;
    }, function () { return null; });
  }
  function likedHash() { return homeHash() + (state.libraryId ? '&' : '?') + 'mlview=liked'; }

  function musicLibIds(libs) { return libs.filter(function (l) { return l.cat === 'music'; }).map(function (l) { return l.id; }); }
  // Bibliotheken, aus denen der gewaehlte Reiter (Alle / Musik / Podcasts / Hoerbuecher) seine Inhalte nimmt; null = alle (Reiter "Alle")
  function chipLibIds(libs, chip) {
    if (!chip || chip === 'all') return null;
    return libs.filter(function (l) { return l.cat === chip; }).map(function (l) { return l.id; });
  }
  // Lieblingssongs: im Reiter "Alle" auch Favoriten aus Podcasts und Hoerbuechern, sonst nur Musik
  function likedScope() {
    if (state.chip === 'all') return Promise.resolve(null);
    return loadLibraries().then(function (libs) { var ids = musicLibIds(libs); return ids.length ? ids : null; }, function () { return null; });
  }

  // Fuehrt params je Bibliothek aus und mischt die Ergebnisse nach sortFn.
  function perLibrary(libIds, params, sortFn, limit) {
    var ids = libIds.length ? libIds : [null];
    return Promise.all(ids.map(function (id) {
      var p = {};
      Object.keys(params).forEach(function (k) { p[k] = params[k]; });
      if (id) p.ParentId = id;
      return itemsOf(p).catch(function () { return []; });
    })).then(function (lists) {
      var all = [].concat.apply([], lists);
      if (sortFn) all.sort(sortFn);
      return limit ? all.slice(0, limit) : all;
    });
  }

  /* ---------- Kacheln und Reihen ---------- */
  var lazyQueue = [], lazyActive = 0;
  function runLazy() {
    while (lazyActive < 4 && lazyQueue.length) {
      lazyActive++;
      lazyQueue.shift()().then(done, done);
    }
    function done() { lazyActive--; runLazy(); }
  }

  /* Playlist-Cover: Paare (Id, Bild-Tag) der ersten Alben-Cover, im Speicher und in localStorage gemerkt.
     So erscheint das Cover beim naechsten Start sofort; im Hintergrund wird es aufgefrischt. */
  var COVER_KEY = 'ml.pc3', coverMem = null;
  function coverStore() {
    if (coverMem) return coverMem;
    coverMem = {};
    try { var raw = window.localStorage.getItem(COVER_KEY); if (raw) coverMem = JSON.parse(raw) || {}; } catch (e) { coverMem = {}; }
    return coverMem;
  }
  var saveTimer = null;
  function saveCovers() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      var st = coverStore();
      var keys = Object.keys(st);
      if (keys.length > 80) {
        keys.sort(function (a, b) { return (st[a].at || 0) - (st[b].at || 0); });
        keys.slice(0, keys.length - 80).forEach(function (k) { delete st[k]; });
      }
      try { window.localStorage.setItem(COVER_KEY, JSON.stringify(st)); } catch (e) { /* Speicher gesperrt */ }
    }, 400);
  }
  function pairOf(tr) {
    if (!tr) return null;
    var tags = tr.ImageTags || {};
    if (tr.AlbumId && tr.AlbumPrimaryImageTag) return [tr.AlbumId, tr.AlbumPrimaryImageTag];
    if (tags.Primary) return [tr.Id, tags.Primary];
    return null;
  }
  function pairsOf(tracks) {
    var seen = {}, out = [];
    for (var i = 0; i < tracks.length && out.length < 4; i++) {
      var p = pairOf(tracks[i]);
      if (!p || seen[p[0]]) continue;
      seen[p[0]] = true; out.push(p);
    }
    return out;
  }
  function forgetCover(pid) { var st = coverStore(); delete st[nid(pid)]; saveCovers(); }
  // Sofortiges Cover nach dem Hinzufuegen eines Titels (ohne auf den Server zu warten).
  function hintCover(pid, track) {
    var p = pairOf(track);
    if (!p) return;
    var st = coverStore(), k = nid(pid), e = st[k] || { pairs: [], n: -1, at: 0 };
    if (!e.pairs.some(function (x) { return x[0] === p[0]; }) && e.pairs.length < 4) e.pairs.push(p);
    e.n = -1; e.at = 0;
    st[k] = e; saveCovers();
  }
  function fillCover(holder, pairs) {
    var m = mosaic(pairs.map(function (p) { return { Id: p[0], AlbumId: p[0], AlbumPrimaryImageTag: p[1] }; }), '');
    ML.qsa('img, .ml-mosaic', holder).forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
    if (m.classList.contains('ml-mosaic')) { holder.textContent = ''; holder.appendChild(m); return; }
    var im = m.querySelector('img');
    if (im) holder.appendChild(im);
  }

  // Cover einer Playlist: eigenes Bild, sonst Mosaik aus den ersten Titeln (wird nachgeladen).
  function playlistCover(pl, cls, w) {
    var custom = playlistCoverUrl(pl, w || 300);
    if (custom) return cover(custom, cls);
    var holder = cover(null, cls);
    var key = nid(pl.id), st = coverStore(), e = st[key];
    var n = pl.item.ChildCount;
    if (n === 0) return holder;                               // leere Playlist: Platzhalter
    if (e && e.pairs.length) fillCover(holder, e.pairs);
    var fresh = e && n != null && e.n === n && Date.now() - (e.at || 0) < 180000;
    if (fresh) return holder;
    lazyQueue.push(function () {
      return call('GET', 'MusicLook/Playlist/' + pl.id + '/Tracks', { limit: 40 }).then(null, function () {
        return call('GET', 'Playlists/' + pl.id + '/Items', { UserId: uid(), Limit: 40, EnableUserData: false, Fields: '' });
      }).then(function (r) {
        var tracks = (r && r.Items) || [];
        var pairs = pairsOf(tracks);
        if (!pairs.length) { delete st[key]; saveCovers(); return; }
        var changed = !e || JSON.stringify(e.pairs) !== JSON.stringify(pairs);
        st[key] = { pairs: pairs, n: n != null ? n : (r && r.TotalRecordCount) || tracks.length, at: Date.now() };
        saveCovers();
        if (changed) fillCover(holder, pairs);
      }, function () { /* Platzhalter bleibt */ });
    });
    runLazy();
    return holder;
  }

  // Direkt aus einer Kachel abspielen (Computer-Ansicht: gruener Knopf beim Daruberfahren, wie bei Spotify).
  function playItemQuick(item) {
    var p, more = null;
    if (item.Type === 'Playlist') {
      var whole = loadPlaylistTracks(item.Id);
      p = firstTracks(item.Id).then(function (f) { if (!f) return whole; more = restIds(f, whole); return f; });
    }
    else if (item.Type === 'MusicAlbum') p = loadAlbumTracks(item.Id);
    else if (item.Type === 'MusicArtist') p = itemsOf({ ArtistIds: item.Id, IncludeItemTypes: 'Audio', Recursive: true, SortBy: 'PlayCount,SortName', SortOrder: 'Descending,Ascending', Limit: 100 });
    else if (item.Type === 'Audio') p = Promise.resolve([item]);
    else p = Promise.resolve([]);
    var key = item.Type === 'Playlist' ? nid(item.Id) : item.Type === 'MusicAlbum' ? 'album:' + nid(item.Id) : '';
    return p.then(function (tracks) {
      var ids = idsOf(tracks);
      if (ids.length) return playIds(ids, 0, { ctx: key, more: more });
      toast(t('nothingYet')); return false;
    }, function () { toast(t('playFailed')); return false; });
  }

  function tile(opts) {
    var b = btn('ml-tile' + (opts.round ? ' ml-round-tile' : ''));
    if (opts.ctx) b.dataset.ctx = nid(opts.ctx);
    var coverNode = opts.coverEl || cover(opts.img, 'ml-tile-cover' + (opts.round ? ' ml-round' : ''));
    if (opts.play) {
      var art = el('div', 'ml-tile-art');
      art.appendChild(coverNode);
      var pb = el('span', 'ml-tile-play');
      pb.setAttribute('role', 'button');
      pb.setAttribute('aria-label', t('play'));
      pb.appendChild(icon('play'));
      pb.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); opts.play(); });
      art.appendChild(pb);
      b.appendChild(art);
    } else b.appendChild(coverNode);
    b.appendChild(el('div', 'ml-tile-title', opts.title));
    if (opts.sub) b.appendChild(el('div', 'ml-tile-sub', opts.sub));
    b.addEventListener('click', opts.onClick);
    return b;
  }

  function itemTile(item) {
    var round = item.Type === 'MusicArtist';
    var sub = item.Type === 'MusicAlbum' ? albumArtistLine(item) : item.Type === 'MusicArtist' ? t('artist') : item.Type === 'Audio' ? firstArtist(item) : '';
    var key = item.Type === 'MusicAlbum' ? 'album:' + nid(item.Id) : '';
    return tile({
      ctx: key, title: item.Name, sub: sub, round: round, img: itemImg(item, 300),
      onClick: function () { go(hrefFor(item)); },
      play: function () { pressCtx(key, function () { return playItemQuick(item); }); }
    });
  }

  function playlistTile(pl) {
    var c = playlistCover(pl, 'ml-tile-cover', 300);
    var sub = pl.info.sharedWithMe && !pl.info.isOwner ? t('byOwner', pl.info.ownerName || '') : (pl.item.ChildCount != null ? countText(pl.item.ChildCount) : t('playlist'));
    return tile({ ctx: pl.id, title: pl.item.Name, sub: sub, coverEl: c, onClick: function () { go(hrefFor(pl.item)); }, play: function () { pressCtx(nid(pl.id), function () { return playItemQuick(pl.item); }); } });
  }

  /* Reihenfolge der Alben eines Kuenstlers. Hoerspielreihen (Die drei ???: "001/...", "Folge 241: ...") gehoeren nach ihrer Nummer sortiert, nicht nach Jahr.
     "auto" nimmt die Nummer, sobald mindestens die Haelfte der Alben (und mindestens drei) eine hat; Alben ohne Nummer folgen danach, neueste zuerst. */
  var ALB_SORTS = ['auto', 'num', 'new', 'old', 'az'];
  function albumNo(name) { var m = /(?:^|\D)(\d{1,3})(?:\D|$)/.exec(String(name || '')); return m ? +m[1] : null; }
  function albumSortMode() { return Cfg.get('albumSort'); }
  function sortAlbums(albums, mode) {
    var out = albums.slice();
    function nm(a) { return String(a.Name || ''); }
    function byName(x, y) { return nm(x).localeCompare(nm(y), undefined, { sensitivity: 'base', numeric: true }); }
    function yr(a) { return a.ProductionYear || 0; }
    function newest(x, y) { return yr(y) - yr(x) || byName(x, y); }
    var numbered = albums.filter(function (a) { return albumNo(a.Name) != null; }).length;
    if (mode === 'auto') mode = numbered >= 3 && numbered * 2 >= albums.length ? 'num' : 'new';
    if (mode === 'num') out.sort(function (x, y) {
      var a = albumNo(x.Name), b = albumNo(y.Name);
      if (a != null && b != null) return a - b || byName(x, y);
      if (a != null) return -1;
      if (b != null) return 1;
      return newest(x, y);
    });
    else if (mode === 'old') out.sort(function (x, y) { return yr(x) - yr(y) || byName(x, y); });
    else if (mode === 'az') out.sort(byName);
    else out.sort(newest);
    return out;
  }
  function albumShelf(host, albums) {
    if (!albums.length) return;
    var tileOf = {}, tiles = [];
    albums.forEach(function (a) { tileOf[a.Id] = itemTile(a); });
    function order() { tiles.length = 0; sortAlbums(albums, albumSortMode()).forEach(function (a) { tiles.push(tileOf[a.Id]); }); }
    order();
    var box = shelf(host, t('artistAlbums'), tiles);
    if (!box || albums.length < 2) return;
    var row = box.querySelector('.ml-shelf-row'), h = box.querySelector('.ml-shelf-title');
    var sb = btn('ml-shelf-sort', t('albSortBy'));
    sb.setAttribute('aria-haspopup', 'menu');
    sb.addEventListener('click', function () {
      var cur = albumSortMode();
      openMenu({ title: t('albSortBy'), subtitle: t('artistAlbums') }, ALB_SORTS.map(function (k) {
        return { icon: k === cur ? 'check' : 'tune', label: t('albSort_' + k), run: function () {
          Cfg.set('albumSort', k);
          order(); row.textContent = ''; tiles.forEach(function (x) { row.appendChild(x); });
          row.scrollLeft = 0;
        } };
      }));
    });
    h.appendChild(sb);
  }

  function shelf(host, title, tiles, extraClass) {
    if (host.__cap) tiles = tiles.slice(0, host.__cap);
    if (!tiles.length) return null;
    var box = el('section', 'ml-shelf' + (extraClass ? ' ' + extraClass : ''));
    box.appendChild(el('h2', 'ml-shelf-title', title));
    var row = el('div', 'ml-shelf-row');
    tiles.forEach(function (x) { row.appendChild(x); });
    box.appendChild(row);
    host.appendChild(box);
    shelfMore(box, row, title, tiles);
    return box;
  }

  /* Passen nicht alle Kacheln in die Reihe, steht oben "Alle anzeigen" (wie bei Spotify): die Kacheln erscheinen dann in einem Raster
     auf einer eigenen Seite. Regale mit eigenem Knopf (Genres, intelligente Playlists) bleiben, wie sie sind. Die Kacheln werden fuer die
     Seite nur gemerkt, solange die App offen ist; nach einem Neuladen der Seite ist der Link leer und fuehrt zurueck. */
  var shelfViews = {}, shelfViewN = 0;
  function shelfMore(box, row, title, tiles) {
    if (tiles.length < 4) return;
    [80, 600, 2000].forEach(function (ms) {
      setTimeout(function () {
        if (!box.isConnected || box.querySelector('.ml-shelf-more') || !row.clientWidth) return;
        if (row.scrollWidth <= row.clientWidth + 4) return;
        var k = 's' + (++shelfViewN).toString(36);
        var all = btn('ml-shelf-more', t('seeAll'));
        all.addEventListener('click', function () {
          shelfViews[k] = { title: title, tiles: tiles };
          openAux('shelf', k);
        });
        var h = box.querySelector('.ml-shelf-title');
        if (h) h.appendChild(all);
      }, ms);
    });
  }
  function showShelfView(host, seq, k) {
    var v = shelfViews[k];
    var body = auxShell(host, v ? v.title : '', '');
    if (!v) { body.appendChild(el('p', 'ml-muted ml-pad', t('shelfGone'))); return; }
    var grid = el('div', 'ml-aux-tiles');
    v.tiles.forEach(function (x) { grid.appendChild(x); });
    body.appendChild(grid);
  }

  function emptyNote(host, text, actionLabel, action) {
    var box = el('div', 'ml-empty');
    box.appendChild(icon('note', 'ml-empty-ic'));
    box.appendChild(el('p', null, text));
    if (actionLabel) {
      var b = btn('ml-pill ml-primary', actionLabel);
      b.addEventListener('click', action);
      box.appendChild(b);
    }
    host.appendChild(box);
  }

  function failNote(host, retry) {
    var box = el('div', 'ml-empty');
    box.appendChild(el('p', null, t('loadFailed')));
    var b = btn('ml-pill', t('retry'));
    b.addEventListener('click', retry);
    box.appendChild(b);
    host.appendChild(box);
  }

  /* ---------- Neue Playlist ---------- */
  function openCreatePlaylist() {
    newPlaylistDialog([], { onCreated: function (pid) { go('#/details?id=' + pid + (serverId() ? '&serverId=' + serverId() : '')); } });
  }

  /* ---------- Doppelte Dateien finden (nur Admins) ----------
     Liest alle Musiktitel der Bibliothek (nur lesend) und gruppiert sie nach den gewaehlten Merkmalen. Standard: gleicher Titel und gleicher
     Kuenstler. Die Merkmale lassen sich nach dem Einlesen aendern, ohne neu zu laden. Gelöscht wird hier nichts: ein Tipp auf eine Datei
     oeffnet ihr Album. Der Eintrag erscheint nur fuer Administratoren; die Titel selbst sind fuer jedes Konto lesbar. */
  /* Dateigroesse, Dauer und Qualitaet eines Titels (aus MediaSources) fuer die Dublettenliste und die Loesch-Warnung */
  function dupInfo(it) {
    var ms = it.MediaSources && it.MediaSources[0] || {};
    return { size: ms.Size || 0, secs: Math.round((it.RunTimeTicks || 0) / 1e7), kbps: ms.Bitrate ? Math.round(ms.Bitrate / 1000) : 0, fmt: ms.Container || '' };
  }
  /* Laenge als "4 Min. 16 Sek." bzw. "1 Std. 2 Min. 3 Sek." */
  function fmtDur(secs) {
    secs = Math.max(0, Math.round(secs || 0));
    if (!secs) return '–';
    var h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60, out = [];
    if (h) out.push(t('durH', h));
    if (h || m) out.push(t('durM', m));
    out.push(t('durS', s));
    return out.join(' ');
  }
  /* Warnung vor dem Loeschen aus der Dublettenliste. Zeigt alle Dateien der Gruppe (Pfad per Hover), die zu loeschenden sind waehlbar (mindestens eine bleibt),
     darunter die Unterschiede "Bleibt ↔ Wird geloescht". Antwortet mit der Liste der zu loeschenden Dateien oder null (abgebrochen). */
  function dupDeleteSheet(it, group) {
    return new Promise(function (resolve) {
      var answered = false;
      var ui = makeSheet({ cls: 'ml-dup-warn', title: t('dupDelTitle'), onClose: function () { if (!answered) resolve(null); } });
      sheetTitle(ui, t('dupDelTitle'), it.Name);
      ui.sheet.appendChild(el('p', 'ml-sheet-text ml-dup-alert', t('dupDelWarn')));
      var infos = group.map(dupInfo), del = group.map(function (g) { return g === it; });
      function line(inf) {
        return [inf.size ? fmtBytes(inf.size) : '', fmtDur(inf.secs), inf.kbps ? inf.kbps + ' kbit/s' : '', inf.fmt].filter(Boolean).join(' · ');
      }
      var tbl = el('div', 'ml-dup-cmp'), diffBox = el('div', 'ml-dup-diff'), row = el('div', 'ml-sheet-actions');
      var yes = btn('ml-pill ml-danger-pill', t('mDeleteFile'));
      function toggle(i) {
        if (!del[i]) {
          del[i] = true;
          if (!del.some(function (d) { return !d; })) del = del.map(function (d, k) { return k === i; });   // wuerde nichts bleiben: tauschen (die bisher geloeschten bleiben)
        } else del[i] = false;
        paint();
      }
      function paint() {
        tbl.textContent = ''; diffBox.textContent = '';
        group.forEach(function (o, i) {
          var inf = infos[i], r = el('div', 'ml-dup-cmp-row' + (del[i] ? ' ml-dup-cmp-del' : ''));
          r.dataset.state = del[i] ? 'del' : 'keep';
          var head = el('div', 'ml-dup-cmp-head');
          head.appendChild(el('b', null, (group.length > 2 ? (i + 1) + ' · ' : '') + t(del[i] ? 'dupThis' : 'dupKeep')));
          var sw = btn('ml-dup-switch', t(del[i] ? 'dupSwitchKeep' : 'dupSwitchDel'));
          sw.addEventListener('click', function () { toggle(i); });
          head.appendChild(sw);
          r.appendChild(head);
          r.appendChild(el('span', null, line(inf)));
          if (o.Path) { var sm = el('small', null, o.Path); sm.title = o.Path; r.appendChild(sm); }
          tbl.appendChild(r);
        });
        var keep = [], gone = [];
        group.forEach(function (o, i) { (del[i] ? gone : keep).push(i); });
        yes.disabled = !gone.length;
        yes.textContent = gone.length > 1 ? t('dupDeleteN', gone.length) : t('mDeleteFile');
        diffBox.appendChild(el('b', null, t('dupDiff')));
        var any = false;
        keep.forEach(function (k) {
          gone.forEach(function (g) {
            var a = infos[k], b = infos[g], lines = [];
            if (a.size !== b.size) lines.push(t('dupSize') + ': ' + (a.size ? fmtBytes(a.size) : '–') + ' ↔ ' + (b.size ? fmtBytes(b.size) : '–'));
            if (a.secs !== b.secs) lines.push(t('dupLen') + ': ' + fmtDur(a.secs) + ' ↔ ' + fmtDur(b.secs));
            if (a.kbps !== b.kbps) lines.push(t('dupBit') + ': ' + (a.kbps ? a.kbps + ' kbit/s' : '–') + ' ↔ ' + (b.kbps ? b.kbps + ' kbit/s' : '–'));
            if (a.fmt !== b.fmt) lines.push(t('dupFmt') + ': ' + (a.fmt || '–') + ' ↔ ' + (b.fmt || '–'));
            if (!lines.length) return;
            any = true;
            var blk = el('div', 'ml-dup-diff-block');
            if (keep.length * gone.length > 1) blk.appendChild(el('div', 'ml-dup-diff-pair', (k + 1) + ' ↔ ' + (g + 1)));
            lines.forEach(function (l) { blk.appendChild(el('div', null, l)); });
            diffBox.appendChild(blk);
          });
        });
        if (!any) diffBox.appendChild(el('div', null, t('dupNoDiff')));
      }
      ui.sheet.appendChild(tbl);
      ui.sheet.appendChild(diffBox);
      var no = btn('ml-pill ml-flat', t('cancel'));
      no.addEventListener('click', function () { ui.close(); });
      yes.addEventListener('click', function () {
        var chosen = group.filter(function (o, i) { return del[i]; });
        if (!chosen.length) return;
        answered = true; ui.close(); resolve(chosen);
      });
      add(row, no, yes);
      ui.sheet.appendChild(row);
      paint();
    });
  }
  /* ---------- Such-Aliasse ---------- */
  function openAliases() {
    var ui = makeSheet({ cls: 'ml-tall ml-alias', title: t('aliasTitle') });
    sheetTitle(ui, t('aliasTitle'), '');
    ui.sheet.appendChild(el('div', 'ml-sheet-note', t('aliasIntro')));
    var list = el('div', 'ml-alias-list');
    ui.sheet.appendChild(list);
    function addRow(terms) {
      var row = el('div', 'ml-alias-row');
      var inp = el('input', 'ml-field ml-field-box');
      inp.type = 'text'; inp.value = (terms || []).join(', '); inp.placeholder = t('aliasPh');
      inp.setAttribute('autocomplete', 'off'); inp.setAttribute('aria-label', t('aliasTitle'));
      row.appendChild(inp);
      row.appendChild(iconBtn('del', t('del'), 'ml-alias-del', function () { row.parentNode.removeChild(row); }));
      list.appendChild(row);
      return inp;
    }
    Aliases.load().then(function (g) { g.forEach(addRow); if (!g.length) addRow([]); });
    var more = btn('ml-pill ml-flat ml-alias-add', t('aliasAdd'));
    more.addEventListener('click', function () { addRow([]).focus(); });
    var save = btn('ml-pill ml-primary', t('save'));
    save.addEventListener('click', function () {
      var groups = ML.qsa('.ml-alias-row input', list).map(function (i) { return i.value.split(','); });
      save.disabled = true;
      Aliases.save(groups).then(function () { toast(t('aliasSaved')); ui.close(); }, function () { save.disabled = false; toast(t('editFailed')); });
    });
    var acts = el('div', 'ml-sheet-actions');
    add(acts, more, save);
    ui.sheet.appendChild(acts);
  }
  function openDupScan() {
    loadMe();
    var ui = makeSheet({ cls: 'ml-tall ml-sp ml-dup', title: t('dupTitle') });
    sheetTitle(ui, t('dupTitle'), '');
    ui.sheet.appendChild(el('div', 'ml-sheet-note', t('dupIntro')));
    var crit = { title: true, artist: true, album: false, dur: false }, all = null, busy = false;
    var box = el('div', 'ml-dup-crit');
    [['title', 'dupCTitle'], ['artist', 'dupCArtist'], ['album', 'dupCAlbum'], ['dur', 'dupCDur']].forEach(function (c) {
      var lab = el('label', 'ml-sp-check'), cb = el('input');
      cb.type = 'checkbox'; cb.checked = crit[c[0]]; cb.dataset.k = c[0];
      cb.addEventListener('change', function () {
        crit[c[0]] = cb.checked;
        if (!crit.title && !crit.artist && !crit.album && !crit.dur) { crit[c[0]] = cb.checked = true; }   // mindestens ein Merkmal
        if (all) show();
      });
      lab.appendChild(cb); lab.appendChild(el('span', null, t(c[1])));
      box.appendChild(lab);
    });
    ui.sheet.appendChild(box);
    var start = btn('ml-pill ml-primary', t('dupStart'));
    ui.sheet.appendChild(start);
    var sum = el('div', 'ml-sp-sum');
    ui.sheet.appendChild(sum);
    var list = el('div', 'ml-sp-list');
    ui.sheet.appendChild(list);
    function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
    function keyOf(it) {
      var p = [];
      if (crit.title) p.push(norm(it.Name));
      if (crit.artist) p.push((it.Artists && it.Artists.length ? it.Artists : [it.AlbumArtist || '']).map(norm).sort().join(','));
      if (crit.album) p.push(norm(it.Album));
      if (crit.dur) p.push(String(Math.round((it.RunTimeTicks || 0) / 1e7)));
      return p.join('|');
    }
    show = timed('Duplikate gruppieren', 'musiclookapp.js', show);
    function show() {
      list.textContent = '';
      var groups = {}, order = [];
      all.forEach(function (it) {
        var k = keyOf(it);
        if (!groups[k]) { groups[k] = []; order.push(k); }
        groups[k].push(it);
      });
      var dups = order.filter(function (k) { return groups[k].length > 1; });
      var files = dups.reduce(function (n, k) { return n + groups[k].length; }, 0);
      sum.textContent = dups.length ? t('dupFound', dups.length, files, all.length) : t('dupNone', all.length);
      dups.sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }).slice(0, 400).forEach(function (k) {
        var g = groups[k];
        list.appendChild(el('div', 'ml-dup-head', g[0].Name + (g[0].Artists && g[0].Artists.length ? ' – ' + g[0].Artists.join(', ') : '') + ' (' + g.length + ')'));
        g.forEach(function (it) {
          var row = el('div', 'ml-sp-row ml-sp-maybe ml-dup-row');
          row.dataset.id = it.Id;
          var ic = el('span', 'ml-sp-ic'); ic.appendChild(icon('info')); row.appendChild(ic);
          var txt = btn('ml-sp-txt ml-dup-open');
          txt.appendChild(el('div', 'ml-sp-name', it.Name));
          txt.appendChild(el('div', 'ml-sp-art', [firstArtist(it), it.Album, fmtClock((it.RunTimeTicks || 0) / 1e7)].filter(Boolean).join(' · ')));
          if (it.Path) { var pth = el('div', 'ml-sp-as', it.Path); pth.title = it.Path; txt.appendChild(pth); }
          row.appendChild(txt);
          txt.addEventListener('click', function () {
            if (!it.AlbumId) return;
            ui.close(); go('#/details?id=' + it.AlbumId + (serverId() ? '&serverId=' + serverId() : ''));
          });
          var sz = dupInfo(it).size;
          row.appendChild(el('span', 'ml-dup-size', sz ? fmtBytes(sz) : '–'));
          if (meNow.del) row.appendChild(iconBtn('del', t('mDeleteFile'), 'ml-dup-del', function () {
            dupDeleteSheet(it, g).then(function (chosen) {
              if (!chosen || !chosen.length) return;
              var folderGone = false, okN = 0, failed = null;
              // Eins nach dem anderen. Der Server loescht die Datei wie Jellyfin; war sie der einzige Titel ihres Albums, gehen Cover und leerer Ordner mit
              // (aeltere Plugin-Version ohne diese Funktion: Rueckfall auf das normale Loeschen von Jellyfin)
              chosen.reduce(function (p, x) {
                return p.then(function () {
                  if (failed) return;
                  return call('POST', 'MusicLook/Duplicates/Delete', { id: x.Id }).then(function (r) { if (r && r.folderRemoved) folderGone = true; }, function (e) {
                    if (e && (e.status === 404 || e.status === 405)) return call('DELETE', 'Items/' + x.Id);
                    throw e;
                  }).then(function () { okN++; all = all.filter(function (y) { return y !== x; }); }, function (e) { failed = e || {}; });
                });
              }, Promise.resolve()).then(function () {
                if (okN) toast(folderGone ? t('delFileFolder') : (okN > 1 ? t('delFilesDone', okN) : t('delFileDone')));
                if (failed) toast(t(failed.status === 401 || failed.status === 403 ? 'delNoRight' : 'deleteFailed'));
                show();
              });
            });
          }));
          list.appendChild(row);
        });
      });
      if (dups.length > 400) list.appendChild(el('div', 'ml-sheet-note', t('dupCapped', 400)));
    }
    function scan() {
      if (busy) return;
      busy = true; start.disabled = true; list.textContent = ''; all = null;
      var out = [];
      sum.textContent = t('dupReading', 0);
      function pages(parent) {
        function page(from) {
          var q = { IncludeItemTypes: 'Audio', Recursive: true, Fields: 'Path,MediaSources', SortBy: 'SortName', StartIndex: from, Limit: 1000 };
          if (parent) q.ParentId = parent;
          return getItems(q).then(function (r) {
            r.items.forEach(function (it) { out.push(it); });
            sum.textContent = t('dupReading', out.length);
            return r.items.length && from + r.items.length < r.total ? page(from + r.items.length) : null;
          });
        }
        return page(0);
      }
      loadLibraries().then(function (libs) { return chipLibIds(libs, 'music'); }, function () { return null; }).then(function (ids) {
        var seen = {};
        return (ids && ids.length ? ids : [null]).reduce(function (p, id) { return p.then(function () { return pages(id); }); }, Promise.resolve());
      }).then(function () {
        var seen = {};
        all = out.filter(function (it) { var k = nid(it.Id); if (seen[k]) return false; seen[k] = 1; return true; });
        busy = false; start.disabled = false; start.textContent = t('dupAgain');
        show();
      }, function () { busy = false; start.disabled = false; sum.textContent = t('loadFailed'); });
    }
    start.addEventListener('click', scan);
  }

  /* ---------- Kopfzeile (Profil + Chips) ---------- */
  // Leistungsansicht: liegt in einer eigenen Datei und wird erst beim ersten Oeffnen geladen
  function openPerf() {
    if (ML.perfView) { ML.perfView.open(); return; }
    var c = ML.client(), sc = document.createElement('script');
    sc.src = c.getUrl('MusicLook/perf.js', { v: ML.scriptVersion() });
    sc.onload = function () { if (ML.perfView) ML.perfView.open(); else toast(t('perfLoadFail')); };
    sc.onerror = function () { sc.remove(); toast(t('perfLoadFail')); };
    document.body.appendChild(sc);
  }

  // Musik-Import (nur Administratoren): liegt wie die Leistungsansicht in einer eigenen Datei
  function openImport() {
    if (ML.importView) { ML.importView.open(); return; }
    var c = ML.client(), sc = document.createElement('script');
    sc.src = c.getUrl('MusicLook/import.js', { v: ML.scriptVersion() });
    sc.onload = function () { if (ML.importView) ML.importView.open(); else toast(t('impLoadFail')); };
    sc.onerror = function () { sc.remove(); toast(t('impLoadFail')); };
    document.body.appendChild(sc);
  }

  function openAppMenu() {
    loadMe().then(function (me) {
      var av = avatar(me.id, me.name);
      av.classList.add('ml-big');
      var off = Cfg.get('hideMenu').split(',');
      function shown(k) { return off.indexOf(k) < 0; }
      openMenu({ title: me.name || t('yourLibraryTitle'), subtitle: '', coverEl: av }, [
        { icon: 'tune', label: t('setTitle'), run: function () { openAux('settings'); } },
        { icon: 'add', label: t('mNewPlaylist'), run: openCreatePlaylist },
        { hidden: !shown('spotify'), icon: 'playlist_add', label: t('spMenu'), run: openSpotifyImport },
        { hidden: !me.admin, icon: 'download_circle', label: t('impMenu'), run: openImport },
        { hidden: !ML.config().jamEnabled || !shown('jam'), icon: 'group', label: t('jam'), run: function () { ML.openJamSheet(); } },
        { hidden: !OFF.available() || !shown('offline'), icon: 'download_circle', label: t('offMenu'), run: openDownloads },
        { hidden: !shown('offline') && !Net.forced(), icon: 'wifi_off', label: Net.forced() ? t('offModeOff') : t('offModeOn'), run: function () { OFFV.toggleForced(); } },
        { hidden: !shown('smarts'), icon: 'tune', label: t('smartTitle'), run: function () { openAux('smarts'); } },
        { hidden: !shown('genres'), icon: 'library', label: t('genresTitle'), run: function () { openAux('genres'); } },
        { hidden: !shown('stats'), icon: 'chart', label: t('statsTitle'), run: function () { openAux('stats'); } },
        { hidden: !shown('aliases'), icon: 'search', label: t('aliasMenu'), run: openAliases },
        { hidden: !me.admin, icon: 'library', label: t('dupTitle'), run: openDupScan },
        { hidden: !shown('sleep'), icon: 'moon', label: t('sleepMenu'), run: function () { Sleep.open(); } },
        { hidden: !shown('eq'), icon: 'equalizer', label: t('eqTitle'), run: openEqualizer },
        { icon: 'radio', label: t(autoplayOn() ? 'autoplayIsOn' : 'autoplayIsOff'), run: function () { setAutoplay(!autoplayOn()); toast(t(autoplayOn() ? 'autoplayIsOn' : 'autoplayIsOff')); } },
        { icon: 'album', label: t('mClassic'), run: function () { setClassic(true); } },
        { icon: 'home', label: t('jellyfinHome'), run: function () { goJellyfin('#/home'); } },
        { hidden: !me.admin, icon: 'info', label: t('dashboardLbl'), run: function () { go('#/dashboard'); } },
        { icon: 'person', label: t('settingsLbl'), run: function () { go('#/mypreferencesmenu'); } },
        { icon: 'info', label: ML.T('diagTitle'), run: function () { ML.showDiag(); } },
        { icon: 'info', label: t('logMenu'), run: openLog },
        { icon: 'chart', label: t('perfMenu'), run: openPerf }
      ]);
    });
  }

  /* Konto-Menue (Benutzerbild oben rechts auf dem Computer): fuehrt zu den Jellyfin-Kontoeinstellungen */
  function openAccountMenu() {
    loadMe().then(function (me) {
      var av = avatar(me.id, me.name);
      av.classList.add('ml-big');
      var canOut = !!(window.Dashboard && typeof window.Dashboard.logout === 'function');
      openMenu({ title: me.name || t('accountLbl'), subtitle: t('accountLbl'), coverEl: av }, [
        { icon: 'person', label: t('accountSettings'), run: function () { go('#/mypreferencesmenu'); } },
        { icon: 'home', label: t('jellyfinHome'), run: function () { goJellyfin('#/home'); } },
        { hidden: !me.admin, icon: 'info', label: t('dashboardLbl'), run: function () { go('#/dashboard'); } },
        { hidden: !canOut, icon: 'close', label: t('signOut'), run: function () { try { window.Dashboard.logout(); } catch (e) { /* Abmelden nicht moeglich */ } } }
      ]);
    });
  }

  function profileButton(onClick, label) {
    var b = btn('ml-profile-btn');
    b.setAttribute('aria-label', label || t('appMenu'));
    b.appendChild(avatar(uid(), ''));
    loadMe().then(function (me) {
      b.textContent = '';
      b.appendChild(avatar(me.id || uid(), me.name));
    });
    b.addEventListener('click', onClick || openAppMenu);
    return b;
  }

  function chipRow(items, current, onPick, cls) {
    var row = el('div', 'ml-chips' + (cls ? ' ' + cls : ''));
    items.forEach(function (it) {
      var c = btn('ml-chip' + (it.key === current ? ' ml-on' : ''), it.label);
      c.setAttribute('aria-pressed', it.key === current ? 'true' : 'false');
      c.addEventListener('click', function () {
        qsa('.ml-chip', row).forEach(function (x) { x.classList.remove('ml-on'); x.setAttribute('aria-pressed', 'false'); });
        c.classList.add('ml-on'); c.setAttribute('aria-pressed', 'true');
        onPick(it.key);
      });
      row.appendChild(c);
    });
    return row;
  }
  function qsa(sel, rootEl) { return ML.qsa(sel, rootEl); }

  /* ---------- Startseite ---------- */
  renderHome = timed('renderHome', 'musiclookapp.js', renderHome);
  function renderHome(host, seq) {
    if (Net.offline()) { OFFV.renderHome(host, seq); return; }
    host.textContent = '';
    var head = el('div', 'ml-topbar');
    head.appendChild(profileButton());
    var chips = chipRow([
      { key: 'all', label: t('chipAll') }, { key: 'music', label: t('chipMusic') },
      { key: 'podcasts', label: t('chipPodcasts') }, { key: 'audiobooks', label: t('chipAudiobooks') }
    ], state.chip, function (k) { state.chip = k; fillHome(body, seq); }, 'ml-top-chips');
    head.appendChild(chips);
    host.appendChild(head);
    var body = el('div', 'ml-home-body');
    host.appendChild(body);
    fillHome(body, seq);
  }

  function quickTile(titleText, coverEl, onClick, ctxId) {
    var b = btn('ml-quick');
    if (ctxId) b.dataset.ctx = nid(ctxId);
    b.appendChild(coverEl);
    b.appendChild(el('span', 'ml-quick-title', titleText));
    b.addEventListener('click', onClick);
    return b;
  }

  function likedCoverEl(cls) {
    var h = el('div', 'ml-cover ml-liked-cover' + (cls ? ' ' + cls : ''));
    h.appendChild(icon('heart'));
    return h;
  }

  function fillHome(body, seq) {
    var chip = state.chip;
    var pre = peekLists();
    function paint(libs, pls) {
      body.textContent = '';
      if (chip === 'podcasts') return fillMedia(body, seq, libs.filter(function (l) { return l.cat === 'podcasts'; }), 'podcasts');
      if (chip === 'audiobooks') return fillMedia(body, seq, libs.filter(function (l) { return l.cat === 'audiobooks'; }), 'audiobooks');
      var r = fillMusic(body, seq, libs, pls, chip === 'all');
      markContext();
      return r;
    }
    var sig = null;
    if (pre) { sig = libSig(pre.libs) + '#' + plSig(pre.pls); body.textContent = ''; paint(pre.libs, pre.pls); }
    else { body.textContent = ''; body.appendChild(loaderEl()); }
    Promise.all([loadLibraries(), loadPlaylists(true)]).then(function (res) {
      if (seq !== state.view) return;
      if (sig !== null && sig === libSig(res[0]) + '#' + plSig(res[1])) return;
      var top = scroller ? scroller.scrollTop : 0;
      paint(res[0], res[1]);
      if (scroller && top) scroller.scrollTop = top;
    }, function () {
      if (seq !== state.view || sig !== null) return;
      body.textContent = '';
      failNote(body, function () { fillHome(body, seq); });
    });
  }

  /* ---------- Startseite wie bei Spotify: Empfehlungen, Mixe, Sender ---------- */
  // Grundlage der Empfehlungen: Sofortmixe (Jellyfin) zu zufaellig gewaehlten, zuletzt gehoerten Titeln und Lieblingssongs.
  // Kurz zwischengespeichert, damit die Reihen beim Zurueckkehren nicht staendig wechseln.
  var recCache = { at: 0, uid: '', data: null };
  function loadRecs(playedP, likedP) {
    if (recCache.uid === uid() && recCache.data && Date.now() - recCache.at < 20 * 60000) return Promise.resolve(recCache.data);
    return Promise.all([playedP, likedP]).then(function (res) {
      var played = res[0] || [], liked = res[1] || [];
      var seeds = [], used = {};
      function pick(list, n) {
        var pool = list.filter(function (x) { return x && ID_RE.test(String(x.Id || '')) && !used[nid(x.Id)]; });
        for (var k = 0; k < n && pool.length; k++) {
          var i = Math.floor(Math.random() * pool.length), x = pool.splice(i, 1)[0];
          used[nid(x.Id)] = 1; seeds.push(x);
        }
      }
      pick(played.slice(0, 12), 2);
      pick(liked, seeds.length ? 1 : 3);
      if (seeds.length < 3) pick(played.slice(12), 3 - seeds.length);
      if (!seeds.length) return null;
      return Promise.all(seeds.map(function (sd) { return loadSongMix(sd.Id, 30).catch(function () { return []; }); })).then(function (lists) {
        var recent = {};
        played.slice(0, 10).forEach(function (x) { recent[nid(x.Id)] = 1; });
        function gather(skipRecent) {
          var out = [], seen = {};
          seeds.forEach(function (sd) { seen[nid(sd.Id)] = 1; });
          for (var n = 0; n < 30 && out.length < 20; n++) {
            lists.forEach(function (l) {
              var x = l[n];
              if (!x || seen[nid(x.Id)] || (skipRecent && recent[nid(x.Id)]) || out.length >= 20) return;
              seen[nid(x.Id)] = 1; out.push(x);
            });
          }
          return out;
        }
        var today = gather(true);
        if (today.length < 6) today = gather(false);
        var data = { seeds: seeds, lists: lists, today: today };
        if (today.length) recCache = { at: Date.now(), uid: uid(), data: data };
        return data;
      });
    });
  }

  function artistsLine(tracks) {
    var seen = {}, names = [];
    tracks.forEach(function (x) { var a = firstArtist(x); if (a && !seen[a] && names.length < 3) { seen[a] = 1; names.push(a); } });
    return names.length ? names.join(', ') + t('andMore') : '';
  }
  // Titel eines Mixes / Senders / Mixtapes. Alle Stellen (Kachel, Seite, Abspielen) benutzen dieselbe Liste (mixStore).
  function mixTracksOf(kind, id) {
    var key = mixKey(kind, id), c = mixStore[key];
    if (c && c.tracks && c.tracks.length) return Promise.resolve(c.tracks);
    var p;
    if (kind === 'mix') {
      p = Promise.all([loadItem(id, ''), loadSongMix(id, 41)]).then(function (res) {
        var seed = res[0];
        return (seed ? [seed] : []).concat(res[1].filter(function (x) { return nid(x.Id) !== nid(id); }).slice(0, 40));
      });
    } else if (kind === 'radio') {
      p = Taste.artistSeeds(id, 10).then(function (seeds) {
        if (!seeds.length) return null;
        return Taste.similar(seeds, { n: 60, own: 14, keepSeeds: true });
      }).then(function (list) {
        if (list && list.length >= 8) return list;
        return call('GET', 'Artists/' + id + '/InstantMix', { UserId: uid(), Limit: 60 }).then(function (r) { return onlyMusic((r && r.Items) || []); });
      });
    } else if (kind === 'smart') {
      p = Smart.byId(id).then(function (rule) { return rule ? Smart.tracks(rule) : []; });
    } else if (kind === 'genre') {
      p = Genres.tracks(id);
    } else {
      p = loadItem(id, '').then(function (seed) {
        return loadSongMix(id, 60, { own: 10 }).then(function (list) {
          return (seed ? [seed] : []).concat(list.filter(function (x) { return nid(x.Id) !== nid(id); }));
        });
      });
    }
    return p.then(function (items) {
      var tracks = (items || []).filter(function (i) { return i && ID_RE.test(String(i.Id || '')); });
      if (tracks.length) mixStore[key] = { tracks: tracks, n: (c && c.n) || 0 };
      return tracks;
    });
  }
  function playMix(kind, id, failKey) {
    var key = mixKey(kind, id);
    return mixTracksOf(kind, id).then(function (tracks) {
      if (!tracks.length) { toast(t(failKey || 'radioFailed')); return false; }
      return playIds(tracks.map(function (x) { return x.Id; }), 0, { ctx: key });
    }, function () { toast(t(failKey || 'radioFailed')); return false; });
  }
  // Untertitel eines Mixes: Stilrichtung und Kuenstler
  function mixSub(tracks) {
    var lbl = Taste.label(tracks), line = artistsLine(tracks);
    return lbl ? (line ? lbl + ' · ' + line : lbl) : line;
  }
  function trackShelfTile(tr, ids, i) {
    function go1() { playIds(ids, i); }
    return tile({ title: tr.Name, sub: firstArtist(tr), img: itemImg(tr, 300), onClick: go1, play: go1 });
  }

  // Mixe, Sender und Mixtapes: Antippen oeffnet erst die Titelliste (eigene Seite), der gruene Knopf auf der Kachel spielt direkt.
  var mixStore = {};   // 'art|id' -> { tracks, n }: dieselben Titel wie auf der Kachel
  var mixTitles = {};  // Schluessel -> Anzeigename (fuer "Wiedergabe aus Mix")
  function mixKey(kind, id) { return kind + ':' + nid(id); }
  function mixLabelOf(kind) {
    return kind === 'mix' ? t('mixLbl') : kind === 'radio' ? t('radioLbl') : kind === 'smart' ? t('smartLabel') : kind === 'genre' ? t('genreLabel') : t('mixtapeLbl');
  }
  function mixHash(kind, id, n, name) {
    return homeHash() + (state.libraryId ? '&' : '?') + 'mlview=mix&mlkind=' + kind + '&mlid=' + id + '&mln=' + (n || 0) + (name ? '&mlt=' + encodeURIComponent(name) : '');
  }
  function openMix(kind, id, n, name) { ensureLibrary().then(function () { go(mixHash(kind, id, n, name)); }); }

  function mixTile(n, tracks) {
    var ids = tracks.map(function (x) { return x.Id; });
    var seed = tracks[0], key = mixKey('mix', seed.Id);
    mixStore[key] = { tracks: tracks, n: n };
    mixTitles[key] = t('mixN', n);
    var holder = cover(null, 'ml-tile-cover');
    var pairs = pairsOf(tracks);
    if (pairs.length) fillCover(holder, pairs);
    return tile({
      ctx: key, title: t('mixN', n), sub: mixSub(tracks), coverEl: holder,
      onClick: function () { openMix('mix', seed.Id, n); },
      play: function () { pressCtx(key, function () { return playIds(ids, 0, { ctx: key }); }); }
    });
  }
  function radioTile(artist, track) {
    var key = mixKey('radio', artist.Id);
    mixTitles[key] = artist.Name;
    return tile({
      ctx: key, title: artist.Name, sub: t('radioLbl'), round: true, img: itemImg(track, 300),
      onClick: function () { openMix('radio', artist.Id, 0, artist.Name); },
      play: function () { pressCtx(key, function () { return playMix('radio', artist.Id); }); }
    });
  }
  function mixtapeTile(artistName, track) {
    var key = mixKey('mixtape', track.Id);
    mixTitles[key] = t('mixtapeOf', artistName);
    return tile({
      ctx: key, title: t('mixtapeOf', artistName), sub: t('mixtapeSub', track.Name), img: itemImg(track, 300),
      onClick: function () { openMix('mixtape', track.Id, 0, artistName); },
      play: function () { pressCtx(key, function () { return playMix('mixtape', track.Id); }); }
    });
  }

  // Seite eines Mixes / Senders / Mixtapes: Hero mit Play, darunter die Titel.
  function showMixDetail(host, seq, kind, id, n, name) {
    var key = mixKey(kind, id);
    if (Net.offline()) {
      OFFV.showDetail(host, seq, 'mix', id, { kind: kind, id: id, key: key, name: name || '', label: mixLabelOf(kind) });
      return;
    }
    renderDetailLoading(host);
    function loadTracks() {
      var c = mixStore[key];
      if (c && c.tracks && c.tracks.length) return Promise.resolve({ tracks: c.tracks, n: c.n || n });
      return mixTracksOf(kind, id).then(function (tracks) { return { tracks: tracks, n: n }; });
    }
    function start() {
      var ruleP = kind === 'smart' ? Smart.byId(id) : Promise.resolve(null);
      Promise.all([loadTracks(), ruleP]).then(function (both) {
        var res = both[0], rule = both[1];
        if (seq !== state.view) return;
        if (!res.tracks.length && kind !== 'smart') throw new Error('empty');
        if (res.tracks.length) mixStore[key] = { tracks: res.tracks, n: res.n };
        var title = kind === 'mix' ? t('mixN', res.n || 1) : kind === 'radio' ? (name || t('radioLbl')) : kind === 'smart' ? ((rule && rule.name) || name || t('smartLabel')) : kind === 'genre' ? (name || t('genreLabel')) : t('mixtapeOf', name || '');
        mixTitles[key] = title;
        var label = mixLabelOf(kind);
        var sub = kind === 'smart' && rule ? Smart.summary(rule) : mixSub(res.tracks);
        var ctx = makeDetailCtx(host, { kind: 'mix', mix: { kind: kind, id: id, key: key, title: title, label: label, name: name || '', sub: sub }, tracks: res.tracks, canEdit: false });
        ctx.reload = function () { delete mixStore[key]; start(); };
        buildDetail(host, ctx);
      }, function () { if (seq === state.view) renderDetailFailed(host, function () { renderDetailLoading(host); start(); }); });
    }
    start();
  }

  function subShelf(host, title, sub, tiles, cls) {
    var box = shelf(host, title, tiles, cls);
    if (box && sub) box.insertBefore(el('div', 'ml-shelf-sub', sub), box.querySelector('.ml-shelf-row'));
    return box;
  }

  // Fuellt die Reihen "Fuer heute empfohlen", "Fuer <Name>", "Empfohlene Sender", "Deine Top-Mixtapes" und "Alben mit Songs, die dir gefallen".
  function fillForYou(slots, seq, data) {
    var live = function () { return seq === state.view; };
    loadRecs(data.playedP, data.likedP).then(function (recs) {
      if (!live() || !recs) return;
      if (recs.today.length) {
        var ids = recs.today.map(function (x) { return x.Id; });
        slots.today.textContent = '';
        subShelf(slots.today, t('forYouToday'), t('forYouSub'), recs.today.map(function (tr, i) { return trackShelfTile(tr, ids, i); }), 'ml-rec-shelf');
      }
      var mixes = [];
      recs.seeds.forEach(function (sd, i) {
        var l = (recs.lists[i] || []).filter(function (x) { return nid(x.Id) !== nid(sd.Id); }).slice(0, 40);
        if (l.length >= (Taste.ready() ? 8 : 3)) mixes.push(mixTile(mixes.length + 1, [sd].concat(l)));
      });
      if (mixes.length) {
        loadMe().then(function (me) {
          if (!live()) return;
          slots.user.textContent = '';
          subShelf(slots.user, t('forUser', (me && me.name) || ''), t('forUserSub'), mixes, 'ml-mix-shelf');
        }, function () { if (live()) { slots.user.textContent = ''; subShelf(slots.user, t('forYouToday'), '', mixes, 'ml-mix-shelf'); } });
      }
    }, function () { /* Reihen entfallen */ });

    // Sender: Radio zu Kuenstlern aus zuletzt Gehoertem und Lieblingssongs
    Promise.all([data.playedP, data.likedP]).then(function (res) {
      if (!live()) return;
      var seen = {}, list = [];
      (res[0] || []).slice(0, 30).concat(res[1] || []).forEach(function (tr) {
        var a = (tr.ArtistItems || [])[0];
        if (!a || !ID_RE.test(String(a.Id || '')) || seen[nid(a.Id)]) return;
        seen[nid(a.Id)] = 1; list.push({ a: a, tr: tr });
      });
      var picks = shuffled(list.slice()).slice(0, 10);
      slots.stations.textContent = '';
      subShelf(slots.stations, t('stations'), t('stationsSub'), picks.map(function (x) { return radioTile(x.a, x.tr); }), 'ml-station-shelf');
    }, function () { /* Reihe entfaellt */ });

    // Top-Mixtapes: Lieblingskuenstler nach Wiedergaben, Mix zu ihrem meistgespielten Titel
    data.topP.then(function (top) {
      if (!live()) return;
      var seen = {}, tiles = [];
      (top || []).forEach(function (tr) {
        var name = firstArtist(tr);
        if (!name || seen[name] || tiles.length >= 8 || !ID_RE.test(String(tr.Id || ''))) return;
        seen[name] = 1; tiles.push(mixtapeTile(name, tr));
      });
      slots.top.textContent = '';
      subShelf(slots.top, t('topMixes'), t('topMixesSub'), tiles, 'ml-mixtape-shelf');
    }, function () { /* Reihe entfaellt */ });

    // Alben mit Songs, die dir gefallen
    data.likedP.then(function (liked) {
      if (!live()) return;
      var count = {}, order = [];
      (liked || []).forEach(function (tr) {
        var id = tr.AlbumId;
        if (!id || !ID_RE.test(String(id))) return;
        var k = nid(id);
        if (!count[k]) { count[k] = 0; order.push(id); }
        count[k]++;
      });
      order.sort(function (x, y) { return count[nid(y)] - count[nid(x)]; });
      var ids = order.slice(0, 12);
      if (!ids.length) return;
      return itemsOf({ Ids: ids.join(','), Fields: 'ChildCount' }).then(function (albums) {
        if (!live()) return;
        var rank = {};
        ids.forEach(function (id, i) { rank[nid(id)] = i; });
        albums = albums.filter(function (a) { return a.Type === 'MusicAlbum'; }).sort(function (x, y) { return rank[nid(x.Id)] - rank[nid(y.Id)]; });
        slots.likedAlbums.textContent = '';
        subShelf(slots.likedAlbums, t('likedAlbums'), t('likedAlbumsSub'), albums.map(itemTile), 'ml-likedalbums-shelf');
      });
    }).then(null, function () { /* Reihe entfaellt */ });
  }

  function fillMusic(body, seq, libs, pls, withMedia) {
    var mine = pls.filter(function (p) { return p.info.isOwner; });
    var shared = pls.filter(function (p) { return !p.info.isOwner; });
    var musicIds = musicLibIds(libs);

    // Schnellzugriff: Lieblingssongs und die ersten Playlists, zweispaltig wie bei Spotify.
    var grid = el('div', 'ml-quick-grid');
    grid.appendChild(quickTile(t('liked'), likedCoverEl('ml-quick-cover'), function () { ensureLibrary().then(function () { go(likedHash()); }); }, 'liked'));
    mine.concat(shared).slice(0, 7).forEach(function (p) {
      grid.appendChild(quickTile(p.item.Name, playlistCover(p, 'ml-quick-cover', 120), function () { go(hrefFor(p.item)); }, p.id));
    });
    // Jede Reihe hat ihren eigenen Platz; Auswahl und Reihenfolge stehen in den Einstellungen.
    var rows = {}, cap = +Cfg.get('homeCount');
    function slot(name) { var n = rows[name] = el('div'); if (cap) n.__cap = cap; return n; }
    slot('quick').appendChild(grid);

    // Reihenfolge wie bei Spotify: Wieder reinhoeren, Empfehlungen, Mixe, Sender, Mixtapes, Alben, dann die eigenen Playlists.
    var slotPlayed = slot('played'), slotToday = slot('today'), slotUser = slot('user'), slotStations = slot('stations'), slotTop = slot('top'), slotLikedAlbums = slot('likedAlbums');

    // Deine Playlists (mit Kachel zum Anlegen)
    var newTile = tile({
      title: t('newPlaylist'), coverEl: (function () {
        var c = el('div', 'ml-cover ml-tile-cover ml-new-cover'); c.appendChild(icon('add')); return c;
      })(), onClick: openCreatePlaylist
    });
    var mineBox = shelf(slot('mine'), t('yourPlaylists'), [newTile].concat(mine.map(playlistTile)));
    if (!mine.length && mineBox) mineBox.appendChild(el('p', 'ml-muted ml-pad', t('noPlaylistsYet')));
    shelf(slot('shared'), t('sharedPlaylists'), shared.map(playlistTile));
    var slotDiscover = slot('discover');
    fillDiscover(slotDiscover, seq);

    var slotAdded = slot('added');
    var slotMedia = slot('media');
    Cfg.get('homeRows').split(',').forEach(function (name) { if (rows[name]) body.appendChild(rows[name]); });

    var playedP = perLibrary(musicIds, { IncludeItemTypes: 'Audio', Recursive: true, Filters: 'IsPlayed', SortBy: 'DatePlayed', SortOrder: 'Descending', Limit: 40 },
      function (a, b) {
        var x = (a.UserData && a.UserData.LastPlayedDate) || '', y = (b.UserData && b.UserData.LastPlayedDate) || '';
        return x < y ? 1 : x > y ? -1 : 0;
      }, 60);
    var likedP = perLibrary(musicIds, { IsFavorite: true, IncludeItemTypes: 'Audio', Recursive: true, Limit: 300, Fields: 'ParentId' }, null, 300).catch(function () { return []; });
    var topP = perLibrary(musicIds, { IncludeItemTypes: 'Audio', Recursive: true, Filters: 'IsPlayed', SortBy: 'PlayCount', SortOrder: 'Descending', Limit: 60 }, null, 60);
    fillForYou({ today: slotToday, user: slotUser, stations: slotStations, top: slotTop, likedAlbums: slotLikedAlbums }, seq,
      { playedP: playedP.catch(function () { return []; }), likedP: likedP, topP: topP });
    playedP.then(function (tracks) {
      if (seq !== state.view) return;
      var seen = {}, albums = [];
      tracks.forEach(function (tr) {
        if (!tr.AlbumId || seen[tr.AlbumId]) return;
        seen[tr.AlbumId] = true;
        albums.push({ Id: tr.AlbumId, Name: tr.Album || tr.Name, Type: 'MusicAlbum', AlbumArtist: tr.AlbumArtist, ImageTags: tr.AlbumPrimaryImageTag ? { Primary: tr.AlbumPrimaryImageTag } : {}, ServerId: tr.ServerId });
      });
      shelf(slotPlayed, t('recentlyPlayed'), albums.slice(0, 20).map(itemTile));
    }, function () { /* Reihe entfaellt */ });

    perLibrary(musicIds, { IncludeItemTypes: 'MusicAlbum', Recursive: true, SortBy: 'DateCreated', SortOrder: 'Descending', Limit: 30, Fields: 'DateCreated' },
      function (a, b) { return (a.DateCreated || '') < (b.DateCreated || '') ? 1 : -1; }, 30).then(function (albums) {
      if (seq !== state.view) return;
      shelf(slotAdded, t('recentlyAdded'), albums.map(itemTile));
      if (!albums.length && !mine.length && !shared.length) emptyNote(slotAdded, t('nothingYet'));
    }, function () { /* Reihe entfaellt */ });

    if (withMedia) {
      var extra = libs.filter(function (l) { return l.cat === 'podcasts' || l.cat === 'audiobooks'; });
      if (extra.length) {
        loadMediaShelves(extra).then(function (groups) {
          if (seq !== state.view) return;
          groups.forEach(function (g) { shelf(slotMedia, g.title, g.tiles); });
        }, function () { /* ignorieren */ });
      }
    }
  }

  /* ---------- Hoerbuecher und Podcasts ---------- */
  function folderHash(libId, itemId) {
    return '#/music?topParentId=' + libId + '&collectionType=music&mlview=folder&mlid=' + itemId;
  }
  function isFolderish(it) { return !!(it && (it.IsFolder || it.Type === 'MusicAlbum' || it.Type === 'Folder' || it.Type === 'BoxSet' || it.Type === 'Series')); }
  function isAudioItem(it) { return !!(it && (it.Type === 'Audio' || it.Type === 'AudioBook' || it.MediaType === 'Audio')); }
  function isBookFile(it) { return !!(it && (it.Type === 'Book' || it.MediaType === 'Book')); }

  // Cover eines Ordners: eigenes Bild, sonst das Cover des ersten Titels darin (wird nachgeladen und gemerkt).
  function folderCover(item, cls, w) {
    var img = itemImg(item, w || 300);
    if (img) return cover(img, cls);
    var holder = cover(null, cls), key = 'f' + nid(item.Id), st = coverStore(), e = st[key];
    if (e && e.pairs.length) { fillCover(holder, e.pairs); return holder; }
    lazyQueue.push(function () {
      return itemsOf({ ParentId: item.Id, Recursive: true, IncludeItemTypes: 'Audio,AudioBook', Limit: 12, SortBy: 'SortName', EnableUserData: false, Fields: '' }).then(function (tracks) {
        var pairs = pairsOf(tracks).slice(0, 1);
        if (!pairs.length) return;
        st[key] = { pairs: pairs, n: 0, at: Date.now() }; saveCovers();
        fillCover(holder, pairs);
      }, function () { /* Platzhalter bleibt */ });
    });
    runLazy();
    return holder;
  }

  function mediaTile(lib, item, cat) {
    var folderish = isFolderish(item);
    var n = item.ChildCount;
    var sub = cat === 'audiobooks' ? (folderish && n ? (n === 1 ? t('chapter1') : t('chaptersN', n)) : t('bookLabel')) : (item.Type === 'Audio' ? firstArtist(item) : '');
    return tile({
      title: item.Name, sub: sub, coverEl: folderCover(item, 'ml-tile-cover', 300),
      onClick: function () { if (folderish) go(folderHash(lib.id, item.Id)); else playIds([item.Id], 0); }
    });
  }

  // Reihen fuer Podcast- bzw. Hoerbuch-Bibliotheken. Hoerbuecher werden nach der Ordnerstruktur der Bibliothek gezeigt
  // (egal ob als Musik-, Buecher- oder gemischte Bibliothek angelegt).
  function loadMediaShelves(libs) {
    return Promise.all(libs.map(function (lib) {
      if (lib.cat === 'podcasts' && lib.type === 'music') {
        return Promise.all([
          itemsOf({ ParentId: lib.id, IncludeItemTypes: 'MusicAlbum', Recursive: true, SortBy: 'SortName', Limit: 60 }).catch(function () { return []; }),
          itemsOf({ ParentId: lib.id, IncludeItemTypes: 'Audio', Recursive: true, SortBy: 'DateCreated', SortOrder: 'Descending', Limit: 20 }).catch(function () { return []; })
        ]).then(function (r) {
          return [
            { title: libs.length > 1 ? lib.name : t('shows'), tiles: r[0].map(itemTile) },
            {
              title: t('latestEpisodes') + (libs.length > 1 ? ' • ' + lib.name : ''),
              tiles: r[1].map(function (ep) {
                return tile({ title: ep.Name, sub: ep.Album || firstArtist(ep), img: itemImg(ep, 300), onClick: function () { playIds([ep.Id], 0); } });
              })
            }
          ];
        });
      }
      return itemsOf({ ParentId: lib.id, Limit: 120, SortBy: 'SortName', Fields: 'ChildCount' }).then(function (items) {
        items = items.filter(function (it) { return !isBookFile(it); });
        var folders = items.filter(isFolderish), files = items.filter(function (it) { return !isFolderish(it) && isAudioItem(it); });
        var out = [];
        if (folders.length) out.push({ title: libs.length > 1 || lib.cat === 'audiobooks' ? lib.name : t('shows'), tiles: folders.map(function (it) { return mediaTile(lib, it, lib.cat); }) });
        if (files.length) out.push({ title: folders.length ? t('otherItems') + ' • ' + lib.name : lib.name, tiles: files.map(function (it) { return mediaTile(lib, it, lib.cat); }) });
        return out;
      }, function () { return []; });
    })).then(function (parts) { return [].concat.apply([], parts); });
  }

  // Alben aus Musikbibliotheken, deren Genre nach Hoerbuch aussieht (wenn es keine eigene Hoerbuch-Bibliothek gibt).
  function loadGenreAudiobooks() {
    var words = ['hörbuch', 'hoerbuch', 'audiobook', 'hörspiel', 'hoerspiel', 'spoken'];
    ((ML.config().audiobookKeywords) || []).forEach(function (k) { k = String(k || '').toLowerCase(); if (k && words.indexOf(k) < 0) words.push(k); });
    return Genres.list().then(function (gl) {
      var names = gl.map(function (g) { return g.name; }).filter(function (n) {
        var low = String(n || '').toLowerCase();
        return words.some(function (w) { return low.indexOf(w) >= 0; });
      });
      if (!names.length) return [];
      return itemsOf({ IncludeItemTypes: 'MusicAlbum', Recursive: true, Genres: names.join('|'), SortBy: 'SortName', Limit: 120, Fields: 'ChildCount' });
    }).catch(function () { return []; });
  }

  // Hilfetext, wenn keine Hoerbuch-/Podcast-Bibliothek erkannt wurde: zeigt, welche Bibliotheken der Server meldet.
  function mediaDiagnosis(host, cat) {
    var kw = (cat === 'podcasts' ? ML.config().podcastKeywords : ML.config().audiobookKeywords) || [];
    var box = el('div', 'ml-empty ml-diag');
    box.appendChild(icon('book', 'ml-empty-ic'));
    box.appendChild(el('p', null, t(cat === 'podcasts' ? 'noPodcastLib' : 'noAudiobookLib', kw.join(', '))));
    loadLibraries().then(function () {
      var all = libCache.all || [];
      var list = el('div', 'ml-diag-list');
      list.appendChild(el('div', 'ml-diag-title', t('audiobookDiag')));
      if (!all.length) list.appendChild(el('div', 'ml-muted', t('diagNone')));
      all.forEach(function (l) {
        list.appendChild(el('div', 'ml-diag-row', l.name + ' – ' + t('diagType') + ': ' + (l.type || t('diagUnknownType')) + (l.cat ? ' → ' + l.cat : '')));
      });
      box.appendChild(list);
      if (cat === 'audiobooks') box.appendChild(el('p', 'ml-muted', t('diagHow', kw.join(', '))));
    }, function () { /* kein Hilfetext */ });
    host.appendChild(box);
  }

  function fillMedia(body, seq, libs, cat) { MediaHome.fill(body, seq, libs, cat); }

  /* ---------- Suche ---------- */
  var searchTerm = '';
  var SEARCH_PAGE = 100;

  // Titel-Liste (Zeilen wie in Playlists) mit "Mehr laden"; ctx.tracks waechst mit jeder Seite.
  function songListCtx() {
    var ctx = { kind: 'songs', tracks: [], canEdit: false, shown: 0, listEl: null };
    ctx.renderTracks = function () {
      if (!ctx.listEl) return;
      ctx.listEl.textContent = '';
      var head = ctx.tracks.length ? tableHead(ctx) : null;
      if (head) ctx.listEl.appendChild(head);
      ctx.tracks.forEach(function (tr, i) { ctx.listEl.appendChild(trackRow(tr, i, ctx)); });
      markPlaying();
    };
    return ctx;
  }

  renderSearch = timed('renderSearch', 'musiclookapp.js', renderSearch);
  function renderSearch(host, seq) {
    if (Net.offline()) { OFFV.renderSearch(host, seq); return; }
    host.textContent = '';
    var head = el('div', 'ml-search-head');
    head.appendChild(el('h1', 'ml-page-title', t('tabSearch')));
    var input = el('input', 'ml-field ml-search-big');
    input.type = 'search'; input.placeholder = t('searchPh'); input.setAttribute('autocomplete', 'off'); input.value = searchTerm;
    head.appendChild(input);
    // Reiter wie auf der Startseite: Musik, Podcasts und Hoerbuecher werden getrennt durchsucht, nur "Alle" mischt
    head.appendChild(chipRow([
      { key: 'all', label: t('chipAll') }, { key: 'music', label: t('chipMusic') },
      { key: 'podcasts', label: t('chipPodcasts') }, { key: 'audiobooks', label: t('chipAudiobooks') }
    ], state.chip, function (k) { state.chip = k; run(); }, 'ml-top-chips ml-search-chips'));
    host.appendChild(head);
    var out = el('div', 'ml-search-out');
    host.appendChild(out);
    var token = 0;

    function row(opts) {
      var b = btn('ml-list-row');
      b.appendChild(cover(opts.img, 'ml-row-cover' + (opts.round ? ' ml-round' : '')));
      var txt = el('div', 'ml-row-text');
      txt.appendChild(el('div', 'ml-row-title', opts.title));
      if (opts.sub) txt.appendChild(el('div', 'ml-row-sub', opts.sub));
      b.appendChild(txt);
      b.addEventListener('click', opts.onClick);
      return b;
    }
    function group(title, rows) {
      if (!rows.length) return;
      out.appendChild(el('h2', 'ml-shelf-title', title));
      rows.forEach(function (r) { out.appendChild(r); });
    }
    function link(h) { return '#/details?id=' + (h.ItemId || h.Id) + (serverId() ? '&serverId=' + serverId() : ''); }

    // Ohne Suchbegriff: alle Titel der Musikbibliothek in einer Liste (alphabetisch), mit Abspielen/Zufall.
    function showAll(my) {
      out.textContent = '';
      var ctx = songListCtx();
      var bar = el('div', 'ml-allbar');
      var heading = el('h2', 'ml-shelf-title ml-allbar-title', t('allSongs'));
      var count = el('span', 'ml-muted ml-allbar-count', '');
      heading.appendChild(count);
      bar.appendChild(heading);
      var acts = el('div', 'ml-allbar-actions');
      var shuf = iconBtn('shuffle', t('shuffleAllSongs'), 'ml-shuffle-btn', function () {
        getItems(libParams({ Fields: '', EnableImages: false, EnableUserData: false, Limit: 1500 })).then(function (r) {
          if (r.items.length) playIds(idsOf(r.items), 0, { shuffle: true });
        }, function () { toast(t('playFailed')); });
      });
      var all = iconBtn('play', t('playAllSongs'), 'ml-play-btn', function () { if (ctx.tracks.length) playIds(idsOf(ctx.tracks), 0); });
      add(acts, shuf, all);
      bar.appendChild(acts);
      out.appendChild(bar);
      ctx.listEl = el('div', 'ml-tracks');
      out.appendChild(ctx.listEl);
      var head0 = tableHead(ctx);
      if (head0) ctx.listEl.appendChild(head0);
      var start = 0, total = null;

      function libParams(extra) {
        var p = { IncludeItemTypes: 'Audio', Recursive: true, SortBy: 'SortName' };
        var lid = state.chip === 'podcasts' || state.chip === 'audiobooks' ? state.scopeLib : state.libraryId;
        if (lid) p.ParentId = lid;
        Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; });
        return p;
      }
      function page() {
        var more = out.querySelector('.ml-more');
        if (more) more.remove();
        getItems(libParams({ StartIndex: start, Limit: SEARCH_PAGE })).then(function (r) {
          if (my !== token || seq !== state.view) return;
          total = r.total;
          r.items.forEach(function (tr) { ctx.listEl.appendChild(trackRow(tr, ctx.tracks.length, ctx)); ctx.tracks.push(tr); });
          start += r.items.length;
          count.textContent = ' ' + countText(total);
          markPlaying();
          if (!ctx.tracks.length) out.appendChild(el('p', 'ml-muted ml-pad', t('nothingYet')));
          if (r.items.length && start < total) {
            var m = btn('ml-pill ml-more', t('loadMore'));
            m.addEventListener('click', function () { m.disabled = true; page(); });
            out.appendChild(m);
          }
        }, function () { if (my === token && seq === state.view) failNote(out, function () { showAll(my); }); });
      }
      var prep = state.chip === 'podcasts' || state.chip === 'audiobooks'
        ? loadLibraries().then(function (libs) { var l = libs.filter(function (x) { return x.cat === state.chip; })[0]; state.scopeLib = l ? l.id : null; })
        : ensureLibrary();
      prep.then(function () {
        if ((state.chip === 'podcasts' || state.chip === 'audiobooks') && !state.scopeLib) { count.textContent = ''; out.appendChild(el('p', 'ml-muted ml-pad', t('nothingYet'))); return; }
        page();
      }, page);
    }

    // Suche im gewaehlten Reiter. "Alle": wie bisher in allen Bibliotheken. Sonst nur in den Bibliotheken dieses Reiters.
    function searchScoped(q, libs) {
      var ids = chipLibIds(libs, state.chip) || [];
      if (!ids.length) return Promise.resolve({ songs: [], albums: [], artists: [], lists: [] });
      var songsP = perLibrary(ids, { IncludeItemTypes: 'Audio', Recursive: true, SearchTerm: q, SortBy: 'SortName', Limit: 200 }, null, 200);
      var albumsP = perLibrary(ids, { IncludeItemTypes: 'MusicAlbum', Recursive: true, SearchTerm: q, SortBy: 'SortName', Limit: 30 }, null, 30);
      var artistsP = Promise.all(ids.map(function (id) {
        return searchCall('Artists/AlbumArtists', { UserId: uid(), SearchTerm: q, ParentId: id, SortBy: 'SortName', Limit: 20 }, 'SearchTerm', 'Items', function (x) { return x.Id; }).then(function (r) { return (r && r.Items) || []; }, function () { return []; });
      })).then(function (lists) { return [].concat.apply([], lists).slice(0, 20); });
      // Playlists sind von dir zusammengestellt und gehoeren nur zu Musik
      var listsP = state.chip === 'music'
        ? searchCall('Search/Hints', { searchTerm: q, UserId: uid(), Limit: 20, IncludeItemTypes: 'Playlist', IncludeMedia: true }, 'searchTerm', 'SearchHints', function (x) { return x.ItemId || x.Id; }).then(function (r) {
          return ((r && r.SearchHints) || []).filter(function (h) { return h.Type === 'Playlist' && (!h.MediaType || h.MediaType === 'Audio'); });
        }, function () { return []; })
        : Promise.resolve([]);
      return Promise.all([songsP.catch(function () { return []; }), albumsP.catch(function () { return []; }), artistsP, listsP]).then(function (res) {
        var artistIds = res[2].slice(0, 3).map(function (a) { return a.Id; }).filter(function (id) { return ID_RE.test(String(id)); });
        var more = artistIds.length
          ? perLibrary(ids, { IncludeItemTypes: 'Audio', Recursive: true, ArtistIds: artistIds.join(','), SortBy: 'Album,ParentIndexNumber,IndexNumber', Limit: 200 }, null, 200).catch(function () { return []; })
          : Promise.resolve([]);
        return more.then(function (m) {
          return {
            songs: res[0].concat(m),
            albums: res[1].map(function (a) { return { Id: a.Id, Name: a.Name, AlbumArtist: a.AlbumArtist, Type: 'MusicAlbum', _img: itemImg(a, 96) }; }),
            artists: res[2].map(function (a) { return { Id: a.Id, Name: a.Name, Type: 'MusicArtist', _img: itemImg(a, 96) }; }),
            lists: res[3]
          };
        });
      });
    }

    function run() {
      var q = input.value.trim();
      searchTerm = input.value;
      var my = ++token;
      out.textContent = '';
      if (!q) { showAll(my); return; }
      out.appendChild(loaderEl());
      var fetched;
      if (state.chip === 'all') {
        var hintsReq = searchCall('Search/Hints', { searchTerm: q, UserId: uid(), Limit: 30, IncludeItemTypes: 'MusicAlbum,MusicArtist,Playlist', IncludeMedia: true }, 'searchTerm', 'SearchHints', function (x) { return x.ItemId || x.Id; });
        var songsReq = itemsOf({ IncludeItemTypes: 'Audio', Recursive: true, SearchTerm: q, SortBy: 'SortName', Limit: 200 });
        fetched = Promise.all([hintsReq, songsReq.catch(function () { return []; })]).then(function (res) {
          var hints = (res[0] && res[0].SearchHints) || [];
          var artists = hints.filter(function (h) { return h.Type === 'MusicArtist'; });
          // Titel der gefundenen Kuenstler gehoeren ebenfalls in die Titelliste.
          var artistIds = artists.slice(0, 3).map(function (h) { return h.ItemId || h.Id; }).filter(function (id) { return ID_RE.test(id); });
          var byArtist = artistIds.length
            ? itemsOf({ IncludeItemTypes: 'Audio', Recursive: true, ArtistIds: artistIds.join(','), SortBy: 'Album,ParentIndexNumber,IndexNumber', Limit: 200 }).catch(function () { return []; })
            : Promise.resolve([]);
          return byArtist.then(function (more) {
            return {
              songs: res[1].concat(more),
              albums: hints.filter(function (h) { return h.Type === 'MusicAlbum'; }).map(function (h) { return { Id: h.ItemId || h.Id, Name: h.Name, AlbumArtist: h.AlbumArtist, _img: hintImg(h, 96) }; }),
              artists: artists.map(function (h) { return { Id: h.ItemId || h.Id, Name: h.Name, _img: hintImg(h, 96) }; }),
              lists: hints.filter(function (h) { return h.Type === 'Playlist' && (!h.MediaType || h.MediaType === 'Audio'); })
            };
          });
        });
      } else {
        fetched = loadLibraries().then(function (libs) { return searchScoped(q, libs); });
      }
      fetched.then(function (r) {
        if (my !== token || seq !== state.view) return;
        out.textContent = '';
        var seen = {}, songs = [];
        r.songs.forEach(function (tr) {
          var k = nid(tr.Id);
          if (!seen[k]) { seen[k] = true; songs.push(tr); }
        });
        songs = songs.slice(0, 300);
        var albums = r.albums, artists = r.artists, lists = r.lists;
        if (songs.length) {
          out.appendChild(el('h2', 'ml-shelf-title', t('songsOfSearch') + ' (' + songs.length + ')'));
          var ctx = songListCtx();
          ctx.tracks = songs;
          ctx.listEl = el('div', 'ml-tracks');
          out.appendChild(ctx.listEl);
          ctx.renderTracks();
        }
        group(t('albums'), albums.map(function (h) { return row({ title: h.Name, sub: t('album') + (h.AlbumArtist ? ' • ' + h.AlbumArtist : ''), img: h._img, onClick: function () { go(link(h)); } }); }));
        group(t('artists'), artists.map(function (h) { return row({ title: h.Name, sub: t('artist'), img: h._img, round: true, onClick: function () { go(link(h)); } }); }));
        group(t('playlists'), lists.map(function (h) { return row({ title: h.Name, sub: t('playlist'), img: hintImg(h, 96), onClick: function () { go(link(h)); } }); }));
        if (!songs.length && !albums.length && !artists.length && !lists.length) out.appendChild(el('p', 'ml-muted ml-pad', t('noResults', q)));
      }, function () {
        if (my !== token) return;
        out.textContent = '';
        failNote(out, run);
      });
    }
    input.addEventListener('input', debounce(run, 300));
    run();
  }

  /* ---------- Bibliothek ---------- */
  function libRow(opts) {
    var b = btn('ml-list-row' + (opts.cls ? ' ' + opts.cls : ''));
    if (opts.title) b.title = opts.title;
    if (opts.id) b.dataset.id = nid(opts.id);
    if (opts.id && opts.coverEl) b.dataset.ctx = nid(opts.id);   // nur Playlists (mit eigenem Cover) und Lieblingssongs
    b.appendChild(opts.coverEl || cover(opts.img, 'ml-row-cover' + (opts.round ? ' ml-round' : '')));
    var txt = el('div', 'ml-row-text');
    txt.appendChild(el('div', 'ml-row-title', opts.title));
    if (opts.sub) txt.appendChild(el('div', 'ml-row-sub', opts.sub));
    b.appendChild(txt);
    b.addEventListener('click', opts.onClick);
    return b;
  }

  // Liste der Bibliothek (Playlists, Alben, Kuenstler) - fuer den Reiter "Bibliothek" und die Seitenleiste am Computer.
  // alive(): false, sobald die Liste nicht mehr gebraucht wird.
  buildLibList = timed('buildLibList', 'musiclookapp.js', buildLibList);
  function buildLibList(list, alive, retry) {
    if (Net.offline()) { OFFV.libList(list, alive); return; }
    list.textContent = '';
    LibCtl.applyView(list);
    var seg = state.libSeg, sortKey = LibCtl.sortFor(seg), token = (list.__mlTok = (list.__mlTok || 0) + 1);
    var inner = alive;
    alive = function () { return inner() && list.__mlTok === token; };
    if (sortKey === 'recent' && !Recent.order().length) { Recent.load().then(function () { if (alive()) buildLibBody(list, alive, retry, seg, sortKey); }); list.appendChild(loaderEl()); return; }
    buildLibBody(list, alive, retry, seg, sortKey);
  }
  buildLibBody = timed('buildLibBody', 'musiclookapp.js', buildLibBody);
  function buildLibBody(list, alive, retry, seg, sortKey) {
    list.textContent = '';
    if (seg === 'playlists') {
      var pre = peekLists(), psig = null, fol0 = followCache.list || [], custom = sortKey === 'custom';
      // Playlists und gefolgte Kuenstler in einer Liste: "Eigene Reihenfolge" (Vorgabe, bleibt wie sie ist, Neues unten) oder eine der Sortierungen
      function ordered(pls, fol, persist) {
        var all = pls.concat((fol || []).map(function (a) { return { id: nid(a.Id), item: a, info: { ownerName: a.Name }, artist: true }; }));
        return custom ? LibOrder.apply(LibCtl.sortPlaylists(all, 'recent'), persist) : LibCtl.sortPlaylists(all, sortKey);
      }
      function sigOf(pls, fol) { return plSig(pls) + '#' + followSig(fol) + '#' + (custom ? LibOrder.ver() : ''); }
      function paintPls(pls, fol, persist) {
        list.textContent = '';
        pls = ordered(pls, fol, persist);
        list.appendChild(libRow({ id: 'liked', coverEl: likedCoverEl('ml-row-cover'), title: t('liked'), sub: t('playlist'), onClick: function () { ensureLibrary().then(function () { go(likedHash()); }); } }));
        pls.forEach(function (p) {
          if (p.artist) { list.appendChild(libRow({ id: p.id, img: itemImg(p.item, 120), round: true, title: p.item.Name, sub: t('artist'), onClick: function () { go(hrefFor(p.item)); } })); return; }
          var sub = t('playlist') + ' • ' + (p.info.isOwner ? (p.info.isPublic ? t('publicBadge') : t('privateBadge')) : (p.info.ownerName || t('sharedBadge')));
          list.appendChild(libRow({ id: p.id, coverEl: playlistCover(p, 'ml-row-cover', 120), title: p.item.Name, sub: sub, onClick: function () { go(hrefFor(p.item)); } }));
        });
        if (!pls.length) list.appendChild(el('p', 'ml-muted ml-pad', t('noPlaylistsYet')));
        list.__sortable = custom;
        libDrag(list, function (ids) { LibOrder.set(ids, list); });
        markSide();
      }
      if (pre) { psig = sigOf(pre.pls, fol0); paintPls(pre.pls, fol0, false); }
      else list.appendChild(loaderEl());
      Promise.all([loadPlaylists(true), loadFollowed().then(null, function () { return fol0; }), LibOrder.load()]).then(function (both) {
        var pls = both[0], fol = both[1];
        if (!alive() || state.libSeg !== 'playlists') return;
        if (psig !== null && psig === sigOf(pls, fol)) { ordered(pls, fol, true); return; }   // gleiche Anzeige: nur Neues in der Reihenfolge festhalten
        var keep = list.scrollTop;
        paintPls(pls, fol, true);
        if (keep) list.scrollTop = keep;
      }, function () { if (alive() && psig === null) { list.textContent = ''; failNote(list, retry); } });
      return;
    }
    var start = 0, total = null, shown = {}, ss = LibCtl.serverSort(seg, sortKey);
    // "Zuletzt": zuerst, was du zuletzt geoeffnet oder abgespielt hast (aus deinem Konto), danach der Rest nach Hinzufuegedatum
    function recentFirst() {
      if (sortKey !== 'recent') return Promise.resolve([]);
      var want = seg === 'albums' ? 'MusicAlbum' : 'MusicArtist', wantIds = Recent.order().slice(0, 120), parts = [];
      for (var i = 0; i < wantIds.length; i += 40) parts.push(wantIds.slice(i, i + 40));
      return Promise.all(parts.map(function (ids) {
        var q = { Ids: ids.join(','), IncludeItemTypes: want, Fields: 'ChildCount' };
        if (state.libraryId) q.ParentId = state.libraryId;
        return itemsOf(q).then(null, function () { return []; });
      })).then(function (res) {
        var byId = {};
        res.forEach(function (items) { items.forEach(function (it) { if (it && it.Type === want) byId[nid(it.Id)] = it; }); });
        return wantIds.map(function (id) { return byId[id]; }).filter(Boolean);
      });
    }
    function addRow(it) {
      var key = nid(it.Id);
      if (shown[key]) return;
      shown[key] = 1;
      list.appendChild(libRow({
        id: it.Id, img: itemImg(it, 120), round: seg === 'artists', title: it.Name,
        sub: seg === 'albums' ? t('album') + ' • ' + albumArtistLine(it) : t('artist'),
        onClick: function () { go(hrefFor(it)); }
      }));
    }
    function page() {
      var more = list.querySelector('.ml-more');
      if (more) more.remove();
      var params = seg === 'albums'
        ? { IncludeItemTypes: 'MusicAlbum', Recursive: true, Fields: 'ChildCount' }
        : {};
      params.SortBy = ss.SortBy; params.SortOrder = ss.SortOrder;
      params.StartIndex = start; params.Limit = 100;
      if (state.libraryId) params.ParentId = state.libraryId;
      var req = seg === 'albums'
        ? getItems(params)
        : call('GET', 'Artists/AlbumArtists', Object.assign({ UserId: uid() }, params)).then(function (r) { return { items: (r && r.Items) || [], total: (r && r.TotalRecordCount) || 0 }; });
      var head = start === 0 ? recentFirst() : Promise.resolve([]);
      Promise.all([req, head]).then(function (both) {
        var r = both[0];
        if (!alive() || state.libSeg !== seg) return;
        total = r.total;
        both[1].forEach(addRow);
        r.items.forEach(addRow);
        start += r.items.length;
        if (!r.items.length && start === 0 && !both[1].length) list.appendChild(el('p', 'ml-muted ml-pad', t('nothingYet')));
        if (r.items.length && start < total) {
          var m = btn('ml-pill ml-more', t('loadMore'));
          m.addEventListener('click', function () { if (m.disabled) return; m.disabled = true; page(); });
          list.appendChild(m);
          // Die Liste laedt von selbst weiter, sobald man ans Ende scrollt (der Knopf bleibt als Rueckfall)
          if (window.IntersectionObserver) {
            var io = new IntersectionObserver(function (es) {
              es.forEach(function (e) { if (e.isIntersecting && m.isConnected && !m.disabled && alive()) { io.disconnect(); m.click(); } });
            }, { root: (/auto|scroll/.test(window.getComputedStyle(list).overflowY) ? list : (scroller || null)), rootMargin: '0px 0px 400px 0px' });
            io.observe(m);
          }
        }
        markSide();
      }, function () { if (alive()) failNote(list, retry); });
    }
    page();
  }

  renderLibrary = timed('renderLibrary', 'musiclookapp.js', renderLibrary);
  function renderLibrary(host, seq) {
    host.textContent = '';
    var head = el('div', 'ml-topbar');
    head.appendChild(profileButton());
    head.appendChild(el('h1', 'ml-page-title ml-inline', t('yourLibraryTitle')));
    var plus = iconBtn('add', t('mNewPlaylist'), 'ml-top-add', openCreatePlaylist);
    head.appendChild(plus);
    host.appendChild(head);
    var list = el('div', 'ml-lib-list');
    function fill() { buildLibList(list, function () { return seq === state.view; }, fill); }
    var ctl = LibCtl.controls(function () { return state.libSeg; }, fill);
    host.appendChild(chipRow([
      { key: 'playlists', label: t('libPlaylists') }, { key: 'albums', label: t('libAlbums') }, { key: 'artists', label: t('libArtists') }
    ], state.libSeg, function (k) { state.libSeg = k; ctl.refresh(); fill(); }, 'ml-lib-chips'));
    host.appendChild(ctl);
    host.appendChild(list);
    fill();
  }

  /* ---------- Detailseite (Playlist, Album, Lieblingssongs) ---------- */
  function sumTicks(tracks) { return tracks.reduce(function (s, x) { return s + (x.RunTimeTicks || 0); }, 0); }

  // Farbe der Seite (Verlauf nach Schwarz) aus dem Cover; veraltete Ergebnisse einer verlassenen Seite werden verworfen.
  function pageColor(img) {
    var seq = state.view;
    function run() { if (seq !== state.view || !root) return; var pal = coverPalette(img); if (pal) setPalette(root, pal); }
    if (img.complete && img.naturalWidth) run(); else img.addEventListener('load', run, { once: true });
  }

  buildDetail = timed('buildDetail', 'musiclookapp.js', buildDetail);
  function heroStats(ctx) {
    var cnt = function (n) { return ctx.book ? (n === 1 ? t('chapter1') : t('chaptersN', n)) : countText(n); };
    var stats = ctx.full ? [countText(ctx.pl.item.ChildCount || ctx.tracks.length)]   // Dauer erst, wenn alle Titel da sind
      : ctx.tracks.length ? [fmtLong(sumTicks(ctx.tracks)), cnt(ctx.tracks.length)] : [cnt(0)];
    if (ctx.kind === 'playlist' && !ctx.offline) stats.push(ctx.pl.info.isPublic ? t('publicBadge') : t('privateBadge'));
    return stats.join(' • ');
  }
  /* Playlist-Seite in zwei Schritten: ctx.full ist gesetzt, solange erst die ersten Titel da sind (Promise der ganzen Seite, null = Seite verlassen),
     ctx.whole ist die ganze Titelliste, unabhaengig davon, ob die Seite noch offen ist. */
  function whenFull(ctx, fn) {
    if (!ctx.full) { fn(); return; }
    ctx.full.then(function (d) { if (d) fn(); }, function () { /* Hinweis kommt von der Seite */ });
  }
  function moreOf(ctx) { return ctx.full ? restIds(ctx.tracks, ctx.whole) : null; }
  function completeDetail(host, ctx, data) {
    var n = ctx.firstN;
    ctx.full = null;
    if (ctx.tracks.length !== n) { ctx.reload(); return; }   // inzwischen einen Titel entfernt: frisch laden
    var same = ctx.tracks.every(function (x, i) { var y = data.tracks[i]; return y && y.Id === x.Id && y.PlaylistItemId === x.PlaylistItemId; });
    ctx.spDoc = data.spDoc;
    if (!same) { ctx.tracks = data.tracks; ctx.renderAll(); return; }
    var before = mosaic(ctx.tracks, '').outerHTML;
    ctx.tracks = ctx.tracks.concat(data.tracks.slice(n));   // die gezeigten Zeilen bleiben stehen, der Rest kommt darunter
    var stats = host.querySelector('.ml-hero-stats'), old = host.querySelector('.ml-hero-cover');
    if (stats) stats.textContent = heroStats(ctx);
    if (old && !playlistCoverUrl(ctx.pl, 600) && mosaic(ctx.tracks, '').outerHTML !== before) old.parentNode.replaceChild(coverFor(ctx, 'ml-hero-cover'), old);
    ctx.addRows(n);
    markPlaying();
    offSync(ctx);
    detailFoot(host, ctx);
  }
  function detailFoot(host, ctx) {
    var spDoc = ctx.spDoc;
    ctx.spDoc = null;   // gilt nur direkt nach dem Laden; spaeter (z. B. nach dem Bearbeiten) wird frisch gefragt
    if (ctx.kind === 'playlist' && ctx.pl && !ctx.edit) spMissingSection(host, ctx.pl.id, ctx, spDoc);
  }
  function buildDetail(host, ctx) {
    host.textContent = '';
    var edit = !!ctx.edit;
    var hero = el('div', 'ml-hero' + (edit ? ' ml-hero-edit' : ''));
    var bar = el('div', 'ml-hero-bar');
    bar.appendChild(iconBtn('back', t('back'), 'ml-hero-back', function () { if (edit) { ctx.edit = false; ctx.renderAll(); } else leaveDetail(); }));
    if (edit) {
      bar.appendChild(el('div', 'ml-hero-bar-title', t('editTitle')));
      var fin = btn('ml-pill ml-flat ml-hero-done', t('done'));
      fin.addEventListener('click', function () { ctx.edit = false; ctx.renderAll(); });
      bar.appendChild(fin);
    }
    hero.appendChild(bar);

    var title = ctx.kind === 'liked' ? t('liked') : ctx.kind === 'album' ? ctx.album.Name : ctx.kind === 'mix' ? ctx.mix.title : ctx.pl.item.Name;
    var coverEl = coverFor(ctx, 'ml-hero-cover');
    hero.appendChild(coverEl);
    var heroImg = coverEl.querySelector('img');
    if (heroImg) pageColor(heroImg);
    if (ctx.kind === 'liked') setPalette(root, { base: 'hsl(252,52%,38%)', deep: 'hsl(252,44%,13%)', card: 'hsl(252,52%,48%)' });

    if (!edit) {
      var info = el('div', 'ml-hero-info');
      info.appendChild(el('div', 'ml-hero-kind', ctx.kind === 'album' ? (ctx.book ? t('bookLabel') : t('album')) : ctx.kind === 'mix' ? ctx.mix.label : t('playlist')));
      info.appendChild(el('h1', 'ml-hero-title', title));
      var desc = ctx.kind === 'playlist' ? (ctx.pl.item.Overview || '').trim() : '';
      if (desc) info.appendChild(el('p', 'ml-hero-desc', desc));

      var who = el('div', 'ml-hero-owner');
      if (ctx.kind === 'playlist') {
        who.appendChild(avatar(ctx.pl.info.ownerId, ctx.pl.info.ownerName));
        who.appendChild(el('span', 'ml-owner-name', ctx.pl.info.ownerName || ''));
        if (ctx.pl.info.isOwner) who.appendChild(iconBtn('add', t('invitePeople'), 'ml-owner-add', function () { ML.openShareSheet(ctx.pl.id); }));
      } else if (ctx.kind === 'mix') {
        if (ctx.mix.sub) who.appendChild(el('span', 'ml-owner-name', ctx.mix.sub));
      } else if (ctx.kind === 'album' && ctx.book) {
        var au = albumArtistLine(ctx.album);
        who.appendChild(el('span', 'ml-owner-name', [t('bookLabel'), au].filter(Boolean).join(' • ')));
      } else if (ctx.kind === 'album') {
        var art = albumArtistLine(ctx.album);
        var a = btn('ml-owner-link', art || t('unknownArtist'));
        a.addEventListener('click', function () { openArtist(albumArtistItems(ctx.album)); });
        who.appendChild(a);
        if (ctx.album.ProductionYear) who.appendChild(el('span', 'ml-muted', ' • ' + ctx.album.ProductionYear));
      } else {
        loadMe().then(function (me) {
          who.appendChild(avatar(me.id, me.name));
          who.appendChild(el('span', 'ml-owner-name', me.name));
        });
      }
      info.appendChild(who);

      info.appendChild(el('div', 'ml-hero-stats', heroStats(ctx)));
      if (ctx.groups) info.appendChild(el('div', 'ml-mixed-note', t('mixedNote', ctx.groups.length)));
      hero.appendChild(info);

      var actions = el('div', 'ml-actions');
      var left = el('div', 'ml-actions-left');
      var dlBtn = offHeroButton(ctx);
      if (dlBtn) left.appendChild(dlBtn);
      else if (ctx.kind === 'playlist') left.appendChild(iconBtn('download', t('download'), '', function () { openDownload(ctx.pl); }));
      if (ctx.kind === 'liked') left.appendChild(iconBtn('add', t('addFirstSongs'), 'ml-liked-add', function () { openAddSongs({ liked: true }, ctx.reload); }));
      if (ctx.kind !== 'liked' && ctx.kind !== 'mix' && !ctx.offline && !(ctx.book && ctx.album.Type !== 'MusicAlbum')) left.appendChild(iconBtn('share', t('share'), '', function () {
        if (ctx.kind === 'playlist') shareList(ctx);
        else openShare({ url: linkFor(ctx.album.Id), title: ctx.album.Name, subtitle: albumArtistLine(ctx.album), cover: itemImg(ctx.album, 120), note: '' });
      }));
      left.appendChild(iconBtn('more_v', t('more'), '', function () { playlistMenu(ctx); }));
      var right = el('div', 'ml-actions-right');
      var ctxKey = ctxKeyOf(ctx);
      // Laeuft diese Liste schon, schaltet der Knopf nur den Zufall um (wie bei Spotify); sonst startet er sie gemischt.
      var sh = iconBtn('shuffle', t('shuffle'), 'ml-shuffle-btn', function () {
        if (ctxKey && Player.hasUi() && Player.contextId() === nid(ctxKey)) Player.setShuffle(!Player.shuffleOn()); else playCtx(ctx, true);
      });
      if (ctxKey) sh.dataset.ctx = nid(ctxKey);
      var pl = iconBtn('play', t('play'), 'ml-play-btn', function () {
        pressCtx(ctxKey, function () { return playCtx(ctx, false); });
      });
      if (ctxKey) { pl.dataset.ctx = nid(ctxKey); setTimeout(syncPlayButtons, 0); }
      right.appendChild(sh); right.appendChild(pl);
      actions.appendChild(left); actions.appendChild(right);
      hero.appendChild(actions);
    }
    host.appendChild(hero);
    if (!edit && !ctx.full) offSync(ctx);

    if (ctx.subs && ctx.subs.length && !edit) {
      shelf(host, t('books'), ctx.subs.map(function (sub) {
        var n = sub.ChildCount;
        return tile({
          title: sub.Name, sub: n ? (n === 1 ? t('chapter1') : t('chaptersN', n)) : t('bookLabel'), coverEl: folderCover(sub, 'ml-tile-cover', 300),
          onClick: function () { go(folderHash(ctx.libId || state.libraryId || '', sub.Id)); }
        });
      }));
    }
    var list = el('div', 'ml-tracks');
    host.appendChild(list);
    ctx.listEl = list;
    ctx.renderTracks();
    if (!ctx.full) detailFoot(host, ctx);
  }

  // Alles abspielen (bei Ordnern mit Unterordnern werden zuerst alle Titel darunter eingesammelt).
  // Schluessel der Playlist, die diese Ansicht abspielt ('liked' = Lieblingssongs); Alben, Ordner usw. haben keinen.
  function ctxKeyOf(ctx) {
    if (!ctx) return '';
    if (ctx.kind === 'liked') return 'liked';
    if (ctx.kind === 'playlist' && ctx.pl && ctx.pl.id) return nid(ctx.pl.id);
    if (ctx.kind === 'mix' && ctx.mix) return ctx.mix.key;
    if (ctx.kind === 'album' && ctx.album && ctx.album.Id) return 'album:' + nid(ctx.album.Id);
    return '';
  }
  function playCtx(ctx, shuf) {
    var key = ctxKeyOf(ctx);
    if (key) markPending(key);
    if (ctx.playAll && ctx.subs && ctx.subs.length) {
      return ctx.playAll().then(function (ids) {
        if (ids.length) return playIds(ids, 0, { ctx: key, shuffle: shuf }).then(function (ok) { if (ok === false) clearPending(key); return ok; });
        clearPending(key); return false;
      }, function () { clearPending(key); toast(t('playFailed')); return false; });
    }
    if (!ctx.tracks.length) { clearPending(key); return Promise.resolve(false); }
    var ids = idsOf(ctx.tracks);
    return playIds(ids, 0, { ctx: key, shuffle: shuf, more: moreOf(ctx) }).then(function (ok) { if (ok === false) clearPending(key); return ok; });
  }

  // Abspielknopf (Detailseite, Kachel): laeuft diese Liste schon, pausiert/setzt er fort; sonst startet er sie.
  // Bis der Server den Start bestaetigt hat, zeigt der Knopf schon Pause (kein Warten auf das Dreieck).
  var pendingCtx = null, pendingTimer = 0;
  function markPending(key) {
    pendingCtx = { key: key, until: Date.now() + 9000 };
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(function () { pendingCtx = null; syncPlayButtons(); }, 9100);
    syncPlayButtons();
  }
  function clearPending(key) {
    if (!pendingCtx || (key && pendingCtx.key !== key)) return;
    pendingCtx = null; clearTimeout(pendingTimer);
    syncPlayButtons();
  }
  function pressCtx(key, start) {
    if (key && Player.contextId() === key && (OFFPLAY.active() || !Net.offline())) { Player.toggle(); setTimeout(syncPlayButtons, 300); return; }
    if (key) markPending(key);
    var p = start();
    if (key && p && typeof p.then === 'function') p.then(function (ok) { if (ok === false) clearPending(key); }, function () { clearPending(key); });
  }

  var TRACK_PAGE = 150;
  function makeDetailCtx(host, base) {
    var ctx = base;
    ctx.edit = false;
    ctx.shown = TRACK_PAGE;
    ctx.renderTracks = function () {
      var list = ctx.listEl;
      if (!list) return;
      list.textContent = '';
      var edit = ctx.edit;
      var head1 = ctx.tracks.length ? tableHead(ctx) : null;
      if (head1) list.appendChild(head1);
      if (edit && ctx.canEdit) {
        var addRow = btn('ml-list-row ml-add-songs');
        addRow.appendChild(icon('add', 'ml-add-songs-ic'));
        addRow.appendChild(el('span', 'ml-row-title', t('addFirstSongs')));
        addRow.addEventListener('click', function () { openAddSongs(ctx.pl, ctx.reload); });
        list.appendChild(addRow);
      }
      list.classList.toggle('ml-editlist', !!(edit && ctx.canEdit));
      dragSort(list, {
        rowSel: '.ml-track.ml-editing', handleSel: '.ml-drag-handle', live: true,
        enabled: function () { return !!(ctx.edit && ctx.canEdit); },
        done: function (rows, moved) { moveTrackTo(ctx, +moved.dataset.idx, rows.indexOf(moved)); }
      });
      ctx.addRows(0);
      if (!ctx.tracks.length) {
        var e = el('div', 'ml-empty');
        e.appendChild(el('p', null, ctx.kind === 'liked' ? t('emptyLiked') : ctx.book ? t('folderEmpty') : t('emptyPlaylist')));
        if (ctx.kind === 'liked' || (ctx.canEdit && ctx.kind === 'playlist')) {
          var addB = btn('ml-pill ml-primary', t('addFirstSongs'));
          addB.addEventListener('click', function () { openAddSongs(ctx.kind === 'liked' ? { liked: true } : ctx.pl, ctx.reload); });
          e.appendChild(addB);
        }
        list.appendChild(e);
      }
      markPlaying();
    };
    ctx.addRows = function (from) {
      var list = ctx.listEl, edit = ctx.edit;
      var upto = Math.min(ctx.tracks.length, edit ? ctx.tracks.length : ctx.shown);
      var gi = 0;
      for (var i = from; i < upto; i++) {
        if (ctx.groups && ctx.groups[gi] && ctx.groups[gi].start === i) {
          var g = ctx.groups[gi++];
          var gh = el('div', 'ml-group-head');
          gh.appendChild(el('div', 'ml-group-title', g.name || t('album')));
          gh.appendChild(el('div', 'ml-group-sub', [g.artist, countText(g.count)].filter(Boolean).join(' • ')));
          list.appendChild(gh);
        }
        var tr = trackRow(ctx.tracks[i], i, ctx);
        tr.__row = i; tr.__list = ctxKeyOf(ctx);
        list.appendChild(tr);
      }
      if (upto < ctx.tracks.length) {
        var more = btn('ml-pill ml-more', t('moreTracks'));
        more.addEventListener('click', function () { ctx.shown += TRACK_PAGE; ctx.renderTracks(); });
        list.appendChild(more);
      }
    };
    ctx.renderAll = function () {
      var top = scroller ? scroller.scrollTop : 0;
      buildDetail(host, ctx);
      if (scroller) scroller.scrollTop = top;
    };
    ctx.host = host;
    ctx.root = host;
    return ctx;
  }

  // Die laufende Playlist (auch wenn sie auf einem anderen Geraet laeuft) wird wie bei Spotify gruen markiert.
  function markContext() {
    var cur = Player.contextId(true);
    var playing = Player.isPlayingNow();
    ML.qsa('[data-ctx]', root || document).forEach(function (n) {
      var on = !!cur && n.dataset.ctx === cur;
      n.classList.toggle('ml-ctx-on', on);
      n.classList.toggle('ml-ctx-live', on && playing);
    });
    syncPlayButtons();
  }
  // Grosser Abspielknopf der Detailseite: zeigt Pause, solange genau diese Playlist laeuft.
  function syncPlayButtons() {
    var cur = Player.contextId(), playing = Player.isPlayingNow();
    var pend = pendingCtx && Date.now() < pendingCtx.until ? pendingCtx.key : '';
    if (pend && cur === pend && playing) { pendingCtx = null; pend = ''; }
    var mixed = Player.shuffleOn();
    ML.qsa('.ml-shuffle-btn[data-ctx]', root || document).forEach(function (b) {
      var on = mixed && (pend ? b.dataset.ctx === nid(pend) : !!cur && b.dataset.ctx === cur);
      b.classList.toggle('ml-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    ML.qsa('.ml-play-btn[data-ctx], .ml-tile[data-ctx] .ml-tile-play', root || document).forEach(function (b) {
      var key = b.dataset.ctx || (b.closest && b.closest('[data-ctx]') ? b.closest('[data-ctx]').dataset.ctx : '');
      var on = pend ? key === nid(pend) : (!!cur && key === cur && playing);
      if (b.__on === on) return;
      b.__on = on;
      var ic = b.querySelector('.ml-ic');
      var fresh = icon(on ? 'pause' : 'play');
      if (ic) b.replaceChild(fresh, ic); else b.appendChild(fresh);
      b.setAttribute('aria-label', on ? t('pause') : t('play'));
    });
  }
  function markPlaying() {
    var cur = Player.currentId();
    var rows = ML.qsa('.ml-track', content), hits = rows.filter(function (r) { return !!cur && nid(r.dataset.id) === nid(cur); });
    // Steht der Titel mehrmals in der laufenden Liste, wird nur die Zeile gruen, die wirklich laeuft
    if (hits.length > 1 && hits[0].__list) {
      var at = Player.playingAt(hits[0].__list);
      if (at) hits = [hits.filter(function (r) { return r.__row === at.row; })[0] || hits[at.nth || 0] || hits[0]];
    }
    rows.forEach(function (r) { r.classList.toggle('ml-playing', hits.indexOf(r) >= 0); });
  }

  function renderDetailLoading(host) {
    host.textContent = '';
    var bar = el('div', 'ml-hero-bar');
    bar.appendChild(iconBtn('back', t('back'), 'ml-hero-back', leaveDetail));
    host.appendChild(bar);
    host.appendChild(loaderEl());
  }

  function renderDetailFailed(host, retry) {
    host.textContent = '';
    var bar = el('div', 'ml-hero-bar');
    bar.appendChild(iconBtn('back', t('back'), 'ml-hero-back', leaveDetail));
    host.appendChild(bar);
    failNote(host, retry);
  }

  function showPlaylistDetail(host, seq, id) {
    if (Net.offline()) { OFFV.showDetail(host, seq, 'playlist', id); return; }
    renderDetailLoading(host);
    function load() {
      var spDoc = spLoadDoc(id);   // gleichzeitig mit den Titeln; die Liste wartet nicht darauf
      var whole = loadPlaylistTracks(id);
      var head = Promise.all([loadItem(id, 'Overview,ChildCount,DateCreated'), call('GET', 'MusicLook/Playlist/' + id)]);
      return { head: head, whole: whole, all: Promise.all([head, whole]).then(function (res) {
        if (seq !== state.view) return null;
        var item = res[0][0], info = res[0][1];
        if (!item || !info) throw new Error('missing');
        return { id: item.Id, item: item, info: info, tracks: res[1], spDoc: spDoc };
      }) };
    }
    function start() {
      var ctx = null, req = load();
      function make(item, info, tracks) {
        ctx = makeDetailCtx(host, { kind: 'playlist', pl: { id: item.Id, item: item, info: info }, tracks: tracks, canEdit: !!info.canEdit });
        ctx.reload = function () {
          invalidatePlaylists();
          ctx.full = null;
          load().all.then(function (d) {
            if (!d) return;
            ctx.pl = { id: d.id, item: d.item, info: d.info }; ctx.tracks = d.tracks; ctx.spDoc = d.spDoc; ctx.canEdit = !!d.info.canEdit;
            ctx.renderAll();
          }, function () { toast(t('loadFailed')); });
        };
      }
      // Zuerst die sichtbaren Titel: sofort anklickbar und abspielbar
      Promise.all([req.head, firstTracks(id)]).then(function (r) {
        if (ctx || seq !== state.view || !r[0][0] || !r[0][1] || !r[1]) return;
        make(r[0][0], r[0][1], r[1]);
        ctx.firstN = r[1].length; ctx.full = req.all; ctx.whole = req.whole;
        buildDetail(host, ctx);
      }).then(null, function () { /* die ganze Liste meldet den Fehler */ });
      req.all.then(function (data) {
        if (!data) return;
        if (ctx) { if (ctx.full === req.all) completeDetail(host, ctx, data); return; }
        make(data.item, data.info, data.tracks);
        ctx.spDoc = data.spDoc;
        buildDetail(host, ctx);
      }).then(null, function () {
        if (seq !== state.view) return;
        if (ctx) { toast(t('loadFailed')); return; }
        renderDetailFailed(host, function () { renderDetailLoading(host); start(); });
      });
    }
    start();
  }

  // Enthalten die Titel eines "Albums" mehrere verschiedene Album-Tags (Sammelordner), werden sie nach Album-Tag gruppiert.
  function groupByAlbumTag(tracks) {
    var order = [], map = {};
    tracks.forEach(function (tr) {
      var key = String(tr.Album || '').trim().toLowerCase();
      if (!map[key]) { map[key] = { name: tr.Album || '', tracks: [] }; order.push(key); }
      map[key].tracks.push(tr);
    });
    var named = order.filter(function (k) { return k; });
    if (named.length < 2) return { tracks: tracks, groups: null };
    var flat = [], groups = [];
    order.forEach(function (k) {
      var g = map[k], names = [];
      g.tracks.forEach(function (tr) {
        var a = (tr.AlbumArtist || (tr.Artists && tr.Artists[0]) || '').trim();
        if (a && names.indexOf(a) < 0) names.push(a);
      });
      groups.push({ start: flat.length, name: g.name, count: g.tracks.length, artist: names.length > 2 ? t('variousArtists') : names.join(', ') });
      flat = flat.concat(g.tracks);
    });
    return { tracks: flat, groups: groups };
  }

  function showAlbumDetail(host, seq, id) {
    if (Net.offline()) { OFFV.showDetail(host, seq, 'album', id); return; }
    renderDetailLoading(host);
    function start() {
      Promise.all([loadItem(id, 'ChildCount,Genres'), loadAlbumTracks(id)]).then(function (res) {
        if (seq !== state.view) return;
        if (!res[0]) throw new Error('missing');
        var grouped = groupByAlbumTag(res[1]);
        var ctx = makeDetailCtx(host, { kind: 'album', album: res[0], tracks: grouped.tracks, groups: grouped.groups, canEdit: false });
        ctx.reload = function () { start(); };
        buildDetail(host, ctx);
        focusTrack(host);
      }, function () { if (seq === state.view) renderDetailFailed(host, function () { renderDetailLoading(host); start(); }); });
    }
    start();
  }

  // Kam man ueber einen Titel (z. B. aus der Jellyfin-Suche) auf das Album, wird dieser Titel markiert und ins Bild gescrollt.
  function focusTrack(host) {
    var id = state.focusTrack;
    state.focusTrack = '';
    if (!id) return;
    var row = ML.qsa('.ml-track', host).filter(function (r) { return nid(r.dataset.id) === nid(id); })[0];
    if (!row) return;
    row.classList.add('ml-focus');
    try { row.scrollIntoView({ block: 'center' }); } catch (e) { /* aeltere Browser */ }
    setTimeout(function () { row.classList.remove('ml-focus'); }, 3500);
  }

  // Hoerbuch-/Ordneransicht: Kapitel als Liste, Unterordner (z. B. einzelne Buecher einer Reihe) als Kacheln.
  function sortChapters(files) {
    var allIdx = files.length > 1 && files.every(function (f) { return f.IndexNumber != null; });
    if (!allIdx) return files;
    return files.slice().sort(function (a, b) { return ((a.ParentIndexNumber || 0) - (b.ParentIndexNumber || 0)) || (a.IndexNumber - b.IndexNumber); });
  }
  function collectFolderTracks(id, depth) {
    return itemsOf({ ParentId: id, SortBy: 'SortName', Limit: 1000, Fields: 'ChildCount' }).then(function (kids) {
      kids = kids.filter(function (k) { return !isBookFile(k); });
      var files = sortChapters(kids.filter(function (k) { return !isFolderish(k) && isAudioItem(k); }));
      var subs = kids.filter(isFolderish);
      if (!subs.length || depth >= 4) return files;
      return subs.reduce(function (p, sub) {
        return p.then(function (acc) { return collectFolderTracks(sub.Id, depth + 1).then(function (more) { return acc.concat(more); }); });
      }, Promise.resolve([])).then(function (all) { return all.concat(files); });
    });
  }
  function showFolderDetail(host, seq, id, libId) {
    if (Net.offline()) { OFFV.unavailable(host); return; }
    renderDetailLoading(host);
    function start() {
      Promise.all([
        loadItem(id, 'Overview,ChildCount'),
        itemsOf({ ParentId: id, SortBy: 'SortName', Limit: 1000, Fields: 'ChildCount' })
      ]).then(function (res) {
        if (seq !== state.view) return;
        if (!res[0]) throw new Error('missing');
        var kids = res[1].filter(function (k) { return !isBookFile(k); });
        var subs = kids.filter(isFolderish);
        var files = sortChapters(kids.filter(function (k) { return !isFolderish(k) && isAudioItem(k); }));
        var ctx = makeDetailCtx(host, { kind: 'album', book: true, album: res[0], tracks: files, subs: subs, libId: libId, canEdit: false });
        ctx.playAll = function () { return collectFolderTracks(id, 0).then(idsOf); };
        ctx.reload = function () { start(); };
        buildDetail(host, ctx);
      }, function () { if (seq === state.view) renderDetailFailed(host, function () { renderDetailLoading(host); start(); }); });
    }
    start();
  }

  function showLikedDetail(host, seq) {
    if (Net.offline()) { OFFV.showDetail(host, seq, 'liked', 'liked'); return; }
    renderDetailLoading(host);
    function start() {
      likedScope().then(loadLikedTracks).then(function (tracks) {
        if (seq !== state.view) return;
        var ctx = makeDetailCtx(host, { kind: 'liked', tracks: tracks, canEdit: false });
        ctx.reload = function () { start(); };
        buildDetail(host, ctx);
      }, function () { if (seq === state.view) renderDetailFailed(host, function () { renderDetailLoading(host); start(); }); });
    }
    start();
  }


  /* ---------- Kuenstlerseite ---------- */
  function showArtistDetail(host, seq, id) {
    if (Net.offline()) { OFFV.unavailable(host); return; }
    renderDetailLoading(host);
    function start() {
      Promise.all([
        loadItem(id, 'Overview,Genres'),
        itemsOf({ ArtistIds: id, IncludeItemTypes: 'Audio', Recursive: true, SortBy: 'PlayCount,SortName', SortOrder: 'Descending,Ascending', Limit: 500 }),
        itemsOf({ ArtistIds: id, IncludeItemTypes: 'MusicAlbum', Recursive: true, SortBy: 'ProductionYear,SortName', SortOrder: 'Descending,Ascending', Limit: 10000 }).catch(function () { return []; })
      ]).then(function (res) {
        if (seq !== state.view) return;
        if (!res[0]) throw new Error('missing');
        buildArtist(host, { kind: 'artist', artist: res[0], tracks: res[1], albums: res[2], canEdit: false, expanded: false, bio: false });
      }, function () { if (seq === state.view) renderDetailFailed(host, function () { renderDetailLoading(host); start(); }); });
    }
    start();
  }

  /* "Hör in die Songs dieses Künstlers rein": spielt von bis zu fünf der meistgespielten Titel je einen kurzen Ausschnitt (ab etwa 30 % des Titels),
     nacheinander, mit Ein- und Ausblenden, in einem eigenen Audio-Element. Läuft gerade Musik, wird sie angehalten und danach wieder fortgesetzt.
     Beendet sich selbst, wenn die Seite verlassen wird oder du selbst die Wiedergabe startest. */
  var Preview = (function () {
    var COUNT = 5, FADE = 1200, au = null, run = 0, timers = [], poll = null, wasPlaying = false, paint = null, anchor = null, since = 0;
    function len() { return window.__mlPreviewMs || 15000; }
    function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
    function clear() { timers.forEach(clearTimeout); timers = []; clearInterval(poll); poll = null; }
    function fade(a, from, to, ms) {
      var t0 = Date.now();
      var iv = setInterval(function () {
        var k = Math.min(1, (Date.now() - t0) / ms);
        try { a.volume = Math.max(0, Math.min(1, from + (to - from) * k)); } catch (e) { clearInterval(iv); }
        if (k >= 1 || a !== au) clearInterval(iv);
      }, 50);
    }
    function stop(resume) {
      run++; clear();
      if (au) { try { au.pause(); au.removeAttribute('src'); } catch (e) { /* schon weg */ } au = null; }
      var cb = paint, was = wasPlaying;
      paint = null; anchor = null; wasPlaying = false;
      if (cb) cb(null);
      if (resume && was && !Player.isPlayingNow()) Player.toggle();
    }
    function playAt(list, i, my) {
      if (my !== run) return;
      if (i >= list.length) { stop(true); return; }
      var c = ML.client(), id = nid(list[i].Id), a = new Audio(), started = false;
      au = a; a.preload = 'auto'; a.volume = 0;
      a.src = c.getUrl('Audio/' + id + '/stream', { static: true, ApiKey: c.accessToken() });
      function next() { if (my !== run || a !== au) return; clear2(); playAt(list, i + 1, my); }
      function clear2() { timers.forEach(clearTimeout); timers = []; try { a.pause(); } catch (e) { /* schon weg */ } }
      a.addEventListener('loadedmetadata', function () {
        var d = a.duration;
        if (isFinite(d) && d > 0) { try { a.currentTime = Math.max(0, Math.min(d * 0.3, d - len() / 1000 - 1)); } catch (e) { /* ohne Springen: ab Anfang */ } }
      });
      a.addEventListener('playing', function () {
        if (started || my !== run || a !== au) return;
        started = true;
        if (paint) paint(i, list.length);
        fade(a, 0, 1, 900);
        later(function () { if (my === run && a === au) fade(a, 1, 0, FADE); }, len() - FADE);
        later(next, len());
      });
      a.addEventListener('error', next);
      var p = a.play();
      if (p && p.catch) p.catch(next);
      later(function () { if (!started) next(); }, 8000);   // lädt nicht: nächster Titel
    }
    function start(tracks, btnEl, paintFn) {
      stop(false);
      var list = tracks.slice(0, COUNT);
      if (!list.length) return;
      paint = paintFn; anchor = btnEl; since = Date.now();
      wasPlaying = Player.isPlayingNow();
      if (wasPlaying) Player.pauseNow();
      paintFn(0, list.length);
      var my = ++run;
      poll = setInterval(function () {
        if (!anchor || !anchor.isConnected) { stop(true); return; }
        if (Date.now() - since > 2500 && Player.isPlayingNow()) stop(false);   // du hast selbst die Wiedergabe gestartet
      }, 500);
      playAt(list, 0, my);
    }
    return { start: start, stop: stop, active: function () { return !!paint; } };
  })();

  function artistMenu(ctx) {
    var a = ctx.artist, ids = idsOf(ctx.tracks);
    openMenu({ title: a.Name, subtitle: t('artist'), cover: itemImg(a, 120), round: true }, [
      { icon: 'share', label: t('mShare'), run: function () { openShare({ url: linkFor(a.Id), title: a.Name, subtitle: t('artist'), cover: itemImg(a, 120), note: '' }); } },
      { hidden: !ids.length, icon: 'queue', label: t('mQueue'), run: function () { queueIds(ids); } },
      { hidden: !ids.length, icon: 'playlist_add', label: t('mAddToPlaylist'), run: function () { addToPlaylist(ids); } },
      { hidden: !ids.length || !ML.config().jamEnabled, icon: 'group', label: jamLabel(), run: function () { jamWith(ids); } },
      editEntry(a, function () { if (ctx.reload) ctx.reload(); })
    ]);
  }

  buildArtist = timed('buildArtist', 'musiclookapp.js', buildArtist);
  function buildArtist(host, ctx) {
    host.textContent = '';
    var a = ctx.artist;
    var hero = el('div', 'ml-hero ml-artist-hero');
    var bar = el('div', 'ml-hero-bar');
    bar.appendChild(iconBtn('back', t('back'), 'ml-hero-back', leaveDetail));
    hero.appendChild(bar);
    var pic = cover(itemImg(a, 600), 'ml-hero-cover ml-round');
    hero.appendChild(pic);
    var img = pic.querySelector('img');
    if (img) pageColor(img);

    var info = el('div', 'ml-hero-info');
    info.appendChild(el('div', 'ml-hero-kind', t('artist')));
    info.appendChild(el('h1', 'ml-hero-title', a.Name));
    var stats = [countText(ctx.tracks.length)];
    if (ctx.albums.length) stats.push(ctx.albums.length === 1 ? t('albumsCount1') : t('albumsCountN', ctx.albums.length));
    info.appendChild(el('div', 'ml-hero-stats', stats.join(' • ')));
    hero.appendChild(info);

    var actions = el('div', 'ml-actions');
    var left = el('div', 'ml-actions-left');
    var follow = btn('ml-pill ml-flat ml-follow');
    function paintFollow() {
      var on = !!(a.UserData && a.UserData.IsFavorite);
      follow.textContent = t(on ? 'following' : 'follow');
      follow.classList.toggle('ml-on', on);
      follow.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    follow.addEventListener('click', function () {
      if (follow.disabled) return;
      follow.disabled = true;
      var want = !(a.UserData && a.UserData.IsFavorite);
      setFollow(a, want).then(function () { toast(t(want ? 'followOn' : 'followOff', a.Name)); }, function () { toast(t('followFail')); }).then(function () { follow.disabled = false; paintFollow(); });
    });
    paintFollow();
    left.appendChild(follow);
    if (ctx.tracks.length && Cfg.get('previewButton')) {
      var pv = btn('ml-pill ml-flat ml-preview');
      pv.title = t('previewTip');
      function paintPv(i, n) {
        pv.textContent = '';
        pv.appendChild(icon(i == null ? 'play' : 'pause'));
        pv.appendChild(el('span', null, i == null ? t('previewBtn') : t('previewStop', i + 1, n)));
        pv.classList.toggle('ml-on', i != null);
      }
      paintPv(null);
      pv.addEventListener('click', function () {
        if (Preview.active()) { Preview.stop(true); return; }
        Preview.start(ctx.tracks, pv, paintPv);
      });
      left.appendChild(pv);
    }
    left.appendChild(iconBtn('share', t('share'), '', function () { openShare({ url: linkFor(a.Id), title: a.Name, subtitle: t('artist'), cover: itemImg(a, 120), note: '' }); }));
    left.appendChild(iconBtn('more_v', t('more'), '', function () { artistMenu(ctx); }));
    var right = el('div', 'ml-actions-right');
    var ash = iconBtn('shuffle', t('shuffle'), 'ml-shuffle-btn', function () {
      if (!ctx.tracks.length) return;
      if (Player.hasUi() && Player.contextId() === nid(a.Id)) Player.setShuffle(!Player.shuffleOn());
      else playIds(idsOf(ctx.tracks), 0, { shuffle: true, mark: nid(a.Id) });
    });
    ash.dataset.ctx = nid(a.Id);
    right.appendChild(ash);
    right.appendChild(iconBtn('play', t('play'), 'ml-play-btn', function () { if (ctx.tracks.length) playIds(idsOf(ctx.tracks), 0); }));
    actions.appendChild(left); actions.appendChild(right);
    hero.appendChild(actions);
    host.appendChild(hero);

    // Beliebte Titel
    var sec = el('section', 'ml-artist-section');
    sec.appendChild(el('h2', 'ml-shelf-title', t('popularSongs')));
    ctx.listEl = el('div', 'ml-tracks');
    sec.appendChild(ctx.listEl);
    var toggle = btn('ml-pill ml-flat ml-more');
    sec.appendChild(toggle);
    ctx.renderTracks = function () {
      ctx.listEl.textContent = '';
      var head2 = ctx.tracks.length ? tableHead(ctx) : null;
      if (head2) ctx.listEl.appendChild(head2);
      var upto = Math.min(ctx.tracks.length, ctx.expanded ? 50 : 5);
      for (var i = 0; i < upto; i++) ctx.listEl.appendChild(trackRow(ctx.tracks[i], i, ctx));
      toggle.hidden = ctx.tracks.length <= 5;
      toggle.textContent = ctx.expanded ? t('showLess') : t('showMore');
      markPlaying();
    };
    toggle.addEventListener('click', function () { ctx.expanded = !ctx.expanded; ctx.renderTracks(); });
    if (ctx.tracks.length) host.appendChild(sec);
    ctx.renderTracks();

    albumShelf(host, ctx.albums);
    similarArtistsShelf(host, a.Id);

    var bio = (a.Overview || '').trim();
    if (bio) {
      var about = el('section', 'ml-artist-section');
      about.appendChild(el('h2', 'ml-shelf-title', t('aboutArtist')));
      var para = el('p', 'ml-artist-bio', bio);
      about.appendChild(para);
      if (bio.length > 280) {
        para.classList.add('ml-clamp');
        var more = btn('ml-pill ml-flat ml-more', t('showMore'));
        more.addEventListener('click', function () {
          var open = para.classList.toggle('ml-clamp');
          more.textContent = open ? t('showMore') : t('showLess');
        });
        about.appendChild(more);
      }
      host.appendChild(about);
    }
    if (!ctx.tracks.length && !ctx.albums.length && !bio) host.appendChild(el('p', 'ml-muted ml-pad', t('nothingYet')));
  }
  /* ---------- Bibliothek: Sortierung und Ansicht (wie Spotify) ----------
     Ein Tipp auf "Zuletzt" oeffnet ein Menue: Sortieren nach (Zuletzt, Kuerzlich hinzugefuegt, Alphabetisch, Ersteller*in/Kuenstler*in)
     und Ansicht (kompakte Liste, Liste, Raster klein, Raster gross). "Zuletzt" heisst: was du zuletzt geoeffnet oder abgespielt hast
     (wird in deinem Konto auf dem Server gemerkt, damit es auf jedem Geraet gleich ist). */
  (function () {
    var extra = {
      de: {
        libSortAlpha: 'Alphabetisch', libSortAdded: 'Kürzlich hinzugefügt', libSortCreator: 'Ersteller*in', libSortArtist: 'Künstler*in', libSortBy: 'Sortieren nach',
        libViewLbl: 'Ansicht', libViewCompact: 'Kompakte Liste', libViewList: 'Liste', libViewGridS: 'Raster (klein)', libViewGridL: 'Raster (groß)'
      },
      en: {
        libSortAlpha: 'Alphabetical', libSortAdded: 'Recently added', libSortCreator: 'Creator', libSortArtist: 'Artist', libSortBy: 'Sort by',
        libViewLbl: 'View', libViewCompact: 'Compact list', libViewList: 'List', libViewGridS: 'Grid (small)', libViewGridL: 'Grid (large)'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
    ICONS.view_compact = 'M4 15h16v-2H4v2zm0 4h16v-2H4v2zm0-8h16V9H4v2zm0-6v2h16V5H4z';
    ICONS.view_list = 'M4 14h4v-4H4v4zm0 5h4v-4H4v4zM4 9h4V5H4v4zm5 5h12v-4H9v4zm0 5h12v-4H9v4zM9 5v4h12V5H9z';
    ICONS.view_grid_s = 'M4 11h5V5H4v6zm0 7h5v-6H4v6zm6 0h5v-6h-5v6zm6 0h5v-6h-5v6zm-6-7h5V5h-5v6zm6-6v6h5V5h-5z';
    ICONS.view_grid_l = 'M3 3v8h8V3H3zm6 6H5V5h4v4zm-6 4v8h8v-8H3zm6 6H5v-4h4v4zm4-16v8h8V3h-8zm6 6h-4V5h4v4zm-6 4v8h8v-8h-8zm6 6h-4v-4h4v4z';
  })();

  var Recent = (function () {
    var KEY = 'recent', MAX = 200;
    var ids = [], loadP = null, timer = null, dirty = false;
    function norm(id) {
      var s = String(id || '');
      if (/^album:/.test(s)) s = s.slice(6);
      s = nid(s);
      return ID_RE.test(s) ? s : '';
    }
    function load() {
      if (!loadP) loadP = Store.get(KEY, null).then(function (v) {
        var old = v && Array.isArray(v.ids) ? v.ids.filter(function (x) { return ID_RE.test(x); }) : [];
        var seen = {};
        ids = ids.concat(old).filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; }).slice(0, MAX);
        return ids;
      }, function () { return ids; });
      return loadP;
    }
    function save() {
      timer = null;
      if (!dirty || (Net && Net.offline())) return;
      dirty = false;
      Store.set(KEY, { v: 1, ids: ids.slice() }).then(null, function () { dirty = true; });
    }
    function note(id) {
      id = norm(id);
      if (!id || ids[0] === id) return;
      ids = [id].concat(ids.filter(function (x) { return x !== id; })).slice(0, MAX);
      dirty = true;
      clearTimeout(timer); timer = setTimeout(save, 2500);
      if (api.onChange) { try { api.onChange(); } catch (e) { /* nur Anzeige */ } }
    }
    window.addEventListener('pagehide', function () { if (dirty) { try { Store.beacon(KEY, { v: 1, ids: ids.slice() }); } catch (e) { /* Best Effort */ } } });
    var api = { load: load, note: note, onChange: null, order: function () { return ids.slice(); }, rank: function (id) { var i = ids.indexOf(nid(id)); return i < 0 ? 1e9 : i; } };
    return api;
  })();

  /* Eigene Reihenfolge der Bibliotheksliste (Playlists und gefolgte Kuenstler gemischt). Gemerkt wird nur die Liste der Kennungen, auf dem
     Server im Store (gilt auf jedem Geraet) und lokal als Kopie. Neues (neue Playlist, neu gefolgter Kuenstler) wird unten angehaengt.
     Beim allerersten Mal wird die gerade sichtbare Reihenfolge eingefroren, damit beim Umstieg nichts springt. */
  var LibOrder = (function () {
    var KEY = 'libOrder', LS = 'ml.liborder', MAX = 1500, ids = null, loading = null, ver = 0;
    function lsRead() { try { var v = JSON.parse(window.localStorage.getItem(LS) || 'null'); return Array.isArray(v) ? v : null; } catch (e) { return null; } }
    function lsWrite() { try { window.localStorage.setItem(LS, JSON.stringify(ids)); } catch (e) { /* nur ohne lokale Kopie */ } }
    function clean(v) { var seen = {}; return (v || []).filter(function (x) { x = nid(x); if (typeof x !== 'string' || !x || seen[x]) return false; seen[x] = 1; return true; }).map(nid).slice(0, MAX); }
    ids = lsRead() ? clean(lsRead()) : null;
    var api = { onChange: null };
    api.ver = function () { return ver; };
    api.load = function () {
      if (!loading) loading = Store.get(KEY, null).then(function (v) {
        if (Array.isArray(v)) { var c = clean(v); if (!ids || JSON.stringify(c) !== JSON.stringify(ids)) { ids = c; lsWrite(); ver++; } }
        return ids;
      }, function () { return ids; });
      return loading;
    };
    function save() { lsWrite(); return Store.set(KEY, ids).then(null, function () { /* naechstes Mal */ }); }
    // items: Eintraege mit .id, bereits in der Ausweichreihenfolge (fuer Unbekannte). persist: Neues anhaengen bzw. beim ersten Mal einfrieren und speichern.
    api.apply = function (items, persist) {
      function key(x) { return nid(x.id); }
      if (ids === null) {
        if (persist && items.length) { ids = items.map(key); ver++; save(); }
        return items.slice();
      }
      var pos = {};
      ids.forEach(function (id, i) { if (!(id in pos)) pos[id] = i; });
      var known = items.filter(function (x) { return key(x) in pos; }).sort(function (a, b) { return pos[key(a)] - pos[key(b)]; });
      var fresh = items.filter(function (x) { return !(key(x) in pos); });
      if (fresh.length && persist) { ids = clean(ids.concat(fresh.map(key))); ver++; save(); }
      return known.concat(fresh);
    };
    // Neue Reihenfolge der sichtbaren Eintraege; Unsichtbares (z. B. gerade nicht geladen) bleibt dahinter erhalten.
    api.set = function (visible, origin) {
      var vis = clean(visible), inVis = {};
      vis.forEach(function (x) { inVis[x] = 1; });
      ids = clean(vis.concat((ids || []).filter(function (x) { return !inVis[x]; })));
      ver++;
      save();
      if (api.onChange) api.onChange(origin);
    };
    return api;
  })();

  /* Zeilen per Ziehen verschieben (Maus: sofort, Finger: nach langem Druck bzw. am Griff) oder mit Alt + Pfeil hoch/runter.
     cfg (wird bei jedem Aufruf aktualisiert, die Ereignisse werden nur einmal angemeldet):
       rowSel    Auswahl der Zeilen (direkte Kinder der Liste)
       handleSel optional: nur dieser Griff startet das Ziehen (dann ohne langen Druck, auch mit dem Finger)
       pinned(r) optional: diese Zeile steht fest und nimmt nichts auf
       enabled() optional: Ziehen gerade erlaubt?
       done(rows, movedRow) wird nach dem Verschieben aufgerufen */
  function dragSort(list, cfg) {
    list.__cfg = cfg;
    if (list.__drag) return;
    list.__drag = true;
    var st = null, noClickUntil = 0, HOLD = 380;
    function C() { return list.__cfg; }
    function on() { return !C().enabled || C().enabled(); }
    function rows() { return ML.qsa(C().rowSel, list).filter(function (r) { return r.parentNode === list && !(C().pinned && C().pinned(r)); }); }
    function rowOf(target) { var r = target && target.closest ? target.closest(C().rowSel) : null; return r && r.parentNode === list && !(C().pinned && C().pinned(r)) ? r : null; }
    function mark(r, cls) { rows().forEach(function (x) { x.classList.remove('ml-drop-before', 'ml-drop-after'); }); if (r) r.classList.add(cls); }
    function finish() {
      if (!st) return;
      clearTimeout(st.timer);
      st.row.classList.remove('ml-dragging');
      if (st.live) { st.live.rows.forEach(function (r) { r.style.transform = ''; }); if (st.live.slot.parentNode) st.live.slot.parentNode.removeChild(st.live.slot); }
      mark(null);
      list.classList.remove('ml-sorting');
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onCancel, true);
      st = null;
    }
    function begin() { st.on = true; if (C().live) beginLive(); st.row.classList.add('ml-dragging'); list.classList.add('ml-sorting'); }
    // cfg.live: die gezogene Zeile folgt dem Zeiger, die anderen ruecken schon beiseite, und ein Rahmen zeigt den Platz, an dem sie landet
    function scrolled() { return scroller ? scroller.scrollTop : 0; }
    function beginLive() {
      var rs = rows(), slot = el('div', 'ml-drop-slot');
      st.live = { rows: rs, top: rs.map(function (r) { return r.offsetTop; }), h: rs.map(function (r) { return r.offsetHeight; }), from: rs.indexOf(st.row), to: rs.indexOf(st.row), y: st.y, sc: scrolled(), slot: slot };
      slot.style.height = st.row.offsetHeight + 'px';
      list.appendChild(slot);
      placeSlot();
    }
    function placeSlot() {
      var L = st.live, h = L.h[L.from];
      L.rows.forEach(function (r, i) {
        if (i !== L.from) r.style.transform = i > L.from && i <= L.to ? 'translateY(' + -h + 'px)' : i < L.from && i >= L.to ? 'translateY(' + h + 'px)' : '';
      });
      L.slot.style.top = (L.to > L.from ? L.top[L.to] + L.h[L.to] - h : L.top[L.to]) + 'px';
    }
    function moveLive(y) {
      var L = st.live, dy = y - L.y + scrolled() - L.sc, top = L.top[L.from] + dy, bottom = top + L.h[L.from], to = L.from;
      L.rows.forEach(function (r, i) {
        var mid = L.top[i] + L.h[i] / 2;
        if (i > L.from && bottom > mid) to = i;
        if (i < L.from && top < mid && i < to) to = i;
      });
      L.rows[L.from].style.transform = 'translateY(' + dy + 'px)';
      if (to !== L.to) { L.to = to; placeSlot(); }
      st.after = to > L.from;
      st.target = to === L.from ? null : L.rows[to];
    }
    function rowAt(x, y) { var r = rowOf(document.elementFromPoint(x, y)); return r && r !== st.row ? r : null; }
    function onMove(e) {
      if (!st || e.pointerId !== st.id) return;
      if (!st.on) {
        if (Math.abs(e.clientX - st.x) + Math.abs(e.clientY - st.y) < 6) return;
        if (st.touch) { finish(); return; }   // der Finger bewegt sich vor dem langen Druck: das ist normales Scrollen
        begin();
      }
      e.preventDefault();
      var r = st.live ? null : rowAt(e.clientX, e.clientY);
      if (st.live) moveLive(e.clientY);
      else if (r) {
        var b = r.getBoundingClientRect(), grid = /ml-lv-grid/.test(list.className);
        st.after = grid ? e.clientX > b.left + b.width / 2 : e.clientY > b.top + b.height / 2;
        st.target = r; mark(r, st.after ? 'ml-drop-after' : 'ml-drop-before');
      } else { st.target = null; mark(null); }
      var lb = list.getBoundingClientRect(), sc = list;
      if (!/auto|scroll/.test(getComputedStyle(list).overflowY)) { sc = scroller; lb = sc ? sc.getBoundingClientRect() : lb; }
      if (sc) { if (e.clientY < lb.top + 40) sc.scrollTop -= 16; else if (e.clientY > lb.bottom - 40) sc.scrollTop += 16; }
    }
    function onUp(e) {
      if (!st || e.pointerId !== st.id) return;
      var s0 = st, moved = false;
      if (s0.on) {
        noClickUntil = Date.now() + 400;
        if (s0.target) { list.insertBefore(s0.row, s0.after ? s0.target.nextSibling : s0.target); moved = true; }
      }
      finish();
      if (moved && C().done) C().done(rows(), s0.row);
    }
    function onCancel(e) { if (st && e.pointerId === st.id) finish(); }
    list.addEventListener('pointerdown', function (e) {
      if (!on() || e.button > 0 || e.isPrimary === false) return;
      var r = rowOf(e.target);
      if (!r) return;
      var handle = C().handleSel ? (e.target.closest ? e.target.closest(C().handleSel) : null) : null;
      if (C().handleSel && !handle) return;
      st = { row: r, x: e.clientX, y: e.clientY, id: e.pointerId, on: false, touch: !handle && (e.pointerType === 'touch' || e.pointerType === 'pen'), target: null, after: false, timer: 0 };
      if (st.touch) st.timer = setTimeout(function () { if (st && !st.on) begin(); }, HOLD);
      document.addEventListener('pointermove', onMove, true);
      document.addEventListener('pointerup', onUp, true);
      document.addEventListener('pointercancel', onCancel, true);
    });
    list.addEventListener('click', function (e) { if (Date.now() < noClickUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
    list.addEventListener('contextmenu', function (e) { if (st && st.touch) e.preventDefault(); });
    list.addEventListener('touchmove', function (e) { if (st && st.on) e.preventDefault(); }, { passive: false });
    list.addEventListener('keydown', function (e) {
      if (!on() || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      var r = rowOf(e.target);
      if (!r) return;
      var other = e.key === 'ArrowUp' ? r.previousElementSibling : r.nextElementSibling;
      if (!other || !other.matches || !other.matches(C().rowSel) || (C().pinned && C().pinned(other))) return;
      e.preventDefault();
      list.insertBefore(r, e.key === 'ArrowUp' ? other : other.nextSibling);
      r.focus();
      if (C().done) C().done(rows(), r);
    });
  }
  // Bibliotheksliste: done(ids) bekommt die neue Reihenfolge der Kennungen; nur aktiv, solange list.__sortable gesetzt ist ("Eigene Reihenfolge")
  function libDrag(list, done) {
    dragSort(list, {
      rowSel: '.ml-list-row[data-id]',
      pinned: function (r) { return r.dataset.id === 'liked'; },
      enabled: function () { return !!list.__sortable; },
      done: function (rows) { done(rows.map(function (r) { return r.dataset.id; })); }
    });
  }

  var LibCtl = (function () {
    var SORTS = { playlists: ['custom', 'recent', 'added', 'alpha', 'creator'], albums: ['recent', 'added', 'alpha', 'creator'], artists: ['recent', 'added', 'alpha'] };
    var VIEWS = [['compact', 'view_compact', 'libViewCompact'], ['list', 'view_list', 'libViewList'], ['grid-s', 'view_grid_s', 'libViewGridS'], ['grid-l', 'view_grid_l', 'libViewGridL']];
    function ls(k, v) { try { if (v == null) return window.localStorage.getItem(k); window.localStorage.setItem(k, v); } catch (e) { /* nur diese Sitzung */ } return null; }
    // Vorgabe fuer Playlists: "Eigene Reihenfolge". Eine frueher gewaehlte Sortierung A-Z / Hinzugefuegt / Ersteller bleibt; das alte "Zuletzt" war nur die Vorgabe.
    state.libSort = (function () {
      var v = ls('ml.libsort2');
      if (/^(custom|recent|added|alpha|creator)$/.test(v || '')) return v;
      var old = ls('ml.libsort');
      return /^(added|alpha|creator)$/.test(old || '') ? old : 'custom';
    })();
    state.libView = Cfg.get('libView');

    function sortFor(seg) { var ok = SORTS[seg] || SORTS.playlists; return ok.indexOf(state.libSort) >= 0 ? state.libSort : (seg === 'playlists' ? 'custom' : 'recent'); }
    function labelOf(seg, key) {
      if (key === 'custom') return t('libSortCustom');
      if (key === 'alpha') return t('libSortAlpha');
      if (key === 'added') return t('libSortAdded');
      if (key === 'creator') return seg === 'playlists' ? t('libSortCreator') : t('libSortArtist');
      return t('libSortRecent');
    }
    function viewIcon() { return (VIEWS.filter(function (v) { return v[0] === state.libView; })[0] || VIEWS[1])[1]; }
    function applyView(list) {
      VIEWS.forEach(function (v) { list.classList.remove('ml-lv-' + v[0]); });
      list.classList.add('ml-lv-' + state.libView);
    }
    function cmpName(a, b) { return String(a || '').localeCompare(String(b || ''), undefined, { sensitivity: 'base', numeric: true }); }
    // Playlists liegen komplett vor und werden hier sortiert.
    function sortPlaylists(pls, key) {
      var out = pls.slice();
      function nameOf(p) { return p.item.Name; }
      function added(p) { return String(p.item.DateCreated || ''); }
      if (key === 'alpha') out.sort(function (x, y) { return cmpName(nameOf(x), nameOf(y)); });
      else if (key === 'added') out.sort(function (x, y) { return added(x) < added(y) ? 1 : added(x) > added(y) ? -1 : cmpName(nameOf(x), nameOf(y)); });
      else if (key === 'creator') out.sort(function (x, y) { return cmpName(x.info.ownerName, y.info.ownerName) || cmpName(nameOf(x), nameOf(y)); });
      else out.sort(function (x, y) {
        var rx = Recent.rank(x.id), ry = Recent.rank(y.id);
        if (rx !== ry) return rx - ry;
        return added(x) < added(y) ? 1 : added(x) > added(y) ? -1 : cmpName(nameOf(x), nameOf(y));
      });
      return out;
    }
    // Parameter fuer Alben und Kuenstler (der Server sortiert und liefert seitenweise)
    function serverSort(seg, key) {
      if (key === 'alpha') return { SortBy: 'SortName', SortOrder: 'Ascending' };
      if (key === 'creator' && seg === 'albums') return { SortBy: 'AlbumArtist,SortName', SortOrder: 'Ascending' };
      return { SortBy: 'DateCreated', SortOrder: 'Descending' };   // "added" und der Rest hinter den zuletzt geoeffneten
    }

    var pop = null;
    function closePop() {
      if (!pop) return;
      document.removeEventListener('pointerdown', pop.out, true);
      document.removeEventListener('keydown', pop.key, true);
      window.removeEventListener('resize', closePop);
      if (pop.el.parentNode) pop.el.parentNode.removeChild(pop.el);
      pop.anchor.setAttribute('aria-expanded', 'false');
      pop = null;
    }
    function openPop(anchor, seg, changed) {
      closePop();
      var box = el('div', 'ml-pop');
      box.setAttribute('role', 'menu');
      function build() {
        box.textContent = '';
        box.appendChild(el('div', 'ml-pop-h', t('libSortBy')));
        (SORTS[seg] || SORTS.playlists).forEach(function (k) {
          var b = btn('ml-pop-item' + (sortFor(seg) === k ? ' ml-on' : ''));
          b.setAttribute('role', 'menuitemradio');
          b.setAttribute('aria-checked', sortFor(seg) === k ? 'true' : 'false');
          b.dataset.sort = k;
          b.appendChild(el('span', 'ml-pop-lbl', labelOf(seg, k)));
          if (sortFor(seg) === k) b.appendChild(icon('check'));
          b.addEventListener('click', function () { state.libSort = k; ls('ml.libsort2', k); closePop(); changed(); });
          box.appendChild(b);
          if (k === 'custom' && sortFor(seg) === 'custom') box.appendChild(el('div', 'ml-pop-note', t('libDragHint')));
        });
        box.appendChild(el('div', 'ml-pop-sep'));
        box.appendChild(el('div', 'ml-pop-h', t('libViewLbl')));
        var views = el('div', 'ml-pop-views');
        VIEWS.forEach(function (v) {
          var b = btn('ml-pop-vbtn' + (state.libView === v[0] ? ' ml-on' : ''));
          b.setAttribute('aria-label', t(v[2])); b.title = t(v[2]);
          b.setAttribute('aria-pressed', state.libView === v[0] ? 'true' : 'false');
          b.dataset.view = v[0];
          b.appendChild(icon(v[1]));
          b.addEventListener('click', function () { state.libView = v[0]; Cfg.set('libView', v[0]); build(); changed(true); });
          views.appendChild(b);
        });
        box.appendChild(views);
      }
      build();
      document.body.appendChild(box);
      var r = anchor.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
      var left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w));
      var top = r.bottom + 6;
      if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      box.style.left = left + 'px'; box.style.top = top + 'px';
      anchor.setAttribute('aria-expanded', 'true');
      pop = {
        el: box, anchor: anchor,
        out: function (e) { if (!box.contains(e.target) && !anchor.contains(e.target)) closePop(); },
        key: function (e) { if (e.key === 'Escape') { e.stopPropagation(); closePop(); anchor.focus(); } }
      };
      document.addEventListener('pointerdown', pop.out, true);
      document.addEventListener('keydown', pop.key, true);
      window.addEventListener('resize', closePop);
      var first = box.querySelector('.ml-pop-item'); if (first) first.focus();
    }

    // Zeile mit dem Knopf "Zuletzt ≡". getSeg(): aktueller Reiter (playlists, albums, artists); onChange(viewOnly): Liste neu aufbauen.
    function controls(getSeg, onChange) {
      var row = el('div', 'ml-libctl');
      var b = btn('ml-libctl-btn');
      b.setAttribute('aria-haspopup', 'true'); b.setAttribute('aria-expanded', 'false');
      b.title = t('libSortHint');
      function refresh() {
        var seg = getSeg();
        b.textContent = '';
        b.appendChild(el('span', 'ml-libctl-lbl', labelOf(seg, sortFor(seg))));
        b.appendChild(icon(viewIcon()));
      }
      b.addEventListener('click', function () {
        if (pop && pop.anchor === b) { closePop(); return; }
        openPop(b, getSeg(), function () { refresh(); onChange(); });
      });
      row.appendChild(b);
      refresh();
      row.refresh = refresh;
      return row;
    }
    return { sortFor: sortFor, applyView: applyView, sortPlaylists: sortPlaylists, serverSort: serverSort, controls: controls, close: closePop };
  })();
  /* ---------- Spotify-Import: Oberflaeche ---------- */
  (function () {
    var extra = {
      de: {
        spMenu: 'Von Spotify importieren', spTitle: 'Von Spotify importieren',
        spIntro: 'Füge den Playlist-Link von Spotify ein (in Spotify: Teilen → Link kopieren). Damit kommen Name, Beschreibung, Cover und die ersten 100 Titel. Hat die Playlist mehr Titel: in Spotify alle Titel markieren (Strg+A), kopieren (Strg+C) und hier einfügen, oder eine Datei laden (Spotify-Datenexport als JSON, CSV z. B. von Exportify, oder eine M3U-Datei). Auch eine einfache Liste („Titel – Künstler“, eine Zeile pro Titel) geht. Was du nicht hast, wird als „nicht verfügbar“ markiert.',
        spPh: 'https://open.spotify.com/playlist/…', spCsv: 'Datei laden', spNext: 'Weiter',
        spReading: 'Spotify-Playlist wird gelesen …', spMatching: 'Titel werden abgeglichen …',
        spFailLink: 'Die Spotify-Seite konnte nicht gelesen werden ({0}). Füge stattdessen die Titel ein oder lade eine Datei.',
        spFailParse: 'In der Spotify-Seite wurden keine Titel gefunden. Füge stattdessen die Titel ein oder lade eine Datei.',
        spOnlyLinks: 'Einzelne Titel-Links kann ich nicht auflösen. Füge den Playlist-Link oder die Titel mit Namen ein.',
        spNothing: 'Es wurden keine Titel erkannt.', spLibFail: 'Die Bibliothek konnte nicht gelesen werden. Prüfe die Verbindung und versuche es noch einmal.',
        spFound: '{0} von {1} Titeln in deiner Bibliothek gefunden', spCover: 'Cover von Spotify übernehmen',
        spSure: 'gefunden', spMaybe: 'ähnlich', spNone: 'nicht verfügbar', spDup: 'doppelt', spFoundAs: 'Gefunden als: {0}',
        spCreate: 'Playlist erstellen ({0})', spTable: 'Tabelle (CSV)', spCreated: 'Playlist „{0}“ mit {1} Titeln erstellt',
        spCreateFail: 'Die Playlist konnte nicht erstellt werden. Prüfe die Verbindung und versuche es noch einmal.', spCoverFail: 'Das Cover konnte nicht übernommen werden. Du kannst es in der Playlist selbst wählen.',
        spDescFail: 'Die Beschreibung konnte nicht gespeichert werden. Du kannst sie in der Playlist selbst eintragen.',
        spOffline: 'Der Import braucht eine Verbindung zum Server.', spBack: 'Zurück', spFile: 'Datei konnte nicht gelesen werden.',
        spSearching: 'Fehlende Titel werden gesucht …',
        spResolving: 'Titel werden bei Spotify gelesen … {0} von {1}', spResolveFail: '{0} Titel konnten bei Spotify nicht gelesen werden.',
        spResolveAbort: 'Spotify liefert die Titel nicht aus ({0}). Lade stattdessen eine Datei (Spotify-Datenexport oder CSV).',
        spPickPl: 'Welche Playlist aus der Datei?', spPickSub: '{0} Titel',
        spCut: 'Spotify zeigt über den Link nur die ersten 100 Titel. Ergänze die übrigen, damit die Playlist vollständig wird.',
        spCutN: 'Spotify zeigt über den Link nur 100 von {0} Titeln. Ergänze die übrigen, damit die Playlist vollständig wird.',
        spMore: 'Weitere Titel ergänzen', spMoreIntro: 'Füge die Titel-Links ein (in Spotify alle Titel markieren mit Strg+A, kopieren mit Strg+C) oder lade eine Datei (Spotify-Datenexport als JSON, CSV). Schon vorhandene Titel werden nicht doppelt aufgenommen.',
        spMoreAdded: '{0} weitere Titel ergänzt', spMoreNone: 'Es gab keine neuen Titel.',
        spSecTitle: 'Spotify-Abgleich', spSecMiss: 'Fehlend: {0}', spSecAll: 'Alle Titel vorhanden', spSecCount: '{0} von {1} Titeln in deiner Bibliothek',
        spSecNote: 'Titel aus Spotify, die (noch) nicht in deiner Bibliothek sind. Kommen sie dazu, kannst du die Playlist aktualisieren.',
        spUpd: 'Jetzt aktualisieren', spChecking: 'Bibliothek wird geprüft …', spUpdTitle: 'Neue Treffer', spUpdFound: '{0} neue Treffer in deiner Bibliothek',
        spUpdAdd: 'Hinzufügen ({0})', spUpdDone: '{0} neue Titel zur Playlist hinzugefügt', spUpdNone: 'Nichts Neues. Fehlend: {0}.',
        spUpdNoneAll: 'Nichts Neues, die Playlist ist vollständig.', spUpdFail: 'Die Playlist konnte nicht aktualisiert werden. Prüfe die Verbindung und versuche es noch einmal.', spFromSpotify: '{0} neue Titel aus Spotify',
        spAuto: 'Automatisch aktualisieren', spAutoNote: 'Beim Öffnen von Music Look wird höchstens einmal täglich geprüft, ob fehlende Titel inzwischen da sind. Sichere Treffer kommen dann von selbst in die Playlist.',
        spAutoAdded: '„{1}“: {0} neue Titel hinzugefügt', spLast: 'Zuletzt geprüft: {0}', spNever: 'noch nie',
        spLink: 'Verknüpfen', spLinkTitle: 'Titel verknüpfen', spLinkIntro: 'Suche den passenden Titel in deiner Bibliothek. Die Verknüpfung wird gemerkt und gilt für alle deine Playlists.',
        spLinkFor: 'Spotify: {0}', spLinkDone: 'Verknüpft: {0}', spLinkFail: 'Die Verknüpfung konnte nicht gespeichert werden. Prüfe die Verbindung und versuche es noch einmal.', spLinkAdded: 'Verknüpft und zur Playlist hinzugefügt',
        spLinkMine: 'Verknüpft', spUnlink: 'Verknüpfung lösen',
        spRemoveOpt: 'Nicht mehr bei Spotify: {0} Titel aus der Playlist entfernen', spOrderOpt: 'Reihenfolge wie bei Spotify herstellen',
        spApply: 'Übernehmen', spRemoved: '{0} Titel entfernt', spReordered: 'Reihenfolge angepasst', spOrdering: 'Reihenfolge wird angepasst … {0} von {1}',
        spOptTitle: 'Weitere Änderungen', spRemoveNote: 'Diese Titel gibt es bei Spotify nicht mehr (die Titel selbst bleiben in deiner Bibliothek):'
      },
      en: {
        spMenu: 'Import from Spotify', spTitle: 'Import from Spotify',
        spIntro: 'Paste the playlist link from Spotify (in Spotify: Share → Copy link). It brings the name, description, cover and the first 100 tracks. If the playlist is longer: select all tracks in Spotify (Ctrl+A), copy (Ctrl+C) and paste them here, or load a file (Spotify data export as JSON, a CSV e.g. from Exportify, or an M3U file). A plain list (“Title – Artist”, one line per track) works too. Tracks you do not have are marked “not available”.',
        spPh: 'https://open.spotify.com/playlist/…', spCsv: 'Load file', spNext: 'Next',
        spReading: 'Reading the Spotify playlist …', spMatching: 'Matching tracks …',
        spFailLink: 'The Spotify page could not be read ({0}). Paste the tracks instead or load a file.',
        spFailParse: 'No tracks were found in the Spotify page. Paste the tracks instead or load a file.',
        spOnlyLinks: 'I cannot resolve single track links. Paste the playlist link or the tracks with their names.',
        spNothing: 'No tracks were recognised.', spLibFail: 'The library could not be read. Check the connection and try again.',
        spFound: '{0} of {1} tracks found in your library', spCover: 'Use the Spotify cover',
        spSure: 'found', spMaybe: 'similar', spNone: 'not available', spDup: 'duplicate', spFoundAs: 'Found as: {0}',
        spCreate: 'Create playlist ({0})', spTable: 'Table (CSV)', spCreated: 'Playlist “{0}” created with {1} tracks',
        spCreateFail: 'The playlist could not be created. Check the connection and try again.', spCoverFail: 'The cover could not be applied. You can choose it in the playlist.',
        spDescFail: 'The description could not be saved. You can enter it in the playlist.',
        spOffline: 'The import needs a connection to the server.', spBack: 'Back', spFile: 'The file could not be read.',
        spSearching: 'Searching for missing tracks …',
        spResolving: 'Reading tracks from Spotify … {0} of {1}', spResolveFail: '{0} tracks could not be read from Spotify.',
        spResolveAbort: 'Spotify does not deliver the tracks ({0}). Load a file instead (Spotify data export or CSV).',
        spPickPl: 'Which playlist from the file?', spPickSub: '{0} tracks',
        spCut: 'Spotify shows only the first 100 tracks through the link. Add the rest to make the playlist complete.',
        spCutN: 'Spotify shows only 100 of {0} tracks through the link. Add the rest to make the playlist complete.',
        spMore: 'Add more tracks', spMoreIntro: 'Paste the track links (in Spotify select all tracks with Ctrl+A, copy with Ctrl+C) or load a file (Spotify data export as JSON, CSV). Tracks that are already there are not added twice.',
        spMoreAdded: '{0} more tracks added', spMoreNone: 'There were no new tracks.',
        spSecTitle: 'Spotify sync', spSecMiss: 'Missing: {0}', spSecAll: 'All tracks available', spSecCount: '{0} of {1} tracks in your library',
        spSecNote: 'Tracks from Spotify that are not (yet) in your library. Once they are, you can update the playlist.',
        spUpd: 'Update now', spChecking: 'Checking the library …', spUpdTitle: 'New matches', spUpdFound: '{0} new matches in your library',
        spUpdAdd: 'Add ({0})', spUpdDone: '{0} new tracks added to the playlist', spUpdNone: 'Nothing new. Missing: {0}.',
        spUpdNoneAll: 'Nothing new, the playlist is complete.', spUpdFail: 'The playlist could not be updated. Check the connection and try again.', spFromSpotify: '{0} new tracks from Spotify',
        spAuto: 'Update automatically', spAutoNote: 'When Music Look is opened, it checks at most once a day whether missing tracks have arrived. Sure matches are added to the playlist by themselves.',
        spAutoAdded: '“{1}”: {0} new tracks added', spLast: 'Last checked: {0}', spNever: 'never',
        spLink: 'Link', spLinkTitle: 'Link track', spLinkIntro: 'Search for the matching track in your library. The link is remembered and applies to all your playlists.',
        spLinkFor: 'Spotify: {0}', spLinkDone: 'Linked: {0}', spLinkFail: 'The link could not be saved. Check the connection and try again.', spLinkAdded: 'Linked and added to the playlist',
        spLinkMine: 'Linked', spUnlink: 'Remove link',
        spRemoveOpt: 'No longer on Spotify: remove {0} tracks from the playlist', spOrderOpt: 'Restore the Spotify order',
        spApply: 'Apply', spRemoved: '{0} tracks removed', spReordered: 'Order adjusted', spOrdering: 'Adjusting the order … {0} of {1}',
        spOptTitle: 'More changes', spRemoveNote: 'These tracks are gone from Spotify (the tracks themselves stay in your library):'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  /* ---------- Gemerkte Quelle einer importierten Playlist (liegt auf dem Server, damit sie auf jedem Geraet gilt) ---------- */
  var SP_MISS = 'ml.spmiss.';   // aeltere Versionen: nur die fehlenden Titel, nur auf diesem Geraet
  function spLoadMissing(pid) {
    try { var r = JSON.parse(window.localStorage.getItem(SP_MISS + nid(pid)) || '[]'); return Array.isArray(r) ? r : []; } catch (e) { return []; }
  }
  function spSrcSave(pid, doc) { return postText('MusicLook/Spotify/Source/' + nid(pid), JSON.stringify(doc)); }
  function spStatus(e) { return e && (e.status || (e.response && e.response.status)); }
  function spLegacyDoc(pid) {
    var list = spLoadMissing(pid);
    if (!list.length) return null;
    var doc = { v: 1, sp: '', name: '', auto: false, at: 0, partial: true, tracks: list.map(function (m) { return { t: m.t || '', a: m.a || '', id: '' }; }) };
    spSrcSave(pid, doc).then(function () { try { window.localStorage.removeItem(SP_MISS + nid(pid)); } catch (e) { /* bleibt */ } }, function () { /* naechstes Mal */ });
    return doc;
  }
  function spLoadDoc(pid) {
    return call('GET', 'MusicLook/Spotify/Source/' + nid(pid)).then(function (r) {
      return r && Array.isArray(r.tracks) ? r : spLegacyDoc(pid);
    }, function (e) { return spStatus(e) === 404 ? spLegacyDoc(pid) : null; });
  }
  function spToSrc(d) { return { title: d.t || '', artist: d.a || '', album: d.al || '', dur: d.d || 0, uri: d.u || '' }; }
  function spFromSrc(s) {
    var o = { t: s.title, a: s.artist || '', id: '' };
    if (s.album) o.al = s.album;
    if (s.dur) o.d = Math.round(s.dur);
    if (s.uri) o.u = s.uri;
    return o;
  }
  function spIsMissing(d) { return !d.id && !d.x; }
  // Steht ein Titel in der Quelle als vorhanden, liegt aber nicht mehr in der Playlist (von Hand entfernt, z. B. falsche Aufnahme), gilt er wieder als
  // fehlend. Die entfernte Datei wird gemerkt (d.no) und beim Abgleich nicht erneut vorgeschlagen. ids: Titel der Playlist (null = unbekannt, nichts tun)
  function spReconcile(doc, ids) {
    if (!doc || !ids) return doc;
    var cur = {};
    ids.forEach(function (id) { cur[nid(id)] = 1; });
    doc.tracks.forEach(function (d) {
      if (!d.id || d.x || cur[nid(d.id)]) return;
      d.no = (d.no || []).concat(nid(d.id)).slice(-5);
      d.id = '';
    });
    return doc;
  }
  function spLoadDocNow(pid) {
    return Promise.all([spLoadDoc(pid), spPlaylistIds(pid).then(null, function () { return null; })]).then(function (r) { return spReconcile(r[0], r[1]); });
  }

  // Playlist-Link bei Spotify lesen -> { name, description, cover, tracks, total } oder null
  function spReadLink(spId) {
    return call('GET', 'MusicLook/Spotify/Playlist', { id: spId }).then(function (r) {
      var pl = SPCore.parseSpotify(r);
      if (!pl || !pl.tracks.length) return null;
      pl.total = SPCore.totalHint(r);
      return pl;
    });
  }
  function spLibrary(force) {
    return Taste.load(force).then(function (ix) { return { items: ix.recs.map(function (r) { return r.it; }), capped: ix.N >= 5990 }; });
  }
  // Titel, die bei der Bibliothek-Suche (sehr grosse Bibliotheken) nicht im Index stehen, einzeln nachsuchen
  function spSearchMissing(res, alive) {
    var miss = [];
    res.forEach(function (m, i) { if (!m.hit && miss.length < 200) miss.push(i); });
    if (!miss.length) return Promise.resolve();
    var k = 0;
    function worker() {
      if (k >= miss.length || !alive()) return Promise.resolve();
      var i = miss[k++], tr = res[i].src;
      return itemsOf({ SearchTerm: SPCore.coreTitle(tr.title) || tr.title, NoAlias: true, IncludeItemTypes: 'Audio', Recursive: true, Limit: 15 }).then(function (items) {
        var m = SPCore.matchOne(SPCore.buildLib(items), tr);
        if (m.hit) res[i] = m;
      }, function () { /* naechster */ }).then(worker);
    }
    return Promise.all([worker(), worker(), worker(), worker()]);
  }
  /* ---------- Manuelle Verknuepfungen (gelten fuer alle Playlists des Benutzers) ---------- */
  var spLinksMem = null;
  function spLinkKey(src) { return SPCore.uriId(src.uri) || SPCore.keyOf(src); }
  function spLinks() { return Store.get('links', {}).then(function (m) { spLinksMem = m && typeof m === 'object' && !Array.isArray(m) ? m : {}; return spLinksMem; }); }
  function spLinkSave(src, itemId) {
    var key = spLinkKey(src);
    return Store.update('links', {}, function (m) {
      m = m && typeof m === 'object' && !Array.isArray(m) ? m : {};
      if (itemId) m[key] = nid(itemId); else delete m[key];
      var keys = Object.keys(m);
      if (keys.length > 3000) keys.slice(0, keys.length - 3000).forEach(function (k) { delete m[k]; });   // aelteste zuerst
      return m;
    }).then(function (m) { spLinksMem = m; return m; });
  }
  // Titel in der Musikbibliothek suchen und waehlen. onPick(item) wird mit dem gewaehlten Jellyfin-Titel aufgerufen.
  function spPickSheet(src, onPick) {
    var ui = makeSheet({ cls: 'ml-tall ml-sp', title: t('spLinkTitle') });
    sheetTitle(ui, t('spLinkTitle'), t('spLinkFor', src.title + (src.artist ? ' – ' + src.artist : '')));
    ui.sheet.appendChild(el('div', 'ml-sheet-note', t('spLinkIntro')));
    var input = el('input', 'ml-field ml-search-field');
    input.type = 'search'; input.placeholder = t('searchSongsPh'); input.setAttribute('autocomplete', 'off');
    input.value = src.title || '';
    ui.sheet.appendChild(input);
    var list = el('div', 'ml-sheet-list');
    ui.sheet.appendChild(list);
    var seq = 0;
    function show(items) {
      list.textContent = '';
      items.forEach(function (it) {
        var row = btn('ml-list-row');
        row.appendChild(cover(itemImg(it, 96), 'ml-row-cover'));
        var txt = el('div', 'ml-row-text');
        txt.appendChild(el('div', 'ml-row-title', it.Name));
        txt.appendChild(el('div', 'ml-row-sub', firstArtist(it) + (it.Album ? ' · ' + it.Album : '')));
        row.appendChild(txt);
        row.addEventListener('click', function () { ui.close(); onPick(it); });
        list.appendChild(row);
      });
      if (!items.length) list.appendChild(el('div', 'ml-sheet-note', t('nothingYet')));
    }
    function run() {
      var q = input.value.trim(), my = ++seq;
      if (!q) { show([]); return; }
      var params = { SearchTerm: q, Limit: 40, IncludeItemTypes: 'Audio', Recursive: true };
      loadLibraries().then(function (libs) { return chipLibIds(libs, 'music'); }, function () { return null; }).then(function (ids) {
        return ids && ids.length ? perLibrary(ids, params, null, params.Limit) : itemsOf(params);
      }).then(function (items) { if (my === seq) show(items); }, function () {
        if (my === seq) { list.textContent = ''; list.appendChild(el('div', 'ml-sheet-note', t('loadFailed'))); }
      });
    }
    input.addEventListener('input', debounce(run, 300));
    run();
    setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }, 200);
  }
  // Fehlenden Titel einer importierten Playlist von Hand verknuepfen: merken (fuer alle Playlists), in die Playlist legen, Quelle speichern
  function spLinkTrack(pid, doc, d, item, done) {
    spLinkSave(spToSrc(d), item.Id).then(function () {
      d.id = item.Id; delete d.x;
      return spPlaylistIds(pid).then(function (ids) {
        var job = ids.indexOf(nid(item.Id)) >= 0 ? Promise.resolve() : addToPlaylistIds(pid, [item.Id]).then(function () { return spPlace(pid, doc, [item.Id]); });
        return job.then(function () { return spSrcSave(pid, doc); });
      });
    }).then(function () {
      invalidatePlaylists(pid);
      toast(t('spLinkAdded'));
      if (done) done();
    }, function () { toast(t('spLinkFail')); });
  }
  // Eintraege einer Playlist in Reihenfolge: [{ id (Titel), eid (Eintrag in der Playlist) }]
  function spPlaylistEntries(pid) {
    var out = [], PAGE = 1500;
    function page(start) {
      return call('GET', 'Playlists/' + pid + '/Items', { UserId: uid(), StartIndex: start, Limit: PAGE, Fields: '', EnableImages: false, EnableUserData: false }).then(function (r) {
        var items = (r && r.Items) || [];
        items.forEach(function (x) { out.push({ id: nid(x.Id), eid: x.PlaylistItemId }); });
        return items.length >= PAGE && start < 20000 ? page(start + PAGE) : out;
      });
    }
    return page(0);
  }
  // Jellyfin-Ids der Quell-Titel in der Reihenfolge, die Spotify jetzt hat (nur Titel, die in der Playlist sein sollen)
  function spOrderTarget(doc, linked) {
    var out = [], seen = {};
    (linked || []).forEach(function (l) {
      for (var i = 0; i < doc.tracks.length; i++) {
        var d = doc.tracks[i];
        if (!d.id || d.x || seen[nid(d.id)]) continue;
        if (SPCore.sameTrack(l, spToSrc(d))) { seen[nid(d.id)] = 1; out.push(nid(d.id)); break; }
      }
    });
    return out;
  }
  // Verschiebungen, mit denen die Playlist die Reihenfolge target bekommt; fremde Titel rutschen ans Ende
  function spOrderPlan(entries, target) {
    var cur = entries.map(function (e) { return { id: e.id, eid: e.eid }; }), have = {}, moves = [];
    cur.forEach(function (e) { have[e.id] = 1; });
    var T = target.filter(function (id) { return have[id]; });
    for (var i = 0; i < T.length; i++) {
      if (cur[i] && cur[i].id === T[i]) continue;
      var j = -1;
      for (var k = i + 1; k < cur.length; k++) if (cur[k].id === T[i]) { j = k; break; }
      if (j < 0) continue;
      moves.push({ eid: cur[j].eid, to: i });
      cur.splice(i, 0, cur.splice(j, 1)[0]);
    }
    return moves;
  }
  function spPlaylistIds(pid) {
    var out = [], PAGE = 1500;
    function page(start) {
      return call('GET', 'Playlists/' + pid + '/Items', { UserId: uid(), StartIndex: start, Limit: PAGE, Fields: '', EnableImages: false, EnableUserData: false }).then(function (r) {
        var items = (r && r.Items) || [];
        items.forEach(function (x) { out.push(nid(x.Id)); });
        return items.length >= PAGE && start < 20000 ? page(start + PAGE) : out;
      });
    }
    return page(0);
  }

  // Neu hinzugefuegte Titel (stehen am Ende der Playlist) hinter ihren Vorgaenger laut Quelle setzen; alle anderen Titel bleiben, wo sie sind.
  function spPlace(pid, doc, newIds) {
    var add = {}, order = [];
    newIds.forEach(function (id) { add[nid(id)] = 1; });
    doc.tracks.forEach(function (d) { if (d.id && !d.x) order.push(nid(d.id)); });
    return spPlaylistEntries(pid).then(function (cur) {
      var moves = [];
      order.forEach(function (id, k) {
        if (!add[id]) return;
        var from = -1, pre = -1, q, j;
        for (j = cur.length - 1; j >= 0 && from < 0; j--) if (cur[j].id === id) from = j;
        if (from < 0) return;
        for (q = k - 1; q >= 0 && pre < 0; q--) for (j = 0; j < cur.length; j++) if (j !== from && cur[j].id === order[q]) { pre = j; break; }
        var to = pre < 0 ? 0 : pre + 1;
        if (to === from) return;
        moves.push({ eid: cur[from].eid, to: to });
        cur.splice(to, 0, cur.splice(from, 1)[0]);
      });
      return moves.reduce(function (p, mv) { return p.then(function () { return call('POST', 'Playlists/' + pid + '/Items/' + mv.eid + '/Move/' + mv.to); }); }, Promise.resolve());
    }).catch(function () { /* Titel ist drin, nur der Platz stimmt nicht */ });
  }

  /* Pruefen: neue Quell-Titel zusammenfuehren, fehlende Titel mit der (aktuellen) Bibliothek abgleichen.
     Ist die Spotify-Liste vollstaendig lesbar (hoechstens 100 Titel), werden zusaetzlich Titel erkannt, die es bei Spotify nicht mehr gibt,
     und die Reihenfolge verglichen. opts: { force (Bibliothek neu laden), extra (zusaetzliche Titel), alive, auto (nur Treffer suchen) }
     -> { doc, found: [{ i, m, have }], fresh, removed: [Index in doc.tracks], linked (nur wenn vollstaendig), moves (Anzahl Verschiebungen) } */
  spCheck = timed('spCheck', 'musiclookapp.js', spCheck);
  function spCheck(pid, opts) {
    opts = opts || {};
    var alive = opts.alive || function () { return true; };
    return spLoadDocNow(pid).then(function (doc) {
      if (!doc) throw new Error('no source');
      var link = doc.sp ? spReadLink(doc.sp).then(function (p) { return p || null; }, function () { return null; }) : Promise.resolve(null);
      return Promise.all([link, spLinks().then(null, function () { return {}; })]).then(function (lr) {
        var pl = lr[0], links = lr[1], linked = pl ? pl.tracks : [];
        var complete = !!pl && linked.length > 0 && (pl.total ? pl.total <= linked.length : linked.length < 100);
        var incoming = SPCore.mergeTracks(opts.extra || [], linked);
        var base = doc.tracks.map(spToSrc);
        var merged = SPCore.mergeTracks(base, incoming);
        var fresh = merged.length - base.length;
        merged.slice(base.length).forEach(function (s) { doc.tracks.push(spFromSrc(s)); });
        if (doc.tracks.length > 5000) doc.tracks.length = 5000;
        var removed = [];
        if (complete && !opts.auto) base.forEach(function (s, i) { if (!linked.some(function (l) { return SPCore.sameTrack(l, s); })) removed.push(i); });
        var gone = {};
        removed.forEach(function (i) { gone[i] = 1; });
        var idx = [], src = [];
        doc.tracks.forEach(function (d, i) { if (spIsMissing(d) && !gone[i]) { idx.push(i); src.push(spToSrc(d)); } });
        var out = { doc: doc, found: [], fresh: fresh, removed: removed, linked: complete && !opts.auto ? linked : null, moves: 0 };
        var needEntries = !!out.linked;
        if (!src.length && !needEntries) return out;
        return Promise.all([src.length ? spLibrary(!!opts.force) : Promise.resolve(null), spPlaylistEntries(pid)]).then(function (r) {
          if (!alive()) return out;
          var lib = r[0], entries = r[1], cur = {}, taken = {};
          entries.forEach(function (x) { cur[x.id] = 1; });
          doc.tracks.forEach(function (d) { if (d.id) taken[nid(d.id)] = 1; });
          if (out.linked) out.moves = spOrderPlan(entries, spOrderTarget(doc, out.linked)).length;
          if (!lib) return out;
          var no = {};
          doc.tracks.forEach(function (d) { (d.no || []).forEach(function (id) { no[id] = 1; }); });
          var res = SPCore.matchAll(src, SPCore.buildLib(lib.items.filter(function (it) { return !no[nid(it.Id)]; })), links);
          var more = lib.capped ? spSearchMissing(res, alive) : Promise.resolve();
          return more.then(function () {
            res.forEach(function (m, k) {
              if (!m.hit || m.dup || taken[nid(m.hit.Id)] || no[nid(m.hit.Id)]) return;
              taken[nid(m.hit.Id)] = 1;
              out.found.push({ i: idx[k], m: m, have: !!cur[nid(m.hit.Id)] });
            });
            return out;
          });
        });
      });
    });
  }
  // Treffer uebernehmen (zur Playlist hinzufuegen), abgewaehlte als "ignoriert" merken, Quelle speichern. -> { added, removed, moved }
  // extra (optional): { removeIdx: [Index in doc.tracks], linked: Spotify-Liste fuer die Reihenfolge, onProgress(n, total) } -> { added, removed, moved }
  function spApply(pid, doc, chosen, ignored, extra) {
    var ids = [], stat = { removed: 0, moved: 0 };
    chosen.forEach(function (f) {
      doc.tracks[f.i].id = f.m.hit.Id;
      if (!f.have) ids.push(f.m.hit.Id);
    });
    (ignored || []).forEach(function (i) { doc.tracks[i].x = 1; });
    doc.at = Date.now();
    delete doc.partial;
    var job = ids.length ? addToPlaylistIds(pid, ids).then(function () { return extra && extra.linked ? null : spPlace(pid, doc, ids); }) : Promise.resolve();
    var rm = extra && extra.removeIdx && extra.removeIdx.length ? extra.removeIdx.slice().sort(function (a, b) { return a - b; }) : [];
    if (rm.length) {
      job = job.then(function () { return spPlaylistEntries(pid); }).then(function (entries) {
        var want = {};
        rm.forEach(function (i) { if (doc.tracks[i] && doc.tracks[i].id) want[nid(doc.tracks[i].id)] = 1; });
        var eids = entries.filter(function (e) { return want[e.id]; }).map(function (e) { return e.eid; });
        return ML.chunk(eids, 40).reduce(function (p, part) {
          return p.then(function () { return call('DELETE', 'Playlists/' + pid + '/Items', { entryIds: part.join(',') }); });
        }, Promise.resolve()).then(function () { stat.removed = rm.length; });
      }).then(function () {
        for (var k = rm.length - 1; k >= 0; k--) doc.tracks.splice(rm[k], 1);
      });
    }
    if (extra && extra.linked) {
      job = job.then(function () { return spPlaylistEntries(pid); }).then(function (entries) {
        var moves = spOrderPlan(entries, spOrderTarget(doc, extra.linked));
        return moves.reduce(function (p, mv, n) {
          return p.then(function () {
            if (extra.onProgress) extra.onProgress(n + 1, moves.length);
            return call('POST', 'Playlists/' + pid + '/Items/' + mv.eid + '/Move/' + mv.to);
          });
        }, Promise.resolve()).then(function () { stat.moved = moves.length; });
      });
    }
    return job.then(function () { return spSrcSave(pid, doc); }).then(function () { return { added: ids.length, removed: stat.removed, moved: stat.moved }; });
  }

  /* ---------- Eingabe und Einlesen (Import und "Weitere Titel ergaenzen" teilen sich das) ---------- */
  function spTools(ui) {
    function isAlive() { return ui.sheet.isConnected; }   // auch nach Schliessen ueber den Hintergrund oder Zurueck
    function reset(title) { ui.sheet.textContent = ''; sheetTitle(ui, title); }
    function busy(text, title) {
      reset(title);
      ui.sheet.appendChild(loaderEl());
      var note = el('div', 'ml-sheet-note ml-center', text);
      ui.sheet.appendChild(note);
      return note;
    }

    // Eingabeseite: Textfeld + Datei laden + Weiter. cfg: { title, intro, ph, message, text, onSubmit }
    function inputView(cfg) {
      reset(cfg.title);
      ui.sheet.appendChild(el('div', 'ml-sheet-note', cfg.intro));
      var ta = el('textarea', 'ml-field ml-field-box ml-textarea ml-sp-input');
      ta.rows = 5; ta.placeholder = cfg.ph || ''; ta.value = cfg.text || '';
      ta.setAttribute('autocomplete', 'off'); ta.setAttribute('spellcheck', 'false');
      ui.sheet.appendChild(ta);
      var err = el('p', 'ml-sp-err', cfg.message || '');
      err.hidden = !cfg.message;
      ui.sheet.appendChild(err);
      var file = el('input');
      file.type = 'file'; file.accept = '.csv,.txt,.json,.m3u,.m3u8,text/csv,text/plain,application/json,audio/x-mpegurl,application/vnd.apple.mpegurl'; file.hidden = true;
      ui.sheet.appendChild(file);
      file.addEventListener('change', function () {
        var f = file.files && file.files[0];
        if (!f) return;
        var rd = new FileReader();
        rd.onload = function () { ta.value = String(rd.result || ''); err.hidden = true; };
        rd.onerror = function () { err.textContent = t('spFile'); err.hidden = false; };
        rd.readAsText(f);
      });
      var row = el('div', 'ml-sheet-actions');
      var load = btn('ml-pill ml-flat', t('spCsv'));
      var next = btn('ml-pill ml-primary', cfg.nextLabel || t('spNext'));
      load.addEventListener('click', function () { file.click(); });
      add(row, load, next);
      ui.sheet.appendChild(row);
      next.addEventListener('click', function () { cfg.onSubmit(ta.value.trim()); });
      setTimeout(function () { try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); } }, 150);
    }

    // Titel-Links einzeln bei Spotify lesen (3 gleichzeitig); bricht ab, wenn Spotify nichts liefert
    function resolveLinks(ids, title) {
      ids = ids.slice(0, 2000);
      var state = { cancel: false }, out = new Array(ids.length), done = 0, fail = 0, good = 0, k = 0, abort = '';
      var note = busy(t('spResolving', 0, ids.length), title);
      var stop = btn('ml-pill ml-flat', t('cancel'));
      stop.addEventListener('click', function () { state.cancel = true; stop.disabled = true; });
      var row = el('div', 'ml-sheet-actions');
      row.appendChild(stop);
      ui.sheet.appendChild(row);
      function one(i, tries) {
        return call('GET', 'MusicLook/Spotify/Track', { id: ids[i] }).then(function (r) {
          var tr = SPCore.parseSpotifyTrack(r);
          if (!tr) throw { status: 'parse' };
          if (!tr.uri) tr.uri = 'spotify:track:' + ids[i];
          out[i] = tr; good++;
        }).then(null, function (e) {
          var st = spStatus(e);
          if (tries < 2 && st !== 400 && st !== 'parse' && !state.cancel && isAlive()) return new Promise(function (res) { setTimeout(res, 1800); }).then(function () { return one(i, tries + 1); });
          fail++;
          if (!good && fail >= 6 && !abort) abort = st === 'parse' ? 'parse' : st ? 'HTTP ' + st : '–';
        });
      }
      function worker() {
        if (state.cancel || abort || !isAlive() || k >= ids.length) return Promise.resolve();
        var i = k++;
        return one(i, 0).then(function () {
          done++;
          note.textContent = t('spResolving', done, ids.length);
          return worker();
        });
      }
      return Promise.all([worker(), worker(), worker()]).then(function () {
        if (abort) throw { msg: t('spResolveAbort', abort === 'parse' ? '–' : abort) };
        var tracks = out.filter(Boolean);
        if (!tracks.length) throw { msg: t('spNothing') };
        return { tracks: tracks, name: '', description: '', swap: false, failed: fail };
      });
    }

    // Spotify-Datenexport mit mehreren Playlists: eine auswaehlen
    function pickPlaylist(list, title, onBack) {
      reset(title);
      ui.sheet.appendChild(el('div', 'ml-sheet-note', t('spPickPl')));
      return new Promise(function (resolve) {
        var box = el('div', 'ml-sp-list');
        list.forEach(function (p) {
          var b = btn('ml-list-row');
          var txt = el('div', 'ml-row-text');
          txt.appendChild(el('div', 'ml-row-title', p.name || '–'));
          txt.appendChild(el('div', 'ml-row-sub', t('spPickSub', p.tracks.length)));
          b.appendChild(txt);
          b.addEventListener('click', function () { resolve({ tracks: p.tracks, name: p.name, description: p.description, swap: false, failed: 0 }); });
          box.appendChild(b);
        });
        ui.sheet.appendChild(box);
        var row = el('div', 'ml-sheet-actions');
        var back = btn('ml-pill ml-flat', t('spBack'));
        back.addEventListener('click', function () { resolve(null); onBack(); });
        row.appendChild(back);
        ui.sheet.appendChild(row);
      });
    }

    // Eingefuegten Text oder Dateiinhalt in Titel umwandeln. Wirft { msg } bei Fehlern, liefert null bei "Zurueck".
    function collect(text, title, onBack) {
      if (/^\s*[\[{]/.test(text)) {
        var ex = SPCore.parseExport(text);
        if (ex) {
          ex = ex.filter(function (p) { return p.tracks.length; });
          if (!ex.length) return Promise.reject({ msg: t('spNothing') });
          if (ex.length === 1) return Promise.resolve({ tracks: ex[0].tracks, name: ex[0].name, description: ex[0].description, swap: false, failed: 0 });
          return pickPlaylist(ex, title, onBack);
        }
      }
      var ids = SPCore.trackLinkIds(text);
      if (ids.length && SPCore.onlyLinks(text)) return resolveLinks(ids, title);
      var parsed = SPCore.parseList(text);
      if (!parsed.tracks.length) return Promise.reject({ msg: t('spNothing') });
      return Promise.resolve({ tracks: parsed.tracks, name: '', description: '', swap: parsed.swap, failed: 0 });
    }
    return { isAlive: isAlive, reset: reset, busy: busy, inputView: inputView, collect: collect };
  }

  function openSpotifyImport() {
    if (Net.offline()) { toast(t('spOffline')); return; }
    var ui = makeSheet({ cls: 'ml-tall ml-sp', title: t('spTitle') });
    var tools = spTools(ui), isAlive = tools.isAlive;
    var TITLE = t('spTitle');
    function busy(text) { return tools.busy(text, TITLE); }

    /* --- Schritt 1: Eingabe --- */
    function stepInput(message, text) {
      tools.inputView({ title: TITLE, intro: t('spIntro'), ph: t('spPh'), message: message, text: text, onSubmit: submit });
    }

    function submit(text) {
      if (!text) return stepInput('', '');
      var id = SPCore.playlistId(text);
      if (id && text.length < 300 && text.indexOf('\n') < 0) {
        busy(t('spReading'));
        return spReadLink(id).then(function (pl) {
          if (!isAlive()) return;
          if (!pl) return stepInput(t('spFailParse'), text);
          pl.fromLink = true; pl.spId = id;
          match(pl);
        }, function (e) {
          if (!isAlive()) return;
          var code = spStatus(e);
          stepInput(t('spFailLink', code ? 'HTTP ' + code : '–'), text);
        });
      }
      tools.collect(text, TITLE, function () { stepInput('', text); }).then(function (r) {
        if (!r || !isAlive()) return;
        match({ name: r.name, description: r.description, cover: '', tracks: r.tracks, swap: r.swap, notice: r.failed ? t('spResolveFail', r.failed) : '' });
      }, function (e) {
        if (isAlive()) stepInput(e && e.msg ? e.msg : t('spNothing'), text);
      });
    }

    /* --- Schritt 2: Abgleich --- */
    function match(pl) {
      busy(t('spMatching'));
      Promise.all([spLibrary(false), spLinks().then(null, function () { return {}; })]).then(function (lr) {
        var lib = lr[0], links = lr[1];
        if (!isAlive()) return;
        var L = SPCore.buildLib(lib.items), res = SPCore.matchAll(pl.tracks, L, links);
        if (pl.swap) {
          var alt = SPCore.matchAll(SPCore.swapped(pl.tracks), L, links);
          if (SPCore.count(alt) > SPCore.count(res)) { res = alt; pl.tracks = SPCore.swapped(pl.tracks); }
        }
        var more = Promise.resolve();
        if (lib.capped) { busy(t('spSearching')); more = spSearchMissing(res, isAlive); }
        return more.then(function () {
          if (!isAlive()) return;
          // doppelte Treffer nach der Nachsuche erneut kennzeichnen
          var used = {};
          res.forEach(function (m) { m.dup = false; if (m.hit) { if (used[m.hit.Id]) m.dup = true; else used[m.hit.Id] = 1; } m.on = !!m.hit && !m.dup; });
          result(pl, res);
        });
      }, function () { if (isAlive()) stepInput(t('spLibFail'), ''); });
    }

    // Playlist ist laut Spotify laenger als der Link liefert -> Rest ergaenzen (Titel-Links, Datei)
    function addMore(pl) {
      function again(message, text) {
        tools.inputView({
          title: t('spMore'), intro: t('spMoreIntro'), ph: 'https://open.spotify.com/track/…', message: message, text: text, nextLabel: t('spNext'),
          onSubmit: function (txt) {
            if (!txt) return again('', '');
            tools.collect(txt, t('spMore'), function () { again('', txt); }).then(function (r) {
              if (!r || !isAlive()) return;
              // die laengere Liste gibt die Reihenfolge vor, die kuerzere ergaenzt nur, was fehlt
              pl.tracks = r.tracks.length > pl.tracks.length ? SPCore.mergeTracks(r.tracks, pl.tracks) : SPCore.mergeTracks(pl.tracks, r.tracks);
              pl.swap = false;
              if (r.failed) pl.notice = t('spResolveFail', r.failed);
              match(pl);
            }, function (e) { if (isAlive()) again(e && e.msg ? e.msg : t('spNothing'), txt); });
          }
        });
      }
      again('', '');
    }

    /* --- Schritt 3: Vorschau und Erstellen --- */
    function fetchCover(url) {
      var c = ML.client(), host = '';
      try { host = new URL(url).host; } catch (e) { host = '?'; }
      var from = c.getUrl('MusicLook/Spotify/Image', { url: url });
      return tracked('GET', from, fetch(from, { credentials: 'omit', headers: authHeaders(c) })).then(function (r) {
        if (!r.ok) { ML.dlog('Spotify-Cover: Laden fehlgeschlagen (HTTP ' + r.status + ', ' + host + ')'); throw new Error('cover ' + r.status); }
        return r.blob();
      }).then(function (b) { ML.dlog('Spotify-Cover: geladen (' + host + ', ' + (b.type || '?') + ', ' + b.size + ' Bytes)'); return b; });
    }
    function labelsOf() { return { sure: t('spSure'), maybe: t('spMaybe'), none: t('spNone') }; }
    function result(pl, res) {
      tools.reset(TITLE);
      var top = el('div', 'ml-sp-top');
      var thumb = el('div', 'ml-sp-thumb');
      thumb.hidden = !pl.cover;
      top.appendChild(thumb);
      var fields = el('div', 'ml-sp-fields');
      var name = el('input', 'ml-field ml-field-box');
      name.type = 'text'; name.maxLength = 100; name.placeholder = t('newPlaylistPh'); name.value = pl.name || '';
      var desc = el('textarea', 'ml-field ml-field-box ml-textarea');
      desc.maxLength = 500; desc.rows = 2; desc.placeholder = t('descPh'); desc.value = pl.description || '';
      add(fields, name, desc);
      top.appendChild(fields);
      ui.sheet.appendChild(top);

      var coverBlob = null, coverOn = !!pl.cover && !pl.coverOff, coverRow = null;
      if (pl.cover) {
        fetchCover(pl.cover).then(function (blob) {
          if (!isAlive()) return;
          coverBlob = blob;
          var img = el('img', 'ml-sp-img');
          img.alt = '';
          img.src = URL.createObjectURL(blob);
          thumb.appendChild(img);
        }, function () { if (isAlive()) { thumb.hidden = true; if (coverRow) coverRow.hidden = true; coverOn = false; } });
        coverRow = el('label', 'ml-sp-check');
        var cb = el('input'); cb.type = 'checkbox'; cb.checked = coverOn;
        cb.addEventListener('change', function () { coverOn = cb.checked; });
        coverRow.appendChild(cb);
        coverRow.appendChild(el('span', null, t('spCover')));
        ui.sheet.appendChild(coverRow);
      }

      // Spotify liefert ueber den Link hoechstens 100 Titel: auf den Rest hinweisen
      var cut = pl.fromLink && (pl.total ? pl.total > pl.tracks.length : pl.tracks.length === 100);
      if (cut) {
        var cutBox = el('div', 'ml-sp-cut');
        cutBox.appendChild(el('div', 'ml-sp-cut-t', pl.total ? t('spCutN', pl.total) : t('spCut')));
        var moreBtn = btn('ml-pill ml-primary', t('spMore'));
        moreBtn.addEventListener('click', function () { addMore(pl); });
        cutBox.appendChild(moreBtn);
        ui.sheet.appendChild(cutBox);
      }
      if (pl.notice) ui.sheet.appendChild(el('p', 'ml-sp-err', pl.notice));

      var sum = el('div', 'ml-sp-sum');
      ui.sheet.appendChild(sum);
      var list = el('div', 'ml-sp-list');
      ui.sheet.appendChild(list);
      var create = btn('ml-pill ml-primary', '');
      function recount() {
        var n = res.filter(function (m) { return m.hit && !m.dup && m.on; }).length;
        sum.textContent = t('spFound', SPCore.count(res), res.length);
        create.textContent = t('spCreate', n);
        create.disabled = n === 0;
        return n;
      }
      res.forEach(function (m) {
        var row = el('div', 'ml-sp-row ml-sp-' + (m.dup ? 'dup' : m.q));
        var ic = el('span', 'ml-sp-ic');
        ic.appendChild(icon(m.dup || !m.hit ? 'close' : m.q === 'sure' ? 'check' : 'info'));
        row.appendChild(ic);
        var txt = el('div', 'ml-sp-txt');
        txt.appendChild(el('div', 'ml-sp-name', m.src.title));
        var sub = m.src.artist || '';
        if (!m.hit) sub = (sub ? sub + ' · ' : '') + t('spNone');
        else if (m.dup) sub = (sub ? sub + ' · ' : '') + t('spDup');
        txt.appendChild(el('div', 'ml-sp-art', sub));
        if (m.hit && !m.dup && m.q === 'maybe') txt.appendChild(el('div', 'ml-sp-as', t('spFoundAs', m.hit.Name + ' – ' + (m.hit.Artists || []).join(', '))));
        if (m.manual) txt.appendChild(el('div', 'ml-sp-as', t('spLinkMine') + ': ' + m.hit.Name + ' – ' + (m.hit.Artists || []).join(', ')));
        row.appendChild(txt);
        if (m.dup || !m.hit || m.q === 'maybe') {
          var lk = btn('ml-sp-lnk', t('spLink'));
          lk.addEventListener('click', function () {
            spPickSheet(m.src, function (item) {
              spLinkSave(m.src, item.Id).then(null, function () { toast(t('spLinkFail')); });   // gemerkt fuer alle Playlists
              m.hit = item; m.q = 'sure'; m.manual = true; m.on = true;
              var used = {};
              res.forEach(function (x) { x.dup = false; });
              res.filter(function (x) { return x.manual; }).concat(res.filter(function (x) { return !x.manual; })).forEach(function (x) {
                if (x.hit) { if (used[nid(x.hit.Id)]) { x.dup = true; x.on = false; } else used[nid(x.hit.Id)] = 1; }
              });
              pl.name = name.value; pl.description = desc.value; pl.coverOff = !coverOn;
              result(pl, res);
            });
          });
          row.appendChild(lk);
        }
        if (m.hit && !m.dup) {
          var box = el('input', 'ml-sp-pick'); box.type = 'checkbox'; box.checked = m.on !== false;
          box.setAttribute('aria-label', m.src.title);
          box.addEventListener('change', function () { m.on = box.checked; row.classList.toggle('ml-sp-off', !box.checked); recount(); });
          row.appendChild(box);
        }
        list.appendChild(row);
      });

      var actions = el('div', 'ml-sheet-actions ml-sp-actions');
      var back = btn('ml-pill ml-flat', t('spBack'));
      var table = btn('ml-pill ml-flat', t('spTable'));
      back.addEventListener('click', function () { stepInput('', ''); });
      table.addEventListener('click', function () {
        var blob = new Blob([SPCore.toCSV(res, labelsOf())], { type: 'text/csv;charset=utf-8' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = ((name.value.trim() || 'spotify-playlist').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'spotify-playlist') + '.csv';
        document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      });
      add(actions, back, table, create);
      ui.sheet.appendChild(actions);
      recount();

      create.addEventListener('click', function () {
        var nm = name.value.trim();
        if (!nm) { name.focus(); return; }
        var ids = res.filter(function (m) { return m.hit && !m.dup && m.on; }).map(function (m) { return m.hit.Id; });
        if (!ids.length) return;
        create.disabled = true; back.disabled = true;
        // Quelle fuer spaetere Aktualisierungen: alle Titel von Spotify; id = in der Playlist, x = bewusst nicht uebernommen
        var doc = { v: 1, sp: pl.spId || '', name: nm, auto: false, at: Date.now(), tracks: res.map(function (m) {
          var d = spFromSrc(m.src);
          if (m.hit && !m.dup && m.on) d.id = m.hit.Id;
          else if (m.hit) d.x = 1;
          return d;
        }) };
        createPlaylistWith(nm, ids).then(function (pid) {
          var job = Promise.resolve();
          if (desc.value.trim()) job = job.then(function () { return call('POST', 'MusicLook/Playlist/' + pid + '/Details', null, { description: desc.value.trim() }); }).then(null, function () { toast(t('spDescFail')); });
          if (coverOn && pl.cover) {
            job = job.then(function () { return coverBlob || fetchCover(pl.cover); }).then(function (blob) {
              return imageFileToJpeg(blob).then(function (r) { return postText('MusicLook/Playlist/' + pid + '/Cover', r.base64); });
            }).then(function () {
              ML.dlog('Spotify-Cover: an Playlist ' + nid(pid) + ' gespeichert');
              // Gegenprobe: meldet der Server die Playlist jetzt mit eigenem Cover? Sonst steht es im Protokoll und die Meldung erscheint.
              return call('GET', 'MusicLook/Playlist/' + pid).then(function (i) {
                var ok = !!(i && (i.customCover === true || i.CustomCover === true));
                ML.dlog('Spotify-Cover: Server meldet eigenes Cover = ' + ok);
                if (!ok) toast(t('spCoverFail'));
              }, function () { /* Gegenprobe nicht moeglich */ });
            }, function (e) { ML.dlog('Spotify-Cover: nicht gespeichert (' + (e && (e.status || e.message) || '?') + ')'); toast(t('spCoverFail')); });
          }
          return job.then(function () {
            return spSrcSave(pid, doc).then(null, function () {
              // Server ohne Quellspeicher (aelteres Plugin): wenigstens die fehlenden Titel auf diesem Geraet merken
              try {
                var miss = doc.tracks.filter(spIsMissing).map(function (d) { return { t: d.t, a: d.a }; });
                if (miss.length) window.localStorage.setItem(SP_MISS + nid(pid), JSON.stringify(miss.slice(0, 400)));
              } catch (e) { /* nur nicht gemerkt */ }
            });
          }).then(function () {
            invalidatePlaylists(pid);
            ui.close();
            toast(t('spCreated', nm, ids.length));
            go('#/details?id=' + pid + (serverId() ? '&serverId=' + serverId() : ''));
          });
        }, function () { create.disabled = false; back.disabled = false; toast(t('spCreateFail')); });
      });
    }

    stepInput('', '');
  }

  /* ---------- Unter den Titeln einer importierten Playlist: Abgleich, Aktualisieren, Automatik ---------- */
  function spSection(host, pid, ctx, spDoc) {
    if (Net.offline()) return;
    // Titel sind gerade geladen: nicht noch einmal abfragen (ab 5000 ist die Liste der Ansicht unvollstaendig)
    var ids = spDoc && ctx.tracks.length < 5000 ? idsOf(ctx.tracks) : null;
    (ids ? spDoc.then(function (d) { return spReconcile(d, ids); }) : spLoadDocNow(pid)).then(function (doc) {
      if (!doc || !host.isConnected) return;
      var miss = doc.tracks.filter(spIsMissing);
      var have = doc.tracks.filter(function (d) { return d.id; }).length;
      var total = doc.tracks.filter(function (d) { return !d.x; }).length;
      var box = el('div', 'ml-sp-miss ml-sp-sec');
      var head = btn('ml-sp-miss-head');
      head.setAttribute('aria-expanded', 'false');
      head.appendChild(el('span', 'ml-sp-miss-t', t('spSecTitle')));
      head.appendChild(el('span', 'ml-sp-miss-n', miss.length ? t('spSecMiss', miss.length) : t('spSecAll')));
      box.appendChild(head);
      var body = el('div', 'ml-sp-miss-body');
      body.hidden = true;
      if (!doc.partial) body.appendChild(el('div', 'ml-sp-miss-note', t('spSecCount', have, total)));
      var acts = el('div', 'ml-sp-sec-actions');
      var upd = btn('ml-pill ml-primary', t('spUpd'));
      var moreB = btn('ml-pill ml-flat', t('spMore'));
      add(acts, upd, moreB);
      body.appendChild(acts);
      var auto = el('label', 'ml-sp-check ml-sp-auto');
      var cb = el('input'); cb.type = 'checkbox'; cb.checked = !!doc.auto;
      auto.appendChild(cb);
      auto.appendChild(el('span', null, t('spAuto')));
      body.appendChild(auto);
      body.appendChild(el('div', 'ml-sp-miss-note', t('spAutoNote')));
      body.appendChild(el('div', 'ml-sp-miss-note', t('spLast', doc.at ? new Date(doc.at).toLocaleString() : t('spNever'))));
      if (miss.length) {
        body.appendChild(el('div', 'ml-sp-miss-note', t('spSecNote')));
        miss.forEach(function (m) {
          var row = el('div', 'ml-sp-miss-row');
          row.appendChild(el('div', 'ml-sp-miss-name', m.t || ''));
          if (m.a) row.appendChild(el('div', 'ml-sp-miss-art', m.a));
          var lkb = btn('ml-sp-lnk', t('spLink'));
          lkb.addEventListener('click', function () {
            spPickSheet(spToSrc(m), function (item) { spLinkTrack(pid, doc, m, item, refreshed); });
          });
          row.appendChild(lkb);
          body.appendChild(row);
        });
      }
      box.appendChild(body);
      head.addEventListener('click', function () {
        body.hidden = !body.hidden;
        head.setAttribute('aria-expanded', body.hidden ? 'false' : 'true');
      });
      cb.addEventListener('change', function () {
        doc.auto = cb.checked;
        spSrcSave(pid, doc).then(null, function () { cb.checked = !cb.checked; doc.auto = cb.checked; toast(t('spUpdFail')); });
      });
      function refreshed() { if (ctx && ctx.reload) ctx.reload(); }
      upd.addEventListener('click', function () { spUpdateSheet(pid, null, refreshed); });
      moreB.addEventListener('click', function () { spMoreSheet(pid, refreshed); });
      host.appendChild(box);
    });
  }
  function spMissingSection(host, pid, ctx, spDoc) { spSection(host, pid, ctx, spDoc); }

  // Manuell aktualisieren: Treffer anzeigen, auswaehlen, hinzufuegen; auf Wunsch entfernte Titel loeschen und die Reihenfolge angleichen
  function spUpdateSheet(pid, extraTracks, done) {
    if (Net.offline()) { toast(t('spOffline')); return; }
    var ui = makeSheet({ cls: 'ml-tall ml-sp', title: t('spSecTitle') });
    var tools = spTools(ui), isAlive = tools.isAlive, TITLE = t('spSecTitle');
    tools.busy(t('spChecking'), TITLE);
    spCheck(pid, { force: true, extra: extraTracks, alive: isAlive }).then(function (r) {
      if (!isAlive()) return;
      var doc = r.doc;
      var canOrder = !!r.linked && (r.moves > 0 || r.found.length > 0);
      if (!r.found.length && !r.removed.length && !canOrder) {
        return spApply(pid, doc, [], []).then(function () {
          ui.close();
          var left = doc.tracks.filter(spIsMissing).length;
          toast((r.fresh ? t('spFromSpotify', r.fresh) + '. ' : '') + (left ? t('spUpdNone', left) : t('spUpdNoneAll')));
          if (r.fresh && done) done();
        });
      }
      tools.reset(r.found.length ? t('spUpdTitle') : t('spOptTitle'));
      var on = r.found.map(function () { return true; });
      var addB = btn('ml-pill ml-primary', '');
      var removeOn = false, orderOn = false;
      var hasOpts = r.removed.length > 0 || canOrder;
      function recount() {
        var n = on.filter(Boolean).length;
        addB.textContent = hasOpts ? t('spApply') : t('spUpdAdd', n);
        addB.disabled = hasOpts ? !(n || removeOn || orderOn) : n === 0;
      }
      if (r.found.length) {
        ui.sheet.appendChild(el('div', 'ml-sheet-note', t('spUpdFound', r.found.length)));
        var list = el('div', 'ml-sp-list');
        r.found.forEach(function (f, k) {
          var row = el('div', 'ml-sp-row ml-sp-' + f.m.q);
          var ic = el('span', 'ml-sp-ic');
          ic.appendChild(icon(f.m.q === 'sure' ? 'check' : 'info'));
          row.appendChild(ic);
          var txt = el('div', 'ml-sp-txt');
          txt.appendChild(el('div', 'ml-sp-name', f.m.src.title));
          txt.appendChild(el('div', 'ml-sp-art', f.m.src.artist || ''));
          if (f.m.q === 'maybe') txt.appendChild(el('div', 'ml-sp-as', t('spFoundAs', f.m.hit.Name + ' – ' + (f.m.hit.Artists || []).join(', '))));
          row.appendChild(txt);
          var box = el('input', 'ml-sp-pick'); box.type = 'checkbox'; box.checked = true;
          box.setAttribute('aria-label', f.m.src.title);
          box.addEventListener('change', function () { on[k] = box.checked; row.classList.toggle('ml-sp-off', !box.checked); recount(); });
          row.appendChild(box);
          list.appendChild(row);
        });
        ui.sheet.appendChild(list);
      }
      if (hasOpts) {
        var opts = el('div', 'ml-sp-opts');
        if (r.removed.length) {
          var lab = el('label', 'ml-sp-check');
          var cbr = el('input'); cbr.type = 'checkbox'; cbr.checked = false;
          cbr.addEventListener('change', function () { removeOn = cbr.checked; recount(); });
          lab.appendChild(cbr);
          lab.appendChild(el('span', null, t('spRemoveOpt', r.removed.length)));
          opts.appendChild(lab);
          opts.appendChild(el('div', 'ml-sp-miss-note', t('spRemoveNote')));
          r.removed.slice(0, 12).forEach(function (i) {
            var d = doc.tracks[i];
            opts.appendChild(el('div', 'ml-sp-miss-row', (d.t || '') + (d.a ? ' – ' + d.a : '')));
          });
          if (r.removed.length > 12) opts.appendChild(el('div', 'ml-sp-miss-note', '… +' + (r.removed.length - 12)));
        }
        if (canOrder) {
          var lab2 = el('label', 'ml-sp-check');
          var cbo = el('input'); cbo.type = 'checkbox'; cbo.checked = false;
          cbo.addEventListener('change', function () { orderOn = cbo.checked; recount(); });
          lab2.appendChild(cbo);
          lab2.appendChild(el('span', null, t('spOrderOpt')));
          opts.appendChild(lab2);
        }
        ui.sheet.appendChild(opts);
      }
      var actions = el('div', 'ml-sheet-actions ml-sp-actions');
      var cancel = btn('ml-pill ml-flat', t('cancel'));
      add(actions, cancel, addB);
      ui.sheet.appendChild(actions);
      recount();
      function finish(chosen, ignored, extra) {
        addB.disabled = true; cancel.disabled = true;
        if (extra && extra.linked) extra.onProgress = function (n, total) { addB.textContent = t('spOrdering', n, total); };
        return spApply(pid, doc, chosen, ignored, extra).then(function (st) {
          ui.close();
          var parts = [];
          if (st.added) parts.push(t('spUpdDone', st.added));
          if (st.removed) parts.push(t('spRemoved', st.removed));
          if (st.moved) parts.push(t('spReordered'));
          if (parts.length) toast(parts.join(' · '));
          if (st.added || st.removed || st.moved || r.fresh) invalidatePlaylists(pid);
          if (done) done();
        }, function () { addB.disabled = false; cancel.disabled = false; toast(t('spUpdFail')); });
      }
      addB.addEventListener('click', function () {
        finish(r.found.filter(function (f, k) { return on[k]; }), r.found.filter(function (f, k) { return !on[k]; }).map(function (f) { return f.i; }), {
          removeIdx: removeOn ? r.removed : [], linked: orderOn ? r.linked : null
        });
      });
      cancel.addEventListener('click', function () { finish([], [], null); });
    }, function () { if (isAlive()) { ui.close(); toast(t('spUpdFail')); } });
  }

  // "Weitere Titel ergaenzen" bei einer bestehenden Playlist: Eingabe -> neue Titel in die Quelle -> normaler Abgleich
  function spMoreSheet(pid, done) {
    if (Net.offline()) { toast(t('spOffline')); return; }
    var ui = makeSheet({ cls: 'ml-tall ml-sp', title: t('spMore') });
    var tools = spTools(ui), isAlive = tools.isAlive, TITLE = t('spMore');
    function again(message, text) {
      tools.inputView({
        title: TITLE, intro: t('spMoreIntro'), ph: 'https://open.spotify.com/track/…', message: message, text: text,
        onSubmit: function (txt) {
          if (!txt) return again('', '');
          tools.collect(txt, TITLE, function () { again('', txt); }).then(function (r) {
            if (!r || !isAlive()) return;
            ui.close();
            spUpdateSheet(pid, r.tracks, done);
          }, function (e) { if (isAlive()) again(e && e.msg ? e.msg : t('spNothing'), txt); });
        }
      });
    }
    again('', '');
  }

  /* ---------- Automatisch aktualisieren (beim Oeffnen von Music Look, hoechstens einmal taeglich je Playlist) ---------- */
  var spAutoStarted = false;
  function spAutoRun() {
    if (spAutoStarted || Net.offline()) return;
    spAutoStarted = true;
    call('GET', 'MusicLook/Spotify/Sources').then(function (index) {
      // Reste aus aelteren Versionen: gemerkte fehlende Titel geloeschter Playlists entfernen
      loadPlaylists(false).then(function (pls) {
        if (!pls || !pls.length) return;
        var alive = {};
        pls.forEach(function (p) { alive[nid(p.id)] = 1; });
        try {
          var drop = [];
          for (var i = 0; i < window.localStorage.length; i++) {
            var k = window.localStorage.key(i);
            if (k && k.indexOf(SP_MISS) === 0 && !alive[k.slice(SP_MISS.length)]) drop.push(k);
          }
          drop.forEach(function (k) { window.localStorage.removeItem(k); });
        } catch (e) { /* ohne Aufraeumen */ }
      }, function () { /* spaeter */ });
      var due = Object.keys(index || {}).filter(function (id) { return index[id] && index[id].auto && Date.now() - (index[id].at || 0) > 20 * 3600000; });
      return due.reduce(function (p, id) {
        return p.then(function () {
          if (Net.offline()) return;
          return spCheck(id, { force: false, auto: true }).then(function (r) {
            var sure = r.found.filter(function (f) { return f.m.q === 'sure'; });
            return spApply(id, r.doc, sure, []).then(function (st) {
              if (st.added) { invalidatePlaylists(id); toast(t('spAutoAdded', st.added, r.doc.name || '')); }
            });
          }).then(null, function () { /* beim naechsten Start wieder */ });
        });
      }, Promise.resolve());
    }).then(null, function () { /* Server ohne Quellspeicher oder offline */ });
  }
  /* ---------- Version 1.6: M3U, intelligente Playlists, Genres, Statistik, Einschlaf-Timer ---------- */
  (function () {
    var extra = {
      de: {
        m3uMenu: 'Als M3U-Datei speichern', m3uTitle: 'Als M3U-Datei speichern',
        m3uIntro: 'Die Datei enthält die Titel der Playlist mit ihren Dateipfaden auf dem Server (für andere Player). Damit die Pfade auf deinem Gerät stimmen, kannst du den Anfang ersetzen.',
        m3uFrom: 'Pfadanfang auf dem Server', m3uTo: 'Ersetzen durch (leer = relative Pfade)', m3uSave: 'Speichern', m3uReading: 'Titel werden gelesen …',
        m3uNoPaths: 'Der Server liefert keine Dateipfade. Die Datei enthält dann nur Künstler und Titel.', m3uSaved: 'M3U-Datei gespeichert', m3uFail: 'Die Titel konnten nicht gelesen werden. Prüfe die Verbindung und versuche es noch einmal.',
        m3uEmpty: 'Die Playlist ist leer.'
      },
      en: {
        m3uMenu: 'Save as M3U file', m3uTitle: 'Save as M3U file',
        m3uIntro: 'The file lists the playlist tracks with their file paths on the server (for other players). To make the paths fit your device, you can replace the beginning.',
        m3uFrom: 'Path start on the server', m3uTo: 'Replace with (empty = relative paths)', m3uSave: 'Save', m3uReading: 'Reading tracks …',
        m3uNoPaths: 'The server does not provide file paths. The file then contains only artist and title.', m3uSaved: 'M3U file saved', m3uFail: 'The tracks could not be read. Check the connection and try again.',
        m3uEmpty: 'The playlist is empty.'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  // Text als Datei auf das Geraet laden
  function saveTextFile(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (String(name || 'datei').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'datei');
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  // Gemeinsamer Ordner-Anfang aller Pfade (bis zum letzten Trenner)
  function commonDir(paths) {
    var list = paths.filter(Boolean);
    if (!list.length) return '';
    var first = list[0], n = first.length, i;
    list.forEach(function (p) { var k = 0; while (k < n && k < p.length && p.charAt(k) === first.charAt(k)) k++; n = k; });
    var pre = first.slice(0, n), cut = Math.max(pre.lastIndexOf('/'), pre.lastIndexOf('\\'));
    if (list.length === 1) { cut = Math.max(first.lastIndexOf('/'), first.lastIndexOf('\\')); pre = first; }
    return cut > 0 ? pre.slice(0, cut) : '';
  }

  /* ---------- Playlist als M3U-Datei ---------- */
  function openM3uExport(pl) {
    var ui = makeSheet({ title: t('m3uTitle') });
    sheetTitle(ui, t('m3uTitle'), pl.item.Name);
    ui.sheet.appendChild(loaderEl());
    var note = el('div', 'ml-sheet-note ml-center', t('m3uReading'));
    ui.sheet.appendChild(note);
    var out = [], PAGE = 1500;
    function page(start) {
      return call('GET', 'Playlists/' + pl.id + '/Items', { UserId: uid(), StartIndex: start, Limit: PAGE, Fields: 'Path', EnableImages: false, EnableUserData: false }).then(function (r) {
        var items = (r && r.Items) || [];
        items.forEach(function (x) { out.push(x); });
        return items.length >= PAGE && start < 20000 ? page(start + PAGE) : out;
      });
    }
    page(0).then(function (items) {
      if (!ui.sheet.isConnected) return;
      ui.sheet.textContent = '';
      sheetTitle(ui, t('m3uTitle'), pl.item.Name);
      if (!items.length) { ui.sheet.appendChild(el('div', 'ml-sheet-note', t('m3uEmpty'))); return; }
      var paths = items.map(function (x) { return x.Path || ''; });
      var havePaths = paths.some(Boolean);
      ui.sheet.appendChild(el('div', 'ml-sheet-note', t('m3uIntro')));
      var saved = {};
      try { saved = JSON.parse(window.localStorage.getItem('ml.m3u') || '{}') || {}; } catch (e) { saved = {}; }
      var dir = commonDir(paths);
      var from = el('input', 'ml-field ml-field-box'), to = el('input', 'ml-field ml-field-box');
      from.type = 'text'; to.type = 'text';
      from.setAttribute('aria-label', t('m3uFrom')); to.setAttribute('aria-label', t('m3uTo'));
      from.placeholder = t('m3uFrom'); to.placeholder = t('m3uTo');
      from.value = saved.from && dir.indexOf(saved.from) === 0 ? saved.from : dir;
      to.value = saved.from && dir.indexOf(saved.from) === 0 ? (saved.to || '') : '';
      from.setAttribute('autocomplete', 'off'); to.setAttribute('autocomplete', 'off');
      if (havePaths) {
        ui.sheet.appendChild(el('label', 'ml-sp-miss-note', t('m3uFrom')));
        ui.sheet.appendChild(from);
        ui.sheet.appendChild(el('label', 'ml-sp-miss-note', t('m3uTo')));
        ui.sheet.appendChild(to);
      } else ui.sheet.appendChild(el('p', 'ml-sp-err', t('m3uNoPaths')));
      var row = el('div', 'ml-sheet-actions');
      var save = btn('ml-pill ml-primary', t('m3uSave'));
      row.appendChild(save);
      ui.sheet.appendChild(row);
      save.addEventListener('click', function () {
        var rep = havePaths ? { from: from.value.trim(), to: to.value.trim() } : null;
        var entries = items.map(function (x) {
          return { secs: (x.RunTimeTicks || 0) / 1e7, artist: (x.Artists && x.Artists[0]) || x.AlbumArtist || '', title: x.Name || '', path: x.Path || '' };
        });
        try { if (rep) window.localStorage.setItem('ml.m3u', JSON.stringify(rep)); } catch (e) { /* ohne Merken */ }
        saveTextFile(pl.item.Name + '.m3u8', SPCore.toM3U(entries, rep), 'audio/x-mpegurl;charset=utf-8');
        ui.close();
        toast(t('m3uSaved'));
      });
    }, function () { if (ui.sheet.isConnected) { ui.close(); toast(t('m3uFail')); } });
  }
  /* ---------- Version 2.0: Weiterhören (serverseitig pro Benutzer) ----------
     Was gerade läuft (Warteschlange, aktueller Titel, Position, Herkunft) wird in den Anzeige-Einstellungen des Benutzers auf dem
     Jellyfin-Server gemerkt (Store, Schlüssel "resume"). Auf jedem Gerät steht dann in der unteren Wiedergabeleiste (am Handy über der unteren Leiste) die Leiste "Weiter hören":
     ein Tipp startet genau dort, wo man aufgehört hat - Playlist, Album, Mix, einzelner Titel oder Hörbuch. */
  (function () {
    var extra = {
      de: { resumeFailed: 'Fortsetzen hat nicht geklappt. Tippe noch einmal auf Play.', resumeSkipped: 'Dieser Titel lässt sich nicht abspielen. Weiter hören beginnt jetzt beim nächsten Titel.', resumeGone: 'Dieser Titel lässt sich nicht abspielen. Der gemerkte Stand wurde entfernt.' },
      en: { resumeFailed: 'Could not resume. Tap play to try again.', resumeSkipped: 'This track cannot be played. Resume now starts at the next track.', resumeGone: 'This track cannot be played. The remembered position was removed.' }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  var Resume = (function () {
    var KEY = 'resume', MAX_IDS = 600, SAVE_EVERY = 20000;
    var cur = null, loadP = null;
    var expectId = '', expectUntil = 0;
    var lastSig = '', lastPaused = null, lastSaveAt = 0, lastSaved = '', want = null, timer = null, hooked = false;

    function valid(v) { return !!(v && typeof v === 'object' && typeof v.ids === 'string' && v.ids.length >= 32 && typeof v.i === 'number'); }
    function load(force) {
      if (!loadP || force) loadP = Store.get(KEY, null, !!force).then(function (v) { cur = valid(v) ? v : null; ML.dlog('Weiter hoeren: Stand ' + (cur ? 'gelesen (Nr. ' + (cur.i + 1) + ', ' + String(cur.title || '').slice(0, 24) + ', Fehler ' + (cur.fails || 0) + ')' : 'leer')); return cur; }, function () { ML.dlog('Weiter hoeren: Stand nicht lesbar'); return cur; });
      return loadP;
    }
    function idList(v) { return String(v.ids || '').split(',').filter(function (x) { return ID_RE.test(x); }); }

    // Aus dem Zustand des Players wird der Stand zum Speichern; sehr lange Warteschlangen werden auf ein Fenster um den Titel gekürzt.
    function pack(s) {
      var ids = s.ids.slice(), i = clamp(s.i, 0, Math.max(0, ids.length - 1));
      if (ids.length > MAX_IDS) {
        var from = clamp(i - 20, 0, ids.length - MAX_IDS);
        ids = ids.slice(from, from + MAX_IDS); i -= from;
      }
      return {
        v: 1, ids: ids.join(','), i: i, pos: Math.round((s.pos || 0) * 10) / 10, dur: Math.round((s.dur || 0) * 10) / 10,
        ctx: s.ctx || '', name: s.name || '', title: s.title || '', artist: s.artist || '', album: s.album || '', cid: nid(s.cid || ''),
        cat: s.cat || '', paused: !!s.paused, ts: Date.now(), dev: s.dev || ''
      };
    }
    // Kennt die Sitzung die Warteschlange nicht (z. B. gerade neu geoeffnete App), steht im Stand nur der laufende Titel. Dann bleibt die
    // gemerkte vollstaendige Warteschlange erhalten, wenn dieser Titel darin vorkommt.
    function keepQueue(rec, s) {
      if (!s || !s.single || !cur || !valid(cur)) return rec;
      var old = idList(cur), at = old.indexOf(s.ids[0]);
      if (at < 0 || old.length < 2) return rec;
      rec.ids = old.join(','); rec.i = at;
      if (!rec.ctx && cur.ctx) { rec.ctx = cur.ctx; rec.name = rec.name || cur.name; }
      return rec;
    }
    function save(force) {
      clearTimeout(timer); timer = null;
      var s = want;
      if (!s || (Net && Net.offline())) return Promise.resolve();
      var rec = keepQueue(pack(s), s);
      var text = JSON.stringify(rec);
      lastSaveAt = Date.now();
      if (text === lastSaved && !force) return Promise.resolve();
      lastSaved = text;
      cur = rec; loadP = Promise.resolve(rec);
      return Store.set(KEY, rec).then(null, function () { lastSaved = ''; });
    }
    // Wird vom Player bei jeder Abfrage der Sitzung aufgerufen. Sofort speichern nur bei Titel-/Listenwechsel und Pause/Weiter
    // (leicht verzögert), sonst höchstens alle 20 Sekunden.
    function note(s) {
      if (!s || !s.ids || !s.ids.length) return;
      // Nach einem neuen Start zeigt die Sitzung kurz noch den vorigen Titel; dieser Zustand wird nicht gemerkt.
      if (expectId) {
        if (nid(s.ids[clamp(s.i, 0, s.ids.length - 1)]) === expectId) expectId = '';
        else if (Date.now() < expectUntil) return;
        else expectId = '';
      }
      want = s;
      var sig = s.ids.length + '|' + s.ids[clamp(s.i, 0, s.ids.length - 1)] + '|' + s.ctx;
      var changed = sig !== lastSig || s.paused !== lastPaused;
      lastSig = sig; lastPaused = s.paused;
      if (changed) { clearTimeout(timer); timer = setTimeout(function () { var w = want || s, r = keepQueue(pack(w), w), a = idList(r); ML.dlog('Merken: Titel ' + a[r.i] + ' (Nr. ' + (r.i + 1) + '/' + a.length + ')' + (r.paused ? ' pausiert' : '')); save(false); }, 1500); return; }
      if (!s.paused && Date.now() - lastSaveAt >= SAVE_EVERY && !timer) timer = setTimeout(function () { save(false); }, 0);
    }
    // Beim Schließen der Seite: letzter Stand lokal und, wenn möglich, noch zum Server
    function flush() {
      var s = want;
      if (!s || (Net && Net.offline())) return;
      var rec = keepQueue(pack(s), s);
      cur = rec;
      Store.beacon(KEY, rec);
    }
    function hook() {
      if (hooked) return; hooked = true;
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) { if (want) { flush(); save(true); } }
      });
    }
    // Ein neuer Start laeuft: bis dieser Titel in der Sitzung steht, wird der Stand der Sitzung nicht gemerkt.
    function starting() { return !running && !!expectId && Date.now() < expectUntil; }
    function expect(id) { expectId = nid(id || ''); expectUntil = Date.now() + 15000; clearTimeout(timer); timer = null; }
    function clear() {
      want = null; cur = null; loadP = Promise.resolve(null); lastSaved = '';
      return Store.set(KEY, null);
    }

    // Stand wieder abspielen: Warteschlange ab dem gemerkten Titel, der erste Titel startet an der gemerkten Position.
    // Steht nur ein Titel im Stand (aeltere Staende, unbekannte Warteschlange), aber die Herkunft ist eine Playlist oder ein Album,
    // wird deren Titelliste neu geladen, damit nach dem Titel weitergespielt wird.
    function fullQueue(v, ids) {
      var cur0 = ids[clamp(v.i, 0, ids.length - 1)];
      if (ids.length > 1 || !v.ctx || !cur0) return Promise.resolve({ ids: ids, i: clamp(v.i, 0, ids.length - 1) });
      var ctx = String(v.ctx), req = null;
      if (/^album:/.test(ctx) && ID_RE.test(ctx.slice(6))) req = call('GET', 'Items', { ParentId: ctx.slice(6), IncludeItemTypes: 'Audio', SortBy: 'ParentIndexNumber,IndexNumber,SortName', UserId: uid(), Fields: '', EnableImages: false, EnableUserData: false, Limit: 1500 });
      else if (ID_RE.test(ctx)) req = call('GET', 'Playlists/' + ctx + '/Items', { UserId: uid(), Fields: '', EnableImages: false, EnableUserData: false, Limit: 3000 });
      if (!req) return Promise.resolve({ ids: ids, i: 0 });
      return req.then(function (r) {
        var list = ((r && r.Items) || []).map(function (x) { return nid(x.Id); }).filter(function (x) { return ID_RE.test(x); });
        var at = list.indexOf(cur0);
        return at >= 0 ? { ids: list, i: at } : { ids: ids, i: 0 };
      }, function () { return { ids: ids, i: 0 }; });
    }
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    // Die Sitzung dieses Geraets: direkt nach dem Oeffnen der App meldet der Web-Client seine Faehigkeiten (und oeffnet die Verbindung zum Server)
    // etwas spaeter. Vorher an die Sitzung geschickte Abspielbefehle gehen ins Leere - deshalb hier kurz warten, bis sie fernsteuerbar ist.
    function readySession(tries) {
      // Steuert der Player ein anderes Geraet, gehen die Befehle dorthin (wie getSession); sonst die eigene Sitzung direkt abfragen
      // (ohne das innere Warten von getSession: sonst vervielfachen sich die Wartezeiten auf fast eine Minute).
      var remote = null;
      try { remote = Player.targetId(); } catch (e) { remote = null; }
      if (remote) return Promise.resolve({ Id: remote, remote: true });
      return mySession().then(function (s) { return s; }, function () { return null; }).then(function (s) {
        if (s && s.SupportsRemoteControl !== false) { sessCache = { at: Date.now(), s: s }; return s; }
        if (tries <= 0) { noRemoteAt = Date.now(); ML.dlog('Fortsetzen: Sitzung bleibt ohne Fernsteuerung'); return s; }
        if (tries === 5 || tries === 3) ML.dlog('Fortsetzen: warte auf Fernsteuerung');
        return wait(800).then(function () { return readySession(tries - 1); });
      });
    }
    // Falls der Client die Startposition ignoriert hat: nach kurzer Zeit nachspulen.
    function fixPosition(pos) {
      if (!(pos >= 10)) return Promise.resolve();
      return wait(2000).then(function () { return Player.sessionNow(); }).then(function (s) {
        var ticks = s && s.PlayState && s.PlayState.PositionTicks;
        if (typeof ticks !== 'number' || ticks / 1e7 >= pos - 5) return null;
        return withSession(function (se) { return sessionCall(se, 'Playing/Seek', { seekPositionTicks: Math.round(pos * 1e7) }); });
      }).then(null, function () { /* Position ist nur eine Zugabe */ });
    }
    // Ein Versuch: Sitzung abwarten, Warteschlange starten, pruefen, dass der Titel wirklich laeuft. Bis zu drei Versuche.
    // Startet der Benutzer waehrenddessen etwas anderes (playGen zaehlt jeden Start), bricht Weiter hoeren ab und mischt sich nicht mehr ein.
    // Ab dem zweiten Versuch wird die Sitzung vorher gestoppt: ein haengender Titel im Web-Client blockiert sonst jeden weiteren Befehl.
    function attempt(v, q, pos, n, ctl) {
      function gone() { return playGeneration() !== ctl.gen; }
      var first = n > 0 ? withSession(function (s) { return sessionCall(s, 'Playing/Stop'); }).then(function () { return wait(900); }, function () { /* kein Stopp noetig */ }) : Promise.resolve();
      return first.then(function () { return readySession(n === 0 ? 5 : 3); }).then(function () {
        if (gone()) return 'cancelled';
        ML.dlog('Fortsetzen: Versuch ' + (n + 1) + ' (' + q.ids[q.i] + ' ab ' + Math.round(pos) + ' s)');
        var pr = playIds(q.ids, q.i, { positionTicks: pos * 1e7, ctx: v.ctx || '', name: v.name || '', quiet: true });
        ctl.gen = playGeneration();
        return pr;
      }).then(function (ok) {
        if (ok === 'cancelled') return 'cancelled';
        if (ok === false) return 'cmdfail';   // der Befehl kam nicht an (Netz, Sitzung): liegt nicht am Titel
        return waitForPlaying(q.ids[q.i], 10);
      }).then(function (playing) {
        if (playing === 'cancelled' || playing === 'cmdfail') return playing;
        if (playing) return fixPosition(pos).then(function () { return true; });
        if (n >= 2) return 'noplay';   // Befehl kam an, der Titel laeuft aber nicht
        if (gone()) return 'cancelled';
        return wait(1200).then(function () { return gone() ? 'cancelled' : attempt(v, q, pos, n + 1, ctl); });
      });
    }
    // Schlaegt Weiter hoeren zweimal hintereinander fuer denselben Titel fehl, wird er uebersprungen (sonst bleibt der Stand an einem
    // nicht abspielbaren Titel haengen und die Leiste bietet ihn immer wieder an).
    function failed(v) {
      var base = cur && cur.ids === v.ids && cur.i === v.i ? cur : v;
      var n = (base.fails || 0) + 1;
      var rec = {}; Object.keys(base).forEach(function (k) { rec[k] = base[k]; });
      if (n < 2) {
        rec.fails = n; rec.ts = Date.now();
        cur = rec; loadP = Promise.resolve(rec);
        ML.dlog('Fortsetzen fehlgeschlagen (1. Mal fuer diesen Titel)');
        Store.set(KEY, rec).then(null, function () { /* naechstes Mal */ });
        toast(t('resumeFailed'));
        return Promise.resolve();
      }
      var list = idList(rec), nextAt = rec.i + 1;
      if (nextAt >= list.length) {
        ML.dlog('Fortsetzen fehlgeschlagen (2. Mal), kein weiterer Titel: Stand entfernt');
        toast(t('resumeGone'));
        return clear();
      }
      return call('GET', 'Items', { Ids: list[nextAt], UserId: uid(), Fields: '' }).then(function (r) {
        var it = r && r.Items && r.Items[0];
        if (!it) throw new Error('weg');
        rec.i = nextAt; rec.pos = 0; rec.dur = 0; rec.fails = 0; rec.ts = Date.now();
        rec.title = it.Name || ''; rec.artist = (it.Artists && it.Artists[0]) || it.AlbumArtist || ''; rec.album = it.Album || ''; rec.cid = nid(it.AlbumId || it.Id);
        cur = rec; loadP = Promise.resolve(rec); lastSaved = JSON.stringify(rec);
        ML.dlog('Fortsetzen fehlgeschlagen (2. Mal): Titel uebersprungen, weiter mit ' + list[nextAt]);
        toast(t('resumeSkipped'));
        return Store.set(KEY, rec).then(null, function () { lastSaved = ''; });
      }, function () {
        ML.dlog('Fortsetzen fehlgeschlagen (2. Mal), naechster Titel nicht lesbar: Stand entfernt');
        toast(t('resumeGone'));
        return clear();
      });
    }
    var running = null;
    function play(v) {
      if (running) return running;   // ein zweiter Tipp waehrend des Startens tut nichts
      var ids = idList(v);
      if (!ids.length) return Promise.resolve(false);
      var pos = v.pos || 0;
      if (v.dur && pos > v.dur - 5) pos = 0;   // am Ende des Titels beginnt er wieder von vorn
      var ctl = { gen: playGeneration() };
      ML.dlog('Fortsetzen: Start (' + ids.length + ' Titel, Nr. ' + (clamp(v.i, 0, ids.length - 1) + 1) + ', ' + String(v.title || '').slice(0, 30) + ')');
      running = fullQueue(v, ids).then(function (q) { return attempt(v, q, pos, 0, ctl); }).then(null, function (e) { ML.dlog('Fortsetzen: Fehler ' + (e && (e.message || e.status))); return false; }).then(function (ok) {
        running = null; expectId = ''; setBusy(false);
        if (ok === 'cancelled') { ML.dlog('Fortsetzen abgebrochen: es wurde etwas anderes gestartet'); repaint(); return false; }
        if (ok === true) { ML.dlog('Fortsetzen: Titel laeuft'); if (cur && cur.fails) { cur.fails = 0; } repaint(); return true; }
        var done;
        if (ok === 'noplay' && !Net.offline()) done = failed(v);
        else { ML.dlog('Fortsetzen fehlgeschlagen (' + (ok === 'cmdfail' ? 'Befehl kam nicht an' : 'Fehler oder offline') + ')'); toast(t('resumeFailed')); done = Promise.resolve(); }
        repaint();
        return Promise.resolve(done).then(function () { repaint(); return false; });
      });
      setBusy(true);   // erst jetzt gilt "laeuft": der Player zeigt den Ladekreis
      return running;
    }

    /* ---------- Anzeige im normalen Player ---------- */
    var lastRefresh = 0, started = false;
    // Der Stand, den der Player anzeigen darf: gueltig, nicht aelter als 90 Tage, nicht offline
    function ghost() {
      var v = cur;
      if (!v || !valid(v) || !idList(v).length || (Net && Net.offline()) || Date.now() - (v.ts || 0) > 90 * 86400000) return null;
      return v;
    }
    function repaint() { try { Player.repaint(); } catch (e) { /* Player noch nicht bereit */ } }
    function setBusy(on) { repaint(); }
    // Stand vom Server neu lesen (z. B. nach dem Wechsel zurueck in die App), ohne einen neueren lokalen Stand zu ueberschreiben.
    function refresh() {
      if (Net && Net.offline()) return Promise.resolve();
      lastRefresh = Date.now();
      return Store.get(KEY, null, true).then(function (v) {
        if (valid(v)) { if (!cur || (v.ts || 0) >= (cur.ts || 0)) { cur = v; loadP = Promise.resolve(v); } }
        else if (!v && cur && !want) { cur = null; loadP = Promise.resolve(null); }
        repaint();
      }, function () { /* naechster Versuch */ });
    }
    function init() {
      hook();
      if (started) return;
      started = true;
      load().then(repaint);
    }
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && started && !running && Date.now() - lastRefresh > 15000) refresh();
    });
    window.addEventListener('online', function () { if (started && !running) refresh(); });
    return { starting: starting, expect: expect, load: load, refresh: refresh, note: note, flush: flush, save: save, init: init, play: play, clear: clear, ghost: ghost, busy: function () { return !!running; }, get: function () { return cur; }, hook: hook };
  })();
  /* ---------- Version 2.0: Intelligente Playlists, Genres, Statistik, ähnliche Künstler, Einschlaf-Timer ----------
     Alles läuft im Browser über Jellyfins offizielle Schnittstellen (Items, Genres, Artists/{id}/Similar); die Regeln der intelligenten
     Playlists liegen pro Benutzer im Store (Anzeige-Einstellungen auf dem Server), gelten also auf jedem Gerät. */
  (function () {
    var extra = {
      de: {
        homeSmart: 'Intelligente Playlists', homeSmartSub: 'Regeln statt fester Titel – die Liste füllt sich von selbst',
        homeGenres: 'Genres', homeGenresAll: 'Alle anzeigen', seeAll: 'Alle anzeigen', dupTitle: 'Doppelte Dateien', dupIntro: 'Sucht in der Musikbibliothek nach Dateien, die in den gewählten Merkmalen übereinstimmen. Ein Tipp auf eine Datei öffnet ihr Album; der rote Papierkorb löscht die Datei nach einer Warnung von der Festplatte.', dupCTitle: 'Titel', dupCArtist: 'Künstler', dupCAlbum: 'Album', dupCDur: 'Dauer (auf die Sekunde)', dupStart: 'Suche starten', dupAgain: 'Erneut suchen', dupReading: '{0} Titel gelesen …', dupFound: '{0} doppelte Titel in {1} Dateien (von {2} Titeln).', dupNone: 'Keine doppelten Dateien gefunden ({0} Titel geprüft).', albSortBy: 'Sortieren', albSort_auto: 'Automatisch (Folgennummer, sonst neueste)', albSort_num: 'Folgennummer', albSort_new: 'Neueste zuerst', albSort_old: 'Älteste zuerst', albSort_az: 'A–Z',
        setTitle: 'Music Look Einstellungen', setSearch: 'Einstellungen durchsuchen', setByAdmin: 'vom Administrator festgelegt', setLocked: 'Diese Einstellung ist gesperrt.',
      setDevice: 'Nur auf diesem Gerät', setReset: 'Zurücksetzen', setResetGroup: 'Gruppe zurücksetzen', setResetText: 'Alle Einstellungen in „{0}“ auf die Vorgabe zurücksetzen?',
      setResetAll: 'Alles zurücksetzen', setResetAllText: 'Alle Einstellungen auf die Vorgabe zurücksetzen?', setExport: 'Sichern', setImport: 'Einlesen', setImported: '{0} Einstellungen eingelesen',
      setBadFile: 'Das ist keine gültige Einstellungs-Datei.', setMore: 'Mehr Einstellungen', setLess: 'Weniger', setNothing: 'Nichts gefunden', setPreview: 'Vorschau: so sehen Titel und Knöpfe aus',
      setStatsRec: 'Hörstatistik aufzeichnen an/aus', setRecOn: 'Aufzeichnung ist an', setRecOff: 'Aufzeichnung ist aus', setStatsDel: 'Hörstatistik löschen',
      setStatsDelText: 'Deine gespeicherte Hörstatistik wird vom Server gelöscht.', setDeleted: 'Gelöscht', sleepUsual: 'Vorgabe: {0} Minuten', offLimit: 'Speichergrenze erreicht. Entferne Downloads oder erhöhe die Grenze in den Einstellungen.',
      previewBtn: 'Reinhören', previewTip: 'Hör in die Songs dieses Künstlers rein', previewStop: 'Vorschau stoppen ({0}/{1})',
        aliasMenu: 'Such-Aliasse', aliasTitle: 'Such-Aliasse', aliasIntro: 'Begriffe, die bei der Suche dasselbe bedeuten. Pro Zeile eine Gruppe, die Begriffe durch Komma getrennt, z. B. „drei ???, drei Fragezeichen“. Die Suche findet dann beide Schreibweisen, in beide Richtungen.', aliasPh: 'drei ???, drei Fragezeichen', aliasAdd: 'Alias hinzufügen', aliasSaved: 'Such-Aliasse gespeichert',
        dupDelTitle: 'Datei wirklich löschen?', dupDelWarn: 'Achtung: Damit löschst du die Musikdatei endgültig von der Festplatte des Servers. Das lässt sich nicht rückgängig machen.', dupThis: 'Wird gelöscht', dupKeep: 'Bleibt', dupSwitchDel: 'Stattdessen löschen', dupSwitchKeep: 'Doch behalten', dupDeleteN: '{0} Dateien löschen', durH: '{0} Std.', durM: '{0} Min.', durS: '{0} Sek.', delFileFolder: 'Datei gelöscht, dazu Cover und der leere Albumordner', delFilesDone: '{0} Dateien gelöscht', dupSize: 'Größe', dupLen: 'Länge', dupBit: 'Qualität', dupFmt: 'Format', dupDiff: 'Unterschiede (Bleibt ↔ Wird gelöscht):', dupNoDiff: 'Keine Unterschiede bei Größe, Länge und Qualität.',
        dupCapped: 'Es werden nur die ersten {0} Gruppen angezeigt. Wähle mehr Merkmale, um die Liste einzugrenzen.', follow: 'Folgen', following: 'Folge ich', followOn: 'Du folgst jetzt {0}.', followOff: 'Du folgst {0} nicht mehr.', followFail: 'Folgen ist fehlgeschlagen. Prüfe die Verbindung und versuche es noch einmal.', shelfGone: 'Diese Ansicht gibt es nach dem Neuladen der Seite nicht mehr. Öffne die Reihe bitte noch einmal.',
        smartTitle: 'Intelligente Playlists', smartLabel: 'Intelligente Playlist', smartNew: 'Neue intelligente Playlist', smartEdit: 'Regeln bearbeiten',
        smartIntro: 'Eine intelligente Playlist hat keine festen Titel, sondern Regeln. Bei jedem Öffnen sucht sie die passenden Titel in deiner Musik.',
        smartName: 'Name', smartNamePh: 'z. B. Ungehörte Rocksongs', smartGenres: 'Genres (ein Treffer genügt, keine Auswahl = alle)', smartYears: 'Erscheinungsjahr',
        smartFrom: 'von', smartTo: 'bis', smartState: 'Titel', smartSort: 'Sortierung', smartLimit: 'Höchstens',
        stAll: 'Alle', stFav: 'Lieblingssongs', stNew: 'Noch nicht gehört', stPlayed: 'Schon gehört',
        soRandom: 'Zufällig', soAdded: 'Neu hinzugefügt', soPlays: 'Meistgespielt', soRecent: 'Zuletzt gespielt', soName: 'Name', soYear: 'Jahr (neu zuerst)',
        smartSave: 'Speichern', smartDelete: 'Löschen', smartDeleteText: '„{0}“ wird gelöscht. Deine Musik bleibt unverändert.', smartRefresh: 'Neu zusammenstellen',
        smartToPlaylist: 'Als normale Playlist speichern', smartSaved: 'Gespeichert', smartSaveFail: 'Konnte nicht gespeichert werden. Prüfe die Verbindung und versuche es noch einmal.', smartDeleted: 'Gelöscht',
        smartEmpty: 'Keine Titel passen zu diesen Regeln.', smartNone: 'Noch keine intelligente Playlist.', smartNeedName: 'Bitte einen Namen eingeben.',
        smartRule: 'Genre: {0}', smartRuleYears: 'Jahre: {0}', smartRuleNew: 'ungehört', smartRuleFav: 'Lieblingssongs', smartRulePlayed: 'schon gehört', smartRuleAll: 'ganze Bibliothek',
        smartPickGenres: 'Genres werden geladen …',
        genresTitle: 'Genres', genresSub: 'Stöbere nach Stilrichtungen in deiner Musik', genreLabel: 'Genre', genresNone: 'Keine Genres gefunden. Sie stammen aus den Tags deiner Musikdateien.',
        genreSongs: '{0} Titel',
        statsTitle: 'Statistik', statsSub: 'Was du am meisten hörst – aus den Wiedergabezählern von Jellyfin für dein Konto',
        statPlays: 'Wiedergaben', statTime: 'Hörzeit', statTracks: 'verschiedene Titel', statLiked: 'Lieblingssongs', statLib: 'Titel in der Bibliothek',
        gapTitle: 'Lücken überspringen', gapSub: 'Überspringt Stille am Anfang und Ende der Titel. Gemessen wird sie von der geplanten Aufgabe „Music Look: Lücken …“ des Servers (Dashboard → Geplante Aufgaben).', gapMeasured: 'Bisher gemessen: {0} Titel.', gapNoServer: 'Server antwortet nicht.',
        statTabSkips: 'Überspringen', statSkipRate: 'Überspringquote', statSkipRateSub: '{0} von {1} Titeln früh weitergeschaltet',
        statAutoTitle: 'Statistik fürs Autoplay nutzen', statAutoSub: 'Beim automatischen Weiterspielen kommen Lieblinge und oft Gehörtes zuerst, oft Übersprungenes wird ausgelassen.',
        statSkipHours: 'Wann du überspringst', statSkipHoursSub: 'Wiedergaben (grün) und Überspringen (rot) nach Uhrzeit',
        statSkipTop: 'Meist übersprungen', statSkipNone: 'Noch keine Daten. Ab jetzt wird gezählt, ob du einen Titel zu Ende hörst oder früher weiterschaltest – das braucht etwas Zeit.',
        statSkipLine: '{0}× übersprungen, {1}× zu Ende gehört', statSkipAfter: 'meist nach {0} s', statSkipEarly: 'oft schon in den ersten 10 s',
        statSkipOthersAll: 'Auch {0} von {1} anderen Konten überspringen ihn', statSkipOnlyYou: 'Nur du überspringst diesen Titel',
        statRecTitle: 'Hörverhalten aufzeichnen', statRecSub: 'Music Look merkt sich auf deinem Server, welche Titel du zu Ende hörst oder überspringst. Die Wiedergabezahlen von Jellyfin selbst bleiben davon unberührt.',
        statDelete: 'Meine Hördaten löschen', statDeleteText: 'Alles, was Music Look über dein Hörverhalten gespeichert hat, wird gelöscht. Das lässt sich nicht rückgängig machen.', statDeleted: 'Hördaten gelöscht', statRecFail: 'Das hat nicht geklappt. Prüfe die Verbindung und versuche es noch einmal.',
        statSkipNoServer: 'Der Server kennt diese Funktion noch nicht (Plugin aktualisieren).', statSkipOthers: 'Andere Konten: nur als Zahl ohne Namen, und erst ab 3 Konten.',
        statTopTracks: 'Top-Titel', statTopArtists: 'Top-Künstler', statTopGenres: 'Top-Genres', statDecades: 'Jahrzehnte', statRecent: 'Zuletzt gehört',
        statPlayTop: 'Top-Titel abspielen', statEmpty: 'Noch keine gespielten Titel. Sobald du Musik gehört hast, erscheint hier deine Statistik.',
        statNote: 'Ausgewertet: {0} gespielte Titel.', statCapped: ' (die {0} meistgespielten)', statTimes: '{0}×', statDays: '{0} Std.', statHM: '{0} Std. {1} Min.', statMin: '{0} Min.',
        similarArtists: 'Ähnliche Künstler',
        sleepTitle: 'Einschlaf-Timer', sleepMenu: 'Einschlaf-Timer', sleepIntro: 'Die Wiedergabe wird nach der gewählten Zeit pausiert (die letzten Sekunden leiser).',
        sleepMin: '{0} Minuten', sleepEnd: 'Am Ende des Titels', sleepOff: 'Timer ausschalten', sleepSet: 'Pause in {0} Min.', sleepSetEnd: 'Pause am Ende des Titels',
        sleepDone: 'Einschlaf-Timer: Wiedergabe pausiert', sleepCancelled: 'Timer aus', sleepActive: 'Läuft noch {0}', sleepActiveEnd: 'Pause am Ende des Titels',
        fromSmartCtx: 'Wiedergabe aus intelligenter Playlist', fromGenreCtx: 'Wiedergabe aus Genre'
      },
      en: {
        homeSmart: 'Smart playlists', homeSmartSub: 'Rules instead of fixed tracks – the list fills itself',
        homeGenres: 'Genres', homeGenresAll: 'Show all', seeAll: 'Show all', dupTitle: 'Duplicate files', dupIntro: 'Searches the music library for files that match in the chosen properties. Tapping a file opens its album; the red trash can deletes the file from the hard disk after a warning.', dupCTitle: 'Title', dupCArtist: 'Artist', dupCAlbum: 'Album', dupCDur: 'Length (to the second)', dupStart: 'Start search', dupAgain: 'Search again', dupReading: '{0} tracks read …', dupFound: '{0} duplicate tracks in {1} files (of {2} tracks).', dupNone: 'No duplicate files found ({0} tracks checked).', albSortBy: 'Sort', albSort_auto: 'Automatic (episode number, else newest)', albSort_num: 'Episode number', albSort_new: 'Newest first', albSort_old: 'Oldest first', albSort_az: 'A–Z',
        setTitle: 'Music Look settings', setSearch: 'Search settings', setByAdmin: 'set by the administrator', setLocked: 'This setting is locked.',
      setDevice: 'This device only', setReset: 'Reset', setResetGroup: 'Reset group', setResetText: 'Reset all settings in "{0}" to their defaults?',
      setResetAll: 'Reset all', setResetAllText: 'Reset all settings to their defaults?', setExport: 'Export', setImport: 'Import', setImported: '{0} settings imported',
      setBadFile: 'This is not a valid settings file.', setMore: 'More settings', setLess: 'Fewer', setNothing: 'Nothing found', setPreview: 'Preview: this is how tracks and buttons look',
      setStatsRec: 'Listening statistics on/off', setRecOn: 'Recording is on', setRecOff: 'Recording is off', setStatsDel: 'Delete listening statistics',
      setStatsDelText: 'Your stored listening statistics will be deleted from the server.', setDeleted: 'Deleted', sleepUsual: 'Default: {0} minutes', offLimit: 'Storage limit reached. Remove downloads or raise the limit in the settings.',
      previewBtn: 'Preview', previewTip: 'Listen to a short preview of this artist\'s songs', previewStop: 'Stop preview ({0}/{1})',
        aliasMenu: 'Search aliases', aliasTitle: 'Search aliases', aliasIntro: 'Terms that mean the same thing when searching. One group per line, terms separated by commas, e.g. "drei ???, drei Fragezeichen". Searching for one finds both spellings, in both directions.', aliasPh: 'drei ???, drei Fragezeichen', aliasAdd: 'Add alias', aliasSaved: 'Search aliases saved',
        dupDelTitle: 'Really delete this file?', dupDelWarn: 'Warning: this permanently deletes the music file from the server\'s hard disk. This cannot be undone.', dupThis: 'Will be deleted', dupKeep: 'Stays', dupSwitchDel: 'Delete this one instead', dupSwitchKeep: 'Keep after all', dupDeleteN: 'Delete {0} files', durH: '{0} h', durM: '{0} min', durS: '{0} s', delFileFolder: 'File deleted, along with the cover and the empty album folder', delFilesDone: '{0} files deleted', dupSize: 'Size', dupLen: 'Length', dupBit: 'Quality', dupFmt: 'Format', dupDiff: 'Differences (Stays ↔ Will be deleted):', dupNoDiff: 'No differences in size, length or quality.',
        dupCapped: 'Only the first {0} groups are shown. Choose more properties to narrow the list.', follow: 'Follow', following: 'Following', followOn: 'You now follow {0}.', followOff: 'You no longer follow {0}.', followFail: 'Could not follow. Check the connection and try again.', shelfGone: 'This view is gone after reloading the page. Please open the row again.',
        smartTitle: 'Smart playlists', smartLabel: 'Smart playlist', smartNew: 'New smart playlist', smartEdit: 'Edit rules',
        smartIntro: 'A smart playlist has no fixed tracks, only rules. Each time you open it, it looks up the matching tracks in your music.',
        smartName: 'Name', smartNamePh: 'e.g. Unheard rock songs', smartGenres: 'Genres (one match is enough, none = all)', smartYears: 'Release year',
        smartFrom: 'from', smartTo: 'to', smartState: 'Tracks', smartSort: 'Sort by', smartLimit: 'At most',
        stAll: 'All', stFav: 'Liked songs', stNew: 'Not heard yet', stPlayed: 'Already heard',
        soRandom: 'Random', soAdded: 'Recently added', soPlays: 'Most played', soRecent: 'Recently played', soName: 'Name', soYear: 'Year (newest first)',
        smartSave: 'Save', smartDelete: 'Delete', smartDeleteText: '“{0}” will be deleted. Your music stays untouched.', smartRefresh: 'Refresh selection',
        smartToPlaylist: 'Save as regular playlist', smartSaved: 'Saved', smartSaveFail: 'Could not be saved. Check the connection and try again.', smartDeleted: 'Deleted',
        smartEmpty: 'No tracks match these rules.', smartNone: 'No smart playlist yet.', smartNeedName: 'Please enter a name.',
        smartRule: 'Genre: {0}', smartRuleYears: 'Years: {0}', smartRuleNew: 'unheard', smartRuleFav: 'liked songs', smartRulePlayed: 'already heard', smartRuleAll: 'whole library',
        smartPickGenres: 'Loading genres …',
        genresTitle: 'Genres', genresSub: 'Browse the styles in your music', genreLabel: 'Genre', genresNone: 'No genres found. They come from the tags of your music files.',
        genreSongs: '{0} tracks',
        statsTitle: 'Statistics', statsSub: 'What you listen to most – from Jellyfin’s play counters for your account',
        statPlays: 'Plays', statTime: 'Listening time', statTracks: 'different tracks', statLiked: 'Liked songs', statLib: 'Tracks in library',
        gapTitle: 'Skip gaps', gapSub: 'Skips silence at the start and end of tracks. The server\'s scheduled task "Music Look: gaps …" measures it (Dashboard → Scheduled Tasks).', gapMeasured: 'Measured so far: {0} tracks.', gapNoServer: 'Server does not answer.',
        statTabSkips: 'Skips', statSkipRate: 'Skip rate', statSkipRateSub: '{0} of {1} tracks left early',
        statAutoTitle: 'Use statistics for autoplay', statAutoSub: 'When music continues automatically, favourites and often-played tracks come first and often-skipped ones are left out.',
        statSkipHours: 'When you skip', statSkipHoursSub: 'Plays (green) and skips (red) by time of day',
        statSkipTop: 'Skipped most', statSkipNone: 'No data yet. From now on it is counted whether you finish a track or move on early – this takes some time.',
        statSkipLine: 'skipped {0}×, finished {1}×', statSkipAfter: 'usually after {0} s', statSkipEarly: 'often within the first 10 s',
        statSkipOthersAll: '{0} of {1} other accounts skip it too', statSkipOnlyYou: 'Only you skip this track',
        statRecTitle: 'Record listening habits', statRecSub: 'Music Look remembers on your server which tracks you finish or skip. The play counts of Jellyfin itself are not affected.',
        statDelete: 'Delete my listening data', statDeleteText: 'Everything Music Look has stored about your listening habits is deleted. This cannot be undone.', statDeleted: 'Listening data deleted', statRecFail: 'That did not work. Check the connection and try again.',
        statSkipNoServer: 'The server does not know this feature yet (update the plugin).', statSkipOthers: 'Other accounts: only as a number without names, and only from 3 accounts on.',
        statTopTracks: 'Top tracks', statTopArtists: 'Top artists', statTopGenres: 'Top genres', statDecades: 'Decades', statRecent: 'Recently played',
        statPlayTop: 'Play top tracks', statEmpty: 'No played tracks yet. Your statistics appear here once you have listened to music.',
        statNote: 'Analysed: {0} played tracks.', statCapped: ' (the {0} most played)', statTimes: '{0}×', statDays: '{0} h', statHM: '{0} h {1} min', statMin: '{0} min',
        similarArtists: 'Similar artists',
        sleepTitle: 'Sleep timer', sleepMenu: 'Sleep timer', sleepIntro: 'Playback pauses after the chosen time (the last seconds get quieter).',
        sleepMin: '{0} minutes', sleepEnd: 'At the end of the track', sleepOff: 'Turn timer off', sleepSet: 'Pause in {0} min', sleepSetEnd: 'Pause at the end of the track',
        sleepDone: 'Sleep timer: playback paused', sleepCancelled: 'Timer off', sleepActive: '{0} left', sleepActiveEnd: 'Pause at the end of the track',
        fromSmartCtx: 'Playing from smart playlist', fromGenreCtx: 'Playing from genre'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
    ICONS.tune = 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z';
    ICONS.moon = 'M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z';
    ICONS.chart = 'M5 9.2h3V19H5V9.2zM10.6 5h2.8v14h-2.8V5zm5.6 8H19v6h-2.8v-6z';
  })();

  /* ---------- Gemeinsame Helfer ---------- */
  function randomId() {
    var a = new Uint8Array(16), out = '';
    try { (window.crypto || window.msCrypto).getRandomValues(a); } catch (e) { for (var i = 0; i < 16; i++) a[i] = Math.floor(Math.random() * 256); }
    for (var k = 0; k < 16; k++) out += (a[k] < 16 ? '0' : '') + a[k].toString(16);
    return out;
  }
  function hueOf(text) {
    var h = 0, s = String(text || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }
  function auxHash(kind, k) { return homeHash() + (state.libraryId ? '&' : '?') + 'mlview=' + kind + (k ? '&mlk=' + k : ''); }
  function openAux(kind, k) { ensureLibrary().then(function () { go(auxHash(kind, k)); }); }
  function musicLibsOnly() {
    return loadLibraries().then(function (libs) { return musicLibIds(libs); }, function () { return []; });
  }

  /* ---------- Genres ---------- */
  var Genres = (function () {
    var cache = { at: 0, uid: '', list: null };
    // Jellyfin 12: "Genres" mit der Musikbibliothek als Eltern liefert Musik-Genres (der alte Pfad "MusicGenres" ist als veraltet markiert, dient als Rueckfall).
    function fetchFor(libId) {
      var p = { userId: uid(), SortBy: 'SortName', SortOrder: 'Ascending', IncludeItemTypes: 'Audio', EnableImages: false, Recursive: true };
      if (libId) p.ParentId = libId;
      return call('GET', 'Genres', p).then(function (r) { return (r && r.Items) || []; }).then(function (items) {
        if (items.length) return items;
        return call('GET', 'MusicGenres', p).then(function (r2) { return (r2 && r2.Items) || []; });
      });
    }
    // Schluessel, unter dem Schreibweisen als ein Genre gelten (Gross/Klein, Akzente, Trennzeichen, Reihenfolge bei "A/B")
    function cleanOf(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim(); }
    function keyOf(n) {
      var parts = String(n || '').split(/\s*[\/;,&|]\s*/).map(function (p) { return cleanOf(p).replace(/\s/g, ''); }).filter(Boolean);
      return parts.length ? parts.sort().join('|') : String(n || '').toLowerCase();
    }
    function list(force) {
      if (!force && cache.list && cache.uid === uid() && Date.now() - cache.at < 10 * 60000) return Promise.resolve(cache.list);
      return musicLibsOnly().then(function (ids) {
        return Promise.all((ids.length ? ids : [null]).map(function (id) { return fetchFor(id).catch(function () { return []; }); }));
      }).then(function (lists) {
        var byKey = {};
        [].concat.apply([], lists).forEach(function (g) {
          if (!g || !g.Name || !ID_RE.test(nid(g.Id))) return;
          var k = keyOf(g.Name), c = cleanOf(g.Name), n = g.SongCount || 0;
          var e = byKey[k] || (byKey[k] = { id: nid(g.Id), name: g.Name, songs: 0, ids: [], names: [], cl: {}, best: -1 });
          // Der Server filtert ueber den bereinigten Namen: gleiche bereinigte Namen liefern dieselben Titel (nicht doppelt zaehlen, eine Kennung genuegt)
          if (!e.cl[c]) { e.cl[c] = { n: n, id: nid(g.Id), name: g.Name }; } else if (n > e.cl[c].n) e.cl[c].n = n;
          if (n > e.best) { e.best = n; e.id = nid(g.Id); e.name = g.Name; }
        });
        var out = Object.keys(byKey).map(function (k) {
          var e = byKey[k]; e.songs = Object.keys(e.cl).reduce(function (a, c) { return a + e.cl[c].n; }, 0);
          e.ids = Object.keys(e.cl).map(function (c) { return e.cl[c].id; }); e.names = Object.keys(e.cl).map(function (c) { return e.cl[c].name; }); delete e.cl; delete e.best; return e;
        });
        out.sort(function (a, b) { return (b.songs - a.songs) || a.name.localeCompare(b.name); });
        cache = { at: Date.now(), uid: uid(), list: out };
        return out;
      });
    }
    // Titel eines Genres (zufaellig gemischt, bis 300)
    function tracks(id) {
      var all = (cache.list || []).filter(function (g) { return g.ids && g.ids.indexOf(id) >= 0; })[0];
      var gid = all ? all.ids.join('|') : id;
      return musicLibsOnly().then(function (ids) {
        var q = { GenreIds: gid, IncludeItemTypes: 'Audio', Recursive: true, SortBy: 'Random', Limit: 300, Fields: 'ParentId' };
        return perLibrary(ids, q, null, 300);
      }).then(function (items) { return shuffled(items).slice(0, 300); });
    }
    // Namen einer Auswahl samt allen zusammengefuehrten Schreibweisen (fuer Abfragen ueber den Genre-Namen)
    function expand(names) {
      var out = [];
      (names || []).forEach(function (n) {
        var k = keyOf(n), hit = ((cache.list || []).filter(function (g) { return keyOf(g.name) === k; })[0]);
        (hit ? hit.names : [n]).concat([n]).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
      });
      return out;
    }
    function card(g) {
      var b = btn('ml-genre-card');
      var h = hueOf(g.name);
      b.style.background = 'linear-gradient(135deg, hsl(' + h + ',55%,38%), hsl(' + ((h + 40) % 360) + ',60%,24%))';
      b.appendChild(el('span', 'ml-genre-name', g.name));
      if (g.songs) b.appendChild(el('span', 'ml-genre-count', t('genreSongs', g.songs)));
      b.addEventListener('click', function () { openMix('genre', g.id, 0, g.name); });
      return b;
    }
    return { list: list, tracks: tracks, card: card, expand: expand };
  })();

  /* ---------- Intelligente Playlists ---------- */
  var Smart = (function () {
    var KEY = 'smart', cache = null;
    var STATES = ['all', 'fav', 'new', 'played'], SORTS = ['random', 'added', 'plays', 'recent', 'name', 'year'], LIMITS = [25, 50, 100, 200, 500];
    function clean(r) {
      r = r || {};
      var y1 = parseInt(r.y1, 10), y2 = parseInt(r.y2, 10);
      return {
        id: ID_RE.test(String(r.id || '')) ? nid(r.id) : randomId(),
        name: String(r.name || '').trim().slice(0, 80),
        g: (Array.isArray(r.g) ? r.g : []).map(String).filter(Boolean).slice(0, 40),
        y1: y1 > 1000 && y1 < 3000 ? y1 : 0, y2: y2 > 1000 && y2 < 3000 ? y2 : 0,
        st: STATES.indexOf(r.st) >= 0 ? r.st : 'all',
        so: SORTS.indexOf(r.so) >= 0 ? r.so : 'random',
        n: LIMITS.indexOf(+r.n) >= 0 ? +r.n : 100
      };
    }
    function list(force) {
      if (cache && !force) return Promise.resolve(cache);
      return Store.get(KEY, [], !!force).then(function (v) {
        cache = (Array.isArray(v) ? v : []).map(clean).filter(function (r) { return r.name; });
        return cache;
      });
    }
    function saveRule(rule) {
      var r = clean(rule);
      return Store.update(KEY, [], function (cur) {
        var arr = (Array.isArray(cur) ? cur : []).map(clean), found = false;
        arr = arr.map(function (x) { if (x.id === r.id) { found = true; return r; } return x; });
        if (!found) arr.push(r);
        cache = arr;
        return arr;
      }).then(function () { return r; });
    }
    function remove(id) {
      return Store.update(KEY, [], function (cur) {
        var arr = (Array.isArray(cur) ? cur : []).map(clean).filter(function (x) { return x.id !== nid(id); });
        cache = arr;
        return arr;
      });
    }
    function byId(id) { return list().then(function (arr) { return arr.filter(function (r) { return r.id === nid(id); })[0] || null; }); }

    function summary(r) {
      var parts = [];
      if (r.g.length) parts.push(t('smartRule', r.g.slice(0, 3).join(', ') + (r.g.length > 3 ? ' …' : '')));
      if (r.y1 || r.y2) parts.push(t('smartRuleYears', (r.y1 || '…') + '–' + (r.y2 || '…')));
      if (r.st === 'new') parts.push(t('smartRuleNew')); else if (r.st === 'fav') parts.push(t('smartRuleFav')); else if (r.st === 'played') parts.push(t('smartRulePlayed'));
      return parts.length ? parts.join(' · ') : t('smartRuleAll');
    }
    var SORT_Q = {
      random: ['Random', 'Ascending'], added: ['DateCreated', 'Descending'], plays: ['PlayCount,SortName', 'Descending,Ascending'],
      recent: ['DatePlayed', 'Descending'], name: ['SortName', 'Ascending'], year: ['ProductionYear,SortName', 'Descending,Ascending']
    };
    function cmpFor(so) {
      function ud(x, k) { return (x.UserData && x.UserData[k]) || 0; }
      if (so === 'plays') return function (a, b) { return ud(b, 'PlayCount') - ud(a, 'PlayCount'); };
      if (so === 'recent') return function (a, b) { var x = (a.UserData && a.UserData.LastPlayedDate) || '', y = (b.UserData && b.UserData.LastPlayedDate) || ''; return x < y ? 1 : x > y ? -1 : 0; };
      if (so === 'added') return function (a, b) { var x = a.DateCreated || '', y = b.DateCreated || ''; return x < y ? 1 : x > y ? -1 : 0; };
      if (so === 'name') return function (a, b) { return String(a.Name || '').localeCompare(String(b.Name || '')); };
      if (so === 'year') return function (a, b) { return (b.ProductionYear || 0) - (a.ProductionYear || 0); };
      return null;
    }
    // Titel nach den Regeln: je Musikbibliothek eine Abfrage, danach gemeinsam sortiert und gekuerzt
    function tracks(rule) {
      var r = clean(rule);
      return musicLibsOnly().then(function (ids) {
        var q = { IncludeItemTypes: 'Audio', Recursive: true, Fields: 'ParentId,DateCreated', Limit: r.n };
        var s = SORT_Q[r.so] || SORT_Q.random;
        q.SortBy = s[0]; q.SortOrder = s[1];
        if (r.g.length) q.Genres = Genres.expand(r.g).join('|');
        if (r.y1 || r.y2) {
          var a = r.y1 || r.y2, b = r.y2 || r.y1, ys = [];
          if (a > b) { var tmp = a; a = b; b = tmp; }
          for (var y = a; y <= b && ys.length < 150; y++) ys.push(y);
          q.Years = ys.join(',');
        }
        if (r.st === 'fav') q.IsFavorite = true;
        else if (r.st === 'new') q.IsPlayed = false;
        else if (r.st === 'played') q.IsPlayed = true;
        return perLibrary(ids, q, cmpFor(r.so), r.so === 'random' ? 0 : r.n);
      }).then(function (items) {
        items = items.filter(function (i) { return i && ID_RE.test(String(i.Id || '')); });
        if (r.so === 'random') items = shuffled(items);
        return items.slice(0, r.n);
      });
    }

    function chips(parent, label, options, current, onPick, multi) {
      var box = el('div', 'ml-smart-group');
      box.appendChild(el('div', 'ml-smart-label', label));
      var row = el('div', 'ml-smart-chips');
      var sel = multi ? current : null;
      options.forEach(function (o) {
        var on = multi ? sel.indexOf(o.key) >= 0 : o.key === current;
        var c = btn('ml-chip' + (on ? ' ml-on' : ''), o.label);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
        c.addEventListener('click', function () {
          if (multi) {
            var i = sel.indexOf(o.key);
            if (i >= 0) sel.splice(i, 1); else sel.push(o.key);
            c.classList.toggle('ml-on', i < 0); c.setAttribute('aria-pressed', i < 0 ? 'true' : 'false');
          } else {
            ML.qsa('.ml-chip', row).forEach(function (x) { x.classList.remove('ml-on'); x.setAttribute('aria-pressed', 'false'); });
            c.classList.add('ml-on'); c.setAttribute('aria-pressed', 'true');
            onPick(o.key);
          }
        });
        row.appendChild(c);
      });
      box.appendChild(row);
      parent.appendChild(box);
      return row;
    }
    // Dialog zum Anlegen / Bearbeiten
    function edit(existing, done) {
      var r = clean(existing || {});
      var ui = makeSheet({ cls: 'ml-dialog ml-smart-edit', top: true, title: t('smartNew') });
      sheetTitle(ui, existing ? t('smartEdit') : t('smartNew'));
      ui.sheet.appendChild(el('div', 'ml-sheet-note', t('smartIntro')));
      var name = el('input', 'ml-field ml-field-box');
      name.type = 'text'; name.maxLength = 80; name.placeholder = t('smartNamePh'); name.value = r.name; name.setAttribute('autocomplete', 'off');
      name.setAttribute('aria-label', t('smartName'));
      ui.sheet.appendChild(name);
      var genreBox = el('div'); ui.sheet.appendChild(genreBox);
      genreBox.appendChild(el('div', 'ml-sheet-note', t('smartPickGenres')));
      Genres.list().then(function (gl) {
        if (!ui.sheet.isConnected) return;
        genreBox.textContent = '';
        if (!gl.length) return;
        var picked = r.g.slice();
        // bereits gewaehlte Genres bleiben auch dann sichtbar, wenn sie (noch) nicht in der Liste stehen
        var names = gl.map(function (g) { return g.name; });
        picked.forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); });
        r.g = picked;
        chips(genreBox, t('smartGenres'), names.map(function (n) { return { key: n, label: n }; }), picked, null, true);
      }, function () { genreBox.textContent = ''; });
      var yb = el('div', 'ml-smart-group');
      yb.appendChild(el('div', 'ml-smart-label', t('smartYears')));
      var yrow = el('div', 'ml-smart-years');
      var y1 = el('input', 'ml-field ml-field-box'), y2 = el('input', 'ml-field ml-field-box');
      [y1, y2].forEach(function (i) { i.type = 'number'; i.min = 1000; i.max = 2999; i.inputMode = 'numeric'; i.setAttribute('autocomplete', 'off'); });
      y1.placeholder = t('smartFrom'); y2.placeholder = t('smartTo');
      y1.setAttribute('aria-label', t('smartFrom')); y2.setAttribute('aria-label', t('smartTo'));
      y1.value = r.y1 || ''; y2.value = r.y2 || '';
      yrow.appendChild(y1); yrow.appendChild(el('span', 'ml-muted', '–')); yrow.appendChild(y2);
      yb.appendChild(yrow); ui.sheet.appendChild(yb);
      chips(ui.sheet, t('smartState'), [{ key: 'all', label: t('stAll') }, { key: 'fav', label: t('stFav') }, { key: 'new', label: t('stNew') }, { key: 'played', label: t('stPlayed') }], r.st, function (k) { r.st = k; });
      chips(ui.sheet, t('smartSort'), [{ key: 'random', label: t('soRandom') }, { key: 'added', label: t('soAdded') }, { key: 'plays', label: t('soPlays') }, { key: 'recent', label: t('soRecent') }, { key: 'name', label: t('soName') }, { key: 'year', label: t('soYear') }], r.so, function (k) { r.so = k; });
      chips(ui.sheet, t('smartLimit'), LIMITS.map(function (n) { return { key: n, label: String(n) }; }), r.n, function (k) { r.n = +k; });
      var row = el('div', 'ml-sheet-actions');
      var no = btn('ml-pill ml-flat', t('cancel'));
      var ok = btn('ml-pill ml-primary', t('smartSave'));
      no.addEventListener('click', function () { ui.close(); });
      ok.addEventListener('click', function () {
        var nm = name.value.trim();
        if (!nm) { toast(t('smartNeedName')); name.focus(); return; }
        r.name = nm; r.y1 = parseInt(y1.value, 10) || 0; r.y2 = parseInt(y2.value, 10) || 0;
        ok.disabled = true;
        saveRule(r).then(function (saved) { ui.close(); toast(t('smartSaved')); if (done) done(saved); }, function () { ok.disabled = false; toast(t('smartSaveFail')); });
      });
      add(row, no, ok);
      ui.sheet.appendChild(row);
      setTimeout(function () { try { name.focus({ preventScroll: true }); } catch (e) { name.focus(); } }, 150);
    }
    function confirmRemove(rule, done) {
      confirmSheet(t('smartDelete'), t('smartDeleteText', rule.name), t('smartDelete'), true).then(function (yes) {
        if (!yes) return;
        remove(rule.id).then(function () { toast(t('smartDeleted')); if (done) done(); }, function () { toast(t('smartSaveFail')); });
      });
    }
    function tile(r) {
      var h = hueOf(r.name);
      var c = el('div', 'ml-cover ml-tile-cover ml-smart-cover');
      c.style.background = 'linear-gradient(135deg, hsl(' + h + ',50%,36%), hsl(' + ((h + 60) % 360) + ',55%,22%))';
      c.appendChild(icon('tune', 'ml-smart-ic'));
      var key = mixKey('smart', r.id);
      mixTitles[key] = r.name;
      return tile_({ ctx: key, title: r.name, sub: summary(r), coverEl: c, onClick: function () { openMix('smart', r.id, 0, r.name); },
        play: function () { pressCtx(key, function () { return playMix('smart', r.id, 'smartEmpty'); }); } });
    }
    function newTile() {
      var c = el('div', 'ml-cover ml-tile-cover ml-new-cover'); c.appendChild(icon('add'));
      return tile_({ title: t('smartNew'), coverEl: c, onClick: function () { edit(null, function (r) { openMix('smart', r.id, 0, r.name); }); } });
    }
    return { list: list, byId: byId, tracks: tracks, edit: edit, confirmRemove: confirmRemove, tile: tile, newTile: newTile, summary: summary, remove: remove, clean: clean };
  })();
  function tile_(opts) { return tile(opts); }   // 'tile' wird im Modul von der lokalen Funktion verdeckt

  /* ---------- Startseite: Reihen "Genres" und "Intelligente Playlists" ---------- */
  function fillDiscover(slot, seq) {
    var live = function () { return seq === state.view && slot.isConnected; };
    Smart.list().then(function (arr) {
      if (!live()) return;
      var box = el('div'); slot.appendChild(box);
      var sh = shelf(box, t('homeSmart'), [Smart.newTile()].concat(arr.slice(0, 12).map(Smart.tile)));
      if (sh) {
        sh.classList.add('ml-smart-shelf');
        var all = btn('ml-shelf-more', t('seeAll'));
        all.addEventListener('click', function () { openAux('smarts'); });
        sh.querySelector('.ml-shelf-title').appendChild(all);
      }
    }, function () { /* Reihe entfaellt */ });
    Genres.list().then(function (gl) {
      if (!live() || !gl.length) return;
      var box = el('div'); slot.appendChild(box);
      var sh = shelf(box, t('homeGenres'), gl.slice(0, 14).map(function (g) { var c = Genres.card(g); c.classList.add('ml-genre-tile'); return c; }));
      if (sh) {
        sh.classList.add('ml-genre-shelf');
        var all = btn('ml-shelf-more', t('homeGenresAll'));
        all.addEventListener('click', function () { openAux('genres'); });
        sh.querySelector('.ml-shelf-title').appendChild(all);
      }
    }, function () { /* Reihe entfaellt */ });
  }

  /* ---------- Eigene Seiten: Genres, Intelligente Playlists, Statistik ---------- */
  function auxShell(host, title, sub) {
    host.textContent = '';
    var bar = el('div', 'ml-hero-bar');
    bar.appendChild(iconBtn('back', t('back'), 'ml-hero-back', leaveDetail));
    host.appendChild(bar);
    host.appendChild(el('h1', 'ml-aux-title', title));
    if (sub) host.appendChild(el('p', 'ml-aux-sub ml-muted', sub));
    var body = el('div', 'ml-aux-body');
    host.appendChild(body);
    return body;
  }
  function showGenresView(host, seq) {
    var body = auxShell(host, t('genresTitle'), t('genresSub'));
    body.appendChild(loaderEl());
    Genres.list().then(function (gl) {
      if (seq !== state.view) return;
      body.textContent = '';
      if (!gl.length) { body.appendChild(el('p', 'ml-muted ml-pad', t('genresNone'))); return; }
      var grid = el('div', 'ml-genre-grid');
      // nach Farbton sortiert: benachbarte Kacheln haben aehnliche Farben, so ergibt sich von links oben nach rechts unten ein durchgehender Farbuebergang
      gl.slice().sort(function (a, b) { return (hueOf(a.name) - hueOf(b.name)) || (b.songs - a.songs); }).forEach(function (g) { grid.appendChild(Genres.card(g)); });
      body.appendChild(grid);
    }, function () { if (seq === state.view) { body.textContent = ''; failNote(body, function () { showGenresView(host, seq); }); } });
  }
  function showSmartsView(host, seq) {
    var body = auxShell(host, t('smartTitle'), t('smartIntro'));
    function render() {
      Smart.list(true).then(function (arr) {
        if (seq !== state.view) return;
        body.textContent = '';
        var add1 = btn('ml-pill ml-primary ml-aux-add', t('smartNew'));
        add1.addEventListener('click', function () { Smart.edit(null, function (r) { openMix('smart', r.id, 0, r.name); }); });
        body.appendChild(add1);
        if (!arr.length) { body.appendChild(el('p', 'ml-muted ml-pad', t('smartNone'))); return; }
        var grid = el('div', 'ml-aux-tiles');
        arr.forEach(function (r) { grid.appendChild(Smart.tile(r)); });
        body.appendChild(grid);
      }, function () { if (seq === state.view) { body.textContent = ''; failNote(body, render); } });
    }
    body.appendChild(loaderEl());
    render();
  }

  /* ---------- Statistik ---------- */
  var Stats = (function () {
    function fmtHours(sec) {
      var h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
      if (m === 60) { h++; m = 0; }
      if (h >= 100) return t('statDays', h);
      return h > 0 ? t('statHM', h, m) : t('statMin', m);
    }
    function compute(items) {
      var plays = 0, secs = 0, artists = {}, genres = {}, decades = {};
      items.forEach(function (x) {
        var pc = (x.UserData && x.UserData.PlayCount) || 1;
        plays += pc; secs += pc * ((x.RunTimeTicks || 0) / 1e7);
        var a = x.AlbumArtist || (x.Artists && x.Artists[0]) || '';
        if (a) { var ar = artists[a] || (artists[a] = { name: a, v: 0, id: '' }); ar.v += pc; if (!ar.id && x.ArtistItems && x.ArtistItems[0]) ar.id = x.ArtistItems[0].Id; }
        (x.Genres || []).forEach(function (g) { genres[g] = (genres[g] || 0) + pc; });
        if (x.ProductionYear) { var d = Math.floor(x.ProductionYear / 10) * 10; decades[d] = (decades[d] || 0) + pc; }
      });
      function top(map, n, keyFn) {
        return Object.keys(map).map(function (k) { var v = map[k]; return typeof v === 'object' ? v : { name: keyFn ? keyFn(k) : k, v: v }; })
          .sort(function (a, b) { return b.v - a.v; }).slice(0, n);
      }
      var tracks = items.slice().sort(function (a, b) { return ((b.UserData && b.UserData.PlayCount) || 0) - ((a.UserData && a.UserData.PlayCount) || 0); }).slice(0, 10);
      var recent = items.filter(function (x) { return x.UserData && x.UserData.LastPlayedDate; })
        .sort(function (a, b) { return a.UserData.LastPlayedDate < b.UserData.LastPlayedDate ? 1 : -1; }).slice(0, 10);
      return {
        plays: plays, secs: secs, count: items.length, tracks: tracks, recent: recent,
        artists: top(artists, 10), genres: top(genres, 10), decades: top(decades, 8, function (k) { return k + 'er'; }).sort(function (a, b) { return parseInt(a.name, 10) - parseInt(b.name, 10); })
      };
    }
    var CAP = 5000, PAGE = 1000;
    function load() {
      return musicLibsOnly().then(function (ids) {
        function pageAll(lib) {
          var acc = [];
          function step(start) {
            var q = { IncludeItemTypes: 'Audio', Recursive: true, Filters: 'IsPlayed', SortBy: 'PlayCount,SortName', SortOrder: 'Descending,Ascending', Limit: PAGE, StartIndex: start, Fields: 'Genres,ParentId' };
            if (lib) q.ParentId = lib;
            return getItems(q).then(function (r) {
              acc = acc.concat(r.items);
              if (r.items.length >= PAGE && acc.length < CAP) return step(start + PAGE);
              return { items: acc, capped: r.items.length >= PAGE && acc.length >= CAP };
            });
          }
          return step(0);
        }
        var libs = ids.length ? ids : [null];
        return Promise.all(libs.map(pageAll)).then(function (res) {
          var items = [].concat.apply([], res.map(function (r) { return r.items; }));
          var base = { IncludeItemTypes: 'Audio', Recursive: true, Limit: 1, Fields: '' };
          var totals = libs.map(function (lib) {
            var q1 = Object.assign({}, base), q2 = Object.assign({}, base, { IsFavorite: true });
            if (lib) { q1.ParentId = lib; q2.ParentId = lib; }
            return Promise.all([getItems(q1).then(function (r) { return r.total; }, function () { return 0; }), getItems(q2).then(function (r) { return r.total; }, function () { return 0; })]);
          });
          return Promise.all(totals).then(function (tt) {
            var lib = 0, fav = 0;
            tt.forEach(function (x) { lib += x[0]; fav += x[1]; });
            var data = compute(items);
            data.lib = lib; data.fav = fav; data.capped = res.some(function (r) { return r.capped; });
            return data;
          });
        });
      });
    }
    function barList(parent, title, rows, fmt, onClick) {
      if (!rows.length) return;
      var sec = el('section', 'ml-stat-sec');
      sec.appendChild(el('h2', 'ml-shelf-title', title));
      var max = Math.max.apply(null, rows.map(function (r) { return r.v; })) || 1;
      rows.forEach(function (r, i) {
        var row = el(onClick ? 'button' : 'div', 'ml-stat-row');
        if (onClick) { row.type = 'button'; row.addEventListener('click', function () { onClick(r); }); }
        row.appendChild(el('span', 'ml-stat-rank', String(i + 1)));
        var mid = el('span', 'ml-stat-mid');
        mid.appendChild(el('span', 'ml-stat-name', r.name));
        if (r.sub) mid.appendChild(el('span', 'ml-stat-sub', r.sub));
        var bar = el('span', 'ml-stat-bar'), fill = el('span');
        fill.style.width = Math.max(3, Math.round((r.v / max) * 100)) + '%';
        bar.appendChild(fill); mid.appendChild(bar);
        row.appendChild(mid);
        row.appendChild(el('span', 'ml-stat-val', fmt(r.v)));
        sec.appendChild(row);
      });
      parent.appendChild(sec);
    }
    function card(num, lbl, sub, cls) {
      var c = el('div', 'ml-stat-card' + (cls ? ' ' + cls : ''));
      c.appendChild(el('div', 'ml-stat-num', num));
      c.appendChild(el('div', 'ml-stat-lbl', lbl));
      if (sub) c.appendChild(el('div', 'ml-stat-lbl ml-stat-cardsub', sub));
      return c;
    }
    function hoursChart(h) {
      var wrap = el('div', 'ml-stat-hours'), max = 1, i;
      for (i = 0; i < 24; i++) max = Math.max(max, h[i] + h[24 + i]);
      for (i = 0; i < 24; i++) {
        var col = el('div', 'ml-stat-hcol'), tot = h[i] + h[24 + i];
        col.title = i + ' Uhr: ' + h[i] + ' / ' + h[24 + i];
        var stack = el('span', 'ml-stat-hstack');
        stack.style.height = tot ? Math.max(6, Math.round(tot / max * 100)) + '%' : '0';
        var sk = el('span', 'ml-stat-hskip'), ok = el('span', 'ml-stat-hok');
        sk.style.flexGrow = String(h[24 + i]); ok.style.flexGrow = String(h[i]);
        stack.appendChild(sk); stack.appendChild(ok);
        col.appendChild(stack);
        col.appendChild(el('span', 'ml-stat-hlbl', i % 6 === 0 ? String(i) : ''));
        wrap.appendChild(col);
      }
      return wrap;
    }
    function skipsPane(pane, seq) {
      pane.appendChild(loaderEl());
      Listen.load(true).then(function (L) {
        if (seq !== state.view || !pane.isConnected) return;
        pane.textContent = '';
        var sw = btn('ml-eq-switch ml-stat-auto'), tx = el('div', 'ml-eq-switch-text'), kn = el('span', 'ml-eq-toggle');
        sw.setAttribute('role', 'switch');
        tx.appendChild(el('div', 'ml-eq-switch-title', t('statAutoTitle')));
        tx.appendChild(el('div', 'ml-eq-switch-sub', t('statAutoSub')));
        kn.appendChild(el('span', 'ml-eq-toggle-dot'));
        sw.appendChild(tx); sw.appendChild(kn);
        function paint() { sw.classList.toggle('ml-on', autoStatsOn()); sw.setAttribute('aria-checked', autoStatsOn() ? 'true' : 'false'); }
        sw.addEventListener('click', function () { setAutoStats(!autoStatsOn()); paint(); });
        paint(); pane.appendChild(sw);
        var tracks = L.tracks.filter(function (x) { return x.skips > 0; })
          .sort(function (a, b) { return (b.skips - a.skips) || (b.skips / b.plays - a.skips / a.plays); }).slice(0, 15);
        if (!L.plays && !L.skips) { pane.appendChild(el('p', 'ml-muted ml-pad', t('statSkipNone'))); return; }
        var sec = el('section', 'ml-stat-sec');
        sec.appendChild(el('h2', 'ml-shelf-title', t('statSkipHours')));
        sec.appendChild(el('p', 'ml-muted ml-pad ml-stat-note', t('statSkipHoursSub')));
        sec.appendChild(hoursChart(L.hours));
        pane.appendChild(sec);
        if (!tracks.length) return;
        var sec2 = el('section', 'ml-stat-sec');
        sec2.appendChild(el('h2', 'ml-shelf-title', t('statSkipTop')));
        pane.appendChild(sec2);
        getItems({ Ids: tracks.map(function (x) { return x.id; }).join(','), Fields: '' }).then(function (r) {
          var by = {}; (r.items || []).forEach(function (it) { by[nid(it.Id)] = it; });
          var shown = tracks.filter(function (x) { return by[x.id]; });
          var ids = shown.map(function (x) { return x.id; });
          shown.forEach(function (x, i) {
            var it = by[x.id], row = el('button', 'ml-stat-row'); row.type = 'button';
            row.appendChild(cover(itemImg(it, 80), 'ml-stat-cover'));
            var mid = el('span', 'ml-stat-mid');
            mid.appendChild(el('span', 'ml-stat-name', it.Name));
            mid.appendChild(el('span', 'ml-stat-sub', firstArtist(it)));
            var line = t('statSkipLine', x.skips, x.done) + ' · ' + t('statSkipAfter', Math.round(x.avg || 0)) + (x.early >= 2 ? ' · ' + t('statSkipEarly') : '');
            mid.appendChild(el('span', 'ml-stat-sub', line));
            // others ist 0, solange weniger als 3 andere Konten den Titel gespielt haben: dann nichts anzeigen
            if (x.others) mid.appendChild(el('span', 'ml-stat-sub ml-stat-who', x.otherSkippers ? t('statSkipOthersAll', x.otherSkippers, x.others) : t('statSkipOnlyYou')));
            row.appendChild(mid);
            row.addEventListener('click', function () { playIds(ids, i); });
            sec2.appendChild(row);
          });
          if (shown.length) sec2.appendChild(el('p', 'ml-muted ml-pad ml-stat-note', t('statSkipOthers')));
        }, function () { /* Liste entfaellt */ });
      });
    }
    // Aufzeichnung an/aus und eigene Daten loeschen
    function recordBox(redraw) {
      var box = el('section', 'ml-stat-sec ml-stat-record');
      Listen.load(true).then(function (L) {
        if (L.recording === null) return;   // Server nicht erreichbar oder zu alt: keinen falschen Stand zeigen
        var on = L.recording;
        var sw = btn('ml-eq-switch'), tx = el('div', 'ml-eq-switch-text'), kn = el('span', 'ml-eq-toggle');
        sw.setAttribute('role', 'switch');
        tx.appendChild(el('div', 'ml-eq-switch-title', t('statRecTitle')));
        tx.appendChild(el('div', 'ml-eq-switch-sub', t('statRecSub')));
        kn.appendChild(el('span', 'ml-eq-toggle-dot'));
        sw.appendChild(tx); sw.appendChild(kn);
        function paint() { sw.classList.toggle('ml-on', on); sw.setAttribute('aria-checked', on ? 'true' : 'false'); }
        sw.addEventListener('click', function () { Listen.record(!on).then(function () { on = !on; paint(); }, function () { toast(t('statRecFail')); }); });
        paint();
        var del = btn('ml-pill ml-stat-del', t('statDelete'));
        del.addEventListener('click', function () {
          confirmSheet(t('statDelete'), t('statDeleteText'), t('statDelete'), true).then(function (yes) {
            if (yes) Listen.erase().then(function () { toast(t('statDeleted')); redraw(); }, function () { toast(t('statRecFail')); });
          });
        });
        box.appendChild(sw); box.appendChild(del);
      });
      return box;
    }
    function show(host, seq) {
      var body = auxShell(host, t('statsTitle'), t('statsSub'));
      body.appendChild(loaderEl());
      Listen.load().then(function () { /* Zahlen fuer die Karte vorab holen */ });
      load().then(function (d) {
        if (seq !== state.view) return;
        body.textContent = '';
        if (!d.count) { body.appendChild(el('p', 'ml-muted ml-pad', t('statEmpty'))); body.appendChild(recordBox(function () { show(host, seq); })); return; }
        var cards = el('div', 'ml-stat-cards');
        [[String(d.plays), t('statPlays')], [fmtHours(d.secs), t('statTime')], [String(d.count), t('statTracks')], [String(d.fav), t('statLiked')], [String(d.lib), t('statLib')]].forEach(function (c) {
          cards.appendChild(card(c[0], c[1]));
        });
        var skipCard = card('–', t('statSkipRate'), '', 'ml-stat-skipcard');
        cards.appendChild(skipCard);
        Listen.load().then(function (L) {
          if (L.plays > 0) {
            var pct = Math.round(L.skips / L.plays * 100);
            skipCard.querySelector('.ml-stat-num').textContent = pct + ' %';
            skipCard.appendChild(el('div', 'ml-stat-lbl ml-stat-cardsub', t('statSkipRateSub', L.skips, L.plays)));
          }
        });
        body.appendChild(cards);
        if (d.tracks.length) {
          var ids = d.tracks.map(function (x) { return x.Id; });
          var play = btn('ml-pill ml-primary ml-aux-add', t('statPlayTop'));
          play.addEventListener('click', function () { playIds(ids, 0); });
          body.appendChild(play);
        }
        var pane = el('div', 'ml-stat-pane');
        function times(v) { return t('statTimes', v); }
        function tab(key) {
          pane.textContent = '';
          if (key === 'tracks') {
            barList(pane, t('statTopTracks'), d.tracks.map(function (x) {
              return { name: x.Name, sub: firstArtist(x), v: (x.UserData && x.UserData.PlayCount) || 1, id: x.Id };
            }), times, function (r) { playIds(d.tracks.map(function (x) { return x.Id; }), d.tracks.map(function (x) { return x.Id; }).indexOf(r.id)); });
          } else if (key === 'artists') {
            barList(pane, t('statTopArtists'), d.artists, times, function (r) { if (r.id) go('#/details?id=' + r.id + (serverId() ? '&serverId=' + serverId() : '')); });
          } else if (key === 'genres') {
            barList(pane, t('statTopGenres'), d.genres, times);
          } else if (key === 'decades') {
            barList(pane, t('statDecades'), d.decades, times);
          } else if (key === 'recent') {
            var rec = el('section', 'ml-stat-sec');
            var rids = d.recent.map(function (x) { return x.Id; });
            d.recent.forEach(function (x, i) {
              var row = el('button', 'ml-stat-row'); row.type = 'button';
              row.appendChild(cover(itemImg(x, 80), 'ml-stat-cover'));
              var mid = el('span', 'ml-stat-mid');
              mid.appendChild(el('span', 'ml-stat-name', x.Name));
              mid.appendChild(el('span', 'ml-stat-sub', firstArtist(x)));
              row.appendChild(mid);
              row.addEventListener('click', function () { playIds(rids, i); });
              rec.appendChild(row);
            });
            pane.appendChild(rec);
          } else skipsPane(pane, seq);
        }
        body.appendChild(chipRow([
          { key: 'tracks', label: t('statTopTracks') }, { key: 'artists', label: t('statTopArtists') }, { key: 'genres', label: t('statTopGenres') },
          { key: 'decades', label: t('statDecades') }, { key: 'recent', label: t('statRecent') }, { key: 'skips', label: t('statTabSkips') }
        ], 'tracks', tab, 'ml-stat-tabs'));
        body.appendChild(pane);
        tab('tracks');
        body.appendChild(el('p', 'ml-muted ml-pad ml-stat-note', t('statNote', d.count) + (d.capped ? t('statCapped', CAP) : '')));
        body.appendChild(recordBox(function () { show(host, seq); }));
      }, function () { if (seq === state.view) { body.textContent = ''; failNote(body, function () { show(host, seq); }); } });
    }
    return { show: show, compute: compute, load: load };
  })();

  // Ruft die zusaetzlichen Seiten auf (Aufruf aus der Routenverwaltung)
  /* ---------- Einstellungen: Seite und Wirkung ---------- */
  var seekBound = false;
  // Setzt alles, was ueber Klassen und Stile wirkt. Laeuft beim Zeigen und Verbergen der Ansicht und nach jeder Aenderung.
  function applyPrefs() {
    var lang = Cfg.get('language');
    LANG = lang === 'auto' ? NAV_LANG : lang;
    if (ML.setLang) ML.setLang(LANG);
    document.documentElement.style.setProperty('--ml-accent', Cfg.get('accent') || ML.config().accentColor);
    var cls = document.body.classList;
    [['density', ['compact', 'large']], ['radius', ['square', 'round']], ['tileSize', ['small', 'large']], ['lyricsSize', ['small', 'large']]].forEach(function (p) {
      p[1].forEach(function (v) { cls.toggle('ml-p-' + p[0] + '-' + v, Cfg.get(p[0]) === v); });
    });
    [['noanim', !Cfg.get('animations')], ['black', Cfg.get('background') === 'black'], ['nocovers', !Cfg.get('rowCovers')], ['noalbum', !Cfg.get('colAlbum')],
      ['nodur', !Cfg.get('colDuration')], ['ly-center', Cfg.get('lyricsAlign') === 'center'], ['ly-plain', !Cfg.get('lyricsHighlight')], ['nojamav', !Cfg.get('jamAvatars')]
    ].forEach(function (p) { cls.toggle('ml-p-' + p[0], p[1]); });
    var hidden = Cfg.get('hideButtons').split(',');
    Cfg.byKey('hideButtons').o.forEach(function (o) { cls.toggle('ml-p-hide-' + o[0], hidden.indexOf(o[0]) >= 0); });
    var size = cls.contains('ml-app-on') ? { small: '87.5%', large: '112.5%' }[Cfg.get('fontSize')] : '';
    document.documentElement.style.fontSize = size || '';
  }
  // Sprungweite in Sekunden fuer den laufenden Titel (0 = aus, wie bisher)
  function seekStep() { var own = Cfg.get('bookSeek'); return +(own !== '0' && playingBook() ? own : Cfg.get('seekStep')) || 0; }
  Cfg.on(function (k) {
    applyPrefs();
    applySpeed();
    if (typeof Player !== 'undefined' && Player && Player.prefsChanged) Player.prefsChanged();
    if (k === undefined && state.key === 'aux|settings' && content) showSettings(content);
  });

  var setUi = { q: '', group: 'look', more: {} };
  function showSettings(host) {
    var top = scroller ? scroller.scrollTop : 0;
    host.textContent = '';
    var page = el('div', 'ml-set');
    var head = el('div', 'ml-set-head');
    head.appendChild(iconBtn('back', t('back'), '', leaveDetail));
    head.appendChild(el('h1', 'ml-set-title', t('setTitle')));
    page.appendChild(head);
    var search = el('input', 'ml-set-search');
    search.type = 'search'; search.placeholder = t('setSearch'); search.value = setUi.q;
    search.setAttribute('aria-label', t('setSearch'));
    page.appendChild(search);
    var cols = el('div', 'ml-set-cols'), nav = el('div', 'ml-set-nav'), body = el('div', 'ml-set-body');
    add(cols, nav, body);
    page.appendChild(cols);
    host.appendChild(page);
    function redraw() { showSettings(host); }
    var words = function (e) { return (e.de + ' ' + e.en + ' ' + (e.hd || '') + ' ' + (e.he || '')).toLowerCase(); };
    function txt(e) { return LANG === 'de' ? e.de : e.en; }
    function optTxt(o) { return LANG === 'de' ? o[1] : o[2]; }
    function change(k, v) { if (!Cfg.set(k, v)) toast(t('setLocked')); redraw(); }

    function control(e) {
      var v = Cfg.get(e.k), locked = Cfg.locked(e.k), box = el('div', 'ml-set-ctl');
      if (e.type === 'bool') {
        var sw = btn('ml-eq-switch ml-set-switch' + (v ? ' ml-on' : ''));
        sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', v ? 'true' : 'false'); sw.setAttribute('aria-label', txt(e));
        var kn = el('span', 'ml-eq-toggle'); kn.appendChild(el('span', 'ml-eq-toggle-dot')); sw.appendChild(kn);
        sw.disabled = locked;
        sw.addEventListener('click', function () { change(e.k, !Cfg.get(e.k)); });
        box.appendChild(sw);
      } else if (e.type === 'choice') {
        var sel = el('select', 'ml-set-select');
        sel.setAttribute('aria-label', txt(e));
        e.o.forEach(function (o) { var op = el('option', null, optTxt(o)); op.value = o[0]; sel.appendChild(op); });
        sel.value = v; sel.disabled = locked;
        sel.addEventListener('change', function () { change(e.k, sel.value); });
        box.appendChild(sel);
      } else if (e.type === 'color') {
        var col = el('input', 'ml-set-color');
        col.type = 'color'; col.value = v || ML.config().accentColor; col.disabled = locked;
        col.setAttribute('aria-label', txt(e));
        col.addEventListener('input', function () { if (Cfg.set(e.k, col.value)) applyPrefs(); });
        col.addEventListener('change', redraw);
        box.appendChild(col);
      } else {
        // 'set' speichert die ausgeblendeten Eintraege, 'order' die sichtbaren in ihrer Reihenfolge; angehakt ist immer "sichtbar"
        var order = e.type === 'order', have = v ? v.split(',') : [];
        var items = e.o.slice();
        if (order) items.sort(function (a, b) { var x = have.indexOf(a[0]), y = have.indexOf(b[0]); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y); });
        var list = el('div', 'ml-set-list');
        var save = function () {
          var keys = ML.qsa('.ml-set-item', list).filter(function (r) { return r.querySelector('input').checked === order; }).map(function (r) { return r.dataset.key; });
          change(e.k, keys.join(','));
        };
        var move = function (row, to) {
          var all = ML.qsa('.ml-set-item', list);
          if (to < 0 || to >= all.length) return;
          list.insertBefore(row, to > all.indexOf(row) ? all[to].nextSibling : all[to]);
          save();
        };
        items.forEach(function (o) {
          var row = el('div', 'ml-set-item');
          row.dataset.key = o[0];
          var lab = el('label', 'ml-set-check'), cb = el('input');
          cb.type = 'checkbox'; cb.checked = order ? have.indexOf(o[0]) >= 0 : have.indexOf(o[0]) < 0; cb.disabled = locked;
          cb.addEventListener('change', save);
          add(lab, cb, el('span', null, optTxt(o)));
          if (order && !locked) {
            var grip = iconBtn('drag', t('dragHandle'), 'ml-drag-handle'); grip.tabIndex = -1;
            add(row, grip, lab,
              iconBtn('up_arrow', t('moveUp'), '', function () { move(row, ML.qsa('.ml-set-item', list).indexOf(row) - 1); }),
              iconBtn('down_arrow', t('moveDown'), '', function () { move(row, ML.qsa('.ml-set-item', list).indexOf(row) + 1); }));
          } else row.appendChild(lab);
          list.appendChild(row);
        });
        if (order && !locked) dragSort(list, { rowSel: '.ml-set-item', handleSel: '.ml-drag-handle', enabled: function () { return true; }, done: function (rows, moved) { move(moved, rows.indexOf(moved)); } });
        box.appendChild(list);
      }
      return box;
    }

    function row(e) {
      var changed = Cfg.changed(e.k), r = el('div', 'ml-set-row' + (changed ? ' ml-changed' : '') + (e.type === 'set' || e.type === 'order' ? ' ml-set-wide' : ''));
      r.dataset.key = e.k;
      var tx = el('div', 'ml-set-text');
      var name = el('div', 'ml-set-name', txt(e));
      if (Cfg.locked(e.k)) name.appendChild(el('span', 'ml-set-lock', ' 🔒 ' + t('setByAdmin')));
      tx.appendChild(name);
      var hint = LANG === 'de' ? e.hd : e.he;
      if (hint) tx.appendChild(el('div', 'ml-set-hint', hint));
      if (e.dev && !Cfg.locked(e.k)) {
        var dl = el('label', 'ml-set-device'), dc = el('input');
        dc.type = 'checkbox'; dc.checked = Cfg.onDevice(e.k);
        dc.addEventListener('change', function () { Cfg.setOnDevice(e.k, dc.checked); redraw(); });
        add(dl, dc, el('span', null, t('setDevice')));
        tx.appendChild(dl);
      }
      if (changed) {
        var rs = btn('ml-set-reset', t('setReset'));
        rs.addEventListener('click', function () { Cfg.reset(e.k); redraw(); });
        tx.appendChild(rs);
      }
      add(r, tx, control(e));
      return r;
    }

    function action(label, run, danger) {
      var b = btn('ml-pill ml-flat ml-set-action' + (danger ? ' ml-danger-pill' : ''), label);
      b.addEventListener('click', run);
      return b;
    }
    // Aktionen, die kein Wert aus der Tabelle sind
    function actions(g) {
      if (g === 'play') return [action(t('eqTitle'), openEqualizer)];
      if (g === 'nav') return [action(t('aliasMenu'), openAliases)];
      if (g === 'extra') return [action(t('logMenu'), openLog), action(t('perfMenu'), openPerf), action(t('mClassic'), function () { setClassic(true); })];
      if (g !== 'privacy') return [];
      return [
        action(t('setStatsRec'), function () {
          Listen.load(true).then(function (L) {
            var on = L.recording === false;
            return Listen.record(on).then(function () { toast(t(on ? 'setRecOn' : 'setRecOff')); });
          }).then(null, function () { toast(t('editFailed')); });
        }),
        action(t('setStatsDel'), function () {
          confirmSheet(t('setStatsDel'), t('setStatsDelText'), t('setStatsDel'), true).then(function (ok) {
            if (ok) Listen.erase().then(function () { toast(t('setDeleted')); }, function () { toast(t('editFailed')); });
          });
        })
      ];
    }

    function draw() {
      var q = setUi.q.trim().toLowerCase();
      nav.textContent = ''; body.textContent = '';
      page.classList.toggle('ml-set-searching', !!q);
      Cfg.groups.forEach(function (g) {
        var key = g[0], name = LANG === 'de' ? g[1] : g[2];
        var entries = Cfg.table.filter(function (e) { return e.g === key && (!q || words(e).indexOf(q) >= 0); });
        var acts = q ? [] : actions(key);
        if (!entries.length && !acts.length) return;
        var nb = btn('ml-set-navbtn' + (setUi.group === key ? ' ml-on' : ''), name);
        nb.addEventListener('click', function () { setUi.group = key; draw(); });
        nav.appendChild(nb);
        var sec = el('section', 'ml-set-group' + (setUi.group === key ? ' ml-on' : ''));
        sec.dataset.group = key;
        sec.appendChild(el('h2', 'ml-set-gtitle', name));
        if (key === 'look' && !q) {
          var pv = el('div', 'ml-set-preview');
          add(pv, el('div', 'ml-set-preview-cover'), el('div', 'ml-set-preview-text', t('setPreview')), el('span', 'ml-pill ml-primary', t('play')));
          sec.appendChild(pv);
        }
        var rare = entries.filter(function (e) { return ADVANCED[e.k]; });
        entries.forEach(function (e) { if (q || !ADVANCED[e.k]) sec.appendChild(row(e)); });
        if (!q && rare.length) {
          var more = btn('ml-set-more', t(setUi.more[key] ? 'setLess' : 'setMore'));
          more.addEventListener('click', function () { setUi.more[key] = !setUi.more[key]; draw(); });
          sec.appendChild(more);
          if (setUi.more[key]) rare.forEach(function (e) { sec.appendChild(row(e)); });
        }
        if (acts.length) { var ab = el('div', 'ml-set-actions'); acts.forEach(function (a) { ab.appendChild(a); }); sec.appendChild(ab); }
        if (!q && entries.length) {
          sec.appendChild(action(t('setResetGroup'), function () {
            confirmSheet(t('setResetGroup'), t('setResetText', name), t('setReset'), true).then(function (ok) { if (ok) { entries.forEach(function (e) { Cfg.reset(e.k); }); redraw(); } });
          }));
        }
        body.appendChild(sec);
      });
      if (!body.firstChild) body.appendChild(el('p', 'ml-muted ml-pad', t('setNothing')));
    }
    search.addEventListener('input', function () { setUi.q = search.value; draw(); });
    draw();

    var foot = el('div', 'ml-set-foot');
    var file = el('input');
    file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
    file.addEventListener('change', function () {
      var f = file.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () { var n = Cfg.importAll(String(rd.result)); toast(n < 0 ? t('setBadFile') : t('setImported', n)); redraw(); };
      rd.onerror = function () { toast(t('setBadFile')); };
      if (f.size > 100000) toast(t('setBadFile')); else rd.readAsText(f);
    });
    add(foot, action(t('setExport'), function () {
      var a = el('a');
      a.href = URL.createObjectURL(new Blob([Cfg.exportAll()], { type: 'application/json' }));
      a.download = 'musiclook-settings.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
    }), action(t('setImport'), function () { file.click(); }), action(t('setResetAll'), function () {
      confirmSheet(t('setResetAll'), t('setResetAllText'), t('setReset'), true).then(function (ok) { if (ok) { Cfg.table.forEach(function (e) { Cfg.reset(e.k); }); redraw(); } });
    }, true), file);
    page.appendChild(foot);
    if (scroller) scroller.scrollTop = top;
  }
  // Selten gebraucht: erst nach "Mehr Einstellungen" zu sehen
  var ADVANCED = { radius: 1, background: 1, colAlbum: 1, colDuration: 1, barTap: 1, swipe: 1, seekStep: 1, gapMin: 1, resume: 1, lyricsHighlight: 1, bookNoGap: 1, dlCleanup: 1, jamAvatars: 1 };

  function showAuxView(host, seq, kind, k) {
    if (kind === 'settings') { showSettings(host); return; }
    if (Net.offline()) { OFFV.unavailable(host); return; }
    if (kind === 'shelf') showShelfView(host, seq, String(k || ''));
    else if (kind === 'genres') showGenresView(host, seq);
    else if (kind === 'smarts') showSmartsView(host, seq);
    else Stats.show(host, seq);
  }

  /* ---------- Aehnliche Kuenstler (Jellyfin: Artists/{id}/Similar) ---------- */
  function similarArtistsShelf(host, artistId) {
    var slot = el('div'); host.appendChild(slot);
    call('GET', 'Artists/' + artistId + '/Similar', { userId: uid(), limit: 14 }).then(function (r) {
      var items = ((r && r.Items) || []).filter(function (i) { return i && ID_RE.test(nid(i.Id)) && nid(i.Id) !== nid(artistId); });
      if (!items.length || !slot.isConnected) return;
      shelf(slot, t('similarArtists'), items.map(itemTile));
    }, function () { /* Reihe entfaellt */ });
    return slot;
  }

  /* ---------- Einschlaf-Timer ---------- */
  var Sleep = (function () {
    var st = null, timer = null, chipEl = null, FADE_MS = 12000;
    function left() {
      if (!st) return 0;
      if (st.mode === 'time') return Math.max(0, st.until - Date.now());
      var r = Player.remaining();
      return r == null ? 0 : Math.max(0, r * 1000);
    }
    function fmt(ms) { return fmtClock(Math.ceil(ms / 1000)); }
    function ensureChip() {
      if (chipEl && chipEl.isConnected) return chipEl;
      chipEl = btn('ml-sleep-chip');
      chipEl.appendChild(icon('moon'));
      chipEl.appendChild(el('span', 'ml-sleep-time'));
      chipEl.addEventListener('click', openSheet);
      document.body.appendChild(chipEl);
      return chipEl;
    }
    function paint() {
      if (!st) { if (chipEl && chipEl.parentNode) chipEl.parentNode.removeChild(chipEl); chipEl = null; return; }
      var c = ensureChip();
      c.querySelector('.ml-sleep-time').textContent = st.mode === 'track' ? t('sleepEnd').replace(/^Am /, '') : fmt(left());
      c.setAttribute('aria-label', t('sleepTitle') + ': ' + (st.mode === 'track' ? t('sleepActiveEnd') : t('sleepActive', fmt(left()))));
    }
    function tick() {
      if (!st) return;
      if (st.mode === 'time') {
        var l = left();
        if (l <= FADE_MS) Player.fade(Math.max(0, l / FADE_MS));
        if (l <= 0) { fire(); return; }
      } else {
        // Ende des Titels: Titelwechsel oder nur noch Sekundenbruchteile Rest
        if (Player.currentId() && st.id && nid(Player.currentId()) !== nid(st.id)) { fire(); return; }
        var rem = Player.remaining();
        if (rem != null && rem <= 12) Player.fade(Math.max(0, rem / 12));
        if (rem != null && rem <= 0.7) { fire(); return; }
      }
      paint();
    }
    function fire() {
      cancel(true);
      Player.gapCancel();
      Player.pauseNow();
      setTimeout(function () { Player.fade(1); }, 600);
      toast(t('sleepDone'));
    }
    function cancel(silent) {
      clearInterval(timer); timer = null;
      var was = !!st; st = null;
      Player.fade(1);
      paint();
      if (was && !silent) toast(t('sleepCancelled'));
    }
    function start(min) {
      cancel(true);
      st = { mode: 'time', until: Date.now() + min * 60000 };
      timer = setInterval(tick, 500); paint();
      toast(t('sleepSet', min));
    }
    function startTrack() {
      cancel(true);
      st = { mode: 'track', id: Player.currentId() || '' };
      timer = setInterval(tick, 500); paint();
      toast(t('sleepSetEnd'));
    }
    function openSheet() {
      var ui = makeSheet({ title: t('sleepTitle') });
      sheetTitle(ui, t('sleepTitle'), st ? (st.mode === 'track' ? t('sleepActiveEnd') : t('sleepActive', fmt(left()))) : t('sleepIntro'));
      function item(ic, label, run, on) {
        var b = btn('ml-menu-item' + (on ? ' ml-on' : ''));
        b.appendChild(icon(ic)); b.appendChild(el('span', 'ml-menu-label', label));
        b.addEventListener('click', function () { ui.close(); run(); });
        ui.sheet.appendChild(b);
      }
      var usual = +Cfg.get('sleepDefault');
      if (usual) item('moon', t('sleepUsual', usual), function () { start(usual); });
      [5, 10, 15, 30, 45, 60].forEach(function (m) { item('moon', t('sleepMin', m), function () { start(m); }); });
      item('moon', t('sleepEnd'), startTrack, st && st.mode === 'track');
      if (st) item('close', t('sleepOff'), function () { cancel(false); });
    }
    return { open: openSheet, start: start, startTrack: startTrack, cancel: cancel, active: function () { return !!st; } };
  })();
  /* ---------- Version 2.0.1: Startseite fuer Podcasts und Hoerbuecher mit Abschnitten ----------
     Statt einer einzigen langen Reihe: Zuletzt gehoert (mit Fortschritt, ein Tipp setzt fort), Neu hinzugefuegt, Autoren und Sprecher
     und zum Schluss alles als Raster. Hoerbuecher/Folgen werden ab dem zuletzt gehoerten Kapitel weitergespielt. */
  (function () {
    var extra = {
      de: {
        mediaRecent: 'Zuletzt gehört', mediaNew: 'Neu hinzugefügt', mediaAuthors: 'Autoren und Sprecher',
        mediaAllBooks: 'Alle Hörbücher', mediaAllPods: 'Alle Podcasts', mediaPct: '{0} % gehört', mediaDone: 'Gehört', mediaNextUp: 'Als Nächstes'
      },
      en: {
        mediaRecent: 'Recently played', mediaNew: 'Recently added', mediaAuthors: 'Authors and narrators',
        mediaAllBooks: 'All audiobooks', mediaAllPods: 'All podcasts', mediaPct: '{0}% played', mediaDone: 'Played', mediaNextUp: 'Up next'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  var MediaHome = (function () {
    var AUDIO = 'Audio,AudioBook';

    function ud(it) { return (it && it.UserData) || {}; }
    function progressOf(it) {
      var u = ud(it), dur = it.RunTimeTicks || 0, pos = u.PlaybackPositionTicks || 0;
      if (dur > 0 && pos > 0) return clamp(Math.round(pos / dur * 100), 0, 99);
      return 0;
    }
    function bookKey(it) { return nid(it.AlbumId || it.ParentId || it.Id); }

    // Kapitelliste des Buchs bzw. der Sendung, in Reihenfolge
    function siblingsOf(it) {
      var pid = it.ParentId || it.AlbumId;
      if (!pid || !ID_RE.test(nid(pid))) return Promise.resolve([it]);
      return itemsOf({ ParentId: pid, IncludeItemTypes: AUDIO, SortBy: 'ParentIndexNumber,IndexNumber,SortName', Limit: 1000, Fields: '', EnableImages: false }).then(function (list) {
        return list.length ? list : [it];
      }, function () { return [it]; });
    }
    // Setzt beim zuletzt gehoerten Titel fort (an der gemerkten Position); war er zu Ende gehoert, beginnt das naechste Kapitel.
    function continueItem(it) {
      return siblingsOf(it).then(function (list) {
        var ids = list.map(function (x) { return nid(x.Id); });
        var at = ids.indexOf(nid(it.Id));
        if (at < 0) { ids = [nid(it.Id)]; at = 0; }
        var pos = ud(it).PlaybackPositionTicks || 0;
        var finished = ud(it).Played && !pos;
        if (finished && at + 1 < ids.length) { at++; pos = 0; }
        else if (finished) pos = 0;
        if (it.RunTimeTicks && pos > it.RunTimeTicks - 50000000) pos = 0;
        return playIds(ids, at, { positionTicks: pos });
      });
    }

    function recentTile(it) {
      var p = progressOf(it);
      var sub = [it.Name, p ? t('mediaPct', p) : (ud(it).Played ? t('mediaDone') : '')].filter(Boolean).join(' · ');
      var tl = tile({
        title: it.Album || it.Name, sub: sub, img: itemImg(it, 300),
        onClick: function () { continueItem(it); }, play: function () { continueItem(it); }
      });
      if (p) {
        var bar = el('div', 'ml-tile-bar'), fill = el('span');
        fill.style.width = p + '%';
        bar.appendChild(fill);
        tl.insertBefore(bar, tl.querySelector('.ml-tile-title'));
      }
      return tl;
    }
    function bookTile(lib, it) {
      return tile({
        title: it.Album || it.Name, sub: it.AlbumArtist || firstArtist(it) || '', img: itemImg(it, 300),
        onClick: function () { var b = it.AlbumId || it.ParentId; if (b) go(folderHash(lib.id, b)); else playIds([it.Id], 0); }
      });
    }
    function uniqueBooks(items) {
      var seen = {}, out = [];
      items.forEach(function (it) { var k = bookKey(it); if (!seen[k]) { seen[k] = 1; out.push(it); } });
      return out;
    }

    function loadLib(lib, cat) {
      var base = { ParentId: lib.id, Recursive: true, IncludeItemTypes: AUDIO, Fields: '' };
      var recentP = itemsOf(Object.assign({}, base, { SortBy: 'DatePlayed', SortOrder: 'Descending', Limit: 80 })).then(function (l) {
        return uniqueBooks(l.filter(function (x) { return ud(x).LastPlayedDate; })).slice(0, 24);
      }, function () { return []; });
      var newP = itemsOf(Object.assign({}, base, { SortBy: 'DateCreated', SortOrder: 'Descending', Limit: 120 })).then(function (l) {
        return cat === 'podcasts' ? l.slice(0, 20) : uniqueBooks(l).slice(0, 20);
      }, function () { return []; });
      var authorsP = cat === 'audiobooks'
        ? call('GET', 'Artists/AlbumArtists', { UserId: uid(), ParentId: lib.id, SortBy: 'SortName', Limit: 60 }).then(function (r) { return (r && r.Items) || []; }, function () { return []; })
        : Promise.resolve([]);
      var allP = (lib.cat === 'podcasts' && lib.type === 'music')
        ? itemsOf({ ParentId: lib.id, IncludeItemTypes: 'MusicAlbum', Recursive: true, SortBy: 'SortName', Limit: 300 }).catch(function () { return []; })
        : itemsOf({ ParentId: lib.id, Limit: 300, SortBy: 'SortName', Fields: 'ChildCount' }).then(function (items) { return items.filter(function (it) { return !isBookFile(it); }); }, function () { return []; });
      return Promise.all([recentP, newP, authorsP, allP]).then(function (r) { return { lib: lib, recent: r[0], news: r[1], authors: r[2], all: r[3] }; });
    }

    function grid(host, title, tiles) {
      if (!tiles.length) return null;
      var box = el('section', 'ml-shelf ml-media-all');
      box.appendChild(el('h2', 'ml-shelf-title', title));
      var g = el('div', 'ml-media-grid');
      tiles.forEach(function (x) { g.appendChild(x); });
      box.appendChild(g);
      host.appendChild(box);
      return box;
    }

    function fill(body, seq, libs, cat) {
      body.appendChild(loaderEl());
      var many = libs.length > 1;
      var genre = cat === 'audiobooks' && !libs.length ? loadGenreAudiobooks() : Promise.resolve([]);
      Promise.all([Promise.all(libs.map(function (l) { return loadLib(l, cat); })), genre]).then(function (res) {
        if (seq !== state.view) return;
        var parts = res[0];
        body.textContent = '';
        var any = false;
        function add(b) { if (b) any = true; }
        var recent = [].concat.apply([], parts.map(function (p) { return p.recent; }));
        add(shelf(body, t('mediaRecent'), recent.map(recentTile), 'ml-media-recent'));
        var news = [];
        parts.forEach(function (p) {
          p.news.forEach(function (it) {
            news.push(cat === 'podcasts'
              ? tile({ title: it.Name, sub: it.Album || firstArtist(it), img: itemImg(it, 300), onClick: function () { playIds([it.Id], 0); }, play: function () { playIds([it.Id], 0); } })
              : bookTile(p.lib, it));
          });
        });
        add(shelf(body, cat === 'podcasts' ? t('latestEpisodes') : t('mediaNew'), news));
        var authors = [].concat.apply([], parts.map(function (p) { return p.authors; }));
        add(shelf(body, t('mediaAuthors'), authors.map(itemTile)));
        parts.forEach(function (p) {
          var tiles = p.all.map(function (it) {
            return (p.lib.cat === 'podcasts' && p.lib.type === 'music') ? itemTile(it) : mediaTile(p.lib, it, p.lib.cat);
          });
          var title = cat === 'podcasts' ? (many ? p.lib.name : t('mediaAllPods')) : (many ? p.lib.name : t('mediaAllBooks'));
          add(grid(body, title, tiles));
        });
        if (res[1].length) { any = true; shelf(body, t('genreShelf'), res[1].map(itemTile)); }
        if (!any) {
          if (!libs.length) mediaDiagnosis(body, cat);
          else emptyNote(body, t('nothingYet'));
        }
      }, function () {
        if (seq !== state.view) return;
        body.textContent = '';
        failNote(body, function () { body.textContent = ''; fill(body, seq, libs, cat); });
      });
    }
    return { fill: fill, continueItem: continueItem };
  })();

  /* ---------- Downloads: Oberfläche (Knöpfe, Seite "Downloads" mit Speicheranzeige) ---------- */
  (function () {
    var extra = {
      de: {
        offTitle: 'Downloads', offDownload: 'Herunterladen', offDownloading: 'Lädt … {0}/{1}', offCancel: 'Download abbrechen',
        offStarted: '{0} Titel werden geladen', offDone: '{0} Titel geladen', offDoneSome: '{0} geladen, {1} fehlgeschlagen',
        offNoSpace: 'Nicht genug Speicherplatz auf dem Gerät. Gib Speicher frei oder lösche Downloads.', offMoveNoSpace: 'Nicht genug Speicher, um deine Downloads auf dein Konto umzustellen. Sie bleiben erhalten; gib Speicher frei und starte neu.',
        offUnsupported: 'Dieser Browser kann keine Downloads speichern.',
        offRemove: 'Download entfernen', offRemoveTitle: 'Download entfernen?', offRemoveText: '„{0}“ wird von diesem Gerät gelöscht. Auf dem Server bleibt alles erhalten.',
        offDownloadTrack: 'Herunterladen', offRemoveTrack: 'Download entfernen', offRemoved: 'Download entfernt', offDownloaded: 'Heruntergeladen',
        offStorage: 'Speicher', offUsed: '{0} belegt', offCounts: '{0} • {1}', offColl1: '1 Liste', offCollN: '{0} Listen',
        offBarDl: 'Downloads', offBarOther: 'Sonstiges', offBarFree: 'Frei', offQuotaNote: 'Schätzung des Browsers. Der verfügbare Rahmen hängt vom Gerät und vom freien Speicher ab.',
        offPersistOk: 'Der Browser löscht diese Downloads nicht von selbst.', offPersistNo: 'Der Browser darf diese Downloads bei Platzmangel löschen.',
        offPersistBtn: 'Dauerhaft speichern', offPersistDenied: 'Der Browser hat die dauerhafte Speicherung nicht erlaubt.',
        offQuality: 'Qualität', offQOrig: 'Original', offQOrigSub: 'Unverändert, größte Dateien', offQMp3: 'Platzsparend', offQMp3Sub: 'MP3 mit 192 kbit/s (der Server rechnet um)',
        offActive: 'Läuft gerade',
        offColls: 'Geladene Listen', offSingles: 'Einzelne Titel', offNone: 'Noch nichts geladen. Tippe bei einer Playlist, einem Album oder einem Titel auf den Download-Knopf.',
        offClearAll: 'Alle Downloads löschen', offClearTitle: 'Alle Downloads löschen?', offClearText: 'Alle geladenen Titel werden von diesem Gerät gelöscht. Auf dem Server bleibt alles erhalten.',
        offPartial: '{0} von {1} geladen', offMenu: 'Downloads und Speicher', offResume: 'Download fortsetzen'
      },
      en: {
        offTitle: 'Downloads', offDownload: 'Download', offDownloading: 'Downloading … {0}/{1}', offCancel: 'Cancel download',
        offStarted: 'Downloading {0} tracks', offDone: '{0} tracks downloaded', offDoneSome: '{0} downloaded, {1} failed',
        offNoSpace: 'Not enough storage on this device. Free up space or delete downloads.', offMoveNoSpace: 'Not enough storage to move your downloads to your account. They are kept; free up space and restart.',
        offUnsupported: 'This browser cannot store downloads.',
        offRemove: 'Remove download', offRemoveTitle: 'Remove download?', offRemoveText: '"{0}" will be deleted from this device. Everything stays on the server.',
        offDownloadTrack: 'Download', offRemoveTrack: 'Remove download', offRemoved: 'Download removed', offDownloaded: 'Downloaded',
        offStorage: 'Storage', offUsed: '{0} used', offCounts: '{0} • {1}', offColl1: '1 list', offCollN: '{0} lists',
        offBarDl: 'Downloads', offBarOther: 'Other', offBarFree: 'Free', offQuotaNote: 'Estimate from the browser. The available space depends on the device and its free storage.',
        offPersistOk: 'The browser will not delete these downloads on its own.', offPersistNo: 'The browser may delete these downloads when storage runs low.',
        offPersistBtn: 'Keep permanently', offPersistDenied: 'The browser did not allow permanent storage.',
        offQuality: 'Quality', offQOrig: 'Original', offQOrigSub: 'Unchanged, largest files', offQMp3: 'Space saving', offQMp3Sub: 'MP3 at 192 kbit/s (the server converts)',
        offActive: 'In progress',
        offColls: 'Downloaded lists', offSingles: 'Single tracks', offNone: 'Nothing downloaded yet. Tap the download button on a playlist, an album or a track.',
        offClearAll: 'Delete all downloads', offClearTitle: 'Delete all downloads?', offClearText: 'All downloaded tracks will be deleted from this device. Everything stays on the server.',
        offPartial: '{0} of {1} downloaded', offMenu: 'Downloads and storage', offResume: 'Resume download'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  // Kreis mit Pfeil (Kontur) für "herunterladen", gefüllter grüner Kreis mit Pfeil für "geladen" (wie bei Spotify)
  STROKE_ICONS.download_circle = 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.6v6.6M8.9 11.6L12 14.7l3.1-3.1';
  ICONS.download_done = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM11 6.5h2v6.2l2.3-2.3 1.4 1.4L12 16.6 7.3 11.8l1.4-1.4 2.3 2.3z';

  function fmtBytes(n) {
    n = Math.max(0, n || 0);
    var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
    while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
    var d = i <= 1 ? 0 : 1;
    try { return n.toLocaleString(navigator.language || 'de', { maximumFractionDigits: d, minimumFractionDigits: d }) + ' ' + u[i]; } catch (e) { return n.toFixed(d) + ' ' + u[i]; }
  }

  // Schlüssel und Beschreibung der Sammlung, die eine Detailseite darstellt (null = nicht ladbar)
  function offMetaOf(ctx) {
    if (!ctx || ctx.subs && ctx.subs.length) return null;
    if (ctx.kind === 'liked') return { key: 'liked', type: 'liked', name: t('liked'), sub: '', href: likedHash() };
    if (ctx.kind === 'playlist') return { key: 'pl:' + nid(ctx.pl.id), type: 'playlist', name: ctx.pl.item.Name, sub: ctx.pl.info.ownerName || '', href: hrefFor(ctx.pl.item) };
    if (ctx.kind === 'album') return { key: 'al:' + nid(ctx.album.Id), type: 'album', name: ctx.album.Name, sub: albumArtistLine(ctx.album), href: hrefFor(ctx.album) };
    if (ctx.kind === 'mix') return { key: ctx.mix.key, type: 'mix', name: ctx.mix.title, sub: ctx.mix.sub || '', href: mixHash(ctx.mix.kind, ctx.mix.id, (mixStore[ctx.mix.key] || {}).n || 0, ctx.mix.name || '') };
    return null;
  }

  // Download-Knopf der Detailseite (Kreis mit Pfeil; grün gefüllt, wenn alles geladen ist; während des Ladens mit Zähler)
  function offHeroButton(ctx) {
    var meta = offMetaOf(ctx);
    if (!meta || !OFF.available() || !ctx.tracks.length) return null;
    var b = btn('ml-icon-btn ml-dl-btn');
    var ic = icon('download_circle'), cnt = el('span', 'ml-dl-count');
    b.appendChild(ic); b.appendChild(cnt);
    function paint() {
      var st = OFF.collState(meta.key), pr = OFF.progress(meta.key);
      var n = st === 'done' ? 'download_done' : 'download_circle';
      var fresh = icon(n);
      b.replaceChild(fresh, b.querySelector('.ml-ic'));
      b.classList.toggle('ml-on', st === 'done');
      b.classList.toggle('ml-busy', st === 'busy');
      cnt.textContent = pr ? pr.done + '/' + pr.total : '';
      var label = st === 'done' ? t('offRemove') : st === 'busy' ? t('offCancel') : st === 'partial' ? t('offResume') : t('offDownload');
      b.setAttribute('aria-label', label); b.title = label;
      b.style.setProperty('--ml-dl', pr ? Math.round(pr.fraction * 100) + '%' : '0%');
    }
    var off = OFF.listen(function () { if (!document.body.contains(b)) { off(); return; } paint(); });
    paint();
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var st = OFF.collState(meta.key);
      if (st === 'busy') { OFF.cancel(meta.key); return; }
      if (st === 'done') {
        confirmSheet(t('offRemoveTitle'), t('offRemoveText', meta.name), t('offRemove'), true).then(function (yes) {
          if (yes) OFF.removeColl(meta.key).then(function () { toast(t('offRemoved')); });
        });
        return;
      }
      whenFull(ctx, function () {
        toast(t('offStarted', ctx.tracks.length));
        OFF.downloadColl(meta, ctx.tracks);
      });
    });
    return b;
  }
  // Ist die Sammlung schon geladen, zieht sie Änderungen der Liste nach (Titel dazu / entfernt).
  function offSync(ctx) {
    var meta = offMetaOf(ctx);
    if (!meta || ctx.kind === 'mix' || !OFF.available()) return;
    OFF.load().then(function () { OFF.syncIfDownloaded(meta, ctx.tracks); });
  }

  // Eintrag im Titelmenü
  function offTrackEntry(track) {
    var has = OFF.has(track.Id);
    return {
      hidden: !OFF.available(), icon: has ? 'download_done' : 'download_circle',
      label: has ? t('offRemoveTrack') : t('offDownloadTrack'),
      run: function () {
        // Auch Titel aus einer geladenen Liste lassen sich einzeln entfernen; die Liste gilt dann als teilweise geladen und laedt ihn nicht von selbst nach.
        if (has) OFF.removeTrack(track.Id, true).then(function () { toast(t('offRemoved')); });
        else { toast(t('offStarted', 1)); OFF.downloadTrack(track); }
      }
    };
  }
  // Menüeintrag: komplett geladene Liste direkt vom Gerät abspielen
  function offLocalEntry(ctx) {
    var meta = OFF.available() ? offMetaOf(ctx) : null;
    var ok = !!meta && ctx.kind !== 'mix' && OFF.collState(meta.key) === 'done';
    return { hidden: !ok, icon: 'download_done', label: t('offPlayLocal'), run: function () {
      OFFPLAY.startIds(ctx.tracks.map(function (x) { return x.Id; }), 0, { name: ctx.kind === 'liked' ? t('liked') : ctx.kind === 'album' ? ctx.album.Name : ctx.pl.item.Name });
    } };
  }
  // Kleines grünes Häkchen-Symbol an geladenen Titeln
  function offBadge() {
    var s = el('span', 'ml-dl-ind');
    s.appendChild(icon('download_done'));
    s.hidden = true;
    s.setAttribute('title', t('offDownloaded'));
    return s;
  }
  function offRefreshBadges() {
    ML.qsa('.ml-track', content).forEach(function (r) {
      var b = r.querySelector('.ml-dl-ind');
      if (b) b.hidden = !OFF.has(r.dataset.id);
    });
  }
  OFF.listen(function () { try { offRefreshBadges(); } catch (e) { /* Seite weg */ } });

  /* ---------- Seite "Downloads" ---------- */
  function downloadsHash() { return homeHash() + (state.libraryId ? '&' : '?') + 'mlview=downloads'; }
  function openDownloads() { ensureLibrary().then(function () { go(downloadsHash()); }); }

  function showDownloadsPage(host, seq) {
    host.textContent = '';
    var urls = [];
    var bar = el('div', 'ml-hero-bar');
    bar.appendChild(iconBtn('back', t('back'), 'ml-hero-back', leaveDetail));
    bar.appendChild(el('div', 'ml-hero-bar-title', t('offTitle')));
    host.appendChild(bar);
    var body = el('div', 'ml-dl-page');
    host.appendChild(body);
    var tok = 0, timer = 0;
    function byAdded(x, y) { return (y.added || 0) - (x.added || 0); }

    function section(title) {
      var s = el('section', 'ml-dl-sec');
      if (title) s.appendChild(el('h2', 'ml-dl-h', title));
      body.appendChild(s);
      return s;
    }
    function coverHolder(key, cls) {
      var holder = cover(null, cls);
      if (key) {
        MLOff.getCover(key).then(function (blob) {
          if (!blob) return;
          var u = URL.createObjectURL(blob); urls.push(u);
          var im = el('img'); im.alt = ''; im.src = u;
          holder.appendChild(im);
        }, function () { /* Platzhalter bleibt */ });
      }
      return holder;
    }
    function row(opts) {
      var r = el('div', 'ml-dl-row');
      var main = btn('ml-dl-main');
      main.appendChild(opts.coverEl);
      var tx = el('div', 'ml-dl-text');
      tx.appendChild(el('div', 'ml-dl-title', opts.title));
      if (opts.sub) tx.appendChild(el('div', 'ml-dl-sub', opts.sub));
      main.appendChild(tx);
      if (opts.onOpen) main.addEventListener('click', opts.onOpen); else main.disabled = true;
      r.appendChild(main);
      if (opts.play) r.appendChild(iconBtn('play', t('offPlayLocal'), 'ml-dl-act ml-dl-play', opts.play));
      if (opts.action) r.appendChild(iconBtn(opts.action.icon, opts.action.label, 'ml-dl-act', opts.action.run));
      return r;
    }

    function render() {
      var my = ++tok;
      Promise.all([OFF.load(), OFF.usage(), OFF.estimate(), OFF.persisted(), OFF.tracks()]).then(function (res) {
        if (my !== tok || seq !== state.view || !host.isConnected) return;
        var us = res[1], est = res[2], pers = res[3], tracks = res[4];
        urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = [];
        body.textContent = '';

        // Offline-Modus (von Hand): pausiert alle Serveranfragen, z. B. wenn ein VPN verbunden, aber kein Internet da ist
        var ms = section(t('offModeLbl'));
        var mb = btn('ml-dl-q ml-dl-mode' + (Net.forced() ? ' ml-on' : ''));
        mb.appendChild(el('span', 'ml-dl-q-t', Net.forced() ? t('offModeOff') : t('offModeOn')));
        mb.appendChild(el('span', 'ml-dl-q-s', t('offModeNote')));
        mb.setAttribute('aria-pressed', Net.forced() ? 'true' : 'false');
        mb.addEventListener('click', function () { OFFV.toggleForced(); setTimeout(render, 50); });
        ms.appendChild(mb);

        // Speicher
        var sec = section(t('offStorage'));
        var card = el('div', 'ml-dl-card');
        card.appendChild(el('div', 'ml-dl-big', t('offUsed', fmtBytes(us.bytes))));
        card.appendChild(el('div', 'ml-dl-muted', t('offCounts', countText(us.tracks), us.colls === 1 ? t('offColl1') : t('offCollN', us.colls))));
        if (est && est.quota) {
          var other = Math.max(0, est.usage - us.bytes), free = Math.max(0, est.quota - est.usage);
          var meter = el('div', 'ml-dl-meter');
          var a = el('i', 'ml-dl-m-dl'), o = el('i', 'ml-dl-m-other');
          a.style.width = Math.max(us.bytes ? 1 : 0, us.bytes / est.quota * 100) + '%';
          o.style.width = (other / est.quota * 100) + '%';
          meter.appendChild(a); meter.appendChild(o);
          card.appendChild(meter);
          var leg = el('div', 'ml-dl-legend');
          [['ml-dl-m-dl', t('offBarDl'), us.bytes], ['ml-dl-m-other', t('offBarOther'), other], ['ml-dl-m-free', t('offBarFree'), free]].forEach(function (x) {
            var l = el('span', 'ml-dl-leg');
            l.appendChild(el('i', x[0])); l.appendChild(document.createTextNode(' ' + x[1] + ' ' + fmtBytes(x[2])));
            leg.appendChild(l);
          });
          card.appendChild(leg);
          card.appendChild(el('div', 'ml-dl-note', t('offQuotaNote')));
        }
        card.appendChild(el('div', 'ml-dl-note', pers ? t('offPersistOk') : t('offPersistNo')));
        if (!pers && navigator.storage && navigator.storage.persist) {
          var pb = btn('ml-pill', t('offPersistBtn'));
          pb.addEventListener('click', function () { OFF.persist().then(function (ok) { if (!ok) toast(t('offPersistDenied')); render(); }); });
          card.appendChild(pb);
        }
        sec.appendChild(card);

        // Qualität
        var qs = section(t('offQuality'));
        var qrow = el('div', 'ml-dl-quality');
        [['orig', t('offQOrig'), t('offQOrigSub')], ['mp3', t('offQMp3'), t('offQMp3Sub')]].forEach(function (x) {
          var qb = btn('ml-dl-q' + (OFF.quality() === x[0] ? ' ml-on' : ''));
          qb.appendChild(el('span', 'ml-dl-q-t', x[1])); qb.appendChild(el('span', 'ml-dl-q-s', x[2]));
          qb.setAttribute('aria-pressed', OFF.quality() === x[0] ? 'true' : 'false');
          qb.addEventListener('click', function () { OFF.setQuality(x[0]); });
          qrow.appendChild(qb);
        });
        qs.appendChild(qrow);

        // Läuft gerade
        var jl = OFF.jobList();
        if (jl.length) {
          var js = section(t('offActive'));
          jl.forEach(function (j) {
            var r = el('div', 'ml-dl-job');
            var tx = el('div', 'ml-dl-text');
            tx.appendChild(el('div', 'ml-dl-title', j.name || t('offDownload')));
            tx.appendChild(el('div', 'ml-dl-sub', t('offDownloading', j.done, j.total)));
            var pbar = el('div', 'ml-dl-pbar'), fill = el('i');
            fill.style.width = Math.round(Math.min(1, (j.done + (j.part || 0)) / Math.max(1, j.total)) * 100) + '%';
            pbar.appendChild(fill); tx.appendChild(pbar);
            r.appendChild(tx);
            r.appendChild(iconBtn('close', t('offCancel'), 'ml-dl-act', function () { OFF.cancel(j.key); }));
            js.appendChild(r);
          });
        }

        // Vom Gerät abspielen
        if (tracks.length) {
          var ap = section(t('offFromDevice'));
          var ac = el('div', 'ml-dl-card');
          ac.appendChild(el('div', 'ml-dl-note ml-first', t('offLocalNote')));
          var pr = el('div', 'ml-dl-playrow');
          var pa = btn('ml-pill ml-primary', t('offPlayAll'));
          pa.addEventListener('click', function () { OFFPLAY.startIds(tracks.slice().sort(byAdded).map(function (x) { return x.id; }), 0, { name: t('offTitle') }); });
          var ps = btn('ml-pill', t('offShuffleAll'));
          ps.addEventListener('click', function () { OFFPLAY.startIds(tracks.map(function (x) { return x.id; }), -1, { shuffle: true, name: t('offTitle') }); });
          pr.appendChild(pa); pr.appendChild(ps); ac.appendChild(pr);
          ap.appendChild(ac);
        }

        // Geladene Listen
        var colls = OFF.allColls().sort(function (x, y) { return (y.added || 0) - (x.added || 0); });
        var size = {};
        tracks.forEach(function (x) { size[x.id] = x.size || 0; });
        if (colls.length) {
          var cs = section(t('offColls'));
          colls.forEach(function (c) {
            var have = c.ids.filter(function (id) { return OFF.has(id); }).length;
            var bytes = c.ids.reduce(function (s, id) { return s + (size[id] || 0); }, 0);
            var sub = [have < c.ids.length ? t('offPartial', have, c.ids.length) : countText(c.ids.length), fmtBytes(bytes)].join(' • ');
            cs.appendChild(row({
              play: have ? function () { OFFPLAY.startIds(c.ids, 0, { name: c.name }); } : null,
              coverEl: coverHolder(c.coverKey, 'ml-dl-cover'), title: c.name, sub: sub,
              onOpen: c.href ? function () { go(c.href); } : null,
              action: { icon: 'del', label: t('offRemove'), run: function () {
                confirmSheet(t('offRemoveTitle'), t('offRemoveText', c.name), t('offRemove'), true).then(function (yes) { if (yes) OFF.removeColl(c.key).then(function () { toast(t('offRemoved')); }); });
              } }
            }));
          });
        }
        // Einzelne Titel
        var singles = tracks.filter(function (x) { return x.explicit; }).sort(function (x, y) { return (y.added || 0) - (x.added || 0); });
        if (singles.length) {
          var ss = section(t('offSingles'));
          singles.forEach(function (x) {
            ss.appendChild(row({
              play: function () { OFFPLAY.startIds([x.id], 0, { name: x.name }); },
              coverEl: coverHolder(x.coverKey, 'ml-dl-cover'), title: x.name, sub: [x.artist, fmtBytes(x.size)].filter(Boolean).join(' • '),
              action: { icon: 'del', label: t('offRemove'), run: function () { OFF.removeTrack(x.id).then(function () { toast(t('offRemoved')); }); } }
            }));
          });
        }
        if (!colls.length && !singles.length) body.appendChild(el('p', 'ml-dl-empty', t('offNone')));
        if (colls.length || singles.length) {
          var clr = btn('ml-pill ml-dl-clear', t('offClearAll'));
          clr.addEventListener('click', function () {
            confirmSheet(t('offClearTitle'), t('offClearText'), t('offClearAll'), true).then(function (yes) { if (yes) OFF.clearAll().then(function () { toast(t('offRemoved')); }); });
          });
          body.appendChild(clr);
        }
      }, function () { if (my === tok && seq === state.view) { body.textContent = ''; body.appendChild(el('p', 'ml-dl-empty', t('offUnsupported'))); } });
    }
    var off = OFF.listen(function () {
      if (seq !== state.view || !host.isConnected) { off(); return; }
      clearTimeout(timer); timer = setTimeout(render, 350);
    });
    render();
  }
  /* ---------- Download-Fortschritt oben (wie bei Spotify) ----------
     Solange Titel geladen werden, steht oben eine Karte: Name, wie viele Titel fertig sind, Prozent, geladene Menge, Tempo, geschaetzte Restzeit.
     Sie erscheint auf jeder Seite (auch ausserhalb der Spotify-Ansicht) und verschwindet, wenn alles geladen ist; das Kreuz bricht ab. */
  (function () {
    var extra = {
      de: {
        dlTitle: 'Wird heruntergeladen', dlCount: '{0} von {1} Titeln', dlLeft: 'noch ca. {0}', dlFailedN: '{0} fehlgeschlagen', dlCancel: 'Download abbrechen',
        dlMany: '{0} Downloads', dlCancelled: 'Wird abgebrochen …', dlSecShort: '{0} s', dlMin: '{0} Min.', dlHour: '{0} Std.'
      },
      en: {
        dlTitle: 'Downloading', dlCount: '{0} of {1} tracks', dlLeft: 'about {0} left', dlFailedN: '{0} failed', dlCancel: 'Cancel download',
        dlMany: '{0} downloads', dlCancelled: 'Cancelling …', dlSecShort: '{0} s', dlMin: '{0} min', dlHour: '{0} h'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  var DLBAR = (function () {
    var card = null, ui = {}, timer = 0;
    function eta(sec) {
      sec = Math.max(1, Math.round(sec));
      if (sec < 60) return t('dlSecShort', sec);
      if (sec < 3600) { var m = Math.floor(sec / 60), s = sec % 60; return t('dlMin', m) + (m < 10 && s ? ' ' + t('dlSecShort', s) : ''); }
      var h = Math.floor(sec / 3600); return t('dlHour', h) + ' ' + t('dlMin', Math.round((sec % 3600) / 60));
    }
    function ensure() {
      if (card) return card;
      card = el('div', 'ml-dlbar');
      card.setAttribute('role', 'status');
      card.hidden = true;
      var top = el('div', 'ml-dlbar-top');
      ui.icon = el('span', 'ml-dlbar-ic'); ui.icon.appendChild(icon('download_circle'));
      var txt = el('div', 'ml-dlbar-txt');
      ui.title = el('div', 'ml-dlbar-title');
      ui.count = el('div', 'ml-dlbar-count');
      ui.info = el('div', 'ml-dlbar-info');
      add(txt, ui.title, ui.count, ui.info);
      ui.x = iconBtn('close', t('dlCancel'), 'ml-dlbar-x', function () { OFF.cancelAll(); paint(); });
      add(top, ui.icon, txt, ui.x);
      ui.bar = el('div', 'ml-dlbar-bar'); ui.fill = el('div', 'ml-dlbar-fill'); ui.bar.appendChild(ui.fill);
      add(card, top, ui.bar);
      document.body.appendChild(card);
      return card;
    }
    function paint() {
      var s = OFF.stats();
      if (!s) {
        if (card) card.hidden = true;
        clearInterval(timer); timer = 0;
        return;
      }
      ensure();
      card.hidden = false;
      var pct = Math.floor(s.fraction * 100);
      ui.title.textContent = s.cancelled ? t('dlCancelled') : (s.name ? t('dlTitle') + ' · ' + s.name : t('dlTitle') + (s.jobs > 1 ? ' · ' + t('dlMany', s.jobs) : ''));
      ui.count.textContent = t('dlCount', Math.min(s.done, s.total), s.total) + ' · ' + pct + ' %' + (s.failed ? ' · ' + t('dlFailedN', s.failed) : '');
      var parts = [];
      if (s.loaded > 0) parts.push(s.estTotal ? fmtBytes(s.loaded) + ' / ' + fmtBytes(s.estTotal) : fmtBytes(s.loaded));
      if (s.rate > 0) parts.push(fmtBytes(s.rate) + '/s');
      if (s.eta != null && !s.cancelled) parts.push(t('dlLeft', eta(s.eta)));
      ui.info.textContent = parts.join(' · ');
      ui.fill.style.width = (s.fraction * 100).toFixed(1) + '%';
      ui.card = card;
    }
    function tick() { if (!timer) timer = setInterval(background('Download-Anzeige', 500, paint), 500); paint(); }
    OFF.listen(tick);
    return { paint: paint, tick: tick };
  })();

  /* ---------- Offline-Ansichten: Start, Bibliothek, Suche und Listen aus den heruntergeladenen Daten ---------- */
  (function () {
    var extra = {
      de: {
        offPill: 'Offline', offPillForced: 'Offline-Modus', offModeLbl: 'Offline-Modus', offModeOn: 'Offline-Modus einschalten', offModeOff: 'Offline-Modus beenden',
        offModeNote: 'Pausiert alle Anfragen an den Server und zeigt nur Heruntergeladenes. Hilft, wenn das VPN verbunden ist, aber kein Internet da ist. Ohne den Schalter erkennt die App fehlende Verbindung selbst.',
        offModeOnToast: 'Offline-Modus an', offModeOffToast: 'Offline-Modus beendet', offChecking: 'Verbindung wird geprüft …', offPillTip: 'Server nicht erreichbar. Tippen, um die Verbindung zu prüfen.',
        offPillTipForced: 'Offline-Modus ist an. Tippen zum Beenden.',
        offHomeText: 'Du hörst, was auf diesem Gerät gespeichert ist.', offHomeEmpty: 'Noch nichts heruntergeladen. Lade Playlists oder Alben herunter, solange du online bist.',
        offUnavail: 'Das ist offline nicht verfügbar, weil es nicht heruntergeladen wurde.', offSearchPh: 'In heruntergeladenen Titeln suchen', offSearchHint: 'Suche in dem, was auf diesem Gerät gespeichert ist.',
        offPlaylistsShelf: 'Playlists', offAlbumsShelf: 'Alben', offMixesShelf: 'Mixe', offOpenDownloads: 'Downloads verwalten', offFromDeviceBadge: 'Vom Gerät'
      },
      en: {
        offPill: 'Offline', offPillForced: 'Offline mode', offModeLbl: 'Offline mode', offModeOn: 'Turn on offline mode', offModeOff: 'End offline mode',
        offModeNote: 'Pauses all requests to the server and shows downloads only. Helps when a VPN is connected but there is no internet. Without the switch the app detects a missing connection by itself.',
        offModeOnToast: 'Offline mode on', offModeOffToast: 'Offline mode ended', offChecking: 'Checking connection …', offPillTip: 'Server not reachable. Tap to check the connection.',
        offPillTipForced: 'Offline mode is on. Tap to end it.',
        offHomeText: 'You are listening to what is stored on this device.', offHomeEmpty: 'Nothing downloaded yet. Download playlists or albums while you are online.',
        offUnavail: 'This is not available offline because it was not downloaded.', offSearchPh: 'Search downloaded tracks', offSearchHint: 'Searches what is stored on this device.',
        offPlaylistsShelf: 'Playlists', offAlbumsShelf: 'Albums', offMixesShelf: 'Mixes', offOpenDownloads: 'Manage downloads', offFromDeviceBadge: 'From device'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  ICONS.wifi_off = 'M23.64 7c-.45-.34-4.93-4-11.64-4-1.5 0-2.89.19-4.15.48L18.18 13.8 23.64 7zm-6.6 8.22L3.27 1.44 2 2.72l2.05 2.06C1.91 5.76.59 6.82.36 7l11.63 14.49.01.01.01-.01 3.9-4.86 3.32 3.32 1.27-1.27-3.46-3.46z';

  var OFFV = (function () {
    function collKey(kind, id) { return kind === 'playlist' ? 'pl:' + nid(id) : kind === 'album' ? 'al:' + nid(id) : kind === 'liked' ? 'liked' : id; }
    function hrefOfColl(c) {
      if (c.href) return c.href;
      if (c.key.indexOf('pl:') === 0) return '#/details?id=' + c.key.slice(3);
      if (c.key.indexOf('al:') === 0) return '#/details?id=' + c.key.slice(3);
      return '';
    }
    // Kleines Bild aus dem Gerätespeicher
    function coverOf(key, cls) {
      var holder = cover(null, cls);
      if (key) OFFPLAY.coverUrl(key).then(function (u) {
        if (!u) return;
        var im = el('img'); im.alt = ''; im.src = u; holder.appendChild(im);
      });
      return holder;
    }
    // Titel einer Sammlung im Format der Server-Antworten (Cover vorgeladen)
    function collTracks(c) {
      return MLOff.allTracks().then(function (all) {
        var by = {}; all.forEach(function (x) { by[x.id] = x; });
        var metas = c.ids.map(function (id) { return by[id]; }).filter(Boolean);
        return metasToItems(metas);
      });
    }
    function metasToItems(metas) {
      return Promise.all(metas.map(function (m) { return OFFPLAY.coverUrl(m.coverKey); })).then(function () { return metas.map(function (m) { return OFFPLAY.itemOf(m); }); });
    }

    /* ---- Listen-Seiten ---- */
    function unavailable(host) {
      host.textContent = '';
      var bar = el('div', 'ml-hero-bar');
      bar.appendChild(iconBtn('back', t('back'), 'ml-hero-back', leaveDetail));
      host.appendChild(bar);
      emptyNote(host, t('offUnavail'));
    }
    function showDetail(host, seq, kind, id, mix) {
      renderDetailLoading(host);
      OFF.load().then(function () {
        var c = OFF.coll(collKey(kind, mix ? mix.key : id));
        if (!c) { if (seq === state.view) unavailable(host); return; }
        return collTracks(c).then(function (tracks) {
          if (seq !== state.view) return;
          var base;
          if (kind === 'playlist') {
            base = { kind: 'playlist', pl: { id: id, item: { Id: id, Name: c.name, Overview: '', ChildCount: tracks.length, ImageTags: {} }, info: { ownerName: c.sub || '', ownerId: '', isOwner: false, canEdit: false, isPublic: false, sharedWithMe: false, customCover: false } }, tracks: tracks, canEdit: false };
          } else if (kind === 'album') {
            var first = tracks[0] || {};
            base = { kind: 'album', album: { Id: id, Name: c.name, AlbumArtist: first.AlbumArtist || c.sub || '', Artists: first.Artists || [], ProductionYear: first.ProductionYear, Type: 'MusicAlbum' }, tracks: tracks, canEdit: false };
          } else if (kind === 'liked') {
            base = { kind: 'liked', tracks: tracks, canEdit: false };
          } else {
            base = { kind: 'mix', mix: { kind: mix.kind, id: mix.id, key: mix.key, title: c.name, label: mix.label, name: mix.name || '', sub: c.sub || '' }, tracks: tracks, canEdit: false };
          }
          var ctx = makeDetailCtx(host, base);
          ctx.offline = true;
          ctx.reload = function () { /* nichts nachzuladen */ };
          buildDetail(host, ctx);
        });
      }).then(null, function () { if (seq === state.view) unavailable(host); });
    }

    /* ---- Kacheln und Zeilen ---- */
    function ctxOf(c) { return OFFPLAY.ctxFromColl(c.key); }
    function playColl(c, shuffle) {
      return OFFPLAY.startIds(c.ids, shuffle ? -1 : 0, { name: c.name, coll: c.key, shuffle: shuffle ? true : undefined });
    }
    function haveCount(c) { return c.ids.filter(function (id) { return OFF.has(id); }).length; }
    function subOf(c) {
      var n = haveCount(c);
      if (c.type === 'album' || c.type === 'mix') return c.sub || countText(n);
      return countText(n);
    }
    function collCover(c, cls) { return c.type === 'liked' ? likedCoverEl(cls) : coverOf(c.coverKey, cls); }
    function collTile(c) {
      var key = ctxOf(c);
      return tile({
        ctx: key, title: c.name, sub: subOf(c), coverEl: collCover(c, 'ml-tile-cover'),
        onClick: function () { var h = hrefOfColl(c); if (h) go(h); },
        play: haveCount(c) ? function () { pressCtx(key, function () { return playColl(c, false); }); } : null
      });
    }
    function collRow(c) {
      return libRow({
        id: ctxOf(c), coverEl: collCover(c, 'ml-row-cover'), title: c.name,
        sub: [c.type === 'album' ? t('album') : c.type === 'mix' ? t('mixLbl') : t('playlist'), subOf(c)].filter(Boolean).join(' • '),
        onClick: function () { var h = hrefOfColl(c); if (h) go(h); }
      });
    }
    function sortedColls() { return OFF.allColls().filter(function (c) { return haveCount(c) > 0; }).sort(function (a, b) { return (b.added || 0) - (a.added || 0); }); }

    /* ---- Start ---- */
    function renderHome(host, seq) {
      host.textContent = '';
      var head = el('div', 'ml-topbar');
      head.appendChild(profileButton());
      head.appendChild(el('h1', 'ml-page-title ml-inline', t('offPill')));
      host.appendChild(head);
      var body = el('div', 'ml-home-body');
      host.appendChild(body);
      OFF.load().then(function () { return MLOff.allTracks(); }).then(function (tracks) {
        if (seq !== state.view) return;
        body.textContent = '';
        var colls = sortedColls();
        var singles = tracks.filter(function (x) { return x.explicit; }).sort(function (x, y) { return (y.added || 0) - (x.added || 0); });
        if (!tracks.length) { emptyNote(body, t('offHomeEmpty'), t('offOpenDownloads'), openDownloads); return; }
        var card = el('div', 'ml-off-card');
        card.appendChild(el('p', 'ml-off-text', t('offHomeText')));
        var pr = el('div', 'ml-dl-playrow');
        var pa = btn('ml-pill ml-primary', t('offPlayAll'));
        pa.addEventListener('click', function () { OFFPLAY.startIds(tracks.slice().sort(function (x, y) { return (y.added || 0) - (x.added || 0); }).map(function (x) { return x.id; }), 0, { name: t('offTitle') }); });
        var ps = btn('ml-pill', t('offShuffleAll'));
        ps.addEventListener('click', function () { OFFPLAY.startIds(tracks.map(function (x) { return x.id; }), -1, { shuffle: true, name: t('offTitle') }); });
        pr.appendChild(pa); pr.appendChild(ps); card.appendChild(pr);
        if (Net.forced()) {
          var end = btn('ml-pill', t('offModeOff'));
          end.addEventListener('click', function () { Net.setForced(false); toast(t('offModeOffToast')); });
          pr.appendChild(end);
        }
        body.appendChild(card);
        var pls = colls.filter(function (c) { return c.type === 'playlist' || c.type === 'liked'; });
        shelf(body, t('offPlaylistsShelf'), pls.map(collTile));
        shelf(body, t('offAlbumsShelf'), colls.filter(function (c) { return c.type === 'album'; }).map(collTile));
        shelf(body, t('offMixesShelf'), colls.filter(function (c) { return c.type === 'mix'; }).map(collTile));
        if (singles.length) {
          shelf(body, t('offSingles'), singles.slice(0, 30).map(function (x) {
            function go1() { OFFPLAY.startIds([x.id], 0, { name: x.name }); }
            return tile({ title: x.name, sub: x.artist, coverEl: coverOf(x.coverKey, 'ml-tile-cover'), onClick: go1, play: go1 });
          }));
        }
        var more = btn('ml-pill ml-dl-clear', t('offOpenDownloads'));
        more.addEventListener('click', openDownloads);
        body.appendChild(more);
        markContext();
      }, function () { if (seq === state.view) { body.textContent = ''; emptyNote(body, t('offUnavail')); } });
    }

    /* ---- Bibliothek ---- */
    function libList(list, alive) {
      list.textContent = '';
      var seg = state.libSeg;
      OFF.load().then(function () {
        if (!alive()) return;
        list.textContent = '';
        var colls = sortedColls();
        if (seg === 'playlists') colls = colls.filter(function (c) { return c.type === 'playlist' || c.type === 'liked' || c.type === 'mix'; });
        else if (seg === 'albums') colls = colls.filter(function (c) { return c.type === 'album'; });
        else colls = [];
        colls.forEach(function (c) { list.appendChild(collRow(c)); });
        if (!colls.length) list.appendChild(el('p', 'ml-muted ml-pad', seg === 'artists' ? t('offUnavail') : t('offHomeEmpty')));
        markSide(); markContext();
      });
    }

    /* ---- Suche in den geladenen Titeln ---- */
    function renderSearch(host, seq) {
      host.textContent = '';
      var head = el('div', 'ml-search-head');
      head.appendChild(el('h1', 'ml-page-title', t('tabSearch')));
      var input = el('input', 'ml-field ml-search-big');
      input.type = 'search'; input.placeholder = t('offSearchPh'); input.setAttribute('autocomplete', 'off'); input.value = searchTerm;
      head.appendChild(input);
      host.appendChild(head);
      var out = el('div', 'ml-search-out');
      host.appendChild(out);
      var token = 0;
      function run() {
        var q = input.value.trim().toLowerCase();
        searchTerm = input.value;
        var my = ++token;
        out.textContent = '';
        if (!q) { out.appendChild(el('p', 'ml-muted ml-pad', t('offSearchHint'))); return; }
        MLOff.allTracks().then(function (all) {
          var hit = all.filter(function (m) { return (m.name + ' ' + m.artist + ' ' + m.album).toLowerCase().indexOf(q) >= 0; }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }).slice(0, 100);
          return metasToItems(hit);
        }).then(function (items) {
          if (my !== token || seq !== state.view) return;
          out.textContent = '';
          if (!items.length) { out.appendChild(el('p', 'ml-muted ml-pad', t('noResults', input.value.trim()))); return; }
          var ctx = songListCtx();
          ctx.tracks = items;
          ctx.listEl = el('div', 'ml-tracks');
          out.appendChild(ctx.listEl);
          ctx.renderTracks();
        });
      }
      var timer = 0;
      input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 180); });
      run();
    }

    /* ---- Kopf: Hinweis "Offline" und Schalter ---- */
    var pill = null;
    function ensurePill() {
      if (pill || !root) return pill;
      pill = btn('ml-offpill');
      pill.appendChild(icon('wifi_off'));
      pill.appendChild(el('span', 'ml-offpill-t'));
      pill.addEventListener('click', function () {
        if (Net.forced()) { Net.setForced(false); toast(t('offModeOffToast')); }
        else { toast(t('offChecking')); Net.probeNow(); }
      });
      root.appendChild(pill);
      return pill;
    }
    function paintPill() {
      var on = Net.offline();
      document.body.classList.toggle('ml-offline', on);
      if (!ensurePill()) return;
      pill.hidden = !on;
      pill.querySelector('.ml-offpill-t').textContent = Net.forced() ? t('offPillForced') : t('offPill');
      var tip = Net.forced() ? t('offPillTipForced') : t('offPillTip');
      pill.title = tip; pill.setAttribute('aria-label', tip);
    }
    function toggleForced() {
      var on = !Net.forced();
      Net.setForced(on);
      toast(t(on ? 'offModeOnToast' : 'offModeOffToast'));
    }
    // Beim Wechsel zwischen online und offline wird die offene Seite neu aufgebaut.
    var lastOff = null;
    Net.onChange(function (off) {
      paintPill();
      if (lastOff === off) return;
      lastOff = off;
      if (!root || root.hidden) return;
      try {
        state.key = '';
        if (!off) { try { ML.refresh(); } catch (e) { /* ignorieren */ } }
        onRoute(ML.route());
        if (side && isWide()) scheduleSide();
        Player.repaint();
      } catch (e) { if (window.console) console.error('Music Look offline', e); }
    });
    return {
      showDetail: showDetail, renderHome: renderHome, libList: libList, renderSearch: renderSearch, unavailable: unavailable,
      paintPill: paintPill, toggleForced: toggleForced
    };
  })();

  /* ---------- Vom Gerät abspielen: geladene Titel laufen in der normalen Player-Oberfläche (ohne Server) ----------
     Dieses Modul ist nur die Wiedergabe-Quelle (eigenes Audio-Element, Warteschlange, Zufall, Wiederholen). Es liefert dem
     Player eine nachgebildete Sitzung; Leiste, Vollansicht, Songtext und Warteschlange sind dieselben wie online. */
  (function () {
    var extra = {
      de: {
        streamFallback: 'Keine Fernsteuerung – der Titel spielt direkt auf diesem Gerät.', offPlayLocal: 'Vom Gerät abspielen', offPlayAll: 'Alle abspielen', offShuffleAll: 'Zufall', offFromDevice: 'Vom Gerät', offLocalFail: 'Titel nicht abspielbar. Lade ihn noch einmal herunter.',
        offNotAvail: 'Du bist offline. Dieser Titel ist nicht heruntergeladen.', offHandover: 'Keine Verbindung – es läuft vom Gerät an derselben Stelle weiter.',
        fromPlaylistCtx: 'Wiedergabe aus Playlist', fromAlbumCtx: 'Wiedergabe aus Album', fromLikedCtx: 'Wiedergabe aus', fromMixCtx: 'Wiedergabe aus Mix',
        fromRadioCtx: 'Wiedergabe aus Radio', fromMixtapeCtx: 'Wiedergabe aus Mixtape', lyricsBig: 'Songtext vergrößern', lyricsSmall: 'Songtext verkleinern'
      },
      en: {
        streamFallback: 'No remote control – playing directly on this device.', offPlayLocal: 'Play from device', offPlayAll: 'Play all', offShuffleAll: 'Shuffle', offFromDevice: 'From device', offLocalFail: 'Track cannot be played. Download it again.',
        offNotAvail: 'You are offline. This track is not downloaded.', offHandover: 'No connection – continuing from the device at the same position.',
        fromPlaylistCtx: 'Playing from playlist', fromAlbumCtx: 'Playing from album', fromLikedCtx: 'Playing from', fromMixCtx: 'Playing from mix',
        fromRadioCtx: 'Playing from radio', fromMixtapeCtx: 'Playing from mixtape', lyricsBig: 'Enlarge lyrics', lyricsSmall: 'Shrink lyrics'
      }
    };
    Object.keys(extra).forEach(function (l) { Object.keys(extra[l]).forEach(function (k) { STR[l][k] = extra[l][k]; }); });
  })();

  var OFFPLAY = (function () {
    var D = MLOff;
    var aud = null;                       // eigenes Audio-Element (Jellyfins Element bleibt unberührt)
    var P = { queue: [], order: [], idx: -1, shuffle: false, repeat: 'RepeatNone', cur: null, url: '', ctxId: '', name: '', startedAt: 0, startPos: 0, startPaused: false };
    var tok = 0, covers = {}, coverWait = {}, handlers = false, active = false, items = {};
    var streaming = false, progTimer = null, reported = null;   // Notweg: Wiedergabe direkt vom Server auf diesem Geraet

    function coverUrl(key) {
      if (!key) return Promise.resolve('');
      if (covers[key] != null) return Promise.resolve(covers[key]);
      if (coverWait[key]) return coverWait[key];
      coverWait[key] = D.getCover(key).then(function (b) { covers[key] = b ? URL.createObjectURL(b) : ''; delete coverWait[key]; return covers[key]; }, function () { delete coverWait[key]; return ''; });
      return coverWait[key];
    }
    // Titel im Format der Server-Antworten, damit alle Teile des Players ihn unverändert verwenden (ohne Album- und Künstler-IDs: nichts davon ist offline erreichbar)
    function itemOf(m) {
      if (m.server) return m.server;   // Notweg: der Titel kommt vom Server und hat schon alle Felder
      var it = items[m.id];
      if (it) return it;
      it = {
        Id: m.id, Name: m.name || '', Artists: m.artists && m.artists.length ? m.artists.slice() : (m.artist ? [m.artist] : []),
        AlbumArtist: m.albumArtist || '', Album: m.album || '', ProductionYear: m.year || undefined, Genres: (m.genres || []).slice(),
        RunTimeTicks: m.ticks || 0, IndexNumber: m.index || undefined, ParentIndexNumber: m.disc || undefined,
        Type: 'Audio', MediaType: 'Audio', People: [], UserData: { IsFavorite: false }, __local: true
      };
      Object.defineProperty(it, '__cover', { enumerable: false, get: function () { return m.coverKey ? (covers[m.coverKey] || '') : ''; } });
      items[m.id] = it;
      return it;
    }

    function ensureAudio() {
      if (aud) return;
      aud = new Audio(); aud.preload = 'auto';
      aud.addEventListener('playing', ML.syncTimers); aud.addEventListener('pause', ML.syncTimers);
      try { var ja = document.querySelector('audio.mediaPlayerAudio'); if (ja && isFinite(ja.volume)) aud.volume = ja.volume; } catch (e) { /* Standard */ }
      aud.addEventListener('ended', function () { if (P.repeat === 'RepeatOne') { aud.currentTime = 0; aud.play(); } else advance(1); });
      aud.addEventListener('error', function () {
        if (!(P.cur && active)) return;
        if (streaming && !P.cur.__transcode) {   // Direktwiedergabe nicht moeglich (Format): einmal als MP3 umgewandelt versuchen
          P.cur.__transcode = true;
          ML.dlog('Notweg: Format nicht abspielbar, zweiter Versuch umgewandelt (' + P.cur.id + ')');
          var at = aud.currentTime || 0;
          aud.src = streamUrl(P.cur, true);
          try { if (at > 1) aud.currentTime = at; } catch (e) { /* egal */ }
          aud.play().catch(function () { Player.repaint(); });
          return;
        }
        if (streaming) ML.dlog('Notweg: Titel nicht abspielbar (' + P.cur.id + ')');
        toast(t('offLocalFail')); advance(1);
      });
      ['play', 'pause', 'volumechange', 'seeked'].forEach(function (ev) { aud.addEventListener(ev, function () { if (active) { position(); Player.repaint(); if (streaming && ev !== 'volumechange') report('progress'); } }); });
      aud.addEventListener('loadedmetadata', function () { position(); try { applySpeed(); } catch (e) { /* kein Tempo */ } });
      // Startet Jellyfin selbst eine Wiedergabe (anderer Titel, anderes Gerät), übernimmt sie: die lokale endet.
      document.addEventListener('play', function (e) {
        var a = e.target;
        if (active && a && a.classList && a.classList.contains('mediaPlayerAudio') && Date.now() - P.startedAt > 1500) stop();
      }, true);
    }
    function pauseServer() {
      try { var ja = document.querySelector('audio.mediaPlayerAudio'); if (ja && !ja.paused) ja.pause(); } catch (e) { /* kein Element */ }
      try { if (Player.targetId()) Player.adoptLocal(); } catch (e) { /* kein Player */ }
    }

    /* ---- Steuerung ---- */
    function buildOrder(first) {
      var n = P.queue.length, a = [], i;
      if (P.shuffle) {
        for (i = 0; i < n; i++) if (i !== first) a.push(i);
        for (i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; }
        if (first != null && first >= 0) a.unshift(first);
      } else for (i = 0; i < n; i++) a.push(i);
      P.order = a;
    }
    // Schlüssel der Download-Sammlung -> Schlüssel, unter dem der Player die Liste kennt (Playlist = ID, Album = album:ID)
    function ctxFromColl(k) {
      k = String(k || '');
      if (k.indexOf('pl:') === 0) return k.slice(3);
      if (k.indexOf('al:') === 0) return 'album:' + k.slice(3);
      return k;
    }
    // ids: Titel-IDs in Wiedergabereihenfolge; start: Index (-1 = beliebig); opts: { name, shuffle, ctx (Player-Schlüssel), coll (Download-Schlüssel) }
    function startIds(ids, start, opts) {
      opts = opts || {};
      return D.allTracks().then(function (all) {
        var byId = {}; all.forEach(function (x) { byId[x.id] = x; });
        var list = [], seen = {}, startId = start >= 0 && ids[start] ? nid(ids[start]) : '';
        ids.forEach(function (id) { var k = nid(id), m = byId[k]; if (m && !seen[k]) { seen[k] = 1; list.push(m); } });
        if (!list.length) { ML.dlog('Lokal: kein Titel auf dem Geraet'); toast(t('offNotAvail')); return false; }
        ML.dlog('Lokal: Start mit ' + list.length + ' Titeln');
        var first = 0;
        if (start < 0) first = Math.floor(Math.random() * list.length);
        else if (startId) { for (var i = 0; i < list.length; i++) if (list[i].id === startId) { first = i; break; } }
        return Promise.all(list.slice(Math.max(0, first - 1), first + 2).map(function (m) { return coverUrl(m.coverKey); })).then(function () {
          ensureAudio();
          pauseServer();
          P.queue = list; P.name = opts.name || '';
          P.ctxId = opts.ctx ? String(opts.ctx) : ctxFromColl(opts.coll);
          if (opts.shuffle != null) P.shuffle = !!opts.shuffle;
          buildOrder(first); P.idx = P.shuffle ? 0 : first; P.startedAt = Date.now();   // ohne Zufall startet genau der gewuenschte Titel
          P.startPos = opts.positionSec > 0 ? opts.positionSec : 0; P.startPaused = !!opts.paused;
          if (opts.repeat === 'RepeatAll' || opts.repeat === 'RepeatOne') P.repeat = opts.repeat;
          active = true;
          bindKeys();
          playCurrent();
          return true;
        });
      });
    }
    function current() { return P.queue[P.order[P.idx]] || null; }
    function playCurrent() {
      var tr = current();
      if (!tr) return;
      if (streaming) return playStream(tr);
      var my = ++tok;
      Promise.all([D.getBlob(tr.id), coverUrl(tr.coverKey)]).then(function (r) {
        if (my !== tok) return;
        var blob = r[0];
        if (!blob) { toast(t('offLocalFail')); return advance(1); }
        if (P.url) URL.revokeObjectURL(P.url);
        P.url = URL.createObjectURL(blob); P.cur = tr;
        aud.src = P.url;
        try { applySpeed(); } catch (e) { /* kein Tempo */ }
        var sp = P.startPos, startPaused = P.startPaused;
        P.startPos = 0; P.startPaused = false;
        if (sp > 0) {   // Startposition (Wechsel vom Server auf die lokale Datei): vor dem Laden setzen und nach den Metadaten nochmals pruefen
          try { aud.currentTime = sp; } catch (e) { /* nach den Metadaten */ }
          var fix = function () { aud.removeEventListener('loadedmetadata', fix); if (my === tok && Math.abs((aud.currentTime || 0) - sp) > 1) { try { aud.currentTime = sp; } catch (e) { /* egal */ } } };
          aud.addEventListener('loadedmetadata', fix);
        }
        if (startPaused) Player.repaint();
        else { var p = aud.play(); if (p && p.catch) p.catch(function () { Player.repaint(); }); }
        meta(tr);
        Player.syncLocal();
        // Umgebende Titel vorladen: Cover für Warteschlange und "Als Nächstes"
        for (var k = 1; k <= 4; k++) { var nx = P.queue[P.order[P.idx + k]]; if (nx) coverUrl(nx.coverKey); }
      }, function () { toast(t('offLocalFail')); });
    }
    function advance(dir) {
      if (!P.queue.length || !aud) return;
      var n = P.order.length, ni = P.idx + dir;
      if (ni >= n) {
        if (P.repeat === 'RepeatAll') ni = 0; else { aud.pause(); aud.currentTime = 0; if (streaming) report('stop'); Player.repaint(); return; }
      }
      if (ni < 0) { if (P.repeat === 'RepeatAll') ni = n - 1; else { aud.currentTime = 0; return; } }
      P.idx = ni; playCurrent();
    }
    function jump(i) { if (!active || i < 0 || i >= P.order.length) return; P.idx = i; playCurrent(); }
    function stop() {
      if (!active) return;
      ML.dlog((streaming ? 'Notweg' : 'Lokal') + ': Wiedergabe beendet');
      if (streaming) { report('stop'); clearInterval(progTimer); progTimer = null; streaming = false; reported = null; }
      active = false; tok++;
      if (aud) { aud.pause(); aud.removeAttribute('src'); try { aud.load(); } catch (e) { /* egal */ } }
      if (P.url) { URL.revokeObjectURL(P.url); P.url = ''; }
      P.cur = null; P.queue = []; P.order = []; P.idx = -1; P.ctxId = ''; P.name = ''; items = {};
      try { if ('mediaSession' in navigator) navigator.mediaSession.metadata = null; } catch (e) { /* egal */ }
      Player.dropLocal();
    }
    function setShuffle(on) {
      P.shuffle = !!on;
      if (P.queue.length && P.cur) { var ci = P.order[P.idx]; buildOrder(P.shuffle ? ci : null); P.idx = P.shuffle ? 0 : ci; }
      Player.syncLocal();
    }
    function setRepeat(mode) { P.repeat = mode === 'RepeatAll' || mode === 'RepeatOne' ? mode : 'RepeatNone'; Player.syncLocal(); }

    // Nachgebildete Sitzung im Format des Servers
    function session() {
      if (!active || !P.cur || !aud) return null;
      var vol = Math.round(Math.pow(Math.max(0, Math.min(1, aud.volume)), 1 / 3) * 100);
      return {
        Id: 'local', Stream: streaming, DeviceName: '', Client: 'Music Look', SupportsRemoteControl: false, UserId: uid(),
        NowPlayingItem: itemOf(P.cur),
        PlayState: { IsPaused: aud.paused, PositionTicks: Math.round((aud.currentTime || 0) * 1e7), RepeatMode: P.repeat, PlaybackOrder: P.shuffle ? 'Shuffle' : 'Default', VolumeLevel: vol },
        PlaylistItemId: 'l' + P.order[P.idx],
        NowPlayingQueue: P.order.map(function (i) { return { Id: P.queue[i].id, PlaylistItemId: 'l' + i }; })
      };
    }
    // Titel der Warteschlange (für die Listen) samt geladenen Covern
    function itemFor(id) {
      var k = nid(id);
      for (var i = 0; i < P.queue.length; i++) if (P.queue[i].id === k) return itemOf(P.queue[i]);
      return null;
    }
    function preload(ids) {
      var jobs = [];
      ids.forEach(function (id) { var k = nid(id); for (var i = 0; i < P.queue.length; i++) if (P.queue[i].id === k) { jobs.push(coverUrl(P.queue[i].coverKey)); break; } });
      return Promise.all(jobs);
    }

    /* ---- Sperrbildschirm (Media Session). Jellyfin bindet seine Tasten nur einmal; sie werden hier ersetzt und leiten bei
       Serverwiedergabe an dieselbe Sitzung weiter. ---- */
    function serverCmd(path) { return withSession(function (s) { return sessionCall(s, path); }).then(function () { Player.kick(); }, function () { /* egal */ }); }
    function bindKeys() {
      if (handlers || !('mediaSession' in navigator)) return;
      handlers = true;
      var set = function (a, f) { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) { /* nicht unterstützt */ } };
      set('play', function () { if (active) aud.play(); else Player.toggle(); });
      set('pause', function () { if (active) aud.pause(); else Player.toggle(); });
      set('previoustrack', function () { if (active) { if (aud.currentTime > 3) aud.currentTime = 0; else advance(-1); } else serverCmd('Playing/PreviousTrack'); });
      set('nexttrack', function () { if (active) advance(1); else serverCmd('Playing/NextTrack'); });
      set('seekto', function (d) { if (active && d && d.seekTime != null) aud.currentTime = d.seekTime; });
    }
    function meta(tr) {
      if (!('mediaSession' in navigator)) return;
      (tr.server ? Promise.resolve(itemImg(tr.server, 400) || '') : coverUrl(tr.coverKey)).then(function (u) {
        try { navigator.mediaSession.metadata = new MediaMetadata({ title: tr.name, artist: tr.artist, album: tr.album, artwork: u ? [{ src: u, sizes: '400x400', type: 'image/jpeg' }] : [] }); } catch (e) { /* ältere Browser */ }
      });
    }
    function position() {
      if (!aud || !('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !isFinite(aud.duration)) return;
      try { navigator.mediaSession.setPositionState({ duration: aud.duration, playbackRate: aud.playbackRate || 1, position: Math.min(aud.currentTime || 0, aud.duration) }); } catch (e) { /* egal */ }
    }

    // Offline: nur die geladenen Titel der Liste abspielen (Position des gewünschten Titels bleibt erhalten)
    function offlineIds(ids, start) {
      var keep = [], want = start >= 0 && ids[start] ? nid(ids[start]) : '', ns = -1;
      ids.forEach(function (id) { if (OFF.has(id)) { if (want && nid(id) === want && ns < 0) ns = keep.length; keep.push(id); } });
      return { ids: keep, start: want ? ns : start };
    }

    /* ---- Notweg: Wiedergabe direkt vom Server auf diesem Geraet ----
       Meldet die Sitzung dieses Geraets keine Fernsteuerung (WebSocket des Web-Clients zu), kommen Abspielbefehle nie an. Dann spielt dieses
       Modul den Titel selbst (eigenes Audio-Element, Strom vom Server) und meldet Beginn, Fortschritt und Ende an Jellyfin zurueck,
       damit Wiedergabezaehler, "zuletzt gehoert" und Weiter hoeren stimmen. */
    function streamUrl(tr, transcode) {
      var c = ML.client(), id = tr.id;
      if (!transcode) return c.getUrl('Audio/' + id + '/stream', { static: true, UserId: uid(), DeviceId: c.deviceId(), MediaSourceId: id, ApiKey: c.accessToken() });
      return c.getUrl('Audio/' + id + '/universal', { UserId: uid(), DeviceId: c.deviceId(), MaxStreamingBitrate: 320000, Container: 'mp3', TranscodingContainer: 'mp3', TranscodingProtocol: 'http', AudioCodec: 'mp3', ApiKey: c.accessToken() });
    }
    function trackOfServerItem(it) {
      var id = nid(it.Id);
      return { id: id, name: it.Name || '', artists: it.Artists || [], artist: (it.Artists && it.Artists[0]) || it.AlbumArtist || '', albumArtist: it.AlbumArtist || '', album: it.Album || '', ticks: it.RunTimeTicks || 0, coverKey: '', server: it };
    }
    // Titel zu den IDs holen, in der Reihenfolge der IDs (Unbekannte entfallen)
    function fetchMeta(ids) {
      var parts = ML.chunk(ids, 80), by = {};
      return Promise.all(parts.map(function (part) {
        return call('GET', 'Items', { Ids: part.join(','), UserId: uid(), Fields: 'Genres' }).then(function (r) {
          ((r && r.Items) || []).forEach(function (it) { by[nid(it.Id)] = it; });
        });
      })).then(function () {
        var seen = {}, out = [];
        ids.forEach(function (id) { var k = nid(id); if (by[k] && !seen[k]) { seen[k] = 1; out.push(trackOfServerItem(by[k])); } });
        return out;
      });
    }
    function startStream(ids, start, opts) {
      opts = opts || {};
      ids = (ids || []).map(nid).filter(function (x) { return ID_RE.test(x); });
      var startId = start >= 0 && ids[start] ? ids[start] : '';
      return fetchMeta(ids).then(function (list) {
        if (!list.length) { ML.dlog('Notweg: keine Titel vom Server gelesen'); return false; }
        var first = 0;
        for (var i = 0; i < list.length; i++) if (startId && list[i].id === startId) { first = i; break; }
        if (active && !streaming) stop();
        if (streaming) { report('stop'); }
        ensureAudio();
        pauseServer();
        streaming = true; active = true; reported = null;
        P.queue = list; P.name = opts.name || ''; P.ctxId = opts.ctx ? String(opts.ctx) : '';
        P.shuffle = false; P.repeat = 'RepeatNone';
        buildOrder(first); P.idx = first; P.startedAt = Date.now();
        P.startPos = opts.positionSec > 0 ? opts.positionSec : 0; P.startPaused = false;
        bindKeys();
        clearInterval(progTimer);
        progTimer = setInterval(background('Wiedergabe melden', 10000, function () { if (streaming && aud && !aud.paused) report('progress'); }), 10000);
        ML.dlog('Notweg: Wiedergabe direkt vom Server (' + list.length + ' Titel, ab ' + list[first].id + ')');
        playCurrent();
        return true;
      });
    }
    function playStream(tr) {
      var my = ++tok;
      if (reported) report('stop');
      P.cur = tr; tr.__transcode = false;
      aud.src = streamUrl(tr, false);
      try { applySpeed(); } catch (e) { /* kein Tempo */ }
      var sp = P.startPos; P.startPos = 0;
      if (sp > 0) {
        try { aud.currentTime = sp; } catch (e) { /* nach den Metadaten */ }
        var fix = function () { aud.removeEventListener('loadedmetadata', fix); if (my === tok && Math.abs((aud.currentTime || 0) - sp) > 1) { try { aud.currentTime = sp; } catch (e) { /* egal */ } } };
        aud.addEventListener('loadedmetadata', fix);
      }
      var p = aud.play(); if (p && p.catch) p.catch(function () { Player.repaint(); });
      meta(tr);
      Player.syncLocal();
      report('start');
    }
    // Beginn, Fortschritt und Ende an Jellyfin melden (ohne Verbindung oder bei Fehlern stillschweigend)
    function report(kind) {
      if (!streaming || !P.cur || !aud || Net.offline()) { if (kind === 'stop') reported = null; return; }
      var tr = reported && kind === 'stop' ? reported : P.cur;
      if (kind === 'stop' && !reported) return;
      var body = {
        ItemId: tr.id, MediaSourceId: tr.id, PositionTicks: Math.round((aud.currentTime || 0) * 1e7), IsPaused: !!aud.paused, IsMuted: !!aud.muted, CanSeek: true,
        PlayMethod: tr.__transcode ? 'Transcode' : 'DirectStream', RepeatMode: P.repeat
      };
      var path = kind === 'start' ? 'Sessions/Playing' : kind === 'stop' ? 'Sessions/Playing/Stopped' : 'Sessions/Playing/Progress';
      if (kind === 'start') reported = tr;
      if (kind === 'stop') reported = null;
      call('POST', path, null, body).then(null, function () { /* Melden ist nur eine Zugabe */ });
    }
    var lastRemote = '', lastRemoteAt = 0;
    function remote(d) {
      if (!streaming || !aud || !d) return;
      var key = JSON.stringify(d), c = d.Command;
      if (key === lastRemote && Date.now() - lastRemoteAt < 500) return;   // dieselbe Meldung kommt ueber zwei Wege an
      lastRemote = key; lastRemoteAt = Date.now();
      var start = function () { var p = aud.play(); if (p && p.catch) p.catch(function () { Player.repaint(); }); };
      if (c === 'Pause') aud.pause();
      else if (c === 'Unpause') start();
      else if (c === 'PlayPause') { if (aud.paused) start(); else aud.pause(); }
      else if (c === 'NextTrack') advance(1);
      else if (c === 'PreviousTrack') { if (aud.currentTime > 3) aud.currentTime = 0; else advance(-1); }
      else if (c === 'Seek' && d.SeekPositionTicks != null) aud.currentTime = d.SeekPositionTicks / 1e7;
      else if (c === 'Stop') { stop(); return; }
      else return;
      report('progress');
    }
    // Titel an die Warteschlange haengen (atNext: direkt hinter den laufenden)
    function addIds(ids, atNext) {
      if (!streaming) return Promise.resolve(false);
      return fetchMeta(ids).then(function (list) {
        if (!list.length || !streaming) return false;
        var base = P.queue.length, at = atNext ? P.idx + 1 : P.order.length;
        list.forEach(function (tr) { P.queue.push(tr); });
        var add = list.map(function (tr, i) { return base + i; });
        P.order.splice.apply(P.order, [at, 0].concat(add));
        Player.syncLocal();
        return true;
      });
    }
    return {
      startStream: startStream, addIds: addIds, streaming: function () { return streaming; }, remote: remote,
      startIds: startIds, stop: stop, audio: function () { return aud; }, active: function () { return active; },
      recentlyStarted: function () { return Date.now() - P.startedAt < 4000; },
      offlineIds: offlineIds, session: session, itemFor: itemFor, itemOf: itemOf, preload: preload, coverUrl: coverUrl,
      next: function () { advance(1); }, prev: function () { advance(-1); }, jump: jump, setShuffle: setShuffle, setRepeat: setRepeat,
      ctxId: function () { return active ? P.ctxId : ''; }, name: function () { return P.name; }, ctxFromColl: ctxFromColl
    };
  })();

  /* ---------- Player ---------- */
  var Player = (function () {
    var P = {
      session: null, item: null, full: null, paused: true, pos: 0, dur: 0, repeat: 'RepeatNone', shuffle: false, volume: 100,
      queue: [], at: 0, fav: false, lyrics: undefined, targetId: null, targetName: '', misses: 0, pal: null, auto: false, ctxId: ''
    };
    var pollTimer = null, tickTimer = null, fastUntil = 0, polling = false, running = false;
    var lastPollAt = 0, pollStartedAt = 0, pollSeq = 0, transferBusy = false;
    var autoOff = false, autoMiss = 0, ctxSig = '', ctxTok = 0, plIdsCache = {}, likedCache = { at: 0, ver: -1, ids: null };
    var mini = null, full = null, ui = {}, fullOpen = false, seeking = false, lastItemId = '', heroCoverId = '';
    var panels = [], queuePanel = null, lyPanel = null, lyPanelIdx = -2, lyricIdx = -2, extrasFor = '', compact = false, scrollQueued = false;
    var queueNames = {}, lyricCache = {}, artistCache = {};
    var bar = null, np = null, barCoverId = '', npCoverId = '', npFor = '', seekingBar = false, npHidden = false;
    npHidden = !Cfg.get('rightPanel');

    // Gewaehltes Wiedergabegeraet (nur fuer diesen Tab gemerkt)
    try {
      var saved = JSON.parse(window.sessionStorage.getItem('ml.target') || 'null');
      if (saved && typeof saved.id === 'string' && saved.id) { P.targetId = saved.id; P.targetName = String(saved.name || ''); }
    } catch (e) { /* kein Speicher */ }

    function audioEl() {
      if (OFFPLAY.active()) return OFFPLAY.audio();   // Wiedergabe vom Geraet (heruntergeladene Titel)
      if (P.targetId) return null;   // laeuft auf einem anderen Geraet
      if (P.session && P.session.jam) return null;   // Anzeige des Jams, den ein anderes Geraet spielt
      var a = document.querySelector('audio.mediaPlayerAudio');
      return a && P.item && nid(a.currentSrc || a.src || '').indexOf(nid(P.item.Id)) >= 0 ? a : null;
    }
    function currentId() { return P.item ? P.item.Id : null; }

    function position() {
      var a = audioEl();
      if (a && isFinite(a.currentTime)) return a.currentTime;
      if (P.paused) return P.pos;
      return P.pos + (Date.now() - P.at) / 1000;
    }
    function duration() {
      var a = audioEl();
      if (a && isFinite(a.duration) && a.duration > 0) return a.duration;
      return P.dur;
    }
    function isPaused() {
      var a = audioEl();
      return a ? a.paused : P.paused;
    }

    /* ---------- Geraete ---------- */
    function deviceLabel(s) { return (s && (s.DeviceName || s.Client)) || '?'; }
    function deviceIcon(s) {
      var n = ((s.DeviceName || '') + ' ' + (s.Client || '')).toLowerCase();
      if (/\b(tv|tvos|roku|fire|chromecast|webos|tizen|kodi|apple tv|shield)\b/.test(n)) return 'tv';
      if (/(phone|pixel|iphone|android|galaxy|ios|ipad|tablet|mobile|\bsm-)/.test(n)) return 'phone';
      return 'computer';
    }
    // Geraete, die Musik gar nicht abspielen koennen (z. B. Swiftfin: reiner Videoplayer), werden nicht als Ziel angeboten.
    // PlayableMediaTypes ist beim Server nie leer-nullable, aber leer, wenn der Client nichts meldet: dann wird es nicht ausgeschlossen.
    function canPlayAudio(s) {
      var m = s && s.PlayableMediaTypes;
      return !(m && m.length && m.indexOf('Audio') < 0);
    }
    function thisDeviceId() { var c = ML.client(); return c && c.deviceId ? c.deviceId() : ''; }

    // auto = true: Das Geraet wurde nicht gewaehlt, sondern automatisch uebernommen, weil dort Musik laeuft (wird nicht gemerkt).
    function setTarget(id, name, auto) {
      P.targetId = id || null; P.targetName = id ? (name || '') : ''; P.misses = 0; P.auto = !!(id && auto); autoMiss = 0; P.cmdId = null;
      try {
        if (id && !auto) window.sessionStorage.setItem('ml.target', JSON.stringify({ id: id, name: P.targetName }));
        else window.sessionStorage.removeItem('ml.target');
      } catch (e) { /* kein Speicher */ }
      sessCache.at = 0;
      paint();
    }
    // Uebernimmt die Wiedergabe auf diesem Geraet (z. B. beim Abspielen im Browser, waehrend das Handy spielt): das beobachtete Geraet wird gestoppt.
    // Mit defer wird das beobachtete Geraet erst in finishRelease(true) gestoppt (wenn der neue Titel hier wirklich laeuft); startet er nicht,
    // bleibt dort alles beim Alten (sonst steht nach dem Antippen nirgends mehr Musik und der Titel in der Leiste ist weg).
    var released = '';
    function releaseAuto(defer) {
      if (!P.auto || !P.targetId) return;
      var old = commandId();
      setTarget(null, '');
      if (defer) { released = old; autoOff = true; setTimeout(function () { if (released === old) finishRelease(false); }, 30000); return; }
      call('POST', 'Sessions/' + old + '/Playing/Stop').catch(function () { /* ignorieren */ });
    }
    function finishRelease(ok) {
      var old = released; released = '';
      if (!old) return;
      if (ok) call('POST', 'Sessions/' + old + '/Playing/Stop').catch(function () { /* ignorieren */ });
      autoOff = false;
      ML.dlog('Anderes Geraet ' + (ok ? 'gestoppt' : 'bleibt unveraendert'));
    }

    // Befehle brauchen eine Sitzung mit Live-Verbindung; hat die spielende keine, nehmen sie die Schwester-Sitzung desselben Geraets.
    function commandId() { return P.targetId ? P.cmdId || P.targetId : null; }
    function controllable(x) { return x.SupportsRemoteControl !== false; }
    function twin(x, list) {
      return list.filter(function (y) {
        return y.Id !== x.Id && controllable(y) && y.Client === x.Client && y.DeviceName === x.DeviceName && x.DeviceId && y.DeviceId &&
          (y.DeviceId.indexOf(x.DeviceId) === 0 || x.DeviceId.indexOf(y.DeviceId) === 0);
      })[0] || null;
    }
    function useCommands(x, list) { var t2 = controllable(x) ? null : twin(x, list); P.cmdId = t2 ? t2.Id : null; }
    // Ein Geraet ohne Live-Verbindung zaehlt nur, solange es gerade erst gemeldet hat (Serverzeit gegen Serverzeit).
    function alive(x, now) { return controllable(x) || now - Date.parse(x.LastPlaybackCheckIn || 0) < 45000; }
    function serverNow(list) { return list.reduce(function (n, x) { var d = Date.parse(x.LastActivityDate || 0) || 0; return d > n ? d : n; }, 0) || Date.now(); }
    // Die Live-Verbindung dieses Geraets wieder aufbauen (sie geht am Handy im Hintergrund oft verloren): ohne sie kann
    // kein anderes Geraet die Wiedergabe hier steuern.
    var wokeAt = 0;
    function wake() {
      if (Date.now() - wokeAt < 10000) return;
      wokeAt = Date.now();
      var c = ML.client();
      try { if (c && c.ensureWebSocket) c.ensureWebSocket(); } catch (e) { ML.dlog('Live-Verbindung: ' + (e && e.message)); }
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden && running) { wokeAt = 0; wake(); kick(); } });
    function allSessions() {
      return call('GET', 'Sessions').then(function (r) {
        var me = nid(uid());
        return (r || []).filter(function (x) { return nid(x.UserId) === me; });
      });
    }

    function sessionsOfUser() {
      return call('GET', 'Sessions', { ControllableByUserId: uid() }).then(function (r) {
        var me = nid(uid());
        return (r || []).filter(function (x) { return nid(x.UserId) === me; });
      });
    }
    // Aktueller Zustand der gesteuerten Sitzung (dieses Geraet oder das gewaehlte Zielgeraet).
    // Spielt dieses Geraet nichts, wird ein anderes Geraet desselben Benutzers, auf dem Musik laeuft, automatisch angezeigt
    // (wie bei Spotify: auf dem Handy hoeren, im Browser sehen und steuern).
    function fetchState() {
      if (OFFPLAY.active()) { var ls = OFFPLAY.session(); if (ls) return Promise.resolve(ls); }
      if (Net.offline()) return Promise.reject(offlineError());
      if (P.targetId && !P.auto) {
        return allSessions().then(function (list) {
          var s = list.filter(function (x) { return x.Id === P.targetId; })[0] || null;
          if (s && (controllable(s) || s.NowPlayingItem || twin(s, list))) { P.misses = 0; P.targetName = deviceLabel(s); useCommands(s, list); return s; }
          if (++P.misses >= 3) { setTarget(null); return mySession(); }   // Zielgeraet nicht mehr erreichbar
          return P.session;
        });
      }
      var here = thisDeviceId();
      if (!here) return mySession();
      return allSessions().then(function (list) {
        // eigene Sitzung wie bisher (mit Live-Verbindung); ohne sie nur, wenn hier laut Server gerade etwas laeuft
        var mine = ML.pickSession(list.filter(function (x) { return x.DeviceId === here && controllable(x); }));
        var own = ML.pickSession(list.filter(function (x) { return x.DeviceId === here; }));
        if (own && !controllable(own) && own.NowPlayingItem) { wake(); if (!mine || !mine.NowPlayingItem) mine = own; }
        function rest() {
        if (mine && mine.NowPlayingItem) { if (P.auto) setTarget(null); autoOff = false; return mine; }
        var cur = P.auto ? list.filter(function (x) { return x.Id === P.targetId; })[0] : null;
        if (cur && cur.NowPlayingItem) { autoMiss = 0; P.targetName = deviceLabel(cur); useCommands(cur, list); return cur; }
        if (P.auto) {
          if (++autoMiss < 2) return cur || P.session;   // kurze Luecke (Titelwechsel) ueberbruecken
          setTarget(null);
        }
        if (!autoOff && !transferBusy) {
          var now = serverNow(list), reach = function (x) { return controllable(x) || twin(x, list) ? 1 : 0; };
          var other = list.filter(function (x) {
            return x.DeviceId !== here && canPlayAudio(x) && x.NowPlayingItem && x.NowPlayingItem.MediaType === 'Audio' && alive(x, now);
          }).sort(function (a, b) { return reach(b) - reach(a) || (String(b.LastActivityDate || '') < String(a.LastActivityDate || '') ? -1 : 1); })[0];
          if (other) { setTarget(other.Id, deviceLabel(other), true); useCommands(other, list); return other; }
        }
        return mine || mySession().then(function (m) { return m && m.OwnId ? m : null; }, function () { return null; });   // Schwester-Sitzung: Server blendet die eigene Sitzung aus
        }
        var jv = jamView(mine);
        return jv ? jv.then(function (js) { if (js) { if (P.auto) setTarget(null); autoOff = false; return js; } return rest(); }) : rest();
      });
    }
    // Laeuft die Jam auf einem anderen Geraet und hier nichts, zeigt die Leiste den Stand der Jam (Titel, Position, Pause), statt hier "pausiert" zu zeigen.
    var jamItems = {};
    function jamView(mine) {
      var lv = ML.jamLive();
      if (!lv) return null;
      var ps = mine && mine.PlayState;
      if (mine && mine.NowPlayingItem && ps && !ps.IsPaused) return null;   // dieses Geraet spielt selbst
      var id = nid(lv.itemId);
      var have = jamItems[id] ? Promise.resolve(jamItems[id]) : itemsOf({ Ids: id, Fields: '' }).then(function (it) { return (jamItems[id] = it[0] || null); });
      return have.then(function (it) {
        if (!it) return null;
        return { Id: 'jam', jam: true, UserId: uid(), DeviceId: thisDeviceId(), DeviceName: 'Jam', Client: 'Jam', SupportsRemoteControl: false, NowPlayingItem: it,
          PlayState: { PositionTicks: Math.round(lv.posMs * 1e4), IsPaused: lv.paused, RepeatMode: 'RepeatNone' }, NowPlayingQueue: [{ Id: it.Id }] };
      }, function () { return null; });
    }

    function listDevices() {
      return call('GET', 'Sessions', { ControllableByUserId: uid(), activeWithinSeconds: 960 }).then(function (r) {
        var me = nid(uid()), here = thisDeviceId();
        var list = (r || []).filter(function (s) { return nid(s.UserId) === me && s.SupportsRemoteControl !== false && canPlayAudio(s) && (s.DeviceName || s.Client); });
        // je Geraet nur eine Sitzung (die zuletzt aktive)
        var byDev = {};
        list.forEach(function (s) {
          var k = s.DeviceId || s.Id;
          if (!byDev[k] || String(s.LastActivityDate || '') > String(byDev[k].LastActivityDate || '')) byDev[k] = s;
        });
        list = Object.keys(byDev).map(function (k) { return byDev[k]; });
        list.sort(function (a, b) {
          if ((a.DeviceId === here) !== (b.DeviceId === here)) return a.DeviceId === here ? -1 : 1;
          return String(b.LastActivityDate || '') < String(a.LastActivityDate || '') ? -1 : 1;
        });
        return list;
      });
    }

    // Prueft, ob das Zielgeraet den Titel wirklich spielt (Sitzung meldet ihn oder das lokale Audio-Element laeuft damit).
    function startedOn(target, toThis, itemId, tries) {
      function look() {
        if (toThis) {
          var a = document.querySelector('audio.mediaPlayerAudio');
          if (a && !a.paused && nid(a.currentSrc || a.src || '').indexOf(nid(itemId)) >= 0) return Promise.resolve(true);
        }
        var req = toThis ? mySession() : call('GET', 'Sessions', { ControllableByUserId: uid() }).then(function (r) {
          return (r || []).filter(function (x) { return x.Id === target.Id; })[0] || null;
        });
        return req.then(function (sess) { return !!(sess && sess.NowPlayingItem && nid(sess.NowPlayingItem.Id) === nid(itemId)); }, function () { return false; });
      }
      return look().then(function (ok) {
        if (ok || tries <= 0) return ok;
        return new Promise(function (r) { setTimeout(r, 500); }).then(function () { return startedOn(target, toThis, itemId, tries - 1); });
      });
    }

    // Uebertraegt die Wiedergabe (Warteschlange, Titel, Position) auf ein anderes Geraet und stoppt sie auf dem bisherigen.
    // Das bisherige Geraet wird erst gestoppt, wenn das neue den Titel wirklich spielt; bei Ausbleiben wird einmal wiederholt,
    // danach bleibt alles beim Alten (kein Zustand, in dem nirgends Musik laeuft und die Anzeige fehlt).
    function transferTo(target) {
      if (transferBusy) return Promise.resolve(false);
      transferBusy = true;
      var toThis = target.DeviceId === thisDeviceId();
      var guard = guardRoute();
      ML.dlog('Geraetewechsel nach ' + deviceLabel(target));
      function done(v) { transferBusy = false; guard.end(4000); ML.dlog('Geraetewechsel ' + (v ? 'fertig' : 'fehlgeschlagen')); return v; }
      return fetchState().then(function (cur) {
        var srcId = cur && cur.Id;
        if (srcId && srcId === target.Id) return true;
        var oldId = P.targetId, oldName = P.targetName, oldAuto = P.auto, oldCmd = P.cmdId;
        var np = cur && cur.NowPlayingItem;
        var ps = (cur && cur.PlayState) || {};
        var q = cur ? (cur.NowPlayingQueue || []).map(function (x) { return x.Id; }) : [];
        var idx = np ? q.map(nid).indexOf(nid(np.Id)) : -1;
        if (np && idx < 0) { q = [np.Id]; idx = 0; }
        setTarget(toThis ? null : target.Id, toThis ? '' : deviceLabel(target));
        autoOff = toThis;   // bewusst "dieses Geraet" gewaehlt: nicht wieder automatisch ein anderes Geraet anzeigen
        if (!np) { kick(); return true; }   // nichts zu uebertragen: nur das Ziel wechseln
        var tries = 0;
        function attempt() {
          tries++;
          return playIds(q, idx, { positionTicks: ps.PositionTicks || 0, quiet: true }).then(function (ok) {
            if (!ok) return tries < 2 ? attempt() : false;
            return startedOn(target, toThis, np.Id, 16).then(function (seen) { return seen ? true : (tries < 2 ? attempt() : false); });
          });
        }
        return attempt().then(function (ok) {
          if (!ok) {
            // Ziel hat nicht reagiert: Ziel wieder entfernen, falls dort doch noch etwas startet, und beim bisherigen Geraet bleiben.
            if (!toThis) call('POST', 'Sessions/' + target.Id + '/Playing/Stop').catch(function () { /* ignorieren */ });
            setTarget(oldId, oldName, oldAuto);
            autoOff = false;
            kick();
            return false;
          }
          if (srcId) call('POST', 'Sessions/' + (srcId === oldId && oldCmd ? oldCmd : srcId) + '/Playing/Stop').catch(function () { /* Quelle war schon still */ });
          if (ps.IsPaused) setTimeout(function () { command('Playing/Pause').catch(function () { /* ignorieren */ }); }, 1500);
          if (ps.RepeatMode && ps.RepeatMode !== 'RepeatNone') {
            setTimeout(function () { command('Command', null, { Name: 'SetRepeatMode', Arguments: { RepeatMode: ps.RepeatMode } }).catch(function () { /* ignorieren */ }); }, 1800);
          }
          kick();
          return true;
        });
      }).then(done, function () { return done(false); });
    }

    function openDevices() {
      var timer = null;
      var ui2 = makeSheet({ cls: 'ml-menu ml-devices', title: t('devices'), onClose: function () { clearInterval(timer); } });
      var head = el('div', 'ml-menu-head');
      head.appendChild(icon('devices'));
      var txt = el('div', 'ml-menu-text');
      txt.appendChild(el('div', 'ml-menu-title', t('devicePick')));
      head.appendChild(txt);
      ui2.sheet.appendChild(head);
      var box = el('div', 'ml-dev-list');
      ui2.sheet.appendChild(box);
      box.appendChild(el('div', 'ml-sheet-note ml-pad', t('devicesLoading')));

      var vol = el('input', 'ml-range ml-vol-range');
      vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.step = '1'; vol.value = String(Math.round(P.volume));
      vol.setAttribute('aria-label', t('volume'));
      paintRange(vol);
      vol.addEventListener('input', function () { paintRange(vol); });
      vol.addEventListener('change', function () { setVolume(parseInt(vol.value, 10)); });
      var volRow = el('div', 'ml-dev-volume');
      add(volRow, icon('volume'), vol);
      ui2.sheet.appendChild(volRow);
      ui2.sheet.appendChild(el('div', 'ml-sheet-note ml-dev-note', t('deviceNote')));

      var busy = false;
      function fill(list) {
        box.textContent = '';
        var here = thisDeviceId();
        if (!list.length) box.appendChild(el('div', 'ml-sheet-note ml-pad', t('devicesNone')));
        list.forEach(function (s) {
          var isThis = s.DeviceId === here;
          var active = P.targetId ? s.Id === P.targetId : isThis;
          var row = btn('ml-menu-item ml-dev-row' + (active ? ' ml-on' : ''));
          row.appendChild(icon(active ? 'volume' : deviceIcon(s)));
          var tx = el('div', 'ml-dev-text');
          tx.appendChild(el('div', 'ml-dev-name', deviceLabel(s)));
          var sub = [isThis ? t('thisDevice') : (s.Client || ''), s.NowPlayingItem ? t('devicePlaying', s.NowPlayingItem.Name) : (active ? t('deviceActive') : t('deviceIdle'))];
          tx.appendChild(el('div', 'ml-dev-sub', sub.filter(Boolean).join(' • ')));
          row.appendChild(tx);
          row.addEventListener('click', function () {
            if (busy || transferBusy || active) { if (active && !busy) ui2.close(); return; }
            busy = true;
            row.disabled = true;
            row.classList.add('ml-busy');
            var subEl = row.querySelector('.ml-dev-sub');
            if (subEl) subEl.textContent = t('deviceSwitching');
            function fin(ok) {
              busy = false;
              if (ok) { toast(t('deviceSwitched', isThis ? t('thisDevice') : deviceLabel(s))); ui2.close(); }
              else { row.disabled = false; row.classList.remove('ml-busy'); toast(t('deviceFailed')); refresh(); }
            }
            transferTo(s).then(fin, function () { fin(false); });
          });
          box.appendChild(row);
        });
      }
      function refresh() {
        if (busy) return;
        listDevices().then(fill, function () { box.textContent = ''; box.appendChild(el('div', 'ml-sheet-note ml-pad', t('loadFailed'))); });
      }
      refresh();
      timer = setInterval(refresh, 4000);
    }

    /* ---------- Mini-Player ---------- */
    function ensureMini() {
      if (mini) return mini;
      mini = el('div', 'ml-mini');
      mini.hidden = true;
      var open = btn('ml-mini-main');
      open.setAttribute('aria-label', t('openPlayer'));
      ui.miniCover = el('div', 'ml-mini-cover');
      var txt = el('div', 'ml-mini-text');
      ui.miniTitle = el('div', 'ml-mini-title');
      ui.miniSub = el('div', 'ml-mini-sub');
      ui.miniDev = el('div', 'ml-mini-dev');
      add(txt, ui.miniTitle, ui.miniSub, ui.miniDev);
      ui.miniText = txt;
      add(open, ui.miniCover, txt);
      open.addEventListener('click', function () {
        if (Cfg.get('barTap') === 'play' && P.item && isPaused()) playPress();
        openFull();
      });
      attachSwipe(open, function () { return [ui.miniCover, ui.miniText]; });
      ui.miniDevBtn = iconBtn('devices', t('devices'), 'ml-mini-devbtn', openDevices);
      ui.miniToggle = iconBtn('play', t('play'), 'ml-mini-play', playPress);
      ui.miniBar = el('div', 'ml-mini-progress');
      ui.miniFill = el('div', 'ml-mini-fill');
      ui.miniBar.appendChild(ui.miniFill);
      add(mini, open, ui.miniDevBtn, ui.miniToggle, ui.miniBar);
      return mini;
    }

    /* ---------- Computer-Ansicht: Player-Leiste unten und Wiedergabe-Ansicht rechts ---------- */
    function albumHash(it) { return '#/details?id=' + it.AlbumId + (serverId() ? '&serverId=' + serverId() : ''); }
    function openArtistOfCurrent() { withShownItem(function (it) { if (it.ArtistItems && it.ArtistItems.length) openArtist(it.ArtistItems); }); }
    function openAlbumOfCurrent() { withShownItem(function (it) { if (it.AlbumId) go(albumHash(it)); }); }
    // Der angezeigte Titel. Laeuft nichts (Weiter hoeren), wird er ueber die ID aus dem gemerkten Stand geladen - ohne etwas zu starten.
    function withShownItem(fn) {
      var it = P.full || P.item;
      if (it) { fn(it); return; }
      var g = ghostRec();
      var id = g && String(g.ids).split(',').filter(function (x) { return ID_RE.test(x); })[g.i];
      if (!id) return;
      call('GET', 'Items', { Ids: id, UserId: uid(), Fields: '' }).then(function (r) {
        var x = r && r.Items && r.Items[0];
        if (x) fn(x); else toast(t('loadFailed'));
      }, function () { toast(t('loadFailed')); });
    }
    var npMq = null;
    try { npMq = window.matchMedia('(min-width: 1180px)'); } catch (e) { npMq = null; }
    function npRoom() { return npMq ? npMq.matches : true; }
    if (npMq) {
      var onNpMq = function () { if (running) paint(); };
      if (npMq.addEventListener) npMq.addEventListener('change', onNpMq); else if (npMq.addListener) npMq.addListener(onNpMq);
    }
    function setNpHidden(on) {
      npHidden = on;
      Cfg.set('rightPanel', !on);
      paint();
    }

    function ensureBar() {
      if (bar) return bar;
      bar = el('div', 'ml-bar');
      bar.hidden = true;
      var left = el('div', 'ml-bar-left');
      ui.barCover = el('div', 'ml-bar-cover');
      var tx = el('div', 'ml-bar-text');
      ui.barTitle = btn('ml-bar-title'); ui.barTitle.addEventListener('click', openAlbumOfCurrent);
      ui.barArtist = btn('ml-bar-artist'); ui.barArtist.addEventListener('click', openArtistOfCurrent);
      ui.barDev = el('div', 'ml-bar-dev');
      add(tx, ui.barTitle, ui.barArtist, ui.barDev);
      ui.barFav = iconBtn('heart_o', t('mLike'), 'ml-bar-fav', toggleFav);
      add(left, ui.barCover, tx, ui.barFav);

      var mid = el('div', 'ml-bar-mid');
      var ctl = el('div', 'ml-bar-ctl');
      ui.bShuffle = iconBtn('shuffle', t('shuffle'), 'ml-bar-toggle', function () { setShuffle(!P.shuffle); });
      ui.bPrev = skipBtn('prev', t('prev'), 'ml-bar-skip', 'PreviousTrack');
      ui.bPlay = iconBtn('play', t('play'), 'ml-bar-play', playPress);
      ui.bNext = skipBtn('next', t('next'), 'ml-bar-skip', 'NextTrack');
      ui.bRepeat = iconBtn('repeat', t('repeat'), 'ml-bar-toggle', cycleRepeat);
      add(ctl, ui.bShuffle, ui.bPrev, ui.bPlay, ui.bNext, ui.bRepeat);
      var sk = el('div', 'ml-bar-seek');
      ui.bPos = el('span', 'ml-bar-time', '0:00');
      ui.bSeek = el('input', 'ml-range ml-bar-range');
      ui.bSeek.type = 'range'; ui.bSeek.min = '0'; ui.bSeek.max = '1000'; ui.bSeek.value = '0'; ui.bSeek.step = '1';
      ui.bSeek.setAttribute('aria-label', t('seekLabel'));
      ui.bDur = el('span', 'ml-bar-time', '0:00');
      ui.bSeek.addEventListener('input', function () {
        seekingBar = true;
        ui.bPos.textContent = fmtClock(duration() * ui.bSeek.value / 1000);
        paintRange(ui.bSeek);
      });
      ui.bSeek.addEventListener('change', function () {
        seekTo(duration() * ui.bSeek.value / 1000).then(function () { seekingBar = false; }, function () { seekingBar = false; });
      });
      add(sk, ui.bPos, ui.bSeek, ui.bDur);
      add(mid, ctl, sk);

      var right = el('div', 'ml-bar-right');
      ui.bLyrics = iconBtn('mic', t('lyrics'), 'ml-bar-icon', function () {
        if (!P.item) return;
        if (lyPanel) { lyPanel.close(); return; }
        loadLyrics(P.item.Id).then(function (ly) { if (ly) { P.lyrics = ly; openLyricsPanel(); } else toast(t('lyricsNone')); });
      });
      ui.bQueue = iconBtn('queue', t('queueTitle'), 'ml-bar-icon', function () { if (queuePanel) queuePanel.close(); else openQueuePanel(); });
      ui.bDevBtn = iconBtn('devices', t('devices'), 'ml-bar-icon ml-bar-devbtn', openDevices);
      ui.bSpeed = btn('ml-bar-speed'); ui.bSpeed.addEventListener('click', openSpeed);
      ui.bVolIc = iconBtn('volume', t('mute'), 'ml-bar-icon', function () {
        if (P.volume > 0) { lastVol = P.volume; setVolume(0); } else setVolume(lastVol || 60);
      });
      ui.bVol = el('input', 'ml-range ml-bar-vol');
      ui.bVol.type = 'range'; ui.bVol.min = '0'; ui.bVol.max = '100'; ui.bVol.step = '1'; ui.bVol.value = String(Math.round(P.volume));
      ui.bVol.setAttribute('aria-label', t('volume'));
      paintRange(ui.bVol);
      ui.bVol.addEventListener('input', function () { paintRange(ui.bVol); });
      ui.bVol.addEventListener('change', function () { setVolume(parseInt(ui.bVol.value, 10)); });
      ui.bNpBtn = iconBtn('album', t('showRight'), 'ml-bar-icon', function () { setNpHidden(!npHidden); });
      ui.bFull = iconBtn('expand', t('openFullView'), 'ml-bar-icon', openFull);
      add(right, ui.bSpeed, ui.bLyrics, ui.bQueue, ui.bDevBtn, ui.bVolIc, ui.bVol, ui.bNpBtn, ui.bFull);
      add(bar, left, mid, right);
      paintPanelBtns();
      return bar;
    }
    var lastVol = 60;

    function ensureNp() {
      if (np) return np;
      np = el('aside', 'ml-np');
      np.hidden = true;
      if (P.pal) setPalette(np, P.pal);
      var head = el('div', 'ml-np-head');
      ui.npKicker = btn('ml-np-kicker');
      ui.npKicker.addEventListener('click', openAlbumOfCurrent);
      head.appendChild(ui.npKicker);
      head.appendChild(iconBtn('close', t('hideRight'), 'ml-np-close', function () { setNpHidden(true); }));
      np.appendChild(head);
      var scroll = el('div', 'ml-np-scroll');
      ui.npCover = el('div', 'ml-np-cover');
      var meta = el('div', 'ml-np-meta');
      var tx = el('div', 'ml-np-text');
      ui.npTitle = btn('ml-np-title'); ui.npTitle.addEventListener('click', openAlbumOfCurrent);
      ui.npArtist = btn('ml-np-artist'); ui.npArtist.addEventListener('click', openArtistOfCurrent);
      add(tx, ui.npTitle, ui.npArtist);
      ui.npFav = iconBtn('heart_o', t('mLike'), 'ml-np-fav', toggleFav);
      ui.npPlus = iconBtn('add', t('addPlus'), 'ml-np-plus', function () { if (P.item) addToPlaylist([P.item.Id]); });
      add(meta, tx, ui.npFav, ui.npPlus);
      ui.npArtistCard = el('section', 'ml-card ml-artist-card ml-np-card');
      ui.npCredits = el('section', 'ml-card ml-np-card');
      ui.npNext = el('section', 'ml-card ml-np-card');
      add(scroll, ui.npCover, meta, ui.npArtistCard, ui.npCredits, ui.npNext);
      np.appendChild(scroll);
      return np;
    }

    function paintBar(it, sub, paused, remote) {
      if (!bar) return;
      bar.hidden = false;
      ui.barTitle.textContent = P.item.Name;
      ui.barArtist.textContent = sub;
      ui.barDev.textContent = remote ? t('connectedTo', P.targetName || '…') : '';
      ui.barDev.hidden = !remote;
      if (barCoverId !== P.item.Id) { setCover(ui.barCover, P.item, 120); barCoverId = P.item.Id; }
      swapIcon(ui.bPlay, paused ? 'play' : 'pause', paused ? t('play') : t('pause'));
      swapIcon(ui.barFav, P.fav ? 'heart' : 'heart_o', P.fav ? t('mUnlike') : t('mLike'));
      ui.barFav.classList.toggle('ml-on', P.fav);
      ui.bShuffle.classList.toggle('ml-on', P.shuffle);
      ui.bShuffle.setAttribute('aria-pressed', P.shuffle ? 'true' : 'false');
      swapIcon(ui.bRepeat, P.repeat === 'RepeatOne' ? 'repeat_one' : 'repeat', P.repeat === 'RepeatNone' ? t('repeatOff') : P.repeat === 'RepeatOne' ? t('repeatOne') : t('repeat'));
      ui.bRepeat.classList.toggle('ml-on', P.repeat !== 'RepeatNone');
      ui.bDevBtn.classList.toggle('ml-on', remote);
      ui.bSpeed.textContent = speed === 1 ? '' : t('speedBadge', speed);
      ui.bSpeed.hidden = speed === 1;
      ui.bNpBtn.classList.toggle('ml-on', !npHidden);
      ui.bNpBtn.hidden = !npRoom();
      swapIcon(ui.bVolIc, P.volume > 0 ? 'volume' : 'volume_off', t('mute'));
      if (document.activeElement !== ui.bVol) { ui.bVol.value = String(Math.round(P.volume)); paintRange(ui.bVol); }
    }

    function paintNp(it, sub) {
      if (!np) return;
      var show = isWide() && npRoom() && !npHidden;
      np.hidden = !show;
      if (root) root.classList.toggle('ml-has-np', show);
      if (!show) return;
      ui.npKicker.textContent = it.Album || t('nowPlaying');
      ui.npTitle.textContent = P.item.Name;
      ui.npArtist.textContent = sub || t('unknownArtist');
      if (npCoverId !== P.item.Id) { setCover(ui.npCover, P.item, 800); npCoverId = P.item.Id; }
      swapIcon(ui.npFav, P.fav ? 'heart' : 'heart_o', P.fav ? t('mUnlike') : t('mLike'));
      ui.npFav.classList.toggle('ml-on', P.fav);
      if (npFor !== P.item.Id) { npFor = P.item.Id; ui.npNext.__sig = ''; }
      renderNpCards();
    }
    function renderNpCards() {
      if (!np || np.hidden || !P.item) return;
      renderNextCard(ui.npNext, 1);
      if (ui.npArtistCard.__for !== P.item.Id) { ui.npArtistCard.__for = P.item.Id; renderArtistCard(ui.npArtistCard); }
      if (ui.npCredits.__for !== P.item.Id + '|' + !!P.full) { ui.npCredits.__for = P.item.Id + '|' + !!P.full; renderCreditsCard(ui.npCredits); }
    }

    /* ---------- Vollbild-Seite (wie bei Spotify: Player oben, darunter Songtext, Warteschlange, Kuenstler, Credits) ---------- */
    function moreMenu() {
      if (!P.item) return;
      trackMenu(P.full || P.item, { kind: 'player', tracks: [], renderTracks: function () { /* nichts */ } }, 0);
    }
    function shareTrack() {
      var tr = P.full || P.item;
      if (!tr) return;
      openShare({ url: linkFor(tr.AlbumId || tr.Id), title: tr.Name, subtitle: firstArtist(tr), cover: itemImg(tr, 120), note: t('shareLinkTrack') });
    }

    function ensureFull() {
      if (full) return full;
      full = el('div', 'ml-full');
      full.hidden = true;
      full.setAttribute('role', 'dialog');
      full.setAttribute('aria-label', t('nowPlaying'));
      if (P.pal) setPalette(full, P.pal);

      // Obere Leiste: gross mit Albumname, beim Scrollen klein mit Titel und Pause
      var top = el('div', 'ml-full-top');
      var exp = el('div', 'ml-top-exp');
      exp.appendChild(iconBtn('down', t('collapse'), 'ml-full-close', closeFull));
      var lab = el('div', 'ml-top-label');
      ui.topKicker = el('div', 'ml-top-kicker', t('fromAlbum'));
      ui.topName = el('div', 'ml-top-name');
      add(lab, ui.topKicker, ui.topName);
      exp.appendChild(lab);
      ui.fullMore = iconBtn('more_v', t('more'), 'ml-full-more', moreMenu);
      exp.appendChild(ui.fullMore);
      var cmp = el('div', 'ml-top-cmp');
      cmp.appendChild(iconBtn('down', t('collapse'), 'ml-full-close', closeFull));
      var ctext = el('div', 'ml-cmp-text');
      ui.cmpTitle = el('div', 'ml-cmp-title');
      ui.cmpArtist = el('div', 'ml-cmp-artist');
      add(ctext, ui.cmpTitle, ui.cmpArtist);
      cmp.appendChild(ctext);
      ui.cmpPlay = iconBtn('play', t('play'), 'ml-cmp-play', toggle);
      cmp.appendChild(ui.cmpPlay);
      add(top, exp, cmp);
      full.appendChild(top);

      var scroll = el('div', 'ml-full-scroll');
      ui.scroll = scroll;
      var block = el('div', 'ml-player-block');

      var stage = el('div', 'ml-full-stage');
      ui.fullCover = el('div', 'ml-full-cover');
      stage.appendChild(ui.fullCover);
      block.appendChild(stage);
      ui.fullStage = stage;
      attachSwipe(stage, function () { return [ui.fullCover, ui.fullText]; });

      ui.meta = el('div', 'ml-full-meta');
      var txt = el('div', 'ml-full-text');
      ui.fullTitle = el('div', 'ml-full-title');
      ui.fullArtist = btn('ml-full-artist');
      ui.fullArtist.addEventListener('click', function () {
        var it = P.full || P.item;
        if (it && it.ArtistItems && it.ArtistItems.length) { closeFull(); openArtist(it.ArtistItems); }
      });
      add(txt, ui.fullTitle, ui.fullArtist);
      ui.fullText = txt;
      ui.fullFav = iconBtn('heart_o', t('mLike'), 'ml-full-fav', toggleFav);
      ui.fullPlus = iconBtn('add', t('addPlus'), 'ml-full-plus', function () { if (P.item) addToPlaylist([P.item.Id]); });
      add(ui.meta, txt, ui.fullFav, ui.fullPlus);
      block.appendChild(ui.meta);

      var seekBox = el('div', 'ml-seek');
      ui.seek = el('input', 'ml-range ml-seek-range');
      ui.seek.type = 'range'; ui.seek.min = '0'; ui.seek.max = '1000'; ui.seek.value = '0'; ui.seek.step = '1';
      ui.seek.setAttribute('aria-label', t('seekLabel'));
      ui.seek.addEventListener('input', function () {
        seeking = true;
        var d = duration();
        ui.tPos.textContent = fmtClock(d * ui.seek.value / 1000);
        paintRange(ui.seek);
      });
      ui.seek.addEventListener('change', function () {
        var d = duration();
        seekTo(d * ui.seek.value / 1000).then(function () { seeking = false; }, function () { seeking = false; });
      });
      var times = el('div', 'ml-seek-times');
      ui.tPos = el('span', null, '0:00');
      ui.tDur = el('span', null, '0:00');
      add(times, ui.tPos, ui.tDur);
      add(seekBox, ui.seek, times);
      block.appendChild(seekBox);

      var ctl = el('div', 'ml-controls');
      ui.shuffle = iconBtn('shuffle', t('shuffle'), 'ml-ctl ml-ctl-toggle', function () { setShuffle(!P.shuffle); });
      ui.prev = skipBtn('prev', t('prev'), 'ml-ctl ml-ctl-skip', 'PreviousTrack');
      ui.play = iconBtn('play', t('play'), 'ml-ctl ml-ctl-play', toggle);
      ui.next = skipBtn('next', t('next'), 'ml-ctl ml-ctl-skip', 'NextTrack');
      ui.repeat = iconBtn('repeat', t('repeat'), 'ml-ctl ml-ctl-toggle', cycleRepeat);
      add(ctl, ui.shuffle, ui.prev, ui.play, ui.next, ui.repeat);
      block.appendChild(ctl);

      var foot = el('div', 'ml-full-foot');
      ui.devBtn = btn('ml-dev-btn');
      ui.devBtn.setAttribute('aria-label', t('devices'));
      ui.devBtn.addEventListener('click', openDevices);
      var footMid = el('div', 'ml-foot-mid');
      ui.speedBtn = btn('ml-foot-btn');
      ui.speedBtn.addEventListener('click', openSpeed);
      ui.shareBtn = iconBtn('share', t('shareTrack'), 'ml-foot-icon', shareTrack);
      ui.queueBtn = iconBtn('queue', t('queueTitle'), 'ml-foot-icon', openQueuePanel);
      ui.eqBtn = iconBtn('equalizer', t('eqTitle'), 'ml-foot-icon ml-eq-btn-foot', openEqualizer);
      ui.eqBtn.classList.toggle('ml-on', EQ.isActive(EQ.load()));
      EQ.onChange(function () { if (ui.eqBtn) ui.eqBtn.classList.toggle('ml-on', EQ.isActive(EQ.load())); });
      add(footMid, ui.eqBtn, ui.speedBtn, ui.shareBtn);
      add(foot, ui.devBtn, footMid, ui.queueBtn);   // Geräte links, Equalizer / Geschwindigkeit / Teilen genau in der Mitte, Warteschlange rechts
      block.appendChild(foot);
      ui.devLine = el('div', 'ml-dev-line'); ui.devLine.hidden = true;
      block.appendChild(ui.devLine);
      scroll.appendChild(block);

      // Karten unter dem Player
      var cards = el('div', 'ml-cards');
      ui.lyricsCard = el('section', 'ml-card ml-lyrics-card');
      ui.nextCard = el('section', 'ml-card');
      ui.artistCard = el('section', 'ml-card ml-artist-card');
      ui.creditsCard = el('section', 'ml-card');
      ui.albumCard = el('section', 'ml-card');
      add(cards, ui.lyricsCard, ui.nextCard, ui.artistCard, ui.creditsCard, ui.albumCard);
      scroll.appendChild(cards);
      scroll.addEventListener('scroll', function () {
        if (scrollQueued) return;
        scrollQueued = true;
        window.requestAnimationFrame(function () { scrollQueued = false; updateCompact(); });
      }, { passive: true });
      full.appendChild(scroll);
      document.body.appendChild(full);
      return full;
    }

    function updateCompact() {
      if (!full || !ui.scroll) return;
      var limit = Math.max(120, (ui.meta.offsetTop || 0) - 8);
      var on = ui.scroll.scrollTop > limit;
      if (on !== compact) { compact = on; full.classList.toggle('ml-compact', on); }
    }

    function paintRange(r) {
      var max = parseFloat(r.max) || 100;
      r.style.setProperty('--ml-fill', (parseFloat(r.value) / max * 100) + '%');
    }

    /* Befehle an die gesteuerte Sitzung (der jeweilige Web-Client fuehrt sie selbst aus). */
    function command(path, params, body) {
      if (path === 'Playing/Pause' || path === 'Playing/Stop') gapCancel();
      if (OFFPLAY.active()) return Promise.reject(new Error('local'));
      if (P.session && P.session.jam) {   // Jam-Anzeige: Weiter schaltet die gemeinsame Warteschlange weiter, Pause/Weiter gilt fuer alle (das spielende Geraet fuehrt es aus), der Rest gehoert dem abspielenden Geraet
        if (path === 'Playing/NextTrack') return ML.jamNext();
        if (path === 'Playing/Pause') return ML.jamPause(true);
        if (path === 'Playing/Unpause') return ML.jamPause(false);
        if (path === 'Playing/PlayPause') return ML.jamPause(!P.paused);
        if (path === 'Playing/PreviousTrack' || path === 'Playing/Seek') toast(t('jamViewOnly'));
        return Promise.resolve();
      }
      return withSession(function (s) { return call('POST', 'Sessions/' + s.Id + '/' + path, params || null, body); });
    }
    // Laeuft die Musik auf diesem Geraet, steuern Pause, Spulen und Lautstaerke das Audio-Element des Web-Clients direkt.
    // Das ist dasselbe, was Jellyfin selbst tut (player.pause()/unpause()/currentTime()), nur ohne Umweg ueber den Server:
    // sofort, auch bei ausgelastetem Server, und es funktioniert auch ohne WebSocket-Verbindung.
    function canSeekLocal(a, sec) {
      if (!a) return false;
      if (/\.m3u8/i.test(a.currentSrc || a.src || '')) return true;
      try { return !!(a.seekable && a.seekable.length > 0 && a.seekable.end(a.seekable.length - 1) + 0.5 >= sec); } catch (e) { return false; }
    }
    function isBuffered(a, sec) {
      try { for (var i = 0; i < a.buffered.length; i++) if (a.buffered.start(i) - 0.3 <= sec && a.buffered.end(i) + 0.3 >= sec) return true; } catch (e) { /* kein Puffer */ }
      return false;
    }
    function seekNow(sec) {
      var a = audioEl();
      if (OFFPLAY.active() && a) {   // Datei auf dem Geraet: immer direkt spulen, kein Server-Befehl
        try { a.currentTime = sec; P.pos = sec; P.at = Date.now(); progress(); } catch (e) { /* nach den Metadaten */ }
        return Promise.resolve();
      }
      if (canSeekLocal(a, sec)) {
        try { a.currentTime = sec; P.pos = sec; P.at = Date.now(); progress(); return Promise.resolve(); } catch (e) { /* weiter mit Server-Befehl */ }
      }
      return command('Playing/Seek', { seekPositionTicks: Math.round(sec * 1e7) }).then(function () { P.pos = sec; P.at = Date.now(); kick(); });
    }
    function seekTo(sec) {
      sec = Math.max(0, sec);
      var a = audioEl();
      // Titel ist heruntergeladen und wird vom Server gestreamt: eine Stelle, die noch nicht geladen ist, wuerde den Server brauchen.
      // Ist er nicht erreichbar, wird stattdessen die lokale Datei an dieser Stelle gespielt (sonst bricht der Stream mit "Netzwerkproblem" ab).
      if (a && !OFFPLAY.active() && !P.targetId && P.item && OFF.available() && OFF.has(P.item.Id) && !isBuffered(a, sec)) {
        var wasPaused = a.paused;
        return (Net.offline() ? Promise.resolve(false) : Net.quick(1500)).then(function (ok) {
          if (ok || OFFPLAY.active()) return seekNow(sec);
          if (!handoverLocal(sec, wasPaused)) return seekNow(sec);
          P.pos = sec; P.at = Date.now();
        });
      }
      return seekNow(sec);
    }
    /* Weiter/Zurueck: kurzer Tipp wechselt den Titel. Gedrueckt halten spult in Spruengen (ein Sprung alle HOLD_TICK Millisekunden):
       in den ersten 5 Sekunden Halten je 15 Sekunden, bis zur ersten Minute je 30 Sekunden, danach je 60 Sekunden (endlos).
       Beim Loslassen spielt es sofort an dieser Stelle weiter, kein Titelwechsel. */
    var HOLD_DELAY = 450, HOLD_TICK = 800, HOLD_PHASES = [[5000, 15], [60000, 30], [Infinity, 60]];
    function holdStep(ms) {
      for (var i = 0; i < HOLD_PHASES.length; i++) if (ms < HOLD_PHASES[i][0]) return HOLD_PHASES[i][1];
      return HOLD_PHASES[HOLD_PHASES.length - 1][1];
    }
    function resumePlayback() {
      var a = audioEl();
      if (a) { if (a.paused) { try { var pr = a.play(); if (pr && pr.catch) pr.catch(function () { /* Browser verweigert */ }); } catch (e) { /* kein Abspielen */ } } return; }
      if (P.paused) command('Playing/Unpause').then(function () { kick(); }, function () { /* egal */ });
    }
    function skipBtn(name, label, cls, cmd) {
      var b = iconBtn(name, label, cls, null);
      var dir = cmd === 'NextTrack' ? 1 : -1;
      var delay = 0, tick = 0, startAt = 0, target = 0, did = false, swallow = false, wasPlaying = false;
      b.classList.add('ml-hold');
      b.title = label + ' · ' + t('holdSeek');
      function step() {
        var dur = duration();
        if (!(dur > 0)) return;
        var secs = holdStep(Date.now() - startAt);
        target = Math.max(0, Math.min(dur - 1, target + dir * secs));
        seekTo(target);
        b.classList.add('ml-holding');
      }
      function begin() {
        delay = 0;
        if (!P.item) return;
        did = true; startAt = Date.now(); target = position(); wasPlaying = !isPaused();
        step();
        tick = setInterval(step, HOLD_TICK);
      }
      function end() {
        clearTimeout(delay); clearInterval(tick); delay = tick = 0;
        b.classList.remove('ml-holding');
        if (did) {
          did = false; swallow = true; setTimeout(function () { swallow = false; }, 80);
          if (wasPlaying) { resumePlayback(); setTimeout(function () { if (!did && wasPlaying) resumePlayback(); }, 400); }   // nach dem Spulen sofort weiterspielen
        }
      }
      b.addEventListener('pointerdown', function (e) {
        if (e.button > 0 || delay || tick) return;
        delay = setTimeout(begin, HOLD_DELAY);
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { b.addEventListener(ev, end); });
      b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (swallow) { swallow = false; return; }
        skip(cmd);
      });
      return b;
    }
    function skip(cmd) {
      if (!P.item) return;
      var a = audioEl();
      skipDir = cmd === 'PreviousTrack' ? -1 : 1; skipAt = Date.now();
      // Wie bei Spotify: "Zurueck" springt nach ein paar Sekunden zuerst an den Anfang des Titels.
      if (cmd === 'PreviousTrack' && a && a.currentTime > 3 && canSeekLocal(a, 0)) { seekTo(0); return; }
      if (OFFPLAY.active()) { if (cmd === 'NextTrack') OFFPLAY.next(); else OFFPLAY.prev(); return; }
      command('Playing/' + cmd).then(function () { kick(); }, function () { toast(t('playFailed')); });
    }

    /* ---------- Titelwechsel: neuer Titel gleitet von rechts herein, der alte nach links hinaus (Weiter/Zurueck und Wischen) ---------- */
    var skipDir = 1, skipAt = 0, swipePend = null, swipeBlockUntil = 0;
    var reduceMotion = false;
    try { reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { reduceMotion = false; }
    function canAnimate() { return !reduceMotion && !document.hidden && typeof Element !== 'undefined' && !!Element.prototype.animate; }
    // Welche Teile wechseln: ist die Vollansicht offen, deren Cover und Text; sonst die Mini-Leiste (Handy).
    function slideScope() {
      if (fullOpen && full && !full.hidden) return { host: full, els: [ui.fullCover, ui.fullText] };
      if (mini && !mini.hidden && !mini.classList.contains('ml-idle')) return { host: mini, els: [ui.miniCover, ui.miniText] };
      return null;
    }
    function travelOf(r) { return Math.round(Math.min(r.width * 0.9 + 30, 380)); }
    function dropLayer(layer) { if (layer && layer.parentNode) layer.parentNode.removeChild(layer); }
    function beginSwap() {
      var pend = swipePend;
      swipePend = null;
      if (pend) clearTimeout(pend.timer);
      var sc = canAnimate() ? slideScope() : null;
      if (!sc) { if (pend) clearHold(pend.els); return null; }
      var dir = pend ? pend.dir : (Date.now() - skipAt < 15000 ? skipDir : 1);
      var hr = sc.host.getBoundingClientRect();
      var items = [];
      var layer = null;
      sc.els.forEach(function (t) {
        if (!t) return;
        var held = pend && pend.els.indexOf(t) >= 0;
        var r = t.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > window.innerHeight) { if (held) clearHold([t]); return; }
        var g = null;
        if (!held) {
          g = t.cloneNode(true);
          g.classList.add('ml-ghost');
          g.style.cssText = 'position:absolute;margin:0;left:' + Math.round(r.left - hr.left) + 'px;top:' + Math.round(r.top - hr.top) + 'px;width:' + Math.round(r.width) + 'px;height:' + Math.round(r.height) + 'px;';
          if (!layer) { layer = el('div', 'ml-ghost-layer'); sc.host.appendChild(layer); }
          layer.appendChild(g);
        }
        items.push({ t: t, g: g, d: travelOf(r), held: held });
      });
      return function run() {
        var dur = 340, ease = 'cubic-bezier(0.22, 0.8, 0.3, 1)';
        items.forEach(function (it) {
          try {
            if (it.g) it.g.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(' + (-dir * it.d) + 'px)', opacity: 0 }], { duration: dur, easing: ease, fill: 'forwards' });
            if (it.held) clearHold([it.t]);
            it.t.animate([{ transform: 'translateX(' + (dir * it.d) + 'px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: dur, easing: ease });
          } catch (e) { /* ohne Animation weiter */ }
        });
        if (layer) setTimeout(function () { dropLayer(layer); }, dur + 120);
      };
    }
    function clearHold(els) {
      els.forEach(function (t) { if (t) { t.style.transform = ''; t.style.opacity = ''; t.style.transition = ''; } });
    }
    // Wischen: waehrend des Ziehens folgen Cover und Text dem Finger; nach genug Weg wird weitergeschaltet.
    function attachSwipe(host, getEls) {
      host.classList.add('ml-swipe');
      var st = null;
      function hasNext() {
        if (!P.item) return false;
        if (P.repeat === 'RepeatAll') return true;
        var i = -1;
        for (var k = 0; k < P.queue.length; k++) if (nid(P.queue[k].Id) === nid(P.item.Id)) { i = k; break; }
        return i < 0 ? true : i < P.queue.length - 1;
      }
      function drag(dx) {
        getEls().forEach(function (t) {
          if (!t) return;
          t.style.transition = 'none';
          t.style.transform = 'translateX(' + Math.round(dx * 0.7) + 'px)';
          t.style.opacity = String(Math.max(0.25, 1 - Math.abs(dx) / 420));
        });
      }
      function snapBack() {
        getEls().forEach(function (t) {
          if (!t) return;
          t.style.transition = 'transform 0.22s ease, opacity 0.22s ease';
          t.style.transform = ''; t.style.opacity = '';
          setTimeout(function () { if (!swipePend) t.style.transition = ''; }, 260);
        });
      }
      function commit(dir) {
        var els = getEls().filter(Boolean);
        var d = Math.round(Math.min(window.innerWidth, 640) * 0.8);
        els.forEach(function (t) {
          t.style.transition = 'transform 0.18s ease-in, opacity 0.18s ease-in';
          t.style.transform = 'translateX(' + (-dir * d) + 'px)'; t.style.opacity = '0';
        });
        var pend = { els: els, dir: dir, timer: null };
        pend.timer = setTimeout(function () {   // Wechsel blieb aus: Ansicht wieder einblenden
          if (swipePend !== pend) return;
          swipePend = null;
          els.forEach(function (t) { t.style.transition = 'transform 0.25s ease, opacity 0.25s ease'; t.style.transform = ''; t.style.opacity = ''; });
          setTimeout(function () { clearHold(els); }, 300);
        }, 3500);
        swipePend = pend;
        skip(dir > 0 ? 'NextTrack' : 'PreviousTrack');
      }
      host.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' || e.isPrimary === false || !P.item || swipePend || !Cfg.get('swipe')) { st = null; return; }
        st = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId, on: false, dx: 0 };
      });
      host.addEventListener('pointermove', function (e) {
        if (!st || e.pointerId !== st.id) return;
        var dx = e.clientX - st.x, dy = e.clientY - st.y;
        if (!st.on) {
          if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.3) { st.on = true; try { host.setPointerCapture(e.pointerId); } catch (x) { /* ohne Capture */ } }
          else { if (Math.abs(dy) > 14) st = null; return; }
        }
        st.dx = dx;
        drag(dx);
      });
      function end(e, cancelled) {
        if (!st || e.pointerId !== st.id) return;
        var s = st; st = null;
        if (!s.on) return;
        swipeBlockUntil = Date.now() + 350;
        var dx = s.dx, dt = Math.max(1, Date.now() - s.t), v = Math.abs(dx) / dt;
        var far = Math.abs(dx) > 70 || (Math.abs(dx) > 35 && v > 0.45);
        if (cancelled || !far) { snapBack(); return; }
        var dir = dx < 0 ? 1 : -1;
        var a = audioEl();
        if (dir > 0 && !hasNext()) { snapBack(); return; }
        if (dir < 0 && a && a.currentTime > 3) { snapBack(); skip('PreviousTrack'); return; }   // erst an den Anfang des Titels
        commit(dir);
      }
      host.addEventListener('pointerup', function (e) { end(e, false); });
      host.addEventListener('pointercancel', function (e) { end(e, true); });
      // Nach dem Wischen soll kein Klick (Player oeffnen, Cover tippen) ausgeloest werden.
      host.addEventListener('click', function (e) { if (Date.now() < swipeBlockUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
    }

    // Pause/Wiedergabe fuer andere Geraete: der Befehl ist idempotent, daher wird er einmal wiederholt, falls der Zustand ausbleibt.
    var pendingPause = null;
    function remoteSetPaused(want) {
      P.paused = want; P.pos = position(); P.at = Date.now();
      var token = { want: want, until: Date.now() + 6000 };
      pendingPause = token;
      paint(); markContext();
      function send() { return command('Playing/' + (want ? 'Pause' : 'Unpause')); }
      send().then(function () { kick(); }, function () { /* Pruefung unten */ });
      setTimeout(function () {
        if (pendingPause !== token) return;
        send().then(function () { kick(); }, function () { /* Pruefung unten */ });
      }, 2500);
      setTimeout(function () {
        if (pendingPause !== token) return;
        pendingPause = null;
        toast(t('playFailed'));
        kick();
      }, 6000);
    }
    function toggle() {
      gapCancel();
      if (!P.item && ghostRec()) { resumeGhost(); return; }
      if (P.session && P.session.jam) {   // Pause und Play gelten fuer alle in der Jam: das Geraet, das spielt, fuehrt den Befehl aus
        var wantPause = !P.paused;
        P.paused = wantPause; paint();
        ML.jamPause(wantPause).then(function () { kick(); }, function () { toast(t('playFailed')); kick(); });
        return;
      }
      var a = audioEl();
      if (a) {
        var res = null;
        try { res = a.paused ? a.play() : a.pause(); } catch (e) { res = Promise.reject(e); }
        paint(); markContext();
        if (res && typeof res.catch === 'function') res.catch(function () { remoteSetPaused(!a.paused); });
        return;
      }
      remoteSetPaused(!isPaused());
    }
    // Fuer den Einschlaf-Timer: Restzeit des Titels, Ausblenden der Lautstaerke und Pause (nie Wiedergabe starten)
    function remaining() { var d = duration(); return d > 0 ? Math.max(0, d - position()) : null; }
    var fadeBase = null;
    function fade(f) {
      var a = audioEl();
      if (f >= 0.999) { if (fadeBase != null && a) { try { a.volume = fadeBase; } catch (e) { /* ignorieren */ } } fadeBase = null; return; }
      if (!a) return;
      if (fadeBase == null) fadeBase = a.volume;
      try { a.volume = Math.max(0, Math.min(1, fadeBase * f)); } catch (e) { /* ignorieren */ }
    }
    function pauseNow() { if (P.item && !isPaused()) toggle(); }
    function cycleRepeat() {
      var next = P.repeat === 'RepeatNone' ? 'RepeatAll' : P.repeat === 'RepeatAll' ? 'RepeatOne' : 'RepeatNone';
      P.repeat = next; paint();
      if (OFFPLAY.active()) { OFFPLAY.setRepeat(next); return; }
      command('Command', null, { Name: 'SetRepeatMode', Arguments: { RepeatMode: next } }).then(function () { kick(); });
    }
    function prefsChanged() {
      var hide = !Cfg.get('rightPanel');
      if (hide !== npHidden) npHidden = hide;
      if (P.item) paint();
    }
    // Knoepfe kennzeichnen, damit "Ausgeblendete Knoepfe" wirkt; Sprungweite an Sperrbildschirm und Medientasten.
    function prefsPaint() {
      [['shuffle', ['shuffle', 'bShuffle']], ['repeat', ['repeat', 'bRepeat']], ['fav', ['fullFav', 'barFav']], ['devices', ['devBtn', 'bDevBtn', 'miniDevBtn']],
        ['share', ['shareBtn']], ['queue', ['queueBtn', 'bQueue']], ['lyrics', ['bLyrics']], ['speed', ['speedBtn', 'bSpeed']]].forEach(function (p) {
        p[1].forEach(function (n) { if (ui[n] && ui[n].classList) ui[n].classList.add('ml-k-' + p[0]); });
      });
      if (!('mediaSession' in navigator)) return;
      var step = seekStep();
      if (!step && !seekBound) return;
      seekBound = !!step;
      try {
        navigator.mediaSession.setActionHandler('seekbackward', step ? function () { seekTo(Math.max(0, position() - seekStep())); } : null);
        navigator.mediaSession.setActionHandler('seekforward', step ? function () { seekTo(position() + seekStep()); } : null);
      } catch (e) { /* nicht unterstuetzt */ }
    }
    var pendingShuffle = null;   // gerade geschaltet: bis der Server es meldet, gilt der gewaehlte Stand
    function expectShuffle(on) { pendingShuffle = { want: on, until: Date.now() + 9000 }; P.shuffle = on; paint(); syncPlayButtons(); }
    function setShuffle(on) {
      P.shuffle = on; paint(); syncPlayButtons();
      if (OFFPLAY.active()) { OFFPLAY.setShuffle(on); return; }
      expectShuffle(on);
      command('Command', null, { Name: 'SetShuffleQueue', Arguments: { ShuffleMode: on ? 'Shuffle' : 'Sorted' } }).then(function () { kick(); });
    }
    function setVolume(v) {
      v = Math.max(0, Math.min(100, Math.round(v)));
      P.volume = v;
      var a = audioEl();
      if (a) {
        try { a.volume = Math.pow(v / 100, 3); } catch (e) { /* weiter mit Server-Befehl */ }   // gleiche Kurve wie Jellyfins Audio-Player
        paint();
        return;
      }
      command('Command', null, { Name: 'SetVolume', Arguments: { Volume: String(v) } }).then(function () { kick(); });
    }
    function toggleFav() {
      if (!P.item) return;
      var id = P.item.Id, on = !P.fav;
      P.fav = on; paint();
      setFavorite(id, on).then(function () { if (P.full) { P.full.UserData = P.full.UserData || {}; P.full.UserData.IsFavorite = on; } }, function () { P.fav = !on; paint(); toast(t('editFailed')); });
    }
    function refreshFavorite(id, on) {
      if (P.item && nid(P.item.Id) === nid(id)) { P.fav = on; paint(); }
    }

    /* ---------- Ebenen (Warteschlange, Songtext) ---------- */
    function openPanel(title, sub) {
      // Computer-Ansicht: Warteschlange und Songtext oeffnen sich in der rechten Spalte (wie bei Spotify), nicht im Vollbild.
      var inNp = isWide() && npRoom() && !fullOpen;
      if (inNp) { if (npHidden) setNpHidden(false); ensureNp(); } else { ensureFull(); if (!fullOpen) openFull(); }
      var p = el('div', 'ml-panel');
      var head = el('div', 'ml-panel-head');
      var handle = {
        el: p, body: null, onClose: null, entry: null,
        close: function (fromHistory) {
          if (!p.parentNode) return;
          p.parentNode.removeChild(p);
          panels = panels.filter(function (x) { return x !== handle; });
          if (fromHistory !== true) OV.release(handle.entry);
          if (handle.onClose) handle.onClose();
        }
      };
      head.appendChild(iconBtn(inNp ? 'close' : 'down', t('close'), '', function () { handle.close(); }));
      var txt = el('div', 'ml-panel-text');
      txt.appendChild(el('div', 'ml-panel-title', title));
      if (sub) txt.appendChild(el('div', 'ml-panel-sub', sub));
      head.appendChild(txt);
      p.appendChild(head);
      handle.body = el('div', 'ml-panel-body');
      p.appendChild(handle.body);
      if (inNp) { p.classList.add('ml-panel-np'); np.appendChild(p); } else full.appendChild(p);
      panels.push(handle);
      // Rechts angedockte Ebene (Computer): keine Ueberlagerung. Sie hat keinen Verlaufseintrag und bleibt beim Seitenwechsel offen (go() schliesst nur Ueberlagerungen).
      handle.entry = inNp ? null : OV.push(handle.close);
      return handle;
    }
    function closePanels(fromHistory) { panels.slice().reverse().forEach(function (p) { p.close(fromHistory); }); }

    function ensureNames(ids) {
      if (OFFPLAY.active()) {   // Titel vom Geraet: Namen und Cover kommen von dort, nicht vom Server
        return OFFPLAY.preload(ids).then(function () { ids.forEach(function (id) { var it = OFFPLAY.itemFor(id); if (it) queueNames[nid(id)] = it; }); });
      }
      var missing = ids.filter(function (id) { return !queueNames[nid(id)]; }).slice(0, 100);
      if (!missing.length) return Promise.resolve();
      return itemsOf({ Ids: missing.join(','), Fields: '' }).then(function (items) {
        items.forEach(function (it) { queueNames[nid(it.Id)] = it; });
      }, function () { /* Namen fehlen */ });
    }
    function queueIndex() {
      var q = P.queue || [], id = P.item ? nid(P.item.Id) : '', hits = [], at;
      q.forEach(function (x, i) { if (id && nid(x.Id) === id) hits.push(i); });
      if (expected && expected.seen && id !== expected.id) expected = null;
      if (!hits.length) return -1;
      at = hits[0];
      if (hits.length > 1) {   // derselbe Titel mehrmals: Kennung des Eintrags, sonst die gestartete Stelle, sonst der naechste nach dem vorigen Titel
        var byEntry = hits.filter(function (i) { return P.entry && q[i].PlaylistItemId === P.entry; });
        if (byEntry.length) at = byEntry[0];
        else if (expected && id === expected.id && hits.indexOf(expected.at) >= 0) at = expected.at;
        else if (hits.indexOf(lastAt) >= 0) at = lastAt;
        else at = hits.filter(function (i) { return i > lastAt; })[0];
        if (at == null) at = hits[0];
      }
      if (!P.item.__pv) { if (expected && id === expected.id) expected.seen = true; lastAt = at; }
      return at;
    }
    var expected = null, lastAt = -1, lastPlace = -1;
    function expectAt(id, at) { expected = { id: nid(id), at: at, seen: false, t: Date.now() }; }
    // Welche Zeile der Liste key laeuft gerade? -> { row } oder { nth } (das wievielte Exemplar), null: diese Liste laeuft nicht
    function playingAt(key) {
      var it = playIntent, mine = !!it && nid(it.key) === nid(key);
      if (!P.item || (!mine && nid(P.ctxId || '') !== nid(key))) return null;
      var cur = nid(P.item.Id), i = queueIndex(), q = (P.queue || []).map(function (x) { return x.Id; });
      // gerade gestartet: die Sitzung meldet noch die alte Stelle (faellt beim Wechsel zum zweiten Exemplar desselben Titels auf)
      if (mine && it.row >= 0 && (P.item.__pv || (expected && expected.id === cur && Date.now() - expected.t < 1500))) return { row: it.row };
      if (mine && it.row >= 0 && !P.shuffle && i >= 0 && nid(it.ids[i]) === cur) return { row: it.from + i };
      return { nth: q.slice(0, Math.max(i, 0)).filter(function (x) { return nid(x) === cur; }).length };
    }

    function openQueuePanel() {
      if (!P.item) return;
      if (queuePanel) return;
      if (lyPanel) lyPanel.close();   // wie bei Spotify: rechts ist immer nur eine Ansicht offen
      queuePanel = openPanel(t('queueTitle'), '');
      queuePanel.onClose = function () { queuePanel = null; paintPanelBtns(); };
      paintPanelBtns();
      renderQueue(true);
    }
    // Symbole in der Leiste: gruen, solange die zugehoerige Ansicht rechts offen ist; der Hinweistext sagt, was ein Klick tut
    function paintPanelBtns() {
      function one(b, on, showKey, hideKey) {
        if (!b) return;
        b.classList.toggle('ml-on', !!on);
        var txt = t(on ? hideKey : showKey);
        b.title = txt; b.setAttribute('aria-label', txt); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      one(ui.bLyrics, !!lyPanel, 'lyricsShow', 'lyricsHide');
      one(ui.bQueue, !!queuePanel, 'queueShow', 'queueHide');
    }
    // Laeuft eine Jam, stehen deren naechste Titel unter der Warteschlange (die Jam spielt einen Titel nach dem anderen, die Sitzung kennt nur den aktuellen)
    function appendJamUpcoming(box, panel) {
      var code = ML.jamState().code;
      if (!code) return;
      ML.jamUpcoming().then(function (list) {
        if (queuePanel !== panel) return;
        var old = box.querySelector('.ml-jam-up');
        if (old) old.remove();
        if (!list.length) return;
        var sec = el('div', 'ml-jam-up');
        sec.appendChild(el('div', 'ml-queue-sep', t('jamUpNext') + ' · Jam ' + code));
        var st = ML.jamState().state, people = st && st.people ? st.people : [];
        if (people.length) {   // wer ist dabei (Profilbilder; der Name steht im Hinweistext und im Jam-Fenster)
          var strip = el('div', 'ml-jam-strip');
          people.forEach(function (p) { strip.appendChild(ML.avatarEl(p.id, (st.names && st.names[nid(p.id)]) || '')); });
          sec.appendChild(strip);
        }
        list.forEach(function (x) {
          var row = btn('ml-list-row ml-queue-row');
          row.appendChild(cover(x.img || null, 'ml-row-cover'));
          var txt = el('div', 'ml-row-text');
          txt.appendChild(el('div', 'ml-row-title', x.name));
          txt.appendChild(el('div', 'ml-row-sub', x.artist));
          row.appendChild(txt);
          if (x.by) { var who = ML.avatarEl(x.by, x.byName || ''); who.title = (x.byName || '') ? t('jamAddedBy', x.byName) : ''; row.appendChild(who); }
          row.addEventListener('click', function () { ML.openJamSheet(); });
          sec.appendChild(row);
        });
        box.appendChild(sec);
      });
    }
    window.addEventListener('ml-jam', function () { if (queuePanel) renderQueue(false); });
    renderQueue = timed('renderQueue', 'musiclookapp.js', renderQueue);
    function renderQueue(jump) {
      if (!queuePanel) return;
      var panel = queuePanel, box = panel.body;
      var q = P.queue || [];
      if (!q.length) { box.textContent = ''; box.appendChild(el('p', 'ml-muted ml-pad', t('queueEmpty'))); appendJamUpcoming(box, panel); return; }
      ensureNames(q.map(function (x) { return x.Id; })).then(function () {
        if (queuePanel !== panel) return;
        var keep = box.scrollTop;
        box.textContent = '';
        var curIdx = queueIndex();
        var ids = q.map(function (x) { return x.Id; });
        var firstAuto = -1;
        q.forEach(function (x, i) { if (firstAuto < 0 && i > curIdx && autoAdded[nid(x.Id)]) firstAuto = i; });
        q.forEach(function (x, i) {
          if (i === firstAuto) box.appendChild(el('div', 'ml-queue-sep', t('autoQueue')));
          var it = queueNames[nid(x.Id)] || (P.item && nid(P.item.Id) === nid(x.Id) ? P.item : null);
          var row = btn('ml-list-row ml-queue-row' + (i === curIdx ? ' ml-playing' : ''));
          row.appendChild(cover(it ? itemImg(it, 96) : null, 'ml-row-cover'));
          var txt = el('div', 'ml-row-text');
          txt.appendChild(el('div', 'ml-row-title', it ? it.Name : '…'));
          txt.appendChild(el('div', 'ml-row-sub', i === curIdx ? t('queueNow') : (it ? firstArtist(it) : '')));
          row.appendChild(txt);
          row.addEventListener('click', function () { if (OFFPLAY.active()) OFFPLAY.jump(i); else playIds(ids, i); });
          box.appendChild(row);
        });
        var cur = box.querySelector('.ml-playing');
        if (jump && cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'center' });
        else box.scrollTop = keep;
        appendJamUpcoming(box, panel);
      });
    }

    /* ---------- Songtext ---------- */
    function loadLyrics(id) {
      var k = nid(id);
      if (lyricCache[k] !== undefined) return Promise.resolve(lyricCache[k]);
      // Ohne Server (offline oder Wiedergabe vom Geraet): der beim Herunterladen gespeicherte Songtext
      if (OFFPLAY.active() || Net.offline()) return OFF.lyricsOf(id);
      return call('GET', 'Audio/' + id + '/Lyrics').then(function (r) {
        lyricCache[k] = lyricsFrom(r);
        return lyricCache[k];
      }, function (err) {
        if (err && err.status === 404) lyricCache[k] = null;   // kein Songtext; andere Fehler spaeter erneut versuchen
        else if (err && typeof err.status !== 'number') return OFF.lyricsOf(id);   // Verbindung weg: gespeicherten Songtext zeigen
        return null;
      });
    }
    function lineIndex(L, sec) {
      for (var i = L.lines.length - 1; i >= 0; i--) {
        if (L.lines[i].t != null && L.lines[i].t <= sec + 0.15) return i;
      }
      return -1;
    }
    function renderLyricsCard() {
      if (!ui.lyricsCard) return;
      var c = ui.lyricsCard, L = P.lyrics;
      c.textContent = '';
      var head = el('div', 'ml-card-head');
      head.appendChild(el('h3', 'ml-card-title', t('lyrics')));
      c.classList.toggle('ml-card-plain', !L);
      ui.lyBody = null;
      if (L) head.appendChild(iconBtn('open_in_full', t('lyricsBig'), 'ml-ly-expand', openLyricsFull));
      c.appendChild(head);
      if (L === undefined) { c.appendChild(el('p', 'ml-card-muted', t('lyricsLoading'))); return; }
      if (!L) { c.appendChild(el('p', 'ml-card-muted', t('lyricsNone'))); return; }
      ui.lyBody = el('div', 'ml-ly-preview');
      ui.lyBody.setAttribute('role', 'button'); ui.lyBody.tabIndex = 0;
      ui.lyBody.addEventListener('click', openLyricsFull);
      ui.lyBody.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLyricsFull(); } });
      c.appendChild(ui.lyBody);
      fillLyricsPreview();
    }
    function fillLyricsPreview() {
      var L = P.lyrics;
      if (!L || !ui.lyBody) return;
      var cur = L.synced ? lineIndex(L, position()) : -1;
      lyricIdx = cur;
      var shown = [], i = L.synced ? Math.max(0, cur - 1) : 0;
      while (i < L.lines.length && shown.length < 6) {
        if (L.lines[i].text.trim()) shown.push(i);
        i++;
      }
      ui.lyBody.textContent = '';
      shown.forEach(function (n) {
        ui.lyBody.appendChild(el('div', 'ml-ly-line' + (L.synced ? (n === cur ? ' ml-now' : n < cur ? ' ml-past' : '') : ''), L.lines[n].text));
      });
    }
    function openLyricsPanel() {
      var L = P.lyrics;
      if (!L || !P.item || lyPanel) return;
      if (queuePanel) queuePanel.close();   // rechts ist immer nur eine Ansicht offen
      lyPanel = openPanel(t('lyrics'), P.item.Name);
      ML.perf.page('lyrics', lyPanel.el);
      lyPanel.el.classList.add('ml-panel-lyrics');
      if (!L.synced) lyPanel.el.classList.add('ml-ly-plain');
      var phead = lyPanel.el.querySelector('.ml-panel-head');
      if (phead && lyPanel.el.classList.contains('ml-panel-np')) phead.appendChild(iconBtn('open_in_full', t('lyricsBig'), 'ml-ly-expand ml-panel-expand', openLyricsFull));
      lyPanel.onClose = function () { lyPanel = null; lyPanelIdx = -2; paintPanelBtns(); };
      fillLyricsPanel();
      paintPanelBtns();
    }
    // Titelwechsel bei offenem Panel (auch ohne offene Vollansicht): Songtext des neuen Titels nachladen
    var lyPanelLoading = '';
    function refreshLyricsPanel() {
      if (!lyPanel || !P.item || P.item.__pv) return;
      var id = nid(P.item.Id);
      if (P.lyrics !== undefined || lyPanelLoading === id) return;
      lyPanelLoading = id;
      fillLyricsPanel();
      loadLyrics(P.item.Id).then(function (ly) {
        if (lyPanelLoading === id) lyPanelLoading = '';
        if (!P.item || nid(P.item.Id) !== id || P.lyrics !== undefined) return;
        P.lyrics = ly;
        if (lyPanel) fillLyricsPanel();
      }, function () { if (lyPanelLoading === id) lyPanelLoading = ''; });
    }
    // Zeilen des Panels aufbauen (beim Oeffnen und bei jedem Titelwechsel)
    function fillLyricsPanel() {
      var L = P.lyrics;
      if (!lyPanel || !P.item) return;
      lyPanel.el.classList.toggle('ml-ly-plain', !L || !L.synced);
      var sub = lyPanel.el.querySelector('.ml-panel-sub');
      if (sub) sub.textContent = P.item.Name || '';
      lyPanel.body.textContent = '';
      lyPanelIdx = -2;
      if (!L) { lyPanel.body.appendChild(el('p', 'ml-card-muted ml-pad', L === undefined ? t('lyricsLoading') : t('lyricsNone'))); return; }
      L.lines.forEach(function (ln, i) {
        var d = el('div', 'ml-ly-big' + (ln.text.trim() ? '' : ' ml-ly-gap'), ln.text);
        if (L.synced && ln.t != null) {
          d.classList.add('ml-seekable');
          d.addEventListener('click', function () { seekTo(ln.t).catch(function () { /* ignorieren */ }); });
        }
        d.dataset.i = String(i);
        lyPanel.body.appendChild(d);
      });
      lyPanelIdx = -2;
      paintLyricsPanel(true);
    }
    function paintLyricsPanel(jump) {
      var L = P.lyrics;
      if (!lyPanel || !L) return;
      var cur = L.synced ? lineIndex(L, position()) : -1;
      if (cur === lyPanelIdx && !jump) return;
      lyPanelIdx = cur;
      var kids = lyPanel.body.children;
      for (var i = 0; i < kids.length; i++) {
        kids[i].classList.toggle('ml-now', i === cur);
        kids[i].classList.toggle('ml-past', cur >= 0 && i < cur);
      }
      var d = cur >= 0 ? kids[cur] : null;
      if (d && d.scrollIntoView && (jump || Cfg.get('lyricsScroll'))) { try { d.scrollIntoView({ block: 'center', behavior: jump ? 'auto' : 'smooth' }); } catch (e) { d.scrollIntoView(); } }
    }

    /* ---------- Songtext gross (wie bei Spotify): ganze Seite in der Farbe des Covers, grosse Zeilen, aktuelle Zeile hell ---------- */
    var lyFull = null, lyFullIdx = -2, lyFullFor = '', lyUserScroll = 0, lyFullEntry = null;
    function openLyricsFull() {
      if (lyFull || !P.item) return;
      var L = P.lyrics;
      if (!L) return;
      var layer = el('div', 'ml-lyfull');
      layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-label', t('lyrics'));
      if (P.pal) setPalette(layer, P.pal);
      var top = el('div', 'ml-lyf-top');
      var txt = el('div', 'ml-lyf-text');
      var lt = el('div', 'ml-lyf-title'), la = el('div', 'ml-lyf-artist');
      add(txt, lt, la);
      var shrink = iconBtn('close_fullscreen', t('lyricsSmall'), 'ml-lyf-close', function () { closeLyricsFull(); });
      add(top, txt, shrink);
      var body = el('div', 'ml-lyf-body');
      ['wheel', 'touchmove', 'pointerdown'].forEach(function (ev) { body.addEventListener(ev, function () { lyUserScroll = Date.now() + 4500; }, { passive: true }); });
      var foot = el('div', 'ml-lyf-foot');
      var seek = el('input', 'ml-range ml-lyf-seek');
      seek.type = 'range'; seek.min = '0'; seek.max = '1000'; seek.value = '0'; seek.step = '1'; seek.setAttribute('aria-label', t('seekLabel'));
      var times = el('div', 'ml-seek-times');
      var tp = el('span', null, '0:00'), td = el('span', null, '0:00');
      add(times, tp, td);
      var ctl = el('div', 'ml-lyf-ctl');
      var bPrev = skipBtn('prev', t('prev'), 'ml-ctl ml-ctl-skip', 'PreviousTrack');
      var bPlay = iconBtn('play', t('play'), 'ml-ctl ml-ctl-play ml-lyf-play', toggle);
      var bNext = skipBtn('next', t('next'), 'ml-ctl ml-ctl-skip', 'NextTrack');
      add(ctl, bPrev, bPlay, bNext);
      add(foot, seek, times, ctl);
      add(layer, top, body, foot);
      var sk = false;
      seek.addEventListener('input', function () { sk = true; tp.textContent = fmtClock(duration() * seek.value / 1000); paintRange(seek); });
      seek.addEventListener('change', function () { seekTo(duration() * seek.value / 1000).then(function () { sk = false; }, function () { sk = false; }); });
      lyFull = { el: layer, body: body, title: lt, artist: la, seek: seek, tp: tp, td: td, play: bPlay, seeking: function () { return sk; } };
      document.body.appendChild(layer);
      ML.perf.page('lyrics', layer);
      lyFullEntry = OV.push(closeLyricsFull);
      lyFullFor = ''; lyFullIdx = -2; lyUserScroll = 0;
      fillLyricsFull();
      paintLyricsFull(true);
    }
    function closeLyricsFull(fromHistory) {
      if (!lyFull) return;
      var l = lyFull; lyFull = null;
      if (l.el.parentNode) l.el.parentNode.removeChild(l.el);
      if (fromHistory !== true) OV.release(lyFullEntry);
      lyFullEntry = null; lyFullIdx = -2; lyFullFor = '';
    }
    // Zeilen fuer den aktuellen Titel aufbauen (bei Titelwechsel neu; ohne Songtext schliesst die Ansicht)
    function fillLyricsFull() {
      if (!lyFull || !P.item) return;
      var L = P.lyrics, key = nid(P.item.Id);
      lyFull.title.textContent = P.item.Name;
      lyFull.artist.textContent = firstArtist(P.full || P.item) || '';
      if (lyFullFor === key) return;
      lyFullFor = key;
      lyFull.body.textContent = '';
      lyFull.body.scrollTop = 0;
      lyFullIdx = -2;
      lyFull.el.classList.toggle('ml-lyf-plain', !(L && L.synced));
      if (!L) { lyFull.body.appendChild(el('p', 'ml-lyf-none', L === undefined ? t('lyricsLoading') : t('lyricsNone'))); return; }
      L.lines.forEach(function (ln, i) {
        var d = el('div', 'ml-lyf-line' + (ln.text.trim() ? '' : ' ml-lyf-gap'), ln.text);
        if (L.synced && ln.t != null) {
          d.classList.add('ml-seekable');
          d.addEventListener('click', function () { lyUserScroll = 0; seekTo(ln.t).catch(function () { /* ignorieren */ }); });
        }
        lyFull.body.appendChild(d);
      });
    }
    function paintLyricsFull(jump) {
      if (!lyFull || !P.item) return;
      var L = P.lyrics;
      if (lyFullFor !== nid(P.item.Id)) fillLyricsFull();
      if (L === undefined && lyFull.loading !== nid(P.item.Id)) {   // Titelwechsel (z. B. am Computer ohne offene Vollansicht): Songtext nachladen
        var want = P.item.Id; lyFull.loading = nid(want);
        loadLyrics(want).then(function (ly) {
          if (!lyFull || !P.item || nid(P.item.Id) !== nid(want)) return;
          P.lyrics = ly; lyFullFor = ''; fillLyricsFull(); paintLyricsFull(true);
        });
      }
      var paused = isPaused();
      swapIcon(lyFull.play, paused ? 'play' : 'pause', paused ? t('play') : t('pause'));
      var d = duration(), p = Math.min(position(), d || position());
      if (!lyFull.seeking()) {
        lyFull.seek.value = String(d ? Math.round(p / d * 1000) : 0);
        paintRange(lyFull.seek);
        lyFull.tp.textContent = fmtClock(p);
      }
      lyFull.td.textContent = fmtClock(d);
      if (!L || !L.synced) return;
      var cur = lineIndex(L, p);
      if (cur === lyFullIdx && !jump) return;
      lyFullIdx = cur;
      var kids = lyFull.body.children;
      for (var i = 0; i < kids.length; i++) {
        kids[i].classList.toggle('ml-now', i === cur);
        kids[i].classList.toggle('ml-past', cur >= 0 && i < cur);
      }
      var node = cur >= 0 ? kids[cur] : null;
      if (node && (jump || (Date.now() > lyUserScroll && Cfg.get('lyricsScroll')))) {
        // aktuelle Zeile in das obere Drittel holen (wie bei Spotify), nicht ganz in die Mitte
        var br = lyFull.body.getBoundingClientRect(), nr = node.getBoundingClientRect();
        var target = lyFull.body.scrollTop + (nr.top - br.top) - br.height * 0.3;
        try { lyFull.body.scrollTo({ top: Math.max(0, target), behavior: jump ? 'auto' : 'smooth' }); } catch (e) { lyFull.body.scrollTop = Math.max(0, target); }
      }
    }

    /* ---------- Karten ---------- */
    function renderNextCard(card, count) {
      var c = card || ui.nextCard;
      if (!c) return;
      var q = P.queue || [], cur = queueIndex();
      var next = cur >= 0 ? q.slice(cur + 1, cur + 1 + (count || 3)) : [];
      var sig = cur + '|' + next.map(function (x) { return x.Id; }).join(',');
      if (sig === c.__sig) return;
      c.__sig = sig;
      c.textContent = '';
      c.hidden = !next.length;
      if (!next.length) return;
      var head = el('div', 'ml-card-head');
      head.appendChild(el('h3', 'ml-card-title', c === ui.npNext ? t('nextTrack') : t('nextFrom')));
      var open = btn('ml-card-link', t('openQueue'));
      open.addEventListener('click', openQueuePanel);
      head.appendChild(open);
      c.appendChild(head);
      var ids = q.map(function (x) { return x.Id; });
      ensureNames(next.map(function (x) { return x.Id; })).then(function () {
        if (c.__sig !== sig) return;
        next.forEach(function (x, k) {
          var it = queueNames[nid(x.Id)];
          var row = btn('ml-list-row ml-card-row');
          row.appendChild(cover(it ? itemImg(it, 96) : null, 'ml-row-cover'));
          var txt = el('div', 'ml-row-text');
          txt.appendChild(el('div', 'ml-row-title', it ? it.Name : '…'));
          txt.appendChild(el('div', 'ml-row-sub', it ? firstArtist(it) : ''));
          row.appendChild(txt);
          row.addEventListener('click', function () { if (OFFPLAY.active()) OFFPLAY.jump(cur + 1 + k); else playIds(ids, cur + 1 + k); });
          c.appendChild(row);
        });
      });
    }

    function renderArtistCard(card) {
      var c = card || ui.artistCard;
      if (!c || !P.item) return;
      var it = P.full || P.item;
      var ai = it.ArtistItems && it.ArtistItems[0];
      c.textContent = '';
      if (!ai) { c.hidden = true; return; }
      c.hidden = false;
      var myId = P.item.Id;
      function build(a) {
        if (!P.item || P.item.Id !== myId) return;
        c.textContent = '';
        var banner = el('button', 'ml-artist-banner');
        banner.type = 'button';
        banner.setAttribute('aria-label', t('artistPage'));
        banner.appendChild(cover(a ? itemImg(a, 600) : null, 'ml-artist-banner-img'));
        banner.appendChild(el('span', 'ml-artist-banner-label', t('aboutArtist')));
        banner.addEventListener('click', function () { closeFull(); openArtist(it.ArtistItems); });
        c.appendChild(banner);
        var body = el('div', 'ml-card-body');
        var name = btn('ml-card-name', ai.Name);
        name.addEventListener('click', function () { closeFull(); openArtist(it.ArtistItems); });
        body.appendChild(name);
        var bio = a && (a.Overview || '').trim();
        if (bio) {
          var para = el('p', 'ml-artist-bio ml-clamp', bio);
          body.appendChild(para);
          if (bio.length > 180) {
            var tog = btn('ml-card-link', t('showMore'));
            tog.addEventListener('click', function () {
              var closed = para.classList.toggle('ml-clamp');
              tog.textContent = closed ? t('showMore') : t('showLess');
            });
            body.appendChild(tog);
          }
        }
        c.appendChild(body);
      }
      var k = nid(ai.Id);
      if (artistCache[k]) { build(artistCache[k]); return; }
      build(null);
      loadItem(ai.Id, 'Overview').then(function (a) { if (a) { artistCache[k] = a; build(a); } }, function () { /* Name genuegt */ });
    }

    var ROLE_KEYS = { composer: 'roleComposer', lyricist: 'roleLyricist', producer: 'roleProducer', arranger: 'roleArranger', conductor: 'roleConductor' };
    function renderCreditsCard(card) {
      var c = card || ui.creditsCard;
      if (!c || !P.item) return;
      var it = P.full || P.item;
      c.textContent = '';
      c.appendChild(el('h3', 'ml-card-title', t('credits')));
      function line(label, value) {
        if (!value || (Array.isArray(value) && !value.length)) return;
        var r = el('div', 'ml-credit');
        r.appendChild(el('div', 'ml-credit-k', label));
        if (!Array.isArray(value)) r.appendChild(el('div', 'ml-credit-v', value));
        else {   // Liste aus { name, run }: Eintraege mit run sind anklickbar (zeigen dann die anderen Titel, Alben ... dazu)
          var v = el('div', 'ml-credit-v');
          value.forEach(function (e, i) {
            if (i) v.appendChild(document.createTextNode(', '));
            if (!e.run) { v.appendChild(document.createTextNode(e.name)); return; }
            var b = btn('ml-credit-link', e.name);
            b.addEventListener('click', function () { if (fullOpen) closeFull(); e.run(); });
            v.appendChild(b);
          });
          r.appendChild(v);
        }
        c.appendChild(r);
      }
      function people(items, names) {
        var ok = (items || []).filter(function (a) { return a && a.Name && ID_RE.test(String(a.Id || '')); });
        if (ok.length) return ok.map(function (a) { return { name: a.Name, run: function () { openArtist([a]); } }; });
        return (names || []).map(function (n) { return { name: n }; });
      }
      line(t('roleArtist'), people(it.ArtistItems, it.Artists));
      var aa = (it.AlbumArtist || '').trim();
      if (aa && (it.Artists || []).join('|') !== aa) line(t('roleAlbumArtist'), people(it.AlbumArtists, [aa]));
      var roles = {}, order = [];
      (it.People || []).forEach(function (p) {
        var type = String(p.Type || '').trim();
        if (!type || !p.Name) return;
        var key = type.toLowerCase();
        if (key === 'artist' || key === 'albumartist') return;
        if (!roles[key]) { roles[key] = { label: ROLE_KEYS[key] ? t(ROLE_KEYS[key]) : type, names: [] }; order.push(key); }
        if (roles[key].names.indexOf(p.Name) < 0) roles[key].names.push(p.Name);
      });
      order.forEach(function (key) { line(roles[key].label, roles[key].names.join(', ')); });
      line(t('roleAlbum'), it.Album && it.AlbumId ? [{ name: it.Album, run: function () { go(albumHash(it)); } }] : it.Album);
      line(t('roleYear'), it.ProductionYear ? String(it.ProductionYear) : '');
      var gi = (it.GenreItems || []).filter(function (g) { return g && g.Name && ID_RE.test(String(g.Id || '')); });
      line(t('roleGenre'), gi.length ? gi.map(function (g) { return { name: g.Name, run: function () { openMix('genre', g.Id, 0, g.Name); } }; }) : (it.Genres || []).join(', '));
      var info = btn('ml-card-link', t('fullInfo'));
      info.addEventListener('click', function () { openSongInfo(it); });
      c.appendChild(info);
    }

    function renderAlbumCard() {
      var c = ui.albumCard;
      if (!c || !P.item) return;
      var it = P.full || P.item;
      c.textContent = '';
      c.hidden = !it.AlbumId;
      if (!it.AlbumId) return;
      c.appendChild(el('h3', 'ml-card-title', t('fromAlbum')));
      var row = btn('ml-list-row ml-card-row');
      row.appendChild(cover(itemImg(it, 120), 'ml-row-cover'));
      var txt = el('div', 'ml-row-text');
      txt.appendChild(el('div', 'ml-row-title', it.Album || t('album')));
      txt.appendChild(el('div', 'ml-row-sub', [it.AlbumArtist, it.ProductionYear].filter(Boolean).join(' • ')));
      row.appendChild(txt);
      row.addEventListener('click', function () { closeFull(); go('#/details?id=' + it.AlbumId + (serverId() ? '&serverId=' + serverId() : '')); });
      c.appendChild(row);
    }

    // Karten fuer den aktuellen Titel aufbauen (nur wenn die Seite offen ist).
    function updateExtras() {
      if (!full || full.hidden || !P.item) return;
      var id = P.item.Id;
      if (extrasFor === id) return;
      extrasFor = id; ui.nextCard.__sig = '';
      renderLyricsCard(); renderNextCard(); renderArtistCard(); renderCreditsCard(); renderAlbumCard();
      loadLyrics(id).then(function (ly) {
        if (!P.item || P.item.Id !== id) return;
        P.lyrics = ly;
        renderLyricsCard();
        if (lyPanel) fillLyricsPanel();   // Titelwechsel bei offenem Panel: neuer Text
        if (lyFull) { lyFullFor = ''; fillLyricsFull(); paintLyricsFull(true); }
      });
    }


    /* ---------- Welche Playlist laeuft? (geraeteuebergreifend aus der Warteschlange der Sitzung abgeleitet) ---------- */
    function sameIds(a, b) {
      if (a.length !== b.length) return false;
      var x = a.map(nid).sort(), y = b.map(nid).sort();
      for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
      return true;
    }
    function sameOrder(a, b) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (nid(a[i]) !== nid(b[i])) return false;
      return true;
    }
    // Ein langer Text wird in Teilen geladen; die Warteschlange ist dann das Ende der Playlist (ab dem gewaehlten Titel).
    function suffixIds(q, full) {
      if (q.length < 2 || q.length >= full.length || full.length <= PLAY_CHUNK) return false;
      return sameOrder(q, full.slice(full.length - q.length));
    }
    // Wie sicher passt die Warteschlange zu einer Liste? 3 = gleiche Reihenfolge, 2 = gleiche Titel (gemischt) oder Ende einer langen Liste, 0 = passt nicht.
    function matchLevel(q, full) {
      if (!full || !full.length) return 0;
      if (sameOrder(q, full)) return 3;
      if (sameIds(q, full) || suffixIds(q, full)) return 2;
      return 0;
    }
    function playlistIds(pl) {
      var c = plIdsCache[nid(pl.id)];
      var n = pl.item.ChildCount;
      if (c && c.n === n && Date.now() - c.at < 120000) return Promise.resolve(c.ids);
      return loadPlaylistTracks(pl.id).then(function (items) {
        var ids = items.map(function (x) { return x.Id; });
        plIdsCache[nid(pl.id)] = { n: n, at: Date.now(), ids: ids };
        return ids;
      });
    }
    function likedIds() {
      if (likedCache.ids && Date.now() - likedCache.at < 60000 && likedCache.ver === likedVer) return Promise.resolve(likedCache.ids);
      return likedScope().then(loadLikedTracks).then(function (items) {
        likedCache = { at: Date.now(), ver: likedVer, ids: items.map(function (x) { return x.Id; }) };
        return likedCache.ids;
      });
    }
    function setCtx(id) {
      if (P.ctxId === id) return;
      P.ctxId = id;
      try { markContext(); } catch (e) { /* ignorieren */ }
      paintTopLabel();
    }
    // Oben in der Vollansicht: "Wiedergabe aus Playlist" und darunter der Name der Liste (auch offline); sonst das Album
    function ctxDisplay(it) {
      var k = P.ctxId, name = '', label = '', rest;
      if (!k) return null;
      if (k === 'liked') { label = t('fromLikedCtx'); name = t('liked'); }
      else if (k.indexOf('album:') === 0) {
        rest = k.slice(6); label = t('fromAlbumCtx');
        if (it && it.AlbumId && nid(it.AlbumId) === rest) name = it.Album || '';
        if (!name) { var ac = OFF.coll('al:' + rest); name = ac ? ac.name : ''; }
      } else if (/^(mix|radio|mixtape|smart|genre):/.test(k)) {
        label = t(k.indexOf('radio:') === 0 ? 'fromRadioCtx' : k.indexOf('mixtape:') === 0 ? 'fromMixtapeCtx' : k.indexOf('smart:') === 0 ? 'fromSmartCtx' : k.indexOf('genre:') === 0 ? 'fromGenreCtx' : 'fromMixCtx');
        name = mixTitles[k] || '';
        if (!name) { var mc = OFF.coll(k); name = mc ? mc.name : ''; }
      } else {
        label = t('fromPlaylistCtx');
        var pl = ((plCache.list || (peekLists() || {}).pls || [])).filter(function (x) { return nid(x.id) === k; })[0];
        name = pl ? pl.item.Name : '';
        if (!name) { var pc = OFF.coll('pl:' + k); name = pc ? pc.name : ''; }
      }
      return name ? { label: label, name: name } : null;
    }
    function paintTopLabel() {
      if (!full || !P.item || !ui.topKicker) return;
      var it = P.full || P.item, cd = ctxDisplay(it);
      ui.topKicker.textContent = cd ? cd.label : (it.Album ? t('fromAlbum') : t('nowPlaying'));
      ui.topName.textContent = cd ? cd.name : (it.Album || '');
    }
    function hashIds(ids) {
      var h = 5381;
      for (var i = 0; i < ids.length; i++) {
        var s = nid(ids[i]);
        for (var j = 0; j < s.length; j++) h = ((h * 33) ^ s.charCodeAt(j)) | 0;
      }
      return (h >>> 0).toString(36);
    }
    // Die von diesem Geraet gestartete Playlist gilt, solange die Warteschlange noch ihre Titel hat (auch gemischt oder noch halb geladen).
    function intentMatches(ids) {
      var it = playIntent;
      if (!it || !it.key || !ids.length) return false;
      // gerade gestartet: die Sitzung meldet anfangs oft nur den laufenden Titel (mitten in der Liste passt er nicht zum Listenanfang)
      if (ids.length === 1 && Date.now() - (it.at || 0) < 30000 && it.ids.some(function (x) { return nid(x) === nid(ids[0]); })) return true;
      if (sameIds(ids, it.ids) || sameOrder(ids, it.ids.slice(0, ids.length))) return true;
      return ids.length > it.ids.length && sameOrder(ids.slice(0, it.ids.length), it.ids);   // hinten angehaengte Titel
    }
    // Welche Playlist (oder Lieblingssongs) laeuft? Auf dem eigenen Geraet steht das fest, auf anderen Geraeten wird es streng aus der
    // Warteschlange abgeleitet: nur eine eindeutige Liste mit genau diesen Titeln zaehlt; bei Unsicherheit wird nichts markiert.
    var ctxRetryAt = 0;
    function resolveContext() {
      if (P.session && P.session.Id === 'local') { ctxSig = ''; setCtx(OFFPLAY.ctxId()); return; }   // Wiedergabe vom Geraet: Liste ist bekannt
      var ids = (P.queue || []).map(function (x) { return x.Id; }).filter(function (id) { return !autoAdded[nid(id)]; });   // Autoplay-Titel gehoeren nicht zur Playlist
      if (!P.item || !ids.length) { ctxSig = ''; setCtx(''); return; }
      if (intentMatches(ids)) { ctxSig = ''; setCtx(nid(playIntent.key)); return; }
      playIntent = null;
      if (ids.length < 2) { ctxSig = ''; setCtx(''); return; }   // ein einzelner Titel sagt nichts ueber die Playlist
      var sig = ids.length + ':' + hashIds(ids) + ':' + likedVer;
      if (sig === ctxSig) return;
      if (Date.now() < ctxRetryAt) return;
      ctxSig = sig;
      var tok = ++ctxTok;
      var cur = P.ctxId;
      loadPlaylists(false).then(function (pls) {
        var cands = pls.filter(function (p) { var n = p.item.ChildCount; return n != null && (n === ids.length || (n > ids.length && n > PLAY_CHUNK)); }).slice(0, 24);
        var jobs = cands.map(function (p) {
          return playlistIds(p).then(function (pid) { return { key: nid(p.id), level: matchLevel(ids, pid) }; }, function () { return { key: nid(p.id), level: 0, failed: true }; });
        });
        jobs.push(likedIds().then(function (lid) { return { key: 'liked', level: matchLevel(ids, lid) }; }, function () { return { key: 'liked', level: 0, failed: true }; }));
        return Promise.all(jobs);
      }).then(function (res) {
        if (tok !== ctxTok) return;
        var best = 0, keys = [], failed = false;
        res.forEach(function (r) {
          if (r.failed) failed = true;
          if (r.level > best) { best = r.level; keys = [r.key]; }
          else if (r.level === best && r.level > 0) keys.push(r.key);
        });
        var found = best > 0 && keys.length === 1 ? keys[0] : '';
        setCtx(found);
        if (failed && !found) { ctxSig = ''; ctxRetryAt = Date.now() + 8000; } else ctxRetryAt = 0;   // unvollstaendig geladen: spaeter erneut pruefen
      }, function () {
        if (tok !== ctxTok) return;
        ctxSig = ''; ctxRetryAt = Date.now() + 8000;   // Netzwerkfehler: spaeter erneut versuchen, bis dahin bleibt es wie es war
        if (cur !== P.ctxId) setCtx(cur);
      });
    }

    /* ---------- Anzeige ---------- */
    function setCover(host, item, w) {
      host.textContent = '';
      host.appendChild(cover(itemImg(item, w), 'ml-fill-cover'));
    }

    function applyPalette(pal) {
      P.pal = pal;
      if (mini) setPalette(mini, pal);
      if (full) setPalette(full, pal);
      if (np) setPalette(np, pal);
      if (lyFull) setPalette(lyFull.el, pal);
    }

    // Verbunden mit einem anderen Geraet, das gerade nichts spielt: Mini-Player und Leiste bleiben, damit man Geraete wechseln kann.
    function paintIdle(m) {
      if (fullOpen && !keepLyOpen()) closeFull();
      var name = P.targetName || '…';
      m.hidden = false;
      m.classList.add('ml-idle');
      m.classList.add('ml-remote');
      bodyCls('ml-mini-on', running);
      ui.miniTitle.textContent = t('remoteIdle');
      ui.miniSub.textContent = t('connectedTo', name);
      ui.miniDev.hidden = true;
      ui.miniCover.textContent = '';
      ui.miniCover.appendChild(icon('devices'));
      ui.miniToggle.disabled = true;
      ui.miniFill.style.width = '0%';
      lastItemId = ''; barCoverId = ''; npCoverId = ''; npFor = '';
      if (bar && root && isWide()) {
        bar.hidden = false;
        bar.classList.add('ml-bar-idle');
        ui.barTitle.textContent = t('remoteIdle');
        ui.barArtist.textContent = '';
        ui.barDev.textContent = t('connectedTo', name);
        ui.barDev.hidden = false;
        ui.barCover.textContent = '';
        ui.barCover.appendChild(icon('devices'));
        ui.bDevBtn.classList.add('ml-on');
        ui.bPos.textContent = '0:00'; ui.bDur.textContent = '0:00';
        ui.bSeek.value = '0'; paintRange(ui.bSeek);
      }
      if (np) np.hidden = true;
      if (root) root.classList.remove('ml-has-np');
    }

    /* ---------- Weiterhoeren im normalen Player ----------
       Laeuft nichts, zeigen Leiste (Computer) und Mini-Player (Handy) den zuletzt gehoerten Titel wie gewohnt an. Der normale Play-Knopf
       setzt die gemerkte Warteschlange an der gemerkten Position fort (siehe resume.js). */
    var ghostFor = '', ghostBarFor = '', ghostFullFor = '', ghostFull = false;   // ghostFull: Vollansicht ohne laufenden Titel geoeffnet
    function ghostRec() {
      if (P.item || P.targetId || !running || !P.polled || OFFPLAY.active() || Net.offline()) return null;
      try { if (Resume.starting()) return null; return Resume.ghost(); } catch (e) { return null; }
    }
    function ghostOn() { return !!(mini && mini.classList.contains('ml-last')); }
    function resumeGhost() { var g = ghostRec(); if (g && !Resume.busy()) Resume.play(g); }
    function playPress() { if (ghostOn()) resumeGhost(); else toggle(); }
    function ghostIcon(b, busy) {
      b.disabled = !!busy;
      if (busy) {
        if (b.dataset.ic !== 'spin') { b.dataset.ic = 'spin'; b.textContent = ''; b.appendChild(el('span', 'ml-spin')); }
        return;
      }
      swapIcon(b, 'play', t('play'));
    }
    function ghostCover(host, id, w) {
      host.textContent = '';
      host.appendChild(cover(id ? imgUrl(id, null, w) : null, 'ml-fill-cover'));
    }
    // Vollansicht ohne laufenden Titel: gesperrt ist alles, was einen laufenden Titel braucht (Schliessen, Geraete, Equalizer bleiben).
    function ghostLock(on) {
      full.classList.toggle('ml-last', on);
      [ui.shuffle, ui.prev, ui.next, ui.repeat, ui.seek, ui.fullFav, ui.fullPlus, ui.shareBtn, ui.queueBtn, ui.fullMore, ui.fullArtist].forEach(function (b) { b.disabled = on; });
      if (!on) ui.play.disabled = ui.cmpPlay.disabled = false;
    }
    function paintGhostFull(g, busy, frac) {
      var key = g.cid || '';
      ghostLock(true);
      ui.topKicker.textContent = g.album ? t('fromAlbum') : t('nowPlaying');
      ui.topName.textContent = g.album || '';
      ui.fullTitle.textContent = ui.cmpTitle.textContent = g.title || '';
      ui.fullArtist.textContent = g.artist || t('unknownArtist');
      ui.cmpArtist.textContent = g.artist || '';
      if (ghostFullFor !== key) { ghostFullFor = key; heroCoverId = ''; ghostCover(ui.fullCover, key, 800); }
      ghostIcon(ui.play, busy);
      ghostIcon(ui.cmpPlay, busy);
      swapIcon(ui.fullFav, 'heart_o', t('mLike'));
      swapIcon(ui.repeat, 'repeat', t('repeat'));
      swapIcon(ui.devBtn, 'devices', t('devices'));
      [ui.fullFav, ui.shuffle, ui.repeat, ui.devBtn].forEach(function (b) { b.classList.remove('ml-on'); });
      ui.devLine.hidden = true;
      ui.seek.value = String(Math.round(frac * 1000));
      paintRange(ui.seek);
      ui.tPos.textContent = fmtClock(g.pos || 0);
      ui.tDur.textContent = fmtClock(g.dur || 0);
    }
    function paintGhost(m, g) {
      var busy = Resume.busy();
      var frac = g.dur > 0 ? Math.max(0, Math.min(1, (g.pos || 0) / g.dur)) : 0;
      m.hidden = false;
      m.classList.remove('ml-idle', 'ml-remote');
      m.classList.add('ml-last');
      bodyCls('ml-mini-on', true);
      lastItemId = ''; barCoverId = ''; npCoverId = ''; npFor = '';
      var key = g.cid || '';
      ui.miniTitle.textContent = g.title || '';
      ui.miniSub.textContent = g.artist || '';
      ui.miniDev.hidden = true;
      if (ghostFor !== key) { ghostFor = key; ghostCover(ui.miniCover, key, 96); }
      ghostIcon(ui.miniToggle, busy);
      ui.miniFill.style.width = (frac * 100) + '%';
      if (bar && root && isWide()) {
        bar.hidden = false;
        bar.classList.add('ml-bar-last');
        bar.classList.remove('ml-bar-idle');
        ui.barTitle.textContent = g.title || '';
        ui.barArtist.textContent = g.artist || '';
        ui.barDev.hidden = true;
        if (ghostBarFor !== key) { ghostBarFor = key; ghostCover(ui.barCover, key, 120); }
        ghostIcon(ui.bPlay, busy);
        ui.bSeek.value = String(Math.round(frac * 1000)); paintRange(ui.bSeek);
        ui.bPos.textContent = fmtClock(g.pos || 0);
        ui.bDur.textContent = fmtClock(g.dur || 0);
      }
      if (fullOpen && ghostFull) paintGhostFull(g, busy, frac);
      else if (fullOpen && !keepLyOpen()) closeFull();
      if (np && !keepLyOpen()) np.hidden = true;
      if (root) root.classList.remove('ml-has-np');
      try { markContext(); } catch (e) { /* ignorieren */ }
    }
    function ghostOff(m) {
      if (!ghostOn() && !(bar && bar.classList.contains('ml-bar-last'))) return;
      m.classList.remove('ml-last');
      ghostFor = ''; ghostBarFor = '';
      if (bar) bar.classList.remove('ml-bar-last');
      ui.miniToggle.disabled = false;
      if (ui.bPlay) { ui.bPlay.disabled = false; ui.bPlay.dataset.ic = ''; }
      ui.miniToggle.dataset.ic = '';
      try { markContext(); } catch (e) { /* ignorieren */ }
    }

    paint = timed('paint (Player)', 'musiclookapp.js', paint);
    function paint() {
      var has = !!P.item;
      if (!(isWide() && npRoom())) panels.filter(function (x) { return x.el.classList.contains('ml-panel-np'); }).forEach(function (x) { x.close(); });
      var m = ensureMini();
      if (!has && P.targetId) { paintIdle(m); return; }   // Zielgeraet gewaehlt, es spielt aber (noch) nichts: Player bleibt sichtbar
      m.classList.remove('ml-idle');
      var g = has ? null : ghostRec();
      if (g) { paintGhost(m, g); return; }
      ghostOff(m);
      ui.miniToggle.disabled = false;
      if (bar) bar.classList.remove('ml-bar-idle');
      m.hidden = !has;
      bodyCls('ml-mini-on', has && running);
      if (!has) {
        if (fullOpen && !(ghostFull && Resume.busy()) && !keepLyOpen()) closeFull();   // beim Starten bleibt die Ansicht offen
        if (bar) bar.hidden = true;
        if (np && !keepLyOpen()) np.hidden = true;
        if (root) root.classList.remove('ml-has-np');
        return;
      }
      var it = P.full || P.item;
      var id = P.item.Id;
      var swap = lastItemId && lastItemId !== id ? beginSwap() : null;   // alten Titel merken, damit er herausgleiten kann
      var sub = firstArtist(it) || firstArtist(P.item);
      var paused = isPaused();
      var remote = !!P.targetId;

      ui.miniTitle.textContent = P.item.Name;
      ui.miniSub.textContent = sub;
      ui.miniDev.hidden = !remote;
      ui.miniDev.textContent = remote ? t('connectedTo', P.targetName || '…') : '';
      mini.classList.toggle('ml-remote', remote);
      swapIcon(ui.miniToggle, paused ? 'play' : 'pause', paused ? t('play') : t('pause'));
      if (lastItemId !== id) {
        setCover(ui.miniCover, P.item, 96);
        // Farbe aus dem Cover mit einem eigenen, unsichtbaren Bild holen: Die Mini-Leiste ist am Computer ausgeblendet,
        // ihr (lazy geladenes) Bild wuerde dort nie laden und Vollansicht/rechte Spalte blieben grau.
        var pUrl = itemImg(P.item, 96);
        if (pUrl) {
          (function (forId) {
            var img = new Image();
            img.decoding = 'async';
            img.onload = function () { if (P.item && P.item.Id === forId) applyPalette(coverPalette(img)); };
            img.onerror = function () { if (P.item && P.item.Id === forId) applyPalette(null); };
            img.src = pUrl;
          })(id);
        } else applyPalette(null);
      }

      paintBar(it, sub, paused, remote);
      paintNp(it, sub);
      if (!Resume.busy()) ghostFull = false;
      if (full) {
        if (full.classList.contains('ml-last')) ghostLock(false);   // der Titel laeuft: normale Vollansicht
        paintTopLabel();
        ui.fullTitle.textContent = P.item.Name;
        ui.fullArtist.textContent = sub || t('unknownArtist');
        ui.cmpTitle.textContent = P.item.Name;
        ui.cmpArtist.textContent = sub;
        if (heroCoverId !== id) {
          setCover(ui.fullCover, P.item, 800);
          heroCoverId = id;
          if (queuePanel) renderQueue(true);
        }
        prefsPaint();
        swapIcon(ui.play, paused ? 'play' : 'pause', paused ? t('play') : t('pause'));
        swapIcon(ui.cmpPlay, paused ? 'play' : 'pause', paused ? t('play') : t('pause'));
        swapIcon(ui.fullFav, P.fav ? 'heart' : 'heart_o', P.fav ? t('mUnlike') : t('mLike'));
        ui.fullFav.classList.toggle('ml-on', P.fav);
        ui.shuffle.classList.toggle('ml-on', P.shuffle);
        ui.shuffle.setAttribute('aria-pressed', P.shuffle ? 'true' : 'false');
        swapIcon(ui.repeat, P.repeat === 'RepeatOne' ? 'repeat_one' : 'repeat', P.repeat === 'RepeatNone' ? t('repeatOff') : P.repeat === 'RepeatOne' ? t('repeatOne') : t('repeat'));
        ui.repeat.classList.toggle('ml-on', P.repeat !== 'RepeatNone');
        ui.speedBtn.textContent = speed === 1 ? t('speedTitle') : t('speedBadge', speed);
        ui.speedBtn.classList.toggle('ml-on', speed !== 1);
        ui.devBtn.textContent = '';
        ui.devBtn.appendChild(icon('devices'));
        var devText = remote ? t('connectedTo', P.targetName || '…') : '';
        ui.devLine.textContent = devText; ui.devLine.hidden = !remote;
        ui.devBtn.setAttribute('aria-label', remote ? t('devices') + ': ' + devText : t('devices'));
        ui.devBtn.classList.toggle('ml-on', remote);
        updateExtras();
      }
      var place = queueIndex();
      if (lastItemId !== id) { lastItemId = id; markPlaying(); applySpeed(); }
      else if (place !== lastPlace) markPlaying();   // derselbe Titel an anderer Stelle
      lastPlace = place;
      if (swap) swap();
      progress();
    }

    function swapIcon(button, name, label) {
      if (button.dataset.ic === name) { button.setAttribute('aria-label', label); button.title = label; return; }
      button.dataset.ic = name;
      button.textContent = '';
      button.appendChild(icon(name));
      button.setAttribute('aria-label', label); button.title = label;
    }

    progress = timed('progress (Player)', 'musiclookapp.js', progress);
    function progress() {
      if (!P.item) return;
      var d = duration(), p = Math.min(position(), d || position());
      P.seen = { id: nid(P.item.Id), pos: p, dur: d };
      if (ui.miniFill) ui.miniFill.style.width = d ? (p / d * 100) + '%' : '0%';
      if (bar && !bar.hidden && !seekingBar) {
        ui.bSeek.value = String(d ? Math.round(p / d * 1000) : 0);
        paintRange(ui.bSeek);
        ui.bPos.textContent = fmtClock(p);
        ui.bDur.textContent = fmtClock(d);
      }
      if (full && !full.hidden) {
        if (!seeking) {
          ui.seek.value = String(d ? Math.round(p / d * 1000) : 0);
          paintRange(ui.seek);
          ui.tPos.textContent = fmtClock(p);
          ui.tDur.textContent = fmtClock(d);
        }
        var L = P.lyrics;
        if (L && L.synced && ui.lyBody && lineIndex(L, p) !== lyricIdx) fillLyricsPreview();
      }
      // Das Songtext-Panel steht am Computer in der rechten Spalte, auch wenn die Vollansicht zu ist
      if (lyPanel) { refreshLyricsPanel(); if (P.lyrics && P.lyrics.synced) paintLyricsPanel(false); }
      if (lyFull) paintLyricsFull(false);
    }

    /* ---------- Abfrage der Sitzung ---------- */
    // Autoplay: Laeuft der letzte Titel der Warteschlange, werden passende Titel (Sofortmix) angehaengt, damit die Musik nicht endet.
    var autoKey = '', autoBusy = false, autoRetryAt = 0, autoAdded = {}, lostAt = 0;
    function maybeAutoplay(s) {
      if (ML.jamState().code) return;   // in einer Jam bestimmt die gemeinsame Warteschlange, was folgt
      if (!autoplayOn() || autoBusy || !P.item || P.repeat !== 'RepeatNone' || Date.now() < autoRetryAt) return;
      var q = P.queue || [];
      if (!q.length || queueIndex() !== q.length - 1) return;
      var key = s.Id + ':' + nid(P.item.Id) + ':' + q.length;
      if (autoKey === key) return;
      autoKey = key; autoBusy = true;
      var seed = P.item.Id, have = {};
      q.forEach(function (x) { have[nid(x.Id)] = 1; });
      // Nach Hoerbuechern und Podcasts geht es nicht mit Musik weiter: die Reiter bleiben getrennt
      itemCat(seed).then(function (cat) {
        return isMusicCat(cat) ? autoNext(q.slice(-3).map(function (x) { return x.Id; }), have) : null;
      }).then(function (ids) {
        if (!ids) return;
        // Nur anhaengen, wenn sich inzwischen nichts geaendert hat (anderer Titel, andere Warteschlange, Autoplay aus).
        if (!ids.length || !autoplayOn() || !P.item || nid(P.item.Id) !== nid(seed) || (P.queue || []).length !== q.length) { ML.dlog('Autoplay: nichts angehaengt (' + ids.length + ' passende Titel)'); return; }
        return sessionCall(s, 'Playing', { playCommand: 'PlayLast', itemIds: ids.join(',') }).then(function () {
          ML.dlog('Autoplay: ' + ids.length + ' Titel angehaengt');
          sentAppend(ids);
          ids.forEach(function (id) { autoAdded[nid(id)] = 1; });
          kick();
        });
      }).then(function () { autoBusy = false; }, function () { ML.dlog('Autoplay: Anhaengen fehlgeschlagen'); autoBusy = false; autoKey = ''; autoRetryAt = Date.now() + 15000; });
    }

    // Rueckfall fuer das Ende der Wiedergabe: Hat das Anhaengen oben nicht geklappt (Sitzung nicht erreichbar, Seite war im Hintergrund,
    // Jellyfin hat den Befehl ignoriert) und der letzte Titel ist zu Ende, startet hier direkt ein neuer Mix zu den letzten Titeln.
    var stripKey = '';
    function stripAutoQueue() {
      if (P.repeat === 'RepeatNone' || !P.item || (P.session && P.session.Id === 'local') || ML.jamState().code) return;
      var q = P.queue || [];
      if (!q.some(function (x) { return autoAdded[nid(x.Id)]; })) return;
      var keep = q.filter(function (x) { return !autoAdded[nid(x.Id)]; });
      var cur = nid(P.item.Id), idx = -1;
      keep.forEach(function (x, i) { if (idx < 0 && nid(x.Id) === cur) idx = i; });
      if (idx < 0 || keep.length === q.length) return;   // laeuft selbst ein Autoplay-Titel: nichts anfassen
      var key = keep.length + ':' + cur;
      if (stripKey === key) return;
      stripKey = key;
      ML.dlog('Wiederholen an: ' + (q.length - keep.length) + ' Autoplay-Titel aus der Warteschlange genommen');
      var pos = P.pos + (P.paused ? 0 : (Date.now() - P.at) / 1000);
      playIds(keep.map(function (x) { return x.Id; }), idx, { positionTicks: Math.round(pos * 1e7), quiet: true }).then(function (ok) {
        if (ok !== false) autoAdded = {};
        if (P.paused) setTimeout(function () { command('Playing/Pause').catch(function () { /* ignorieren */ }); }, 1500);
      }, function () { stripKey = ''; });
    }
    var autoFired = '';
    function autoEnd() {
      if (ML.jamState().code) return false;
      if (!autoplayOn() || !P.item || P.repeat !== 'RepeatNone' || (P.session && P.session.Id === 'local') || Net.offline()) return false;
      var q = P.queue || [];
      if (!q.length || queueIndex() !== q.length - 1) return false;
      var key = nid(P.item.Id) + ':' + q.length;
      if (autoFired === key) return false;
      autoFired = key;
      var have = {}, seeds = q.slice(-3).map(function (x) { return x.Id; });
      q.forEach(function (x) { have[nid(x.Id)] = 1; });
      itemCat(P.item.Id).then(function (cat) {
        return isMusicCat(cat) ? autoNext(seeds, have) : null;
      }).then(function (ids) {
        if (!ids) return;   // kein Musik-Autoplay nach Hoerbuch/Podcast
        if (!ids.length || !autoplayOn()) { autoFired = ''; return; }
        return playIds(ids, 0).then(function () { kick(); });
      }).then(null, function () { setTimeout(function () { if (autoFired === key) autoFired = ''; }, 15000); });
      return true;
    }
    function nearEnd(margin) {
      var d = duration() || P.dur, p = position();
      // Nach dem Ende setzt Jellyfin das Audio-Element zurueck: dann zaehlt die zuletzt gesehene Position
      if (P.seen && P.item && P.seen.id === nid(P.item.Id)) { p = Math.max(p, P.seen.pos); d = d || P.seen.dur; }
      return d > 0 && p >= d - margin;
    }

    // Ein Titel wurde verlassen: zu Ende gehoert (bis auf die letzten 10 s oder per Lueckenspringer) oder frueh weitergeschaltet?
    function noteLeave(seen) {
      var dur = seen.dur || 0, pos = seen.pos || 0, now = Date.now();
      if (!(dur > 20) || ML.jamState().code) return;
      var cat = catMemo[seen.id];
      if (cat !== undefined && !isMusicCat(cat)) return;   // Hoerbuecher und Podcasts zaehlen nicht
      var done = pos >= dur - 10 || now - gapNextAt < 6000;
      if (!done && now - lastUserPlayAt < 8000) return;    // du hast bewusst etwas anderes gestartet: kein Ueberspringen
      Listen.note({ id: seen.id, done: done, seconds: pos, hour: new Date().getHours() });
    }
    // Luecken ueberspringen: Stille am Anfang wird uebersprungen, am Ende wird zum naechsten Titel geschaltet (Werte misst die geplante Aufgabe)
    var gapState = { id: '', lead: false, trail: false };
    // Nach dem Sprung wird geprueft, ob der naechste Titel wirklich startet; wenn nicht, genau ein zweiter Versuch.
    var gapWatch = null, GAP_WAIT = 5000, GAP_GIVEUP = 10000, GAP_LIMIT = 60000;
    function gapCancel() { gapWatch = null; }
    function gapArm(from, at) {
      if (gapWatch && gapWatch.from === from) return;   // hoechstens ein Rettungsversuch je Titel
      var ids = (P.queue || []).map(function (x) { return x.Id; }), next = at + 1 < ids.length ? at + 1 : 0;
      gapWatch = nid(ids[next]) === from ? null : { from: from, next: nid(ids[next]), ids: ids, at: next, ctx: P.ctxId || '', t: Date.now(), gen: playGen, target: P.targetId || '', triedAt: 0 };
    }
    // Spricht etwas gegen einen Eingriff? (anderes gestartet, zu lange her, Geraet gewechselt, keine Verbindung, Jam, Stopp von einem anderen Geraet)
    function gapBlocked(w) {
      return playGen !== w.gen || Date.now() - w.t > GAP_LIMIT || (P.targetId || '') !== w.target || Net.offline() || OFFPLAY.active() || !!ML.jamState().code || (ML.remoteStopAt || 0) >= w.t;
    }
    function gapDone(id) {
      var w = gapWatch; gapWatch = null;
      ML.dlog('Luecke: ' + (id === w.next ? 'naechster' : 'anderer') + ' Titel laeuft nach ' + (Date.now() - w.t) + ' ms' + (w.triedAt ? ' (zweiter Versuch erfolgreich)' : ''));
    }
    function gapRetry(w, why) {
      var a = document.querySelector('audio.mediaPlayerAudio');
      w.triedAt = Date.now();
      ML.dlog('Luecke: naechster Titel startet nicht (' + why + ', Seite sichtbar ' + (document.hidden ? 'nein' : 'ja') + ', Audio-Element ' + (a ? (a.paused ? 'pausiert' : 'spielt') + (a.error ? ', Fehler ' + a.error.code : '') + (a.currentSrc ? '' : ', ohne Quelle') : 'fehlt') + '), zweiter Versuch');
    }
    // Die Sitzung meldet keinen Titel mehr: Liste ab dem erwarteten Titel neu starten. true = die Anzeige bleibt noch stehen.
    function gapRescue() {
      var w = gapWatch;
      if (!w || gapBlocked(w)) { gapWatch = null; return false; }
      if (w.triedAt) return true;   // zweiter Versuch laeuft noch
      gapRetry(w, 'Sitzung meldet keinen Titel');
      playIds(w.ids, w.at, { ctx: w.ctx, quiet: true });
      w.gen = playGen;
      return true;
    }
    // Zeitstempel statt genauer Timer: im Hintergrund kommen Timer verspaetet.
    function gapCheck() {
      var w = gapWatch;
      if (!w) return;
      if (w.triedAt ? playGen !== w.gen : gapBlocked(w)) { gapWatch = null; return; }
      if (w.asking || Date.now() - (w.triedAt || w.t) < (w.triedAt ? GAP_GIVEUP : GAP_WAIT)) return;
      w.asking = true;
      fetchState().then(function (s) {   // frisch fragen: der letzte Stand kann im Hintergrund alt sein
        w.asking = false;
        var np = s && s.NowPlayingItem;
        if (gapWatch !== w) return;
        if (np && nid(np.Id) !== w.from) { gapDone(nid(np.Id)); return; }
        if (w.triedAt) { gapWatch = null; ML.dlog('Luecke: auch der zweite Versuch startet nicht'); return; }   // Ergebnis erst nach frischer Abfrage
        if (!np || gapBlocked(w)) return;   // ohne Titel entscheidet applySession
        if (s.PlayState && s.PlayState.IsPaused) { gapWatch = null; return; }
        gapRetry(w, 'alter Titel laeuft noch');
        command('Playing/NextTrack').then(function () { kick(); }, function () { /* Ergebnis prueft gapCheck */ });
      }, function () { w.asking = false; });
    }
    // Der naechste Titel laeuft wirklich an (auch wenn die Abfrage der Sitzung spaeter kommt): dann ist nichts mehr zu tun.
    document.addEventListener('playing', function (e) {
      var a = e.target, w = gapWatch;
      if (!w || w.target || !a || !a.matches || !a.matches('audio.mediaPlayerAudio')) return;
      var m = /\/audio\/([0-9a-f-]{32,36})\//i.exec(a.currentSrc || a.src || '');
      if (m && nid(m[1]) !== w.from) gapDone(nid(m[1]));
    }, true);
    function gapTick() {
      if (!P.item || !Gapskip.on() || isPaused() || (P.session && P.session.jam) || Net.offline() || OFFPLAY.active()) return;
      var id = nid(P.item.Id);
      if (gapState.id !== id) {
        gapState = { id: id, lead: false, trail: false };
        var q = P.queue || [], at = queueIndex(), ids = [id];
        for (var i = at + 1; i < q.length && i <= at + 3; i++) if (at >= 0) ids.push(q[i].Id);
        Gapskip.load(ids);
      }
      var g = Gapskip.get(id);
      if (g === undefined) { Gapskip.load([id]); return; }
      if (!g) return;
      var cat = catMemo[id];
      if (Cfg.get('bookNoGap')) {
        // Sprechpausen: erst handeln, wenn nachgeschaut ist, ob es ein Hoerbuch oder Podcast ist (einmal je Titel)
        if (cat === undefined && asked[id] !== 2) {
          if (!asked[id]) { asked[id] = 1; var seen = function () { asked[id] = 2; }; itemCat(id).then(seen, seen); }
          return;
        }
        if (cat !== undefined && !isMusicCat(cat)) return;
      }
      var p = position(), d = duration(), min = +Cfg.get('gapMin');
      var minLead = min > 0.5 ? min : 0.4, minTrail = min > 0.5 ? min : 0.5;
      if (!gapState.lead) {
        if (g[0] >= minLead && p < g[0] - 0.2 && p < 15) { gapState.lead = true; ML.dlog('Luecke: ' + g[0].toFixed(1) + ' s Stille am Anfang uebersprungen (' + id + ')'); seekTo(Math.max(0, g[0] - 0.05)); return; }
        if (p > 1) gapState.lead = true;
      }
      if (!gapState.trail && g[1] >= minTrail && d > g[0] + g[1] + 5 && p >= d - g[1] + 0.3 && p < d - 0.05) {
        var q2 = P.queue || [], at2 = queueIndex();
        var hasNext = at2 >= 0 && (at2 < q2.length - 1 || P.repeat === 'RepeatAll');
        if (P.repeat === 'RepeatOne' || !hasNext) return;
        gapState.trail = true; gapNextAt = Date.now();
        gapArm(id, at2);
        ML.dlog('Luecke: ' + g[1].toFixed(1) + ' s Stille am Ende uebersprungen (' + id + ')');
        command('Playing/NextTrack').then(function () { kick(); }, function () { gapState.trail = false; });
      }
    }
    ML.busy(function () { return !!gapWatch; });   // die Luecken-Rettung arbeitet auch bei verborgener Seite
    ML.onWake(function () { if (running) poll(); });
    ML.onSleep(function () { clearTimeout(pollTimer); });
    ML.every(background('Lücken überspringen', 500, function () { try { gapTick(); gapCheck(); } catch (e) { /* die Luecken sind nur eine Zugabe */ } }), 500);

    var gapSince = 0;
    applySession = timed('applySession', 'musiclookapp.js', applySession);
    function applySession(s) {
      var np = s && s.NowPlayingItem;
      P.polled = true;
      if (pv) {
        if (np && nid(np.Id) === pv.id) pv = null;
        else if (Date.now() < pv.until) return;   // Sitzung zeigt noch den alten Titel: Vorab-Anzeige bleibt
        else dropPreview();
      }
      if (np) gapSince = 0;
      else if (P.item) {
        if (nearEnd(8) && autoEnd()) return;   // letzter Titel ist zu Ende und nichts folgt
        // Beim Titelwechsel meldet der Server kurz keinen Titel. Die Ansicht bleibt dann stehen, statt die Vollansicht zu schliessen.
        if (!gapSince) gapSince = Date.now();
        if (Date.now() - gapSince < 4500) { fastUntil = Math.max(fastUntil, Date.now() + 2500); return; }
        if (gapRescue()) { gapSince = Date.now(); return; }
      }
      if (!np) {
        gapSince = 0;
        ctxSig = ''; setCtx('');
        if (P.item) { ML.dlog('Titel: Sitzung meldet nichts mehr (vorher ' + nid(P.item.Id) + ', Nr. ' + (queueIndex() + 1) + '/' + (P.queue || []).length + ', Autoplay ' + (autoplayOn() ? 'an' : 'aus') + ')'); lostAt = Date.now(); P.item = null; P.full = null; P.lyrics = undefined; lastItemId = ''; heroCoverId = ''; extrasFor = ''; markPlaying(); }
        P.queue = [];
        if (s && s.Id !== 'local' && !s.jam) lastServer = { ids: queueOf(s), title: '' };
        paint();
        return;
      }
      var changed = !P.item || P.item.__pv || nid(P.item.Id) !== nid(np.Id);
      var isLocal = s.Id === 'local';
      if (!changed && P.item && P.item.__local !== np.__local) changed = true;
      var ps = s.PlayState || {};
      if (changed) ML.dlog('Titel: ' + nid(np.Id) + ' ' + String(np.Name || '').slice(0, 30) + ' | ' + (isLocal ? 'lokal' : 'Sitzung ' + String(s.Id || '').slice(0, 6) + (s.DeviceId && s.DeviceId === thisDeviceId() ? ' (dieses Geraet)' : ' (' + String(s.DeviceName || '?').slice(0, 14) + ')')) + (ps && ps.IsPaused ? ' | pausiert' : ''));
      if (changed && P.item && !P.item.__pv && P.seen && P.seen.id === nid(P.item.Id) && P.seen.id !== nid(np.Id)) { try { noteLeave(P.seen); } catch (e) { /* Auswertung ist nur eine Zugabe */ } }
      P.session = s; P.item = np; lostAt = 0;
      if (gapWatch) {
        if (nid(np.Id) !== gapWatch.from) { if (playGen === gapWatch.gen) gapDone(nid(np.Id)); else gapCancel(); }
        else if (ps.IsPaused) gapCancel();
      }
      if (pendingPause && Date.now() < pendingPause.until) {
        if (!!ps.IsPaused === pendingPause.want) pendingPause = null; else ps = Object.assign({}, ps, { IsPaused: pendingPause.want });
      } else pendingPause = null;
      P.paused = !!ps.IsPaused;
      if (P.paused && nearEnd(1.5) && !pendingPause && !isLocal) setTimeout(autoEnd, 0);   // Wiedergabe am Ende stehengeblieben
      P.pos = (ps.PositionTicks || 0) / 1e7; P.at = Date.now();
      P.dur = (np.RunTimeTicks || 0) / 1e7;
      P.repeat = ps.RepeatMode || 'RepeatNone';
      P.shuffle = ps.PlaybackOrder === 'Shuffle';
      if (pendingShuffle && Date.now() < pendingShuffle.until && P.shuffle !== pendingShuffle.want) P.shuffle = pendingShuffle.want;
      else pendingShuffle = null;
      if (ps.VolumeLevel != null) P.volume = ps.VolumeLevel;
      P.entry = s.PlaylistItemId || '';
      var own = sentQueue(s, np);
      P.queue = own ? own.map(function (id) { return { Id: id }; }) : (s.NowPlayingQueue || []).map(function (x) { return { Id: x.Id, PlaylistItemId: x.PlaylistItemId }; });
      if (!isLocal && !s.jam) lastServer = { ids: queueOf(s), title: nid(np.Id) };
      if (P.queue.length && !P.queue.some(function (x) { return autoAdded[nid(x.Id)]; })) autoAdded = {};
      stripAutoQueue();
      if (changed) {
        P.full = null; P.lyrics = undefined; extrasFor = ''; lyricIdx = -2;
        var id = np.Id;
        P.fav = !!(np.UserData && np.UserData.IsFavorite);
        if (isLocal) P.full = np;
        else loadItem(id, 'Genres,People').then(function (it) {
          if (it && P.item && nid(P.item.Id) === nid(id)) {
            P.full = it;
            P.fav = !!(it.UserData && it.UserData.IsFavorite);
            paint();
            if (full && !full.hidden) { renderCreditsCard(); renderArtistCard(); renderAlbumCard(); }
            renderNpCards();
          }
        }, function () { /* Basisdaten genuegen */ });
      }
      paint();
      if (full && !full.hidden) { renderNextCard(); if (queuePanel) renderQueue(changed); }
      renderNpCards();
      resolveContext();
      markContext();
      openWanted();
      if (!isLocal || s.Stream) { if (!isLocal) maybeAutoplay(s); try { if (Cfg.get('resume')) Resume.note(resumeSnap()); } catch (e) { /* Weiterhoeren ist nur eine Zugabe */ } }
    }
    // Stand fuer "Weiter hoeren": Warteschlange, Titel, Position, Herkunft (siehe resume.js)
    function resumeSnap() {
      var it = P.item;
      if (!it || !ID_RE.test(nid(it.Id)) || (P.session && P.session.Id === 'local' && !P.session.Stream)) return null;
      var ids = (P.queue || []).map(function (x) { return nid(x.Id); }).filter(function (x) { return ID_RE.test(x); });
      var idx = queueIndex();
      var single = false;
      if (idx < 0 || idx >= ids.length || !ids.length) { ids = [nid(it.Id)]; idx = 0; single = true; }
      var cat = catMemo[nid(it.Id)] || '';
      if (!cat) itemCat(it.Id);   // fuer den naechsten Stand merken
      var d = null;
      try { d = ctxDisplay(it); } catch (e) { d = null; }
      var dev = P.session ? (P.session.DeviceName || P.session.Client || '') : '';
      return {
        single: single, ids: ids, i: idx, pos: position(), dur: duration(), ctx: P.ctxId || '', name: d ? d.name : '', title: it.Name || '',
        artist: (it.Artists && it.Artists[0]) || it.AlbumArtist || '', album: it.Album || '', cid: it.AlbumId || it.Id, cat: cat, paused: isPaused(), dev: dev
      };
    }

    function poll() {
      if (!running) return Promise.resolve();
      if (polling && Date.now() - pollStartedAt < 15000) return Promise.resolve();   // haengende Anfrage nach 15 s ueberholen
      polling = true; pollStartedAt = Date.now();
      var my = ++pollSeq;
      function fin() { if (my !== pollSeq) return; polling = false; lastPollAt = Date.now(); schedule(); }
      return fetchState().then(function (st) { if (my === pollSeq) applySession(st); }, function () { /* naechster Versuch */ }).then(fin, fin);
    }
    // Wird von aussen regelmaessig aufgerufen: stellt sicher, dass die Abfrage nie dauerhaft stehen bleibt.
    function heartbeat() {
      if (!running || document.hidden) return;
      var late = Date.now() - lastPollAt;
      if ((!polling && late > 20000) || (polling && Date.now() - pollStartedAt >= 15000)) poll();
    }
    function schedule() {
      clearTimeout(pollTimer);
      if (!running || ML.asleep()) return;
      var fast = Date.now() < fastUntil;
      var wait = document.hidden ? 15000 : fast ? 800 : (fullOpen ? 2500 : 4000);
      pollTimer = setTimeout(background('Player-Abfrage', wait, poll), wait);
    }
    function kick() { fastUntil = Date.now() + 8000; if (running) { clearTimeout(pollTimer); setTimeout(poll, 250); } }

    function start() {
      if (running) return;
      running = true;
      lastPollAt = Date.now();
      ensureMini();
      if (bottomBar && mini.parentNode !== bottomBar) bottomBar.insertBefore(mini, bottomBar.firstChild);
      poll();
      tickTimer = ML.every(background('Fortschrittsbalken', 500, function () { if (!document.hidden) progress(); }), 500);
      bodyCls('ml-mini-on', !!P.item);
    }
    function stop() {
      running = false;
      clearTimeout(pollTimer); ML.stopEvery(tickTimer);
      if (fullOpen) closeFull();
      bodyCls('ml-mini-on', false);
      if (bar) bar.hidden = true;
      if (np) np.hidden = true;
      if (root) root.classList.remove('ml-has-np');
    }

    /* ---------- Verbindung weg waehrend vom Server gestreamt wird ----------
       Ist der laufende Titel heruntergeladen, spielt er ohne Pause an derselben Stelle von der lokalen Datei weiter (Warteschlange:
       die heruntergeladenen Titel der Liste). Ausgeloest, sobald die Verbindung als weg gilt (Browser meldet offline, der Server antwortet
       nicht mehr oder der Offline-Modus wird eingeschaltet) und wenn das Audio-Element des Servers stockt. */
    var handingOver = false, lastProbeAt = 0;
    function handoverLocal(atSec, pausedOverride) {
      if (handingOver || !P.item || P.targetId || OFFPLAY.active() || (P.session && P.session.Id === 'local')) return false;
      if (!OFF.available() || !OFF.has(P.item.Id) || !audioEl()) return false;
      var curId = nid(P.item.Id), pos = atSec >= 0 ? atSec : position(), paused = pausedOverride != null ? !!pausedOverride : isPaused();
      var ids = (P.queue || []).map(function (x) { return nid(x.Id); });
      if (ids.indexOf(curId) < 0) ids = [curId];
      ids = ids.filter(function (id) { return id === curId || OFF.has(id); });
      var name = '';
      try { var d = ctxDisplay(P.full || P.item); name = d && d.name ? d.name : ''; } catch (e) { name = ''; }
      handingOver = true;
      ML.dlog('Uebergabe an lokale Wiedergabe: ' + curId + ' ab ' + Math.round(pos) + ' s');
      OFFPLAY.startIds(ids, ids.indexOf(curId), { name: name, ctx: P.ctxId || '', positionSec: pos, paused: paused, repeat: P.repeat }).then(function (ok) {
        handingOver = false;
        if (ok) toast(t('offHandover'));
      }, function () { handingOver = false; });
      return true;
    }
    Net.onChange(function (off) { if (off) handoverLocal(); });
    ['error', 'stalled', 'waiting'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        var a = e.target;
        if (!a || !a.classList || !a.classList.contains('mediaPlayerAudio') || !P.item || OFFPLAY.active() || !OFF.has(P.item.Id)) return;
        if (Net.offline()) { handoverLocal(); return; }
        if (Date.now() - lastProbeAt > 3000) { lastProbeAt = Date.now(); Net.probeNow(); }   // stockt der Stream, wird die Verbindung sofort geprueft
      }, true);
    });

    var fullEntry = null;
    function openFull() {
      if (!P.item && !ghostRec()) return;
      ensureFull();
      var again = fullOpen;
      fullOpen = true;
      ghostFull = !P.item; ghostFullFor = '';
      full.hidden = false;
      bodyCls('ml-full-on', true);
      if (!again) fullEntry = OV.push(closeFull);
      heroCoverId = ''; extrasFor = ''; if (ui.nextCard) ui.nextCard.__sig = '';
      ui.scroll.scrollTop = 0;
      compact = false; full.classList.remove('ml-compact');
      if (!again) ML.perf.page('full', full);
      paint();
      kick();
    }
    // Songtext offen und die Sitzung meldet beim Titelwechsel nur kurz keinen Titel (langsamer Start): Ansicht und Songtext bleiben offen,
    // der Text wird mit dem neuen Titel erneuert. Es schliesst nur der Knopf (oder nach 90 s ohne Titel, wenn wirklich nichts mehr laeuft).
    function keepLyOpen() { return !!((lyFull || lyPanel) && lostAt && Date.now() - lostAt < 90000); }
    function closeFull(fromHistory) {
      var was = fullOpen;
      fullOpen = false;
      ghostFull = false;
      closePanels(fromHistory);
      closeLyricsFull(fromHistory);
      if (full) full.hidden = true;
      bodyCls('ml-full-on', false);
      if (was && fromHistory !== true) OV.release(fullEntry);
      fullEntry = null;
    }

    // Das Audio-Element des Web-Clients meldet Pause, Titelwechsel, Lautstaerke und Spulen sofort (Ereignisse blubbern nicht, daher Capture).
    // So bleibt die Anzeige auch dann richtig, wenn Medientasten, Bluetooth oder Jellyfin selbst etwas aendern.
    ['play', 'playing', 'pause', 'ended', 'loadedmetadata', 'loadstart', 'volumechange', 'seeked'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        var a = e.target;
        if (!a || !a.classList || !a.classList.contains('mediaPlayerAudio')) return;
        if (ev === 'loadedmetadata' && speed !== 1) applySpeed();
        if (!running) return;
        if (ev === 'volumechange') {
          if (!P.targetId && isFinite(a.volume)) { P.volume = Math.min(100, Math.round(Math.pow(a.volume, 1 / 3) * 100)); paint(); }
        } else if (ev === 'seeked') progress();
        else if (ev === 'ended' || ev === 'loadstart') kick();
        else paint();
      }, true);
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && running) kick(); });
    // Jellyfins Audio-Element meldet das Ende auch dann, wenn die Seite im Hintergrund ist und die Abfrage der Sitzung ruht (Handy, Bildschirm aus)
    document.addEventListener('ended', function (e) {
      var a = e.target;
      if (running && a && a.classList && a.classList.contains('mediaPlayerAudio')) autoEnd();
    }, true);
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !fullOpen || document.querySelector('.ml-backdrop')) return;
      if (panels.length) panels[panels.length - 1].close(); else closeFull();
    });

    // Wiedergabe vom Geraet (OFFPLAY): Zustand sofort uebernehmen bzw. wieder abgeben
    function syncLocal() { if (!running) return; var s = OFFPLAY.session(); if (s) applySession(s); }
    function dropLocal() {
      if (!(P.session && P.session.Id === 'local')) return;
      P.session = null; P.item = null; P.full = null; P.lyrics = undefined; P.queue = []; P.paused = true;
      lastItemId = ''; heroCoverId = ''; extrasFor = ''; ctxSig = ''; gapSince = 0; queueNames = {};
      setCtx(''); markPlaying(); paint(); kick();
    }
    function adoptLocal() { if (P.targetId) setTarget(null, ''); autoOff = true; }

    /* ---------- Diagnose (Zeilen fuer die Diagnose-Ansicht des Kerns) ---------- */
    function diagLines() {
      var L = [];
      try {
        var a = document.querySelector('audio.mediaPlayerAudio');
        L.push('Player: laeuft=' + running + ' | Titel=' + (P.item ? String(P.item.Name || '').slice(0, 40) : '-') + ' | pausiert=' + isPaused() + ' | Ziel=' + (P.targetId ? (P.targetName + (P.auto ? ' (automatisch)' : '')) : 'dieses Geraet') + ' | lokale Datei=' + OFFPLAY.active() + ' | Warteschlange=' + (P.queue || []).length);
        L.push('Audio-Element: ' + (a ? ((a.paused ? 'pausiert' : 'spielt') + ', Fehlercode ' + (a.error ? a.error.code : '-') + ', networkState ' + a.networkState + ', readyState ' + a.readyState) : 'fehlt'));
        L.push('Netz: offline=' + Net.offline() + ' erzwungen=' + Net.forced() + ' | Wiedergabe-Sitzung bekannt=' + !!P.session + (P.session ? ' (Fernsteuerung ' + P.session.SupportsRemoteControl + ')' : ''));
      } catch (e) { L.push('Player: Fehler ' + e); }
      return L;
    }
    /* Der Web-Client kann beim Stoppen der eigenen Wiedergabe (Geraetewechsel) von sich aus die Seite wechseln (z. B. zurueck in die Bibliothek).
       Waehrend des Wechsels und kurz danach wird deshalb die Seite gehalten: springt die Adresse weg, geht es zur vorigen Ansicht zurueck. */
    function guardRoute() {
      var keep = location.hash, until = Date.now() + 120000, grace = 0, off = null;
      function onHash() {
        var now = location.hash;
        if (now === keep) return;
        if (grace && Date.now() > grace) { stop(); return; }
        stop();
        ML.dlog('Routen-Wächter: Sprung von ' + keep.slice(0, 60) + ' nach ' + now.slice(0, 60) + ' rückgängig');
        try { location.replace(location.href.split('#')[0] + keep); } catch (e) { /* bleibt */ }
      }
      function stop() { window.removeEventListener('hashchange', onHash); if (off) clearTimeout(off); }
      window.addEventListener('hashchange', onHash);
      off = setTimeout(stop, until - Date.now());
      return { end: function (ms) { grace = Date.now() + (ms || 3000); clearTimeout(off); off = setTimeout(stop, ms || 3000); } };
    }
    // Prueft nach dem Start, ob der Titel wirklich laeuft (Sitzung meldet ihn oder das Audio-Element spielt ihn); sonst Hinweis statt stummem Nichts.
    function verifyStarted(itemId, ms) {
      return new Promise(function (resolve) {
        var until = Date.now() + (ms || 10000);
        (function look() {
          var a = document.querySelector('audio.mediaPlayerAudio');
          var np = P.session && P.session.NowPlayingItem;
          if (OFFPLAY.active() || (P.item && !P.item.__pv && nid(P.item.Id) === nid(itemId)) || (np && nid(np.Id) === nid(itemId)) || (a && !a.paused && nid(a.currentSrc || a.src || '').indexOf(nid(itemId)) >= 0)) { resolve(true); return; }
          if (Date.now() > until) { resolve(false); return; }
          setTimeout(look, 600);
        })();
      });
    }
    // Angetippter Titel: wird sofort angezeigt, die Sitzung bestaetigt ihn erst 3-5 s spaeter (bis dahin bleibt die Anzeige stehen).
    // Antippen von Jellyfins eigener Leiste: sobald die Ansicht laeuft und ein Titel bekannt ist, oeffnet sich der Player (Handy: Vollansicht, Computer: rechte Spalte)
    var wantOpenUntil = 0;
    function wantOpen() { wantOpenUntil = Date.now() + 10000; }
    function openWanted() {
      if (!wantOpenUntil || !P.item || P.item.__pv) return;
      var ok = Date.now() < wantOpenUntil;
      wantOpenUntil = 0;
      if (!ok) return;
      if (isWide() && npRoom()) { if (npHidden) setNpHidden(false); } else openFull();
    }
    var pv = null;
    function preview(track) {
      if (!track || !ID_RE.test(nid(track.Id)) || Net.offline() || P.targetId) return;
      if (P.item && nid(P.item.Id) === nid(track.Id)) return;
      pv = { id: nid(track.Id), until: Date.now() + 30000 };
      P.item = Object.assign({}, track, { __pv: true });
      P.full = null; P.paused = false; P.pos = 0; P.at = Date.now(); P.dur = (track.RunTimeTicks || 0) / 1e7; P.queue = [];
      paint(); markPlaying();
    }
    function dropPreview() {
      if (!pv) return;
      pv = null;
      if (P.item && P.item.__pv) { P.item = null; P.full = null; paint(); markPlaying(); }
    }
    return {
      preview: preview, dropPreview: dropPreview, wantOpen: wantOpen,
      syncLocal: syncLocal, dropLocal: dropLocal, adoptLocal: adoptLocal,
      start: start, stop: stop, kick: kick, heartbeat: heartbeat, releaseAuto: releaseAuto, finishRelease: finishRelease, toggle: toggle, diag: diagLines, verifyStarted: verifyStarted,
      contextId: function (forMark) {
        if (forMark && !P.item && !P.ctxId) { var g = ghostRec(); if (g && g.ctx) return nid(g.ctx); }
        return P.ctxId;
      }, isPlayingNow: function () { return !!P.item && !isPaused(); }, isRunning: function () { return running; }, expectAt: expectAt, playingAt: playingAt, hasUi: function () { return !!P.item; }, currentId: currentId, shuffleOn: function () { return !!P.shuffle; }, prefsChanged: prefsChanged, commandId: commandId, setShuffle: setShuffle, expectShuffle: expectShuffle, refreshFavorite: refreshFavorite,
      open: openFull, close: closeFull, isOpen: function () { return fullOpen; },
      targetId: function () { return P.targetId; }, sessionNow: fetchState, openDevices: openDevices,
      remaining: remaining, fade: fade, pauseNow: pauseNow, gapCancel: gapCancel,
      mount: function () {
        ensureMini();
        if (bottomBar && mini.parentNode !== bottomBar) bottomBar.insertBefore(mini, bottomBar.firstChild);
        if (root && isWide()) {
          ensureNp(); ensureBar();
          if (np.parentNode !== root) root.appendChild(np);
          if (bar.parentNode !== root) root.appendChild(bar);
        }
      },
      repaint: paint
    };
  })();
  /* ---------- Rahmen: Overlay, Navigation, Layout ---------- */
  function ensureRoot() {
    if (root) return;
    root = el('div', 'ml-app');
    root.id = 'ml-app';
    root.hidden = true;
    scroller = el('div', 'ml-app-scroll');
    content = el('div', 'ml-app-content');
    scroller.appendChild(content);
    root.appendChild(scroller);

    bottomBar = el('div', 'ml-bottom');
    nav = el('nav', 'ml-nav');
    nav.setAttribute('aria-label', 'Music Look');
    [['home', 'home', 'tabHome'], ['search', 'search', 'tabSearch'], ['library', 'library', 'tabLibrary']].forEach(function (d) {
      var b = btn('ml-nav-btn');
      b.dataset.tab = d[0];
      b.appendChild(icon(d[1]));
      b.appendChild(el('span', 'ml-nav-label', t(d[2])));
      b.addEventListener('click', function () { selectTab(d[0]); });
      nav.appendChild(b);
    });
    bottomBar.appendChild(nav);
    root.appendChild(bottomBar);
    Resume.init();
    document.body.appendChild(root);
    if (isWide()) { ensureSide(); root.insertBefore(side, scroller); mountDtop(); }
    Player.mount();
    OFFV.paintPill();
    window.addEventListener('resize', layout);
    window.addEventListener('orientationchange', function () { setTimeout(layout, 250); });
    if (wideMq) {
      if (wideMq.addEventListener) wideMq.addEventListener('change', modeChanged);
      else if (wideMq.addListener) wideMq.addListener(modeChanged);
    }
  }

  /* ---------- Computer-Ansicht: Seitenleiste mit Bibliothek ---------- */
  var side = null, sideList = null, sideTok = 0, sideCtl = null;
  function ensureSide() {
    if (side) return side;
    side = el('aside', 'ml-side');
    side.setAttribute('aria-label', 'Music Look');
    var navBox = el('div', 'ml-side-nav');
    [['home', 'home', 'tabHome'], ['search', 'search', 'tabSearch']].forEach(function (d) {
      var b = btn('ml-side-navbtn');
      b.dataset.tab = d[0];
      b.appendChild(icon(d[1]));
      b.appendChild(el('span', null, t(d[2])));
      b.addEventListener('click', function () { selectTab(d[0]); });
      navBox.appendChild(b);
    });
    // Zurueck zur normalen Jellyfin-Oberflaeche (Startseite mit allen Bibliotheken: Filme, Serien ...)
    var jf = btn('ml-side-navbtn ml-side-jellyfin');
    jf.dataset.tab = 'jellyfin';
    jf.title = t('allLibsHint');
    jf.setAttribute('aria-label', t('allLibs') + ' – ' + t('allLibsHint'));
    jf.appendChild(icon('apps'));
    jf.appendChild(el('span', null, t('allLibs')));
    jf.addEventListener('click', function () { goJellyfin('#/home'); });
    navBox.appendChild(jf);
    var libBox = el('div', 'ml-side-lib');
    var head = el('div', 'ml-side-libhead');
    head.appendChild(icon('library'));
    head.appendChild(el('span', 'ml-side-libtitle', t('yourLib')));
    var mk = btn('ml-side-create ml-side-add');
    mk.title = t('mNewPlaylist');
    mk.setAttribute('aria-label', t('mNewPlaylist'));
    mk.appendChild(icon('add'));
    mk.appendChild(el('span', null, t('createPlaylist')));
    mk.addEventListener('click', openCreatePlaylist);
    head.appendChild(mk);
    libBox.appendChild(head);
    libBox.appendChild(chipRow([
      { key: 'playlists', label: t('libPlaylists') }, { key: 'albums', label: t('libAlbums') }, { key: 'artists', label: t('libArtists') }
    ], state.libSeg, function (k) { state.libSeg = k; sideCtl.refresh(); fillSide(); }, 'ml-side-chips'));
    sideCtl = LibCtl.controls(function () { return state.libSeg; }, function () { fillSide(); });
    libBox.appendChild(sideCtl);
    sideList = el('div', 'ml-side-list');
    libBox.appendChild(sideList);
    add(side, navBox, libBox);
    return side;
  }
  /* Kopfleiste wie bei Spotify am Computer: Home-Knopf und mittiges Suchfeld ueber der ganzen Breite */
  var dtop = null, dtopInput = null;
  function ensureDtop() {
    if (dtop) return dtop;
    dtop = el('div', 'ml-dtop');
    var home = btn('ml-dtop-home');
    home.setAttribute('aria-label', t('tabHome')); home.title = t('tabHome');
    home.appendChild(icon('home'));
    home.addEventListener('click', function () { selectTab('home'); });
    var box = el('div', 'ml-dtop-search');
    box.appendChild(icon('search'));
    dtopInput = el('input', 'ml-dtop-input');
    dtopInput.type = 'search'; dtopInput.placeholder = t('searchPh'); dtopInput.setAttribute('autocomplete', 'off');
    dtopInput.setAttribute('aria-label', t('tabSearch'));
    function toSearch() {
      searchTerm = dtopInput.value;
      var r = latestRoute || {};
      var onSearch = r.kind === 'library' && !(r.params && r.params.mlview) && state.tab === 'search';
      if (!onSearch) { selectTab('search'); return; }
      var big = content && content.querySelector('.ml-search-big');
      if (big && big.value !== dtopInput.value) { big.value = dtopInput.value; big.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    dtopInput.addEventListener('focus', function () { var r = latestRoute || {}; if (!(r.kind === 'library' && !(r.params && r.params.mlview) && state.tab === 'search')) toSearch(); });
    dtopInput.addEventListener('input', toSearch);
    dtopInput.addEventListener('keydown', function (e) { if (e.key === 'Escape') { dtopInput.value = ''; toSearch(); dtopInput.blur(); } });
    box.appendChild(dtopInput);
    // rechts oben: Zahnrad (Einstellungen und Menue) und nur das Benutzerbild (Jellyfin-Konto), ohne Namen
    var right = el('div', 'ml-dtop-right');
    var gear = btn('ml-gear');
    gear.setAttribute('aria-label', t('settingsLbl')); gear.title = t('settingsLbl');
    gear.appendChild(icon('settings'));
    gear.addEventListener('click', openAppMenu);
    var me = profileButton(openAccountMenu, t('accountLbl'));
    me.classList.add('ml-dtop-me'); me.title = t('accountLbl');
    add(right, gear, me);
    add(dtop, home, box, right);
    return dtop;
  }
  function mountDtop() {
    if (!isWide() || !root) return;
    ensureDtop();
    if (dtop.parentNode !== root) root.insertBefore(dtop, root.firstChild);
  }
  function syncDtop() {
    if (!dtopInput) return;
    var r = latestRoute || {};
    var onSearch = r.kind === 'library' && !(r.params && r.params.mlview) && state.tab === 'search';
    if (!onSearch && dtopInput.value && document.activeElement !== dtopInput) dtopInput.value = '';
    else if (onSearch && document.activeElement !== dtopInput && dtopInput.value !== searchTerm) dtopInput.value = searchTerm;
    if (dtop) ML.qsa('.ml-dtop-home', dtop).forEach(function (b) { b.classList.toggle('ml-on', r.kind === 'library' && !(r.params && r.params.mlview) && state.tab === 'home'); });
  }
  var sideTimer = null;
  // Aendert sich die Reihenfolge "Zuletzt" (etwas geoeffnet oder abgespielt), wird die Bibliothek links kurz darauf neu aufgebaut.
  Recent.onChange = function () { if (state.libSort === 'recent') { sideDirty = true; scheduleSide(); } };
  LibOrder.onChange = function (origin) { if (origin !== sideList) { sideDirty = true; scheduleSide(); } };
  // Nach Aenderungen (Playlist angelegt, Titel hinzugefuegt ...) die Seitenleiste kurz darauf auffrischen.
  function scheduleSide() {
    clearTimeout(sideTimer);
    sideTimer = setTimeout(function () { if (side && isWide() && root && !root.hidden) fillSide(); }, 700);
  }
  fillSide = timed('fillSide', 'musiclookapp.js', fillSide);
  function fillSide() {
    if (!side) return;
    var tok = ++sideTok;
    sideDirty = false;
    buildLibList(sideList, function () { return tok === sideTok && root && !root.hidden; }, fillSide);
  }
  // Markiert in der Seitenleiste, was gerade geoeffnet ist.
  function markSide() {
    if (!side) return;
    var r = latestRoute || {}, cur = '';
    if (r.kind === 'details') cur = nid(r.id);
    else if (r.kind === 'library' && r.params && r.params.mlview === 'liked') cur = 'liked';
    ML.qsa('.ml-list-row', sideList).forEach(function (row) { row.classList.toggle('ml-active', !!cur && row.dataset.id === cur); });
    markContext();
    syncDtop();
    ML.qsa('.ml-side-navbtn', side).forEach(function (b) {
      var on = r.kind === 'library' && !(r.params && r.params.mlview) && b.dataset.tab === state.tab;
      b.classList.toggle('ml-on', on);
    });
  }
  // Wechsel zwischen Handy- und Computer-Ansicht (Fenstergroesse).
  function modeChanged() {
    if (!root) return;
    if (isWide()) { ensureSide(); if (side.parentNode !== root) root.insertBefore(side, scroller); mountDtop(); sideDirty = true; if (state.tab === 'library') state.tab = 'home'; }
    layout();
    Player.mount();
    Player.repaint();
    Resume.init();
    if (!root.hidden) {
      if (isWide() && !side.parentNode) root.insertBefore(side, scroller);
      if (isWide()) fillSide();
      state.key = '';
      try { onRoute(ML.route()); } catch (e) { /* naechster Seitenwechsel */ }
    }
  }

  // Die Kopfzeile von Jellyfin aendert ihre Hoehe (z. B. wenn die Bibliotheksleiste erscheint oder verschwindet);
  // das Overlay folgt ihr, damit nichts ueberlappt.
  var headerWatch = { node: null, ro: null };
  function watchHeader(node) {
    if (headerWatch.node === node) return;
    if (headerWatch.ro) { headerWatch.ro.disconnect(); headerWatch.ro = null; }
    headerWatch.node = node;
    if (node && window.ResizeObserver) {
      headerWatch.ro = new ResizeObserver(background('Kopfzeilen-Beobachter', 0, function () { layout(); }));
      headerWatch.ro.observe(node);
    }
  }

  function updateNav() {
    if (!nav) return;
    var r = latestRoute || {};
    var onTab = r.kind === 'library' && !(r.params && r.params.mlview);
    ML.qsa('.ml-nav-btn', nav).forEach(function (b) {
      var on = onTab && b.dataset.tab === state.tab;
      b.classList.toggle('ml-on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    markSide();
  }

  function selectTab(tab) {
    if (tab === 'library' && isWide()) tab = 'home';
    state.tab = tab;
    var r = latestRoute || {};
    var plain = r.kind === 'library' && !(r.params && r.params.mlview);
    if (plain) { renderTab(); updateNav(); restoreScroll(state.key); }
    else ensureLibrary().then(function () { go(homeHash()); });
  }

  function renderTab() {
    rememberScroll();
    state.key = 'tab|' + state.tab;
    state.view++;
    ML.perf.page(state.tab === 'home' ? 'start' : state.tab, content);
    renderTabInto(state.view);
  }

  function rememberScroll() { if (state.key && scroller) scrollMem[state.key] = scroller.scrollTop; }
  function restoreScroll(key) {
    var y = scrollMem[key] || 0;
    if (!y) { scroller.scrollTop = 0; return; }
    [0, 150, 500, 1200].forEach(function (ms) {
      setTimeout(function () { if (state.key === key && scroller.scrollTop !== y) scroller.scrollTop = y; }, ms);
    });
  }

  function showApp() {
    ensureRoot();
    root.hidden = false;
    ML.uncloak();
    bodyCls('ml-app-on', true);
    layout();
    if (isWide()) { ensureSide(); if (side.parentNode !== root) root.insertBefore(side, scroller); mountDtop(); Player.mount(); if (sideDirty) fillSide(); Player.repaint(); }
    Player.start();
    toggleClassicFab(false);
    applyPrefs();
    Cfg.load();
  }
  function hideApp() {
    ML.uncloak();
    if (!root) return;
    document.documentElement.style.fontSize = '';
    rememberScroll();
    root.hidden = true;
    state.key = '';
    state.trail = [];
    state.view++;
    bodyCls('ml-app-on', false);
    bodyCls('ml-app-wide', false);
    Player.stop();
    OFFPLAY.stop();   // ohne Oberflaeche gibt es keine Bedienung: Wiedergabe vom Geraet endet mit dem Verlassen der Musik-Ansicht
  }
  // Notausgang: blendet die Ansicht hart aus und stellt die Jellyfin-Seite wieder her (falls der normale Seitenwechsel haengt).
  function forceLeave() {
    try { hideApp(); } catch (e) { /* weiter */ }
    toggleClassicFab(false);
    if (root) root.hidden = true;
    bodyCls('ml-app-on', false); bodyCls('ml-app-wide', false); bodyCls('ml-mini-on', false); bodyCls('ml-full-on', false);
    ML.uncloak();
    if (ML.forceMusic) ML.forceMusic(false);
    try { ML.refresh(); } catch (e) { /* ignorieren */ }
  }

  layout = timed('layout', 'musiclookapp.js', layout);
  function layout() {
    if (!root || root.hidden) return;
    var top = 0, left = 0, tallest = null;
    var headers = document.querySelectorAll('.skinHeader, header.MuiAppBar-root, .MuiAppBar-root');
    for (var i = 0; i < headers.length; i++) {
      var r = headers[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.top <= 1 && r.bottom > top && r.bottom < 200) { top = r.bottom; tallest = headers[i]; }
    }
    if (tallest) watchHeader(tallest);
    var drawer = document.querySelector('.MuiDrawer-docked, .mainDrawer-docked');
    if (drawer) {
      var d = drawer.getBoundingClientRect();
      if (d.width > 0 && d.left <= 1 && d.right < window.innerWidth * 0.6) left = d.right;
    }
    // Am Computer ersetzt die Ansicht die ganze Seite (Seitenleiste, Inhalt, Player-Leiste); die Jellyfin-Kopfzeile bleibt darunter.
    var wide = isWide();
    root.classList.toggle('ml-wide', wide);
    bodyCls('ml-app-wide', wide);
    if (wide) { top = 0; left = 0; }
    root.style.setProperty('--ml-top', Math.round(top) + 'px');
    root.style.setProperty('--ml-left', Math.round(left) + 'px');
  }

  function toggleClassicFab(show) {
    if (!classicFab) {
      classicFab = btn('ml-classic-fab', t('backToSpotify'));
      classicFab.hidden = true;
      classicFab.addEventListener('click', function () { setClassic(false); });
      document.body.appendChild(classicFab);
    }
    classicFab.hidden = !show;
  }

  function setClassic(on) {
    state.classic = on;
    try { if (on) window.sessionStorage.setItem('ml.classic', '1'); else window.sessionStorage.removeItem('ml.classic'); } catch (e) { /* nur fuer diese Sitzung merken */ }
    state.key = '';
    onRoute(ML.route());
  }

  // Merkt die besuchten Ansichten, damit der Zurueck-Pfeil nur dann den Verlauf nutzt, wenn davor wirklich eine Ansicht der App lag.
  // Hoerbuch-/Podcast-Bibliotheken (laut Namen) sind keine "Musik"-Bibliothek fuer Start, Suche und Bibliothek.
  function isMediaLib(id) {
    var all = (libCache && libCache.all) || [];
    for (var i = 0; i < all.length; i++) if (nid(all[i].id) === nid(id)) return all[i].cat === 'audiobooks' || all[i].cat === 'podcasts';
    return false;
  }
  function noteTrail(key) {
    var tr = state.trail;
    if (tr.length >= 2 && tr[tr.length - 2] === key) tr.pop();
    else if (tr[tr.length - 1] !== key) tr.push(key);
    if (tr.length > 40) tr.shift();
  }

  function onRoute(route) {
    latestRoute = route;
    if (route && route.kind !== 'none' && !Net.offline()) loadMe();   // Rechte fuer Bearbeiten/Loeschen frueh kennen (Menues lesen sie ohne Warten)
    ML.whenConfig(function (cfg) {
      if (latestRoute !== route) return;   // inzwischen weitergewechselt
      shownAt = Date.now();
      // Fuer Bibliotheksseiten zuerst die Bibliotheken kennen, damit Hoerbuch-/Podcast-Bibliotheken richtig erkannt werden.
      if (route.kind === 'library' && route.id && !libCache.list) {
        var again = function () { if (latestRoute === route) show(cfg, route); };
        loadLibraries().then(again, again);
        return;
      }
      show(cfg, route);
    });
  }

  // Notbremse: ein Absturz beim Aufbau wird einmal wiederholt, beim zweiten Mal gilt die klassische Ansicht.
  var crashes = 0, shownAt = 0;
  function show(cfg, route) {
    try { applyRoute(cfg, route); } catch (e) { crashed(e); }
  }
  function crashed(e) {
    ML.dlog('Ansicht abgestuerzt: ' + (e && e.message));
    if (window.console) console.error('Music Look', e);
    state.key = '';
    if (++crashes >= 2) { crashes = 0; ML.classicFallback('zweimal abgestuerzt'); return; }
    setTimeout(function () { if (latestRoute && !state.classic) onRoute(latestRoute); }, 300);
  }
  // Programmfehler beim Nachladen einer gerade geoeffneten Ansicht zaehlen mit
  window.addEventListener('unhandledrejection', function (ev) {
    var e = ev && ev.reason;
    if ((e instanceof TypeError || e instanceof ReferenceError) && /MusicLook\/app\.js/.test(String(e.stack)) && root && !root.hidden && Date.now() - shownAt < ML.limits.start) crashed(e);
  });
  function healthy() {
    var r = ML.route(), cfg = ML.config();
    if (!r || r.kind === 'none' || state.classic || (cfg && cfg.spotifyHome === false)) return true;
    if (r.kind === 'details' && !(r.item && /^(Playlist|MusicAlbum|MusicArtist)$/.test(r.item.Type))) return true;
    return !!(root && !root.hidden && content && content.firstChild);
  }

  function mediaCategoryOf(id) {
    var all = (libCache && libCache.all) || [];
    for (var i = 0; i < all.length; i++) if (nid(all[i].id) === nid(id)) return all[i].cat === 'audiobooks' || all[i].cat === 'podcasts' ? all[i].cat : '';
    return '';
  }

  var startApplied = false;
  function applyRoute(cfg, route) {
    {
      var spotify = cfg.spotifyHome !== false;
      var isLib = route.kind === 'library';
      var isDetail = route.kind === 'details' && route.item && (route.item.Type === 'Playlist' || route.item.Type === 'MusicAlbum' || route.item.Type === 'MusicArtist');
      if (isDetail && !ML.perf.testing) Recent.note(route.item.Id);   // Grundlage fuer die Sortierung "Zuletzt" in der Bibliothek
      if (!spotify || (!isLib && !isDetail)) { hideApp(); toggleClassicFab(false); return; }
      if (state.classic) { hideApp(); toggleClassicFab(true); return; }

      var folderId = isLib && route.params && route.params.mlview === 'folder' && ID_RE.test(route.params.mlid || '') ? route.params.mlid : null;
      var dlView = isLib && route.params && route.params.mlview === 'downloads';
      var mixKind = isLib && route.params && route.params.mlview === 'mix' && /^(mix|radio|mixtape|smart|genre)$/.test(route.params.mlkind || '') && ID_RE.test(route.params.mlid || '') ? route.params.mlkind : null;
      var auxView = isLib && route.params && /^(genres|smarts|stats|shelf|settings)$/.test(route.params.mlview || '') ? route.params.mlview : null;
      if (isLib && route.id && !isMediaLib(route.id)) state.libraryId = route.id;
      if (!startApplied) { startApplied = true; var sv = Cfg.get('startView'); if (!(isWide() && sv === 'library')) state.tab = sv; }
      var key;
      if (isLib) key = folderId ? 'folder|' + folderId : dlView ? 'downloads' : auxView ? 'aux|' + auxView + (auxView === 'shelf' ? '|' + (route.params.mlk || '') : '') : mixKind ? 'mix|' + mixKind + '|' + nid(route.params.mlid) : route.params && route.params.mlview === 'liked' ? 'liked' : 'tab|' + state.tab;
      else key = 'detail|' + route.id;
      if (isWide() && state.tab === 'library') state.tab = 'home';
      var mcat = isLib && route.id && !folderId && !mixKind && !dlView && !(route.params && route.params.mlview) ? mediaCategoryOf(route.id) : '';
      if (mcat && state.autoChip !== route.id) { state.autoChip = route.id; state.chip = mcat; state.tab = 'home'; key = 'tab|home'; }
      if (isDetail && route.params && route.params.mltrack && ID_RE.test(route.params.mltrack)) state.focusTrack = route.params.mltrack;
      var wasShown = root && !root.hidden;
      showApp();
      if (wasShown && state.key === key) { state.focusTrack = ''; updateNav(); return; }
      rememberScroll();
      setPalette(root, null);
      noteTrail(key);
      state.key = key;
      state.view++;
      var seq = state.view;
      ML.perf.page(isDetail ? ({ Playlist: 'playlist', MusicArtist: 'artist', MusicAlbum: 'album' })[route.item.Type]
        : key.indexOf('tab|') === 0 ? (state.tab === 'home' ? 'start' : state.tab) : 'other', content);
      if (folderId) showFolderDetail(content, seq, folderId, route.id);
      else if (dlView) showDownloadsPage(content, seq);
      else if (auxView) showAuxView(content, seq, auxView, route.params.mlk);
      else if (mixKind) showMixDetail(content, seq, mixKind, route.params.mlid, parseInt(route.params.mln, 10) || 0, route.params.mlt || '');
      else if (key === 'liked') showLikedDetail(content, seq);
      else if (isDetail) {
        if (!state.libraryId) ensureLibrary();
        if (route.item.Type === 'Playlist') showPlaylistDetail(content, seq, route.id);
        else if (route.item.Type === 'MusicArtist') showArtistDetail(content, seq, route.id);
        else showAlbumDetail(content, seq, route.id);
      } else {
        if (isLib && !state.libraryId) ensureLibrary();
        renderTabInto(seq);
      }
      restoreScroll(key);
      updateNav();
    }
  }

  function renderTabInto(seq) {
    if (state.tab === 'home') renderHome(content, seq);
    else if (state.tab === 'search') renderSearch(content, seq);
    else renderLibrary(content, seq);
  }

  // Selbstheilung: Wird regelmaessig und nach Ereignissen (Geraetewechsel, Rueckkehr in den Tab ...) aufgerufen.
  // Ist die aktuelle Seite eine Musik-Seite, muss die App sichtbar sein, Inhalt haben und der Player laufen; sonst wird sie neu aufgebaut.
  function ensureHealthy() {
    try {
      var r = ML.route();
      if (!r || r.kind === 'none') return false;
      if (!root) { onRoute(r); return true; }
      if (!document.body.contains(root)) document.body.appendChild(root);
      var cfg = ML.config();
      if (cfg && cfg.spotifyHome === false) return false;
      if (state.classic) return false;
      var broken = root.hidden || !document.body.classList.contains('ml-app-on') || !content || !content.firstChild;
      if (broken) { state.key = ''; onRoute(r); return true; }
      if (!Player.isRunning()) Player.start();
      Player.heartbeat();
      layout();
      Player.mount();
      Player.repaint();
    } catch (e) { crashed(e); }
    return false;
  }

  // Fokusrahmen nur bei Bedienung mit der Tastatur zeigen (Tab), nie nach einem Klick oder Tipp.
  document.addEventListener('keydown', function (e) { if (e.key === 'Tab') document.body.classList.add('ml-kbd'); }, true);
  ['pointerdown', 'mousedown', 'touchstart'].forEach(function (ev) {
    document.addEventListener(ev, function () { document.body.classList.remove('ml-kbd'); }, true);
  });

  // Fuer den Testlauf der Leistungsansicht (musiclookperf.js): nur ansehen - nichts abspielen, nichts speichern
  function perfTargets() {
    return ensureLibrary().then(function () {
      var none = function () { return []; };
      return Promise.all([
        itemsOf({ IncludeItemTypes: 'Playlist', Recursive: true, MediaTypes: 'Audio', Fields: 'ChildCount' }).then(null, none),
        itemsOf({ IncludeItemTypes: 'MusicAlbum', Recursive: true, SortBy: 'SortName', Limit: 1 }).then(null, none)
      ]);
    }).then(function (r) {
      var pl = r[0].slice().sort(function (a, b) { return (b.ChildCount || 0) - (a.ChildCount || 0); })[0];
      var al = r[1][0], ar = al && al.AlbumArtists && al.AlbumArtists[0];
      var steps = [{ type: 'start', tab: 'home' }];
      if (!isWide()) steps.push({ type: 'library', tab: 'library' });   // am Computer ist die Bibliothek die Seitenleiste
      if (pl) steps.push({ type: 'playlist', id: pl.Id });
      if (al) steps.push({ type: 'album', id: al.Id });
      if (ar) steps.push({ type: 'artist', id: ar.Id });
      steps.push({ type: 'search', tab: 'search' });
      return steps;
    });
  }
  function perfOpen(step) {
    OV.closeAll(function () {
      state.key = '';
      if (step.tab) { selectTab(step.tab); return; }
      var hash = '#/details?id=' + step.id + (serverId() ? '&serverId=' + serverId() : '');
      if (location.hash === hash && latestRoute) onRoute(latestRoute); else location.hash = hash;
    });
  }

  ML.app = {
    route: onRoute, perfTargets: perfTargets, perfOpen: perfOpen, sheet: makeSheet, menu: openPerf,
    importTools: { sheet: makeSheet, confirm: confirmSheet, icon: icon, sp: SPCore, headers: authHeaders, lang: function () { return LANG; } },
    diagExtra: function () { var L = []; try { L = Player.diag(); } catch (e) { L = ['Player: Fehler ' + e]; } try { var g = Resume.get(); L.push('Protokoll: Aufzeichnen=' + Plog.isOn() + ' ausstehend=' + Plog.pending() + ' | Weiter hoeren: ' + (g ? 'Nr. ' + (g.i + 1) + ' Fehler ' + (g.fails || 0) : 'leer')); } catch (e2) { /* Zugabe */ } return L; },
    ensure: ensureHealthy, healthy: healthy, classic: setClassic, prefs: function () { if (root && !root.hidden) applyPrefs(); },
    playstate: function (d) { OFFPLAY.remote(d); },
    jamLink: function (code) { return shareBase() + '#/home?mljam=' + code; },
    qrSvg: function (url) { return QR.svg(url, { level: 'L' }); },
    layout: layout,
    forceLeave: forceLeave,
    store: Store, resume: Resume, plog: Plog, openLog: openLog, sleep: Sleep, smart: Smart, genres: Genres, stats: Stats, resumeSave: function () { try { Resume.flush(); } catch (e) { /* ignorieren */ } }, eq: EQ, off: OFF, offdb: MLOff, offplay: OFFPLAY, net: Net, taste: Taste,
    addToPlaylist: function (ids) { addToPlaylist(ids); },
    cats: { itemCat: function (id) { return itemCat(id); }, onlyMusic: function (items) { return onlyMusic(items); }, loadSongMix: function (id, n) { return loadSongMix(id, n); }, songRadio: function (tr) { return songRadio(tr); } },
    spAuto: function () { spAutoStarted = false; spAutoRun(); }
  };

  // Ohne Server lassen sich heruntergeladene Playlists und Alben trotzdem oeffnen: der Kern fragt hier nach, was die ID ist.
  ML.offlineItem = function (id) {
    var k = nid(id), c = OFF.coll('pl:' + k);
    if (c) return { Id: k, Type: 'Playlist', MediaType: 'Audio', Name: c.name };
    c = OFF.coll('al:' + k);
    if (c) return { Id: k, Type: 'MusicAlbum', Name: c.name };
    return null;
  };
  // Jellyfins eigene Player-Leiste (Startseite, Filme ...): Tippen darauf oeffnet Music Look statt der alten Wiedergabeseite (#/queue).
  // Die Knoepfe der Leiste (Play, Weiter ...) und Links darin bleiben unveraendert bei Jellyfin.
  document.addEventListener('click', function (e) {
    var t0 = e.target;
    if (!t0 || !t0.closest || !t0.closest('.nowPlayingBar') || t0.closest('button, input, a')) return;
    var cfg = ML.config();
    if (cfg && cfg.spotifyHome === false) return;
    e.stopPropagation(); e.preventDefault();
    Player.wantOpen();
    ensureLibrary().then(function () { go(homeHash()); }, function () { go('#/music'); });
  }, true);
  Net.start();

  // Der Kern hat die Seite evtl. schon gemeldet, bevor dieses Script geladen war.
  // Stil-Index fuer Mixe im Hintergrund vorbereiten, damit die erste Startseite nicht darauf wartet.
  setTimeout(function () { try { spAutoRun(); } catch (e) { /* ohne Automatik */ } }, 9000);
  setTimeout(function () { try { if (!Net.offline()) Taste.load().then(null, function () { /* Rueckfall: Sofortmix */ }); } catch (e) { /* ohne Index */ } }, 3500);
  try {
    var first = ML.route();
    if (first && first.kind && first.kind !== 'none') onRoute(first);
  } catch (e) { if (window.console) console.error('Music Look app start', e); }
})();
