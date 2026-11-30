/* Primi passi (3 compiti, una volta sola) e riepilogo della sessione quando si esce dal mondo. */
(function () {
  var t0 = Date.now(), S0 = null, pill = null, step = 0, done = false, start = null, sawK = false, fought = false;
  function Q() { try { return window.__dbaDaily && window.__dbaDaily.Q(); } catch (e) { return null; } }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} }
  var STEPS = ['Muoviti col joystick sinistro', 'Avvicinati a un nemico e combatti', 'Apri lo zaino 🎒'];
  function show(t) {
    var par = document.fullscreenElement || document.body;
    if (!pill) { pill = document.createElement('div'); pill.style.cssText = 'position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 100px);transform:translateX(-50%);z-index:19999;pointer-events:none;width:max-content;max-width:90vw;text-align:center;padding:6px 12px;border-radius:14px;border:1px solid rgba(251,191,36,.7);background:rgba(20,14,8,.88);color:#fde68a;font:700 13px system-ui,sans-serif'; }
    if (pill.parentNode !== par) par.appendChild(pill);
    pill.textContent = t; pill.style.display = t ? '' : 'none';
  }
  function toast(t) { var d = document.createElement('div'); d.style.cssText = 'position:fixed;left:50%;top:30%;transform:translateX(-50%);z-index:2147483000;padding:12px 18px;border-radius:16px;border:2px solid #fbbf24;background:rgba(20,14,8,.96);color:#fde68a;font:800 15px system-ui,sans-serif;text-align:center'; d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 4500); }
  setInterval(function () {
    try {
      var q = Q(), A = window.__dbaWAPI, K = window.__dbaKe; if (!q || !q.st) return;
      if (!S0) { S0 = { kills: q.st.kills | 0, chests: q.st.chests | 0, gold: q.gold | 0 }; if (S0.kills > 0 || ls('dba_tut_done')) { done = true; ls('dba_tut_done', '1'); } }
      if (K) sawK = true; else if (sawK) fought = true;
      if (done || !A || !A.me) return;
      if (K || document.querySelector('.dba-mo') || document.getElementById('dbaIntro') || document.querySelector('.dba-picking')) { if (K) show(''); return; }
      if (!start) start = { x: A.me.x, z: A.me.z };
      if (step === 0 && Math.hypot(A.me.x - start.x, A.me.z - start.z) > 8) step = 1;
      if (step === 1 && (fought || (q.st.kills | 0) > S0.kills)) step = 2;
      if (step === 2 && document.getElementById('dbaInv')) { step = 3; }
      if (step >= 3) { done = true; ls('dba_tut_done', '1'); q.gold = (q.gold | 0) + 100; show(''); toast('🎓 Primi passi completati! +100 🪙'); return; }
      show('🎓 Primi passi ' + (step + 1) + '/3 · ' + STEPS[step]);
    } catch (e) {}
  }, 700);

  /* tutorial della prima battaglia: evidenzia a turno gli elementi dell'interfaccia (una volta sola, con "Salta") */
  var BT = [
    ['.hud .pill.hp', '❤️ Qui vedi la vita del nemico. Quando arriva a zero, vinci.'],
    ['.hud .cards', '🛡️ I tuoi eroi attaccano da soli. Tieni d’occhio vita e mana di ognuno.'],
    ['.hud .strip', '⚡ Tocca l’icona di un eroe per usare la sua ultimate (si sblocca al livello 10).'],
    ['.hud .lab', '🎯 Questo tasto alterna Ultimate e Provoca: con Provoca il nemico attacca l’eroe che tocchi.'],
    ['#sp', '⏩ Qui cambi la velocità della battaglia.']
  ], bi = -1, bcard = null, bK = null, btm = 0, hl = null;
  function bvis(sel) { var e = document.querySelector(sel); if (!e) return null; var r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(e).display !== 'none' ? e : null; }
  function bclear() { if (hl) { hl.style.outline = hl.__o || ''; hl.style.outlineOffset = ''; hl = null; } }
  function bend(mark) { clearTimeout(btm); bclear(); if (bcard) { bcard.remove(); bcard = null; } window.__dbaBTut = false; if (mark) ls('dba_btut_done', '1'); bi = -1; }
  function bnext() {
    clearTimeout(btm); bclear(); bi++;
    while (bi < BT.length && !bvis(BT[bi][0])) bi++;
    if (bi >= BT.length) { bend(true); return; }
    var e = bvis(BT[bi][0]); hl = e; e.__o = e.style.outline; e.style.outline = '3px solid #fbbf24'; e.style.outlineOffset = '2px';
    if (!bcard) { bcard = document.createElement('div'); bcard.style.cssText = 'position:fixed;left:50%;top:40%;transform:translateX(-50%);z-index:2147483000;width:min(88vw,320px);box-sizing:border-box;padding:10px 12px;border-radius:14px;border:2px solid #fbbf24;background:rgba(20,14,8,.95);color:#fde68a;font:700 14px system-ui,sans-serif;text-align:center'; bcard.addEventListener('click', function (ev) { if (ev.target.closest('[data-n]')) bnext(); else if (ev.target.closest('[data-x]')) bend(true); }); }
    bcard.innerHTML = '<div style="margin-bottom:8px">' + BT[bi][1] + '</div><div style="display:flex;gap:8px;justify-content:center"><button data-x="1" style="padding:5px 12px;border-radius:10px;border:0;background:#475569;color:#fff;font:700 13px system-ui">Salta</button><button data-n="1" style="padding:5px 12px;border-radius:10px;border:0;background:#16a34a;color:#fff;font:700 13px system-ui">' + (BT.slice(bi + 1).some(function (x) { return bvis(x[0]); }) ? 'Avanti' : 'Fine') + ' (' + (bi + 1) + '/' + BT.length + ')</button></div>';
    (document.fullscreenElement || document.body).appendChild(bcard);
    btm = setTimeout(bnext, 7000);
  }
  setInterval(function () {
    try {
      var K = window.__dbaKe;
      if (!K) { if (bi >= 0) bend(false); bK = null; return; }
      if (K === bK) { if (K.over && bi >= 0) bend(false); return; }
      bK = K; if (K.over || ls('dba_btut_done')) return;
      window.__dbaBTut = true; setTimeout(function () { if (window.__dbaKe === K) bnext(); else window.__dbaBTut = false; }, 1200);
    } catch (e) {}
  }, 500);

  /* riepilogo all'uscita (pulsante porta / menu) */
  function summary(go) {
    var q = Q(); if (!q || !q.st || !S0) { go(); return; }
    var mins = Math.round((Date.now() - t0) / 60000), k = (q.st.kills | 0) - S0.kills, c = (q.st.chests | 0) - S0.chests, g = (q.gold | 0) - S0.gold;
    if (mins < 2 && k < 1) { go(); return; }
    var m = document.createElement('div'); m.style.cssText = 'position:fixed;inset:0;z-index:2147483001;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:14px;font-family:system-ui,sans-serif';
    var rows = [['⏱ Tempo di gioco', mins + ' min'], ['⚔️ Mostri sconfitti', k], ['🎁 Forzieri aperti', c], ['🪙 Oro', (g >= 0 ? '+' : '') + g]];
    m.innerHTML = '<div style="width:min(92vw,340px);padding:16px;border-radius:18px;border:2px solid #fbbf24;background:#1a1208;color:#fde68a"><div style="font-weight:800;font-size:17px;text-align:center;margin-bottom:10px">📜 Riepilogo sessione</div>' +
      rows.map(function (r) { return '<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.08)"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('') +
      '<div style="display:flex;gap:8px;margin-top:14px"><button data-r="1" style="flex:1;padding:10px;border-radius:12px;border:0;background:#475569;color:#fff;font:700 14px system-ui">Resta</button><button data-e="1" style="flex:1;padding:10px;border-radius:12px;border:0;background:#16a34a;color:#fff;font:700 14px system-ui">Esci</button></div></div>';
    m.addEventListener('click', function (e) { if (e.target.closest('[data-e]')) go(); else if (e.target.closest('[data-r]')) m.remove(); });
    document.body.appendChild(m);
  }
  function wrap() {
    var f = window.__dbaToStart; if (typeof f !== 'function' || f.__w) return;
    var w = function () { summary(f); }; w.__w = 1; window.__dbaToStart = w; if (window.DBA_MODE_PICK === f) window.DBA_MODE_PICK = w;
  }
  wrap(); setTimeout(wrap, 1500);
})();
