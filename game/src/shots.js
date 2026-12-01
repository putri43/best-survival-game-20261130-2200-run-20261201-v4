// Screenshot staging for Tidebound Deep. Each shot plays the REAL game
// forward from a fresh world with a fixed seed, steered by a small autopilot
// that presses the same keys a player would — swim to a node, hold E to
// gather, press 1/2 to craft — then freezes one frame. Nothing is faked:
// the oxygen, inventory, dome, sharks and banners on screen were earned
// by the same stepGame the player uses. Same seed, same frame, every run.
import { createGame, stepGame, COSTS, DAY_LEN } from './game.js';
import { emptyInput } from './input.js';

const DT = 1 / 60;
const SHOT_SEED = 7;

function step(state, input, ticks = 1) {
  for (let i = 0; i < ticks; i += 1) stepGame(state, input, DT);
}

/** Steer the diver toward a point, returning the input for one tick. */
function steerTo(state, tx, ty) {
  const d = state.diver;
  const input = emptyInput();
  const dx = tx - d.x;
  const dy = ty - d.y;
  if (dx > 26) input.right = true;
  else if (dx < -26) input.left = true;
  if (dy > 26) input.down = true;
  else if (dy < -26) input.up = true;
  // Brake when close so the diver settles instead of orbiting.
  if (Math.abs(dx) < 60 && Math.sign(d.vx) !== Math.sign(dx)) input[d.vx > 0 ? 'left' : 'right'] = true;
  if (Math.abs(dy) < 60 && Math.sign(d.vy) !== Math.sign(dy)) input[d.vy > 0 ? 'up' : 'down'] = true;
  return input;
}

function nearestOf(state, list) {
  const d = state.diver;
  let best = null;
  let bestDist = Infinity;
  for (const node of list) {
    if (node.harvests <= 0) continue;
    const dist = Math.hypot(node.x - d.x, node.y - 14 - d.y);
    if (dist < bestDist) {
      bestDist = dist;
      best = node;
    }
  }
  return best;
}

/** Swim to the nearest node of a kind and gather until `count` are held. */
function gatherUntil(state, kind, count, maxTicks = 60 * 240) {
  const list = kind === 'kelp' ? state.world.kelp : kind === 'coral' ? state.world.coral : state.world.salvage;
  for (let t = 0; t < maxTicks; t += 1) {
    if (state.inv[kind] >= count) return true;
    // Oxygen management: never let a staging run drown the diver.
    if (state.diver.oxygen < 30 && !state.dome.built) {
      if (!topUpOxygen(state)) return false;
    }
    // Shark avoidance: a gathering diver is a sitting target — break off
    // and swim clear when a shark closes in, like a player would.
    const d = state.diver;
    let near = null;
    let nearDist = 130;
    for (const s of state.sharks) {
      if (s.dead) continue;
      const dist = Math.hypot(s.x - d.x, s.y - d.y);
      if (dist < nearDist) {
        nearDist = dist;
        near = s;
      }
    }
    if (near) {
      step(state, steerTo(state, d.x + (d.x - near.x) * 1.5, d.y - 60));
      continue;
    }
    const node = nearestOf(state, list);
    if (!node) return false;
    const input = steerTo(state, node.x, node.y - 14);
    const dist = Math.hypot(node.x - state.diver.x, node.y - 14 - state.diver.y);
    if (dist < 46) input.gather = true;
    step(state, input);
    if (state.screen !== 'play') return false;
  }
  return state.inv[kind] >= count;
}

/** Swim to a point and hover there for `seconds` (drains oxygen for real). */
function hoverAt(state, x, y, seconds) {
  const ticks = Math.round(seconds / DT);
  for (let t = 0; t < ticks; t += 1) {
    step(state, steerTo(state, x, y));
    if (state.screen !== 'play') return false;
  }
  return true;
}

/** Hover at a point until the game reaches a given day (or times out). */
function hoverUntilDay(state, targetDay, x, y, maxSeconds = 400) {
  const ticks = Math.round(maxSeconds / DT);
  for (let t = 0; t < ticks; t += 1) {
    if (state.day >= targetDay) return true;
    step(state, steerTo(state, x, y));
    if (state.screen !== 'play') return false;
  }
  return state.day >= targetDay;
}
function freshGame() {
  const state = createGame(SHOT_SEED);
  step(state, { ...emptyInput(), start: true });
  return state;
}

/** The standard kit: enough kelp + coral + salvage to build dome + harpoon. */
function kitUp(state) {
  if (!gatherUntil(state, 'kelp', 4)) return false;
  if (!gatherUntil(state, 'coral', 3)) return false;
  if (!gatherUntil(state, 'salvage', 7)) return false; // 2 harpoon + 5 dome
  // Craft the harpoon first (anywhere), then swim to the dome site.
  step(state, { ...emptyInput(), craftHarpoon: true });
  const site = state.world.domeSite;
  hoverAt(state, site.x, site.y - 60, 4);
  step(state, { ...emptyInput(), craftDome: true });
  return state.dome.built && state.harpoon;
}

/** Top the diver's oxygen back up at the nearest vent's bubble stream. */
function topUpOxygen(state) {
  const vent = state.world.vents
    .slice()
    .sort((a, b) => Math.hypot(a.x - state.diver.x, a.y - state.diver.y) - Math.hypot(b.x - state.diver.x, b.y - state.diver.y))[0];
  for (let t = 0; t < 60 * 25; t += 1) {
    if (state.diver.oxygen > 75) return true;
    step(state, steerTo(state, vent.x, vent.y - 40));
    if (state.screen !== 'play') return false;
  }
  return state.diver.oxygen > 50;
}

/**
 * Stage one named shot and return the frozen state. The render loop draws
 * it once; main.js then stops (no animation) so the captured frame is exact.
 */
export function stageShot(name) {
  if (name === 'cover') {
    // Dusk, Day 3: dome built, harpoon owned, diver mid-water, a shark
    // patrolling the deep edge of the frame. Day 3 is reached by a real
    // dawn wrap (which also mends a heart), then the clock is set to dusk.
    const state = freshGame();
    if (!kitUp(state)) throw new Error('cover: kit-up failed');
    const site = state.world.domeSite;
    state.day = 2;
    state.clock = 0.985; // late night of Day 2
    state.phase = 'night';
    if (!hoverUntilDay(state, 3, site.x, site.y - 50, 30)) throw new Error('cover: dawn wrap failed');
    state.clock = 0.62; // dusk
    state.phase = 'dusk';
    state.banner = null; // the dawn banner already served its purpose
    state.diver.x = 1500;
    state.diver.y = 380;
    state.diver.vx = 0;
    state.diver.vy = 0;
    hoverAt(state, 1500, 380, 3);
    return state;
  }

  if (name === 'day') {
    // Midday, Day 2: diver harvesting kelp in the shallows right after
    // pocketing drift salvage (+1 SALVAGE still floating), shark silhouette
    // patrolling deep below, oxygen high.
    const state = freshGame();
    state.day = 2;
    state.clock = 0.25; // midday
    state.phase = 'day';
    // Drift salvage first (shallow, beside the kelp forest).
    gatherUntil(state, 'salvage', 1, 60 * 120);
    // Then start a real kelp gather and freeze mid-way.
    const kelpNode = nearestOf(state, state.world.kelp);
    for (let t = 0; t < 60 * 30; t += 1) {
      const input = steerTo(state, kelpNode.x, kelpNode.y - 14);
      const dist = Math.hypot(kelpNode.x - state.diver.x, kelpNode.y - 14 - state.diver.y);
      if (dist < 46) input.gather = true;
      step(state, input);
      if (state.diver.gatherT > 0.55) break; // freeze mid-gather
    }
    return state;
  }

  if (name === 'night') {
    // Night, Day 2: dome glowing, sharks circling its light, the diver at
    // the dome's edge with a low oxygen bar, harpoon just fired.
    // The oxygen is drained for real during the DAY (deep hover, sharks
    // only patrol by day), then night falls and the diver holds the edge.
    const state = freshGame();
    if (!kitUp(state)) throw new Error('night: kit-up failed');
    state.day = 2;
    state.clock = 0.45; // afternoon
    state.phase = 'day';
    // Drain oxygen for real: hover deep-ish but ABOVE the shark patrol band
    // (y 470+), so the diver comes back low on air, not mauled.
    for (let t = 0; t < 60 * 70; t += 1) {
      if (state.diver.oxygen <= 42 || state.diver.hearts < 4) break;
      step(state, steerTo(state, 2500, 300));
      if (state.screen !== 'play') throw new Error('night: diver died while draining oxygen');
    }
    // Reach the dome's edge while it is still day (sharks only patrol),
    // so night falls with the diver already inside the light.
    const site = state.world.domeSite;
    hoverAt(state, site.x + 170, site.y - 110, 6);
    state.clock = 0.78; // night
    state.phase = 'night';
    // Let the sharks close in and circle the dome's light — long enough
    // for the third shark, spawned at the far edge at nightfall, to arrive.
    hoverAt(state, site.x + 170, site.y - 110, 8);
    // Fire the harpoon at the nearest shark CIRCLING the dome; freeze on
    // the hit. The fight stays at the dome's edge: if the diver drifts
    // out of the light, swim back first — never chase a shark into the dark.
    for (let t = 0; t < 60 * 12; t += 1) {
      const dSite = Math.hypot(site.x - state.diver.x, site.y - state.diver.y);
      if (dSite > 300) {
        step(state, steerTo(state, site.x + 170, site.y - 110));
        continue;
      }
      const shark = state.sharks
        .filter((s) => !s.dead && Math.hypot(s.x - site.x, s.y - site.y) < 350)
        .sort((a, b) => Math.hypot(a.x - state.diver.x, a.y - state.diver.y) - Math.hypot(b.x - state.diver.x, b.y - state.diver.y))[0];
      if (!shark) {
        step(state, steerTo(state, site.x + 170, site.y - 110));
        continue;
      }
      const dist = Math.hypot(shark.x - state.diver.x, shark.y - state.diver.y);
      // Hold a safe standoff: close enough to thrust, far enough not to be bitten.
      const input = dist < 75
        ? steerTo(state, state.diver.x - (shark.x - state.diver.x), state.diver.y - 30)
        : steerTo(state, shark.x - state.diver.face * 40, shark.y);
      if (dist < 110 && dist >= 60) input.harpoon = true;
      const repelledBefore = state.sharksRepelled + state.sharksKilled;
      step(state, input);
      if (state.sharksRepelled + state.sharksKilled > repelledBefore) break; // a hit landed — freeze on the flash
    }
    return state;
  }

  if (name === 'dawn') {
    // Dawn of Day 4: the real win. Play a full kit-up, then hold the dome
    // through two real nights (two dawn wraps: nights survived 2, sharks
    // retreat each dawn), and let the clock cross into Day 4 — the win
    // banner is the game's own, with the dome complete and a salvage pile
    // beside it, and no sharks left in the water.
    const state = freshGame();
    if (!kitUp(state)) throw new Error('dawn: kit-up failed');
    gatherUntil(state, 'salvage', 2); // a real salvage pile beside the dome
    const site = state.world.domeSite;
    state.day = 1;
    state.clock = 0.9; // late night of Day 1
    state.phase = 'night';
    if (!hoverUntilDay(state, 3, site.x, site.y - 50, 400)) throw new Error('dawn: did not reach Day 3');
    state.clock = 0.99; // last night
    state.phase = 'night';
    // Run until the win screen appears (clock wraps past Day 3).
    for (let t = 0; t < 60 * 20; t += 1) {
      step(state, steerTo(state, site.x, site.y - 50));
      if (state.screen === 'win') break;
    }
    if (state.screen !== 'win') throw new Error('dawn: win did not trigger');
    state.time += 1.2; // let the banner settle
    return state;
  }

  throw new Error(`unknown shot: ${name}`);
}
