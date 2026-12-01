// Tidebound Deep — the simulation. No drawing here: stepGame advances one
// fixed tick of the real rules (oxygen, gathering, crafting, sharks, the
// day/night loop) from an input object, so the player, the autopilot that
// stages screenshots, and any test all drive the same code.
import { createWorld, WORLD_W, depthAt } from './world.js';
import { makeRng } from './rng.js';

export const DAY_LEN = 180; // seconds per full day
export const COSTS = {
  dome: { salvage: 5, coral: 3 },
  harpoon: { salvage: 2, kelp: 2 },
  tank: { kelp: 4, salvage: 2 },
};
const GATHER_TIME = { kelp: 1.1, coral: 1.4, salvage: 1.8 };
const GATHER_YIELD = { kelp: 1, coral: 1, salvage: 1 };
const DOME_LIGHT_R = 230;
const DIVER_R = 16;

export function phaseOf(clock) {
  if (clock < 0.06) return 'dawn'; // the first minutes of a day are still dawn
  if (clock < 0.55) return 'day';
  if (clock < 0.7) return 'dusk';
  if (clock < 0.95) return 'night';
  return 'dawn';
}

export function phaseLabel(clock) {
  const p = phaseOf(clock);
  return p === 'day' ? 'DAY' : p === 'dusk' ? 'DUSK' : p === 'night' ? 'NIGHT' : 'DAWN';
}

export function createGame(seed) {
  const world = createWorld(seed);
  const state = {
    seed, world,
    rng: makeRng((seed ^ 0x9e3779b9) >>> 0), // all live randomness: shots stay reproducible
    screen: 'title', // title | play | win | over
    day: 1, clock: 0.08, time: 0,
    phase: 'day',
    diver: {
      x: 620, y: 300, vx: 0, vy: 0, face: 1,
      hearts: 5, oxygen: 100, maxOxygen: 100,
      invuln: 0, harpoonCd: 0, thrust: 0, gatherT: 0, gatherNode: null,
      o2HurtT: 0,
    },
    inv: { salvage: 0, kelp: 0, coral: 0 },
    dome: { built: false },
    harpoon: false,
    tank: false,
    sharks: [],
    bubbles: [],
    ventAcc: world.vents.map(() => 0),
    floats: [],
    toasts: [],
    banner: null,
    score: 0,
    nightsSurvived: 0,
    sharksRepelled: 0,
    sharksKilled: 0,
    gathered: { salvage: 0, kelp: 0, coral: 0 },
    shake: 0,
    overReason: '',
    winT: 0,
  };
  spawnShark(state, 2400, 520);
  spawnShark(state, 900, 560);
  toast(state, 'Dive! Gather KELP, CORAL and SALVAGE before dark.');
  toast(state, 'OXYGEN drains — faster the deeper you go.');
  return state;
}

export function spawnShark(state, x, y) {
  state.sharks.push({
    x, y, vx: 0, vy: 0, face: -1, hp: 2,
    mode: 'patrol', modeT: 0, wx: x, wy: y,
    angle: 0, biteCd: 0, dead: false, deadT: 0, tail: 0,
  });
}

function toast(state, text) {
  state.toasts.push({ text, t: 0, life: 4 });
  if (state.toasts.length > 4) state.toasts.shift();
}

function floatText(state, x, y, text, color) {
  state.floats.push({ x, y, text, color: color || '#ffffff', t: 0, life: 4.0 });
}

function setBanner(state, text, sub) {
  state.banner = { text, sub: sub || '', t: 0, life: 3.2 };
}

function nearestNode(state, maxDist) {
  const d = state.diver;
  let best = null;
  let bestDist = maxDist;
  for (const list of [state.world.kelp, state.world.coral, state.world.salvage]) {
    for (const node of list) {
      if (node.harvests <= 0) continue;
      const dx = node.x - d.x;
      const dy = node.y - 14 - d.y;
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = node;
      }
    }
  }
  return best;
}

function canAfford(state, cost) {
  return Object.entries(cost).every(([k, v]) => state.inv[k] >= v);
}

function pay(state, cost) {
  for (const [k, v] of Object.entries(cost)) state.inv[k] -= v;
}

function tryCraft(state, kind) {
  const d = state.diver;
  if (kind === 'dome') {
    if (state.dome.built) { toast(state, 'The dome already stands.'); return; }
    const site = state.world.domeSite;
    if (Math.hypot(site.x - d.x, site.y - d.y) > 150) {
      toast(state, 'Build the dome at the marked site on the reef floor.');
      return;
    }
    if (!canAfford(state, COSTS.dome)) { toast(state, 'Dome needs 5 SALVAGE + 3 CORAL.'); return; }
    pay(state, COSTS.dome);
    state.dome.built = true;
    state.score += 50;
    floatText(state, site.x, site.y - 70, 'BUBBLE DOME UP!', '#7df9ff');
    toast(state, 'BUBBLE DOME UP — air and light. Sharks fear its glow.');
    return;
  }
  if (kind === 'harpoon') {
    if (state.harpoon) { toast(state, 'Harpoon already crafted.'); return; }
    if (!canAfford(state, COSTS.harpoon)) { toast(state, 'Harpoon needs 2 SALVAGE + 2 KELP.'); return; }
    pay(state, COSTS.harpoon);
    state.harpoon = true;
    state.score += 25;
    toast(state, 'HARPOON crafted — SPACE to thrust at a shark.');
    return;
  }
  if (kind === 'tank') {
    if (state.tank) { toast(state, 'Air tank already fitted.'); return; }
    if (!canAfford(state, COSTS.tank)) { toast(state, 'Air tank needs 4 KELP + 2 SALVAGE.'); return; }
    pay(state, COSTS.tank);
    state.tank = true;
    state.diver.maxOxygen = 140;
    state.diver.oxygen = Math.min(140, state.diver.oxygen + 40);
    state.score += 25;
    toast(state, 'AIR TANK fitted — max OXYGEN 140, drains slower.');
  }
}

function sharkTarget(state, shark, dt) {
  // Returns the point the shark wants to reach this tick.
  const d = state.diver;
  const phase = state.phase;
  const site = state.world.domeSite;
  const cx = site.x;
  const cy = site.y - 60; // centre of the dome's glow
  if (shark.mode === 'flee') {
    return { x: shark.x + (shark.x < d.x ? -400 : 400), y: Math.min(shark.y - 60, 480), speed: 230 };
  }
  if (shark.mode === 'lunge') {
    // Lunge at the dome's rim and stop there — the light holds the shark
    // out, and a lunge never carries through to a diver inside the dome.
    // The lunge runs over the dome's upper rim, never under the reef floor.
    let ang = Math.atan2(shark.y - cy, shark.x - cx);
    ang = Math.max(-Math.PI + 0.4, Math.min(-0.4, ang));
    return { x: cx + Math.cos(ang) * 190, y: cy + Math.sin(ang) * 150, speed: 210 };
  }
  // The dome's light is a wall: a shark never swims inside its glow.
  // A shark caught below the dome is pushed up and out over the rim.
  // (Trigger 205, inside the 250 orbit: a shark ON the orbit must never
  // trip the guard, or it pins itself to one spot and never circles.)
  if (state.dome.built) {
    const distC = Math.hypot(shark.x - cx, shark.y - cy);
    if (distC < 205) {
      let ang = Math.atan2(shark.y - cy, shark.x - cx);
      if (ang > 0) ang = ang > Math.PI / 2 ? Math.PI - 0.5 : 0.5;
      return { x: cx + Math.cos(ang) * 230, y: cy + Math.sin(ang) * 140, speed: 140 };
    }
  }
  if (phase === 'night') {
    const nearDome = state.dome.built && Math.hypot(site.x - d.x, site.y - d.y) < DOME_LIGHT_R;
    if (nearDome) {
      // Circle the dome's light on an arc OVER it: the orbit's lower half
      // would run under the reef floor and pin a shark there, so the arc
      // swings from one upper rim to the other and back.
      if (shark.orbitAng === undefined) {
        shark.orbitAng = Math.atan2(shark.y - cy, shark.x - cx);
        shark.orbitDir = 1;
      }
      shark.orbitAng += (shark.orbitDir || 1) * dt * 0.5;
      if (shark.orbitAng > -0.25) {
        shark.orbitAng = -0.25;
        shark.orbitDir = -1;
      }
      if (shark.orbitAng < -Math.PI + 0.25) {
        shark.orbitAng = -Math.PI + 0.25;
        shark.orbitDir = 1;
      }
      return {
        x: cx + Math.cos(shark.orbitAng) * 250,
        y: cy + Math.sin(shark.orbitAng) * 150,
        speed: 125,
      };
    }
    return { x: d.x, y: d.y, speed: 150 }; // hunt the diver in the open
  }
  // Day: patrol the deep. By day a shark only snaps at a diver who swims
  // right into it — the deep is avoidable, the night is not.
  const distDiver = Math.hypot(d.x - shark.x, d.y - shark.y);
  if (distDiver < 80) return { x: d.x, y: d.y, speed: 120 };
  if (Math.hypot(shark.wx - shark.x, shark.wy - shark.y) < 40) {
    shark.wx = 300 + state.rng.next() * 2600;
    shark.wy = 470 + state.rng.next() * 140;
  }
  return { x: shark.wx, y: shark.wy, speed: 85 };
}

export function stepGame(state, input, dt) {
  const d = state.diver;
  if (state.screen === 'title') {
    if (input.start) {
      state.screen = 'play';
      setBanner(state, 'DAY 1 — THE REEF', 'Gather. Build. Survive to dawn of Day 4.');
    }
    return state;
  }
  if (state.screen !== 'play') return state;

  state.time += dt;
  const prevPhase = state.phase;
  state.clock += dt / DAY_LEN;
  if (state.clock >= 1) {
    state.clock -= 1;
    state.day += 1;
    // Dawn: nodes fruit again, vents refill, a night survived, one heart
    // mends, and the sharks retreat to the deep.
    for (const list of [state.world.kelp, state.world.coral, state.world.salvage]) {
      for (const node of list) node.harvests = node.maxHarvests;
    }
    state.diver.hearts = Math.min(5, state.diver.hearts + 1);
    state.sharks = [];
    spawnShark(state, 2400, 520);
    spawnShark(state, 900, 560);
    if (state.day > 3) {
      // Day 4: the sharks are gone — only the win screen remains.
      state.sharks = [];
      state.screen = 'win';
      state.winT = 0;
      state.score += 500;
      return state;
    }
    state.nightsSurvived += 1;
    state.score += 100;
    setBanner(state, `DAWN OF DAY ${state.day}`, `Night survived. +100  •  The reef fruits again.`);
    toast(state, 'Air pockets refill at the vents. Dive deep while it is light.');
  }
  state.phase = phaseOf(state.clock);
  if (state.phase !== prevPhase) {
    if (state.phase === 'dusk') setBanner(state, 'DUSK — THE LIGHT FADES', 'Finish gathering. Get to the dome.');
    if (state.phase === 'night') setBanner(state, 'NIGHT FALLS — SHARKS HUNT', 'Stay in the dome light. Harpoon ready.');
  }

  // --- Diver movement: swim with inertia, drag in the water. ---
  const accel = 950;
  if (input.left) d.vx -= accel * dt;
  if (input.right) d.vx += accel * dt;
  if (input.up) d.vy -= accel * dt;
  if (input.down) d.vy += accel * dt;
  const drag = Math.exp(-2.6 * dt);
  d.vx *= drag;
  d.vy *= drag;
  const maxSpeed = 185;
  const sp = Math.hypot(d.vx, d.vy);
  if (sp > maxSpeed) {
    d.vx = (d.vx / sp) * maxSpeed;
    d.vy = (d.vy / sp) * maxSpeed;
  }
  d.x += d.vx * dt;
  d.y += d.vy * dt;
  if (Math.abs(d.vx) > 12) d.face = d.vx > 0 ? 1 : -1;
  const floorY = state.world.floorAt(d.x);
  d.x = Math.max(24, Math.min(WORLD_W - 24, d.x));
  d.y = Math.max(28, Math.min(floorY - 24, d.y));
  if (d.y >= floorY - 25) d.vy = Math.min(d.vy, 0);

  // --- Oxygen: the survival clock. Deeper = faster drain. ---
  const depth = depthAt(d.y);
  let drain = depth < 15 ? 0.5 : depth < 30 ? 0.9 : 1.4;
  if (state.tank) drain *= 0.8;
  d.oxygen -= drain * dt;
  if (state.dome.built) {
    const site = state.world.domeSite;
    if (Math.hypot(site.x - d.x, site.y - d.y) < 170) {
      d.oxygen = Math.min(d.maxOxygen, d.oxygen + 14 * dt);
    }
  }
  if (d.oxygen <= 0) {
    d.oxygen = 0;
    d.o2HurtT += dt;
    if (d.o2HurtT >= 3) {
      d.o2HurtT = 0;
      d.hearts -= 1;
      state.shake = 10;
      floatText(state, d.x, d.y - 30, 'NO AIR! -1 ♥', '#ff5d5d');
      if (d.hearts <= 0) {
        state.screen = 'over';
        state.overReason = 'Your oxygen ran out in the deep.';
        return state;
      }
    }
  } else {
    d.o2HurtT = 0;
  }
  if (input.eat && state.inv.kelp > 0 && d.oxygen < d.maxOxygen) {
    state.inv.kelp -= 1;
    d.oxygen = Math.min(d.maxOxygen, d.oxygen + 14);
    floatText(state, d.x, d.y - 30, '+14 O2', '#7df9ff');
  }

  // --- Air vent bubbles: free oxygen, rising from the floor. ---
  state.world.vents.forEach((vent, i) => {
    state.ventAcc[i] += dt;
    const interval = 1 / vent.rate;
    if (state.ventAcc[i] >= interval) {
      state.ventAcc[i] -= interval;
      state.bubbles.push({
        x: vent.x + (state.rng.next() - 0.5) * 14,
        y: vent.y - 8, r: 5 + state.rng.next() * 4, vy: -(30 + state.rng.next() * 18),
      });
    }
  });
  for (let i = state.bubbles.length - 1; i >= 0; i -= 1) {
    const b = state.bubbles[i];
    b.y += b.vy * dt;
    b.x += Math.sin(state.time * 2 + i) * 6 * dt;
    if (Math.hypot(b.x - d.x, b.y - d.y) < 26) {
      d.oxygen = Math.min(d.maxOxygen, d.oxygen + 15);
      floatText(state, d.x, d.y - 30, '+15 O2', '#7df9ff');
      state.bubbles.splice(i, 1);
      continue;
    }
    if (b.y < 14) state.bubbles.splice(i, 1);
  }

  // --- Gathering: hold E beside a node. ---
  const node = nearestNode(state, 54);
  if (input.gather && node) {
    if (d.gatherNode !== node) {
      d.gatherNode = node;
      d.gatherT = 0;
    }
    d.gatherT += dt;
    if (d.gatherT >= GATHER_TIME[node.kind]) {
      const got = GATHER_YIELD[node.kind] * (node.yield || 1);
      node.harvests -= 1;
      state.inv[node.kind] += got;
      state.gathered[node.kind] += got;
      state.score += 10;
      floatText(state, node.x, node.y - 44, `+${got} ${node.kind.toUpperCase()}`, '#ffe066');
      d.gatherT = 0;
      d.gatherNode = null;
    }
  } else {
    d.gatherT = 0;
    d.gatherNode = null;
  }

  // --- Crafting (edge inputs) and the harpoon thrust. ---
  if (input.craftDome) tryCraft(state, 'dome');
  if (input.craftHarpoon) tryCraft(state, 'harpoon');
  if (input.craftTank) tryCraft(state, 'tank');
  d.harpoonCd = Math.max(0, d.harpoonCd - dt);
  d.thrust = Math.max(0, d.thrust - dt);
  if (input.harpoon && state.harpoon && d.harpoonCd <= 0) {
    d.thrust = 0.35;
    d.harpoonCd = 0.7;
  }

  // --- Sharks: keep the right number for the phase, then steer each one. ---
  const wantSharks = state.phase === 'night' ? 3 : 2;
  const alive = state.sharks.filter((s) => !s.dead).length;
  if (alive < wantSharks && state.time > 5) {
    const edge = state.rng.next() < 0.5 ? 120 : WORLD_W - 120;
    spawnShark(state, edge, 500 + state.rng.next() * 100);
  }
  for (const shark of state.sharks) {
    shark.tail += dt * 6;
    shark.biteCd = Math.max(0, shark.biteCd - dt);
    if (shark.dead) {
      shark.deadT += dt;
      shark.y += 26 * dt;
      continue;
    }
    shark.modeT -= dt;
    if (shark.mode === 'flee' && shark.modeT <= 0) shark.mode = 'patrol';
    if (shark.mode === 'lunge' && shark.modeT <= 0) shark.mode = 'patrol';
    // A circling shark lunges at the dome edge now and then.
    if (state.phase === 'night' && state.dome.built && shark.mode === 'patrol' && shark.modeT <= 0) {
      shark.modeT = 3 + state.rng.next() * 3;
      if (state.rng.next() < 0.4) {
        shark.mode = 'lunge';
        shark.modeT = 1.1;
      }
    }
    const target = sharkTarget(state, shark, dt);
    const dx = target.x - shark.x;
    const dy = target.y - shark.y;
    const dist = Math.hypot(dx, dy) || 1;
    const accelS = 420;
    shark.vx += (dx / dist) * accelS * dt;
    shark.vy += (dy / dist) * accelS * dt;
    const sDrag = Math.exp(-1.8 * dt);
    shark.vx *= sDrag;
    shark.vy *= sDrag;
    const sSp = Math.hypot(shark.vx, shark.vy);
    const cap = target.speed;
    if (sSp > cap) {
      shark.vx = (shark.vx / sSp) * cap;
      shark.vy = (shark.vy / sSp) * cap;
    }
    shark.x += shark.vx * dt;
    shark.y += shark.vy * dt;
    if (Math.abs(shark.vx) > 10) shark.face = shark.vx > 0 ? 1 : -1;
    shark.y = Math.max(60, Math.min(state.world.floorAt(shark.x) - 18, shark.y));

    // Harpoon thrust hits a shark in front of the diver.
    if (d.thrust > 0) {
      const sdx = shark.x - d.x;
      const sdy = shark.y - d.y;
      const sDist = Math.hypot(sdx, sdy);
      const facing = sdx * d.face > 0;
      if (facing && sDist < 120 && Math.abs(Math.atan2(sdy, sdx * d.face)) < 0.7) {
        shark.hp -= 1;
        shark.vx = d.face * 260;
        shark.vy = -120;
        shark.mode = 'flee';
        shark.modeT = 3;
        state.sharksRepelled += 1;
        if (shark.hp <= 0) {
          shark.dead = true;
          shark.deadT = 0;
          state.sharksKilled += 1;
          state.inv.salvage += 2;
          state.score += 40;
          floatText(state, shark.x, shark.y - 30, 'SHARK DOWN! +2 SALVAGE', '#ffe066');
          toast(state, 'Shark down — it drops salvage.');
        } else {
          state.score += 15;
          floatText(state, shark.x, shark.y - 30, 'HIT! SHARK DRIVEN OFF', '#ffe066');
        }
        d.thrust = 0;
      }
    }
    // A bite: contact with a hunting shark costs a heart.
    if (d.invuln <= 0 && shark.biteCd <= 0) {
      const bDist = Math.hypot(shark.x - d.x, shark.y - d.y);
      if (bDist < 38) {
        d.hearts -= 1;
        d.invuln = 1.6;
        shark.biteCd = 2;
        shark.mode = 'flee';
        shark.modeT = 2.5;
        d.vx = (d.x - shark.x) * 6;
        d.vy = -160;
        state.shake = 12;
        floatText(state, d.x, d.y - 34, 'BITTEN! -1 ♥', '#ff5d5d');
        if (d.hearts <= 0) {
          state.screen = 'over';
          state.overReason = 'A shark took you in the dark water.';
          return state;
        }
      }
    }
  }
  for (let i = state.sharks.length - 1; i >= 0; i -= 1) {
    if (state.sharks[i].dead && state.sharks[i].deadT > 3) state.sharks.splice(i, 1);
  }
  d.invuln = Math.max(0, d.invuln - dt);

  // --- Timers: floats, toasts, banner, shake. ---
  for (let i = state.floats.length - 1; i >= 0; i -= 1) {
    const f = state.floats[i];
    f.t += dt;
    f.y -= 22 * dt;
    if (f.t >= f.life) state.floats.splice(i, 1);
  }
  for (let i = state.toasts.length - 1; i >= 0; i -= 1) {
    const t = state.toasts[i];
    t.t += dt;
    if (t.t >= t.life) state.toasts.splice(i, 1);
  }
  if (state.banner) {
    state.banner.t += dt;
    if (state.banner.t >= state.banner.life) state.banner = null;
  }
  state.shake = Math.max(0, state.shake - dt * 30);
  return state;
}
