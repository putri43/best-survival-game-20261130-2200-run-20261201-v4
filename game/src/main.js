// Tidebound Deep — boot + game loop. In normal play this runs the real game
// at a fixed 60 Hz step; with ?shot=cover|day|night|dawn it stages that
// screenshot from the real simulation, draws one frame and stops, so a
// headless capture gets an exact, reproducible frame.
import { createGame, stepGame } from './game.js';
import { render } from './render.js';
import { installInput, readInput, emptyInput } from './input.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

function fitCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = 1280 * dpr;
  canvas.height = 720 * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') || '7');

let state;
if (shotName) {
  fitCanvas();
  try {
    state = stageShot(shotName);
  } catch (err) {
    document.title = `SHOT FAILED: ${err.message}`;
    throw err;
  }
  render(state, ctx);
  window.__shotReady = true;
  window.__game = state;
} else {
  installInput();
  fitCanvas();
  window.addEventListener('resize', fitCanvas);
  state = createGame(seed);
  window.__game = state;

  const STEP = 1 / 60;
  let acc = 0;
  let last = performance.now();
  let statusT = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    acc += dt;
    let guard = 0;
    while (acc >= STEP && guard < 5) {
      const input = readInput();
      if (input.restart && (state.screen === 'win' || state.screen === 'over')) {
        state = createGame(seed);
        window.__game = state;
      } else {
        stepGame(state, input, STEP);
      }
      acc -= STEP;
      guard += 1;
    }
    render(state, ctx);
    // Screen-reader status line, throttled.
    statusT += dt;
    if (statusT > 1 && statusEl) {
      statusT = 0;
      const d = state.diver;
      statusEl.textContent =
        `Day ${state.day}, ${state.screen}. Oxygen ${Math.ceil(d.oxygen)} of ${d.maxOxygen}. ` +
        `Hearts ${d.hearts} of 5. Salvage ${state.inv.salvage}, kelp ${state.inv.kelp}, coral ${state.inv.coral}. ` +
        `Score ${state.score}.`;
    }
  }
  requestAnimationFrame(frame);
}
