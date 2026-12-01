// Keyboard input for Tidebound Deep. Held keys are a live set; edge keys
// (craft, harpoon, eat, start, restart) are consumed once per frame by
// main.js, so a single keypress never crafts twice.
const held = new Set();
const pressed = new Set();

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  KeyE: 'gather',
  Space: 'harpoon',
  Digit1: 'craftDome',
  Digit2: 'craftHarpoon',
  Digit3: 'craftTank',
  KeyQ: 'eat',
  Enter: 'start',
  KeyR: 'restart',
};

export function installInput() {
  window.addEventListener('keydown', (e) => {
    const action = KEYMAP[e.code];
    if (!action) return;
    e.preventDefault();
    if (!e.repeat) pressed.add(action);
    held.add(action);
  });
  window.addEventListener('keyup', (e) => {
    const action = KEYMAP[e.code];
    if (action) held.delete(action);
  });
  window.addEventListener('blur', () => {
    held.clear();
  });
}

export function readInput() {
  const input = {
    left: held.has('left'),
    right: held.has('right'),
    up: held.has('up'),
    down: held.has('down'),
    gather: held.has('gather'),
    harpoon: pressed.has('harpoon'),
    craftDome: pressed.has('craftDome'),
    craftHarpoon: pressed.has('craftHarpoon'),
    craftTank: pressed.has('craftTank'),
    eat: pressed.has('eat'),
    start: pressed.has('start'),
    restart: pressed.has('restart'),
  };
  pressed.clear();
  return input;
}

export function emptyInput() {
  return {
    left: false, right: false, up: false, down: false, gather: false,
    harpoon: false, craftDome: false, craftHarpoon: false, craftTank: false,
    eat: false, start: false, restart: false,
  };
}
