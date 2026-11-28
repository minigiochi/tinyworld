'use strict';
/* Storico utenti di Tiny World: accessi, partite e presenze nel mondo condiviso.
 * Salvataggio: file JSON nel Google Drive del proprietario tramite service account (variabili GOOGLE_SA_JSON + HISTORY_FILE_ID);
 * senza quelle variabili usa un file locale (si azzera ai riavvii di Render gratuito).
 * Privacy: si conservano nickname, tipo di account e un ID anonimo (hash); NON l'e-mail. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SA = (() => { try { const r = process.env.GOOGLE_SA_JSON; if (!r) return null; return JSON.parse(r.trim().startsWith('{') ? r : Buffer.from(r, 'base64').toString('utf8')); } catch (e) { console.log('GOOGLE_SA_JSON non valido'); return null; } })();
const FILE_ID = process.env.HISTORY_FILE_ID || '';
const SALT = process.env.HISTORY_SALT || 'tinyworld';
const LOCAL = path.join(__dirname, 'data', 'storico.json');
const MAXREC = 400, MAXUSERS = 5000;

let S = { v: 1, users: {}, days: {}, recent: [] };
let dirty = false, loaded = false, saving = false, lastErr = '', lastSave = 0;
const online = new Map();   // connId -> { uid, t0 }
const today = () => new Date().toISOString().slice(0, 10);
const uidOf = (kind, raw) => crypto.createHash('sha256').update(SALT + '|' + kind + '|' + raw).digest('hex').slice(0, 12);
const clean = (s, n) => String(s == null ? '' : s).replace(/[<>&"\u0000-\u001f]/g, '').trim().slice(0, n || 20);

/* ---------- Google Drive (service account, senza librerie) ---------- */
let tok = null, tokExp = 0;
const b64u = (b) => Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
async function token() {
  if (tok && Date.now() < tokExp - 60000) return tok;
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: SA.client_email, scope: 'https://www.googleapis.com/auth/drive', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + body).sign(SA.private_key);
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + body + '.' + b64u(sig) });
  const j = await r.json(); if (!j.access_token) throw new Error('token: ' + JSON.stringify(j).slice(0, 160));
  tok = j.access_token; tokExp = Date.now() + (j.expires_in || 3600) * 1000; return tok;
}
async function driveRead() {
  const r = await fetch('https://www.googleapis.com/drive/v3/files/' + FILE_ID + '?alt=media&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + await token() } });
  if (!r.ok) throw new Error('Drive lettura ' + r.status); const t = await r.text(); return t.trim() ? JSON.parse(t) : null;
}
async function driveWrite(txt) {
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files/' + FILE_ID + '?uploadType=media&supportsAllDrives=true', { method: 'PATCH', headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' }, body: txt });
  if (!r.ok) throw new Error('Drive scrittura ' + r.status + ' ' + (await r.text()).slice(0, 120));
}
const useDrive = () => !!(SA && FILE_ID);

async function load() {
  try {
    let d = null;
    if (useDrive()) d = await driveRead(); else if (fs.existsSync(LOCAL)) d = JSON.parse(fs.readFileSync(LOCAL, 'utf8'));
    if (d && d.users) S = Object.assign({ v: 1, users: {}, days: {}, recent: [] }, d);
    lastErr = '';
  } catch (e) { lastErr = 'carica: ' + e.message; console.log('storico', lastErr); }
  loaded = true;
}
async function flush(force) {
  if (!loaded || saving || (!dirty && !force)) return;
  saving = true; dirty = false;
  try {
    const txt = JSON.stringify(S);
    if (useDrive()) await driveWrite(txt); else { fs.mkdirSync(path.dirname(LOCAL), { recursive: true }); fs.writeFileSync(LOCAL, txt); }
    lastSave = Date.now(); lastErr = '';
  } catch (e) { dirty = true; lastErr = 'salva: ' + e.message; console.log('storico', lastErr); }
  saving = false;
}

/* ---------- contatore pubblico su GitHub (ramo separato, per non far ripartire Render/Pages) ---------- */
const GH_TOKEN = process.env.GITHUB_TOKEN || '', GH_REPO = process.env.GITHUB_REPO || 'minigiochi/tinyworld', GH_BRANCH = process.env.GITHUB_BRANCH || 'stats', GH_PATH = process.env.GITHUB_PATH || 'storico/accessi.json';
let G = { totale: 0, accessi: [] }, ghDirty = false, ghBusy = false, ghSha = null, ghErr = '';
const ghApi = (p, o) => fetch('https://api.github.com/repos/' + GH_REPO + p, Object.assign({ headers: { Authorization: 'Bearer ' + GH_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'tinyworld', 'Content-Type': 'application/json' } }, o));
async function ghLoad() {
  if (!GH_TOKEN) return;
  try {
    const r = await ghApi('/contents/' + GH_PATH + '?ref=' + GH_BRANCH);
    if (r.status === 404) return;
    const j = await r.json(); if (!r.ok) throw new Error(r.status + ' ' + (j.message || ''));
    ghSha = j.sha; const d = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8'));
    if (d && Array.isArray(d.accessi)) G = { totale: Math.max(+d.totale || 0, d.accessi.length), accessi: d.accessi };
  } catch (e) { ghErr = 'carica: ' + e.message; console.log('github', ghErr); }
}
async function ghFlush() {
  if (!GH_TOKEN || !ghDirty || ghBusy) return;
  ghBusy = true; ghDirty = false;
  try {
    if (!ghSha) {   // il file può esistere già (riavvio): recupera lo sha; se manca il ramo, crealo da main
      let r = await ghApi('/contents/' + GH_PATH + '?ref=' + GH_BRANCH);
      if (r.ok) ghSha = (await r.json()).sha;
      else if (r.status === 404) {
        const b = await ghApi('/git/ref/heads/' + GH_BRANCH);
        if (b.status === 404) {
          const repo = await (await ghApi('')).json(); const m = await (await ghApi('/git/ref/heads/' + (repo.default_branch || 'main'))).json();
          const c = await ghApi('/git/refs', { method: 'POST', body: JSON.stringify({ ref: 'refs/heads/' + GH_BRANCH, sha: m.object.sha }) });
          if (!c.ok && c.status !== 422) throw new Error('ramo ' + c.status);
        }
      }
    }
    const body = { message: 'Accessi: ' + G.totale, branch: GH_BRANCH, content: Buffer.from(JSON.stringify(G, null, 1)).toString('base64') };
    if (ghSha) body.sha = ghSha;
    const w = await ghApi('/contents/' + GH_PATH, { method: 'PUT', body: JSON.stringify(body) });
    const j = await w.json(); if (!w.ok) { if (w.status === 409 || w.status === 422) ghSha = null; throw new Error(w.status + ' ' + (j.message || '')); }
    ghSha = j.content.sha; ghErr = '';
  } catch (e) { ghDirty = true; ghErr = 'salva: ' + e.message; console.log('github', ghErr); }
  ghBusy = false;
}
function ghNew(num) { G.totale = Math.max(G.totale, num); if (!G.accessi.some((a) => a.n === num)) { G.accessi.push({ n: num, utente: 'anonimo', orario: new Date().toISOString() }); G.accessi.sort((a, b) => a.n - b.n); } ghDirty = true; }

/* ---------- registrazione eventi ---------- */
function user(uid, nick, prov, pid) {
  let u = S.users[uid];
  if (!u) {
    if (Object.keys(S.users).length >= MAXUSERS) return null;
    pid = Math.floor(+pid) || 0;
    const taken = new Set(Object.values(S.users).map((x) => x.num));
    const num = pid > 0 && pid < 1e9 && !taken.has(pid) ? pid : Math.max(S.next || 0, G.totale, ...taken) + 1;   // il numero già assegnato dal client si mantiene (utile dopo un riavvio senza Drive)
    S.next = Math.max(S.next || 0, num); ghNew(num);
    u = S.users[uid] = { num, n: nick, p: prov, first: Date.now(), last: Date.now(), logins: 0, plays: 0, coop: 0, coopSec: 0, days: 0, ld: '' };
  }
  if (nick) u.n = nick; if (prov) u.p = prov; u.last = Date.now();
  const d = today(); if (u.ld !== d) { u.ld = d; u.days++; }
  return u;
}
function day() { const k = today(); return S.days[k] || (S.days[k] = { logins: 0, plays: 0, coop: 0, peak: 0, u: [] }); }
function note(ev) { S.recent.push(ev); if (S.recent.length > MAXREC) S.recent.splice(0, S.recent.length - MAXREC); dirty = true; }

/* ev: login | play | coop ; b: { k:'google'|'guest', s:<sub o id anonimo>, n:<nickname>, m:<modalità> } */
function track(b) {
  if (!b || typeof b !== 'object') return false;
  const ev = ['login', 'play'].includes(b.ev) ? b.ev : null; if (!ev) return false;
  const kind = b.k === 'google' ? 'google' : 'guest', raw = clean(b.s, 80); if (!raw) return false;
  const uid = uidOf(kind, raw), u = user(uid, clean(b.n, 20) || 'Giocatore', kind, b.pid); if (!u) return false;
  const dd = day(); if (dd.u.indexOf(uid) < 0 && dd.u.length < 2000) dd.u.push(uid);
  if (ev === 'login') { u.logins++; dd.logins++; } else { u.plays++; dd.plays++; }
  note({ t: Date.now(), e: ev, u: uid, n: u.n, m: clean(b.m, 12) });
  return { uid, num: u.num };
}
/* ingresso/uscita dal mondo condiviso (server): uid facoltativo, altrimenti solo conteggio picco */
function coopIn(conn, name, rawId, kind) {
  const uid = rawId ? uidOf(kind === 'google' ? 'google' : 'guest', clean(rawId, 80)) : null;
  online.set(conn, { uid, t0: Date.now(), name });
  const dd = day(); dd.coop++; dd.peak = Math.max(dd.peak, online.size);
  if (uid) { const u = user(uid, name, kind === 'google' ? 'google' : 'guest'); if (u) u.coop++; }
  note({ t: Date.now(), e: 'coop+', u: uid, n: name }); 
}
function coopOut(conn) {
  const o = online.get(conn); if (!o) return; online.delete(conn);
  const sec = Math.round((Date.now() - o.t0) / 1000);
  if (o.uid && S.users[o.uid]) S.users[o.uid].coopSec += sec;
  note({ t: Date.now(), e: 'coop-', u: o.uid, n: o.name, s: sec });
}

/* ---------- pagina admin ---------- */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (t) => t ? new Date(t).toLocaleString('it-IT', { timeZone: 'Europe/Rome' }) : '-';
const dur = (s) => s >= 3600 ? Math.floor(s / 3600) + ' h ' + Math.round(s % 3600 / 60) + ' min' : Math.round(s / 60) + ' min';
function html() {
  const us = Object.entries(S.users).sort((a, b) => b[1].num - a[1].num);
  const ds = Object.entries(S.days).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 30);
  return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Storico Tiny World</title><style>body{font:14px system-ui;background:#120c06;color:#f3e3c3;margin:0;padding:14px}h1,h2{color:#fbbf24}table{border-collapse:collapse;width:100%;margin:8px 0 22px}td,th{border-bottom:1px solid #4a3416;padding:5px 8px;text-align:left}th{color:#fbbf24}.s{color:#9aa}</style>' +
    '<h1>📜 Storico Tiny World</h1><p class="s">Utenti: ' + us.length + ' · online ora nel mondo: ' + online.size + ' · salvataggio: ' + (useDrive() ? 'Google Drive' : 'file locale (si azzera ai riavvii)') + ' · ultimo salvataggio ' + fmt(lastSave) + (GH_TOKEN ? ' · GitHub: ' + G.totale + ' unici' + (ghErr ? ' <b style="color:#f87171">errore ' + esc(ghErr) + '</b>' : '') : '') + (lastErr ? ' · <b style="color:#f87171">errore ' + esc(lastErr) + '</b>' : '') + '</p>' +
    '<h2>Giorni</h2><table><tr><th>Data</th><th>Utenti diversi</th><th>Accessi</th><th>Partite</th><th>Ingressi coop</th><th>Picco online</th></tr>' + ds.map(([d, x]) => '<tr><td>' + d + '</td><td>' + x.u.length + '</td><td>' + x.logins + '</td><td>' + x.plays + '</td><td>' + x.coop + '</td><td>' + x.peak + '</td></tr>').join('') + '</table>' +
    '<h2>Utenti</h2><table><tr><th>Nickname</th><th>Account</th><th>Primo accesso</th><th>Ultimo</th><th>Giorni</th><th>Accessi</th><th>Partite</th><th>Coop</th><th>Tempo coop</th></tr>' + us.map(([id, u]) => '<tr><td>#' + u.num + '</td><td>' + esc(u.n) + '</td><td>' + esc(u.p) + '</td><td>' + fmt(u.first) + '</td><td>' + fmt(u.last) + '</td><td>' + u.days + '</td><td>' + u.logins + '</td><td>' + u.plays + '</td><td>' + u.coop + '</td><td>' + dur(u.coopSec) + '</td></tr>').join('') + '</table>' +
    '<h2>Ultimi eventi</h2><table>' + S.recent.slice(-60).reverse().map((e) => '<tr><td>' + fmt(e.t) + '</td><td>' + esc(e.e) + '</td><td>' + esc(e.n || '') + '</td><td>' + esc(e.m || (e.s != null ? dur(e.s) : '')) + '</td></tr>').join('') + '</table>';
}
function handle(req, res, url, q) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  if (url === '/track') {
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return true; }
    if (req.method !== 'POST') { res.writeHead(405, cors); res.end(); return true; }
    let n = 0, buf = '';
    req.on('data', (c) => { n += c.length; if (n > 2048) { req.destroy(); } else buf += c; });
    req.on('end', () => { let r = null; try { r = track(JSON.parse(buf)); } catch (e) { /* ignora */ } res.writeHead(r ? 200 : 400, Object.assign({ 'Content-Type': 'application/json' }, cors)); res.end(r ? JSON.stringify({ id: r.num }) : '{}'); });
    return true;
  }
  if (url === '/storico' || url === '/storico.json') {
    const key = process.env.ADMIN_KEY;
    if (!key || q.get('key') !== key) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('404'); return true; }
    if (url === '/storico.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(S)); }
    else { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(html()); }
    return true;
  }
  return false;
}
function start() {
  load().then(() => { setInterval(() => flush(), 60000).unref(); });
  ghLoad().then(() => { setInterval(ghFlush, 120000).unref(); });
  const bye = () => { Promise.all([flush(true), ghFlush()]).finally(() => process.exit(0)); setTimeout(() => process.exit(0), 4000).unref(); };
  process.on('SIGTERM', bye); process.on('SIGINT', bye);
}
module.exports = { start, handle, track, coopIn, coopOut, flush, ghFlush, ghLoad, _state: () => S };
