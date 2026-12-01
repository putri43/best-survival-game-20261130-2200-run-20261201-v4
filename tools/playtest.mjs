// Real play-test of Tidebound Deep in desktop Chromium: drives the live
// game through the real keyboard path (swim, gather, craft dome + harpoon,
// night wave, dawn win) and records every console error and network request.
// The driver steers like a player: it brakes near a target, breaks off
// gathering when a shark closes in, tops up oxygen at vents and eats kelp.
// Time jumps (clock sets) are used only to reach night/dawn quickly; every
// mechanic is exercised for real. Usage: node tools/playtest.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/makefun/turkey-build/node_modules/playwright-core');

const exe = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
function check(name, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) failures.push(name);
}

const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const consoleErrors = [];
const requests = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));
page.on('request', (r) => requests.push(r.url()));

await page.goto('http://127.0.0.1:8901/', { waitUntil: 'load', timeout: 30000 });
await sleep(600);
const state = () => page.evaluate(() => {
  const g = window.__game;
  return {
    screen: g.screen, day: g.day, clock: g.clock, phase: g.phase,
    oxygen: g.diver.oxygen, hearts: g.diver.hearts,
    x: g.diver.x, y: g.diver.y, vx: g.diver.vx, vy: g.diver.vy,
    inv: { ...g.inv }, dome: g.dome.built, harpoon: g.harpoon, tank: g.tank,
    score: g.score, sharks: g.sharks.map((s) => ({ x: s.x, y: s.y, mode: s.mode, dead: s.dead })),
    repelled: g.sharksRepelled, killed: g.sharksKilled,
    kelp: g.world.kelp.filter((n) => n.harvests > 0).map((n) => ({ x: n.x, y: n.y, h: n.harvests })),
    coral: g.world.coral.filter((n) => n.harvests > 0).map((n) => ({ x: n.x, y: n.y, h: n.harvests })),
    salvage: g.world.salvage.filter((n) => n.harvests > 0).map((n) => ({ x: n.x, y: n.y, h: n.harvests })),
    vents: g.world.vents, domeSite: g.world.domeSite,
  };
});

let s = await state();
check('title screen shows', s.screen === 'title', s.screen);
await page.keyboard.press('Enter');
await sleep(400);
s = await state();
check('ENTER starts play', s.screen === 'play', s.screen);

// --- Steering helper: hold keys toward a target, braking as it closes. ---
const heldKeys = new Set();
async function setKeys(want) {
  for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE']) {
    const on = want.includes(k);
    if (on && !heldKeys.has(k)) { await page.keyboard.down(k); heldKeys.add(k); }
    if (!on && heldKeys.has(k)) { await page.keyboard.up(k); heldKeys.delete(k); }
  }
}
async function releaseAll() { await setKeys([]); }

async function topUp() {
  // Hover at the nearest vent's bubble stream until oxygen is healthy.
  // The vent-seek swim ignores the oxygen check: it IS the oxygen rescue,
  // and routing it through the normal swimTo would recurse forever.
  s = await state();
  const v = s.vents.slice().sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
  const ok = await swimTo(v.x, v.y - 40, 20000, { ignoreOxygen: true });
  if (!ok) return false;
  for (let i = 0; i < 120; i += 1) {
    s = await state();
    if (s.oxygen > 70 || s.screen !== 'play') break;
    await setKeys([]);
    await sleep(150);
  }
  return s.oxygen > 50;
}

function nearestShark(st) {
  let best = null;
  let bestDist = Infinity;
  for (const sh of st.sharks) {
    if (sh.dead) continue;
    const dist = Math.hypot(sh.x - st.x, sh.y - st.y);
    if (dist < bestDist) {
      bestDist = dist;
      best = sh;
    }
  }
  return { shark: best, dist: bestDist };
}

/** Keys that steer the diver toward a point, with braking when close. */
function steerKeys(st, tx, ty) {
  const dx = tx - st.x;
  const dy = ty - st.y;
  const want = [];
  if (dx > 24) want.push('KeyD');
  else if (dx < -24) want.push('KeyA');
  if (dy > 24) want.push('KeyS');
  else if (dy < -24) want.push('KeyW');
  // Brake: counter-steer when close and moving fast toward the target.
  if (Math.abs(dx) < 70 && Math.sign(st.vx) !== Math.sign(dx) && Math.abs(st.vx) > 60) {
    want.push(st.vx > 0 ? 'KeyA' : 'KeyD');
  }
  if (Math.abs(dy) < 70 && Math.sign(st.vy) !== Math.sign(dy) && Math.abs(st.vy) > 60) {
    want.push(st.vy > 0 ? 'KeyW' : 'KeyS');
  }
  return want;
}

async function swimTo(tx, ty, timeoutMs = 30000, opts = {}) {
  const t0 = Date.now();
  // Long crossings go shallow (y ~250), above the shark patrol band
  // (y 470+), then descend — the way a careful player crosses the reef.
  const legs = [];
  if (!opts.direct && Math.abs(tx - (await state()).x) > 500) {
    legs.push([tx, 250]);
  }
  legs.push([tx, ty]);
  for (const [lx, ly] of legs) {
    const legT0 = Date.now();
    const legTimeout = Math.min(timeoutMs, Math.max(10000, timeoutMs - (Date.now() - t0)));
    while (Date.now() - legT0 < legTimeout) {
      s = await state();
      if (s.screen !== 'play') return false;
      // Oxygen safety: detour to a vent when low (skipped for the vent-seek
      // itself — see topUp — or the two recurse forever).
      if (!opts.ignoreOxygen && s.oxygen < 30) {
        if (s.inv.kelp > 0) await page.keyboard.press('KeyQ');
        else if (!(await topUp())) return false;
        continue;
      }
      // Shark safety: break away when one closes in.
      const { shark, dist } = nearestShark(s);
      if (shark && dist < 110) {
        const want = [];
        if (s.x < shark.x) want.push('KeyA'); else want.push('KeyD');
        if (s.y < shark.y) want.push('KeyW'); else want.push('KeyS');
        await setKeys(want);
        await sleep(250);
        continue;
      }
      const dx = lx - s.x;
      const dy = ly - s.y;
      if (Math.hypot(dx, dy) < 30) { await releaseAll(); break; }
      await setKeys(steerKeys(s, lx, ly));
      await sleep(100);
    }
    s = await state();
    if (s.screen !== 'play') return false;
    if (Math.hypot(lx - s.x, ly - s.y) >= 40) return false;
  }
  await releaseAll();
  return true;
}

async function gatherKind(kind, count, timeoutMs = 180000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    s = await state();
    if (s.screen !== 'play') return false;
    if (s.inv[kind] >= count) { await releaseAll(); return true; }
    if (s.oxygen < 30) {
      if (s.inv.kelp > 0 && kind !== 'kelp') await page.keyboard.press('KeyQ');
      else if (!(await topUp())) return false;
      continue;
    }
    const { shark, dist } = nearestShark(s);
    if (shark && dist < 90) {
      // Break off the gather and swim clear.
      const want = [];
      if (s.x < shark.x) want.push('KeyA'); else want.push('KeyD');
      want.push('KeyW');
      await setKeys(want);
      await sleep(400);
      continue;
    }
    const list = s[kind];
    if (!list || list.length === 0) return false;
    const node = list.slice().sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
    const ndist = Math.hypot(node.x - s.x, node.y - 14 - s.y);
    // Hold E WHILE steering: the gather needs a continuous hold inside
    // 54px, and steering keeps the diver glued to the node instead of
    // drifting in and out and resetting the progress every cycle.
    const want = steerKeys(s, node.x, node.y - 14);
    if (ndist < 70) want.push('KeyE');
    await setKeys(want);
    await sleep(100);
  }
  await releaseAll();
  return false;
}

// --- Swim: diver must actually move under keyboard control. ---
const x0 = (await state()).x;
await page.keyboard.down('KeyD');
await sleep(900);
await page.keyboard.up('KeyD');
s = await state();
check('swim right moves diver', s.x > x0 + 40, `x ${Math.round(x0)} -> ${Math.round(s.x)}`);

// --- Gather kelp, coral, salvage through the real keys. ---
check('gather kelp x1', await gatherKind('kelp', 1), JSON.stringify((await state()).inv));
check('gather coral x1', await gatherKind('coral', 1), JSON.stringify((await state()).inv));
check('gather salvage x1', await gatherKind('salvage', 1), JSON.stringify((await state()).inv));
s = await state();
check('oxygen drained while diving', s.oxygen < 100, `oxygen ${Math.round(s.oxygen)}`);
check('score grew from gathering', s.score >= 30, `score ${s.score}`);

// --- Craft harpoon (2 salvage + 2 kelp) and dome (5 salvage + 3 coral). ---
check('gather kelp x2', await gatherKind('kelp', 2));
check('gather salvage x2', await gatherKind('salvage', 2));
await page.keyboard.press('Digit2');
await sleep(300);
s = await state();
check('harpoon crafted', s.harpoon === true, JSON.stringify(s.inv));
check('gather coral x3', await gatherKind('coral', 3));
check('gather salvage x5', await gatherKind('salvage', 5));
s = await state();
check('swim to dome site', await swimTo(s.domeSite.x, s.domeSite.y - 60));
await page.keyboard.press('Digit1');
await sleep(300);
s = await state();
check('bubble dome built', s.dome === true, JSON.stringify(s.inv));

// --- Night wave: jump the clock, watch sharks hunt, fire the harpoon. ---
await page.evaluate(() => {
  const g = window.__game;
  g.day = 2; g.clock = 0.78; g.phase = 'night';
});
await sleep(6000);
s = await state();
check('night has 3 sharks', s.sharks.length >= 3, `sharks ${s.sharks.length}`);
const nearDome = s.sharks.some((sh) => Math.hypot(sh.x - s.domeSite.x, sh.y - s.domeSite.y) < 420);
check('sharks close in on the dome', nearDome, JSON.stringify(s.sharks.map((sh) => `${Math.round(sh.x)},${Math.round(sh.y)} ${sh.mode}`)));
// Swim at a shark and thrust.
let hit = false;
for (let i = 0; i < 50 && !hit; i += 1) {
  s = await state();
  if (s.screen !== 'play') break;
  const sh = s.sharks.filter((x) => !x.dead).sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
  if (!sh) break;
  const dist = Math.hypot(sh.x - s.x, sh.y - s.y);
  if (dist < 100 && dist >= 60) {
    await releaseAll();
    await page.keyboard.press('Space');
    await sleep(400);
    s = await state();
    if (s.repelled > 0 || s.killed > 0) hit = true;
  } else if (dist < 60) {
    await swimTo(s.x - (sh.x - s.x), s.y - 40, 1500);
  } else {
    await swimTo(sh.x - 60, sh.y, 4000);
  }
}
s = await state();
check('harpoon repels a shark', hit, `repelled ${s.repelled} killed ${s.killed}`);

// --- Dawn win: jump to the end of Day 3's night. ---
await page.evaluate(() => {
  const g = window.__game;
  g.day = 3; g.clock = 0.985; g.phase = 'night';
  // Park the diver inside the dome so the last night is survivable.
  g.diver.x = g.world.domeSite.x; g.diver.y = g.world.domeSite.y - 50;
  g.diver.vx = 0; g.diver.vy = 0;
});
await sleep(4000);
s = await state();
check('dawn of Day 4 wins the game', s.screen === 'win', `screen ${s.screen}, day ${s.day}`);
await page.keyboard.press('KeyR');
await sleep(400);
s = await state();
check('R restarts after win', s.screen === 'title' || s.screen === 'play', s.screen);

await releaseAll();
await browser.close();

console.log('\n--- network requests:', requests.length);
const external = requests.filter((u) => !u.startsWith('http://127.0.0.1:8901'));
console.log('external requests:', external.length, external.slice(0, 5));
console.log('console errors:', consoleErrors.length, consoleErrors.slice(0, 5));
check('zero console errors', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 300));
check('zero network requests beyond local', external.length === 0);
check('all requests local', requests.every((u) => u.startsWith('http://127.0.0.1:8901')));

if (failures.length > 0) {
  console.error(`\nPLAY-TEST FAILURES (${failures.length}): ${failures.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log('\nPLAY-TEST: ALL PASS');
}
