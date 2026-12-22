/* Music Look - TV-Modus (Fire TV und andere Fernseher): Bedienung mit Steuerkreuz, Auswahltaste, Zurueck- und Medientasten.
   Wird von musiclookapp.js nur auf Fernsehern nachgeladen und bleibt auf Handy und Computer ungenutzt.
   Das Script liest nur die Seite und sendet nichts nach aussen. */
(function () {
  'use strict';
  if (window.MusicLookTV) return;

  var CANDIDATES = 'button, a[href], input, select, textarea, [tabindex], [role="button"], [role="slider"], [role="menuitem"]';
  var DIR_KEY = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  var DIR_CODE = { 37: 'left', 39: 'right', 38: 'up', 40: 'down' };
  var MEDIA_KEY = { MediaPlayPause: 'playpause', MediaPlay: 'play', MediaPause: 'pause', MediaTrackNext: 'next', MediaTrackPrevious: 'prev', MediaFastForward: 'fwd', MediaRewind: 'rew' };
  var MEDIA_CODE = { 179: 'playpause', 415: 'play', 19: 'pause', 176: 'next', 177: 'prev', 228: 'fwd', 227: 'rew' };
  var lastFocus = [];      // Fokus vor dem Oeffnen eines Dialogs, zum Zurueckspringen
  var lastMedia = { cmd: '', at: 0 };

  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function rectOf(n) { var r = n.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }

  // Nur das, was man sieht und bedienen kann.
  function usable(n) {
    if (n.disabled || n.hidden || n.getAttribute('tabindex') === '-1') return false;
    if (n.tagName === 'INPUT' && n.type === 'hidden') return false;
    if (n.closest && n.closest('[aria-hidden="true"], [inert]')) return false;
    var r = n.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    var cs = window.getComputedStyle(n);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    if (cs.opacity === '0' && document.activeElement !== n) return false;
    return true;
  }

  // Offene Dialoge, Menues und die grosse Wiedergabe fangen den Fokus: dahinter liegende Elemente sind nicht erreichbar.
  function scopeRoot() {
    var layers = qsa('.ml-backdrop');
    if (layers.length) return layers[layers.length - 1];
    var full = document.querySelector('.ml-full');
    if (full && !full.hidden && full.getBoundingClientRect().width > 0) return full;
    return document;
  }

  function candidates(root) {
    return qsa(CANDIDATES, root).filter(usable);
  }

  function overlap(a0, a1, b0, b1) { return Math.min(a1, b1) - Math.max(a0, b0); }

  // Naechstes Element in einer Richtung. Erst Elemente, die in der Querrichtung ueberlappen (gleiche Zeile bzw. Spalte), dann alle uebrigen mit Strafe fuer den Querabstand.
  function pick(cur, dir, list) {
    var c = rectOf(cur), horiz = dir === 'left' || dir === 'right', vertical = !horiz;
    var best = null, bestScore = Infinity, bestSame = null, bestSameScore = Infinity;
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      var inside = cur.contains(n), outer = n.contains(cur);
      if (n === cur || (outer && vertical)) continue;   // aus einer Zeile heraus geht es seitlich zur Zeile selbst, nie hoch/runter auf sie
      var r = rectOf(n);
      var d = horiz ? (dir === 'right' ? r.cx - c.cx : c.cx - r.cx) : (dir === 'down' ? r.cy - c.cy : c.cy - r.cy);
      if (d < 4) continue;
      // Das Ziel muss auch mit der Kante in Richtung liegen (Elemente innerhalb des aktuellen sind davon ausgenommen).
      var edge = dir === 'right' ? r.right - c.right : dir === 'left' ? c.left - r.left : dir === 'down' ? r.bottom - c.bottom : c.top - r.top;
      if (edge < 1 && !inside) continue;
      var cross = horiz ? Math.abs(r.cy - c.cy) : Math.abs(r.cx - c.cx);
      var ov = horiz ? overlap(c.top, c.bottom, r.top, r.bottom) : overlap(c.left, c.right, r.left, r.right);
      if (ov > 1) {
        var s1 = d + cross * 0.5;
        if (s1 < bestSameScore) { bestSameScore = s1; bestSame = n; }
      } else {
        var s2 = d + cross * 3;
        if (s2 < bestScore) { bestScore = s2; best = n; }
      }
    }
    return bestSame || best;
  }

  function put(n) {
    if (!n) return false;
    try { n.focus({ preventScroll: true }); } catch (e) { n.focus(); }
    try { n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* aeltere Engine */ }
    return document.activeElement === n;
  }

  // Ohne Fokus: das Element, das links oben am naechsten liegt (Abspielen-Knopf oder erster Eintrag).
  function first(root) {
    var list = candidates(root);
    var best = null, bs = Infinity;
    list.forEach(function (n) {
      var r = rectOf(n);
      if (r.bottom < 0 || r.top > window.innerHeight) return;
      var s = Math.abs(r.top) * 2 + Math.abs(r.left);
      if (s < bs) { bs = s; best = n; }
    });
    return best || list[0] || null;
  }

  // Pfeiltasten gehoeren dem Element selbst: Regler (links/rechts), senkrechte Regler (hoch/runter), Textfelder (links/rechts im Text).
  function ownsKey(cur, dir) {
    if (!cur) return false;
    var tag = cur.tagName;
    if (tag === 'INPUT' && cur.type === 'range') return dir === 'left' || dir === 'right';
    if (cur.getAttribute && cur.getAttribute('role') === 'slider') {
      return cur.getAttribute('aria-orientation') === 'vertical' ? (dir === 'up' || dir === 'down') : (dir === 'left' || dir === 'right');
    }
    if (tag === 'TEXTAREA') return true;
    if ((tag === 'INPUT' && /^(text|search|email|url|password|number|tel)$/i.test(cur.type || 'text')) && (dir === 'left' || dir === 'right')) {
      try {
        var s = cur.selectionStart, e = cur.selectionEnd, len = (cur.value || '').length;
        if (s == null) return false;
        if (s !== e) return true;
        return dir === 'left' ? s > 0 : s < len;
      } catch (x) { return false; }
    }
    if (tag === 'SELECT') return dir === 'up' || dir === 'down';
    return false;
  }

  function move(dir) {
    var root = scopeRoot();
    var cur = document.activeElement;
    if (cur === document.body || cur === document.documentElement || !root.contains(cur) || !usable(cur)) cur = null;
    if (!cur) return put(first(root));
    var target = pick(cur, dir, candidates(root));
    if (target) return put(target);
    return false;
  }

  function back() {
    // Zuerst schliesst Music Look, was offen ist (Dialog, Menue, grosse Wiedergabe); sonst bleibt die Zurueck-Taste beim Browser bzw. der App.
    var before = qsa('.ml-backdrop').length + '|' + (document.querySelector('.ml-full') && !document.querySelector('.ml-full').hidden ? 1 : 0);
    var ev;
    try { ev = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }); } catch (e) { return false; }
    document.dispatchEvent(ev);
    var after = qsa('.ml-backdrop').length + '|' + (document.querySelector('.ml-full') && !document.querySelector('.ml-full').hidden ? 1 : 0);
    return before !== after || ev.defaultPrevented;
  }

  function media(cmd) {
    var now = Date.now();
    if (lastMedia.cmd === cmd && now - lastMedia.at < 250) return true;   // gleiche Taste kurz hintereinander (Wiederholung / doppelte Zustellung)
    lastMedia = { cmd: cmd, at: now };
    var ML = window.MusicLook;
    try { return !!(ML && ML.app && ML.app.tvMedia && ML.app.tvMedia(cmd)); } catch (e) { return false; }
  }

  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    var dir = DIR_KEY[e.key] || (!e.key || e.key === 'Unidentified' ? DIR_CODE[e.keyCode] : '');
    if (dir) {
      if (ownsKey(document.activeElement, dir)) return;
      if (move(dir)) { e.preventDefault(); e.stopPropagation(); }   // findet sich kein Ziel (z. B. Songtext), scrollt die Seite wie gewohnt
      return;
    }
    var m = MEDIA_KEY[e.key] || MEDIA_CODE[e.keyCode];
    if (m) { if (media(m)) { e.preventDefault(); e.stopPropagation(); } return; }
    if (e.key === 'GoBack' || e.key === 'BrowserBack') { if (back()) { e.preventDefault(); e.stopPropagation(); } }
  }, true);

  // Dialog geht auf: Fokus hinein. Dialog geht zu: Fokus zurueck auf das Element, das ihn geoeffnet hat.
  var seen = 0;
  function layersChanged() {
    var layers = qsa('.ml-backdrop');
    if (layers.length > seen) {
      lastFocus.push(document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
      var top = layers[layers.length - 1];
      setTimeout(function () { if (top.parentNode && !top.contains(document.activeElement)) put(first(top)); }, 60);
    } else if (layers.length < seen) {
      var prev = lastFocus.pop();
      setTimeout(function () { if (prev && document.body.contains(prev) && usable(prev)) put(prev); }, 60);
    }
    seen = layers.length;
  }
  try {
    new MutationObserver(layersChanged).observe(document.body, { childList: true });
  } catch (e) { /* ohne Beobachter bleibt die Steuerung per Pfeiltasten */ }

  document.documentElement.classList.add('ml-tv');

  window.MusicLookTV = {
    on: true,
    move: move,
    back: back,
    media: media,
    focusFirst: function () { return put(first(scopeRoot())); }
  };
})();
