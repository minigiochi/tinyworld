// Bilanciamento: tasso di vittoria per livello/tier. Uso: node tools/balance.js [prove] [eroi]  (party variegato, senza equipaggiamento)
const T = +process.argv[2] || 12, NH = +process.argv[3] || 4;
const LD = require('../src/engine/load')(); const { createEngine, createBoss, CLASSES } = LD;
const GEAR = process.env.GEAR || '';   // GEAR=blu|viola|oro...: equipaggia ogni eroe con un pezzo per slot di quella rarità (tier ~ livello/4)
const gearGenerate = LD.run('gearGenerate'), gearApply = LD.run('gearApply');
const levelUp = LD.run('levelUpGains'); const all = Object.keys(CLASSES);
const by = (a) => all.filter((k) => CLASSES[k].arch == a);
function party(L, seed) {
  const pick = (a, i) => { const l = by(a); return l[(i + seed) % l.length]; };
  const order = ['tank', 'healer', 'melee', 'ranged', 'melee', 'ranged', 'tank', 'healer'].slice(0, NH);
  return order.map((a, i) => { const k = pick(a, i), c = CLASSES[k], r = { maxHp: c.maxHp, attack: c.attack, defense: c.defense, isDps: c.arch == 'melee' || c.arch == 'ranged', isHealer: c.arch == 'healer', isTank: c.arch == 'tank' }; for (let n = 1; n < L; n++) levelUp(r);
    return gear({ id: 'h' + i, name: c.name, classKey: k, className: c.name, icon: c.icon, arch: c.arch, maxHp: r.maxHp, hp: r.maxHp, attack: r.attack, defense: r.defense, alive: true, level: L, xp: 0, maxMana: c.maxMana || 60, mana: c.maxMana || 60, manaRegen: c.manaRegen || 2.5, atkSpd: 0, isTank: r.isTank }, k, L); });
}
function gear(h, k, L) {
  if (!GEAR) return h; const its = {}; for (let n = 0; n < 80 && Object.keys(its).length < 8; n++) { const it = gearGenerate(k, Math.floor(L / 4), GEAR); if (it && !its[it.slot]) its[it.slot] = it; }
  return gearApply(h, Object.values(its));
}
function run(L, bi, E, rep) {
  let w = 0, tt = 0, sv = 0;
  for (let r = 0; r < rep; r++) {
    const b = createBoss(bi, E, 1), d = L - 1; b.maxHp = Math.round(b.maxHp * (1 + .45 * d) * 2.2); b.hp = b.maxHp; b.attack = Math.round(b.attack * (1 + .28 * d) * 1.7); b.defense += Math.floor(d * .8);
    const e = createEngine(party(L, r), b); let t = 0; while (!e.over && t < 400) { e.step(.1); t += .1; }
    if (e.boss.hp <= 0 || !e.boss.alive) w++; tt += t; sv += e.heroes.filter((h) => h.alive).length;
  }
  return { w: Math.round(100 * w / rep), t: Math.round(tt / rep), s: +(sv / rep).toFixed(1) };
}
const Ls = [1, 3, 5, 8, 12, 16, 20, 30, 40], tiers = [0, 3, 6, 9, 13];
console.log('eroi', NH, 'prove', T, '— celle: %vittorie/durata s');
console.log('lvl\\tier ' + tiers.map((x) => String(x).padStart(10)).join(''));
for (const L of Ls) console.log(String(L).padStart(8) + tiers.map((E) => { const r = run(L, 3, E, T); return (r.w + '%/' + r.t + 's').padStart(10); }).join(''));
