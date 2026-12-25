/* Music Look: sofortiger Start. Laeuft vor allen anderen Scripts und zeigt den letzten Stand der Seite, bis die App bedienbar ist.
   Gespeichert wird nur der sichtbare Ausschnitt im Browser (localStorage), je Konto; gezeigt nur, solange dieses Konto angemeldet ist. */
(function () {
  'use strict';
  if (window.MLShot) return;
  var KEY = 'ml.shots', MAX = 3, MAX_BYTES = 250000, html = document.documentElement, added = [];

  // Einladung zur Jam (#/home?mljam=CODE) sofort merken: Jellyfin leitet zur Anmeldung um, evtl. bevor der Kern geladen ist (musiclook.js tritt bei)
  (function () {
    var h = location.hash || '', m = /(?:[?&]|%3F|%26)mljam(?:=|%3D)([A-Za-z0-9]{6})(?![A-Za-z0-9])/i.exec(h);
    if (!m) return;
    try {
      window.localStorage.setItem('ml.jamInvite', m[1].toUpperCase() + '|' + Date.now());
      window.history.replaceState(null, '', location.href.split('#')[0] + h.replace(/([?&])mljam=[^&]*&?/, '$1').replace(/(?:%3F|%26)mljam%3D[A-Za-z0-9]{6}/i, '').replace(/[?&]$/, ''));
    } catch (e) { /* der Kern versucht es noch einmal */ }
  })();

  function norm(id) { return String(id || '').replace(/-/g, '').toLowerCase(); }
  // Seite ohne Angaben, die den Inhalt nicht aendern
  function pageKey() {
    var p = String(location.hash || '').split('?');
    var q = (p[1] || '').split('&').filter(function (x) { return x && !/^(serverId|collectionType|mltrack|tab)=/i.test(x); }).sort().join('&');
    return (p[0] + '?' + q).toLowerCase();
  }
  function signedIn(user) {
    try {
      return (JSON.parse(window.localStorage.getItem('jellyfin_credentials') || '{}').Servers || []).some(function (s) { return s.AccessToken && norm(s.UserId) === user; });
    } catch (e) { return false; }
  }
  function load() { try { var a = JSON.parse(window.localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }

  // Nur Bild, nichts Ausfuehrbares: Scripts, Ereignis-Attribute und Adressen mit Schluessel fallen weg
  var SKIP = /^(script|style|link|iframe|object|embed|audio|video|form|base|meta)$/i;
  function clean(n) {
    if (SKIP.test(n.nodeName)) return false;
    Array.prototype.slice.call(n.attributes || []).forEach(function (a) {
      if (/^on|^id$|^href$|^xlink|^srcdoc$|^data-|^tabindex$|^aria-live$/i.test(a.name) || (a.name === 'src' && !/^(https?:)?\/\//i.test(a.value)) || /api_?key|token=|javascript:|blob:/i.test(a.value)) n.removeAttribute(a.name);
    });
    return true;
  }
  function cleanTree(n) {
    Array.prototype.slice.call(n.children).forEach(function (c) { if (clean(c)) cleanTree(c); else n.removeChild(c); });
    return n;
  }
  // Kopie des sichtbaren Teils; was ausserhalb des Bildschirms liegt, wird weggelassen
  function visible(n, w, h) {
    var c = n.cloneNode(false);
    if (!clean(c)) return null;
    if (/^svg$/i.test(n.nodeName)) return cleanTree(n.cloneNode(true));
    if (n.nodeName === 'IMG') { c.removeAttribute('loading'); c.setAttribute('decoding', 'sync'); }
    for (var k = n.firstChild; k; k = k.nextSibling) {
      if (k.nodeType === 3) { c.appendChild(k.cloneNode(false)); continue; }
      if (k.nodeType !== 1 || k.classList.contains('ml-mini')) continue;   // der Mini-Player zeigt immer den echten Stand
      var r = k.getBoundingClientRect();
      if (r.top >= h || r.left >= w || (r.bottom <= 0 && r.height) || (r.right <= 0 && r.width) || window.getComputedStyle(k).display === 'none') continue;
      var kc = visible(k, w, h);
      if (kc) c.appendChild(kc);
    }
    return c;
  }
  function save(root, user) {
    var box = visible(root, window.innerWidth, window.innerHeight);
    if (!box) return;
    var shot = { k: pageKey(), u: norm(user), w: window.innerWidth, h: window.innerHeight, c: root.className, s: root.getAttribute('style') || '', b: document.body.className.split(/\s+/).filter(function (x) { return /^ml-p-/.test(x); }), t: box.innerHTML };
    if (shot.t.length > MAX_BYTES) return;
    var all = load().filter(function (x) { return x.k !== shot.k || x.u !== shot.u; });
    all.unshift(shot);
    try { window.localStorage.setItem(KEY, JSON.stringify(all.slice(0, MAX))); } catch (e) { try { window.localStorage.removeItem(KEY); } catch (e2) { /* Speicher gesperrt */ } }
  }

  // Ohne gespeicherten Stand: Platzhalter in der Form der Seite
  function skeleton(detail) {
    var i, s = '<div class="ml-app-scroll"><div class="ml-app-content ml-sk">';
    if (detail) {
      s += '<div class="ml-sk-cover"></div><div class="ml-sk-line ml-sk-title"></div><div class="ml-sk-line"></div>';
      for (i = 0; i < 8; i++) s += '<div class="ml-sk-row"><i></i><b></b></div>';
    } else {
      s += '<div class="ml-sk-chips"><i></i><b></b><b></b><b></b></div><div class="ml-sk-quick">';
      for (i = 0; i < 8; i++) s += '<b></b>';
      for (s += '</div>', i = 0; i < 2; i++) s += '<div class="ml-sk-line ml-sk-title"></div><div class="ml-sk-tiles"><b></b><b></b><b></b><b></b><b></b><b></b><b></b></div>';
    }
    return s + '</div></div>';
  }
  function show() {
    if (!html.classList.contains('ml-cloak') || !document.body || document.getElementById('ml-shot')) return;
    var k = pageKey(), hit = load().filter(function (x) { return x && x.k === k && x.w === window.innerWidth && Math.abs(x.h - window.innerHeight) < 120 && signedIn(x.u); })[0];
    var box = document.createElement('div');
    if (hit) {
      var doc = new DOMParser().parseFromString('<body>' + hit.t, 'text/html');   // hier laeuft und laedt noch nichts
      cleanTree(doc.body);
      while (doc.body.firstChild) box.appendChild(document.adoptNode(doc.body.firstChild));
      box.className = String(hit.c); box.setAttribute('style', String(hit.s));
    } else { box.className = 'ml-app'; box.innerHTML = skeleton(k.indexOf('#/details') === 0); }
    box.id = 'ml-shot';
    box.setAttribute('aria-hidden', 'true');
    added = ['ml-music'].concat(hit && Array.isArray(hit.b) ? hit.b : []).filter(function (c) { return /^ml-[\w-]+$/.test(c) && !document.body.classList.contains(c); });
    added.forEach(function (c) { document.body.classList.add(c); });
    html.classList.add('ml-music');
    document.body.appendChild(box);
  }
  // keep: die App hat uebernommen, ihre Klassen bleiben
  function drop(keep) {
    var box = document.getElementById('ml-shot');
    if (!box) return;
    box.parentNode.removeChild(box);
    if (!keep) { added.forEach(function (c) { document.body.classList.remove(c); }); html.classList.remove('ml-music'); }
    added = [];
  }
  window.MLShot = { show: show, save: save, drop: drop, active: function () { return !!document.getElementById('ml-shot'); } };
  show();
})();
