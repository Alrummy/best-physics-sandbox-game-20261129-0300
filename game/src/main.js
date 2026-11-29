// Boot and the fixed-step loop. ?seed=N makes the sandbox repeatable; ?shot=cover|collapse|
// vehicle|toolbar stages that scene instead, paints it once synchronously, then twice more on
// animation frames and sets window.__shotReady for a headless screenshot.

import { GRAVITY_LEVELS, PART_BY_ID, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld } from './world.js';
import { createRenderer } from './render.js';
import { createInput } from './input.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
world.seed = seed;
const renderer = createRenderer(canvas);

const pauseBtn = document.getElementById('pauseBtn');
const gravBtn = document.getElementById('gravityBtn');

function announce(message) {
  status.textContent = message;
}

function syncUI() {
  document.querySelectorAll('[data-part]').forEach((el) => {
    el.classList.toggle('active', el.dataset.part === world.tool);
  });
  pauseBtn.textContent = world.paused ? 'Resume' : 'Pause';
  pauseBtn.classList.toggle('on', world.paused);
  const level = GRAVITY_LEVELS[world.gravityIndex];
  gravBtn.textContent = `Gravity ${level.short.replace('x', '×')}`;
  gravBtn.classList.toggle('on', world.gravityIndex !== 1);
}

function wireToolbar() {
  document.querySelectorAll('[data-part]').forEach((el) => {
    el.addEventListener('click', () => {
      world.setTool(el.dataset.part);
      syncUI();
      const part = PART_BY_ID[world.tool];
      announce(`${part.label} selected.`);
    });
  });
  document.querySelectorAll('[data-preset]').forEach((el) => {
    el.addEventListener('click', () => {
      world.preset(el.dataset.preset);
      syncUI();
      announce(`${el.dataset.preset} loaded. ${world.bodies.length} parts.`);
    });
  });
  document.querySelectorAll('[data-action]').forEach((el) => {
    el.addEventListener('click', () => {
      const action = el.dataset.action;
      if (action === 'pause') {
        world.paused = !world.paused;
        announce(world.paused ? 'Paused.' : 'Running.');
      } else if (action === 'gravity') {
        world.cycleGravity();
        announce(`Gravity ${GRAVITY_LEVELS[world.gravityIndex].short}.`);
      } else if (action === 'clear') {
        world.clear();
        announce('Sandbox cleared.');
      } else if (action === 'boom') {
        world.boom(640, 430);
        announce('Boom.');
      }
      syncUI();
    });
  });
}

function runShot(name) {
  const scene = stageShot(name, world);
  if (scene.tool) world.setTool(scene.tool);
  syncUI();
  renderer.resize();

  // The first paint is synchronous: a headless capture never waits on an animation frame.
  renderer.draw(world, scene);
  let painted = 0;
  function paint() {
    renderer.draw(world, scene);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  wireToolbar();
  const input = createInput(canvas, world, renderer, {
    onChange: syncUI,
    announce,
    reset: () => world.preset('tower'),
  });
  syncUI();

  let accumulator = 0;
  let last = performance.now();
  const MAX_FRAME = 0.2;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    if (!world.paused) {
      accumulator += dt;
      let steps = 0;
      while (accumulator >= STEP && steps < 5) {
        world.step(STEP);
        accumulator -= STEP;
        steps += 1;
      }
      if (steps === 5) accumulator = 0;
    } else {
      accumulator = 0;
    }
    const p = input.pointer;
    const scene = {
      pointer: p.inside ? { x: p.x, y: p.y } : null,
      part: PART_BY_ID[world.tool],
      hover: input.hover,
    };
    renderer.draw(world, scene);
  }
  requestAnimationFrame(frame);

  window.addEventListener('resize', () => {
    renderer.resize();
  });
}

if (shot) {
  runShot(shot);
} else {
  world.preset('tower');
  runGame();
}
