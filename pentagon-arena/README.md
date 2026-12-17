# Pentagon Arena

Browser multiplayer bow arena battle royale. Node.js + Express + Socket.io. No database,
no Firebase. Accounts live in the browser's LocalStorage.

## Run

You need [Node.js](https://nodejs.org) 18 or newer. In this folder:

```bash
npm install
npm start
```

Open http://localhost:3000. To play alone, create a room, press **Add AI bot**, then
**Start game**. For more humans, open more browser windows (use a different profile or an
incognito window so each has its own account). On a LAN, others open
`http://<your-ip>:3000`.

`npm test` runs the game-rule tests. `npm run bench` runs the performance check (see below).

## Controls

| Action | Input |
| --- | --- |
| Move | WASD or arrow keys |
| Aim / shoot | Mouse / hold left click |
| Dash | Space or right click |
| Chat | Enter to type, Enter to send, Esc to cancel |
| Sound on/off | M or the button at the top right |

## Features

**Rooms of up to 10.** Humans and bots together, 10 at most. If a room is full and a person
joins, one bot makes way.

**The map.** 3200 x 3000 px (about 2.5x the area of the first version) with a fixed layout:
a glowing star plaza in the middle with four stone pillars, five coloured corner shrines,
five runic vaults (dead ends), 18 glowing long walls, 26 crystal blocks and 22 hiding
spots. Everything is generated from a fixed seed, so the layout is the same every match.

**AI bots.** The host adds Easy, Normal or Hard bots in the room screen. Bots find paths
around walls, avoid the storm, collect power-ups, dodge arrows and cannot see into bushes.

**Storm.** The safe circle shrinks in five phases. The dashed white circle shows where it
will end up. Damage outside rises from 2 to 15 HP per second and ignores shields. The last
circle closes completely, so every match ends. Timings are in `config.js`.

**Dash.** A short burst (about 150 px) in your movement direction, or your aim direction
if standing still. 4 second cooldown. It does not pass through walls.

**Power-ups.** Eight appear inside the zone every 20 seconds (at most 24 on the map). Each
is a glowing gem orb with its own icon, a spinning ring and orbiting sparkles.

| Gem | Name | Effect |
| --- | --- | --- |
| Red, sword | Power | Doubles arrow damage (permanent, stacks) |
| Yellow, lightning bolt | Agility | Attacks 1.5x faster (permanent, stacks) |
| Green, heart | Food | +10 HP |
| Blue, shield | Shield | +30 shield against arrows (60 at most) |
| Pink, double chevron | Speed | Move 40% faster for 8 s |
| Orange, three arrows | Triple shot | Three arrows per shot for 10 s |
| Purple, bouncing arrow | Ricochet | Arrows bounce twice for 10 s |

**Minimap.** Shows walls, bushes, power-ups, the storm and you. While alive, enemies show
only if they are close or have just fired, and never while hidden from you. Ghosts see
everyone.

**Kill feed and placements.** Every elimination shows who did it, the placement and how
many remain. Leaving mid-match counts as elimination.

**Results screen.** Placements, kills, damage and survival time, with **Back to room** and
(for the host) **Play again**.

**Spectating and chat rules.** Eliminated players become ghosts: they fly through walls,
see the whole map and cannot attack. The server enforces who reads what:

| When | Sender | Who reads it |
| --- | --- | --- |
| During a match | Living player | Everyone |
| During a match | Ghost | Ghosts only |
| Room lobby and after a match | Anyone | Everyone |

Messages are limited to 120 characters and 5 per 5 seconds.

**Sound effects.** Generated in the browser with the Web Audio API, so there are no audio
files. Browsers start audio only after your first click or key press.

## Performance

What keeps it smooth with 10 players on a big map:

- **Server collision uses a spatial grid.** A wall lookup checks only the few solids near a
  point instead of all 63.
- **Snapshots are trimmed per player.** Names and colours are sent once at match start. You
  get full records only for players near you (your screen's reach plus a margin); far-away
  players show up on the minimap as a tiny record only when they fire. Arrows are culled
  the same way, and the power-up list is sent only when it changes (and once a second as a
  safety net). Ghosts still receive everyone.
- **Snapshots are 15 per second** (the simulation still runs at 30). The client glides
  players forward between snapshots, so movement looks smooth.
- **Snapshots are "volatile".** If a player's connection is backed up, old snapshots are
  dropped rather than queued, so a slow connection never builds up delay.
- **No compression, WebSocket first.** Packets are tiny and frequent, so compression costs
  more CPU than it saves, and long-polling is only a fallback.
- **Inputs that repeat are not re-sent**, and bot thinking is staggered over two ticks.
- **The pathfinder reuses its buffers**, so finding a bot's path creates almost no garbage.
- **The client draws the floor once** into an image and copies only the visible part each
  frame. Bushes and power-up gems are pre-drawn sprites. Off-screen walls, power-ups,
  arrows and players are skipped, arrows are drawn in two batches, the minimap background is
  cached, and the HUD only touches the page when a value changes.

`npm run bench` prints the numbers for your machine. On the machine this was written on, a
full 10-player match used about 0.07 ms of each 33 ms tick (so the server has plenty of
headroom), and each human received about 15 KB/s, around 5x less than the original packet
format would have sent for the same game. Set `PERF_LOG=1` when starting the server to print
live tick timings every 10 seconds.

## Deploying

The server listens on `process.env.PORT`, and `/healthz` returns `ok` for health checks.
It is a normal long-running Node server: on Render, use a Web Service with build command
`npm install` and start command `npm start`.

It cannot be moved to Cloudflare Workers as it is. Workers do not run Socket.io, and a game
loop needs one long-lived process per room. The Cloudflare way is a rewrite onto Durable
Objects with plain WebSockets (one object per room, running the same `match.js`). That is a
real project, not a config change.

## Files

- `server/server.js`: rooms, bot slots, socket events
- `server/match.js`: match rules (movement, dash, arrows, power-ups, storm, placements, snapshots)
- `server/bots.js`: bot decisions and pathfinding
- `server/chat.js`: chat and ghost rules
- `server/map.js`: map generation, spatial grid and collision
- `server/config.js`: **balance settings** (storm timing, cooldowns, power-ups, player cap)
- `client/index.html`, `client/style.css`: screens and layout
- `client/art.js`: all artwork (floor, walls, bushes, power-up gems), drawn once and cached
- `client/game.js`: input, rendering, HUD, minimap, chat, results
- `client/sound.js`: sound effects
- `test/game.test.js`: game-rule tests
- `test/bench.js`: performance check

If you change shield or heal amounts in `config.js`, also update the HUD shield bar and
pickup messages in `client/game.js`. If you add a power-up type, give it a colour in
`COLORS` and an icon in `ICONS` in `client/art.js`.

## Notes

- There is no leaderboard and the server stores nothing on disk. Each player's kills and
  wins (including those against bots) are kept in their own browser's LocalStorage.
- "My Rooms" is stored in the host's LocalStorage (key `arena_rooms`). Bots are not saved.
- Room passwords are stored and compared in plain text.
- If the host leaves, the room closes.
- There is no touch control scheme; play with a keyboard and mouse.
