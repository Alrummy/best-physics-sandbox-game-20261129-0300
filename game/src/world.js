// The sandbox itself: a body list, its joints, the stage presets, radial booms and the
// fixed-step tick. Nothing here touches the DOM; the renderer and input layer read it.

import { CEIL_Y, GROUND_Y, MAX_BODIES, PART_BY_ID, VIEW, WALL } from './config.js';
import { createBody, makeJoint, physicsStep, wakeBody } from './physics.js';

export function createWorld(rng) {
  const world = {
    rng,
    bodies: [],
    joints: [],
    nextId: 1,
    gravityIndex: 1,
    gravityScale: 1,
    paused: false,
    tool: 'box',
    time: 0,
    seed: 0,
    presetName: '',
    particles: [],
    booms: 0,
  };

  world.spawn = (type, x, y, opts = {}) => spawn(world, type, x, y, opts);
  world.remove = (body) => remove(world, body);
  world.clear = () => clear(world);
  world.step = (dt) => step(world, dt);
  world.preset = (name) => loadPreset(world, name);
  world.boom = (x, y, power = 1) => boom(world, x, y, power);
  world.setGravity = (index) => setGravity(world, index);
  world.cycleGravity = () => setGravity(world, (world.gravityIndex + 1) % 4);
  world.findAt = (x, y) => findAt(world, x, y);
  world.wake = (body) => wakeBody(world, body);
  world.count = () => world.bodies.length;
  world.setTool = (id) => {
    if (PART_BY_ID[id]) world.tool = id;
  };
  return world;
}

function clampSpawn(x, y) {
  return {
    x: Math.max(WALL + 12, Math.min(VIEW.width - WALL - 12, x)),
    y: Math.max(CEIL_Y + 22, Math.min(GROUND_Y - 12, y)),
  };
}

export function spawn(world, type, x, y, opts = {}) {
  const part = PART_BY_ID[type];
  if (!part) return null;
  if (world.bodies.length >= MAX_BODIES) return null;
  const pos = opts.raw ? { x, y } : clampSpawn(x, y);
  const body = createBody(world.nextId++, part, pos.x, pos.y, opts);
  world.bodies.push(body);
  return body;
}

export function remove(world, body) {
  if (!body) return;
  world.bodies = world.bodies.filter((b) => b !== body);
  world.joints = world.joints.filter((j) => j.a !== body && j.b !== body);
}

export function clear(world) {
  world.bodies = [];
  world.joints = [];
  world.particles = [];
  world.presetName = '';
  world.nextId = 1;
}

function setGravity(world, index) {
  const i = Math.max(0, Math.min(3, index | 0));
  world.gravityIndex = i;
  world.gravityScale = [0.35, 1, 1.8, 0][i];
}

function step(world, dt) {
  physicsStep(world, dt);
  world.time += dt;

  for (const p of world.particles) {
    p.life -= dt;
    p.vy += 900 * dt;
    p.vx *= 1 / (1 + 1.4 * dt);
    p.vy *= 1 / (1 + 0.4 * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  world.particles = world.particles.filter((p) => p.life > 0);

  const survivors = [];
  for (const b of world.bodies) {
    if (b.x < -280 || b.x > VIEW.width + 280 || b.y > GROUND_Y + 500 || b.y < -400) continue;
    survivors.push(b);
  }
  if (survivors.length !== world.bodies.length) {
    const gone = new Set(world.bodies.filter((b) => !survivors.includes(b)));
    world.bodies = survivors;
    world.joints = world.joints.filter((j) => !gone.has(j.a) && !gone.has(j.b));
  }
}

// ---------------------------------------------------------------- picking and impulse

function pointInBody(body, x, y) {
  if (body.shape === 'circle') {
    return (x - body.x) ** 2 + (y - body.y) ** 2 <= body.r * body.r;
  }
  const c = Math.cos(-body.angle);
  const s = Math.sin(-body.angle);
  const lx = (x - body.x) * c - (y - body.y) * s;
  const ly = (x - body.x) * s + (y - body.y) * c;
  let inside = false;
  const verts = body.verts;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const a = verts[i];
    const b = verts[j];
    if ((a.y > ly) !== (b.y > ly) && lx < ((b.x - a.x) * (ly - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function findAt(world, x, y) {
  for (let i = world.bodies.length - 1; i >= 0; i--) {
    const b = world.bodies[i];
    if (pointInBody(b, x, y)) return b;
  }
  return null;
}

export function applyImpulse(body, ix, iy, px, py) {
  if (!body || body.invMass === 0) return;
  body.vx += ix * body.invMass;
  body.vy += iy * body.invMass;
  if (px !== undefined) {
    const rx = px - body.x;
    const ry = py - body.y;
    body.av += (rx * iy - ry * ix) * body.invInertia;
  }
}

function boom(world, x, y, power = 1) {
  world.booms += 1;
  const radius = 300;
  for (const body of world.bodies) {
    if (body.fixed) continue;
    const dx = body.x - x;
    const dy = body.y - y;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) continue;
    if (body.sleeping) wakeBody(world, body);
    const falloff = 1 - dist / radius;
    const nx = dist > 1 ? dx / dist : 0;
    const ny = dist > 1 ? dy / dist : -1;
    const j = 4600 * power * falloff * falloff;
    body.vx += nx * j * body.invMass;
    body.vy += ny * j * body.invMass;
    body.av += (nx * 0.5 + (body.id % 3) * 0.12) * falloff * 2.4;
  }
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + world.rng.next() * 0.3;
    const speed = 90 + world.rng.next() * 420 * power;
    world.particles.push({
      x, y,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      life: 0.45 + world.rng.next() * 0.55,
      max: 1,
      size: 1.5 + world.rng.next() * 3.2,
      color: i % 3 === 0 ? '#ffd79a' : i % 3 === 1 ? '#ffb454' : '#8fe8da',
    });
  }
  world.particles.push({ x, y, vx: 0, vy: 0, life: 0.22, max: 0.22, size: 26, color: '#ffe3ae', ring: true });
}

// ---------------------------------------------------------------- presets

export function addTower(world, x = 420) {
  const layers = [
    { type: 'box', w: 66, h: 66 },
    { type: 'box', w: 62, h: 66 },
    { type: 'plank', w: 142, h: 18 },
    { type: 'box', w: 66, h: 66 },
    { type: 'box', w: 60, h: 66 },
    { type: 'plank', w: 124, h: 18 },
    { type: 'box', w: 66, h: 66 },
    { type: 'box', w: 64, h: 66 },
    { type: 'heavy', w: 84, h: 84 },
  ];
  let cursor = GROUND_Y;
  const made = [];
  layers.forEach((layer, i) => {
    const jitter = 0;
    const y = cursor - layer.h / 2;
    const body = spawn(world, layer.type, x + jitter, y, {
      w: layer.w,
      h: layer.h,
      angle: 0,
      tag: layer.type === 'heavy' ? 'ANVIL' : undefined,
    });
    if (body) made.push(body);
    cursor -= layer.h;
  });
  return made;
}

export function addBridge(world, x = 640) {
  const span = 780;
  const left = x - span / 2;
  const right = x + span / 2;
  const deckY = GROUND_Y - 160;
  const pierW = 48;
  const pierH = 160;
  const steel = { fill: '#43566d', edge: '#22303f', light: '#7f93a9', deep: '#2e3d4e' };
  spawn(world, 'box', left, GROUND_Y - pierH / 2, { w: pierW, h: pierH, fixed: true, ...steel, tag: 'PIER' });
  spawn(world, 'box', right, GROUND_Y - pierH / 2, { w: pierW, h: pierH, fixed: true, ...steel, tag: 'PIER' });

  const planks = 8;
  const plankW = 96;
  const gap = 2;
  for (let i = 0; i < planks; i++) {
    const px = left + pierW / 2 + plankW / 2 + i * (plankW + gap) + (span - pierW - planks * (plankW + gap)) / 2 + gap / 2;
    spawn(world, 'plank', px, deckY, { w: plankW, h: 16, angle: 0, fixed: true });
  }
  // Truss rails: two fixed beams above the deck on short posts.
  spawn(world, 'plank', x, deckY - 58, { w: span - 30, h: 12, fixed: true, fill: '#3fa9a0', edge: '#165e58', light: '#a7f0e6', deep: '#267c74' });
  for (const px of [left + 90, x, right - 90]) {
    spawn(world, 'box', px, deckY - 30, { w: 12, h: 60, fixed: true, ...steel });
  }
  spawn(world, 'ball', x - 136, deckY - 58);
  spawn(world, 'ball', x + 118, deckY - 64);
  spawn(world, 'heavy', x + 4, deckY - 78, { w: 62, h: 62 });
  return world.bodies;
}

export function addCart(world, opts = {}) {
  const x = opts.x ?? 404;
  const y = opts.y ?? 470;
  const angle = opts.angle ?? 0;
  const cart = spawn(world, 'heavy', x, y, {
    w: 196, h: 98, angle,
    density: 0.0015, friction: 0.05, restitution: 0.04,
    fill: '#3fb9a8', edge: '#155c56', light: '#a8f2e6', deep: '#23897d',
    label: 'Cart', tag: 'CART', variant: 'cart',
  });
  return { cart };
}

export function addDominoes(world, x = 300) {
  const made = [];
  for (let i = 0; i < 14; i++) {
    const height = 104;
    const body = spawn(world, 'plank', x + i * 43, GROUND_Y - height / 2 - 1, {
      w: 16, h: height, angle: 0,
      fill: i % 2 === 0 ? '#52cec0' : '#f2ab55',
      edge: i % 2 === 0 ? '#1b746d' : '#8a531c',
      light: i % 2 === 0 ? '#b4f5ea' : '#ffd79a',
      deep: i % 2 === 0 ? '#2fa79c' : '#c07a2e',
      tag: 'DOMINO',
    });
    if (body) made.push(body);
  }
  return made;
}

export function addRamp(world, x, y, w = 460, h = 190, opts = {}) {
  return spawn(world, 'ramp', x, y, {
    w, h, fixed: opts.fixed ?? true, angle: opts.angle ?? 0,
    fill: opts.fill ?? '#8f78e8', edge: opts.edge ?? '#432b96',
    light: opts.light ?? '#cbb9ff', deep: opts.deep ?? '#6a51c9',
  });
}

function loadPreset(world, name) {
  clear(world);
  if (name === 'tower') addTower(world, 420);
  else if (name === 'bridge') addBridge(world, 640);
  else if (name === 'cart') {
    addRamp(world, 430, GROUND_Y - 190 / 3, 460, 190);
    addCart(world, { x: 410, y: (GROUND_Y - 190 / 3 - 126.7) + (410 - 276.7) * (190 / 460) - 49, angle: Math.atan(190 / 460) });
  }
  else if (name === 'dominoes') addDominoes(world, 300);
  world.presetName = name || '';
  return world.bodies.length;
}
