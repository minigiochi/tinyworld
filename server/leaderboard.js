/* Classifica settimanale (azzeramento lunedì 00:00 ora italiana): mostri sconfitti e forzieri aperti.
   I client inviano i totali di sempre; il server tiene la differenza dall'inizio della settimana.
   Salvataggio: file `storico/classifica.json` nel ramo "stats" di GitHub (Render perde i file a ogni riavvio).
   Limite noto: i numeri arrivano dal client, quindi chi manomette il gioco può barare (limite di +40 mostri/+10 forzieri al minuto). */
const crypto = require('crypto');
const GH_TOKEN = process.env.GITHUB_TOKEN || '', GH_REPO = process.env.GITHUB_REPO || 'minigiochi/tinyworld', GH_BRANCH = process.env.GITHUB_BRANCH || 'stats', GH_PATH = 'storico/classifica.json';
const ghApi = (p, o) => fetch('https://api.github.com/repos/' + GH_REPO + p, Object.assign({ headers: { Authorization: 'Bearer ' + GH_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'tinyworld', 'Content-Type': 'application/json' } }, o));
const MAXK = 40, MAXC = 10;   // massimo guadagno per minuto accettato
let D = { w: '', p: {} }, dirty = false, busy = false, sha = null;

function weekKey(t) {   // lunedì di questa settimana, ora italiana, come AAAA-MM-GG
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(new Date(t || Date.now()));
  const g = (k) => f.find((x) => x.type === k).value, back = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[g('weekday')];
  const d = new Date(Date.UTC(+g('year'), +g('month') - 1, +g('day')) - back * 864e5);
  return d.toISOString().slice(0, 10);
}
function roll() { const w = weekKey(); if (D.w !== w) { D = { w, p: {} }; dirty = true; } }
const idOf = (uk, uid, fallback) => crypto.createHash('sha256').update('lb|' + (uk || '') + '|' + (uid || fallback)).digest('hex').slice(0, 10);

function report(me, m) {
  roll();
  const k = Math.max(0, Math.min(1e9, +m.k | 0)), c = Math.max(0, Math.min(1e9, +m.c | 0)), now = Date.now();
  const id = me.lbid || (me.lbid = idOf(me.uk, me.uid, 'conn' + me.id));
  let p = D.p[id];
  if (!p) { p = D.p[id] = { n: me.name, k0: k, c0: c, k: 0, c: 0, lk: k, lc: c, at: now }; dirty = true; return; }
  const mins = Math.max(1, (now - (p.at || now)) / 60000);
  const dk = k - p.lk, dc = c - p.lc;
  if (dk > 0) p.k += Math.min(dk, Math.ceil(MAXK * mins)); if (dc > 0) p.c += Math.min(dc, Math.ceil(MAXC * mins));
  p.lk = k; p.lc = c; p.at = now; p.n = me.name; dirty = true;
}
function top(key, myId) {
  const arr = Object.entries(D.p).filter(([, p]) => p[key] > 0).sort((a, b) => b[1][key] - a[1][key]);
  const me = arr.findIndex(([id]) => id === myId);
  return { top: arr.slice(0, 10).map(([id, p]) => ({ n: p.n, v: p[key], me: id === myId ? 1 : 0 })), rank: me < 0 ? 0 : me + 1, mine: me < 0 ? 0 : arr[me][1][key], tot: arr.length };
}
function query(me) { roll(); const id = me.lbid || null; return { t: 'lbr', w: D.w, k: top('k', id), c: top('c', id) }; }

async function load() {
  if (!GH_TOKEN) return;
  try {
    const r = await ghApi('/contents/' + GH_PATH + '?ref=' + GH_BRANCH); if (r.status === 404) return;
    const j = await r.json(); if (!r.ok) throw new Error(r.status);
    sha = j.sha; const d = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8')); if (d && d.w && d.p) D = d;
  } catch (e) { console.log('classifica carica:', e.message); }
  roll();
}
async function flush() {
  if (!GH_TOKEN || !dirty || busy) return; busy = true; dirty = false;
  try {
    if (!sha) { const r = await ghApi('/contents/' + GH_PATH + '?ref=' + GH_BRANCH); if (r.ok) sha = (await r.json()).sha; }
    const body = { message: 'Classifica ' + D.w, branch: GH_BRANCH, content: Buffer.from(JSON.stringify(D)).toString('base64') }; if (sha) body.sha = sha;
    const w = await ghApi('/contents/' + GH_PATH, { method: 'PUT', body: JSON.stringify(body) }); const j = await w.json();
    if (!w.ok) { if (w.status === 409 || w.status === 422) sha = null; throw new Error(w.status + ' ' + (j.message || '')); }
    sha = j.content.sha;
  } catch (e) { dirty = true; console.log('classifica salva:', e.message); }
  busy = false;
}
function start() { load().then(() => { setInterval(flush, 180000).unref(); }); ['SIGTERM', 'SIGINT'].forEach((sg) => process.on(sg, () => { flush(); })); }
module.exports = { start, report, query, flush, weekKey, _state: () => D };
