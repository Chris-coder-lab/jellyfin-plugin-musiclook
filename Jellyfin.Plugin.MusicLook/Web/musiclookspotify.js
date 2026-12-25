/* Music Look: Spotify-Import und -Abgleich, Playlist als M3U.
   Wird erst bei Bedarf geladen (part() in musiclookapp.js); S enthaelt die Helfer der App. */
(function () {
  'use strict';
  var ML = window.MusicLook;
  if (!ML || !ML.app) return;

  ML.app.define('spotify', function (S) {
    var ML = S.ML, timed = S.timed, tracked = S.tracked, el = S.el, btn = S.btn, toast = S.toast, uid = S.uid, nid = S.nid, authHeaders = S.authHeaders,
      Net = S.Net, call = S.call, t = S.t, icon = S.icon, add = S.add, debounce = S.debounce, firstArtist = S.firstArtist, itemImg = S.itemImg,
      serverId = S.serverId, go = S.go, cover = S.cover, Store = S.Store, itemsOf = S.itemsOf, loaderEl = S.loaderEl, loadLibraries = S.loadLibraries,
      invalidatePlaylists = S.invalidatePlaylists, makeSheet = S.makeSheet, sheetTitle = S.sheetTitle, createPlaylistWith = S.createPlaylistWith,
      addToPlaylistIds = S.addToPlaylistIds, Taste = S.Taste, postText = S.postText, imageFileToJpeg = S.imageFileToJpeg, chipLibIds = S.chipLibIds,
      perLibrary = S.perLibrary, SP_MISS = S.SP_MISS, spSrcSave = S.spSrcSave, spStatus = S.spStatus, spIsMissing = S.spIsMissing,
      spLoadDocNow = S.spLoadDocNow, spPlaylistIds = S.spPlaylistIds;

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

    function spToSrc(d) { return { title: d.t || '', artist: d.a || '', album: d.al || '', dur: d.d || 0, uri: d.u || '' }; }

    function spFromSrc(s) {
      var o = { t: s.title, a: s.artist || '', id: '' };
      if (s.album) o.al = s.album;
      if (s.dur) o.d = Math.round(s.dur);
      if (s.uri) o.u = s.uri;
      return o;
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

    return { SPCore: SPCore, spToSrc: spToSrc, spPickSheet: spPickSheet, spLinkTrack: spLinkTrack, spCheck: spCheck, spApply: spApply, openSpotifyImport: openSpotifyImport, spUpdateSheet: spUpdateSheet, spMoreSheet: spMoreSheet };
  });
})();
