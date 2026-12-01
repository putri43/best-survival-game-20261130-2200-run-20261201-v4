// Tidebound Deep — everything the player sees. All art is procedural canvas
// drawing: water, light rays, reef, kelp, the wreck, the diver, sharks and
// the HUD. No images, no network. The camera follows the diver across the
// 3200px reef; the frame is always 1280x720.
import { WORLD_W, WORLD_H, depthAt } from './world.js';
import { phaseOf, phaseLabel } from './game.js';
import { makeRng } from './rng.js';

const VIEW_W = 1280;
const VIEW_H = 720;

// Water palettes keyed by time of day: [top, mid, deep, ray colour, ray alpha].
const PALETTE = [
  { t: 0.0, top: '#6fc3e8', mid: '#2f7fb0', deep: '#14486e', ray: '#fff3c4', rayA: 0.16 },
  { t: 0.55, top: '#6fc3e8', mid: '#2f7fb0', deep: '#14486e', ray: '#fff3c4', rayA: 0.16 },
  { t: 0.63, top: '#f7a35c', mid: '#7a5a8a', deep: '#1d2a55', ray: '#ffb36b', rayA: 0.12 },
  { t: 0.7, top: '#8a5a7a', mid: '#3a2a55', deep: '#101a3a', ray: '#ff9e6b', rayA: 0.06 },
  { t: 0.8, top: '#061a33', mid: '#04122b', deep: '#020a1a', ray: '#7df9ff', rayA: 0.0 },
  { t: 0.95, top: '#061a33', mid: '#04122b', deep: '#020a1a', ray: '#7df9ff', rayA: 0.0 },
  { t: 1.0, top: '#ffd97a', mid: '#5fa8c9', deep: '#1d4e6e', ray: '#ffe9a8', rayA: 0.2 },
];

function parseColor(c) {
  if (c[0] === '#') {
    const v = parseInt(c.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  const m = c.match(/(\d+)[, ]+(\d+)[, ]+(\d+)/);
  return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0];
}

function hexLerp(a, b, f) {
  const pa = parseColor(a);
  const pb = parseColor(b);
  const r = Math.round(pa[0] + (pb[0] - pa[0]) * f);
  const g = Math.round(pa[1] + (pb[1] - pa[1]) * f);
  const bl = Math.round(pa[2] + (pb[2] - pa[2]) * f);
  return `rgb(${r},${g},${bl})`;
}

function paletteAt(clock) {
  // The first minutes of a day are still dawn: blend the dawn palette
  // (t = 1.0) into the day palette across clock 0..0.06.
  if (clock < 0.06) {
    const dawn = paletteLerp(1.0);
    const day = paletteLerp(0.0);
    const f = clock / 0.06;
    return {
      top: hexLerp(dawn.top, day.top, f),
      mid: hexLerp(dawn.mid, day.mid, f),
      deep: hexLerp(dawn.deep, day.deep, f),
      ray: hexLerp(dawn.ray, day.ray, f),
      rayA: dawn.rayA + (day.rayA - dawn.rayA) * f,
    };
  }
  return paletteLerp(clock);
}

function paletteLerp(clock) {
  let i = 0;
  while (i < PALETTE.length - 2 && PALETTE[i + 1].t <= clock) i += 1;
  const a = PALETTE[i];
  const b = PALETTE[i + 1];
  const f = Math.max(0, Math.min(1, (clock - a.t) / (b.t - a.t || 1)));
  return {
    top: hexLerp(a.top, b.top, f),
    mid: hexLerp(a.mid, b.mid, f),
    deep: hexLerp(a.deep, b.deep, f),
    ray: hexLerp(a.ray, b.ray, f),
    rayA: a.rayA + (b.rayA - a.rayA) * f,
  };
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, size, color, weight, align) {
  ctx.font = `${weight || 700} ${size}px Arial, Helvetica, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}

function pill(ctx, x, y, w, h, fill, stroke) {
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function drawHeart(ctx, x, y, s, filled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 16, s / 16);
  ctx.beginPath();
  ctx.moveTo(8, 14);
  ctx.bezierCurveTo(0, 8, 0, 2, 4, 2);
  ctx.bezierCurveTo(6.5, 2, 8, 4, 8, 5);
  ctx.bezierCurveTo(8, 4, 9.5, 2, 12, 2);
  ctx.bezierCurveTo(16, 2, 16, 8, 8, 14);
  ctx.closePath();
  ctx.fillStyle = filled ? '#ff5d6c' : 'rgba(255,255,255,0.25)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

function drawDiver(ctx, d, time, hasHarpoon) {
  const f = d.face;
  ctx.save();
  ctx.translate(d.x, d.y);
  if (d.invuln > 0 && Math.floor(time * 12) % 2 === 0) ctx.globalAlpha = 0.45;
  const tilt = Math.max(-0.35, Math.min(0.35, d.vy * 0.0012));
  ctx.rotate(tilt);
  ctx.scale(f * 1.2, 1.2); // drawn a little large: the diver must read at 768px wide
  const kick = Math.sin(time * 10) * 6;
  // Flippers.
  ctx.fillStyle = '#ffb703';
  ctx.beginPath();
  ctx.moveTo(-16, 2); ctx.lineTo(-30, -4 + kick * 0.4); ctx.lineTo(-32, 4 + kick * 0.4); ctx.lineTo(-16, 8);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-16, 6); ctx.lineTo(-29, 10 - kick * 0.4); ctx.lineTo(-31, 16 - kick * 0.4); ctx.lineTo(-15, 12);
  ctx.closePath(); ctx.fill();
  // Air tank.
  ctx.fillStyle = '#b8c4cc';
  rr(ctx, -18, -13, 22, 10, 5); ctx.fill();
  ctx.fillStyle = '#7d8b96';
  ctx.fillRect(-18, -10, 4, 4);
  // Body (wetsuit).
  ctx.fillStyle = '#1d4e89';
  rr(ctx, -14, -9, 30, 16, 8); ctx.fill();
  ctx.fillStyle = '#f4a259';
  ctx.fillRect(8, -6, 8, 10); // arm reaching forward
  // Head + mask.
  ctx.fillStyle = '#e8b98a';
  ctx.beginPath(); ctx.arc(20, -4, 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#12324f';
  ctx.beginPath(); ctx.arc(22, -5, 6.5, -1.2, 1.2); ctx.fill();
  ctx.fillStyle = '#bfe8ff';
  ctx.beginPath(); ctx.arc(23.5, -5, 4, -1.2, 1.2); ctx.fill();
  // Snorkel.
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(16, -12); ctx.lineTo(26, -16); ctx.stroke();
  // Harpoon in hand.
  if (hasHarpoon) {
    const ext = d.thrust > 0 ? 26 : 8;
    ctx.strokeStyle = '#8d6e3f';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(10, 2); ctx.lineTo(34 + ext, -2); ctx.stroke();
    ctx.fillStyle = '#d9dee3';
    ctx.beginPath(); ctx.moveTo(34 + ext, -2); ctx.lineTo(26 + ext, -6); ctx.lineTo(26 + ext, 2); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // Regulator bubbles (world space, not rotated).
  for (let i = 0; i < 3; i += 1) {
    const age = ((time * 0.7 + i * 0.33) % 1);
    const bx = d.x + f * 14 - age * 6;
    const by = d.y - 16 - age * 46;
    ctx.globalAlpha = 0.75 * (1 - age);
    ctx.fillStyle = '#cfeeff';
    ctx.beginPath(); ctx.arc(bx, by, 2.5 + age * 2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawShark(ctx, s, time, night, heldByLight) {
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.scale(s.face, 1);
  // At night the shark carries a faint bioluminescent rim, so a circling
  // shark still reads as a shape in the dark water.
  if (night) {
    ctx.shadowColor = 'rgba(125,249,255,0.5)';
    ctx.shadowBlur = 14;
  }
  const wag = Math.sin(s.tail) * 8;
  const body = '#7d94a6';
  const belly = '#c8d6de';
  // Tail.
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-38, 0);
  ctx.lineTo(-62, -16 + wag); ctx.lineTo(-54, 0); ctx.lineTo(-62, 16 + wag);
  ctx.closePath(); ctx.fill();
  // Body.
  ctx.beginPath();
  ctx.ellipse(0, 0, 46, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = belly;
  ctx.beginPath();
  ctx.ellipse(2, 6, 40, 8, 0, 0, Math.PI);
  ctx.fill();
  // Dorsal + pectoral fins.
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.moveTo(-6, -12); ctx.lineTo(8, -30); ctx.lineTo(16, -11); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(6, 8); ctx.lineTo(16, 24); ctx.lineTo(22, 8); ctx.closePath(); ctx.fill();
  // Snout, eye, gills, teeth.
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.moveTo(38, -6); ctx.lineTo(52, 0); ctx.lineTo(38, 7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(34, -5, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#111';
  ctx.beginPath(); ctx.arc(35, -5, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(20,40,55,0.7)';
  ctx.lineWidth = 1.5;
  for (let g = 0; g < 3; g += 1) {
    ctx.beginPath(); ctx.moveTo(14 + g * 5, -8); ctx.lineTo(12 + g * 5, 4); ctx.stroke();
  }
  ctx.fillStyle = '#ffffff';
  for (let t = 0; t < 4; t += 1) {
    ctx.beginPath(); ctx.moveTo(40 + t * 3, 2); ctx.lineTo(41.5 + t * 3, 5); ctx.lineTo(43 + t * 3, 2); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  if (s.dead) return;
  if (night && !heldByLight) {
    pill(ctx, s.x - 34, s.y - 52, 68, 20, 'rgba(120,0,0,0.85)', '#ff5d5d');
    text(ctx, 'SHARK!', s.x, s.y - 38, 12, '#ffffff', 800, 'center');
  } else if (night && heldByLight) {
    pill(ctx, s.x - 56, s.y - 52, 112, 20, 'rgba(0,60,70,0.85)', '#7df9ff');
    text(ctx, 'HELD BY LIGHT', s.x, s.y - 38, 11, '#bff6ff', 800, 'center');
  }
}

function drawKelp(ctx, node, time) {
  const sway = Math.sin(time * 0.9 + node.sway) * 10;
  const alive = node.harvests > 0;
  ctx.save();
  ctx.translate(node.x, node.y);
  for (let s = 0; s < node.strands; s += 1) {
    const off = (s - (node.strands - 1) / 2) * 9;
    const h = node.height * (alive ? 1 : 0.45) * (0.85 + s * 0.08);
    ctx.strokeStyle = alive ? `rgba(46,160,90,${0.9 - s * 0.08})` : 'rgba(90,110,90,0.6)';
    ctx.lineWidth = 6 - s * 0.8;
    ctx.beginPath();
    ctx.moveTo(off, 0);
    ctx.quadraticCurveTo(off + sway * 0.4, -h * 0.55, off + sway, -h);
    ctx.stroke();
  }
  ctx.restore();
  if (alive) {
    ctx.fillStyle = '#2ea05a';
    ctx.beginPath(); ctx.arc(node.x, node.y - 8, 4, 0, Math.PI * 2); ctx.fill();
  }
}

function drawCoral(ctx, node, time) {
  const alive = node.harvests > 0;
  ctx.save();
  ctx.translate(node.x, node.y);
  const pulse = 1 + Math.sin(time * 1.4 + node.sway) * 0.05;
  ctx.scale(pulse, pulse);
  ctx.strokeStyle = alive ? node.hue : '#5a5a5a';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (let b = -2; b <= 2; b += 1) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(b * 7, -node.size * 0.5, b * 11, -node.size * (0.8 + Math.abs(b) * 0.1));
    ctx.stroke();
  }
  ctx.fillStyle = alive ? node.hue : '#5a5a5a';
  for (let b = -2; b <= 2; b += 1) {
    ctx.beginPath();
    ctx.arc(b * 11, -node.size * (0.8 + Math.abs(b) * 0.1), 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawSalvage(ctx, node) {
  const alive = node.harvests > 0;
  ctx.save();
  ctx.translate(node.x, node.y);
  ctx.rotate(node.rot);
  ctx.globalAlpha = alive ? 1 : 0.35;
  ctx.fillStyle = '#9aa5ad';
  rr(ctx, -16, -10, 32, 20, 3); ctx.fill();
  ctx.fillStyle = '#6e7a83';
  ctx.fillRect(-16, -10, 32, 5);
  ctx.fillStyle = '#e8eef2';
  ctx.beginPath(); ctx.arc(-9, -2, 2, 0, Math.PI * 2); ctx.arc(9, -2, 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.moveTo(-4, -10); ctx.lineTo(4, -10); ctx.lineTo(0, -4); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

export function render(state, ctx) {
  const d = state.diver;
  const world = state.world;
  const time = state.time;
  const pal = paletteAt(state.clock);
  const night = state.phase === 'night';

  // Camera follows the diver; shake on hits.
  let camX = Math.max(0, Math.min(WORLD_W - VIEW_W, d.x - 560));
  if (state.shake > 0) camX += (Math.random() - 0.5) * state.shake;
  const camY = 0;

  ctx.save();
  ctx.translate(-camX, -camY);

  // Water column.
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grad.addColorStop(0, pal.top);
  grad.addColorStop(0.55, pal.mid);
  grad.addColorStop(1, pal.deep);
  ctx.fillStyle = grad;
  ctx.fillRect(camX - 10, 0, VIEW_W + 20, VIEW_H);

  // Sun rays from the surface.
  if (pal.rayA > 0.01) {
    ctx.fillStyle = pal.ray;
    ctx.globalAlpha = pal.rayA;
    for (let i = 0; i < 6; i += 1) {
      const rx = camX + 120 + i * 210 + Math.sin(time * 0.25 + i * 1.7) * 26;
      ctx.beginPath();
      ctx.moveTo(rx, -10);
      ctx.lineTo(rx + 46, -10);
      ctx.lineTo(rx + 150, 560);
      ctx.lineTo(rx + 60, 560);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Surface shimmer.
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = camX - 10; x <= camX + VIEW_W + 10; x += 14) {
    const y = 6 + Math.sin(x * 0.03 + time * 1.6) * 3;
    if (x === camX - 10) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Bioluminescent plankton at night.
  if (night) {
    for (const p of world.plankton) {
      const a = 0.25 + 0.55 * Math.abs(Math.sin(time * 0.8 + p.tw));
      ctx.globalAlpha = a;
      ctx.fillStyle = p.hue;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Background fish.
  for (const f of world.fish) {
    const fx = ((f.x + f.dir * f.speed * time) % WORLD_W + WORLD_W) % WORLD_W;
    ctx.save();
    ctx.translate(fx, f.y + Math.sin(time + f.x) * 6);
    ctx.scale(f.dir, 1);
    ctx.fillStyle = f.hue;
    ctx.beginPath(); ctx.ellipse(0, 0, f.size, f.size * 0.45, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-f.size, 0); ctx.lineTo(-f.size - 6, -4); ctx.lineTo(-f.size - 6, 4); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // Reef floor.
  ctx.beginPath();
  ctx.moveTo(camX - 20, VIEW_H + 10);
  for (let x = camX - 20; x <= camX + VIEW_W + 20; x += 16) {
    ctx.lineTo(x, world.floorAt(x));
  }
  ctx.lineTo(camX + VIEW_W + 20, VIEW_H + 10);
  ctx.closePath();
  const floorGrad = ctx.createLinearGradient(0, 560, 0, VIEW_H);
  floorGrad.addColorStop(0, '#8a7a58');
  floorGrad.addColorStop(0.25, '#5d4f38');
  floorGrad.addColorStop(1, '#2c241c');
  ctx.fillStyle = floorGrad;
  ctx.fill();
  // Pebbles, deterministic from the seed.
  const pebbleRng = makeRng(world.seed ^ 0x51ab);
  for (let i = 0; i < 60; i += 1) {
    const px = pebbleRng.range(0, WORLD_W);
    const py = world.floorAt(px) + pebbleRng.range(2, 26);
    ctx.fillStyle = pebbleRng.pick(['#6b5a44', '#7d6c52', '#4a3e2e']);
    ctx.beginPath(); ctx.ellipse(px, py, pebbleRng.range(3, 9), pebbleRng.range(2, 5), 0, 0, Math.PI * 2); ctx.fill();
  }

  // The wreck, deep right.
  const w = world.wreck;
  ctx.save();
  ctx.translate(w.x, w.y - 20);
  ctx.rotate(-0.06);
  ctx.fillStyle = '#3a2f28';
  ctx.beginPath();
  ctx.moveTo(-w.w / 2, -w.h * 0.4);
  ctx.lineTo(w.w / 2 - 40, -w.h * 0.4);
  ctx.lineTo(w.w / 2, 10);
  ctx.lineTo(-w.w / 2 + 20, 10);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#241c15';
  ctx.fillRect(-w.w / 2 + 30, -w.h * 0.4 - 26, 60, 26);
  ctx.strokeStyle = '#241c15';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(60, -w.h * 0.4); ctx.lineTo(96, -w.h * 0.4 - 78); ctx.stroke();
  ctx.fillStyle = 'rgba(255,220,120,0.75)';
  for (let i = 0; i < 4; i += 1) {
    ctx.beginPath(); ctx.arc(-110 + i * 62, -14, 7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  text(ctx, 'WRECK — BEST SALVAGE, DEEP', w.x, w.y - 118, 13, 'rgba(255,255,255,0.75)', 700, 'center');

  // Gathering nodes.
  for (const node of world.kelp) drawKelp(ctx, node, time);
  for (const node of world.coral) drawCoral(ctx, node, time);
  for (const node of world.salvage) drawSalvage(ctx, node);
  text(ctx, 'KELP FOREST', 600, world.floorAt(600) - 175, 13, 'rgba(255,255,255,0.6)', 700, 'center');
  text(ctx, 'CORAL GARDEN', 1460, world.floorAt(1460) - 70, 13, 'rgba(255,255,255,0.6)', 700, 'center');

  // Air vents + rising bubbles.
  for (const vent of world.vents) {
    ctx.fillStyle = '#4a3e2e';
    ctx.beginPath(); ctx.ellipse(vent.x, vent.y + 4, 26, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2c241c';
    ctx.beginPath(); ctx.ellipse(vent.x, vent.y - 2, 12, 6, 0, 0, Math.PI * 2); ctx.fill();
  }
  for (const b of state.bubbles) {
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = '#cfeeff';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.35, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Dome site marker (before it is built).
  const site = world.domeSite;
  if (!state.dome.built) {
    ctx.save();
    ctx.setLineDash([8, 7]);
    ctx.strokeStyle = 'rgba(125,249,255,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(site.x, site.y - 46, 52, Math.PI, 0); ctx.stroke();
    ctx.restore();
    pill(ctx, site.x - 62, site.y - 148, 124, 22, 'rgba(0,40,60,0.8)', '#7df9ff');
    text(ctx, 'DOME SITE — press 1', site.x, site.y - 133, 12, '#bff6ff', 700, 'center');
  }

  // The bubble dome.
  if (state.dome.built) {
    const glowR = night ? 260 : 190;
    const glow = ctx.createRadialGradient(site.x, site.y - 50, 10, site.x, site.y - 50, glowR);
    glow.addColorStop(0, night ? 'rgba(255,214,120,0.5)' : 'rgba(255,214,120,0.28)');
    glow.addColorStop(1, 'rgba(255,214,120,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(site.x, site.y - 50, glowR, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(125,249,255,0.16)';
    ctx.strokeStyle = 'rgba(190,245,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(site.x, site.y, 96, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(site.x, site.y, 78, Math.PI * 1.25, Math.PI * 1.55); ctx.stroke();
    pill(ctx, site.x - 58, site.y - 132, 116, 22, 'rgba(0,40,60,0.85)', '#7df9ff');
    text(ctx, 'BUBBLE DOME', site.x, site.y - 117, 12, '#bff6ff', 800, 'center');
    text(ctx, 'AIR  •  LIGHT', site.x, site.y - 102, 10, 'rgba(191,246,255,0.85)', 700, 'center');
    // Salvage pile on the reef floor by the dome.
    if (state.inv.salvage >= 2) {
      ctx.fillStyle = '#9aa5ad';
      for (let i = 0; i < 3; i += 1) {
        rr(ctx, site.x + 108 + i * 8, site.y - 12 - (i % 2) * 8, 20, 12, 2);
        ctx.fill();
      }
      text(ctx, 'SALVAGE PILE', site.x + 128, site.y - 34, 10, 'rgba(255,255,255,0.7)', 700, 'center');
    }
  }

  // Sharks.
  for (const s of state.sharks) {
    const held = night && state.dome.built &&
      Math.hypot(world.domeSite.x - s.x, world.domeSite.y - s.y) < 300;
    drawShark(ctx, s, time, night, held);
  }

  // The diver.
  if (state.screen !== 'over') drawDiver(ctx, d, time, state.harpoon);

  // Gather progress ring over the node being worked.
  if (d.gatherNode && d.gatherT > 0) {
    const node = d.gatherNode;
    const need = { kelp: 1.1, coral: 1.4, salvage: 1.8 }[node.kind];
    const f = Math.min(1, d.gatherT / need);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    rr(ctx, node.x - 34, node.y - 66, 68, 12, 6); ctx.fill();
    ctx.fillStyle = '#ffe066';
    rr(ctx, node.x - 32, node.y - 64, 64 * f, 8, 4); ctx.fill();
    text(ctx, `GATHERING ${node.kind.toUpperCase()}…`, node.x, node.y - 72, 11, '#ffffff', 700, 'center');
  }

  // Floating feedback.
  for (const fl of state.floats) {
    ctx.globalAlpha = Math.max(0, 1 - fl.t / fl.life);
    text(ctx, fl.text, fl.x, fl.y, 15, fl.color, 800, 'center');
  }
  ctx.globalAlpha = 1;

  ctx.restore(); // end world space

  // ---- HUD (screen space) ----
  const lowO2 = d.oxygen < 25;
  // Top-left: hearts + oxygen.
  pill(ctx, 14, 12, 250, 64, 'rgba(2,20,36,0.72)', 'rgba(125,249,255,0.35)');
  for (let i = 0; i < 5; i += 1) drawHeart(ctx, 34 + i * 26, 40, 20, i < d.hearts);
  text(ctx, 'MARIN', 148, 40, 13, '#ffffff', 800);
  text(ctx, 'OXYGEN', 30, 68, 12, lowO2 ? '#ff8a8a' : '#bff6ff', 800);
  const o2W = 150;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  rr(ctx, 96, 56, o2W, 14, 7); ctx.fill();
  const o2Frac = Math.max(0, d.oxygen / d.maxOxygen);
  const o2Pulse = lowO2 ? 0.65 + 0.35 * Math.sin(time * 8) : 1;
  ctx.globalAlpha = o2Pulse;
  ctx.fillStyle = lowO2 ? '#ff5d5d' : '#37c8e8';
  if (o2Frac > 0) { rr(ctx, 96, 56, o2W * o2Frac, 14, 7); ctx.fill(); }
  ctx.globalAlpha = 1;
  text(ctx, `${Math.ceil(d.oxygen)}`, 252, 68, 12, '#ffffff', 800);

  // Top-centre: day, clock, phase.
  const hours = Math.floor(state.clock * 24);
  const mins = Math.floor((state.clock * 24 - hours) * 60);
  const clockStr = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  pill(ctx, 470, 12, 340, 30, 'rgba(2,20,36,0.72)', 'rgba(125,249,255,0.35)');
  text(ctx, `DAY ${state.day}  •  ${clockStr}  •  ${phaseLabel(state.clock)}`, 640, 33, 16, '#ffffff', 800, 'center');
  text(ctx, 'Survive to dawn of Day 4 — build the dome before night', 640, 62, 13, 'rgba(255,255,255,0.85)', 600, 'center');

  // Top-right: depth + score.
  pill(ctx, 1010, 12, 256, 64, 'rgba(2,20,36,0.72)', 'rgba(125,249,255,0.35)');
  text(ctx, `DEPTH ${depthAt(d.y)}m`, 1140, 36, 16, '#ffffff', 800, 'center');
  text(ctx, `SCORE ${state.score}`, 1140, 60, 13, '#ffe066', 700, 'center');

  // Depth meter, right edge.
  ctx.fillStyle = 'rgba(2,20,36,0.6)';
  rr(ctx, 1252, 110, 14, 300, 7); ctx.fill();
  const meterFrac = Math.min(1, d.y / 620);
  ctx.fillStyle = '#37c8e8';
  rr(ctx, 1254, 112, 10, 296 * meterFrac, 5); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(1259, 112 + 296 * meterFrac, 6, 0, Math.PI * 2); ctx.fill();
  text(ctx, '0m', 1244, 106, 10, '#ffffff', 700, 'right');
  text(ctx, '38m', 1244, 418, 10, '#ffffff', 700, 'right');

  // Bottom-centre hotbar: inventory + gear.
  const hotY = 668;
  pill(ctx, 380, hotY - 16, 520, 44, 'rgba(2,20,36,0.78)', 'rgba(125,249,255,0.4)');
  text(ctx, `SALVAGE ${state.inv.salvage}`, 410, hotY + 12, 15, '#ffe066', 800);
  text(ctx, `KELP ${state.inv.kelp}`, 540, hotY + 12, 15, '#7ddb8a', 800);
  text(ctx, `CORAL ${state.inv.coral}`, 640, hotY + 12, 15, '#ff7f9e', 800);
  text(ctx, state.harpoon ? 'HARPOON ✓' : 'HARPOON —', 760, hotY + 12, 13, state.harpoon ? '#bff6ff' : 'rgba(255,255,255,0.55)', 800);
  text(ctx, state.dome.built ? 'DOME ✓' : 'DOME —', 868, hotY + 12, 13, state.dome.built ? '#bff6ff' : 'rgba(255,255,255,0.55)', 800);

  // Controls hint, bottom-left.
  text(ctx, 'WASD swim  •  E gather  •  1 dome  2 harpoon  3 tank  •  SPACE harpoon  •  Q eat kelp (+O2)', 16, 706, 12, 'rgba(255,255,255,0.8)', 600);

  // Toasts, bottom-left above the hint.
  state.toasts.forEach((t, i) => {
    const a = Math.min(1, (t.life - t.t) / 0.6, t.t / 0.2 + 0.2);
    ctx.globalAlpha = Math.max(0, Math.min(1, a));
    pill(ctx, 16, 640 - i * 30, 20 + t.text.length * 7.2, 24, 'rgba(2,20,36,0.8)', 'rgba(125,249,255,0.3)');
    text(ctx, t.text, 26, 640 - i * 30 + 17, 13, '#eafcff', 600);
  });
  ctx.globalAlpha = 1;

  // Phase banner.
  if (state.banner) {
    const b = state.banner;
    const a = Math.min(1, b.t / 0.25, (b.life - b.t) / 0.5);
    ctx.globalAlpha = Math.max(0, a);
    pill(ctx, 390, 108, 500, 66, 'rgba(2,20,36,0.82)', 'rgba(255,224,102,0.6)');
    text(ctx, b.text, 640, 138, 24, '#ffe066', 800, 'center');
    if (b.sub) text(ctx, b.sub, 640, 162, 13, '#ffffff', 600, 'center');
    ctx.globalAlpha = 1;
  }

  // Low oxygen warning.
  if (lowO2 && state.screen === 'play') {
    const a = 0.6 + 0.4 * Math.sin(time * 8);
    ctx.globalAlpha = a;
    text(ctx, '⚠ LOW OXYGEN — FIND AIR!', 640, 210, 20, '#ff8a8a', 800, 'center');
    ctx.globalAlpha = 1;
  }

  // ---- Screens ----
  if (state.screen === 'title') {
    ctx.fillStyle = 'rgba(2,12,28,0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    text(ctx, 'TIDEBOUND DEEP', 640, 210, 64, '#bff6ff', 800, 'center');
    text(ctx, 'An underwater survival game', 640, 250, 22, '#ffffff', 600, 'center');
    pill(ctx, 340, 300, 600, 190, 'rgba(2,20,36,0.85)', 'rgba(125,249,255,0.5)');
    text(ctx, 'You are MARIN, a diver stranded in a sunken reef.', 640, 334, 16, '#ffffff', 600, 'center');
    text(ctx, 'OXYGEN drains constantly — faster the deeper you dive.', 640, 362, 16, '#ffe066', 700, 'center');
    text(ctx, 'Gather SALVAGE, KELP and CORAL. Build a BUBBLE DOME', 640, 390, 16, '#ffffff', 600, 'center');
    text(ctx, 'before night — sharks hunt in the dark, and the dome’s light holds them back.', 640, 418, 16, '#ffffff', 600, 'center');
    text(ctx, 'Refill air at vents and bubble pockets. Eat kelp (Q) for +O2.', 640, 446, 16, '#ffffff', 600, 'center');
    text(ctx, 'WASD swim  •  E gather  •  1 dome  2 harpoon  3 tank  •  SPACE harpoon', 640, 474, 14, '#bff6ff', 700, 'center');
    const blink = 0.65 + 0.35 * Math.sin(time * 4);
    ctx.globalAlpha = blink;
    text(ctx, 'Press ENTER to dive', 640, 560, 26, '#ffe066', 800, 'center');
    ctx.globalAlpha = 1;
  }

  if (state.screen === 'win') {
    ctx.fillStyle = 'rgba(2,12,28,0.45)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    pill(ctx, 290, 180, 700, 210, 'rgba(2,20,36,0.88)', 'rgba(255,224,102,0.7)');
    text(ctx, 'DAY 4 — YOU SURVIVED!', 640, 250, 40, '#ffe066', 800, 'center');
    text(ctx, 'The sun rises over the reef. Marin lives to dive another day.', 640, 292, 17, '#ffffff', 600, 'center');
    text(ctx, `SCORE ${state.score}   •   Nights survived ${state.nightsSurvived}   •   Sharks repelled ${state.sharksRepelled}`, 640, 330, 16, '#bff6ff', 700, 'center');
    text(ctx, `Gathered: ${state.gathered.salvage} salvage, ${state.gathered.kelp} kelp, ${state.gathered.coral} coral`, 640, 358, 15, '#ffffff', 600, 'center');
    text(ctx, 'Press R to dive again', 640, 440, 20, '#ffe066', 800, 'center');
  }

  if (state.screen === 'over') {
    ctx.fillStyle = 'rgba(20,2,8,0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    pill(ctx, 290, 200, 700, 180, 'rgba(20,2,8,0.88)', 'rgba(255,93,93,0.7)');
    text(ctx, 'THE TIDE TOOK YOU', 640, 262, 40, '#ff8a8a', 800, 'center');
    text(ctx, state.overReason, 640, 302, 17, '#ffffff', 600, 'center');
    text(ctx, `You reached Day ${state.day}  •  Score ${state.score}`, 640, 340, 16, '#bff6ff', 700, 'center');
    text(ctx, 'Press R to dive again', 640, 430, 20, '#ffe066', 800, 'center');
  }
}
