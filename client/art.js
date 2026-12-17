/* Artwork for the arena, drawn with the plain 2D canvas API.
 *
 * Everything here is drawn ONCE (floor, bushes, power-up sprites) into off-screen canvases, and the
 * game then just copies those onto the screen every frame. That is far cheaper than redrawing
 * hundreds of shapes at 60 fps.
 *
 * The file works in the browser and in Node (with the "canvas" package), which is how the preview
 * images were checked. `mk(w, h)` is a function that creates a canvas of the given size.
 */
const Art = (() => {
  const TAU = Math.PI * 2;
  const COLORS = { power: '#ff5a4f', agility: '#ffd23f', food: '#4fd36b', shield: '#55c8ff', haste: '#ff9bd2', multi: '#ff9f43', ricochet: '#c4a7ff' };

  /* ---------- small helpers ---------- */
  function rng(seed) {
    return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgba = (h, a) => { const [r, g, b] = rgb(h); return `rgba(${r},${g},${b},${a})`; };
  const mixTo = (h, to, k) => { const c = rgb(h).map(v => Math.round(v + (to - v) * k)); return `rgb(${c[0]},${c[1]},${c[2]})`; };
  const lighten = (h, k) => mixTo(h, 255, k), darken = (h, k) => mixTo(h, 0, k);
  const pentPath = (c, V) => { c.beginPath(); V.forEach((v, i) => i ? c.lineTo(v.x, v.y) : c.moveTo(v.x, v.y)); c.closePath(); };
  const circle = (c, x, y, r) => { c.beginPath(); c.arc(x, y, Math.max(0, r), 0, TAU); };
  function insideFn(V) { // signed distance to the nearest pentagon edge (positive = inside)
    const E = V.map((a, i) => { const b = V[(i + 1) % V.length], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); return { a, nx: -dy / l, ny: dx / l }; });
    return (x, y) => { let m = Infinity; for (const e of E) m = Math.min(m, (x - e.a.x) * e.nx + (y - e.a.y) * e.ny); return m; };
  }
  function hexPath(c, x, y, r) {
    c.beginPath();
    for (let i = 0; i < 6; i++) { const a = (60 * i - 30) * Math.PI / 180; i ? c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)) : c.moveTo(x + r * Math.cos(a), y + r * Math.sin(a)); }
    c.closePath();
  }
  const glowLine = (c, pts, col, w, a) => { // a soft line: wide faint pass + narrow bright pass
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const [k, al] of [[4, .07], [2, .14], [1, 1]]) {
      c.lineWidth = w * k; c.strokeStyle = rgba(col, a * al);
      c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.stroke();
    }
  };

  /* ---------- the floor ----------
   * "Observatory ruins": hex-tiled stone that shifts from teal at the centre to violet at the edges,
   * a glowing star engraved in the middle, five coloured corner shrines, runic vaults, cracks and
   * craters, and a shimmering energy wall around the whole arena with stars beyond it. */
  const SHRINE_HUES = ['#4fe0ff', '#58f0a0', '#ffc54d', '#ff6fb5', '#a98bff'];

  function buildFloor(map, mk, scale = 1) {
    const cv = mk(Math.ceil(map.w * scale), Math.ceil(map.h * scale)), c = cv.getContext('2d');
    c.scale(scale, scale);
    const V = map.verts, C = map.c, R = map.r, rand = rng(1337), inside = insideFn(V);

    // stars in the void around the arena
    for (let i = 0; i < 420; i++) {
      const x = rand() * map.w, y = rand() * map.h;
      if (inside(x, y) > -50) continue;
      const big = rand() < .08, a = .25 + rand() * .65;
      c.fillStyle = `rgba(${200 + rand() * 55 | 0},${210 + rand() * 45 | 0},255,${a})`;
      circle(c, x, y, big ? 2.4 : .8 + rand() * 1.2); c.fill();
      if (big) { c.fillStyle = `rgba(160,190,255,${a * .18})`; circle(c, x, y, 9); c.fill(); }
    }

    c.save(); pentPath(c, V); c.clip();

    // base colour: teal core fading to violet rim
    let g = c.createRadialGradient(C.x, C.y, 0, C.x, C.y, R * 1.05);
    g.addColorStop(0, '#173a4a'); g.addColorStop(.45, '#101f33'); g.addColorStop(1, '#171538');
    c.fillStyle = g; c.fillRect(0, 0, map.w, map.h);

    // hex tiles (drawn a bit smaller than their cell so dark grout shows between them)
    const s = 44, dx = Math.sqrt(3) * s, dy = 1.5 * s;
    for (let row = 0, y = 0; y < map.h + s; row++, y += dy) {
      for (let x = (row % 2) * dx / 2; x < map.w + s; x += dx) {
        if (inside(x, y) < -s) continue;
        const d = Math.min(1, Math.hypot(x - C.x, y - C.y) / R), hue = 188 + d * 82, lit = rand() < .035;
        hexPath(c, x, y, s - 2.6);
        c.fillStyle = `hsl(${hue},${34 + (1 - d) * 8}%,${12.5 + rand() * 5.5 + (1 - d) * 3}%)`; c.fill();
        if (lit) { c.fillStyle = `hsla(${hue + 10},75%,50%,.13)`; c.fill(); c.lineWidth = 1.5; c.strokeStyle = `hsla(${hue + 10},85%,65%,.32)`; c.stroke(); }
        // faint bevel on the upper two edges
        c.beginPath(); c.moveTo(x - (s - 2.6) * .866, y - (s - 2.6) * .5); c.lineTo(x, y - (s - 2.6)); c.lineTo(x + (s - 2.6) * .866, y - (s - 2.6) * .5);
        c.lineWidth = 1.6; c.strokeStyle = 'rgba(255,255,255,.055)'; c.stroke();
      }
    }

    // soft patches of coloured light
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const x = rand() * map.w, y = rand() * map.h, r = 120 + rand() * 170, hue = 175 + rand() * 110;
      const gg = c.createRadialGradient(x, y, 0, x, y, r);
      gg.addColorStop(0, `hsla(${hue},80%,50%,.07)`); gg.addColorStop(1, `hsla(${hue},80%,50%,0)`);
      c.fillStyle = gg; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    c.globalCompositeOperation = 'source-over';

    // grass patches under the hiding spots
    for (const b of map.bushes) {
      const gg = c.createRadialGradient(b.x, b.y, b.r * .4, b.x, b.y, b.r * 1.45);
      gg.addColorStop(0, 'rgba(20,70,40,.55)'); gg.addColorStop(1, 'rgba(20,70,40,0)');
      c.fillStyle = gg; circle(c, b.x, b.y, b.r * 1.45); c.fill();
    }

    // central plaza
    g = c.createRadialGradient(C.x, C.y, 40, C.x, C.y, 330);
    g.addColorStop(0, 'rgba(70,220,255,.20)'); g.addColorStop(.6, 'rgba(20,40,70,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; circle(c, C.x, C.y, 330); c.fill();

    // inlaid lines from the centre to every corner shrine
    V.forEach((v, i) => {
      const a = Math.atan2(v.y - C.y, v.x - C.x), p0 = { x: C.x + Math.cos(a) * 300, y: C.y + Math.sin(a) * 300 };
      const p1 = { x: v.x - Math.cos(a) * (R * .2), y: v.y - Math.sin(a) * (R * .2) };
      glowLine(c, [p0, p1], SHRINE_HUES[i], 3, .5);
    });
    // rings
    c.setLineDash([46, 26]);
    for (const [f, col] of [[.3, '#6fdcff'], [.56, '#8fb6ff'], [.8, '#b59bff']]) {
      c.lineWidth = 4; c.strokeStyle = rgba(col, .28); circle(c, C.x, C.y, R * f); c.stroke();
    }
    c.setLineDash([]);
    for (const f of [.3, .56, .8]) { c.lineWidth = 1.5; c.strokeStyle = 'rgba(190,230,255,.12)'; circle(c, C.x, C.y, R * f + 12); c.stroke(); }

    // engraved star in the middle
    const star = [0, 1, 2, 3, 4].map(i => { const a = (-90 + 144 * i) * Math.PI / 180; return { x: C.x + Math.cos(a) * 250, y: C.y + Math.sin(a) * 250 }; });
    star.push(star[0]);
    glowLine(c, star, '#9fe8ff', 4, .9);
    glowLine(c, [0, 1, 2, 3, 4, 0].map(i => { const a = (-90 + 72 * i) * Math.PI / 180; return { x: C.x + Math.cos(a) * 250, y: C.y + Math.sin(a) * 250 }; }), '#6fdcff', 2, .5);
    circle(c, C.x, C.y, 250); c.lineWidth = 3; c.strokeStyle = 'rgba(159,232,255,.35)'; c.stroke();
    g = c.createRadialGradient(C.x, C.y, 0, C.x, C.y, 70);
    g.addColorStop(0, 'rgba(210,250,255,.55)'); g.addColorStop(1, 'rgba(110,220,255,0)');
    c.fillStyle = g; circle(c, C.x, C.y, 70); c.fill();

    // corner shrines
    V.forEach((v, i) => {
      const col = SHRINE_HUES[i], x = map.shrines[i].x, y = map.shrines[i].y;
      const gg = c.createRadialGradient(x, y, 10, x, y, 130);
      gg.addColorStop(0, rgba(col, .45)); gg.addColorStop(1, rgba(col, 0));
      c.fillStyle = gg; circle(c, x, y, 130); c.fill();
      c.setLineDash([16, 10]); c.lineWidth = 4; c.strokeStyle = rgba(col, .8); circle(c, x, y, 78); c.stroke(); c.setLineDash([]);
      c.lineWidth = 2; c.strokeStyle = rgba(col, .5); circle(c, x, y, 52); c.stroke();
      const q = [[0, -34], [34, 0], [0, 34], [-34, 0], [0, -34]].map(([ox, oy]) => ({ x: x + ox, y: y + oy }));
      glowLine(c, q, col, 3, .9);
      c.fillStyle = rgba(col, .8); circle(c, x, y, 7); c.fill();
    });

    // runic vaults (the U-shaped dead ends)
    for (const d of map.deadEnds) {
      c.fillStyle = 'rgba(4,6,16,.55)'; c.fillRect(d.x, d.y, d.w, d.h);
      c.setLineDash([10, 8]); c.lineWidth = 2; c.strokeStyle = 'rgba(190,130,255,.35)'; c.strokeRect(d.x + 16, d.y + 16, d.w - 32, d.h - 32); c.setLineDash([]);
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      glowLine(c, [{ x: cx, y: cy - 30 }, { x: cx + 30, y: cy }, { x: cx, y: cy + 30 }, { x: cx - 30, y: cy }, { x: cx, y: cy - 30 }], '#c98bff', 3, .85);
      c.fillStyle = 'rgba(220,170,255,.9)'; circle(c, cx, cy, 5); c.fill();
    }

    // cracks, craters and crystal shards
    for (let i = 0; i < 110; i++) {
      let x = rand() * map.w, y = rand() * map.h;
      if (inside(x, y) < 60) continue;
      let a = rand() * TAU; const pts = [{ x, y }];
      for (let k = 0, n = 3 + rand() * 3 | 0; k < n; k++) { a += (rand() - .5) * 1.2; x += Math.cos(a) * (16 + rand() * 26); y += Math.sin(a) * (16 + rand() * 26); pts.push({ x, y }); }
      c.lineJoin = 'round'; c.lineWidth = 2.2; c.strokeStyle = 'rgba(0,0,0,.42)';
      c.beginPath(); pts.forEach((p, j) => j ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.stroke();
      c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.05)';
      c.beginPath(); pts.forEach((p, j) => j ? c.lineTo(p.x + 1.5, p.y + 1.5) : c.moveTo(p.x + 1.5, p.y + 1.5)); c.stroke();
    }
    for (let i = 0; i < 34; i++) {
      const x = rand() * map.w, y = rand() * map.h, r = 14 + rand() * 22;
      if (inside(x, y) < 90) continue;
      c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(x, y, r, r * .62, 0, 0, TAU); c.fill();
      c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,.08)'; c.beginPath(); c.ellipse(x, y, r, r * .62, 0, .15 * Math.PI, .85 * Math.PI); c.stroke();
    }
    for (let i = 0; i < 46; i++) {
      const x = rand() * map.w, y = rand() * map.h, hue = rand() < .5 ? '#6fdcff' : '#c98bff';
      if (inside(x, y) < 110) continue;
      const gg = c.createRadialGradient(x, y, 0, x, y, 34);
      gg.addColorStop(0, rgba(hue, .35)); gg.addColorStop(1, rgba(hue, 0));
      c.fillStyle = gg; circle(c, x, y, 34); c.fill();
      for (let k = 0, n = 2 + rand() * 3 | 0; k < n; k++) {
        const a = -Math.PI / 2 + (rand() - .5) * 1.1, h = 9 + rand() * 13, ox = (k - n / 2) * 6;
        c.beginPath(); c.moveTo(x + ox, y + 4); c.lineTo(x + ox + Math.cos(a) * h * .3 - 3, y + 4 - h * .55); c.lineTo(x + ox + Math.cos(a) * h * .5, y + 4 - h); c.lineTo(x + ox + 3.5, y + 4 - h * .5); c.closePath();
        c.fillStyle = rgba(hue, .75); c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.55)'; c.stroke();
      }
    }

    // darken towards the rim
    pentPath(c, V); c.lineWidth = 90; c.strokeStyle = 'rgba(2,3,10,.34)'; c.stroke();
    c.restore();

    // energy wall around the arena
    pentPath(c, V); c.lineJoin = 'round';
    for (const [w, col] of [[84, 'rgba(110,80,255,.05)'], [52, 'rgba(120,90,255,.09)'], [28, 'rgba(150,120,255,.18)'], [13, '#6a52ff'], [4.5, '#e2daff']]) {
      c.lineWidth = w; c.strokeStyle = col; c.stroke();
    }
    return cv;
  }

  /* ---------- walls and obstacles (cheap enough to draw live; only what is on screen) ---------- */
  function drawSolids(c, map, vw) {
    const on = r => r.x < vw.x1 && r.x + r.w > vw.x0 && r.y < vw.y1 && r.y + r.h > vw.y0;
    c.fillStyle = 'rgba(0,0,0,.38)'; c.beginPath();
    for (const r of map.walls) if (on(r)) c.rect(r.x + 6, r.y + 9, r.w, r.h);
    for (const r of map.obstacles) if (on(r)) c.rect(r.x + 7, r.y + 10, r.w, r.h);
    c.fill();

    // vault walls: dark blue stone with a violet edge light
    for (const r of map.walls) {
      if (!on(r)) continue;
      c.fillStyle = '#2b3252'; c.fillRect(r.x, r.y, r.w, r.h);
      c.fillStyle = '#4a5488'; c.fillRect(r.x, r.y, r.w, Math.min(5, r.h / 2));
      c.lineWidth = 2; c.strokeStyle = 'rgba(170,130,255,.7)'; c.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
    }
    for (const r of map.obstacles) {
      if (!on(r)) continue;
      const thin = Math.min(r.w, r.h) <= 30, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      if (thin) { // ancient wall with a glowing inlay
        c.fillStyle = '#3b3957'; c.fillRect(r.x, r.y, r.w, r.h);
        c.fillStyle = '#625d8c'; c.fillRect(r.x, r.y, r.w, Math.min(4, r.h / 2));
        const horiz = r.w > r.h, a = horiz ? { x: r.x + 14, y: cy } : { x: cx, y: r.y + 14 }, b = horiz ? { x: r.x + r.w - 14, y: cy } : { x: cx, y: r.y + r.h - 14 };
        c.lineCap = 'round';
        c.lineWidth = 8; c.strokeStyle = 'rgba(90,230,255,.22)'; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
        c.lineWidth = 3; c.strokeStyle = 'rgba(140,240,255,.95)'; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
        c.lineWidth = 1.5; c.strokeStyle = 'rgba(0,0,0,.35)'; c.strokeRect(r.x + .75, r.y + .75, r.w - 1.5, r.h - 1.5);
      } else { // crystal-topped stone block
        c.fillStyle = '#4d4470'; c.fillRect(r.x, r.y, r.w, r.h);
        c.fillStyle = '#6a5f99'; c.fillRect(r.x + 5, r.y + 5, r.w - 10, r.h - 10);
        c.fillStyle = '#7d72ae'; c.fillRect(r.x + 5, r.y + 5, r.w - 10, Math.min(8, (r.h - 10) / 2));
        const hw = Math.min(r.w, r.h) * .26;
        c.beginPath(); c.moveTo(cx, cy - hw * 1.25); c.lineTo(cx + hw, cy); c.lineTo(cx, cy + hw * 1.25); c.lineTo(cx - hw, cy); c.closePath();
        c.fillStyle = 'rgba(100,235,255,.35)'; c.fill(); c.lineWidth = 2; c.strokeStyle = 'rgba(170,245,255,.95)'; c.stroke();
        c.lineWidth = 1.5; c.strokeStyle = 'rgba(0,0,0,.4)'; c.strokeRect(r.x + .75, r.y + .75, r.w - 1.5, r.h - 1.5);
      }
    }
  }

  /* ---------- hiding spots ---------- */
  function bushSprite(b, mk) {
    const size = Math.ceil((b.r + 14) * 2), cv = mk(size, size), c = cv.getContext('2d'), m = size / 2;
    const rand = rng(b.x * 31 + b.y * 17 + 5);
    c.fillStyle = 'rgba(0,25,12,.4)'; circle(c, m + 3, m + 5, b.r * .98); c.fill();
    const leaves = [], n = 14 + (b.r / 6 | 0);
    for (let i = 0; i < n; i++) {
      const size0 = b.r * (.27 + rand() * .15), a = rand() * TAU, rad = Math.sqrt(rand()) * (b.r * 1.03 - size0);
      leaves.push({ x: m + Math.cos(a) * rad, y: m + Math.sin(a) * rad, s: size0, hue: 112 + rand() * 45, l: 19 + rand() * 15 });
    }
    leaves.sort((p, q) => p.y - q.y);
    for (const L of leaves) {
      c.fillStyle = `hsl(${L.hue},48%,${L.l}%)`; circle(c, L.x, L.y, L.s); c.fill();
      c.lineWidth = 2; c.strokeStyle = `hsla(${L.hue},55%,10%,.5)`; c.stroke();
      c.fillStyle = `hsla(${L.hue},62%,${L.l + 17}%,.55)`; circle(c, L.x - L.s * .28, L.y - L.s * .32, L.s * .5); c.fill();
    }
    for (let i = 0; i < 7; i++) {
      const L = leaves[rand() * leaves.length | 0];
      c.fillStyle = ['#ffd9ec', '#fff3b0', '#ffffff'][i % 3]; circle(c, L.x + (rand() - .5) * L.s, L.y + (rand() - .5) * L.s, 2.2 + rand() * 1.4); c.fill();
    }
    return cv;
  }

  /* ---------- power-ups ----------
   * Each is a glossy gem-orb with a vector icon, a rotating dashed ring and orbiting sparkles.
   * The orb and ring are pre-drawn sprites (128 px, shown at 64 world px, so they stay crisp);
   * only the motion is computed each frame. */
  const SPR = 128, ICON = 19;
  const paint = c => { c.lineJoin = 'round'; c.fillStyle = '#fff'; c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = .13; c.fill(); c.stroke(); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); paint(c); };
  const strokeLine = (c, pts, w) => {
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const [k, col] of [[w + .16, 'rgba(0,0,0,.5)'], [w, '#fff']]) { c.lineWidth = k; c.strokeStyle = col; c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); }
  };
  const ICONS = {
    power(c) { // sword
      poly(c, [[0, -1], [.21, -.72], [.21, .22], [-.21, .22], [-.21, -.72]]);
      poly(c, [[-.58, .22], [.58, .22], [.58, .42], [-.58, .42]]);
      poly(c, [[-.1, .42], [.1, .42], [.1, .8], [-.1, .8]]);
      c.beginPath(); c.arc(0, .9, .15, 0, TAU); paint(c);
    },
    agility(c) { // lightning bolt
      poly(c, [[.3, -1], [-.58, .12], [-.06, .12], [-.3, 1], [.58, -.16], [.06, -.16]]);
    },
    food(c) { // heart
      c.beginPath(); c.moveTo(0, .85); c.bezierCurveTo(-1.15, .1, -.75, -.95, 0, -.38); c.bezierCurveTo(.75, -.95, 1.15, .1, 0, .85); c.closePath(); paint(c);
    },
    shield(c) {
      c.beginPath(); c.moveTo(0, -.98); c.lineTo(.82, -.62); c.lineTo(.76, .14); c.quadraticCurveTo(.6, .72, 0, 1); c.quadraticCurveTo(-.6, .72, -.76, .14); c.lineTo(-.82, -.62); c.closePath(); paint(c);
      c.beginPath(); c.moveTo(0, -.7); c.lineTo(0, .72); c.lineWidth = .12; c.strokeStyle = 'rgba(0,0,0,.28)'; c.stroke();
    },
    haste(c) { // double chevron
      for (const x0 of [-.85, -.18]) poly(c, [[x0, -.85], [x0 + .42, -.85], [x0 + .88, 0], [x0 + .42, .85], [x0, .85], [x0 + .46, 0]]);
    },
    multi(c) { // three arrows fanned out
      for (const a of [-.6, 0, .6]) {
        c.save(); c.translate(0, .95); c.rotate(a);
        strokeLine(c, [[0, 0], [0, -1.4]], .15);
        poly(c, [[0, -1.9], [.27, -1.38], [-.27, -1.38]]);
        c.restore();
      }
    },
    ricochet(c) { // bouncing arrow
      strokeLine(c, [[-.88, .7], [-.22, -.62], [.26, .56], [.66, -.34]], .22);
      poly(c, [[.94, -.82], [.98, -.1], [.3, -.38]]);
    }
  };

  function orbSprite(type, mk) {
    const cv = mk(SPR, SPR), c = cv.getContext('2d'), m = SPR / 2, col = COLORS[type], R0 = 30;
    let g = c.createRadialGradient(m, m, 8, m, m, m);
    g.addColorStop(0, rgba(col, .6)); g.addColorStop(.5, rgba(col, .2)); g.addColorStop(1, rgba(col, 0));
    c.fillStyle = g; c.fillRect(0, 0, SPR, SPR);
    g = c.createRadialGradient(m - 10, m - 12, 3, m, m, R0);
    g.addColorStop(0, '#fff'); g.addColorStop(.22, lighten(col, .55)); g.addColorStop(.7, col); g.addColorStop(1, darken(col, .55));
    circle(c, m, m, R0); c.fillStyle = g; c.fill();
    c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,.9)'; c.stroke();
    c.lineWidth = 1.5; c.strokeStyle = rgba('#000000', .25); circle(c, m, m, R0 - 4); c.stroke();
    c.save(); c.translate(m, m); c.scale(ICON, ICON); c.translate(0, .04); ICONS[type](c); c.restore();
    c.fillStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.ellipse(m - 11, m - 15, 11, 6, -.65, 0, TAU); c.fill();
    return cv;
  }
  function ringSprite(type, mk) {
    const cv = mk(SPR, SPR), c = cv.getContext('2d'), m = SPR / 2, col = COLORS[type];
    c.setLineDash([11, 9]); c.lineWidth = 3; c.strokeStyle = rgba(col, .95); circle(c, m, m, 44); c.stroke(); c.setLineDash([]);
    c.lineWidth = 1.5; c.strokeStyle = rgba(col, .4); circle(c, m, m, 50); c.stroke();
    for (let i = 0; i < 4; i++) {
      const a = i * TAU / 4; c.save(); c.translate(m + Math.cos(a) * 44, m + Math.sin(a) * 44); c.rotate(a + Math.PI / 4);
      c.fillStyle = '#fff'; c.fillRect(-4, -4, 8, 8); c.lineWidth = 1.5; c.strokeStyle = col; c.strokeRect(-4, -4, 8, 8); c.restore();
    }
    return cv;
  }
  function powerupSprites(mk) {
    const out = {};
    for (const t of Object.keys(COLORS)) out[t] = { orb: orbSprite(t, mk), ring: ringSprite(t, mk) };
    return out;
  }
  const easeOutBack = t => { const k = 1.70158; return 1 + (k + 1) * Math.pow(t - 1, 3) + k * Math.pow(t - 1, 2); };

  /* Draw one power-up at its world position. `born` is when it first appeared (for the pop-in). */
  function drawPowerup(c, sprites, w, now, born) {
    const s = sprites[w.t], age = Math.min(1, (now - born) / 450), pop = age < 1 ? easeOutBack(age) : 1;
    const bob = Math.sin(now / 320 + w.id * 1.7) * 3, pulse = 1 + Math.sin(now / 260 + w.id) * .045, col = COLORS[w.t];
    c.fillStyle = 'rgba(0,0,0,.32)'; c.beginPath(); c.ellipse(w.x, w.y + 16, 11 * pop, 4 * pop, 0, 0, TAU); c.fill();
    c.save(); c.translate(w.x, w.y - 2 + bob); c.scale(pop, pop);
    c.save(); c.rotate(now / 1100 * (w.id % 2 ? 1 : -1)); c.drawImage(s.ring, -32, -32, 64, 64); c.restore();
    c.drawImage(s.orb, -32 * pulse, -32 * pulse, 64 * pulse, 64 * pulse);
    for (let i = 0; i < 3; i++) { // orbiting sparkles
      const a = now / 520 + i * TAU / 3 + w.id, rr = 27 + Math.sin(now / 210 + i) * 2, x = Math.cos(a) * rr, y = Math.sin(a) * rr * .6;
      c.fillStyle = rgba(col, .35); circle(c, x, y, 3.6); c.fill();
      c.fillStyle = 'rgba(255,255,255,.95)'; circle(c, x, y, 1.5); c.fill();
    }
    c.restore();
  }

  return { COLORS, buildFloor, drawSolids, bushSprite, powerupSprites, drawPowerup, rgba };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Art;
