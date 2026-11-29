// Nemici del mondo aperto (stessa formula del gioco: boss base * frazione * zona). Uso: GEAR=blu node tools/balance_world.js [prove] [eroi] [m|n]
const T = +process.argv[2] || 6, NH = +process.argv[3] || 4, ELITE = process.argv[4] == 'm';
const LD = require('../src/engine/load')(); const { createEngine, createBoss, CLASSES } = LD;
const GEAR = process.env.GEAR || '', gearGenerate = LD.run('gearGenerate'), gearApply = LD.run('gearApply'), levelUp = LD.run('levelUpGains');
const all = Object.keys(CLASSES), by = (a) => all.filter((k) => CLASSES[k].arch == a);
const ZM = [1, 1.2, 1.5, 2, 3], ZI = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4];
function party(L, seed) {
  const order = ['tank', 'healer', 'melee', 'ranged', 'melee', 'ranged', 'tank', 'healer'].slice(0, NH);
  return order.map((a, i) => { const l = by(a), k = l[(i + seed) % l.length], c = CLASSES[k], r = { maxHp: c.maxHp, attack: c.attack, defense: c.defense, isDps: a == 'melee' || a == 'ranged', isHealer: a == 'healer', isTank: a == 'tank' }; for (let n = 1; n < L; n++) levelUp(r);
    let h = { id: 'h' + i, name: c.name, classKey: k, className: c.name, icon: c.icon, arch: c.arch, maxHp: r.maxHp, hp: r.maxHp, attack: r.attack, defense: r.defense, alive: true, level: L, xp: 0, maxMana: c.maxMana || 60, mana: c.maxMana || 60, manaRegen: c.manaRegen || 2.5, atkSpd: 0, isTank: r.isTank };
    if (GEAR) { const its = {}; for (let n = 0; n < 80 && Object.keys(its).length < 8; n++) { const it = gearGenerate(k, Math.floor(L / 4), GEAR); if (it && !its[it.slot]) its[it.slot] = it; } h = gearApply(h, Object.values(its)); }
    return h; });
}
function mob(bi, L) {
  const b = createBoss(3, 0, 1), d = L - 1; b.maxHp = Math.round(b.maxHp * (1 + .45 * d) * 2.2); b.attack = Math.round(b.attack * (1 + .28 * d) * 1.7);
  const k = b.difficultyMul || 1, z = ZM[ZI[bi]], m = ELITE, hpF = m ? .8 : .18, atF = m ? .9 : .5;
  const hp0 = b.maxHp / k, at0 = b.attack / k;
  b.maxHp = Math.round(hp0 * hpF * (1 + .025 * bi) * z * (+process.env.HPM || 1)); b.hp = b.maxHp; b.attack = Math.round(at0 * atF * (1 + .012 * bi) * z * (+process.env.ATM || 1)); return b;
}
function run(L, bi) { let w = 0, sv = 0, t = 0; for (let r = 0; r < T; r++) { const e = createEngine(party(L, r), mob(bi, L)); let s = 0; while (!e.over && s < 300) { e.step(.1); s += .1; } if (e.boss.hp <= 0 || !e.boss.alive) w++; sv += e.heroes.filter((h) => h.alive).length; t += s; } return { w: Math.round(100 * w / T), s: +(sv / T).toFixed(1), t: Math.round(t / T) }; }
const Ls = (process.env.LS || '1,3,5,8,12,16,20,30').split(',').map(Number), zones = (process.env.ZS || '0,2,4,6,9,12,13').split(',').map(Number);
console.log((ELITE ? 'ELITE' : 'NORMALI') + ' · eroi', NH, '· gear', GEAR || 'nessuno', '· celle: vittorie% / sopravvissuti');
console.log('lvl\\zona ' + zones.map((x) => String(x).padStart(10)).join(''));
for (const L of Ls) console.log(String(L).padStart(8) + zones.map((z) => { const r = run(L, z); return (r.w + '%/' + r.s).padStart(10); }).join(''));
