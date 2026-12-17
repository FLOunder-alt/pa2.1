/* Pentagon map: geometry, deterministic generation and collision helpers.
 *
 * The arena is 3200 x 3000 world px (the first version was about 2000 x 2000).
 * Walls and obstacles live in a spatial grid, so collision checks only look at the
 * few solids near a point instead of scanning all of them.
 */
const W = 3200, H = 3000;                      // world size
const C = { x: 1600, y: 1600 }, R = 1500, PR = 16; // centre, pentagon radius, player radius
const K = R / 900;                             // scale versus the original layout

const verts = [0, 1, 2, 3, 4].map(i => {
  const a = (-90 + 72 * i) * Math.PI / 180;
  return { x: Math.round(C.x + R * Math.cos(a)), y: Math.round(C.y + R * Math.sin(a)) };
});
// edges with inward unit normals
const edges = verts.map((a, i) => {
  const b = verts[(i + 1) % 5], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy);
  return { a, nx: -dy / l, ny: dx / l };
});
// signed distance to nearest pentagon edge (positive = inside)
function insideDist(p) {
  let m = Infinity;
  for (const e of edges) m = Math.min(m, (p.x - e.a.x) * e.nx + (p.y - e.a.y) * e.ny);
  return m;
}
let seed = 20240611;
function rnd() { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
const hit = (a, b, p = 0) => a.x < b.x + b.w + p && a.x + a.w > b.x - p && a.y < b.y + b.h + p && a.y + a.h > b.y - p;
function circRect(x, y, b) {
  const nx = Math.max(b.x, Math.min(x, b.x + b.w)), ny = Math.max(b.y, Math.min(y, b.y + b.h));
  const dx = x - nx, dy = y - ny;
  return { dx, dy, d2: dx * dx + dy * dy };
}

const walls = [], deadEnds = [], obstacles = [], bushes = [];

// Dead ends: U-shaped vaults (3 walls) with one open side. Positions come from the original layout, scaled up.
const sx = v => C.x + (v - 1000) * K, sy = v => C.y + (v - 1000) * K;
function U(cx, cy, o) {
  const s = 210, t = 24, x = Math.round(sx(cx) - s / 2), y = Math.round(sy(cy) - s / 2);
  const sets = {
    n: [[x, y + s - t, s, t], [x, y, t, s], [x + s - t, y, t, s]],
    s: [[x, y, s, t], [x, y, t, s], [x + s - t, y, t, s]],
    e: [[x, y, t, s], [x, y, s, t], [x, y + s - t, s, t]],
    w: [[x + s - t, y, t, s], [x, y, s, t], [x, y + s - t, s, t]]
  };
  sets[o].forEach(([x, y, w, h]) => walls.push({ x, y, w, h }));
  deadEnds.push({ x, y, w: s, h: s, open: o });
}
[[975, 335, 's'], [1475, 715, 'w'], [1325, 1425, 'n'], [675, 1425, 'n'], [525, 715, 'e']].forEach(a => U(...a));

// The plaza: four stone pillars around the centre of the arena
const PILLAR = 64, PILLAR_D = 150;
for (const [ox, oy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
  obstacles.push({ x: C.x + ox * PILLAR_D - PILLAR / 2, y: C.y + oy * PILLAR_D - PILLAR / 2, w: PILLAR, h: PILLAR });
}
const PLAZA = { x: C.x - 230, y: C.y - 230, w: 460, h: 460 };
// Corner shrines (decoration): one inside each vertex, kept free of obstacles and bushes
const shrines = verts.map(v => ({ x: Math.round(v.x + (C.x - v.x) * .14), y: Math.round(v.y + (C.y - v.y) * .14) }));
const nearShrine = (x, y, r) => shrines.some(s => Math.hypot(s.x - x, s.y - y) < r);

// 44 more obstacles: 18 long thin walls + 26 blocks
const LONG = 18, BLOCKS = 26;
let longs = 0, blocks = 0;
for (let n = 0; n < 40000 && longs + blocks < LONG + BLOCKS; n++) {
  const wantLong = longs < LONG, horiz = rnd() < .5;
  let w, h;
  if (wantLong) { w = horiz ? 220 + rnd() * 180 : 24; h = horiz ? 24 : 220 + rnd() * 180; }
  else { w = 60 + rnd() * 90; h = 60 + rnd() * 90; }
  const r = { x: Math.round(200 + rnd() * (W - 400)), y: Math.round(120 + rnd() * (H - 250)), w: Math.round(w), h: Math.round(h) };
  const ok = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]].every(([x, y]) => insideDist({ x, y }) > 110)
    && !walls.some(o => hit(r, o, 70)) && !obstacles.some(o => hit(r, o, 70))
    && !hit(r, PLAZA) && !nearShrine(r.x + r.w / 2, r.y + r.h / 2, 140 + Math.max(r.w, r.h) / 2);
  if (ok) { obstacles.push(r); if (wantLong) longs++; else blocks++; }
}
const solids = walls.concat(obstacles);

// 22 hiding spots (bushes): players inside are invisible to players outside
for (let n = 0; n < 40000 && bushes.length < 22; n++) {
  const b = { x: Math.round(200 + rnd() * (W - 400)), y: Math.round(150 + rnd() * (H - 300)), r: 62 + (rnd() * 30 | 0) };
  const ok = insideDist(b) > b.r + 30
    && Math.hypot(b.x - C.x, b.y - C.y) > 340 + b.r && !nearShrine(b.x, b.y, 130 + b.r)
    && solids.every(w => circRect(b.x, b.y, w).d2 > (b.r + 20) ** 2)
    && bushes.every(o => Math.hypot(o.x - b.x, o.y - b.y) > o.r + b.r + 70);
  if (ok) bushes.push(b);
}
const MAP = { verts, walls, obstacles, bushes, deadEnds, shrines, w: W, h: H, c: C, r: R };

/* ---------------- Spatial grid ----------------
 * Each cell lists every solid within PAD px of the cell, so a query for a circle of radius <= PAD
 * around a point only has to look at one cell. Larger radii fall back to scanning every solid. */
const GRID = 128, PAD = 64, GX = Math.ceil(W / GRID), GY = Math.ceil(H / GRID);
const cells = Array.from({ length: GX * GY }, () => []);
for (const s of solids) {
  const x0 = Math.max(0, Math.floor((s.x - PAD) / GRID)), x1 = Math.min(GX - 1, Math.floor((s.x + s.w + PAD) / GRID));
  const y0 = Math.max(0, Math.floor((s.y - PAD) / GRID)), y1 = Math.min(GY - 1, Math.floor((s.y + s.h + PAD) / GRID));
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) cells[cy * GX + cx].push(s);
}
const NONE = [];
function near(x, y, rad = 0) {
  if (rad > PAD) return solids;
  const cx = Math.floor(x / GRID), cy = Math.floor(y / GRID);
  return cx < 0 || cy < 0 || cx >= GX || cy >= GY ? NONE : cells[cy * GX + cx];
}

/* Can a circle of the given radius stand at (x, y)? */
function isFree(x, y, rad) {
  if (insideDist({ x, y }) <= rad) return false;
  const list = near(x, y, rad), r2 = rad * rad;
  for (let i = 0; i < list.length; i++) if (circRect(x, y, list[i]).d2 <= r2) return false;
  return true;
}
function inSolid(x, y) {
  const list = near(x, y);
  for (let i = 0; i < list.length; i++) {
    const w = list[i];
    if (x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h) return true;
  }
  return false;
}

/* Is the straight segment a->b clear for a circle of radius rad? */
function lineClear(a, b, rad) {
  const d = Math.hypot(b.x - a.x, b.y - a.y), step = Math.min(14, rad + 8), n = Math.max(1, Math.ceil(d / step));
  for (let i = 1; i <= n; i++) {
    if (!isFree(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n, rad)) return false;
  }
  return true;
}

/* Random open spot. zone = {x,y,r} restricts it to a circle. Returns null if none found. */
function freeSpot(margin, avoid = [], zone = null) {
  for (let n = 0; n < 600; n++) {
    let p;
    if (zone) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * zone.r;
      p = { x: zone.x + Math.cos(a) * d, y: zone.y + Math.sin(a) * d };
    } else p = { x: 170 + Math.random() * (W - 340), y: 100 + Math.random() * (H - 190) };
    if (insideDist(p) > margin + 40 && near(p.x, p.y, margin).every(w => circRect(p.x, p.y, w).d2 > margin * margin)
      && avoid.every(o => Math.hypot(o.x - p.x, o.y - p.y) > 300)) return p;
  }
  return null;
}

/* Push a circle out of walls (if solid) and keep it inside the pentagon */
function collide(p, solid) {
  for (let it = 0; it < 2; it++) {
    if (solid) {
      const list = near(p.x, p.y, PR);
      for (let i = 0; i < list.length; i++) {
        const c = circRect(p.x, p.y, list[i]);
        if (c.d2 < PR * PR && c.d2 > 0) { const d = Math.sqrt(c.d2), k = (PR - d) / d; p.x += c.dx * k; p.y += c.dy * k; }
      }
    }
    for (const e of edges) {
      const d = (p.x - e.a.x) * e.nx + (p.y - e.a.y) * e.ny;
      if (d < PR) { p.x += e.nx * (PR - d); p.y += e.ny * (PR - d); }
    }
  }
}

module.exports = { W, H, C, R, PR, verts, edges, walls, obstacles, bushes, deadEnds, solids, MAP, insideDist, circRect, isFree, inSolid, lineClear, freeSpot, collide, near };
