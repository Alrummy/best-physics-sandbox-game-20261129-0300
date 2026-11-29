// Staged, deterministic scenes for the four screenshots. Each one clears the sandbox, builds
// a composition from the presets and parts, runs a fixed number of physics steps so the scene
// is caught mid-motion, and returns the pointer/ghost state the renderer should show.

import { GROUND_Y, PART_BY_ID, STEP, VIEW } from './config.js';
import { addBridge, addCart, addDominoes, addRamp, addTower, spawn } from './world.js';

const RAMP = { x: 430, w: 460, h: 190 };

function rampSurface(x, rampX = RAMP.x, w = RAMP.w, h = RAMP.h) {
  const left = rampX - w / 3;
  const top = GROUND_Y - h / 3 - (2 * h) / 3;
  return top + (x - left) * (h / w);
}

function run(world, steps) {
  for (let i = 0; i < steps; i++) world.step(STEP);
}

function cartAt(world, x, rampY = null, rampX = RAMP.x, w = RAMP.w, h = RAMP.h) {
  const surface = rampY === null ? rampSurface(x, rampX, w, h) : rampY;
  return addCart(world, {
    x,
    y: surface - 49,
    angle: Math.atan(h / w),
  });
}

function dust(world, x, y, count, spread = 40) {
  for (let i = 0; i < count; i++) {
    world.particles.push({
      x: x + (world.rng.next() - 0.5) * spread,
      y: y + (world.rng.next() - 0.5) * spread * 0.4,
      vx: -40 - world.rng.next() * 120,
      vy: -20 - world.rng.next() * 60,
      life: 0.4 + world.rng.next() * 0.4,
      max: 1,
      size: 2 + world.rng.next() * 4,
      color: '#d8e6f5',
    });
  }
}

export function stageShot(name, world) {
  world.clear();
  world.paused = false;
  world.setGravity(1);
  world.time = 0.9;

  if (name === 'collapse') {
    addTower(world, 642);
    spawn(world, 'box', 642, 133);
    spawn(world, 'ball', 724, 236);
    spawn(world, 'plank', 560, 300, { angle: 0.5 });
    run(world, 18);
    const tower = world.bodies.filter((b) => b.tag !== 'BALL');
    for (const b of tower) {
      if (b.y < 560) {
        b.vx += (b.x < 642 ? -1 : 1) * 120 + 180;
        b.av += 0.6;
      }
    }
    run(world, 24);
    world.presetName = 'collapse';
    return {
      tool: 'box',
      pointer: { x: 1006, y: 300 },
      part: PART_BY_ID.box,
      hover: null,
    };
  }

  if (name === 'vehicle') {
    // A raised ramp: a fixed pedestal with the wedge on top, so the cart leaves the lip
    // well above the floor and is caught in the air.
    spawn(world, 'box', 470, 612, {
      w: 320, h: 112, fixed: true,
      fill: '#43566d', edge: '#22303f', light: '#7f93a9', deep: '#2e3d4e', tag: 'RAMP BASE',
    });
    const rampY = 556 - 180 / 3;
    addRamp(world, 470, rampY, 460, 180, {
      fill: '#8f78e8', edge: '#432b96', light: '#cbb9ff', deep: '#6a51c9',
    });
    const left = 470 - 460 / 3;
    const top = rampY - (2 * 180) / 3;
    const surface = top + (430 - left) * (180 / 460);
    const cart = addCart(world, { x: 430, y: surface - 49, angle: Math.atan(180 / 460) }).cart;
    if (cart) cart.vx = 30;
    run(world, 108);
    dust(world, (cart?.x ?? 760) - 30, (cart?.y ?? 500) + 42, 14, 30);
    world.presetName = 'vehicle';
    return {
      tool: 'ball',
      pointer: { x: 1064, y: 268 },
      part: PART_BY_ID.ball,
      hover: null,
    };
  }

  if (name === 'toolbar') {
    spawn(world, 'box', 176, GROUND_Y - 33);
    spawn(world, 'ball', 296, GROUND_Y - 26);
    spawn(world, 'plank', 424, GROUND_Y - 44, { angle: 0.14 });
    spawn(world, 'ramp', 584, GROUND_Y - 40, { fixed: true });
    spawn(world, 'heavy', 764, GROUND_Y - 42);
    spawn(world, 'balloon', 900, 470);
    spawn(world, 'ball', 1000, GROUND_Y - 26);
    spawn(world, 'box', 1102, GROUND_Y - 33);
    spawn(world, 'box', 1102, GROUND_Y - 99);
    run(world, 14);
    world.presetName = 'scratchpad';
    return {
      tool: 'ball',
      pointer: { x: 1016, y: 336 },
      part: PART_BY_ID.ball,
      hover: null,
    };
  }

  // cover: a busy sandbox — standing tower, airborne cart, thrown balls and planks.
  addTower(world, 292);
  spawn(world, 'box', 455, 500, { angle: 0.35 });
  spawn(world, 'ball', 560, 246, { vx: 170, vy: 30 });
  spawn(world, 'ball', 652, 168, { vx: -60, vy: 120 });
  spawn(world, 'ball', 690, 420, { vx: 250, vy: -180 });
  spawn(world, 'plank', 780, 300, { angle: 0.75, av: 3.2, vx: -90 });
  spawn(world, 'plank', 980, 470, { angle: -0.55, av: -2.4 });
  spawn(world, 'heavy', 1180, 520, { vy: 200 });
  spawn(world, 'balloon', 1130, 250);
  spawn(world, 'balloon', 540, 520);

  // Raised ramp on the right with a cart on its way off the lip.
  spawn(world, 'box', 1036, 622, {
    w: 250, h: 92, fixed: true,
    fill: '#43566d', edge: '#22303f', light: '#7f93a9', deep: '#2e3d4e', tag: 'RAMP BASE',
  });
  addRamp(world, 1036, 530.7, 300, 136, {
    fill: '#8f78e8', edge: '#432b96', light: '#cbb9ff', deep: '#6a51c9',
  });
  const left = 1036 - 300 / 3;
  const top = 530.7 - (2 * 136) / 3;
  const surface = top + (1000 - left) * (136 / 300);
  const cart = addCart(world, { x: 1000, y: surface - 49, angle: Math.atan(136 / 300) }).cart;
  if (cart) cart.vx = 210;
  run(world, 34);
  dust(world, 960, 520, 18, 60);

  world.presetName = 'sandbox';
  return {
    tool: 'ball',
    pointer: { x: 1172, y: 300 },
    part: PART_BY_ID.ball,
    hover: null,
  };
}
