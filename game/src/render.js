// Canvas painting: a deep-blue workshop, a gridded floor, shaded parts with outlines and
// tags, a ghost of the part under the cursor, and the HUD. All drawing is in the 1280x720
// logical space; the canvas is scaled to fit the window with letterboxing.

import { CEIL_Y, FONT, GRAVITY_LEVELS, GROUND_Y, MONO, PALETTE, PART_BY_ID, VIEW, WALL } from './config.js';

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)];
}

function shade(hex, amt) {
  const [r, g, b] = hexToRgb(hex);
  const f = (v) => clamp(Math.round(v + 255 * amt), 0, 255);
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}

function alpha(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function roundRect(ctx, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(-w / 2 + rr, -h / 2);
  ctx.lineTo(w / 2 - rr, -h / 2);
  ctx.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + rr);
  ctx.lineTo(w / 2, h / 2 - rr);
  ctx.quadraticCurveTo(w / 2, h / 2, w / 2 - rr, h / 2);
  ctx.lineTo(-w / 2 + rr, h / 2);
  ctx.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - rr);
  ctx.lineTo(-w / 2, -h / 2 + rr);
  ctx.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + rr, -h / 2);
  ctx.closePath();
}

function pill(ctx, x, y, w, h, fill, stroke) {
  ctx.beginPath();
  const r = h / 2;
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const view = { scale: 1, ox: 0, oy: 0, dpr: 1, cssW: VIEW.width, cssH: VIEW.height };
  let motes = [];

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const scale = Math.min(w / VIEW.width, h / VIEW.height);
    view.scale = scale;
    view.ox = (w - VIEW.width * scale) / 2;
    view.oy = (h - VIEW.height * scale) / 2;
    view.dpr = dpr;
    view.cssW = w;
    view.cssH = h;
    motes = Array.from({ length: 34 }, (_, i) => ({
      x: ((i * 197) % 1280) + (i % 3) * 7,
      y: 110 + ((i * 149) % 540),
      r: 0.7 + (i % 4) * 0.4,
      p: (i * 1.7) % 6.28,
    }));
  }

  function toWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - view.ox) / view.scale,
      y: (clientY - rect.top - view.oy) / view.scale,
    };
  }

  function drawSky(time) {
    const g = ctx.createLinearGradient(0, 0, 0, VIEW.height);
    g.addColorStop(0, '#070e19');
    g.addColorStop(0.42, '#0e1e33');
    g.addColorStop(0.72, '#17314b');
    g.addColorStop(1, '#0a1523');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    const glow = ctx.createRadialGradient(640, 340, 40, 640, 340, 620);
    glow.addColorStop(0, 'rgba(90, 140, 190, 0.16)');
    glow.addColorStop(0.55, 'rgba(60, 110, 160, 0.05)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    // Blueprint grid behind the sandbox.
    ctx.strokeStyle = 'rgba(150, 190, 230, 0.055)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 80; x < VIEW.width; x += 80) {
      ctx.moveTo(x + 0.5, CEIL_Y);
      ctx.lineTo(x + 0.5, GROUND_Y);
    }
    for (let y = CEIL_Y + 40; y < GROUND_Y; y += 80) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(VIEW.width, y + 0.5);
    }
    ctx.stroke();

    // Faint arcs, like drafting marks.
    ctx.strokeStyle = 'rgba(160, 200, 240, 0.07)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(1080, 280, 150 + i * 66, Math.PI * 0.9, Math.PI * 1.75);
      ctx.stroke();
    }

    // Drifting dust motes.
    for (const m of motes) {
      const y = m.y + Math.sin(time * 0.35 + m.p) * 7;
      const a = 0.1 + 0.08 * (0.5 + 0.5 * Math.sin(time * 0.8 + m.p));
      ctx.fillStyle = `rgba(200, 225, 255, ${a})`;
      ctx.beginPath();
      ctx.arc(m.x, y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawGround() {
    const g = ctx.createLinearGradient(0, GROUND_Y, 0, VIEW.height);
    g.addColorStop(0, '#122234');
    g.addColorStop(0.45, '#0b1725');
    g.addColorStop(1, '#071019');
    ctx.fillStyle = g;
    ctx.fillRect(0, GROUND_Y, VIEW.width, VIEW.height - GROUND_Y);

    ctx.strokeStyle = 'rgba(120, 170, 210, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= VIEW.width; x += 64) {
      ctx.moveTo(x + 0.5, GROUND_Y);
      ctx.lineTo(x + (x - 640) * 0.06, VIEW.height);
    }
    for (let i = 0; i < 4; i++) {
      const y = GROUND_Y + 12 + i * i * 8;
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(VIEW.width, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 196, 107, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y - 1);
    ctx.lineTo(VIEW.width, GROUND_Y - 1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 196, 107, 0.2)';
    ctx.lineWidth = 1;
    ctx.setLineDash([10, 14]);
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y + 7.5);
    ctx.lineTo(VIEW.width, GROUND_Y + 7.5);
    ctx.stroke();
    ctx.setLineDash([]);

    // Wall posts.
    for (const x of [WALL, VIEW.width - WALL]) {
      ctx.fillStyle = 'rgba(120, 160, 200, 0.22)';
      ctx.fillRect(x - 2, CEIL_Y, 4, GROUND_Y - CEIL_Y);
    }
    ctx.fillStyle = 'rgba(160, 200, 240, 0.18)';
    ctx.fillRect(0, CEIL_Y - 2, VIEW.width, 2);
  }

  function drawShadow(body) {
    const cy = body.shape === 'circle' ? body.y + body.r : body.y + Math.abs(body.h) / 2;
    const height = GROUND_Y - cy;
    if (height < -30 || height > 900) return;
    const fade = clamp(1 - height / 620, 0.08, 0.34);
    const rx = body.shape === 'circle' ? body.r * 1.25 : Math.max(18, Math.abs(body.w) * 0.55);
    ctx.save();
    ctx.translate(body.x, GROUND_Y + 5);
    ctx.scale(1, 0.16);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(0, 0, 0, ${fade})`);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function bodyLabel(body, w, h) {
    if (!body.tag) return;
    const min = body.shape === 'circle' ? body.r * 2 : Math.min(Math.abs(w), Math.abs(h));
    if (min < 34) return;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = body.edge;
    ctx.font = `700 ${Math.min(9, Math.max(7, w / 12))}px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(body.tag, 0, 0, Math.abs(w) - 10);
    ctx.restore();
  }

  function drawBoxBody(body, opts = {}) {
    const w = body.w;
    const h = body.h;
    const r = Math.min(8, Math.abs(h) * 0.18);
    roundRect(ctx, w, h, r);
    const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    g.addColorStop(0, body.light);
    g.addColorStop(0.45, body.fill);
    g.addColorStop(1, body.deep);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = body.edge;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + r + 2, -h / 2 + 3.5);
    ctx.lineTo(w / 2 - r - 2, -h / 2 + 3.5);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (body.type === 'heavy') {
      ctx.fillStyle = alpha(body.edge, 0.55);
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(sx * (w / 2 - 8), sy * (h / 2 - 8), 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.strokeStyle = alpha(body.edge, 0.28);
      ctx.lineWidth = 1;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 10, i * 9);
        ctx.lineTo(-w / 2 + 10 + 14, i * 9);
        ctx.stroke();
      }
    }
    if (body.type === 'plank') {
      ctx.fillStyle = alpha(body.edge, 0.5);
      for (const sx of [-w / 2 + 9, w / 2 - 9]) {
        ctx.beginPath();
        ctx.arc(sx, 0, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    bodyLabel(body, w, h);
  }

  function drawPolyBody(body) {
    if (body.variant === 'cart') {
      drawCart(body);
      return;
    }
    if (body.form === 'wedge') {
      const verts = body.verts;
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
      ctx.closePath();
      const g = ctx.createLinearGradient(-body.w / 2, -body.h / 2, body.w / 2, body.h / 2);
      g.addColorStop(0, body.light);
      g.addColorStop(0.5, body.fill);
      g.addColorStop(1, body.deep);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = body.edge;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      // Tread strips across the slope face.
      ctx.strokeStyle = alpha(body.edge, 0.45);
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 1; i <= 4; i++) {
        const t = i / 5;
        const x1 = verts[0].x + (verts[2].x - verts[0].x) * t;
        const y1 = verts[0].y + (verts[2].y - verts[0].y) * t;
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1, y1 + 10);
      }
      ctx.stroke();
      if (body.fixed) {
        ctx.fillStyle = alpha('#ffffff', 0.35);
        for (const v of verts) {
          ctx.beginPath();
          ctx.arc(v.x * 0.82, v.y * 0.82, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      return;
    }
    drawBoxBody(body);
  }

  function drawWheel(cx, cy, r, spin, body, compact = false) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spin);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    const tire = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.15, 0, 0, r);
    tire.addColorStop(0, '#5a6b80');
    tire.addColorStop(1, '#1a2432');
    ctx.fillStyle = tire;
    ctx.fill();
    ctx.strokeStyle = '#0c131d';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
      ctx.lineTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = '#c9d6e6';
    ctx.fill();
    ctx.strokeStyle = '#57677c';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.1, 0, Math.PI * 2);
    ctx.fillStyle = '#2c3a4c';
    ctx.fill();
    ctx.restore();
  }

  function drawCart(body) {
    const spin = body.x / 26;
    drawWheel(-58, 22, 28, spin, body);
    drawWheel(58, 22, 28, spin, body);

    // Chassis.
    roundRect(ctx, 184, 40, 8);
    const g = ctx.createLinearGradient(0, -20, 0, 20);
    g.addColorStop(0, body.light);
    g.addColorStop(0.5, body.fill);
    g.addColorStop(1, body.deep);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = body.edge;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Axle bar under the chassis.
    ctx.fillStyle = alpha(body.edge, 0.8);
    ctx.fillRect(-64, 14, 128, 7);

    // Cargo plank on top.
    const deck = ctx.createLinearGradient(-66, 0, 66, 0);
    deck.addColorStop(0, '#ffe0a6');
    deck.addColorStop(0.5, '#f2ab55');
    deck.addColorStop(1, '#c07a2e');
    ctx.save();
    ctx.translate(0, -58);
    roundRect(ctx, 132, 14, 4);
    ctx.fillStyle = deck;
    ctx.fill();
    ctx.strokeStyle = '#8a531c';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = 'rgba(138,83,28,0.65)';
    for (const sx of [-56, 56]) {
      ctx.beginPath();
      ctx.arc(sx, 0, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Headlamp and bumper.
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath();
    ctx.arc(84, -8, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = alpha('#0b121c', 0.8);
    ctx.fillRect(86, 6, 10, 10);
    ctx.fillStyle = alpha('#0b121c', 0.8);
    ctx.fillRect(-96, 6, 10, 10);

    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = body.edge;
    ctx.font = `700 9px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('CART', 0, -34);
    ctx.restore();
  }

  function drawBallBody(body) {
    if (body.variant === 'wheel') {
      drawWheel(0, 0, body.r, body.angle, body);
      return;
    }
    if (body.type === 'balloon') {
      ctx.beginPath();
      ctx.moveTo(-6, body.r - 2);
      ctx.lineTo(0, body.r + 9);
      ctx.lineTo(6, body.r - 2);
      ctx.closePath();
      ctx.fillStyle = body.deep;
      ctx.fill();
    }
    const g = ctx.createRadialGradient(-body.r * 0.35, -body.r * 0.4, body.r * 0.12, 0, 0, body.r);
    g.addColorStop(0, body.light);
    g.addColorStop(0.55, body.fill);
    g.addColorStop(1, body.deep);
    ctx.beginPath();
    ctx.arc(0, 0, body.r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = body.edge;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.save();
    ctx.rotate(body.angle);
    ctx.fillStyle = alpha(body.edge, 0.4);
    ctx.beginPath();
    ctx.ellipse(body.r * 0.42, 0, body.r * 0.2, body.r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-body.r * 0.1, -body.r * 0.08, body.r * 0.62, Math.PI * 1.05, Math.PI * 1.55);
    ctx.stroke();
  }

  function drawBalloonString(body, time) {
    const sway = Math.sin(time * 1.4 + body.id) * 5;
    ctx.save();
    ctx.strokeStyle = 'rgba(230, 240, 255, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(body.x, body.y + body.r + 6);
    ctx.bezierCurveTo(body.x + sway, body.y + body.r + 22, body.x - sway, body.y + body.r + 34, body.x + sway * 0.6, body.y + body.r + 48);
    ctx.stroke();
    ctx.restore();
  }

  function drawBody(body, scene, time) {
    if (body.type === 'balloon' && body.shape === 'circle') drawBalloonString(body, time);
    ctx.save();
    ctx.translate(body.x, body.y);
    ctx.rotate(body.angle);
    if (body.shape === 'circle') drawBallBody(body);
    else drawPolyBody(body);
    ctx.restore();

    if (scene.hover === body.id) {
      ctx.save();
      ctx.translate(body.x, body.y);
      ctx.rotate(body.angle);
      const pad = 5;
      if (body.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, body.r + pad, 0, Math.PI * 2);
      } else {
        roundRect(ctx, Math.abs(body.w) + pad * 2, Math.abs(body.h) + pad * 2, 9);
      }
      ctx.strokeStyle = 'rgba(255, 214, 140, 0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawGhost(part, x, y) {
    if (!part) return;
    const bob = Math.sin(performance.now() * 0.004) * 2;
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = alpha(part.fill, 0.28);
    ctx.strokeStyle = '#ffd79a';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    if (part.form === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, part.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (part.form === 'wedge') {
      ctx.beginPath();
      ctx.moveTo(-part.w / 3, -part.h * 0.66);
      ctx.lineTo(-part.w / 3, part.h * 0.33);
      ctx.lineTo((part.w * 2) / 3, part.h * 0.33);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      roundRect(ctx, part.w, part.h, 7);
      ctx.fill();
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = 'rgba(255, 215, 154, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -part.h / 2 - 18);
    ctx.lineTo(0, -part.h / 2 - 7);
    ctx.moveTo(0, part.h / 2 + 7);
    ctx.lineTo(0, part.h / 2 + 18);
    ctx.stroke();
    ctx.restore();

    const label = `DROP ${part.label.toUpperCase()}`;
    ctx.save();
    ctx.font = `600 10px ${MONO}`;
    const tw = ctx.measureText(label).width;
    const yy = y - (part.form === 'circle' ? part.r : part.h / 2) - 38;
    pill(ctx, x - tw / 2 - 9, yy, tw + 18, 20, 'rgba(8, 14, 24, 0.86)', 'rgba(255, 214, 140, 0.4)');
    ctx.fillStyle = '#ffd79a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, yy + 10.5);
    ctx.restore();
  }

  function drawParticles(world) {
    for (const p of world.particles) {
      const a = clamp(p.life / 0.7, 0, 1);
      if (p.ring) {
        ctx.strokeStyle = alpha(p.color, a * 0.5);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, (1 - a) * 60 + 8, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = alpha(p.color, a);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + a * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawHud(world, scene) {
    const top = CEIL_Y + 10;
    const level = GRAVITY_LEVELS[world.gravityIndex] ?? GRAVITY_LEVELS[1];

    // Scene note, top left.
    const tool = PART_BY_ID[world.tool] ?? PART_BY_ID.box;
    ctx.save();
    ctx.textBaseline = 'middle';
    pill(ctx, 22, top, 176, 34, 'rgba(8, 14, 24, 0.72)', 'rgba(255,255,255,0.09)');
    ctx.fillStyle = tool.fill;
    ctx.beginPath();
    ctx.arc(42, top + 17, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = alpha(tool.edge, 0.9);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(200, 216, 236, 0.62)';
    ctx.font = `600 8.5px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('TOOL', 58, top + 11);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 12px ${FONT}`;
    ctx.fillText(tool.label.toUpperCase(), 58, top + 23);
    ctx.fillStyle = 'rgba(200, 216, 236, 0.5)';
    ctx.font = `600 9px ${MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(tool.key, 186, top + 23);

    if (world.presetName) {
      const label = `SCENE / ${world.presetName.toUpperCase()}`;
      ctx.font = `600 9px ${MONO}`;
      const tw = ctx.measureText(label).width;
      pill(ctx, 22, top + 42, tw + 22, 22, 'rgba(8, 14, 24, 0.55)', 'rgba(255,255,255,0.07)');
      ctx.fillStyle = 'rgba(180, 205, 230, 0.68)';
      ctx.textAlign = 'left';
      ctx.fillText(label, 33, top + 53);
    }

    // Status chips, top right.
    const chips = [
      ['BODIES', String(world.bodies.length).padStart(2, '0')],
      ['GRAVITY', level.short],
      ['STATE', world.paused ? 'PAUSED' : 'RUNNING'],
    ];
    let x = VIEW.width - 22;
    for (let i = chips.length - 1; i >= 0; i--) {
      const [label, value] = chips[i];
      ctx.font = `700 12px ${FONT}`;
      const vw = ctx.measureText(value).width;
      const w = Math.max(76, vw + 44);
      x -= w;
      const isState = i === 2;
      const color = isState ? (world.paused ? '#ffc46b' : PALETTE.good) : PALETTE.ink;
      pill(ctx, x, top, w, 34, 'rgba(8, 14, 24, 0.72)', 'rgba(255,255,255,0.09)');
      ctx.fillStyle = 'rgba(180, 205, 230, 0.58)';
      ctx.font = `600 8.5px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(label, x + 13, top + 11);
      ctx.fillStyle = color;
      ctx.font = `700 13px ${FONT}`;
      ctx.fillText(value, x + 13, top + 23);
      x -= 8;
    }

    // Controls line.
    const help = '1–6 PART   ·   CLICK DROP   ·   DRAG THROW   ·   RIGHT-CLICK DELETE   ·   SPACE PAUSE   ·   G GRAVITY   ·   C CLEAR   ·   B BOOM';
    ctx.font = `600 9.5px ${MONO}`;
    const hw = ctx.measureText(help).width;
    pill(ctx, (VIEW.width - hw) / 2 - 18, VIEW.height - 44, hw + 36, 26, 'rgba(6, 11, 19, 0.72)', 'rgba(255,255,255,0.07)');
    ctx.fillStyle = 'rgba(176, 200, 224, 0.72)';
    ctx.textAlign = 'center';
    ctx.fillText(help, VIEW.width / 2, VIEW.height - 30);

    ctx.font = `600 8.5px ${MONO}`;
    ctx.fillStyle = 'rgba(176, 200, 224, 0.32)';
    ctx.textAlign = 'right';
    ctx.fillText('TUMBLEWORKS / 60 HZ SANDBOX', VIEW.width - 22, VIEW.height - 30);
    ctx.restore();

    if (world.paused) {
      ctx.save();
      ctx.fillStyle = 'rgba(4, 9, 16, 0.45)';
      ctx.fillRect(0, CEIL_Y, VIEW.width, GROUND_Y - CEIL_Y);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(235, 244, 255, 0.92)';
      ctx.font = `800 52px ${FONT}`;
      ctx.fillText('PAUSED', VIEW.width / 2, VIEW.height / 2 - 6);
      ctx.fillStyle = 'rgba(200, 220, 240, 0.55)';
      ctx.font = `600 11px ${MONO}`;
      ctx.fillText('SPACE TO RESUME', VIEW.width / 2, VIEW.height / 2 + 26);
      ctx.restore();
    }
  }

  function draw(world, scene = {}) {
    const dpr = view.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#060b12';
    ctx.fillRect(0, 0, view.cssW, view.cssH);
    ctx.save();
    ctx.translate(view.ox, view.oy);
    ctx.scale(view.scale, view.scale);
    ctx.beginPath();
    ctx.rect(0, 0, VIEW.width, VIEW.height);
    ctx.clip();

    drawSky(world.time);
    drawGround();

    for (const body of world.bodies) drawShadow(body);
    const sorted = world.bodies.slice().sort((a, b) => (a.sleeping ? 0 : 1) - (b.sleeping ? 0 : 1));
    for (const body of sorted) drawBody(body, scene, world.time);
    drawParticles(world);

    if (scene.pointer && scene.part && scene.pointer.y > CEIL_Y + 20) {
      drawGhost(scene.part, scene.pointer.x, scene.pointer.y);
    }

    drawHud(world, scene);
    ctx.restore();
  }

  resize();
  return { draw, resize, toWorld, view };
}
