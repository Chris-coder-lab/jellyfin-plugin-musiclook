/* Music Look: Seite "Downloads" mit Speicheranzeige.
   Wird erst bei Bedarf geladen (part() in musiclookapp.js); S enthaelt die Helfer der App. */
(function () {
  'use strict';
  var ML = window.MusicLook;
  if (!ML || !ML.app) return;

  ML.app.define('downloads', function (S) {
    var el = S.el, btn = S.btn, toast = S.toast, Net = S.Net, t = S.t, countText = S.countText, iconBtn = S.iconBtn, go = S.go, cover = S.cover,
      MLOff = S.MLOff, confirmSheet = S.confirmSheet, OFF = S.OFF, leaveDetail = S.leaveDetail, state = S.state, fmtBytes = S.fmtBytes, OFFV = S.OFFV,
      OFFPLAY = S.OFFPLAY;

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

    return { showDownloadsPage: showDownloadsPage };
  });
})();
