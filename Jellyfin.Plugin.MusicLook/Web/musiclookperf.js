/* Music Look – Leistungsansicht: Anzeige, Testlauf und Bericht fuer eine KI.
   Wird erst beim Oeffnen geladen. Gemessen wird in musiclook.js (Messkern); hier wird nur ausgewertet.
   Nichts hier darf Titel, Namen, IDs, die Serveradresse oder Token in den Bericht schreiben. */
(function () {
  'use strict';
  var ML = window.MusicLook;
  if (!ML || ML.perfView) return;
  var el = ML.el, button = ML.button, toast = ML.toast, perf = ML.perf;
  var DE = String(navigator.language || 'en').toLowerCase().indexOf('de') === 0;
  var REF = 'ml.perf.ref', LAST = 'ml.perf.test';

  var S = DE ? {
    title: 'Leistung', on: 'Messung läuft', off: 'Messung aus', local: 'Die Werte bleiben nur in diesem Browser.',
    start: 'Messung starten', stop: 'Messung anhalten', reset: 'Zurücksetzen', test: 'Testlauf starten', remember: 'Als Vergleich merken',
    copy: 'Für KI kopieren', save: 'Als .md speichern', close: 'Schließen', cancel: 'Abbrechen',
    copied: 'Bericht kopiert', copyFail: 'Kopieren nicht möglich – bitte „Als .md speichern“ nutzen.', remembered: 'Als Vergleich gemerkt', needTest: 'Zuerst einen Testlauf machen.',
    empty: 'Noch keine Messwerte. „Messung starten“ und die App wie gewohnt benutzen, oder „Testlauf starten“.',
    green: 'Alles flüssig', yellow: 'Spürbare Bremsen', red: 'Deutliche Bremsen', grey: 'Noch keine Werte', brakes: 'Die größten Bremsen',
    tabLoad: 'Laden', tabPages: 'Seiten', tabReq: 'Anfragen', tabFn: 'Funktionen', tabBg: 'Hintergrund',
    pages: { start: 'Start', search: 'Suche', library: 'Bibliothek', playlist: 'Playlist', album: 'Album', artist: 'Künstler', full: 'Vollansicht', lyrics: 'Songtext', other: 'Sonstige' },
    open: '{0} öffnen: {1}', ofWait: ', davon {0} Warten auf {1} Anfrage(n)', chained: ' ({0} nacheinander)', measured: ' · {0}× gemessen',
    brReq: 'Anfrage {0}: {1}× je {2}, zusammen {3}', brDup: ', {0}× doppelt', brFn: 'Funktion {0}: {1}× je {2}, zusammen {3}', brBg: 'Im Hintergrund „{0}“: {1}× aufgerufen, zusammen {2}',
    brLong: 'Ruckler: {0}× länger als 50 ms blockiert, zusammen {1}',
    file: 'Datei', time: 'Dauer', sent: 'Übertragen', packed: 'Komprimiert', raw: 'Entpackt', source: 'Herkunft', fromCache: 'Zwischenspeicher', checked: 'Zwischenspeicher (nachgefragt)', fresh: 'neu geladen',
    first: 'Seitenaufruf bis erste sichtbare Ansicht: {0}', noFirst: 'Die Zeit bis zur ersten Ansicht wird nur gemessen, wenn die Messung beim Laden der Seite schon an war: Messung starten und die Seite neu laden.',
    noLoad: 'Keine Angaben zu den Dateien (erscheinen, sobald bei laufender Messung eine Seite geöffnet wurde).',
    page: 'Seite', count: 'Anzahl', median: 'Median', total: 'Gesamt', max: 'Maximum', p95: 'Langsamste 5 %', wait: 'Warten auf Server', build: 'Aufbau im Browser', reqs: 'Anfragen', chain: 'Nacheinander', dom: 'DOM-Elemente', list: 'Größte Liste',
    endpoint: 'Endpunkt', bytes: 'Daten', errors: 'Fehler', parallel: 'Gleichzeitig', dup: 'Doppelt', server: 'Server: gesamt / Datenbank / Datei / Spotify', caller: 'Aufgerufen von',
    fn: 'Funktion', timer: 'Zeitgeber / Beobachter', every: 'Takt', perMin: 'Zeit pro Minute', callsMin: 'Aufrufe pro Minute', event: 'bei Änderung',
    methodLong: 'Ruckler gemessen mit PerformanceObserver „longtask“', methodTimer: 'Ruckler gemessen über die Verspätung eines 100-ms-Zeitgebers (dieser Browser hat kein „longtask“; die Dauer ist bis zu 100 ms zu niedrig)', longLine: '{0} Ruckler, zusammen {1}, längster {2}',
    serverAdmin: 'Server (nur Administratoren)', dataFiles: 'Datendateien des Plugins', gapTask: 'Letzter Lauf „Measure gaps“: {0}', never: 'noch nie',
    compare: 'Vergleich mit dem gemerkten Testlauf', before: 'Vorher', after: 'Nachher', change: 'Änderung', same: 'gleich', faster: 'schneller', slower: 'langsamer',
    running: 'Testlauf {0}/{1}: {2}', done: 'Testlauf fertig', aborted: 'Testlauf abgebrochen', noTargets: 'Testlauf nicht möglich: keine Musik gefunden.', lastTest: 'Letzter Testlauf (Median aus 3)'
  } : {
    title: 'Performance', on: 'Measuring', off: 'Measuring off', local: 'The values stay in this browser only.',
    start: 'Start measuring', stop: 'Stop measuring', reset: 'Reset', test: 'Start test run', remember: 'Remember for comparison',
    copy: 'Copy for AI', save: 'Save as .md', close: 'Close', cancel: 'Cancel',
    copied: 'Report copied', copyFail: 'Copying not possible – please use "Save as .md".', remembered: 'Remembered for comparison', needTest: 'Run a test first.',
    empty: 'No values yet. "Start measuring" and use the app as usual, or "Start test run".',
    green: 'Everything runs smoothly', yellow: 'Noticeable brakes', red: 'Serious brakes', grey: 'No values yet', brakes: 'Biggest brakes',
    tabLoad: 'Loading', tabPages: 'Pages', tabReq: 'Requests', tabFn: 'Functions', tabBg: 'Background',
    pages: { start: 'Home', search: 'Search', library: 'Library', playlist: 'Playlist', album: 'Album', artist: 'Artist', full: 'Now playing', lyrics: 'Lyrics', other: 'Other' },
    open: 'Open {0}: {1}', ofWait: ', of which {0} waiting for {1} request(s)', chained: ' ({0} in a row)', measured: ' · measured {0}×',
    brReq: 'Request {0}: {1}× {2} each, {3} in total', brDup: ', {0}× duplicated', brFn: 'Function {0}: {1}× {2} each, {3} in total', brBg: 'In the background "{0}": called {1}×, {2} in total',
    brLong: 'Stutter: blocked {0}× for more than 50 ms, {1} in total',
    file: 'File', time: 'Time', sent: 'Transferred', packed: 'Compressed', raw: 'Unpacked', source: 'Source', fromCache: 'cache', checked: 'cache (revalidated)', fresh: 'downloaded',
    first: 'Page load until the first visible view: {0}', noFirst: 'The time to the first view is only measured if measuring was already on when the page loaded: start measuring and reload.',
    noLoad: 'No file details yet (they appear once a page was opened while measuring).',
    page: 'Page', count: 'Count', median: 'Median', total: 'Total', max: 'Maximum', p95: 'Slowest 5 %', wait: 'Waiting for server', build: 'Building in browser', reqs: 'Requests', chain: 'In a row', dom: 'DOM elements', list: 'Largest list',
    endpoint: 'Endpoint', bytes: 'Data', errors: 'Errors', parallel: 'Parallel', dup: 'Duplicates', server: 'Server: total / database / file / Spotify', caller: 'Called by',
    fn: 'Function', timer: 'Timer / observer', every: 'Interval', perMin: 'Time per minute', callsMin: 'Calls per minute', event: 'on change',
    methodLong: 'Stutter measured with PerformanceObserver "longtask"', methodTimer: 'Stutter measured by the delay of a 100 ms timer (this browser has no "longtask"; durations are up to 100 ms too low)', longLine: '{0} stutters, {1} in total, longest {2}',
    serverAdmin: 'Server (administrators only)', dataFiles: 'Data files of the plugin', gapTask: 'Last run of "Measure gaps": {0}', never: 'never',
    compare: 'Comparison with the remembered test run', before: 'Before', after: 'After', change: 'Change', same: 'same', faster: 'faster', slower: 'slower',
    running: 'Test run {0}/{1}: {2}', done: 'Test run finished', aborted: 'Test run cancelled', noTargets: 'Test run not possible: no music found.', lastTest: 'Last test run (median of 3)'
  };
  // Zeitgeber: Name im Messkern -> [Funktion, Datei, englischer Name]
  var TIMERS = {
    'Waechter': ['guard', 'musiclook.js', 'Watchdog'], 'pollJam': ['pollJam', 'musiclook.js', 'pollJam'], 'Jam-Meldung': ['reportTick', 'musiclook.js', 'Jam report'],
    'Seiten-Beobachter (body)': ['init / MutationObserver', 'musiclook.js', 'Page observer (body)'], 'Konto-Wechsel prüfen': ['OFF.watch', 'musiclookapp.js', 'Account switch check'],
    'Lücken überspringen': ['gapTick', 'musiclookapp.js', 'Skip silence'], 'Fortschrittsbalken': ['progress', 'musiclookapp.js', 'Progress bar'], 'Download-Anzeige': ['paint', 'musiclookapp.js', 'Download display'],
    'Wiedergabe melden': ['report', 'musiclookapp.js', 'Playback report'], 'Verbindung prüfen': ['probe', 'musiclookapp.js', 'Connection check'], 'Player-Abfrage': ['poll', 'musiclookapp.js', 'Player poll'],
    'Kopfzeilen-Beobachter': ['layout', 'musiclookapp.js', 'Header observer']
  };
  var PAGEFN = { start: 'renderHome', search: 'renderSearch', library: 'renderLibrary', playlist: 'showPlaylistDetail', album: 'showAlbumDetail', artist: 'showArtistDetail', full: 'openFull', lyrics: 'openLyricsPanel / openLyricsFull' };
  function timerName(n) { var x = TIMERS[n]; return x && !DE ? x[2] : n; }

  function f(text) { var a = arguments; return text.replace(/\{(\d)\}/g, function (m, i) { return a[+i + 1]; }); }
  function num(v, digits) { return (+v || 0).toLocaleString(DE ? 'de-DE' : 'en-US', { maximumFractionDigits: digits || 0 }); }
  function ms(v) { v = +v || 0; return v >= 1000 ? num(v / 1000, 1) + ' s' : num(v, v < 10 ? 1 : 0) + ' ms'; }
  function size(v) { v = +v || 0; return v >= 1048576 ? num(v / 1048576, 1) + ' MB' : v >= 1024 ? num(v / 1024) + ' KB' : num(v) + ' B'; }
  function sum(a) { return a.reduce(function (s, v) { return s + v; }, 0); }
  function quantile(a, q) {
    if (!a.length) return 0;
    var b = a.slice().sort(function (x, y) { return x - y; });
    return b[Math.max(0, Math.ceil(q * b.length) - 1)];
  }
  function median(a) {
    if (!a.length) return 0;
    var b = a.slice().sort(function (x, y) { return x - y; }), h = b.length >> 1;
    return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2;
  }
  function group(list) {
    var map = {}, out = [];
    list.forEach(function (e) {
      if (!map[e.n]) { map[e.n] = []; out.push(e.n); }
      map[e.n].push(e);
    });
    return out.map(function (n) { return { n: n, list: map[n] }; });
  }
  function serverTimes(list) {
    var t = { total: [], db: [], file: [], spotify: [] };
    list.forEach(function (e) {
      String(e.st || '').split(',').forEach(function (part) {
        var m = /^\s*(total|db|file|spotify);dur=([\d.]+)/.exec(part);
        if (m) t[m[1]].push(+m[2]);
      });
    });
    return t.total.length ? { total: median(t.total), db: median(t.db), file: median(t.file), spotify: median(t.spotify) } : null;
  }

  /* ---------- Auswertung ---------- */
  function analyse(d) {
    var req = group(d.e.filter(function (e) { return e.k === 'req'; })).map(function (g) {
      var t = g.list.map(function (e) { return e.d; });
      var callers = [];
      g.list.forEach(function (e) { if (e.f && callers.indexOf(e.f) < 0 && callers.length < 3) callers.push(e.f); });
      return { n: g.n, c: g.list.length, median: median(t), p95: quantile(t, 0.95), max: Math.max.apply(null, t), total: sum(t),
        bytes: sum(g.list.map(function (e) { return e.b; })), err: g.list.filter(function (e) { return e.err !== undefined; }).length,
        dup: g.list.filter(function (e) { return e.dup; }).length, par: Math.max.apply(null, g.list.map(function (e) { return e.c || 1; })),
        server: serverTimes(g.list), f: callers.join(' | ') };
    });
    var pages = group(d.e.filter(function (e) { return e.k === 'page'; })).map(function (g) {
      var t = g.list.map(function (e) { return e.d; }), w = g.list.map(function (e) { return e.w; });
      var worst = g.list.reduce(function (a, b) { return b.d > a.d ? b : a; });
      var big = g.list.reduce(function (a, b) { return b.list > a.list ? b : a; });
      return { n: g.n, c: g.list.length, median: median(t), max: Math.max.apply(null, t), total: sum(t), wait: median(w),
        build: median(g.list.map(function (e) { return e.d - e.w; })), nr: Math.round(median(g.list.map(function (e) { return e.nr; }))),
        chain: Math.round(median(g.list.map(function (e) { return e.chain; }))), dom: Math.max.apply(null, g.list.map(function (e) { return e.dom; })),
        list: big.list, ln: big.ln, worst: worst };
    });
    var fns = [], bg = [], long = null;
    Object.keys(d.a).forEach(function (key) {
      var a = d.a[key];
      var row = { n: a.n, c: a.c, total: a.sum, max: a.max, median: median(a.s), x: a.x };
      if (a.k === 'fn') fns.push(row);
      else if (a.k === 'bg') bg.push(row);
      else long = { n: a.n, c: a.c, total: a.sum, max: a.max, median: median(a.s) };
    });
    return { req: req, pages: pages, fns: fns, bg: bg, long: long, minutes: Math.max(d.ms || 0, 1000) / 60000 };
  }
  // Alle Messpunkte in einer Liste, groesste Gesamtzeit zuerst (Gesamtzeit = Dauer mal Anzahl)
  function brakes(a) {
    var out = [];
    a.pages.forEach(function (p) {
      var text = f(S.open, S.pages[p.n] || p.n, ms(p.median));
      if (p.nr) text += f(S.ofWait, ms(p.wait), p.nr) + (p.chain > 1 ? f(S.chained, p.chain) : '');
      out.push({ kind: S.page, name: S.pages[p.n] || p.n, text: text + f(S.measured, p.c), total: p.total, c: p.c, median: p.median, max: p.max, fn: PAGEFN[p.n] || '–', file: 'musiclookapp.js' });
    });
    a.req.forEach(function (r) {
      var caller = r.f.split(' | ')[0];
      out.push({ kind: S.reqs, name: r.n, text: f(S.brReq, r.n, r.c, ms(r.median), ms(r.total)) + (r.dup ? f(S.brDup, r.dup) : ''), total: r.total, c: r.c, median: r.median, max: r.max,
        fn: caller || 'call', file: caller.indexOf('musiclookapp.js') >= 0 ? 'musiclookapp.js' : 'musiclook.js' });
    });
    a.fns.forEach(function (x) {
      out.push({ kind: S.fn, name: x.n, text: f(S.brFn, x.n, x.c, ms(x.median), ms(x.total)), total: x.total, c: x.c, median: x.median, max: x.max, fn: x.n, file: x.x });
    });
    a.bg.forEach(function (x) {
      var m = TIMERS[x.n] || ['–', '–'];
      out.push({ kind: S.tabBg, name: timerName(x.n), text: f(S.brBg, timerName(x.n), x.c, ms(x.total)), total: x.total, c: x.c, median: x.median, max: x.max, fn: m[0], file: m[1] });
    });
    if (a.long) out.push({ kind: 'Longtask', name: '> 50 ms', text: f(S.brLong, a.long.c, ms(a.long.total)), total: a.long.total, c: a.long.c, median: a.long.median, max: a.long.max, fn: '–', file: '–' });
    return out.sort(function (x, y) { return y.total - x.total; });
  }
  function light(a) {
    if (!a.pages.length && !a.req.length && !a.fns.length) return 'grey';
    var page = Math.max.apply(null, [0].concat(a.pages.map(function (p) { return p.median; })));
    var slow = Math.max.apply(null, [0].concat(a.req.map(function (r) { return r.p95; })));
    var blocked = a.long ? a.long.total / (a.minutes * 60000) : 0;
    if (page >= 2000 || slow >= 3000 || blocked >= 0.1) return 'red';
    if (page >= 1000 || slow >= 1000 || blocked >= 0.03) return 'yellow';
    return 'green';
  }

  /* ---------- Gemerkte Testlaeufe ---------- */
  function stored(key, value) {
    try {
      if (value === undefined) return JSON.parse(window.localStorage.getItem(key) || 'null');
      if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { return null; }
    return value;
  }
  // Zeilen {page, before, after, percent}; unter 10 % gilt als gleich
  function comparison() {
    var ref = stored(REF), last = stored(LAST);
    if (!ref || !last || ref.at === last.at) return null;
    return Object.keys(last.pages).filter(function (k) { return ref.pages[k] != null; }).map(function (k) {
      var before = ref.pages[k], after = last.pages[k];
      var percent = before ? Math.round((after - before) / before * 100) : 0;
      return { page: k, before: before, after: after, percent: percent, text: Math.abs(percent) < 10 ? S.same : (percent > 0 ? '+' : '') + percent + ' % ' + (percent > 0 ? S.slower : S.faster) };
    });
  }

  /* ---------- Server (ohne Messung, damit die Ansicht ihre eigenen Abfragen nicht mitzaehlt) ---------- */
  function ask(path, params) {
    var c = ML.client();
    return Promise.resolve(c.ajax({ type: 'GET', url: c.getUrl(path, params || undefined), dataType: 'json' })).then(function (res) {
      return res && typeof res.status === 'number' && res.json ? res.json() : res;
    }).then(null, function () { return null; });
  }
  function serverInfo() {
    var c = ML.client();
    var counts = ['Audio', 'MusicAlbum', 'Playlist'].map(function (type) {
      return ask('Items', { userId: c.getCurrentUserId(), IncludeItemTypes: type, Recursive: true, Limit: 0 }).then(function (r) { return r && r.TotalRecordCount != null ? r.TotalRecordCount : '?'; });
    });
    var admin = Promise.resolve(c.getCurrentUser ? c.getCurrentUser() : null).then(function (u) { return !!(u && u.Policy && u.Policy.IsAdministrator); }, function () { return false; });
    return Promise.all([ask('System/Info/Public'), Promise.all(counts), admin.then(function (yes) {
      return yes ? Promise.all([ask('MusicLook/Perf/Server'), ask('ScheduledTasks')]) : null;
    })]).then(function (r) {
      var out = { jellyfin: String((r[0] && r[0].Version) || '?').replace(/[^\d.]/g, '') || '?', titles: r[1][0], albums: r[1][1], playlists: r[1][2], admin: null };
      if (r[2]) {
        var task = (r[2][1] || []).filter(function (x) { return x.Key === 'MusicLookGapScan'; })[0];
        var run = task && task.LastExecutionResult;
        out.admin = { files: ((r[2][0] && r[2][0].files) || []).map(function (x) { return { name: x.name, bytes: x.bytes }; }),
          gap: run ? (Date.parse(run.EndTimeUtc) - Date.parse(run.StartTimeUtc)) : null };
      }
      return out;
    });
  }
  function browserName() {
    var ua = navigator.userAgent || '';
    var list = [['Edge', /Edg(?:e|A|iOS)?\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Samsung Internet', /SamsungBrowser\/(\d+)/], ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/], ['Chrome', /(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+).*Safari/]];
    for (var i = 0; i < list.length; i++) { var m = list[i][1].exec(ua); if (m) return list[i][0] + ' ' + m[1]; }
    return '?';
  }
  function deviceType() {
    var ua = navigator.userAgent || '';
    var os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iOS/iPadOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '?';
    var w = window.innerWidth;
    return (w < 700 ? (DE ? 'Handy' : 'phone') : w < 1100 ? 'Tablet' : 'Computer') + ', ' + os + ', ' + w + '×' + window.innerHeight;
  }

  /* ---------- Bericht (Markdown) ---------- */
  function table(head, rows) {
    var cell = function (v) { return String(v).replace(/\|/g, '\\|'); };
    return ['| ' + head.join(' | ') + ' |', '|' + head.map(function () { return ' --- '; }).join('|') + '|']
      .concat(rows.map(function (r) { return '| ' + r.map(cell).join(' | ') + ' |'; })).join('\n');
  }
  function serverText(s) { return s ? [s.total, s.db, s.file, s.spotify].map(function (v) { return ms(v); }).join(' / ') : '–'; }
  function loadRows(d) {
    return Object.keys(d.load || {}).sort().map(function (name) {
      var x = d.load[name];
      var source = !x.body && !x.transfer ? '?' : !x.transfer ? S.fromCache : x.transfer < x.body ? S.checked : S.fresh;
      return [name, ms(x.ms), size(x.transfer), x.full > x.body ? size(x.body) : (DE ? 'nein' : 'no'), size(x.full), source];
    });
  }
  function timeline(page) {
    var before = [];
    return (page.req || []).map(function (r) {
      // nacheinander: beginnt erst, nachdem eine fruehere Anfrage fertig war
      var after = before.some(function (e) { return r.s >= e; });
      before.push(r.s + r.d);
      var marks = [];
      if (after) marks.push(DE ? 'nacheinander' : 'in a row');
      if (r.dup) marks.push(DE ? 'DOPPELT' : 'DUPLICATE');
      return '+' + String(r.s) + ' ms  ' + r.n + '  (' + ms(r.d) + ')' + (marks.length ? '  [' + marks.join(', ') + ']' : '') + (r.f ? '  <- ' + r.f : '');
    }).join('\n');
  }
  function report(info) {
    var d = perf.data(), a = analyse(d), out = [];
    var add = function (text) { out.push(text); };
    add('# Music Look – ' + (DE ? 'Leistungsbericht' : 'performance report'));
    add('');
    [[DE ? 'Zeitpunkt' : 'Time', new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'],
      ['Plugin', ML.scriptVersion()], ['Jellyfin', info.jellyfin], ['Browser', browserName()], [DE ? 'Gerät' : 'Device', deviceType()],
      [DE ? 'Titel / Alben / Playlists' : 'Tracks / albums / playlists', info.titles + ' / ' + info.albums + ' / ' + info.playlists],
      [DE ? 'Messmethode' : 'Method', (d.method === 'timer' ? S.methodTimer : S.methodLong) + (DE ? '; Seiten: Klick bis 300 ms Ruhe ohne offene Anfrage' : '; pages: click until 300 ms quiet with no open request')],
      [DE ? 'Messdauer / Einträge' : 'Measured time / entries', ms(d.ms) + ' / ' + d.e.length]
    ].forEach(function (x) { add('- ' + x[0] + ': ' + x[1]); });
    add('');
    add('## ' + (DE ? 'Die 15 größten Bremsen' : 'The 15 biggest brakes'));
    add('');
    add(table(['#', DE ? 'Art' : 'Kind', 'Name', S.total, S.count, S.median, S.max, S.fn, S.file],
      brakes(a).slice(0, 15).map(function (b, i) { return [i + 1, b.kind, b.name, ms(b.total), b.c, ms(b.median), ms(b.max), b.fn, b.file]; })));
    add('');
    add('## ' + S.tabPages);
    add('');
    add(table([S.page, S.count, S.median, S.max, S.wait, S.build, S.reqs, S.chain, S.dom, S.list],
      a.pages.slice().sort(function (x, y) { return y.total - x.total; }).map(function (p) {
        return [S.pages[p.n] || p.n, p.c, ms(p.median), ms(p.max), ms(p.wait), ms(p.build), p.nr, p.chain, num(p.dom), num(p.list) + ' (' + p.ln + ')'];
      })));
    add('');
    add('## ' + S.tabReq);
    add('');
    add(table([S.endpoint, S.count, S.total, S.median, S.p95, S.max, S.bytes, S.errors, S.parallel, S.dup, S.server, S.caller],
      a.req.slice().sort(function (x, y) { return y.total - x.total; }).slice(0, 40).map(function (r) {
        return [r.n, r.c, ms(r.total), ms(r.median), ms(r.p95), ms(r.max), size(r.bytes), r.err, r.par, r.dup, serverText(r.server), r.f || '–'];
      })));
    add('');
    add('## ' + S.tabBg);
    add('');
    add(table([S.timer, S.every, S.callsMin, S.perMin, S.max, S.fn, S.file],
      a.bg.slice().sort(function (x, y) { return y.total - x.total; }).map(function (x) {
        var m = TIMERS[x.n] || ['–', '–'];
        return [timerName(x.n), x.x ? ms(x.x) : S.event, num(x.c / a.minutes, 1), ms(x.total / a.minutes), ms(x.max), m[0], m[1]];
      })));
    add('');
    add(a.long ? f(S.longLine, a.long.c, ms(a.long.total), ms(a.long.max)) : f(S.longLine, 0, ms(0), ms(0)));
    add('');
    add('## ' + S.tabLoad);
    add('');
    add(table([S.file, S.time, S.sent, S.packed, S.raw, S.source], loadRows(d)));
    add('');
    add(d.first ? f(S.first, ms(d.first)) : S.noFirst);
    if (info.admin) {
      add('');
      add('## ' + S.serverAdmin);
      add('');
      add(table([S.file, S.bytes], info.admin.files.map(function (x) { return [x.name, size(x.bytes)]; })));
      add('');
      add(f(S.gapTask, info.admin.gap === null ? S.never : ms(info.admin.gap)));
    }
    var slow = a.pages.slice().sort(function (x, y) { return y.worst.d - x.worst.d; })[0];
    if (slow) {
      add('');
      add('## ' + (DE ? 'Zeitachse der langsamsten Seite: ' : 'Timeline of the slowest page: ') + (S.pages[slow.n] || slow.n) + ' (' + ms(slow.worst.d) + ')');
      add('');
      add('```');
      add(timeline(slow.worst) || (DE ? 'keine Anfragen' : 'no requests'));
      add('```');
    }
    var last = stored(LAST), cmp = comparison();
    if (last) {
      add('');
      add('## ' + S.lastTest);
      add('');
      add(table([S.page, S.median], Object.keys(last.pages).map(function (k) { return [S.pages[k] || k, ms(last.pages[k])]; })));
    }
    if (cmp) {
      add('');
      add('## ' + S.compare);
      add('');
      add(table([S.page, S.before, S.after, S.change], cmp.map(function (c) { return [S.pages[c.page] || c.page, ms(c.before), ms(c.after), c.text]; })));
    }
    add('');
    add('## ' + (DE ? 'Auftrag an die KI' : 'Task for the AI'));
    add('');
    (DE ? [
      'Du beschleunigst das Jellyfin-Plugin „Music Look“ anhand dieses Berichts (Quelltext: Web/musiclook.js, Web/musiclookapp.js, Api/MusicLookController.cs).',
      '1. Beginne mit der größten Bremse (Nummer 1 oben).',
      '2. Belege die Ursache im Code (Datei, Funktion, Zeile), bevor du etwas änderst. Keine Vermutungen als Tatsache ausgeben.',
      '3. Ändere immer nur eine Sache.',
      '4. Danach neuer Testlauf und Vergleich; erst dann die nächste Bremse.',
      '5. Entferne keine Funktion und ändere nichts am Aussehen oder Verhalten.'
    ] : [
      'You speed up the Jellyfin plugin "Music Look" based on this report (source: Web/musiclook.js, Web/musiclookapp.js, Api/MusicLookController.cs).',
      '1. Start with the biggest brake (number 1 above).',
      '2. Prove the cause in the code (file, function, line) before changing anything. Do not present guesses as facts.',
      '3. Change only one thing at a time.',
      '4. Then run a new test run and compare; only then take the next brake.',
      '5. Do not remove any feature and do not change look or behaviour.'
    ]).forEach(add);
    add('');
    return out.join('\n');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var box = document.createElement('textarea');
      box.value = text; box.setAttribute('readonly', ''); box.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
      document.body.appendChild(box); box.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      box.remove();
      if (ok) resolve(); else reject(new Error('copy'));
    });
  }
  function saveFile(text) {
    var url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' })), link = document.createElement('a');
    link.href = url; link.download = 'musiclook-leistung-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.md';
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  /* ---------- Testlauf ---------- */
  var running = false;
  function wait(t) { return new Promise(function (r) { setTimeout(r, t); }); }
  // Oeffnet jede Seite 3-mal, merkt den Median je Seite. Startet keine Musik und aendert keine Daten.
  function testRun(opts) {
    if (running || !ML.app || !ML.app.perfTargets) return Promise.resolve(null);
    running = true;
    var wasOn = perf.on(), stop = false, back = location.hash;
    var bar = el('div', 'ml-perf-bar'), label = el('span'), cancel = button('ml-pill ml-flat', S.cancel);
    bar.appendChild(label); bar.appendChild(cancel); document.body.appendChild(bar);
    cancel.addEventListener('click', function () { stop = true; });
    if (!wasOn) perf.start(false);
    perf.testing = true;
    var times = {};
    function once(step) {
      return new Promise(function (resolve) {
        var finished = false;
        function done(entry) {
          if (finished) return;
          finished = true; clearTimeout(limit); perf.onPage(null);
          if (entry) (times[step.type] = times[step.type] || []).push(entry.d);
          resolve();
        }
        var limit = setTimeout(function () { done(null); }, (opts && opts.timeout) || 20000);
        perf.onPage(function (entry) { if (entry.n === step.type) done(entry); });
        ML.app.perfOpen(step);
      });
    }
    var result = ML.app.perfTargets().then(function (steps) {
      if (steps.length < 2) { toast(S.noTargets); return null; }
      var queue = [];
      for (var i = 0; i < 3; i++) queue = queue.concat(steps);
      return queue.reduce(function (chain, step, i) {
        return chain.then(function () {
          if (stop) return null;
          label.textContent = f(S.running, i + 1, queue.length, S.pages[step.type] || step.type);
          return once(step).then(function () { return wait((opts && opts.pause) || 600); });
        });
      }, Promise.resolve()).then(function () {
        if (stop) { toast(S.aborted); return null; }
        var pages = {};
        Object.keys(times).forEach(function (k) { pages[k] = Math.round(median(times[k])); });
        toast(S.done);
        return stored(LAST, { at: Date.now(), pages: pages });
      });
    });
    function cleanup() {
      perf.testing = false;
      perf.data();   // speichern
      if (!wasOn) perf.stop();
      running = false;
      bar.remove();
      if (location.hash !== back) location.hash = back;
    }
    return result.then(function (r) { cleanup(); return r; }, function (e) { cleanup(); if (window.console) console.warn('Music Look Testlauf', e); toast(S.noTargets); return null; });
  }

  /* ---------- Ansicht ---------- */
  var current = null, tab = 'pages', sortBy = {};
  function open() {
    if (current) return;
    var ui = ML.app && ML.app.sheet ? ML.app.sheet({ cls: 'ml-tall ml-perf', title: S.title, onClose: function () { current = null; } }) : ML.openSheet(S.title);
    current = ui;
    ui.info = null;
    render();
    serverInfo().then(function (info) { if (current === ui) { ui.info = info; render(); } });
  }
  function close() { if (current) { current.close(); current = null; } }
  function act(row, label, cls, run) {
    var b = button('ml-pill ' + (cls || 'ml-flat'), label);
    b.addEventListener('click', run);
    row.appendChild(b);
    return b;
  }
  // Tabelle; Spalten: [Ueberschrift, Text(Zeile), Zahl zum Sortieren(Zeile)]
  function grid(id, cols, rows) {
    var wrap = el('div', 'ml-perf-scroll'), t = el('table', 'ml-perf-table'), head = el('tr');
    var by = sortBy[id];
    var sorted = rows.slice();
    if (by !== undefined && cols[by]) {
      sorted.sort(function (a, b) {
        var x = cols[by][2] ? cols[by][2](a) : cols[by][1](a), y = cols[by][2] ? cols[by][2](b) : cols[by][1](b);
        return typeof x === 'number' ? y - x : String(x).localeCompare(String(y));
      });
    } else sorted.sort(function (a, b) { return (b.total || 0) - (a.total || 0); });
    cols.forEach(function (c, i) {
      var th = el('th'), b = button('ml-perf-sort' + (by === i ? ' ml-on' : ''), c[0]);
      b.addEventListener('click', function () { sortBy[id] = i; render(); });
      th.appendChild(b); head.appendChild(th);
    });
    t.appendChild(head);
    sorted.forEach(function (r) {
      var tr = el('tr');
      cols.forEach(function (c) { tr.appendChild(el('td', null, String(c[1](r)))); });
      t.appendChild(tr);
    });
    wrap.appendChild(t);
    return wrap;
  }
  function num1(key) { return function (r) { return r[key] || 0; }; }
  function msCol(label, key) { return [label, function (r) { return ms(r[key]); }, num1(key)]; }
  function nCol(label, key) { return [label, function (r) { return num(r[key]); }, num1(key)]; }

  function render() {
    var ui = current;
    if (!ui) return;
    var top = ui.sheet.scrollTop;
    var d = perf.data(), a = analyse(d), box = el('div', 'ml-perf-box');
    box.appendChild(el('h3', 'ml-sheet-title', S.title));
    box.appendChild(el('div', 'ml-sheet-sub', (perf.on() ? S.on : S.off) + ' · ' + S.local));

    var row = el('div', 'ml-perf-actions');
    act(row, perf.on() ? S.stop : S.start, 'ml-primary', function () { if (perf.on()) perf.stop(); else perf.start(); render(); });
    act(row, S.reset, null, function () { perf.reset(); stored(LAST, null); render(); });   // der gemerkte Vergleich bleibt
    act(row, S.test, null, function () {
      close();
      testRun().then(function () { open(); });
    });
    act(row, S.remember, null, function () {
      var last = stored(LAST);
      if (!last) { toast(S.needTest); return; }
      stored(REF, last); toast(S.remembered); render();
    });
    var text = ui.info ? report(ui.info) : null;   // fertig vor dem Tippen: Kopieren braucht die direkte Benutzeraktion
    act(row, S.copy, null, function () { if (text) copyText(text).then(function () { toast(S.copied); }, function () { toast(S.copyFail); }); }).disabled = !text;
    act(row, S.save, null, function () { if (text) saveFile(text); }).disabled = !text;
    box.appendChild(row);

    var color = light(a), lamp = el('div', 'ml-perf-light ml-perf-' + color);
    lamp.appendChild(el('span', 'ml-perf-dot'));
    lamp.appendChild(el('span', null, S[color]));
    box.appendChild(lamp);

    var worst = brakes(a).slice(0, 5);
    if (!worst.length) box.appendChild(el('p', 'ml-sheet-note', S.empty));
    else {
      box.appendChild(el('div', 'ml-subtitle', S.brakes));
      var ol = el('ol', 'ml-perf-brakes');
      worst.forEach(function (b) { ol.appendChild(el('li', null, b.text)); });
      box.appendChild(ol);
    }
    var last = stored(LAST), cmp = comparison();
    if (cmp) {
      box.appendChild(el('div', 'ml-subtitle', S.compare));
      box.appendChild(grid('cmp', [[S.page, function (r) { return S.pages[r.page] || r.page; }], msCol(S.before, 'before'), msCol(S.after, 'after'), [S.change, function (r) { return r.text; }, num1('percent')]], cmp));
    } else if (last) {
      box.appendChild(el('div', 'ml-subtitle', S.lastTest));
      box.appendChild(grid('last', [[S.page, function (r) { return S.pages[r.page] || r.page; }], msCol(S.median, 'median')],
        Object.keys(last.pages).map(function (k) { return { page: k, median: last.pages[k] }; })));
    }

    var tabs = el('div', 'ml-perf-tabs');
    [['load', S.tabLoad], ['pages', S.tabPages], ['req', S.tabReq], ['fn', S.tabFn], ['bg', S.tabBg]].forEach(function (x) {
      var b = button('ml-pill ' + (tab === x[0] ? 'ml-primary' : 'ml-flat'), x[1]);
      b.addEventListener('click', function () { tab = x[0]; render(); });
      tabs.appendChild(b);
    });
    box.appendChild(tabs);

    var str = function (label, key) { return [label, function (r) { return r[key]; }]; };
    if (tab === 'load') {
      var rows = loadRows(d).map(function (r) { return { c: r, total: (d.load[r[0]] || {}).ms }; });
      if (rows.length) box.appendChild(grid('load', [S.file, S.time, S.sent, S.packed, S.raw, S.source].map(function (label, i) {
        return [label, function (r) { return r.c[i]; }, i === 1 ? function (r) { return r.total; } : null];
      }), rows));
      else box.appendChild(el('p', 'ml-sheet-note', S.noLoad));
      box.appendChild(el('p', 'ml-sheet-note', d.first ? f(S.first, ms(d.first)) : S.noFirst));
      if (ui.info && ui.info.admin) {
        box.appendChild(el('div', 'ml-subtitle', S.serverAdmin));
        box.appendChild(el('p', 'ml-sheet-note', S.dataFiles + ': ' + (ui.info.admin.files.map(function (x) { return x.name + ' ' + size(x.bytes); }).join(', ') || '–')));
        box.appendChild(el('p', 'ml-sheet-note', f(S.gapTask, ui.info.admin.gap === null ? S.never : ms(ui.info.admin.gap))));
      }
    } else if (tab === 'pages') {
      box.appendChild(grid('pages', [[S.page, function (r) { return S.pages[r.n] || r.n; }], msCol(S.total, 'total'), nCol(S.count, 'c'), msCol(S.median, 'median'), msCol(S.wait, 'wait'), msCol(S.build, 'build'),
        msCol(S.max, 'max'), nCol(S.reqs, 'nr'), nCol(S.chain, 'chain'), nCol(S.dom, 'dom'), [S.list, function (r) { return num(r.list) + ' (' + r.ln + ')'; }, num1('list')]], a.pages));
    } else if (tab === 'req') {
      box.appendChild(grid('req', [str(S.endpoint, 'n'), msCol(S.total, 'total'), nCol(S.count, 'c'), msCol(S.median, 'median'), msCol(S.p95, 'p95'), msCol(S.max, 'max'),
        [S.bytes, function (r) { return size(r.bytes); }, num1('bytes')], nCol(S.errors, 'err'), nCol(S.parallel, 'par'), nCol(S.dup, 'dup'),
        [S.server, function (r) { return serverText(r.server); }, function (r) { return r.server ? r.server.total : 0; }], str(S.caller, 'f')], a.req));
    } else if (tab === 'fn') {
      box.appendChild(grid('fn', [str(S.fn, 'n'), msCol(S.total, 'total'), nCol(S.count, 'c'), msCol(S.median, 'median'), msCol(S.max, 'max'), str(S.file, 'x')], a.fns));
    } else {
      box.appendChild(grid('bg', [[S.timer, function (r) { return timerName(r.n); }], msCol(S.total, 'total'), [S.every, function (r) { return r.x ? ms(r.x) : S.event; }, num1('x')],
        [S.callsMin, function (r) { return num(r.c / a.minutes, 1); }, num1('c')], [S.perMin, function (r) { return ms(r.total / a.minutes); }, num1('total')], msCol(S.max, 'max')], a.bg));
      box.appendChild(el('p', 'ml-sheet-note', (a.long ? f(S.longLine, a.long.c, ms(a.long.total), ms(a.long.max)) : f(S.longLine, 0, ms(0), ms(0))) + '. ' + (d.method === 'timer' ? S.methodTimer : S.methodLong) + '.'));
    }
    var closeRow = el('div', 'ml-sheet-actions');
    act(closeRow, S.close, null, close);
    box.appendChild(closeRow);

    if (ui.box) ui.sheet.removeChild(ui.box);
    else if (ui.sheet.firstChild) ui.sheet.textContent = '';   // einfaches Sheet bringt schon eine Ueberschrift mit
    ui.box = box;
    ui.sheet.appendChild(box);
    ui.sheet.scrollTop = top;
  }

  ML.perfView = { open: open, close: close, testRun: testRun, report: report, analyse: analyse, brakes: brakes, comparison: comparison, info: serverInfo };
})();
