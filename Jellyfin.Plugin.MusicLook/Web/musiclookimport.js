/* Music Look: Fenster "Musik importieren" (nur Administratoren). Wird erst beim ersten Oeffnen geladen. */
(function () {
  'use strict';
  var ML = window.MusicLook;
  if (!ML || ML.importView) return;

  var CHUNK = 8 * 1024 * 1024, MAX_ROWS = 100;
  var AUDIO = /\.(mp3|flac|m4a|m4b|ogg|opus|wav|aac|wma)$/i;
  var SIDE = /\.(lrc|elrc|txt)$/i;

  var TEXT = {
    de: {
      title: 'Musik importieren', music: 'Musik', book: 'Hörbuch', podcast: 'Podcast',
      links: 'Spotify-Links (Titel, Album oder Playlist), beliebig viele',
      linksHint: 'Der Link ist freiwillig: Music Look erkennt die Dateien auch an Name, Tags und Länge. Mit Link zuerst einfügen, dann die Dateien wählen.',
      cut: 'Spotify gibt über einen Playlist-Link nur die ersten {0} Titel heraus. Die übrigen Dateien erkennt Music Look an Name, Tags und Länge.',
      skipped: '{0} Links konnten nicht gelesen werden.', summary: '{0} von {1} erkannt · {2} brauchen dich', twice: 'gleicher Titel ist schon in diesem Import',
      rematch: 'Offene neu zuordnen ({0})', more: '… und {0} weitere',
      author: 'Autor', bookName: 'Buchtitel', show: 'Name des Podcasts', split: 'In kurze Teile aufteilen (höchstens 5 Minuten)',
      drop: 'Dateien hierher ziehen oder antippen', scan: 'Importordner einlesen', scanned: '{0} neue Dateien aus dem Importordner',
      check: 'Ordner prüfen', inbox: 'Importordner', free: '{0} frei', ok: 'in Ordnung',
      unset: 'nicht eingestellt', missing: 'nicht vorhanden', unreadable: 'nicht lesbar', readonly: 'nicht schreibbar', overlap: 'überlappt mit dem Importordner',
      onOn: 'Angaben online abgleichen ist AN: Die Spotify-Links gehen an open.spotify.com. Titel und Interpret gehen an api.deezer.com. Coverbilder werden von diesen beiden geladen. Audiodateien verlassen den Server nie.',
      onOff: 'Angaben online abgleichen ist AUS: Es wird nichts an Spotify oder Deezer gesendet, die Vorschläge kommen aus der Datei. Einschalten im Dashboard unter Music Look.',
      upload: 'wird hochgeladen', uploaded: 'hochgeladen', matching: 'wird zugeordnet', queued: 'in der Warteschlange', writing: 'wird geschrieben',
      waiting: 'wartet: Quelle nicht erreichbar', done: 'fertig', failed: 'Fehler', ask: 'wartet auf dich', duplicate: 'schon importiert',
      sure: 'sicher erkannt', choose: 'bitte auswählen', nomatch: 'nichts gefunden', confirm: 'bitte prüfen', forced: '{0} Schnitte ohne Pause',
      apply: 'Übernehmen', applyAll: 'Alle geprüften übernehmen ({0})', pick: 'Ändern', listen: 'Anhören', stop: 'Stopp', remove: 'Entfernen', cancel: 'Abbrechen',
      parts: 'Aufteilung ansehen', partsInfo: '{0} Teile: {1}', cutAt: 'Schnitt bei {0}', forcedInfo: '{0} Schnitte liegen nicht in einer Pause.',
      old: 'alt', neu: 'neu', search: 'Selbst suchen', searchBtn: 'Suchen', linkOne: 'Spotify-Link einfügen', load: 'Laden', manual: 'Von Hand ausfüllen',
      fTitle: 'Titel', fArtist: 'Interpret', fAlbum: 'Album', fAlbumArtist: 'Albuminterpret', fTrack: 'Titelnummer', fDisc: 'CD', fDate: 'Jahr',
      originals: 'Originale in _Original: {0} Dateien, {1}', delOriginals: 'Originale löschen', delAsk: 'Alle Originale in _Original endgültig löschen? Die importierten Dateien bleiben.',
      delete: 'Löschen', empty: 'Noch keine Dateien.', needFields: 'Bitte zuerst {0} ausfüllen.', pickFiles: 'Keine Audiodateien dabei.',
      spBad: 'Die Spotify-Seite enthält nicht die erwarteten Daten. Die Dateien bleiben unverändert liegen.', spLink: 'Das ist kein Spotify-Link zu Titel, Album oder Playlist.',
      spPrivate: 'Spotify gibt diese Liste nicht heraus, vermutlich ist sie privat. Teile sie über „Link zur Playlist kopieren“ oder lass das Feld leer.',
      spRead: 'Spotify-Liste wird gelesen …', spReadN: 'Spotify-Titel werden gelesen: {0} von {1}', loadFail: 'Der Server antwortet nicht. Prüfe die Verbindung und versuche es noch einmal.',
      e_target: 'Der Zielordner fehlt oder ist nicht beschreibbar (Dashboard, Music Look).', e_inbox: 'Der Importordner fehlt oder ist nicht beschreibbar (Dashboard, Music Look).',
      e_space: 'Zu wenig Speicher: in {0} fehlen {1}.', e_type: 'Dieser Dateityp wird nicht unterstützt.', e_size: 'Die Datei ist leer oder zu groß.',
      e_full: 'Die Liste ist voll. Bitte Einträge entfernen.', e_fields: 'Titel und Interpret bzw. Autor müssen ausgefüllt sein.', e_notaudio: 'Die Datei ist kein Audio.',
      e_unreadable: 'Die Datei konnte nicht gelesen werden.', e_audiochanged: 'Der Ton wäre verändert worden. Nichts verschoben.', e_split: 'Das Aufteilen hat die Prüfung nicht bestanden. Alle Teile verworfen, Original bleibt.',
      e_offline: 'Die Quelle ist gerade nicht erreichbar.', e_nosong: 'Zu diesem Songtext gibt es keine Audiodatei mit gleichem Namen.', e_busy: 'Die Datei wird gerade geschrieben.',
      exists: 'schon vorhanden: {0}', existsSkip: 'übersprungen, schon vorhanden: {0}',
      ex_skip: 'Titel, die schon in der Bibliothek sind, werden übersprungen. Ändern im Dashboard unter Music Look.',
      ex_check: 'Bei Titeln, die schon in der Bibliothek sind, fragt Music Look nach. Ändern im Dashboard unter Music Look.',
      ex_load: 'Titel, die schon in der Bibliothek sind, werden trotzdem importiert. Ändern im Dashboard unter Music Look.',
      srv: 'Hörbücher vom Server wählen', srvHint: 'Lange Hörbücher aus deinen Bibliotheken. Die Teile kommen in einen neuen Ordner neben dem alten, das Original bleibt unverändert.',
      srvNone: 'Keine Hörbücher gefunden, die länger als 5 Minuten sind.', srvFilter: 'Hörbuch suchen', srvAll: 'Alle auswählen', srvGo: 'Auswahl aufteilen ({0})',
      srvSpace: '{0} gewählt · braucht etwa {1} · {2} frei', srvPick: 'Wähle ein oder mehrere Hörbücher.', srvLow: 'Zu wenig Speicher: es fehlen {0}. Wähle weniger aus oder schaffe Platz.',
      srvCut: 'schon aufgeteilt: {0}', srvAdded: '{0} Hörbücher werden nacheinander aufgeteilt.', srvBack: 'Zurück zum Hochladen', cutDone: 'neuer Ordner: {0}', again: 'Noch einmal versuchen', cutting: 'wird aufgeteilt',
      e_bookfolder: 'Neben dem Hörbuch kann kein Ordner angelegt werden: {0} ist nicht beschreibbar.', e_short: 'Das Hörbuch ist nicht länger als 5 Minuten.',
      e_state: 'Das geht in diesem Zustand nicht.', e_other: 'Fehler: {0}'
    },
    en: {
      title: 'Import music', music: 'Music', book: 'Audiobook', podcast: 'Podcast',
      links: 'Spotify links (track, album or playlist), as many as you like',
      linksHint: 'The link is optional: Music Look also recognizes files by name, tags and length. With a link, paste it first, then pick the files.',
      cut: 'Spotify only gives the first {0} titles through a playlist link. Music Look recognizes the other files by name, tags and length.',
      skipped: '{0} links could not be read.', summary: '{0} of {1} recognized · {2} need you', twice: 'the same title is already in this import',
      rematch: 'Match open files again ({0})', more: '… and {0} more',
      author: 'Author', bookName: 'Book title', show: 'Name of the podcast', split: 'Cut into short parts (at most 5 minutes)',
      drop: 'Drop files here or tap', scan: 'Read the import folder', scanned: '{0} new files from the import folder',
      check: 'Check folders', inbox: 'Import folder', free: '{0} free', ok: 'fine',
      unset: 'not set', missing: 'does not exist', unreadable: 'cannot be read', readonly: 'not writable', overlap: 'overlaps the import folder',
      onOn: 'Online lookup is ON: Spotify links go to open.spotify.com. Title and artist go to api.deezer.com. Covers are loaded from these two. Audio files never leave the server.',
      onOff: 'Online lookup is OFF: nothing is sent to Spotify or Deezer, proposals come from the file. Switch it on in the dashboard under Music Look.',
      upload: 'uploading', uploaded: 'uploaded', matching: 'matching', queued: 'queued', writing: 'writing',
      waiting: 'waiting: source not reachable', done: 'done', failed: 'error', ask: 'waiting for you', duplicate: 'already imported',
      sure: 'sure match', choose: 'please choose', nomatch: 'nothing found', confirm: 'please check', forced: '{0} cuts without a pause',
      apply: 'Apply', applyAll: 'Apply all checked ({0})', pick: 'Change', listen: 'Listen', stop: 'Stop', remove: 'Remove', cancel: 'Cancel',
      parts: 'Show the parts', partsInfo: '{0} parts: {1}', cutAt: 'Cut at {0}', forcedInfo: '{0} cuts are not inside a pause.',
      old: 'old', neu: 'new', search: 'Search yourself', searchBtn: 'Search', linkOne: 'Paste a Spotify link', load: 'Load', manual: 'Fill in by hand',
      fTitle: 'Title', fArtist: 'Artist', fAlbum: 'Album', fAlbumArtist: 'Album artist', fTrack: 'Track number', fDisc: 'Disc', fDate: 'Year',
      originals: 'Originals in _Original: {0} files, {1}', delOriginals: 'Delete originals', delAsk: 'Delete all originals in _Original for good? The imported files stay.',
      delete: 'Delete', empty: 'No files yet.', needFields: 'Please fill in {0} first.', pickFiles: 'No audio files among them.',
      spBad: 'The Spotify page does not contain the expected data. The files stay as they are.', spLink: 'This is not a Spotify link to a track, album or playlist.',
      spPrivate: 'Spotify does not hand out this list, it is probably private. Share it with "Copy link to playlist" or leave the field empty.',
      spRead: 'Reading the Spotify list …', spReadN: 'Reading Spotify titles: {0} of {1}', loadFail: 'The server does not answer. Check the connection and try again.',
      e_target: 'The target folder is missing or not writable (dashboard, Music Look).', e_inbox: 'The import folder is missing or not writable (dashboard, Music Look).',
      e_space: 'Not enough space: {1} missing in {0}.', e_type: 'This file type is not supported.', e_size: 'The file is empty or too large.',
      e_full: 'The list is full. Please remove entries.', e_fields: 'Title and artist or author must be filled in.', e_notaudio: 'The file is not audio.',
      e_unreadable: 'The file could not be read.', e_audiochanged: 'The sound would have changed. Nothing was moved.', e_split: 'The parts did not pass the check. All parts discarded, the original stays.',
      e_offline: 'The source is not reachable right now.', e_nosong: 'There is no audio file with the same name for these lyrics.', e_busy: 'The file is being written.',
      exists: 'already there: {0}', existsSkip: 'skipped, already there: {0}',
      ex_skip: 'Titles that are already in the library are skipped. Change it in the dashboard under Music Look.',
      ex_check: 'Music Look asks you about titles that are already in the library. Change it in the dashboard under Music Look.',
      ex_load: 'Titles that are already in the library are imported anyway. Change it in the dashboard under Music Look.',
      srv: 'Pick audiobooks on the server', srvHint: 'Long audiobooks of your libraries. The parts go into a new folder next to the old one, the original stays unchanged.',
      srvNone: 'No audiobooks longer than 5 minutes found.', srvFilter: 'Search audiobooks', srvAll: 'Select all', srvGo: 'Cut selection ({0})',
      srvSpace: '{0} selected · needs about {1} · {2} free', srvPick: 'Pick one or more audiobooks.', srvLow: 'Not enough space: {0} missing. Pick fewer or free some space.',
      srvCut: 'already cut: {0}', srvAdded: '{0} audiobooks are cut one after the other.', srvBack: 'Back to uploading', cutDone: 'new folder: {0}', again: 'Try again', cutting: 'is being cut',
      e_bookfolder: 'No folder can be created next to the audiobook: {0} is not writable.', e_short: 'The audiobook is not longer than 5 minutes.',
      e_state: 'Not possible in this state.', e_other: 'Error: {0}'
    }
  };

  function tools() { return ML.app.importTools; }
  function t(key) {
    var s = (TEXT[tools().lang()] || TEXT.en)[key] || key, args = arguments;
    return s.replace(/\{(\d)\}/g, function (m, i) { return args[+i + 1] === undefined ? '' : args[+i + 1]; });
  }
  function el(tag, cls, text) { return ML.el(tag, cls, text); }
  function add(parent) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]); return parent; }
  function button(cls, label, run) { var b = el('button', 'ml-pill ' + cls, label); b.type = 'button'; b.addEventListener('click', run); return b; }
  function field(label, value) {
    var wrap = el('label', 'ml-imp-field'), i = el('input', 'ml-field ml-field-box');
    i.type = 'text'; i.value = value || '';
    add(wrap, el('span', 'ml-imp-label', label), i);
    wrap.input = i;
    return wrap;
  }
  function size(b) { return b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB'; }
  function hours(s) { var m = Math.round(s / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
  function time(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }

  // Fehlercode des Servers ("space|Ordner: Bytes") als Satz
  function message(code) {
    var p = String(code || '').split('|'), key = p[0];
    if (key === 'space') { var at = p[1].lastIndexOf(': '); return t('e_space', p[1].slice(0, at), size(+p[1].slice(at + 2))); }
    if (key === 'error') return t('e_other', p[1]);
    if (key === 'forced') return t('forced', p[1]);
    if (key === 'duplicate') return p[1] || '';
    if (key === 'exists') return t('exists', p[1]);
    if (key === 'cut') return t('cutDone', p[1]);
    if (key === 'bookfolder') return t('e_bookfolder', p[1]);
    if (TEXT.de['e_' + key]) return t('e_' + key);
    return TEXT.de[key] ? t(key) : key;
  }

  function url(path, params) { return ML.client().getUrl('MusicLook/' + path, params); }
  function request(method, path, params, body, signal) {
    var headers = tools().headers(ML.client(), {});
    if (typeof body === 'string') headers['Content-Type'] = 'application/json';
    return fetch(url(path, params), { method: method, headers: headers, body: body, signal: signal, cache: 'no-store' }).then(function (r) {
      return r.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { /* keine JSON-Antwort */ }
        if (!r.ok) { var err = new Error((data && data.error) || 'HTTP ' + r.status); err.code = err.message; err.status = r.status; throw err; }
        return data;
      });
    });
  }
  function fail(e) { ML.toast(e && e.code ? message(e.code) : t('loadFail')); }

  /* ---------- Spotify-Links lesen (mit dem vorhandenen Leser des Playlist-Imports) ---------- */
  function linkOf(text) {
    var m = /(track|album|playlist)[\/:]([A-Za-z0-9]{22})/.exec(text);
    return m ? { kind: m[1], id: m[2] } : null;
  }
  function readTrack(id) {
    return request('GET', 'Spotify/Track', { id: id }).then(function (r) { return tools().sp.parseSpotifyTrack(r); });
  }
  function trackOut(x) {
    return { title: x.title, artist: x.artist, seconds: x.dur || 0, id: tools().sp.uriId(x.uri), album: x.album || '', cover: x.cover || '', date: x.date || '' };
  }
  // viele Titel-Seiten, hoechstens drei gleichzeitig; use(Titel oder null, Nummer) nach jeder. Spotify bremst bei vielen Anfragen, darum zwei neue Versuche.
  function eachTrack(ids, use, progress) {
    var next = 0, done = 0;
    function one(i, tries) {
      return readTrack(ids[i]).then(null, function (e) {
        if (tries >= 2 || e.status === 400) return null;
        return new Promise(function (ok) { setTimeout(ok, 2000 * (tries + 1)); }).then(function () { return one(i, tries + 1); });
      });
    }
    function worker() {
      var i = next++;
      if (i >= ids.length) return Promise.resolve();
      return (ids[i] ? one(i, 0) : Promise.resolve(null)).then(function (x) { use(x, i); if (progress) progress(++done, ids.length); }).then(worker);
    }
    return Promise.all([worker(), worker(), worker()]);
  }
  function readLink(link, progress) {
    var bad = function () { var e = new Error('spBad'); e.code = 'spBad'; throw e; };
    if (link.kind === 'track') {
      return readTrack(link.id).then(function (x) {
        if (!x) bad();
        var o = trackOut(x); o.id = link.id;
        return { kind: 'track', name: x.title, tracks: [o] };
      });
    }
    return request('GET', link.kind === 'album' ? 'Spotify/Album' : 'Spotify/Playlist', { id: link.id }).then(function (r) {
      var pl = tools().sp.parseSpotify(r);
      if (!pl || !pl.tracks.length) bad();
      var list = { kind: link.kind, short: link.kind === 'playlist' && (pl.tracks.length === 100 || tools().sp.totalHint(r) > pl.tracks.length) ? pl.tracks.length : 0, name: pl.name, artist: pl.artist || '', cover: pl.cover || '', date: pl.date || '', tracks: pl.tracks.map(trackOut) };
      if (link.kind === 'album') return list;
      // Playlist: Cover und Datum stehen nur auf der Seite des einzelnen Titels (hoechstens drei gleichzeitig)
      return eachTrack(list.tracks.map(function (tr) { return tr.id; }), function (x, i) {
        var tr = list.tracks[i];
        if (x) { tr.cover = x.cover || tr.cover; tr.date = x.date || tr.date; }
      }, progress).then(function () { return list; });
    });
  }
  // Ergebnis: Listen; .skipped zaehlt Titel-Links, die Spotify nicht beantwortet hat. Viele Titel-Links werden zu einer Liste.
  function readLinks(text, progress) {
    var parts = String(text || '').split(/\s+/).filter(Boolean), links = parts.map(linkOf);
    if (links.some(function (l) { return !l; })) { var e = new Error('spLink'); e.code = 'spLink'; return Promise.reject(e); }
    var ids = links.filter(function (l) { return l.kind === 'track'; }).map(function (l) { return l.id; });
    ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
    if (ids.length > 1) links = links.filter(function (l) { return l.kind !== 'track'; });
    return links.reduce(function (p, l) { return p.then(function (out) { return readLink(l, progress).then(function (x) { out.push(x); return out; }); }); }, Promise.resolve([])).then(function (out) {
      out.skipped = 0;
      if (ids.length < 2) return out;
      var tracks = [];
      return eachTrack(ids, function (x, i) {
        if (!x) { out.skipped++; return; }
        var o = trackOut(x); o.id = ids[i];
        tracks.push(o);
      }, progress).then(function () {
        if (!tracks.length) { var e = new Error('spBad'); e.code = 'spBad'; throw e; }
        out.push({ kind: 'track', name: '', tracks: tracks });
        return out;
      });
    });
  }

  /* ---------- Fenster ---------- */
  function open() {
    var audio = new Audio(), stopAt = 0, playing = '', timer = null, alive = true;
    var uploads = {};        // Job-ID -> { done, size, abort }
    var state = { jobs: [], online: false, originals: { files: 0, bytes: 0 } };
    var kind = 'music', opened = {}, previews = {};
    var ui = tools().sheet({ cls: 'ml-tall ml-imp', title: t('title'), onClose: function () { alive = false; audio.pause(); clearTimeout(timer); } });
    var sheet = ui.sheet;

    add(sheet, el('h3', 'ml-sheet-title', t('title')));
    var tiles = el('div', 'ml-imp-tiles');
    [['music', 'note'], ['book', 'library'], ['podcast', 'radio']].forEach(function (k) {
      var b = el('button', 'ml-imp-tile'); b.type = 'button'; b.dataset.kind = k[0];
      add(b, ML.app.importTools.icon(k[1]), el('span', '', t(k[0])));
      b.addEventListener('click', function () { kind = k[0]; form(); });
      tiles.appendChild(b);
    });
    var formBox = el('div', 'ml-imp-form'), note = el('div', 'ml-sheet-note'), status = el('div', 'ml-sheet-note ml-imp-status'), list = el('div', 'ml-imp-list'), foot = el('div', 'ml-imp-foot');
    add(sheet, tiles, formBox, status, list, foot, note);

    var links, author, bookName, split, shelf = null;
    var input = el('input'); input.type = 'file'; input.multiple = true; input.accept = 'audio/*,.mp3,.flac,.m4a,.m4b,.ogg,.opus,.wav,.aac,.wma,.lrc,.elrc,.txt'; input.hidden = true;
    input.addEventListener('change', function () { var f = [].slice.call(input.files); input.value = ''; start(f); });
    sheet.appendChild(input);

    function form() {
      shelf = null;
      [].forEach.call(tiles.children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.kind === kind)); });
      formBox.textContent = '';
      links = author = bookName = split = null;
      if (kind === 'music' && state.online) {
        links = el('textarea', 'ml-field ml-field-box ml-imp-links'); links.placeholder = t('links'); links.setAttribute('aria-label', t('links'));
        add(formBox, links, el('div', 'ml-sheet-note', t('linksHint')));
      }
      if (kind === 'book') {
        author = field(t('author')); bookName = field(t('bookName'));
        var row = el('label', 'ml-imp-check'); split = el('input'); split.type = 'checkbox'; split.checked = true;
        add(row, split, el('span', '', t('split')));
        add(formBox, button('ml-flat ml-imp-srv', t('srv'), serverBooks), author, bookName, row);
      }
      if (kind === 'podcast') { author = field(t('show')); add(formBox, author); }
      var drop = el('button', 'ml-imp-drop', t('drop')); drop.type = 'button';
      drop.addEventListener('click', function () { input.click(); });
      ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add('ml-over'); }); });
      drop.addEventListener('dragleave', function () { drop.classList.remove('ml-over'); });
      drop.addEventListener('drop', function (e) { e.preventDefault(); drop.classList.remove('ml-over'); start([].slice.call((e.dataTransfer && e.dataTransfer.files) || [])); });
      formBox.appendChild(drop);
      if (kind === 'music') {
        var actions = el('div', 'ml-imp-actions');
        add(actions, button('ml-flat ml-imp-scan', t('scan'), function () {
          request('POST', 'Import/Scan').then(function (r) { ML.toast(t('scanned', r.added)); refresh(); }, fail);
        }), button('ml-flat ml-imp-checkbtn', t('check'), checkFolders));
        formBox.appendChild(actions);
      } else {
        add(formBox, button('ml-flat ml-imp-checkbtn', t('check'), checkFolders));
      }
    }

    /* ---------- Hoerbuecher, die schon in Jellyfin liegen ---------- */
    function serverBooks() {
      var mine = shelf = {}, picked = {}, books = [], reserve = 0;
      formBox.textContent = '';
      add(formBox, button('ml-flat ml-imp-back', t('srvBack'), form), el('div', 'ml-sheet-note', t('srvHint')));
      var find = field(t('srvFilter')), all = el('label', 'ml-imp-check'), allBox = el('input'), rows = el('div', 'ml-imp-books'), sum = el('div', 'ml-sheet-note ml-imp-need');
      var go = button('ml-primary ml-imp-cutgo', t('srvGo', 0), send);
      allBox.type = 'checkbox'; add(all, allBox, el('span', '', t('srvAll')));
      allBox.addEventListener('change', function () { shown().forEach(function (b) { if (!b.cut) picked[b.id] = allBox.checked; }); fill(); });
      find.input.addEventListener('input', fill);
      function shown() {
        var q = find.input.value.trim().toLowerCase();
        return books.filter(function (b) { return !q || (b.name + ' ' + b.author + ' ' + b.folder).toLowerCase().indexOf(q) >= 0; });
      }
      function chosen() { return books.filter(function (b) { return picked[b.id]; }); }
      function count() {
        var sel = chosen(), vol = {}, need = 0, missing = 0, free = null;
        sel.forEach(function (b) { need += b.need; var v = vol[b.volume] = vol[b.volume] || { need: reserve, free: b.free }; v.need += b.need; });
        Object.keys(vol).forEach(function (k) {
          var v = vol[k];
          if (v.free == null) return;   // nicht lesbar: der Server entscheidet
          missing += Math.max(0, v.need - v.free); free = free == null ? v.free : Math.min(free, v.free);
        });
        sum.className = 'ml-sheet-note ml-imp-need' + (missing ? ' ml-warn' : '');
        sum.textContent = !sel.length ? t('srvPick') : missing ? t('srvLow', size(missing)) : t('srvSpace', sel.length, size(need), free == null ? '?' : size(free));
        go.textContent = t('srvGo', sel.length); go.disabled = !sel.length || missing > 0;
        var open = shown().filter(function (b) { return !b.cut; });
        allBox.checked = !!open.length && open.every(function (b) { return picked[b.id]; });
      }
      function fill() {
        rows.textContent = '';
        var list = shown();
        if (!list.length) rows.appendChild(el('div', 'ml-sheet-note', t('srvNone')));
        list.slice(0, 200).forEach(function (b) {
          var r = el('label', 'ml-imp-book'), box = el('input'), pic = el('div', 'ml-imp-cover'), text = el('div', 'ml-imp-text');
          box.type = 'checkbox'; box.checked = !!picked[b.id];
          box.addEventListener('change', function () { picked[b.id] = box.checked; count(); });
          if (b.image) {
            var img = el('img'); img.alt = ''; img.loading = 'lazy'; img.src = ML.client().getUrl('Items/' + b.image + '/Images/Primary', { maxWidth: 96, quality: 80 });
            img.addEventListener('error', function () { img.remove(); });
            pic.appendChild(img);
          }
          add(text, el('div', 'ml-imp-name', b.name), el('div', 'ml-imp-state', [b.author, hours(b.seconds), size(b.size), b.folder].filter(Boolean).join(' · ')), b.cut ? el('div', 'ml-imp-state', t('srvCut', b.cut)) : null);
          rows.appendChild(add(r, box, pic, text));
        });
        if (list.length > 200) rows.appendChild(el('div', 'ml-sheet-note', t('more', list.length - 200)));
        count();
      }
      function send() {
        go.disabled = true;
        request('POST', 'Import/Books', null, JSON.stringify({ ids: chosen().map(function (b) { return b.id; }) })).then(function (r) {
          ML.toast(t('srvAdded', r.added));
          if (shelf === mine) form();
          refresh();
        }, function (e) { count(); fail(e); });
      }
      add(formBox, tools().loader());
      request('GET', 'Import/Books').then(function (r) {
        if (shelf !== mine) return;
        books = r.books; reserve = r.reserve;
        formBox.lastChild.remove();
        if (books.length > 8) formBox.appendChild(find);
        if (books.length > 1) formBox.appendChild(all);
        add(formBox, rows, sum, go);
        fill();
      }, function (e) { if (shelf === mine) form(); fail(e); });
    }

    function checkFolders() {
      request('GET', 'Import/Check').then(function (r) {
        status.textContent = '';
        r.forEach(function (x) {
          var name = x.folder === 'inbox' ? t('inbox') : t(x.folder);
          status.appendChild(el('div', x.problem ? 'ml-warn' : '', name + ': ' + (x.problem ? t(x.problem) : t('ok')) + (x.free != null ? ' · ' + t('free', size(x.free)) : '')));
        });
      }, fail);
    }

    /* ---------- Hochladen ---------- */
    function start(files) {
      var songs = files.filter(function (f) { return AUDIO.test(f.name); }), lyrics = files.filter(function (f) { return SIDE.test(f.name); });
      if (!songs.length) { ML.toast(t('pickFiles')); return; }
      var who = author && author.input.value.trim(), what = bookName && bookName.input.value.trim();
      if (kind === 'book' && (!who || !what)) { ML.toast(t('needFields', t('author') + ' / ' + t('bookName'))); return; }
      if (kind === 'podcast' && !who) { ML.toast(t('needFields', t('show'))); return; }
      var mine = { kind: kind, author: who, book: kind === 'book' ? what : who, split: !!(split && split.checked), batch: 'b' + Date.now() + Math.random().toString(36).slice(2, 8) };
      var text = links ? links.value.trim() : '';
      // zuerst die Spotify-Liste, dann die Dateien
      lookLinks(text).then(function (lists) {
        songs.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });
        var ids = [];
        return songs.concat(lyrics).reduce(function (p, file) {
          return p.then(function () {
            if (!alive) return null;
            return upload(file, mine).then(function (id) { if (id && AUDIO.test(file.name)) ids.push(id); }, fail);
          });
        }, Promise.resolve()).then(function () {
          if (!ids.length) return null;
          return request('POST', 'Import/Match', null, JSON.stringify({ ids: ids, lists: lists })).then(function () {
            return mine.kind === 'music' ? null : confirmBooks(ids, mine);
          });
        }).then(refresh);
      }, function () { /* steht schon im Fenster */ }).catch(fail);
    }

    function lookLinks(text) {
      status.textContent = text ? t('spRead') : '';
      return readLinks(text, function (n, all) { status.textContent = t('spReadN', n, all); }).then(function (lists) {
        var short = lists.filter(function (l) { return l.short; })[0];
        status.textContent = [short ? t('cut', short.short) : '', lists.skipped ? t('skipped', lists.skipped) : ''].filter(Boolean).join(' ');
        if (links) links.value = '';
        return lists;
      }, function (e) { status.textContent = e.code === 'spBad' || e.code === 'spLink' ? t(e.code) : /^spotify_4(?!29)/.test(e.code || '') ? t('spPrivate') : t('loadFail'); throw e; });
    }

    // Dateien, die noch offen sind, ohne neues Hochladen noch einmal zuordnen (auch mit neuen Links)
    function openJobs() { return state.jobs.filter(function (j) { return j.kind === 'music' && ((j.state === 'ask' && j.message !== 'sure') || j.state === 'failed'); }); }
    var rematching = false;
    function rematch() {
      if (rematching) return;   // liest noch
      rematching = true;
      var ids = openJobs().map(function (j) { return j.id; });
      lookLinks(links ? links.value.trim() : '').then(function (lists) {
        return request('POST', 'Import/Match', null, JSON.stringify({ ids: ids, lists: lists })).then(function () { ids.forEach(function (id) { opened[id] = null; }); return refresh(); }).catch(fail);
      }, function () { /* steht schon im Fenster */ }).then(function () { rematching = false; });
    }

    // Hoerbuch und Podcast: Autor und Titel stehen schon im Formular, der Server liest nur noch die Datei
    function confirmBooks(ids, mine) {
      var tries = 0;
      return new Promise(function (resolve) {
        (function wait() {
          request('GET', 'Import/State').then(function (s) {
            var jobs = s.jobs.filter(function (j) { return ids.indexOf(j.id) >= 0; });
            if (jobs.some(function (j) { return j.state === 'match' || j.state === 'new'; }) && tries++ < 600) { setTimeout(wait, 1000); return; }
            jobs.filter(function (j) { return j.state === 'ask'; }).forEach(function (j) {
              var p = j.proposal || {};
              var title = mine.kind === 'book' ? (jobs.length > 1 ? p.title || j.name : mine.book) : p.title || j.name;
              opened[j.id] = null;
              previews[j.id] = { wanted: { title: title, artist: mine.author, album: mine.book, track: p.track || 0, source: 'manual' }, split: mine.split };
            });
            resolve();
          }, resolve);
        })();
      });
    }

    function upload(file, mine) {
      var abort = new AbortController(), id = null;
      return request('POST', 'Import/Upload', null, JSON.stringify({ kind: mine.kind, name: file.name, size: file.size, batch: mine.batch })).then(function (r) {
        id = r.id;
        uploads[id] = { done: r.offset, size: file.size, abort: abort, name: file.name };
        refresh();
        var tries = 0;
        function piece(offset) {
          if (offset >= file.size) return Promise.resolve(id);
          return request('PUT', 'Import/Upload/' + id, { offset: offset }, file.slice(offset, offset + CHUNK), abort.signal).then(function (x) {
            tries = 0;
            if (uploads[id]) uploads[id].done = x.offset;
            draw();
            return piece(x.offset);
          }, function (e) {
            if (abort.signal.aborted) throw e;
            if (e.code && e.code.indexOf('offset|') === 0) return piece(+e.code.slice(7));
            if (!e.status && tries++ < 3) return new Promise(function (res) { setTimeout(res, 2000); }).then(function () { return piece(offset); });
            throw e;
          });
        }
        return piece(r.offset);
      }).then(function (x) { delete uploads[id]; return x; }, function (e) {
        delete uploads[id];
        if (abort.signal.aborted) return null;
        throw e;
      });
    }

    /* ---------- Liste ---------- */
    function listen(j, from, to) {
      var key = j.id + ':' + (from || 0);
      if (playing === key && !audio.paused) { audio.pause(); playing = ''; draw(); return; }
      playing = key; stopAt = to || 0;
      audio.src = url('Import/Job/' + j.id + '/Audio', { token: j.token });
      audio.onloadedmetadata = function () { if (from) audio.currentTime = from; };
      audio.ontimeupdate = function () { if (stopAt && audio.currentTime >= stopAt) { audio.pause(); playing = ''; draw(); } };
      var p = audio.play();
      if (p && p.catch) p.catch(function () { playing = ''; });
      draw();
    }

    function apply(j, wanted, split_) {
      return request('POST', 'Import/Job/' + j.id + '/Apply', null, JSON.stringify({ wanted: wanted, split: !!split_ })).then(function () { opened[j.id] = null; delete previews[j.id]; });
    }
    function proposalOf(j) { return previews[j.id] ? previews[j.id].wanted : j.proposal; }
    function ready(j) { return j.state === 'ask' && (j.message === 'sure' || (j.kind !== 'music' && previews[j.id])); }

    function line(w) { return w ? [w.title, w.artist, w.album, w.track ? '#' + w.track : ''].filter(Boolean).join(' · ') : '–'; }

    function cover(j, i, w) {
      var box = el('div', 'ml-imp-cover');
      if (w && w.cover) {
        var img = el('img'); img.alt = ''; img.loading = 'lazy'; img.src = url('Import/Job/' + j.id + '/Cover', { token: j.token, i: i });
        img.addEventListener('error', function () { img.remove(); });
        box.appendChild(img);
      }
      return box;
    }

    function editor(j) {
      var box = el('div', 'ml-imp-editor');
      var cands = el('div', 'ml-imp-cands');
      function show(items, offset) {
        cands.textContent = '';
        items.forEach(function (w, i) {
          var b = el('button', 'ml-imp-cand'); b.type = 'button';
          add(b, offset < 0 ? el('div', 'ml-imp-cover') : cover(j, i, w), el('span', '', line(w) + (w.seconds ? ' · ' + time(w.seconds) : '')));
          b.addEventListener('click', function () { apply(j, w, false).then(refresh, fail); });
          cands.appendChild(b);
        });
      }
      show(j.candidates || [], 0);
      box.appendChild(cands);
      if (j.kind === 'music' && state.online) {
        var search = field(t('search'), ''), one = field(t('linkOne'), '');
        add(box, search, button('ml-flat', t('searchBtn'), function () {
          request('GET', 'Import/Search', { q: search.input.value }).then(function (r) { show(r, -1); }, fail);
        }), one, button('ml-flat', t('load'), function () {
          var l = linkOf(one.input.value);
          if (!l) { ML.toast(t('spLink')); return; }
          readLink(l).then(function (x) {
            var album = x.kind === 'album';
            show(x.tracks.map(function (tr, i) {
              return { title: tr.title, artist: tr.artist, album: album ? x.name : tr.album, albumArtist: album ? x.artist : '', track: album ? i + 1 : 0, date: tr.date || (album ? x.date : ''), seconds: tr.seconds, cover: album ? x.cover : tr.cover, spotifyId: tr.id, source: 'spotify' };
            }), -1);
          }, function (e) { ML.toast(e.code === 'spBad' ? t('spBad') : t('loadFail')); });
        }));
      }
      var old = proposalOf(j) || {};
      var by = el('details', 'ml-imp-manual'); add(by, el('summary', '', t('manual')));
      var keys = j.kind === 'music' ? [['title', 'fTitle'], ['artist', 'fArtist'], ['album', 'fAlbum'], ['albumArtist', 'fAlbumArtist'], ['track', 'fTrack'], ['disc', 'fDisc'], ['date', 'fDate']]
        : [['title', 'fTitle'], ['artist', j.kind === 'book' ? 'author' : 'show'], ['album', j.kind === 'book' ? 'bookName' : 'show'], ['track', 'fTrack']];
      var inputs = keys.map(function (k) { var f = field(t(k[1]), old[k[0]] ? String(old[k[0]]) : ''); by.appendChild(f); return [k[0], f.input]; });
      by.appendChild(button('ml-primary ml-imp-manual-go', t('apply'), function () {
        var w = { source: 'manual', cover: old.cover || '', seconds: old.seconds || 0, spotifyId: old.spotifyId || '' };
        inputs.forEach(function (p) { var v = p[1].value.trim(); w[p[0]] = p[0] === 'track' || p[0] === 'disc' ? parseInt(v, 10) || 0 : v; });
        apply(j, w, previews[j.id] ? previews[j.id].split : j.kind === 'book').then(refresh, fail);
      }));
      box.appendChild(by);
      return box;
    }

    function partsView(j, p) {
      var box = el('div', 'ml-imp-parts');
      box.appendChild(el('div', '', t('partsInfo', p.parts.length, p.parts.map(time).join(', '))));
      if (p.forced) box.appendChild(el('div', 'ml-warn', t('forcedInfo', p.forced)));
      p.cuts.forEach(function (c) { box.appendChild(button('ml-flat ml-imp-cut', t('cutAt', time(c)), function () { listen(j, Math.max(0, c - 5), c + 5); })); });
      return box;
    }

    function row(j) {
      var item = el('div', 'ml-imp-item'); item.dataset.id = j.id; item.dataset.state = j.state;
      var w = proposalOf(j), up = uploads[j.id];
      var head = el('div', 'ml-imp-head'), text = el('div', 'ml-imp-text');
      add(text, el('div', 'ml-imp-name', j.name));
      if (j.old && w && (j.state === 'ask' || j.state === 'queued')) add(text, el('div', 'ml-imp-old', t('old') + ': ' + line(j.old)), el('div', 'ml-imp-new', t('neu') + ': ' + line(w)));
      else if (w) add(text, el('div', 'ml-imp-new', line(w)));
      var states = { upload: up ? t('upload') + ' ' + Math.floor(100 * up.done / Math.max(1, up.size)) + ' %' : t('upload'), new: t('uploaded'), match: t('matching') };
      var info = states[j.state] || t(j.state);
      if (j.item && j.state === 'writing') info = t('cutting');
      if (j.state === 'duplicate' && /^exists\|/.test(j.message)) info = t('existsSkip', j.message.slice(7));
      else if (j.message && j.message !== 'offline') info += ' · ' + message(j.message);
      add(text, el('div', 'ml-imp-state' + (j.state === 'failed' ? ' ml-warn' : ''), info));
      add(head, cover(j, -1, w), text);
      item.appendChild(head);
      var bar = el('div', 'ml-imp-actions');
      if (j.item) {
        if (j.state === 'failed') bar.appendChild(button('ml-primary ml-imp-retry', t('again'), function () { request('POST', 'Import/Books', null, JSON.stringify({ ids: [j.item] })).then(refresh, fail); }));
      } else if (j.state === 'ask' || j.state === 'failed' || j.state === 'new') {
        if (j.state === 'ask' && w && (j.kind === 'music' ? w.title && w.artist : true)) {
          bar.appendChild(button('ml-primary ml-imp-apply', t('apply'), function () {
            apply(j, w, previews[j.id] ? previews[j.id].split : j.kind === 'book').then(refresh, fail);
          }));
        }
        bar.appendChild(button('ml-flat ml-imp-pick', t('pick'), function () { opened[j.id] = opened[j.id] ? null : editor(j); draw(); }));
        bar.appendChild(button('ml-flat ml-imp-listen', playing === j.id + ':0' && !audio.paused ? t('stop') : t('listen'), function () { listen(j, 0, 0); }));
        if (j.kind === 'book' && j.seconds > 300) {
          bar.appendChild(button('ml-flat ml-imp-preview', t('parts'), function () {
            request('GET', 'Import/Job/' + j.id + '/Preview').then(function (p) { opened[j.id] = partsView(j, p); draw(); }, fail);
          }));
        }
      }
      if (j.state !== 'writing') {
        bar.appendChild(button('ml-flat ml-imp-remove', j.state === 'upload' ? t('cancel') : t('remove'), function () {
          if (uploads[j.id]) uploads[j.id].abort.abort();
          request('DELETE', 'Import/Job/' + j.id).then(refresh, fail);
        }));
      }
      item.appendChild(bar);
      if (opened[j.id]) item.appendChild(opened[j.id]);
      return item;
    }

    function draw() {
      if (!alive) return;
      // offene Eingabefelder behalten den Fokus: dann nicht neu zeichnen
      var f = document.activeElement;
      if (f && list.contains(f) && (f.tagName === 'INPUT' || f.tagName === 'TEXTAREA')) return;
      list.textContent = '';
      if (!state.jobs.length) list.appendChild(el('div', 'ml-sheet-note', t('empty')));
      var all = state.jobs.filter(ready);
      if (all.length > 1) {
        list.appendChild(button('ml-primary ml-imp-all', t('applyAll', all.length), function () {
          all.reduce(function (p, j) {
            return p.then(function () { return apply(j, proposalOf(j), previews[j.id] ? previews[j.id].split : false).then(null, fail); });
          }, Promise.resolve()).then(refresh);
        }));
      }
      var music = state.jobs.filter(function (j) { return j.kind === 'music' && j.state !== 'upload' && j.state !== 'new'; }), need = openJobs();
      if (music.length > 1) {
        var known = music.filter(function (j) { return /^(queued|writing|done|duplicate)$/.test(j.state) || j.message === 'sure'; }).length;
        list.insertBefore(el('div', 'ml-sheet-note ml-imp-sum', t('summary', known, music.length, need.length)), list.firstChild);
      }
      if (need.length && state.online) list.appendChild(button('ml-flat ml-imp-again', t('rematch', need.length), rematch));
      // was dich braucht, steht oben; sehr lange Listen nur zum Teil (sonst ruckelt das Fenster)
      function rank(j) { return j.state === 'ask' || j.state === 'failed' ? 0 : j.state === 'done' || j.state === 'duplicate' ? 2 : 1; }
      var sorted = state.jobs.map(function (j, i) { return { j: j, i: i }; }).sort(function (a, b) { return rank(a.j) - rank(b.j) || a.i - b.i; });
      sorted.slice(0, MAX_ROWS).forEach(function (x) { list.appendChild(row(x.j)); });
      if (sorted.length > MAX_ROWS) list.appendChild(el('div', 'ml-sheet-note', t('more', sorted.length - MAX_ROWS)));
      foot.textContent = '';
      if (state.originals.files) {
        add(foot, el('div', 'ml-sheet-note', t('originals', state.originals.files, size(state.originals.bytes))), button('ml-flat ml-imp-del', t('delOriginals'), function () {
          tools().confirm(t('delOriginals'), t('delAsk'), t('delete'), true).then(function (ok) { if (ok) request('DELETE', 'Import/Originals').then(refresh, fail); });
        }));
      }
    }

    var loading = false;
    function refresh() {
      if (!alive || loading) return Promise.resolve();
      loading = true;
      clearTimeout(timer);
      return request('GET', 'Import/State').then(function (s) {
        loading = false;
        var first = state.online !== s.online || !formBox.firstChild;
        state = s;
        note.textContent = (s.online ? t('onOn') : t('onOff')) + ' ' + t('ex_' + s.existing);
        if (first) form();
        draw();
        var busy = s.jobs.some(function (j) { return /^(upload|new|match|queued|writing|waiting)$/.test(j.state); });
        timer = setTimeout(refresh, busy ? 2000 : 10000);
      }, function (e) { loading = false; fail(e); timer = setTimeout(refresh, 10000); });
    }
    refresh();
    return ui;
  }

  ML.importView = { open: open, readLinks: readLinks, linkOf: linkOf };
})();
