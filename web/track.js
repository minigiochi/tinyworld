/* Storico utenti: invia al server eventi minimi (accesso, partita). Nessuna e-mail: solo nickname e ID anonimo. */
(function () {
  function who() {
    var k = 'guest', s = '';
    try { var a = JSON.parse(localStorage.getItem('dba_auth') || 'null'); if (a && a.provider === 'google' && a.sub) { k = 'google'; s = String(a.sub); } } catch (e) {}
    if (!s) { try { s = localStorage.getItem('dba_gid'); if (!s) { s = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('dba_gid', s); } } catch (e) { s = 'anon'; } }
    var n = ''; try { n = localStorage.getItem('dba_nick') || ''; } catch (e) {}
    return { k: k, s: s, n: n };
  }
  function base() {
    var h = ''; try { h = localStorage.getItem('dba_srv') || ''; } catch (e) {}
    h = h || (/onrender\.com$/.test(location.hostname) ? location.host : window.DBA_SERVER_URL || '');
    if (!h) return '';
    return (/^https?:/.test(h) ? '' : (/^(localhost|127\.)/.test(h) ? 'http://' : 'https://')) + h.replace(/\/+$/, '');
  }
  window.__dbaWho = who;
  window.__dbaTrack = function (ev, mode) {
    try {
      var u = base(); if (!u) return; var w = who(); w.ev = ev; if (mode) w.m = mode;
      var body = JSON.stringify(w);
      if (navigator.sendBeacon) navigator.sendBeacon(u + '/track', new Blob([body], { type: 'text/plain' }));
      else fetch(u + '/track', { method: 'POST', body: body, mode: 'no-cors', keepalive: true });
    } catch (e) {}
  };
})();
