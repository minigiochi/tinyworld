/* Contatore FPS facoltativo: F3 su PC, oppure 5 tocchi rapidi nell'angolo in alto a sinistra. Mostra FPS, risoluzione di rendering e (se noto) qualità. */
(function () {
  var el = null, on = false, f = 0, t0 = performance.now(), raf = null;
  try { on = localStorage.getItem('dba_fps') === '1'; } catch (e) {}
  function loop(t) { f++; if (t - t0 >= 1000) { var fps = Math.round(f * 1000 / (t - t0)); f = 0; t0 = t; if (el) { var q = window.__dbaQ; var cv = null, best = 0; document.querySelectorAll('canvas').forEach(function (c) { var a = c.clientWidth * c.clientHeight; if (a > best && c.getClientRects().length) { best = a; cv = c; } }); el.textContent = fps + ' FPS' + (q ? ' · q ' + q.toFixed(2) : '') + (cv ? ' · ' + cv.width + '×' + cv.height : ''); el.style.color = fps >= 50 ? '#86efac' : fps >= 30 ? '#fde68a' : '#fca5a5'; } } raf = requestAnimationFrame(loop); }
  function show() { if (!el) { el = document.createElement('div'); el.id = 'dbaFps'; el.style.cssText = 'position:fixed;right:6px;bottom:6px;z-index:2147483001;pointer-events:none;font:700 12px system-ui,sans-serif;background:rgba(0,0,0,.6);padding:3px 8px;border-radius:8px;color:#86efac'; } (document.fullscreenElement || document.body).appendChild(el); if (!raf) raf = requestAnimationFrame(loop); }
  function hide() { if (el) el.remove(); if (raf) cancelAnimationFrame(raf); raf = null; }
  function set(v) { on = v; try { localStorage.setItem('dba_fps', v ? '1' : '0'); } catch (e) {} v ? show() : hide(); }
  document.addEventListener('keydown', function (e) { if (e.key === 'F3') { e.preventDefault(); set(!on); } });
  var taps = [];
  document.addEventListener('pointerdown', function (e) { if (e.clientX < 70 && e.clientY < 70) { var n = Date.now(); taps = taps.filter(function (x) { return n - x < 1800; }); taps.push(n); if (taps.length >= 5) { taps = []; set(!on); } } }, true);
  document.addEventListener('fullscreenchange', function () { if (on && el) (document.fullscreenElement || document.body).appendChild(el); });
  if (on) show();
})();
