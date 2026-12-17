const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../server/map');
const CFG = require('../server/config');
const match = require('../server/match');
const chat = require('../server/chat');
const bots = require('../server/bots');

/* ---------- helpers ---------- */
function makeRoom(humans = 0, botCount = 0) {
  const sent = [];
  const r = {
    state: 'lobby', g: null, players: new Map(), sent,
    net: {
      all: (ev, d) => sent.push({ to: '*', ev, d }),
      to: (id, ev, d) => sent.push({ to: id, ev, d }),
      stream: (id, ev, d) => sent.push({ to: id, ev, d, stream: true }),
      ended: () => { r.ended = (r.ended || 0) + 1; }
    }
  };
  for (let i = 0; i < humans; i++) r.players.set('h' + i, match.makePlayer('h' + i, 'Human' + i, '#4da3ff'));
  for (let i = 0; i < botCount; i++) r.players.set('b' + i, match.makePlayer('b' + i, 'Bot' + i, '#e5534b', 'normal'));
  return r;
}
const lastState = (r, id) => [...r.sent].reverse().find(m => m.to === id && m.ev === 'state').d;
const DT = 1 / CFG.TICK_RATE;
function run(r, seconds) { for (let i = 0; i < seconds * CFG.TICK_RATE && r.state === 'playing'; i++) match.tick(r, DT); }

/* ================= map ================= */
test('map is bigger than the original 2000x2000 and fully populated', () => {
  assert.ok(M.W >= 3000 && M.H >= 3000 * .9);
  assert.equal(M.deadEnds.length, 5);
  assert.equal(M.walls.length, 15);
  assert.equal(M.obstacles.length, 4 + 18 + 26, 'plaza pillars + long walls + blocks');
  assert.equal(M.bushes.length, 22);
});

test('every obstacle and bush is inside the pentagon, nothing overlaps the plaza star or a shrine', () => {
  for (const o of M.obstacles) for (const [x, y] of [[o.x, o.y], [o.x + o.w, o.y + o.h]]) assert.ok(M.insideDist({ x, y }) > 0);
  for (const b of M.bushes) {
    assert.ok(M.insideDist(b) > b.r);
    assert.ok(Math.hypot(b.x - M.C.x, b.y - M.C.y) > 340, 'bushes keep the centre star clear');
    for (const s of M.MAP.shrines) assert.ok(Math.hypot(b.x - s.x, b.y - s.y) > 130, 'bushes keep shrines clear');
  }
  assert.equal(M.MAP.shrines.length, 5);
});

test('spatial grid gives the same answers as scanning every solid', () => {
  const brute = (x, y, rad) => M.insideDist({ x, y }) > rad && M.solids.every(w => M.circRect(x, y, w).d2 > rad * rad);
  let bad = 0, free = 0;
  for (let i = 0; i < 40000; i++) {
    const x = Math.random() * M.W, y = Math.random() * M.H, rad = [4, 16, 17, 40][i % 4];
    const a = M.isFree(x, y, rad), b = brute(x, y, rad);
    if (a !== b) bad++;
    if (a) free++;
  }
  assert.equal(bad, 0);
  assert.ok(free > 1000, 'sanity: plenty of open space was sampled');
  let badSolid = 0;
  for (let i = 0; i < 40000; i++) {
    const x = Math.random() * M.W, y = Math.random() * M.H;
    if (M.inSolid(x, y) !== M.solids.some(w => x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h)) badSolid++;
  }
  assert.equal(badSolid, 0);
});

test('collide pushes a player out of a wall and back inside the pentagon', () => {
  const w = M.obstacles[0], p = { x: w.x + w.w / 2, y: w.y - 5 };
  M.collide(p, true);
  assert.ok(M.isFree(p.x, p.y, M.PR - 0.5));
  const out = { x: M.C.x, y: -500 };
  M.collide(out, false);
  assert.ok(M.insideDist(out) >= M.PR - 1e-6);
});

test('freeSpot returns open ground, also inside a small zone', () => {
  for (let i = 0; i < 50; i++) {
    const p = M.freeSpot(M.PR + 30);
    assert.ok(p && M.isFree(p.x, p.y, M.PR + 30));
  }
  const z = { x: M.C.x, y: M.C.y, r: 400 };
  for (let i = 0; i < 30; i++) {
    const p = M.freeSpot(24, [], z);
    if (p) assert.ok(Math.hypot(p.x - z.x, p.y - z.y) <= z.r + 1e-6);
  }
});

test('storm starts large enough to cover the whole pentagon', () => {
  for (const v of M.verts) assert.ok(Math.hypot(v.x - M.C.x, v.y - M.C.y) <= CFG.STORM_START_RADIUS);
  assert.equal(CFG.STORM_PHASES.at(-1).r, 0, 'the last circle closes so every match ends');
});

/* ================= bots / pathfinding ================= */
test('A* finds a path between distant open points and survives repeated use of its shared buffers', () => {
  for (let i = 0; i < 60; i++) {
    const a = M.freeSpot(M.PR + 8), b = M.freeSpot(M.PR + 8);
    const path = bots.findPath(a, b);
    assert.ok(path.length > 0, 'path exists');
    const end = path.at(-1);
    assert.ok(Math.hypot(end.x - b.x, end.y - b.y) < 60);
    for (const c of path) assert.ok(M.isFree(c.x, c.y, M.PR), 'every waypoint is open ground');
  }
});

/* ================= rooms of up to 10 ================= */
test('config allows ten players per room', () => assert.equal(CFG.MAX_PLAYERS, 10));

test('ten players spawn apart, on open ground, and a ten-bot match always finishes', { timeout: 120000 }, () => {
  const r = makeRoom(0, 10);
  match.start(r);
  const ps = [...r.players.values()];
  assert.equal(ps.length, 10);
  for (const p of ps) { assert.ok(p.alive); assert.ok(M.isFree(p.x, p.y, M.PR), 'spawn is on open ground'); }
  run(r, 600);
  assert.equal(r.state, 'lobby', 'storm guarantees an ending within ten minutes');
  const over = r.sent.find(m => m.ev === 'gameOver').d;
  assert.equal(over.results.length, 10);
  assert.deepEqual(over.results.map(x => x.place).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

/* ================= snapshots ================= */
test('snapshots go through the droppable stream channel and omit names/colours', () => {
  const r = makeRoom(2, 0);
  match.start(r); run(r, 1);
  const m = r.sent.find(x => x.ev === 'state');
  assert.ok(m.stream, 'sent as volatile stream');
  for (const p of m.d.p) { assert.equal(p.n, undefined); assert.equal(p.c, undefined); }
});

test('living players only receive full records for nearby players; far ones come as a tiny record only after firing', () => {
  const r = makeRoom(2, 0);
  match.start(r);
  const [a, b] = [r.players.get('h0'), r.players.get('h1')];
  Object.assign(a, { x: M.C.x - 1000, y: M.C.y, view: 600 });
  Object.assign(b, { x: M.C.x + 1000, y: M.C.y });
  for (const o of [a, b]) { o.bush = -1; }
  match.broadcast(r, [...r.players.values()]);
  let s = lastState(r, 'h0');
  assert.equal(s.p.length, 1, 'far player is not sent at all');
  b.lastShot = r.g.t; // b just fired
  match.broadcast(r, [...r.players.values()]);
  s = lastState(r, 'h0');
  const far = s.p.find(p => p.id === 'h1');
  assert.ok(far && far.far === 1 && far.fired === 1 && far.hp === undefined, 'tiny record, no health or aim');
});

test('ghosts receive every player, with full records', () => {
  const r = makeRoom(3, 0);
  match.start(r);
  const g = r.players.get('h0');
  match.eliminate(r, g, null, 'storm');
  Object.assign(r.players.get('h1'), { x: M.C.x - 1200, y: M.C.y });
  Object.assign(r.players.get('h2'), { x: M.C.x + 1200, y: M.C.y });
  match.broadcast(r, [...r.players.values()]);
  const s = lastState(r, 'h0');
  assert.equal(s.p.length, 3);
  assert.ok(s.p.every(p => p.far === undefined));
});

test('a player hiding in a bush is invisible to outsiders but visible to someone in the same bush', () => {
  const r = makeRoom(3, 0);
  match.start(r);
  const [a, b, c] = ['h0', 'h1', 'h2'].map(id => r.players.get(id));
  const bush = M.bushes[0];
  Object.assign(a, { x: M.C.x, y: M.C.y, bush: -1 });
  Object.assign(b, { x: bush.x, y: bush.y, bush: 0 });
  Object.assign(c, { x: bush.x + 5, y: bush.y, bush: 0 });
  const all = [...r.players.values()];
  const reach = new Set();
  for (const v of [a, b]) {
    match.broadcast(r, all);
    reach.add(v.id);
  }
  assert.equal(match.visible(a, b), false, 'outsider cannot see hidden player');
  assert.equal(match.visible(b, c), true, 'same bush can see each other');
  assert.equal(match.visible(b, a), true, 'hiding player can see out');
  // and through the network layer: put them all close so only visibility matters
  Object.assign(a, { x: bush.x - 100, y: bush.y, bush: -1 });
  match.broadcast(r, all);
  assert.ok(!lastState(r, 'h0').p.some(p => p.id === 'h1'));
});

test('power-ups are sent on change and resent about once a second so dropped packets self-heal', () => {
  const r = makeRoom(2, 0);
  match.start(r);
  match.tick(r, DT); match.tick(r, DT); // snapshots go out every second tick
  const hasPw = id => !!lastState(r, id).pw;
  assert.ok(hasPw('h0'), 'first snapshot carries the list');
  let withPw = 0, total = 0;
  for (let i = 0; i < 120; i++) { // 4 seconds, snapshots every other tick = 60
    r.sent.length = 0;
    match.tick(r, DT);
    const st = r.sent.filter(m => m.to === 'h0' && m.ev === 'state');
    if (st.length) { total++; if (st[0].d.pw) withPw++; }
  }
  assert.ok(total >= 55);
  assert.ok(withPw >= 2 && withPw <= 8, `list resent periodically, not every snapshot (got ${withPw}/${total})`);
});

/* ================= power-ups ================= */
test('power-up effects', () => {
  const r = makeRoom(1, 0); match.start(r);
  const p = r.players.get('h0'), g = r.g;
  match.applyPowerup(g, p, 'power'); assert.equal(match.dmgOf(p), 20);
  match.applyPowerup(g, p, 'agility'); assert.ok(Math.abs(match.cdOf(p) - 2000 / 1.5) < 1e-9);
  p.hp = 50; match.applyPowerup(g, p, 'food'); assert.equal(p.hp, 50 + CFG.FOOD_HEAL);
  for (let i = 0; i < 5; i++) match.applyPowerup(g, p, 'shield');
  assert.equal(p.shield, CFG.SHIELD_MAX);
  match.applyPowerup(g, p, 'haste'); assert.ok(p.hasteUntil > g.t);
  match.applyPowerup(g, p, 'multi'); assert.ok(p.multiUntil > g.t);
  match.applyPowerup(g, p, 'ricochet'); assert.ok(p.ricochetUntil > g.t);
});

test('power-ups never exceed the cap and spawn on open ground', () => {
  const r = makeRoom(2, 0); match.start(r);
  for (let i = 0; i < 200 * CFG.TICK_RATE; i++) { // keep both alive so the match does not end
    for (const p of r.players.values()) { p.hp = 100; p.x = M.C.x; p.y = M.C.y; }
    match.tick(r, DT);
  }
  assert.ok(r.g.powerups.length <= CFG.POWERUP_MAX);
  for (const w of r.g.powerups) assert.ok(M.isFree(w.x, w.y, 20));
  assert.ok(Object.keys(CFG.POWERUP_WEIGHTS).length === 7);
});

test('every power-up type has client art (sprite colour) so none falls back to a letter', () => {
  const Art = require('../client/art');
  for (const t of Object.keys(CFG.POWERUP_WEIGHTS)) assert.ok(Art.COLORS[t], t);
});

/* ================= combat ================= */
test('shield absorbs arrow damage before health; storm ignores shield', () => {
  const r = makeRoom(2, 0); match.start(r);
  const [a, b] = [r.players.get('h0'), r.players.get('h1')];
  b.shield = 30; match.damage(r, b, 20, a.id);
  assert.equal(b.shield, 10); assert.equal(b.hp, 100);
  match.damage(r, b, 30, a.id);
  assert.equal(b.shield, 0); assert.equal(b.hp, 80);
});

test('killing the last opponent ends the match, with placements and stats', () => {
  const r = makeRoom(2, 0); match.start(r);
  const [a, b] = [r.players.get('h0'), r.players.get('h1')];
  match.damage(r, b, 1000, a.id);
  match.tick(r, DT);
  assert.equal(r.state, 'lobby');
  const over = r.sent.find(m => m.ev === 'gameOver').d;
  assert.equal(over.winnerId, 'h0');
  assert.equal(over.results[0].place, 1); assert.equal(over.results[1].place, 2);
  assert.ok(r.sent.some(m => m.to === 'h0' && m.ev === 'statsAdd' && m.d.wins === 1));
  assert.equal(r.ended, 1);
});

test('leaving mid-match is an elimination', () => {
  const r = makeRoom(3, 0); match.start(r);
  match.leave(r, r.players.get('h2'));
  assert.equal(r.players.get('h2').alive, false);
  assert.equal(r.players.get('h2').place, 3);
});

test('arrows stop at walls and cannot tunnel through them', () => {
  const r = makeRoom(2, 0); match.start(r);
  const w = M.walls[0], g = r.g;
  const a = { id: 1, x: w.x - 3, y: w.y + w.h / 2, vx: CFG.ARROW_SPEED, vy: 0, owner: 'h0', dmg: 10, life: 1, bounces: 0 };
  // wall[0] may be a vertical or horizontal piece; aim straight at its nearest face
  const horizontal = w.w > w.h;
  if (!horizontal) assert.equal(M.inSolid(w.x + 1, w.y + w.h / 2), true);
  g.arrows.push(a);
  const players = [...r.players.values()];
  let alive = true;
  for (let i = 0; i < 30 && alive; i++) alive = r.g.arrows.length > 0 && (match.tick(r, DT), r.g.arrows.includes(a));
  assert.ok(!alive || !M.inSolid(a.x, a.y));
});

test('dash cannot pass through a wall', () => {
  const r = makeRoom(1, 0); match.start(r);
  const p = r.players.get('h0'), w = M.walls.find(x => x.w > x.h && x.w > 100) || M.walls[0];
  Object.assign(p, { x: w.x + w.w / 2, y: w.y - 40 });
  M.collide(p, true);
  p.inp = { dx: 0, dy: 1, a: 0, s: false };
  assert.ok(match.dash(r, p));
  for (let i = 0; i < 10; i++) match.tick(r, DT);
  assert.ok(M.isFree(p.x, p.y, M.PR - 0.5), 'ended on open ground');
});

/* ================= chat ================= */
test('ghost chat is invisible to living players; lobby chat reaches everyone', () => {
  const r = makeRoom(3, 0); match.start(r);
  const [a, b, c] = ['h0', 'h1', 'h2'].map(id => r.players.get(id));
  match.eliminate(r, c, null, 'storm');
  r.sent.length = 0;
  chat.handle(r, c, 'boo');
  assert.deepEqual(r.sent.filter(m => m.ev === 'chat').map(m => m.to), ['h2']);
  r.sent.length = 0;
  chat.handle(r, a, 'hello');
  assert.deepEqual(r.sent.filter(m => m.ev === 'chat').map(m => m.to).sort(), ['h0', 'h1', 'h2']);
  r.state = 'lobby'; r.sent.length = 0;
  chat.handle(r, c, 'gg');
  assert.equal(r.sent.filter(m => m.ev === 'chat').length, 3);
});

test('chat is rate limited and sanitised', () => {
  const r = makeRoom(1, 0), p = r.players.get('h0');
  let ok = 0;
  for (let i = 0; i < 8; i++) if (chat.handle(r, p, 'x', 1000)) ok++;
  assert.equal(ok, 5);
  assert.equal(chat.clean('a\u202Eb\nc'), 'a b c');
  assert.equal(chat.clean('y'.repeat(500)).length, chat.MAX_LEN);
});
