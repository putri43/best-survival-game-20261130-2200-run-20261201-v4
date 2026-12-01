// The reef: static layout of Tidebound Deep, generated once per seed.
// Side view. The surface is y = 0, the reef floor hangs around y = 600,
// and depth in metres is just y / 16. Three gathering zones run left to
// right — kelp forest (shallow, safe), coral garden (mid), the wreck
// (deep, best salvage, most sharks) — so every dive is a depth decision.
import { makeRng } from './rng.js';

export const WORLD_W = 3200;
export const WORLD_H = 720;
export const FLOOR_BASE = 600;
export const METRES_PER_PX = 1 / 16;

export function depthAt(y) {
  return Math.max(0, Math.floor(y * METRES_PER_PX));
}

export function createWorld(seed) {
  const rng = makeRng(seed);
  const ph1 = rng.range(0, Math.PI * 2);
  const ph2 = rng.range(0, Math.PI * 2);
  const amp1 = rng.range(12, 20);
  const amp2 = rng.range(6, 11);

  const floorAt = (x) =>
    FLOOR_BASE + amp1 * Math.sin(x * 0.0035 + ph1) + amp2 * Math.sin(x * 0.009 + ph2);

  // Kelp forest: shallow left, the safe gathering ground.
  const kelp = [];
  for (let i = 0; i < 16; i += 1) {
    const x = 230 + rng.range(0, 740);
    kelp.push({
      kind: 'kelp', x, y: floorAt(x), harvests: 3, maxHarvests: 3,
      sway: rng.range(0, Math.PI * 2), height: rng.range(90, 150),
      strands: 3 + rng.int(0, 2),
    });
  }
  // Coral garden: mid-depth, the dome's building material.
  const coral = [];
  for (let i = 0; i < 12; i += 1) {
    const x = 1130 + rng.range(0, 660);
    coral.push({
      kind: 'coral', x, y: floorAt(x), harvests: 2, maxHarvests: 2,
      hue: rng.pick(['#ff7f9e', '#ff9e5e', '#c77dff', '#ff6b6b']),
      size: rng.range(16, 30), sway: rng.range(0, Math.PI * 2),
    });
  }
  // Salvage: the wreck, deep right, yields 2 per gather; plus two bits of
  // drift salvage in the shallows so the first minutes are not all deep dives.
  const salvage = [];
  for (let i = 0; i < 9; i += 1) {
    const x = 2290 + rng.range(0, 480);
    salvage.push({
      kind: 'salvage', x, y: floorAt(x) - 6, harvests: 2, maxHarvests: 2,
      yield: 2, deep: true, rot: rng.range(-0.4, 0.4),
    });
  }
  salvage.push(
    { kind: 'salvage', x: 880, y: floorAt(880) - 6, harvests: 1, maxHarvests: 1, yield: 1, deep: false, rot: 0.3 },
    { kind: 'salvage', x: 1010, y: floorAt(1010) - 6, harvests: 1, maxHarvests: 1, yield: 1, deep: false, rot: -0.2 },
  );
  // Air vents: bubble streams rising from the floor. Their bubbles are the
  // free oxygen refill when the dome is not built yet.
  const vents = [
    { x: 520, y: floorAt(520), rate: 0.5 },
    { x: 1500, y: floorAt(1500), rate: 0.45 },
    { x: 2620, y: floorAt(2620), rate: 0.5 },
  ];
  // The wreck itself: a broken hull the salvage nodes cluster around.
  const wreck = { x: 2520, y: floorAt(2520), w: 340, h: 90 };
  // The dome site: a flat patch of reef floor where the bubble dome goes up.
  const domeSite = { x: 1600, y: floorAt(1600) };
  // Bioluminescent plankton: only visible at night, drifting slowly.
  const plankton = [];
  for (let i = 0; i < 90; i += 1) {
    plankton.push({
      x: rng.range(0, WORLD_W), y: rng.range(60, 620),
      r: rng.range(1, 2.6), hue: rng.pick(['#7df9ff', '#9dffb0', '#e0aaff']),
      tw: rng.range(0, Math.PI * 2),
    });
  }
  // A few background fish that never interact: pure life in the water.
  const fish = [];
  for (let i = 0; i < 14; i += 1) {
    fish.push({
      x: rng.range(0, WORLD_W), y: rng.range(120, 480),
      speed: rng.range(12, 30), dir: rng.pick([-1, 1]),
      size: rng.range(6, 11), hue: rng.pick(['#ffd166', '#f4845f', '#8ecae6']),
    });
  }

  return {
    seed, floorAt, kelp, coral, salvage, vents, wreck, domeSite,
    plankton, fish,
  };
}
