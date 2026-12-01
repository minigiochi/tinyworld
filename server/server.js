'use strict';
/* Tiny World · host permanente del mondo condiviso.
 * - WebSocket /world: stesso protocollo del mondo coop (wstart/ws/wh/wj/wl/wdeny), nessun browser lato server.
 * - HTTP: /healthz (per i ping anti-spegnimento) e i file statici di ../web (si può giocare anche da qui).
 * Il server NON simula nemici: ogni giocatore combatte in locale con il proprio party; il server condivide
 * seme del mondo, posizioni e aspetto degli eroi. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const history = require('./history');

const PORT = +process.env.PORT || 8080;
const SEED = (+process.env.WORLD_SEED || 20260101) | 0;
const MAX_PLAYERS = +process.env.MAX_PLAYERS || 30;
const AOI = 1000, SEE_MAX = 12, STALE_MS = 25000, TICK_MS = 100;
const WEB = path.resolve(process.env.WEB_DIR || path.join(__dirname, '..', 'web'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wasm': 'application/wasm', '.txt': 'text/plain', '.ico': 'image/x-icon' };
const HERO_KEYS = ['id', 'name', 'classKey', 'className', 'icon', 'arch', 'weapon', 'color', 'appearance', '_eq', 'naked', 'helmet', 'key', 'hideHelm', 'form', 'look', 'level'];

const players = new Map();   // id -> { id, ws, name, hero, x, z, h, m, j, ts, rowAt }
let nextId = 1;
const started = Date.now();

function slim(h) {
  if (!h || typeof h !== 'object') return null;
  const o = {};
  HERO_KEYS.forEach((k) => { if (h[k] !== undefined) o[k] = h[k]; });
  let s; try { s = JSON.stringify(o); } catch (e) { return null; }
  return s.length > 12000 ? null : o;
}
const num = (v) => (Number.isFinite(+v) ? +v : 0);
function send(ws, o) { if (ws.readyState === 1) { try { ws.send(JSON.stringify(o)); } catch (e) { /* ignora */ } } }
function broadcast(o, except) { players.forEach((p) => { if (p.id !== except) send(p.ws, o); }); }

/* ---------- HTTP ---------- */
const HAND = new Map();   // codice → { token, exp, t } (in memoria, 3 minuti, letto una volta sola)
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (history.handle(req, res, url, new URL(req.url || '/', 'http://x').searchParams)) return;
  if (url === '/apphand') {   // passaggio del token Google dal browser all'app Android (l'accesso Google non funziona nella WebView)
    const cors = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    const sp = new URL(req.url || '/', 'http://x').searchParams, code = sp.get('c') || '';
    const now = Date.now(); HAND.forEach((v, k) => { if (now - v.t > 180000) HAND.delete(k); });
    if (req.method === 'GET') {
      const v = /^[a-f0-9]{32}$/.test(code) && HAND.get(code);
      if (v) HAND.delete(code);
      res.writeHead(200, cors); res.end(JSON.stringify(v ? { ok: 1, token: v.token, exp: v.exp } : { ok: 0 })); return;
    }
    if (req.method === 'POST') {
      let b = ''; req.on('data', (d) => { b += d; if (b.length > 4000) req.destroy(); });
      req.on('end', () => { try { const o = JSON.parse(b); if (/^[a-f0-9]{32}$/.test(o.c) && typeof o.token === 'string' && o.token.length < 3000 && HAND.size < 300) { HAND.set(o.c, { token: o.token, exp: Math.min(+o.exp || 3600, 3600), t: Date.now() }); res.writeHead(200, cors); res.end('{"ok":1}'); return; } } catch (e) { /* ignora */ } res.writeHead(400, cors); res.end('{"ok":0}'); });
      return;
    }
    res.writeHead(405); res.end(); return;
  }
  if (url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    const nw = Date.now(); res.end(JSON.stringify({ ok: true, players: players.size, uptimeS: Math.round((nw - started) / 1000), list: [...players.values()].map((p) => ({ id: p.id, name: p.name, conn: Math.round((nw - p.joined) / 1000), idle: Math.round((nw - (p.seen || p.joined)) / 1000), pos: p.ts ? [Math.round(p.x), Math.round(p.z)] : null })) }));
    return;
  }
  let file = path.normalize(path.join(WEB, url === '/' ? 'index.html' : url));
  if (!file.startsWith(WEB + path.sep) && file !== WEB) { res.writeHead(403); res.end('403'); return; }
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('404'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
});


/* ---------- battaglie condivise (il server fa da orologio e da smistatore di ingressi; la simulazione resta nei client) ---------- */
const FR = 90, FD = 6, FIGHT_MAX_MS = 8 * 60 * 1000;
const fights = new Map();   // id -> { id, parts:Set<id>, owners, tick, timer, t0 }
let nextFight = 1;
const heroOk = (h) => { if (!h || typeof h !== 'object' || typeof h.id !== 'string' || !(+h.maxHp > 0)) return null; let s; try { s = JSON.stringify(h); } catch (e) { return null; } return s.length > 40000 ? null : JSON.parse(s); };
function fightBegin(req) {
  const rp = req.pend; req.pend = null; if (!rp) return; clearTimeout(rp.t);
  const parts = [req].concat(rp.cands.filter((c) => rp.got[c.id] && players.get(c.id) === c && !c.fight && !c.pend));
  if (req.fight || players.get(req.id) !== req || parts.length < 2) { send(req.ws, { t: 'wdeny' }); return; }
  fightStart(parts, (p) => (p === req ? rp.hero : rp.got[p.id]), rp.boss, rp.Hs, { req: req.id, ei: rp.ei });
}
/* avvia una battaglia condivisa: parts = giocatori, heroOf(p) = eroe completo, extra = campi aggiuntivi del messaggio start */
function fightStart(parts, heroOf, boss, Hs, extra) {
  const heroes = [], owners = {}, used = {};
  parts.forEach((p) => { const h = JSON.parse(JSON.stringify(heroOf(p))); used[h.id] = 1; h.appId = h.id; h.id = 'p' + p.id + '_' + h.id; heroes.push(h); owners[h.id] = p.id; });
  (Hs || []).slice(0, 8).forEach((h0) => { if (heroes.length >= Math.max(4, parts.length) || !h0 || used[h0.id]) return; const h = heroOk(h0); if (!h) return; h.appId = h.id; h.id = 'a' + heroes.length + '_' + h.id; heroes.push(h); });
  if (extra && extra.wb) { const fct = Math.max(1, heroes.length / 4); boss.maxHp = Math.round(boss.maxHp * fct); boss.hp = boss.maxHp; boss.attack = Math.round(boss.attack * (1 + (fct - 1) * .5)); extra.n = parts.length; }
  if (process.env.WB_EASY && extra && extra.wb) { boss.maxHp = 300; boss.hp = 300; boss.attack = 5; }   // solo per prove   // boss del mondo: difficoltà in base agli eroi in campo (base = 4 eroi)
  const f = { id: nextFight++, parts: new Set(parts.map((p) => p.id)), owners, tick: 0, t0: Date.now() };
  const msg = Object.assign({ t: 'start', w: 1, seed: (Math.random() * 2147483647) | 0, cfg: {}, boss, heroes, owners }, extra || {});
  parts.forEach((p) => { p.fight = f; send(p.ws, Object.assign({ you: p.id }, msg)); });
  f.timer = setInterval(() => {
    f.tick++;
    if (f.tick % 2 === 0) f.parts.forEach((id) => { const p = players.get(id); if (p) send(p.ws, { t: 'h', k: f.tick }); });
    if (!f.parts.size || Date.now() - f.t0 > FIGHT_MAX_MS) fightClose(f);
  }, 50);
  fights.set(f.id, f); log('battaglia condivisa', f.id, extra && extra.wb ? '(boss del mondo ×' + heroes.length + ')' : '', parts.map((p) => p.name).join('+'));
}
function fightClose(f) { clearInterval(f.timer); fights.delete(f.id); f.parts.forEach((id) => { const p = players.get(id); if (p && p.fight === f) p.fight = null; }); f.parts.clear(); }
function fightLeave(p, drop) {
  const f = p.fight; if (!f) return; p.fight = null; f.parts.delete(p.id);
  if (drop) Object.keys(f.owners).forEach((hid) => { if (f.owners[hid] === p.id) fightInput(f, { u: hid, a: 'drop' }); });
  if (!f.parts.size) fightClose(f);
}
function fightInput(f, m) { const k = f.tick + FD; f.parts.forEach((id) => { const q = players.get(id); if (q) send(q.ws, { t: 'i', k, u: m.u, a: m.a, i: m.i | 0 }); }); }
/* ---------- party a inviti (max 4): i membri vengono chiamati in battaglia anche se lontani ---------- */
const PARTY_MAX = 8, FIGHT_MAX = 8;   // massimo giocatori per gruppo e per battaglia condivisa
function partySync(P) { const m = [...P.members].map((id) => players.get(id)).filter(Boolean); P.members = new Set(m.map((q) => q.id)); m.forEach((q) => { q.party = P; send(q.ws, { t: 'pst', m: m.map((x) => ({ id: x.id, name: String(x.name || 'Giocatore').slice(0, 20) })) }); }); if (m.length < 2) { m.forEach((q) => { q.party = null; send(q.ws, { t: 'pst', m: [] }); }); } }
function partyLeave(me) { const P = me.party; if (!P) return; me.party = null; P.members.delete(me.id); send(me.ws, { t: 'pst', m: [] }); partySync(P); }
function partyInvite(me, m) {
  const to = players.get(m.to | 0); if (!to || to === me || to.party === me.party && me.party) return;
  if (me.party && me.party.members.size >= PARTY_MAX) { send(me.ws, { t: 'pmsg', s: 'Il gruppo è pieno (max ' + PARTY_MAX + ').' }); return; }
  if (to.party) { send(me.ws, { t: 'pmsg', s: (to.name || 'Il giocatore') + ' è già in un gruppo.' }); return; }
  to.pinv = to.pinv || {}; to.pinv[me.id] = Date.now();
  send(to.ws, { t: 'pq', from: me.id, name: String(me.name || 'Giocatore').slice(0, 20) });
  send(me.ws, { t: 'pmsg', s: 'Invito inviato a ' + (to.name || 'giocatore') + '.' });
}
function partyAccept(me, m) {
  const from = players.get(m.from | 0), at = me.pinv && me.pinv[m.from | 0]; if (!from || !at || Date.now() - at > 60000) { send(me.ws, { t: 'pmsg', s: 'Invito scaduto.' }); return; }
  delete me.pinv[m.from | 0]; if (me.party) return;
  let P = from.party; if (!P) { P = { members: new Set([from.id]) }; from.party = P; }
  if (P.members.size >= PARTY_MAX) { send(me.ws, { t: 'pmsg', s: 'Il gruppo è pieno.' }); return; }
  P.members.add(me.id); me.party = P; partySync(P);
}
function wreq(me, m) {
  // se un vicino ha già chiesto una battaglia e mi ha invitato (wq), la mia richiesta vale come adesione: non rispondo wdeny
  let invited = false; players.forEach((r) => { const p = r.pend; if (p && p.cands.indexOf(me) >= 0) { invited = true; if (!p.got[me.id]) wback(me, { f: p.f, hero: m.hero }); } });
  if (invited) return;
  const now = Date.now(), bj = m.boss && typeof m.boss === 'object' ? m.boss : null, hero = heroOk(m.hero);
  if (!bj || !hero || me.fight || me.pend || now - me.ts > 6000 || fights.size >= 40) { send(me.ws, { t: 'wdeny' }); return; }
  const cands = []; players.forEach((q) => { if (q !== me && !q.fight && !q.pend && now - q.ts < 6000 && (Math.hypot(q.x - me.x, q.z - me.z) <= FR || (me.party && q.party === me.party))) cands.push(q); });
  // compagni di gruppo per primi, poi i più vicini; la battaglia ha al massimo FIGHT_MAX giocatori (richiedente incluso)
  cands.sort((a, b) => ((b.party === me.party && me.party ? 1 : 0) - (a.party === me.party && me.party ? 1 : 0)) || (Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z)));
  cands.length = Math.min(cands.length, FIGHT_MAX - 1);
  if (!cands.length) { send(me.ws, { t: 'wdeny' }); return; }
  const fid = nextFight++;
  me.pend = { f: fid, cands, got: {}, boss: bj, hero, Hs: Array.isArray(m.Hs) ? m.Hs : [], ei: m.ei | 0, t: setTimeout(() => fightBegin(me), 1500) };
  cands.forEach((q) => send(q.ws, { t: 'wq', f: fid }));
}
function wback(me, m) {
  const h = heroOk(m.hero); if (!h) return;
  players.forEach((r) => { const p = r.pend; if (p && p.f === m.f && p.cands.indexOf(me) >= 0 && !p.got[me.id]) { p.got[me.id] = h; if (p.cands.every((c) => p.got[c.id])) fightBegin(r); } });
}


/* ---------- boss del mondo: a orari fissi (ora italiana), difficoltà in base agli eroi che partecipano ---------- */
const WB_TIMES = (process.env.WB_TIMES || '13:00,21:00').split(',').map((x) => { const [h, m] = x.trim().split(':'); return (+h * 60 + (+m || 0)) * 60; }).filter((x) => x >= 0 && x < 86400);
const WB_DUR = (+process.env.WB_MIN || 30) * 60000, WB_SOON = 10 * 60000, WB_GATHER = (+process.env.WB_GATHER_S || 45) * 1000, WB_TEST = process.env.WB_TEST === '1';
const romeParts = () => { const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date()); const o = {}; f.forEach((p) => { o[p.type] = p.value; }); return { ymd: o.year + o.month + o.day, sec: (+o.hour % 24) * 3600 + +o.minute * 60 + +o.second }; };
function wbState() {
  if (WB_TEST) return { s: 2, slot: 'test', t: 3600000 };
  const r = romeParts(); let best = null;
  WB_TIMES.forEach((st) => { const d = (st - r.sec) * 1000; if (d <= 0 && -d < WB_DUR) best = { s: 2, slot: r.ymd + '-' + st, t: WB_DUR + d }; else if (!best && d > 0 && d <= WB_SOON) best = { s: 1, slot: r.ymd + '-' + st, t: d }; });
  if (!best) { let nx = 1e12; WB_TIMES.forEach((st) => { let d = (st - r.sec) * 1000; if (d <= 0) d += 86400000; nx = Math.min(nx, d); }); best = { s: 0, slot: '', t: nx }; }
  return best;
}
const lobby = { map: new Map(), timer: null, t0: 0, boss: null, Hs: [] };   // id -> hero
function lobbyLeave(id) { lobby.map.delete(id); if (!lobby.map.size) { clearTimeout(lobby.timer); lobby.timer = null; lobby.boss = null; } }
function lobbyJoin(me, m) {
  const st = wbState(), hero = heroOk(m.hero);
  if (st.s !== 2 || !hero || me.fight || me.pend || lobby.map.has(me.id)) return;
  const bj = m.boss && typeof m.boss === 'object' && +m.boss.maxHp > 0 ? m.boss : null;
  if (!lobby.map.size) { if (!bj) return; lobby.boss = bj; lobby.Hs = Array.isArray(m.Hs) ? m.Hs : []; lobby.t0 = Date.now(); lobby.timer = setTimeout(lobbyGo, WB_GATHER); }
  lobby.map.set(me.id, hero);
  if (lobby.map.size >= 8) { clearTimeout(lobby.timer); lobbyGo(); }
}
function lobbyGo() {
  clearTimeout(lobby.timer); lobby.timer = null;
  const parts = []; lobby.map.forEach((h, id) => { const p = players.get(id); if (p && !p.fight && !p.pend) parts.push(p); });
  const heroes = new Map(lobby.map), boss = lobby.boss, Hs = lobby.Hs; lobby.map.clear(); lobby.boss = null;
  if (!parts.length || !boss) return;
  fightStart(parts, (p) => heroes.get(p.id), JSON.parse(JSON.stringify(boss)), Hs, { wb: 1, ei: -1, req: -1, slot: wbState().slot });
}
const wbInfo = () => { const st = wbState(); return { s: st.s, t: st.t, slot: st.slot, n: lobby.map.size, ls: lobby.map.size ? Math.max(0, WB_GATHER - (Date.now() - lobby.t0)) : 0 }; };

/* ---------- WebSocket ---------- */
const wss = new WebSocketServer({ server, path: '/world', maxPayload: 64 * 1024 });
wss.on('connection', (ws) => {
  let me = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data) => {
    let m; try { m = JSON.parse(data.toString()); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    ws.isAlive = true; if (me) me.seen = Date.now();
    if (m.t === 'hb') return;
    if (!me) {
      if (m.t !== 'hello') return;
      if (players.size >= MAX_PLAYERS) { send(ws, { t: 'wfull', max: MAX_PLAYERS }); ws.close(); return; }
      const hero = slim(m.hero); if (!hero) { send(ws, { t: 'werr', msg: 'Eroe non valido' }); ws.close(); return; }
      me = { id: nextId++, ws, name: String(m.name || 'Giocatore').replace(/[<>&"]/g, '').slice(0, 20) || 'Giocatore', hero, x: 0, z: 0, h: 0, m: 0, j: 0, ts: 0, rowAt: 0, far: true, joined: Date.now(), seen: Date.now() };
      const others = []; players.forEach((p) => others.push({ i: p.id, name: p.name, hero: p.hero }));
      players.set(me.id, me);
      const roster = others.concat([{ i: me.id, name: me.name, hero: me.hero }]);
      send(ws, m.re ? { t: 'wre', you: me.id, seed: SEED, players: roster } : { t: 'wstart', you: me.id, seed: SEED, players: roster });   // re: rientro dopo un riavvio, senza ricreare il mondo
      broadcast({ t: 'wj', p: { i: me.id, name: me.name, hero: me.hero } }, me.id);
      try { history.coopIn(me.id, me.name, m.uid, m.uk); } catch (e) { /* ignora */ }
      log('entra', me.id, me.name, '(' + players.size + ')');
      return;
    }
    if (m.t === 'wp' && Array.isArray(m.r)) {
      const now = Date.now(); if (now - me.rowAt < 40) return; me.rowAt = now;
      me.x = num(m.r[1]); me.z = num(m.r[2]); me.h = num(m.r[3]); me.m = m.r[4] ? 1 : 0; me.j = num(m.r[5]); me.ts = now;
    } else if (m.t === 'wh') {
      const hero = slim(m.hero); if (!hero) return;
      me.hero = hero; broadcast({ t: 'wh', i: me.id, hero }, me.id);
    } else if (m.t === 'wreq') {
      wreq(me, m);                        // battaglia condivisa con i giocatori vicini (se nessuno: wdeny e il client combatte in locale)
    } else if (m.t === 'wb') {
      wback(me, m);
    } else if (m.t === 'r') {
      const f = me.fight; if (f && typeof m.u === 'string' && f.owners[m.u] === me.id && ['cast', 'ult', 'dodge'].indexOf(m.a) >= 0) fightInput(f, m);
    } else if (m.t === 'wfe') {
      fightLeave(me, false);
    } else if (m.t === 'ch') {
      // chat: max 1 messaggio ogni 1,2 s, 80 caratteri, ripetuto a tutti (il client lo mostra come testo, mai HTML)
      const now = Date.now(); if (now - (me.chAt || 0) < 1200) return; me.chAt = now;
      let txt = String(m.s || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80); if (!txt) return;
      const o = { t: 'chm', i: me.id, n: String(me.name || 'Giocatore').slice(0, 20), s: txt, p: m.p === 1 && me.party ? 1 : 0 };
      if (o.p) me.party.members.forEach((id) => { const q = players.get(id); if (q) send(q.ws, o); }); else broadcast(o);
    } else if (m.t === 'pinv') { partyInvite(me, m);
    } else if (m.t === 'pacc') { partyAccept(me, m);
    } else if (m.t === 'plv') { partyLeave(me);
    } else if (m.t === 'wjb') {
      lobbyJoin(me, m);
    } else if (m.t === 'wlb') {
      lobbyLeave(me.id);
    }
  });
  ws.on('close', (code) => {
    if (me && players.get(me.id) === me) { partyLeave(me); lobbyLeave(me.id); fightLeave(me, true); clearTimeout(me.pend && me.pend.t); me.pend = null; players.delete(me.id); try { history.coopOut(me.id); } catch (e) { /* ignora */ } broadcast({ t: 'wl', i: me.id }); log('esce', me.id, me.name, '(' + players.size + ')', 'codice', code, 'connesso', Math.round((Date.now() - me.joined) / 1000) + 's', 'silenzio', Math.round((Date.now() - me.seen) / 1000) + 's'); }
  });
  ws.on('error', () => {});
});

/* diffusione delle posizioni: a ciascuno solo i giocatori vicini (max SEE_MAX) */
setInterval(() => {
  const now = Date.now(), list = [];
  players.forEach((p) => { if (now - p.ts < STALE_MS) list.push(p); });
  players.forEach((p) => {
    const out = [];
    for (const q of list) if (q.id !== p.id) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < AOI) out.push([d, q]); }
    out.sort((a, b) => a[0] - b[0]);
    const rows = out.slice(0, SEE_MAX).map(([, q]) => [q.id, Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, Math.round(q.h * 100) / 100, q.m, q.j]);
    if (rows.length || p.sent) { send(p.ws, { t: 'ws', p: rows }); p.sent = rows.length > 0; }
  });
}, TICK_MS);

/* elenco di tutti i giocatori online (per "raggiungi"), ogni 2 s */
setInterval(() => {
  const now = Date.now(), all = [];
  players.forEach((p) => { if (p.ts) all.push([p.id, Math.round(p.x), Math.round(p.z)]); });
  const wi = wbInfo(); players.forEach((p) => send(p.ws, { t: 'wall', p: all, n: players.size, wb: Object.assign({ in: lobby.map.has(p.id) ? 1 : 0 }, wi) }));
}, 2000);

/* connessioni morte */
setInterval(() => { wss.clients.forEach((ws) => { if ((ws.miss || 0) >= 3) { log('termino socket muto'); ws.terminate(); return; } ws.miss = ws.isAlive === false ? (ws.miss || 0) + 1 : 0; ws.isAlive = false; try { ws.ping(); } catch (e) {} }); }, 25000);

function log() { console.log(new Date().toISOString(), ...arguments); }
if (require.main === module) { history.start(); } if (require.main === module) server.listen(PORT, () => log('Tiny World server su porta', PORT, '· seme', SEED, '· web:', WEB));
module.exports = { server, players };
