/* Performance check. Run with: npm run bench
 *  1. collision lookups: spatial grid vs scanning every solid
 *  2. a full 10-player match: how long each server tick takes (budget is 33 ms at 30 ticks/s)
 *  3. how many bytes the server sends each human player per second
 */
const M = require('../server/map');
const CFG = require('../server/config');
const match = require('../server/match');

const ms = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;

/* 1. collision */
{
  const N = 300000, pts = Array.from({ length: N }, () => [Math.random() * M.W, Math.random() * M.H]);
  const brute = (x, y, rad) => M.insideDist({ x, y }) > rad && M.solids.every(w => M.circRect(x, y, w).d2 > rad * rad);
  let t = process.hrtime.bigint(), a = 0;
  for (const [x, y] of pts) a += brute(x, y, 16) ? 1 : 0;
  const tBrute = ms(t);
  t = process.hrtime.bigint(); let b = 0;
  for (const [x, y] of pts) b += M.isFree(x, y, 16) ? 1 : 0;
  const tGrid = ms(t);
  console.log(`[collision] ${N} lookups on ${M.solids.length} solids: scan ${tBrute.toFixed(0)} ms, grid ${tGrid.toFixed(0)} ms  (${(tBrute / tGrid).toFixed(1)}x faster, results ${a === b ? 'identical' : 'DIFFER'})`);
}

/* Size of one snapshot in the ORIGINAL packet format (names/colours and full records for every visible
 * player, every arrow, every power-up, sent 30 times a second), for the same game state. */
function legacyBytes(r) {
  const g = r.g, all = [...r.players.values()];
  let total = 0;
  const ar = g.arrows.map(a => ({ x: Math.round(a.x), y: Math.round(a.y), a: +Math.atan2(a.vy, a.vx).toFixed(2), b: a.bounces > 0 ? 1 : 0 }));
  for (const v of all) {
    if (v.bot) continue;
    const ps = [];
    for (const p of all) {
      if ((p.bot && !p.alive) || !match.visible(v, p)) continue;
      ps.push({ id: p.id, n: p.username, c: p.color, b: p.bot ? 1 : 0, x: Math.round(p.x), y: Math.round(p.y), a: +p.a.toFixed(2),
        hp: p.hp, sh: p.shield, al: p.alive, d: match.dmgOf(p), cd: 0, cm: match.cdOf(p), k: p.kills, dc: 0, dm: CFG.DASH_COOLDOWN, ds: p.dashT > 0 ? 1 : 0,
        fired: 0, fx: { haste: 0, multi: 0, ricochet: 0 } });
    }
    total += Buffer.byteLength(JSON.stringify({ p: ps, ar, pw: g.powerups, alive: ps.length, total: all.length,
      zone: { x: 1, y: 1, r: 1, next: { x: 1, y: 1, r: 1 }, mode: 'wait', left: 1, phase: 1, phases: 5, dps: 2 }, ev: [] }));
  }
  return total;
}

/* 2 + 3. a whole match with 2 humans (who stand still, so they only receive) and 8 bots, and again with 10 humans */
function scenario(label, humans, botCount, seconds) {
  const bytes = new Map(), sent = { snaps: 0 };
  const r = {
    state: 'lobby', g: null, players: new Map(),
    net: {
      all() {}, ended() {}, to() {},
      stream(id, ev, d) { const n = Buffer.byteLength(JSON.stringify(d)); bytes.set(id, (bytes.get(id) || 0) + n); sent.snaps++; }
    }
  };
  for (let i = 0; i < humans; i++) r.players.set('h' + i, match.makePlayer('h' + i, 'H' + i, '#4da3ff'));
  for (let i = 0; i < botCount; i++) r.players.set('b' + i, match.makePlayer('b' + i, 'B' + i, '#e5534b', 'hard'));
  match.start(r);
  const times = [];
  const dt = 1 / CFG.TICK_RATE;
  let ticks = 0, legacy = 0;
  const humansList = [...r.players.values()].filter(p => !p.bot);
  // Worst case: nobody ever dies, so all players keep moving/shooting/thinking for the whole run.
  // Humans wander in circles and shoot so that snapshots contain moving players and arrows.
  for (; ticks < seconds * CFG.TICK_RATE && r.state === 'playing'; ticks++) {
    for (const p of r.players.values()) { p.hp = 100; p.shield = 0; }
    for (const [i, h] of humansList.entries()) { const a = ticks / 40 + i; h.inp = { dx: Math.cos(a), dy: Math.sin(a), a, s: true }; }
    const t = process.hrtime.bigint();
    match.tick(r, dt);
    times.push(ms(t));
    if (r.g) legacy += legacyBytes(r); // original format sent a snapshot every tick
  }
  times.sort((x, y) => x - y);
  const avg = times.reduce((s, x) => s + x, 0) / times.length, p99 = times[Math.floor(times.length * .99)], max = times.at(-1);
  const aliveEnd = [...r.players.values()].filter(p => p.alive).length;
  const sec = ticks / CFG.TICK_RATE, total = [...bytes.values()].reduce((s, x) => s + x, 0);
  console.log(`[${label}] ${ticks} ticks (${sec.toFixed(0)} s): avg ${avg.toFixed(2)} ms, p99 ${p99.toFixed(2)} ms, max ${max.toFixed(2)} ms of ${(1000 / CFG.TICK_RATE).toFixed(1)} ms budget; ${aliveEnd}/${r.players.size} alive at end, ${r.g ? r.g.arrows.length : 0} arrows in flight`
    + (humans ? `\n   network per human: ${(total / humans / sec / 1024).toFixed(1)} KB/s now vs ~${(legacy / humans / sec / 1024).toFixed(1)} KB/s in the original packet format (${(legacy / total).toFixed(1)}x less)` : ''));
  return { avg, p99, max };
}
scenario('10 players: 2 humans + 8 hard bots, 4 min', 2, 8, 240);
scenario('10 players: 10 humans (worst case for networking), 2 min', 10, 0, 120);
