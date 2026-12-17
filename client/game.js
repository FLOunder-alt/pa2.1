const $ = s => document.querySelector(s);
// WebSocket first (no long-polling round trips); polling is only a fallback for restrictive networks.
const socket = io({ transports: ['websocket', 'polling'] });
const LS_ACC = 'arena_account', LS_ROOMS = 'arena_rooms';

let acc = JSON.parse(localStorage.getItem(LS_ACC) || 'null');
let room = null, myCfg = null, inGame = false, matchOver = false, map = null, S = null;

const saveAcc = () => localStorage.setItem(LS_ACC, JSON.stringify(acc));
const getRooms = () => JSON.parse(localStorage.getItem(LS_ROOMS) || '[]');
const setRooms = r => localStorage.setItem(LS_ROOMS, JSON.stringify(r));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const dot = color => { const d = el('span', undefined, 'dot'); d.style.background = color; return d; };
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
// Only touch the DOM when a value actually changed (the HUD is updated 15 times a second).
const setTxt = (e, v) => { if (e._t !== v) { e._t = v; e.textContent = v; } };
const setW = (e, pct) => { const v = Math.max(0, Math.min(100, pct)).toFixed(1) + '%'; if (e._w !== v) { e._w = v; e.style.width = v; } };

let screen = 'account';
function show(id) {
  screen = id;
  document.querySelectorAll('.screen').forEach(e => e.classList.add('hidden'));
  $('#' + id).classList.remove('hidden');
  $('#chat').classList.toggle('hidden', !(room || inGame) || (id !== 'room' && id !== 'game'));
  updateChatMode();
}
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 3000);
}

/* ---------------- Sound ---------------- */
const renderSoundBtn = () => { $('#soundBtn').textContent = `Sound: ${Sound.muted ? 'off' : 'on'}`; };
function toggleSound() { Sound.toggle(); renderSoundBtn(); }
addEventListener('pointerdown', Sound.unlock);
addEventListener('keydown', Sound.unlock);
$('#soundBtn').addEventListener('click', e => { toggleSound(); e.currentTarget.blur(); });
renderSoundBtn();

/* ---------------- Account ---------------- */
function renderMe() {
  $('#me').innerHTML = `<span class="dot" style="background:${esc(acc.color)}"></span><b>${esc(acc.username)}</b>
    <span class="muted" style="margin:0">Kills ${acc.kills} &middot; Wins ${acc.wins}</span>`;
}
function register() {
  socket.emit('register', acc, res => {
    if (!res) return;
    acc.username = res.username;
    saveAcc(); renderMe();
  });
}
$('#accountForm').addEventListener('submit', e => {
  e.preventDefault();
  const username = $('#acc-name').value.trim();
  if (username.length < 2) return toast('Username needs at least 2 characters.');
  acc = { username, color: $('#acc-color').value, kills: 0, wins: 0 };
  saveAcc(); renderMe(); register(); renderMyRooms(); show('lobby');
});
$('#resetAcc').addEventListener('click', () => {
  if (!confirm('Delete this account (name, color, kills, wins) from this browser?')) return;
  localStorage.removeItem(LS_ACC); acc = null; show('account');
});

/* ---------------- Lobby ---------------- */
function renderRoomList(list) {
  $('#roomList').innerHTML = list.length ? list.map(r => `
    <div class="item"><span class="grow">${esc(r.name)} ${r.locked ? '🔒' : ''}</span>
      <span class="muted" style="margin:0">${r.count}/${r.max}${r.bots ? ` · ${r.bots} bot${r.bots > 1 ? 's' : ''}` : ''}${r.state !== 'lobby' ? ' · playing' : ''}</span>
      <button class="small" data-act="join" data-name="${esc(r.name)}" data-locked="${r.locked}" ${r.state !== 'lobby' || r.count + r.bots >= r.max && !r.bots ? 'disabled' : ''}>Join</button>
    </div>`).join('') : '<div class="empty">No public rooms yet. Create one!</div>';
}
function renderMyRooms() {
  const rs = getRooms();
  $('#myRooms').innerHTML = rs.length ? rs.map((r, i) => `
    <div class="item"><span class="grow">${esc(r.name)} <span class="muted">(${r.max} max, ${r.isPublic ? 'public' : 'private'})</span></span>
      <button class="small" data-act="reopen" data-i="${i}">Reopen</button>
      <button class="small danger" data-act="delete" data-i="${i}">Delete</button>
    </div>`).join('') : '<div class="empty">Rooms you close are saved here.</div>';
}
// The server sends roomUpdate before the create/join ack, so the room is already filled in here.
function enterRoomAck(res) {
  if (!res.ok) { myCfg = null; return toast(res.error); }
  show('room');
}
function createRoom(cfg) { clearChat(); myCfg = cfg; socket.emit('createRoom', cfg, enterRoomAck); }
function joinRoom(name, password) { clearChat(); socket.emit('joinRoom', { name, password }, enterRoomAck); }
function leaveToLobby() {
  room = null; stopGame(); clearChat(); show('lobby');
}

$('#createForm').addEventListener('submit', e => {
  e.preventDefault();
  createRoom({ name: $('#cr-name').value.trim(), max: +$('#cr-max').value, password: $('#cr-pass').value, isPublic: $('#cr-pub').value === '1' });
});
$('#joinForm').addEventListener('submit', e => { e.preventDefault(); joinRoom($('#j-name').value, $('#j-pass').value); });

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'join') {
    const pw = b.dataset.locked === 'true' ? prompt('Room password:') : '';
    if (pw !== null) joinRoom(b.dataset.name, pw);
  } else if (act === 'kick') socket.emit('kick', b.dataset.id);
  else if (act === 'reopen') {
    const rs = getRooms(), cfg = rs[+b.dataset.i]; if (!cfg) return;
    myCfg = cfg; clearChat();
    socket.emit('createRoom', cfg, res => {
      if (!res.ok) { myCfg = null; return toast(res.error); }
      rs.splice(+b.dataset.i, 1); setRooms(rs); renderMyRooms(); show('room');
    });
  } else if (act === 'delete') {
    const rs = getRooms(); rs.splice(+b.dataset.i, 1); setRooms(rs); renderMyRooms();
  }
});

/* ---------------- Room screen ---------------- */
function renderRoom() {
  if (!room) return;
  const host = room.hostId === socket.id;
  $('#roomTitle').textContent = room.name;
  $('#roomSub').textContent = `${room.players.length}/${room.max} players` + (host ? ' · you are the host' : ' · waiting for the host to start');
  $('#players').innerHTML = room.players.map(p => `
    <div class="item"><span class="dot" style="background:${esc(p.color)}"></span>
      <span class="grow">${esc(p.username)} ${p.id === room.hostId ? '👑' : ''}${p.bot ? `<span class="tag">BOT · ${esc(p.bot.toUpperCase())}</span>` : ''}</span>
      ${host && p.id !== socket.id ? `<button class="small danger" data-act="kick" data-id="${esc(p.id)}">${p.bot ? 'Remove' : 'Kick'}</button>` : ''}
    </div>`).join('');
  $('#startBtn').classList.toggle('hidden', !host);
  $('#closeBtn').classList.toggle('hidden', !host);
  $('#leaveBtn').classList.toggle('hidden', host);
  $('#botRow').classList.toggle('hidden', !host);
  $('#addBotBtn').disabled = room.players.length >= room.max;
  $('#startBtn').disabled = $('#againBtn').disabled = room.players.length < 2 || room.state !== 'lobby';
  $('#againBtn').classList.toggle('hidden', !host);
}
$('#addBotBtn').addEventListener('click', () => socket.emit('addBot', $('#botLevel').value));
$('#startBtn').addEventListener('click', e => { e.currentTarget.blur(); socket.emit('startGame'); });
$('#againBtn').addEventListener('click', e => { e.currentTarget.blur(); socket.emit('startGame'); });
$('#backBtn').addEventListener('click', () => { stopGame(); show('room'); });
$('#closeBtn').addEventListener('click', () => socket.emit('closeRoom'));
$('#leaveBtn').addEventListener('click', () => { socket.emit('leaveRoom'); leaveToLobby(); });

/* ---------------- Chat ---------------- */
const chatInput = $('#chatInput');
const typing = () => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement && document.activeElement.tagName);
const amGhost = () => { const me = inGame && !matchOver && S && S.p.find(p => p.id === socket.id); return !!me && !me.al; };

function clearChat() { $('#chatLog').textContent = ''; chatInput.value = ''; }
function updateChatMode() {
  const ghost = amGhost();
  $('#chat').classList.toggle('ghost', ghost);
  const ph = ghost ? 'Ghost chat: only eliminated players see this'
    : inGame && !matchOver ? 'Press Enter to chat with everyone' : 'Press Enter to chat';
  if (chatInput.placeholder !== ph) chatInput.placeholder = ph;
}
socket.on('chat', m => {
  const line = el('div', undefined, m.channel === 'ghost' ? 'ghost' : '');
  const name = el('b', (m.channel === 'ghost' ? '[Ghost] ' : '') + m.name + ':'); name.style.color = m.color;
  line.append(name, document.createTextNode(m.text));
  const log = $('#chatLog'); log.appendChild(line);
  while (log.children.length > 40) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  if (m.id !== socket.id) Sound.play('chat');
});
$('#chatForm').addEventListener('submit', e => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (text) socket.emit('chat', text);
  chatInput.value = ''; chatInput.blur();
});
chatInput.addEventListener('focus', () => releaseKeys());
chatInput.addEventListener('keydown', e => { if (e.key === 'Escape') { chatInput.value = ''; chatInput.blur(); } });

/* ---------------- Socket events ---------------- */
socket.on('connect', () => { if (acc) register(); });
socket.on('disconnect', () => { if (acc) { leaveToLobby(); toast('Disconnected from server.'); } });
socket.on('toast', toast);
socket.on('roomList', renderRoomList);
socket.on('statsAdd', d => { acc.kills += d.kills || 0; acc.wins += d.wins || 0; saveAcc(); renderMe(); });
socket.on('roomUpdate', r => { room = r; renderRoom(); });
socket.on('kicked', () => { leaveToLobby(); toast('You were kicked from the room.'); });
socket.on('roomClosed', () => {
  const wasHost = room && room.hostId === socket.id;
  if (wasHost && myCfg) {
    const rs = getRooms().filter(r => r.name.toLowerCase() !== myCfg.name.toLowerCase());
    rs.push(myCfg); setRooms(rs); renderMyRooms();
  } else toast('The host closed the room.');
  myCfg = wasHost ? null : myCfg; leaveToLobby();
});

/* ---------------- Match state ---------------- */
let rafId = 0, announceT, lastZone = null, lastStormSound = 0, flashUntil = 0, lastFrame = 0, lastMM = 0;
let ROSTER = {}, PW = [], arrowSpeed = 650;
const pwBorn = new Map();   // power-up id -> time it first appeared (for the pop-in animation)
const view = {};            // per-player smoothed render position + velocity estimate
const trails = [];          // dash after-images
const particles = [];       // pickup / hit sparks
const HUD = {
  hpTxt: $('#hpTxt'), hpFill: $('#hpFill'), shTxt: $('#shTxt'), shFill: $('#shFill'), cdFill: $('#cdFill'), dashFill: $('#dashFill'),
  dmg: $('#dmg'), kills: $('#kills'), alive: $('#alive'), mode: $('#mode'), buffs: $('#buffs'), zone: $('#zoneInfo'), vignette: $('#vignette')
};

function announce(text, ms = 2500) {
  const a = $('#announce'); a.textContent = text; a.classList.remove('hidden');
  clearTimeout(announceT); announceT = setTimeout(() => a.classList.add('hidden'), ms);
}
function stopGame() {
  inGame = false; matchOver = false; S = null;
  cancelAnimationFrame(rafId); releaseKeys();
  ['#results', '#announce', '#vignette'].forEach(s => $(s).classList.add('hidden'));
}

socket.on('gameStart', d => {
  stopGame();
  map = d.map; inGame = true; lastZone = null; flashUntil = 0; lastFrame = performance.now(); lastMM = 0;
  ROSTER = {}; for (const r of d.roster || []) ROSTER[r.id] = r;
  arrowSpeed = d.arrowSpeed || 650;
  PW = []; pwBorn.clear(); particles.length = 0; trails.length = 0;
  Object.keys(view).forEach(k => delete view[k]);
  for (const k of Object.keys(HUD)) { delete HUD[k]._t; delete HUD[k]._w; }
  buildArt();
  $('#feed').textContent = ''; HUD.zone.textContent = '';
  if (document.activeElement && !typing()) document.activeElement.blur();
  show('game'); resize(); rafId = requestAnimationFrame(frame);
  announce('Fight! Stay inside the storm circle.'); Sound.play('start');
});

socket.on('feed', d => {
  if (!inGame) return;
  const line = el('div');
  const who = p => { const s = el('b', p.name + (p.bot ? ' (bot)' : '')); s.style.color = p.color; return s; };
  if (d.cause === 'arrow' && d.killer) line.append(who(d.killer), el('span', '➶', 'how'), who(d.victim));
  else line.append(who(d.victim), el('span', d.cause === 'storm' ? 'was taken by the storm' : d.cause === 'left' ? 'left the match' : 'was eliminated', 'how'));
  line.append(el('span', `#${d.place} · ${d.alive} left`, 'place'));
  const mineKill = d.killer && d.killer.id === socket.id, mineDeath = d.victim.id === socket.id;
  if (mineKill || mineDeath) line.className = 'mine';
  const feed = $('#feed'); feed.appendChild(line);
  while (feed.children.length > 6) feed.firstChild.remove();
  setTimeout(() => line.remove(), 7000);

  if (mineDeath) {
    Sound.play('death');
    if (d.alive > 1) announce(`Eliminated! You placed #${d.place} of ${d.total}. Spectating.`, 4500);
  } else if (mineKill) { Sound.play('kill'); announce(`You eliminated ${d.victim.name}`, 1800); }
  else Sound.play('elim', .6);
});

const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
socket.on('gameOver', d => {
  if (!inGame) return;
  matchOver = true; releaseKeys();
  const mine = d.results.find(r => r.id === socket.id), won = d.winnerId === socket.id;
  $('#resTitle').textContent = won ? 'Victory!' : d.winner ? `${d.winner} wins` : 'Draw';
  $('#resSub').textContent = (mine ? `You placed ${ordinal(mine.place)} of ${d.results.length}. ` : '') + `Match length ${mmss(d.duration)}.`;
  const rows = $('#resRows'); rows.textContent = '';
  for (const r of d.results) {
    const tr = el('tr', undefined, [r.id === socket.id ? 'mine' : '', r.place === 1 ? 'first' : ''].join(' ').trim());
    const name = el('td'); name.append(dot(r.color), document.createTextNode(r.name));
    if (r.bot) name.append(el('span', 'BOT', 'tag'));
    tr.append(el('td', `#${r.place}`), name, el('td', r.kills), el('td', r.dmg), el('td', mmss(r.time)));
    rows.appendChild(tr);
  }
  $('#announce').classList.add('hidden'); $('#vignette').classList.add('hidden');
  $('#results').classList.remove('hidden');
  renderRoom(); updateChatMode();
  Sound.play(won ? 'victory' : 'defeat');
});

/* A snapshot arrives about 15 times a second. Here we attach names/colours from the roster, remember
 * the power-up list (the server only resends it when it changes), and estimate each player's velocity
 * so the renderer can glide them forward between snapshots. */
function ingest(s) {
  const t = performance.now(), first = !S;
  s.t = t;
  for (const p of s.p) {
    const ro = ROSTER[p.id];
    if (ro) { p.n = ro.n; p.c = ro.c; p.b = ro.b; } else { p.n = '?'; p.c = '#ccc'; p.b = 0; }
    let v = view[p.id];
    if (!v) v = view[p.id] = { x: p.x, y: p.y, px: p.x, py: p.y, pt: t, vx: 0, vy: 0 };
    const dts = (t - v.pt) / 1000;
    if (dts > .01) {
      if (p.ds || p.far || dts > .4 || Math.hypot(p.x - v.px, p.y - v.py) > 160) { v.vx = 0; v.vy = 0; }
      else { v.vx = (p.x - v.px) / dts; v.vy = (p.y - v.py) / dts; }
      v.px = p.x; v.py = p.y; v.pt = t;
    }
  }
  if (s.pw) {
    PW = s.pw;
    for (const w of PW) if (!pwBorn.has(w.id)) pwBorn.set(w.id, first ? -1e9 : t);
    if (pwBorn.size > 120) { const keep = new Set(PW.map(w => w.id)); for (const id of pwBorn.keys()) if (!keep.has(id)) pwBorn.delete(id); }
  }
}

socket.on('state', s => {
  if (!inGame || matchOver) return;
  ingest(s);
  S = s;
  const me = s.p.find(p => p.id === socket.id);
  if (me) {
    setW(HUD.hpFill, me.hp); setTxt(HUD.hpTxt, me.hp + ' HP');
    setW(HUD.shFill, 100 * me.sh / 60); setTxt(HUD.shTxt, 'Shield ' + me.sh);
    setTxt(HUD.dmg, me.d); setTxt(HUD.kills, me.k);
    setW(HUD.cdFill, 100 * (1 - me.cd / me.cm));
    setW(HUD.dashFill, 100 * (1 - me.dc / me.dm));
    renderBuffs(me.fx);
    setTxt(HUD.mode, me.al ? '' : 'Ghost: spectating the whole map (no attacks)');
  }
  setTxt(HUD.alive, `${s.alive}/${s.total}`);
  renderZone(s.zone, me);
  playEvents(s.ev, me);
  updateChatMode();
});

function renderBuffs(fx) {
  const sig = `${Math.ceil(fx.haste / 1000)}|${Math.ceil(fx.multi / 1000)}|${Math.ceil(fx.ricochet / 1000)}`;
  const box = HUD.buffs;
  if (box._sig === sig) return;
  box._sig = sig; box.textContent = '';
  for (const [key, label] of [['haste', 'Speed'], ['multi', 'Triple shot'], ['ricochet', 'Ricochet']]) {
    if (!fx[key]) continue;
    const s = el('span', `${label} ${Math.ceil(fx[key] / 1000)}s`); s.style.background = Art.COLORS[key]; box.appendChild(s);
  }
}

function renderZone(z, me) {
  const out = !!me && me.al && (z.r < 1 || Math.hypot(me.x - z.x, me.y - z.y) > z.r);
  const status = z.mode === 'wait' ? `Storm moves in ${mmss(z.left)}` : z.mode === 'shrink' ? `Storm closing: ${mmss(z.left)}` : 'Final storm';
  setTxt(HUD.zone, out ? `In the storm! -${z.dps} HP/s · ${status}` : `Zone ${z.phase}/${z.phases} · ${status}`);
  if (HUD.zone._d !== out) { HUD.zone._d = out; HUD.zone.classList.toggle('danger', out); HUD.vignette.classList.toggle('hidden', !out); }
  const key = `${z.phase}:${z.mode}`;
  if (lastZone && key !== lastZone && z.mode === 'shrink') { announce('The storm is closing in!'); Sound.play('warning'); }
  lastZone = key;
}

const PICKUP_TEXT = { power: 'Double damage!', agility: 'Faster attacks!', food: '+10 HP', shield: '+30 shield', haste: 'Speed boost!', multi: 'Triple shot!', ricochet: 'Ricochet arrows!' };
function playEvents(events, me) {
  // Sounds get quieter with distance from your fighter (ghosts hear everything softly).
  const vol = e => !me || !me.al ? .35 : e.id === socket.id ? 1 : e.x === undefined ? .3 : Math.max(0, 1 - Math.hypot(e.x - me.x, e.y - me.y) / 800) * .8;
  for (const e of events) {
    if (e.t === 'shot') Sound.play('shot', vol(e));
    else if (e.t === 'dash') Sound.play('dash', vol(e));
    else if (e.t === 'hit') {
      if (e.x !== undefined) sparks(e.x, e.y, e.sh ? Art.COLORS.shield : '#ff7a6e', 7);
      if (e.id === socket.id) { Sound.play(e.sh ? 'shield' : 'hurt'); flashUntil = performance.now() + 180; }
      else if (e.by === socket.id) Sound.play('hitmark');
    } else if (e.t === 'pickup') {
      Sound.play('pickup', vol(e));
      pickupFx(e.x, e.y, Art.COLORS[e.k]);
      if (e.id === socket.id) announce(PICKUP_TEXT[e.k], 1200);
    } else if (e.t === 'storm' && performance.now() - lastStormSound > 900) { lastStormSound = performance.now(); Sound.play('storm', .7); }
  }
}

/* ---------------- Particles ---------------- */
function sparks(x, y, col, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 170, life = .25 + Math.random() * .25;
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, col, r: 2 + Math.random() * 2, ring: 0 });
  }
  if (particles.length > 240) particles.splice(0, particles.length - 240);
}
function pickupFx(x, y, col) {
  sparks(x, y, col, 16); sparks(x, y, '#ffffff', 6);
  particles.push({ x, y, vx: 0, vy: 0, life: .5, max: .5, col, r: 0, ring: 1 });
}

/* ---------------- Input ---------------- */
const keys = {}, mouse = { x: 0, y: 0, down: false };
const cv = $('#c'), ctx = cv.getContext('2d', { alpha: false });
function releaseKeys() { Object.keys(keys).forEach(k => delete keys[k]); mouse.down = false; }
addEventListener('keydown', e => {
  if (typing()) return;
  const onButton = document.activeElement && document.activeElement.tagName === 'BUTTON';
  if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !onButton && !$('#chat').classList.contains('hidden')) { e.preventDefault(); chatInput.focus(); return; }
  if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey) toggleSound();
  keys[e.code] = true;
  if (!inGame || matchOver) return;
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (e.code === 'Space' && !e.repeat) socket.emit('dash');
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', releaseKeys);
cv.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
cv.addEventListener('mousedown', e => {
  e.preventDefault();
  if (typing()) document.activeElement.blur();
  mouse.x = e.clientX; mouse.y = e.clientY;
  if (e.button === 0) mouse.down = true;
  else if (e.button === 2) socket.emit('dash');
});
addEventListener('mouseup', e => { if (e.button === 0) mouse.down = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());

// Send input ~30x a second, but skip messages that would repeat the previous one
// (standing still with the mouse parked sends almost nothing).
let lastIn = null, lastInAt = 0;
setInterval(() => {
  if (!inGame || matchOver) return;
  const dx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  const dy = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
  const a = +Math.atan2(mouse.y - cv.height / 2, mouse.x - cv.width / 2).toFixed(3);
  // how much of the world fits on this screen (half-diagonal), so the server knows what to send
  const v = Math.round(Math.hypot(cv.width, cv.height) / 2 / (Math.min(cv.width, cv.height) / 800) / 50) * 50;
  const now = performance.now(), s = mouse.down;
  if (lastIn && lastIn.dx === dx && lastIn.dy === dy && lastIn.a === a && lastIn.s === s && lastIn.v === v && now - lastInAt < 500) return;
  lastIn = { dx, dy, a, s, v }; lastInAt = now;
  socket.emit('input', lastIn);
}, 33);

/* ---------------- Art caches (built once per match) ---------------- */
let floorCv = null, sprites = null, bushCvs = [], mmStatic = null, artKey = '';
let BB = { x0: 0, y0: 0, x1: 1, y1: 1, w: 1, h: 1, cx: 0, cy: 0 };   // bounding box of the pentagon
let MM = { k: 1, ox: 0, oy: 0 };                                       // minimap transform
let cG = 200, cGX = 1, cGY = 1, cCells = [];                           // client-side wall lookup (for arrows)
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

function buildArt() {
  const xs = map.verts.map(v => v.x), ys = map.verts.map(v => v.y);
  BB = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  BB.w = BB.x1 - BB.x0; BB.h = BB.y1 - BB.y0; BB.cx = (BB.x0 + BB.x1) / 2; BB.cy = (BB.y0 + BB.y1) / 2;

  const key = [map.w, map.h, map.r, map.obstacles.length, map.bushes.length, map.obstacles[map.obstacles.length - 1].x, map.bushes[0].x].join();
  if (key !== artKey) { // the map never changes between matches on one server, so this runs once
    artKey = key;
    floorCv = Art.buildFloor(map, mkCanvas, 1);
    sprites = Art.powerupSprites(mkCanvas);
    bushCvs = map.bushes.map(b => Art.bushSprite(b, mkCanvas));
  }

  // wall lookup grid
  cGX = Math.ceil(map.w / cG); cGY = Math.ceil(map.h / cG);
  cCells = Array.from({ length: cGX * cGY }, () => []);
  for (const r of map.walls.concat(map.obstacles)) {
    for (let y = Math.max(0, r.y / cG | 0); y <= Math.min(cGY - 1, (r.y + r.h) / cG | 0); y++)
      for (let x = Math.max(0, r.x / cG | 0); x <= Math.min(cGX - 1, (r.x + r.w) / cG | 0); x++) cCells[y * cGX + x].push(r);
  }

  // minimap: transform + the parts that never change
  const pad = 8, k = (mm.width - pad * 2) / Math.max(BB.w, BB.h);
  MM = { k, ox: (mm.width - BB.w * k) / 2 - BB.x0 * k, oy: (mm.height - BB.h * k) / 2 - BB.y0 * k };
  mmStatic = mkCanvas(mm.width, mm.height);
  const c = mmStatic.getContext('2d');
  c.setTransform(MM.k, 0, 0, MM.k, MM.ox, MM.oy);
  pentagon(c);
  const g = c.createRadialGradient(map.c.x, map.c.y, 0, map.c.x, map.c.y, map.r);
  g.addColorStop(0, '#1c4152'); g.addColorStop(1, '#1d1a42');
  c.fillStyle = g; c.fill(); c.lineWidth = 26; c.lineJoin = 'round'; c.strokeStyle = '#8c74ff'; c.stroke();
  c.fillStyle = '#0a0d1a'; map.deadEnds.forEach(d => c.fillRect(d.x, d.y, d.w, d.h));
  c.fillStyle = '#2f8f4a99'; map.bushes.forEach(b => { circle(c, b.x, b.y, b.r); c.fill(); });
  c.fillStyle = '#7d86c0'; map.walls.forEach(w => c.fillRect(w.x, w.y, w.w, w.h));
  c.fillStyle = '#9a8fd0'; map.obstacles.forEach(w => c.fillRect(w.x - 6, w.y - 6, w.w + 12, w.h + 12)); // slightly fattened so thin walls stay visible
}
function solidAt(x, y) {
  const cx = x / cG | 0, cy = y / cG | 0;
  if (x < 0 || y < 0 || cx >= cGX || cy >= cGY) return false;
  const l = cCells[cy * cGX + cx];
  for (let i = 0; i < l.length; i++) { const r = l[i]; if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return true; }
  return false;
}

/* ---------------- Rendering ---------------- */
function resize() { cv.width = innerWidth; cv.height = innerHeight; }
addEventListener('resize', resize);
const circle = (c, x, y, r) => { c.beginPath(); c.arc(x, y, Math.max(0, r), 0, Math.PI * 2); };
function pentagon(c) { c.beginPath(); map.verts.forEach((v, i) => i ? c.lineTo(v.x, v.y) : c.moveTo(v.x, v.y)); c.closePath(); }

function drawStorm(c, z, edge, now) {
  c.save(); pentagon(c); c.clip();
  c.beginPath(); c.rect(0, 0, map.w, map.h); c.arc(z.x, z.y, z.r, 0, Math.PI * 2, true);
  c.fillStyle = '#7a22b866'; c.fill('evenodd'); c.restore();
  if (z.r > 0) {
    circle(c, z.x, z.y, z.r);
    c.lineWidth = edge * 3; c.strokeStyle = '#d68bff33'; c.stroke();
    c.lineWidth = edge; c.strokeStyle = '#d68bff'; c.stroke();
  }
  if (z.next && z.next.r > 0) {
    c.setLineDash([edge * 3, edge * 2]); c.lineDashOffset = -now / 40; circle(c, z.next.x, z.next.y, z.next.r);
    c.lineWidth = edge * .8; c.strokeStyle = '#ffffffcc'; c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
  }
}

function frame() {
  if (!inGame) return;
  rafId = requestAnimationFrame(frame);
  const W = cv.width, H = cv.height, now = performance.now(), dt = Math.min(.1, (now - lastFrame) / 1000);
  lastFrame = now;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#070a11'; ctx.fillRect(0, 0, W, H);
  if (!S || !map) return;
  const el = Math.min(.08, (now - S.t) / 1000); // time since the latest snapshot

  // glide every visible player towards where they should be right now
  for (const p of S.p) {
    if (p.far) continue;
    const v = view[p.id], ex = p.ds ? 0 : el, tx = p.x + v.vx * ex, ty = p.y + v.vy * ex;
    if (Math.hypot(v.x - tx, v.y - ty) > 150) { v.x = tx; v.y = ty; }
    else { const k = 1 - Math.exp(-dt * (p.ds ? 45 : 26)); v.x += (tx - v.x) * k; v.y += (ty - v.y) * k; }
    if (p.ds) trails.push({ x: v.x, y: v.y, c: p.c, t: now });
  }
  while (trails.length && now - trails[0].t > 220) trails.shift();

  const me = S.p.find(p => p.id === socket.id);
  const ghost = !me || !me.al;
  let sc, cx, cy;
  if (ghost) { sc = Math.min(W / (BB.w + 240), H / (BB.h + 240)); cx = BB.cx; cy = BB.cy; } // whole map
  else { sc = Math.min(W, H) / 800; cx = view[me.id].x; cy = view[me.id].y; }
  ctx.setTransform(sc, 0, 0, sc, W / 2 - cx * sc, H / 2 - cy * sc);
  // what part of the world is on screen; everything outside it is skipped
  const hw = W / 2 / sc, hh = H / 2 / sc, vw = { x0: cx - hw - 60, y0: cy - hh - 60, x1: cx + hw + 60, y1: cy + hh + 60 };
  const on = (x, y, r) => x + r > vw.x0 && x - r < vw.x1 && y + r > vw.y0 && y - r < vw.y1;

  // floor (pre-drawn image; copy only the visible part)
  const fs = floorCv.width / map.w, fx0 = Math.max(0, vw.x0), fy0 = Math.max(0, vw.y0), fx1 = Math.min(map.w, vw.x1), fy1 = Math.min(map.h, vw.y1);
  if (fx1 > fx0 && fy1 > fy0) ctx.drawImage(floorCv, fx0 * fs, fy0 * fs, (fx1 - fx0) * fs, (fy1 - fy0) * fs, fx0, fy0, fx1 - fx0, fy1 - fy0);
  Art.drawSolids(ctx, map, vw);

  // power-ups
  for (const w of PW) if (on(w.x, w.y, 40)) Art.drawPowerup(ctx, sprites, w, now, pwBorn.get(w.id) || 0);

  // arrows (moved forward from their snapshot position; stopped at walls), drawn in two batches
  ctx.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) {
    ctx.beginPath(); let any = false;
    for (const a of S.ar) {
      if ((a.b ? 1 : 0) !== pass) continue;
      const ca = Math.cos(a.a), sa = Math.sin(a.a);
      let ax = a.x + ca * arrowSpeed * el, ay = a.y + sa * arrowSpeed * el;
      if (solidAt(ax, ay)) { ax = a.x; ay = a.y; }
      if (!on(ax, ay, 30)) continue;
      ctx.moveTo(ax, ay); ctx.lineTo(ax - ca * 24, ay - sa * 24); any = true;
    }
    if (!any) continue;
    const col = pass ? Art.COLORS.ricochet : '#f5e6b8';
    ctx.strokeStyle = col; ctx.globalAlpha = .22; ctx.lineWidth = 8; ctx.stroke();
    ctx.globalAlpha = 1; ctx.lineWidth = 3; ctx.stroke();
  }

  // dash trails
  for (const t of trails) { ctx.globalAlpha = .3 * (1 - (now - t.t) / 220); circle(ctx, t.x, t.y, 14); ctx.fillStyle = t.c; ctx.fill(); }
  ctx.globalAlpha = 1;

  // players
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const p of S.p) {
    if (p.far) continue;
    const v = view[p.id];
    if (!on(v.x, v.y, 60)) continue;
    ctx.globalAlpha = p.al ? 1 : .35;
    ctx.fillStyle = '#0005'; ctx.beginPath(); ctx.ellipse(v.x + 2, v.y + 6, 15, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(v.x, v.y); ctx.lineTo(v.x + Math.cos(p.a) * 30, v.y + Math.sin(p.a) * 30);
    ctx.lineWidth = 4; ctx.strokeStyle = '#c9a36b'; ctx.stroke(); // bow
    circle(ctx, v.x, v.y, 16); ctx.fillStyle = p.c; ctx.fill();
    ctx.lineWidth = p.id === socket.id ? 4 : 2; ctx.strokeStyle = p.id === socket.id ? '#fff' : '#0008'; ctx.stroke();
    if (p.al && p.sh > 0) { circle(ctx, v.x, v.y, 22); ctx.lineWidth = 1 + p.sh / 20; ctx.strokeStyle = Art.COLORS.shield; ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.font = `${ghost ? Math.round(12 / sc) : 13}px sans-serif`; // stay readable when zoomed out
    ctx.fillText(p.n + (p.b ? ' [bot]' : '') + (p.al ? '' : ' (ghost)'), v.x, v.y - (ghost ? 28 + 6 / sc : 36));
    if (p.al) {
      ctx.fillStyle = '#000a'; ctx.fillRect(v.x - 18, v.y - 28, 36, 5);
      ctx.fillStyle = p.hp > 40 ? '#4fd36b' : '#e5534b'; ctx.fillRect(v.x - 18, v.y - 28, 36 * p.hp / 100, 5);
    }
    ctx.globalAlpha = 1;
  }

  // hiding spots drawn over players (cover)
  ctx.globalAlpha = .9;
  for (let i = 0; i < map.bushes.length; i++) {
    const b = map.bushes[i];
    if (on(b.x, b.y, b.r + 20)) ctx.drawImage(bushCvs[i], b.x - bushCvs[i].width / 2, b.y - bushCvs[i].height / 2);
  }
  ctx.globalAlpha = 1;

  // sparks and rings
  for (let i = particles.length - 1; i >= 0; i--) {
    const q = particles[i];
    q.life -= dt;
    if (q.life <= 0) { particles[i] = particles[particles.length - 1]; particles.pop(); continue; }
    const f = q.life / q.max;
    if (q.ring) { ctx.globalAlpha = f * .8; circle(ctx, q.x, q.y, 10 + (1 - f) * 42); ctx.lineWidth = 3; ctx.strokeStyle = q.col; ctx.stroke(); }
    else {
      const damp = Math.pow(.02, dt); q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= damp; q.vy *= damp;
      ctx.globalAlpha = f; ctx.fillStyle = q.col; ctx.fillRect(q.x - q.r * f, q.y - q.r * f, q.r * 2 * f, q.r * 2 * f);
    }
  }
  ctx.globalAlpha = 1;

  drawStorm(ctx, S.zone, ghost ? 8 : 5, now);

  // arrow pointing back to safety
  if (!ghost && S.zone.next) {
    const n = S.zone.next, v = view[me.id];
    if (Math.hypot(v.x - n.x, v.y - n.y) > n.r) {
      const a = Math.atan2(n.y - v.y, n.x - v.x);
      ctx.save(); ctx.translate(v.x + Math.cos(a) * 62, v.y + Math.sin(a) * 62); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fillStyle = '#ffffffcc'; ctx.fill(); ctx.restore();
    }
  }
  if (now < flashUntil) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#e5534b33'; ctx.fillRect(0, 0, W, H); }
  if (now - lastMM > 90) { lastMM = now; drawMinimap(me, ghost, now); } // the minimap only needs ~11 updates a second
}

/* ---------------- Minimap ---------------- */
const mm = $('#minimap'), mx = mm.getContext('2d');
const RADAR = 450; // living players see enemies this close (or who just fired) on the minimap

function drawMinimap(me, ghost, now) {
  mx.setTransform(1, 0, 0, 1, 0, 0); mx.clearRect(0, 0, mm.width, mm.height);
  mx.drawImage(mmStatic, 0, 0);
  mx.setTransform(MM.k, 0, 0, MM.k, MM.ox, MM.oy);
  for (const w of PW) { circle(mx, w.x, w.y, 36); mx.fillStyle = Art.COLORS[w.t]; mx.fill(); mx.lineWidth = 10; mx.strokeStyle = '#ffffffcc'; mx.stroke(); }
  drawStorm(mx, S.zone, 14, 0);
  for (const p of S.p) {
    if (!p.al || p.id === socket.id) continue;
    if (!ghost && !p.fired && Math.hypot(p.x - me.x, p.y - me.y) > RADAR) continue;
    const col = p.c || (ROSTER[p.id] && ROSTER[p.id].c) || '#ccc';
    circle(mx, p.x, p.y, 46); mx.fillStyle = col; mx.fill(); mx.lineWidth = 14; mx.strokeStyle = ghost ? '#000' : '#ff3b30'; mx.stroke();
  }
  if (me) {
    circle(mx, me.x, me.y, 52 + Math.sin(now / 200) * 7); mx.globalAlpha = me.al ? 1 : .5;
    mx.fillStyle = '#fff'; mx.fill(); mx.lineWidth = 16; mx.strokeStyle = me.c; mx.stroke(); mx.globalAlpha = 1;
  }
}

/* ---------------- Boot ---------------- */
renderMyRooms();
if (acc) { renderMe(); show('lobby'); } else show('account');
