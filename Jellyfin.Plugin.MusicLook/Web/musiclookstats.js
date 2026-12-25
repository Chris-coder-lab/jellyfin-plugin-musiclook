/* Music Look: Seite "Statistik".
   Wird erst bei Bedarf geladen (part() in musiclookapp.js); S enthaelt die Helfer der App. */
(function () {
  'use strict';
  var ML = window.MusicLook;
  if (!ML || !ML.app) return;

  ML.app.define('stats', function (S) {
    var el = S.el, btn = S.btn, toast = S.toast, nid = S.nid, t = S.t, firstArtist = S.firstArtist, itemImg = S.itemImg, serverId = S.serverId, go = S.go,
      cover = S.cover, getItems = S.getItems, loaderEl = S.loaderEl, playIds = S.playIds, Listen = S.Listen, autoStatsOn = S.autoStatsOn,
      setAutoStats = S.setAutoStats, confirmSheet = S.confirmSheet, state = S.state, failNote = S.failNote, chipRow = S.chipRow,
      musicLibsOnly = S.musicLibsOnly, auxShell = S.auxShell;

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

    return { Stats: Stats };
  });
})();
