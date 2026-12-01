// Capture the four Tidebound Deep screenshots: load each ?shot= scene in
// headless Chromium at 1280x720, wait for the staged frame, screenshot to
// PNG, then convert to JPEG (quality 88) and write into screenshots/.
// Usage: node tools/capture.mjs  (serve.ts must already run on :8901)
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/makefun/turkey-build/node_modules/playwright-core');
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const shots = [
  ['cover', '1-cover.jpg'],
  ['day', '2-day.jpg'],
  ['night', '3-night.jpg'],
  ['dawn', '4-dawn.jpg'],
];
const exe = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
if (!existsSync(exe)) throw new Error(`chromium headless shell not found: ${exe}`);

const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const errors = [];
try {
  for (const [shot, file] of shots) {
    const dir = `/tmp/tidebound-shots`;
    mkdirSync(dir, { recursive: true });
    const png = join(dir, `${shot}.png`);
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push(String(e)));
    await page.goto(`http://127.0.0.1:8901/?shot=${shot}&seed=7`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 60000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: png });
    if (consoleErrors.length > 0) errors.push(`${shot}: console errors: ${consoleErrors.join(' | ')}`);
    const info = await page.evaluate(() => {
      const g = window.__game;
      return {
        screen: g.screen, day: g.day, clock: +g.clock.toFixed(2), phase: g.phase,
        oxygen: Math.round(g.diver.oxygen), hearts: g.diver.hearts,
        inv: g.inv, dome: g.dome.built, harpoon: g.harpoon, score: g.score,
        sharks: g.sharks.length, diver: { x: Math.round(g.diver.x), y: Math.round(g.diver.y) },
      };
    });
    console.log(`${shot}:`, JSON.stringify(info));
    // PNG -> JPEG q88 via PIL, into screenshots/.
    const out = join(here, 'screenshots', file);
    execFileSync('python3', ['-c',
      `from PIL import Image; im = Image.open(${JSON.stringify(png)}).convert('RGB'); im.save(${JSON.stringify(out)}, 'JPEG', quality=88)`],
      { stdio: 'inherit' });
    console.log(`  wrote ${out}`);
    await page.close();
  }
} finally {
  await browser.close();
}
if (errors.length > 0) {
  console.error('CAPTURE ERRORS:\n' + errors.join('\n'));
  process.exitCode = 1;
}
console.log('capture done');
