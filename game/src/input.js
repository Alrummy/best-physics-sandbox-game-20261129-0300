// Pointer and keyboard handling. Picking a part and spawning, dragging and throwing a body,
// right-click/X delete, Space pause, G gravity, C clear, B boom. Touch uses pointer events.

import { CEIL_Y, GROUND_Y, PART_BY_ID, VIEW } from './config.js';

export function createInput(canvas, world, view, hooks = {}) {
  const state = {
    pointer: { x: VIEW.width / 2, y: 360, inside: false },
    drag: null,
    hover: null,
  };
  let history = [];

  function announce(message) {
    if (hooks.announce) hooks.announce(message);
  }

  function pointOf(event) {
    return view.toWorld(event.clientX, event.clientY);
  }

  function inField(p) {
    return p.x > 0 && p.x < VIEW.width && p.y > CEIL_Y + 4 && p.y < GROUND_Y + 24;
  }

  function refreshHover(p) {
    if (!p) {
      state.hover = null;
      return;
    }
    const hit = world.findAt(p.x, p.y);
    state.hover = hit ? hit.id : null;
    canvas.style.cursor = hit ? 'grab' : 'crosshair';
  }

  function spawnAt(p) {
    if (!inField(p)) return;
    const body = world.spawn(world.tool, p.x, p.y);
    if (body) {
      body.vy = -20;
      body.sleepTimer = 0;
      if (hooks.onChange) hooks.onChange();
      announce(`Dropped a ${body.label.toLowerCase()}. ${world.bodies.length} parts.`);
    }
  }

  function startDrag(body, p) {
    if (!body || body.fixed) return;
    history = [{ x: p.x, y: p.y, t: performance.now() }];
    state.drag = {
      body,
      ox: p.x - body.x,
      oy: p.y - body.y,
      invMass: body.wakeInvMass,
      invInertia: body.wakeInvInertia,
    };
    if (body.sleeping) world.wake(body);
    body.invMass = 0;
    body.invInertia = 0;
    body.vx = 0;
    body.vy = 0;
    body.av = 0;
    body.held = true;
    canvas.style.cursor = 'grabbing';
    announce(`Holding the ${body.label.toLowerCase()}. Drag to move, release to throw.`);
  }

  function endDrag() {
    const drag = state.drag;
    if (!drag) return;
    const body = drag.body;
    body.invMass = drag.invMass;
    body.invInertia = drag.invInertia;
    body.held = false;
    state.drag = null;
    const now = performance.now();
    const recent = history.filter((h) => now - h.t < 110);
    if (recent.length >= 2) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      const dt = Math.max(0.016, (b.t - a.t) / 1000);
      let vx = (b.x - a.x) / dt;
      let vy = (b.y - a.y) / dt;
      const speed = Math.hypot(vx, vy);
      const cap = 1500;
      if (speed > cap) {
        vx = (vx / speed) * cap;
        vy = (vy / speed) * cap;
      }
      body.vx = vx;
      body.vy = vy;
      body.av += Math.max(-6, Math.min(6, vx * 0.004));
    }
    canvas.style.cursor = 'grab';
    announce(`Released the ${body.label.toLowerCase()}.`);
  }

  function deleteAt(p) {
    const hit = world.findAt(p.x, p.y);
    if (hit) {
      world.remove(hit);
      state.hover = null;
      if (hooks.onChange) hooks.onChange();
      announce(`Deleted a ${hit.label.toLowerCase()}. ${world.bodies.length} parts.`);
    }
  }

  function onPointerMove(event) {
    const p = pointOf(event);
    state.pointer.x = p.x;
    state.pointer.y = p.y;
    state.pointer.inside = true;
    if (state.drag) {
      const body = state.drag.body;
      body.x = Math.max(24, Math.min(VIEW.width - 24, p.x - state.drag.ox));
      body.y = Math.max(CEIL_Y + 14, Math.min(GROUND_Y - 8, p.y - state.drag.oy));
      body.sleepTimer = 0;
      history.push({ x: p.x, y: p.y, t: performance.now() });
      if (history.length > 24) history.shift();
    } else {
      refreshHover(p);
    }
  }

  function onPointerDown(event) {
    const p = pointOf(event);
    state.pointer.x = p.x;
    state.pointer.y = p.y;
    state.pointer.inside = true;
    if (event.button === 2) {
      event.preventDefault();
      deleteAt(p);
      return;
    }
    if (event.button !== 0) return;
    event.preventDefault();
    const hit = world.findAt(p.x, p.y);
    if (hit && !hit.fixed) {
      startDrag(hit, p);
      if (canvas.setPointerCapture) {
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // A stale pointer id: the drag still works through the window listener.
        }
      }
    } else if (!hit) {
      spawnAt(p);
    }
  }

  function onPointerUp(event) {
    if (state.drag) endDrag();
    if (event.button === 0) refreshHover(pointOf(event));
  }

  function onKey(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const part = Object.values(PART_BY_ID).find((p) => p.key === key);
    if (part) {
      world.setTool(part.id);
      if (hooks.onChange) hooks.onChange();
      announce(`${part.label} selected.`);
      event.preventDefault();
      return;
    }
    if (key === ' ') {
      event.preventDefault();
      world.paused = !world.paused;
      if (hooks.onChange) hooks.onChange();
      announce(world.paused ? 'Paused.' : 'Running.');
    } else if (key === 'g') {
      world.cycleGravity();
      if (hooks.onChange) hooks.onChange();
      announce(`Gravity ${world.gravityIndex === 3 ? 'off' : ['low', 'normal', 'high'][world.gravityIndex]}.`);
    } else if (key === 'c') {
      world.clear();
      if (hooks.onChange) hooks.onChange();
      announce('Sandbox cleared.');
    } else if (key === 'b') {
      const p = inField(state.pointer) ? state.pointer : { x: VIEW.width / 2, y: 400 };
      world.boom(p.x, p.y);
      announce('Boom.');
    } else if (key === 'x') {
      deleteAt(state.pointer);
    } else if (key === 'r') {
      if (hooks.reset) hooks.reset();
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKey);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.style.cursor = 'crosshair';

  return {
    state,
    get hover() {
      return state.hover;
    },
    get pointer() {
      return state.pointer;
    },
  };
}
