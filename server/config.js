/* Gameplay tuning. Change numbers here to rebalance the game. */
module.exports = {
  TICK_RATE: 30,            // simulation steps per second
  NET_DIVIDER: 2,           // send a snapshot every N ticks (30 / 2 = 15 snapshots per second)
  VIEW_RADIUS: 1100,        // default distance (world px) a living player receives other players/arrows from
  MAX_PLAYERS: 10,          // humans + bots per room

  MOVE_SPEED: 220,
  GHOST_SPEED: 320,
  ARROW_SPEED: 650,
  ARROW_LIFE: 1.5,          // seconds

  DASH_SPEED: 1000,
  DASH_TIME: 0.15,          // seconds (about 150 px)
  DASH_COOLDOWN: 4000,      // ms

  // Storm: each phase waits `wait` seconds, then shrinks to radius `r` over `shrink` seconds.
  // `dps` is the damage per second dealt outside the circle during that phase.
  STORM_START_RADIUS: 1560, // covers the whole pentagon (circumradius 1500)
  STORM_PHASES: [
    { wait: 45, shrink: 30, r: 1000, dps: 2 },
    { wait: 25, shrink: 22, r: 640, dps: 4 },
    { wait: 20, shrink: 18, r: 370, dps: 7 },
    { wait: 15, shrink: 14, r: 150, dps: 10 },
    { wait: 10, shrink: 15, r: 0, dps: 15 }
  ],

  POWERUP_INTERVAL: 20000,  // ms
  POWERUP_BATCH: 8,
  POWERUP_MAX: 24,          // most allowed on the map at once
  POWERUP_WEIGHTS: { power: 2, agility: 2, food: 3, shield: 2, haste: 1.5, multi: 1.5, ricochet: 1.5 },
  FOOD_HEAL: 10,
  SHIELD_GAIN: 30,
  SHIELD_MAX: 60,
  HASTE_MULT: 1.4,
  HASTE_TIME: 8000,
  MULTI_TIME: 10000,
  MULTI_SPREAD: 0.17,       // radians between the three arrows
  RICOCHET_TIME: 10000,
  RICOCHET_BOUNCES: 2
};
