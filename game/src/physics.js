// The rigid-body layer: convex polygons (crates, planks, wedges) and circles (balls,
// balloons, wheels), advanced with sequential impulses. Each world step is split into two
// substeps for stability; contacts get normal + friction impulses, then a positional pass
// pushes overlaps apart so stacks settle instead of sinking. Two short distance joints
// (plus an axle) turn the cart's wheels and chassis into one vehicle.

import { GRAVITY, GROUND_Y, CEIL_Y, WALL, VIEW } from './config.js';

const EPS = 1e-6;
const SUBSTEPS = 2;
const VELOCITY_ITERATIONS = 80;
const POSITION_ITERATIONS = 22;
const SLOP = 0.18;
const MAX_SPEED = 3400;

// ---------------------------------------------------------------- body construction

export function polygonArea(verts) {
  let area2 = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area2) * 0.5;
}

function polygonCentroid(verts) {
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const cross = a.x * b.y - b.x * a.y;
    area2 += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area2) < EPS) return { x: 0, y: 0 };
  return { x: cx / (3 * area2), y: cy / (3 * area2) };
}

function polygonInertia(verts, density) {
  let sum = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const cross = a.x * b.y - b.x * a.y;
    sum += Math.abs(cross) * (a.x * a.x + a.x * b.x + b.x * b.x + a.y * a.y + a.y * b.y + b.y * b.y);
  }
  return (density * sum) / 12;
}

function partVerts(part, w, h) {
  if (part.form === 'wedge') {
    return [
      { x: -w / 2, y: -h / 2 },
      { x: -w / 2, y: h / 2 },
      { x: w / 2, y: h / 2 },
    ];
  }
  return [
    { x: -w / 2, y: -h / 2 },
    { x: w / 2, y: -h / 2 },
    { x: w / 2, y: h / 2 },
    { x: -w / 2, y: h / 2 },
  ];
}

export function createBody(id, part, x, y, opts = {}) {
  const shape = part.form === 'circle' ? 'circle' : 'poly';
  const body = {
    id,
    type: part.id,
    tag: opts.tag ?? part.tag,
    label: opts.label ?? part.label,
    shape,
    form: part.form,
    x,
    y,
    angle: opts.angle ?? 0,
    vx: opts.vx ?? 0,
    vy: opts.vy ?? 0,
    av: opts.av ?? 0,
    fixed: Boolean(opts.fixed),
    held: false,
    group: opts.group ?? null,
    variant: opts.variant ?? null,
    fill: opts.fill ?? part.fill,
    edge: opts.edge ?? part.edge,
    light: opts.light ?? part.light,
    deep: opts.deep ?? part.deep,
    friction: opts.friction ?? part.friction,
    restitution: opts.restitution ?? part.restitution,
    lift: opts.lift ?? part.lift ?? 0,
    density: opts.density ?? part.density,
    mass: 0,
    invMass: 0,
    inertia: 0,
    invInertia: 0,
    radius: 0,
    contacts: 0,
    still: 0,
    sleeping: false,
    sleepTimer: 0,
    wakeInvMass: 0,
    wakeInvInertia: 0,
  };

  if (shape === 'circle') {
    body.r = opts.r ?? part.r;
    body.w = body.r * 2;
    body.h = body.r * 2;
    body.area = Math.PI * body.r * body.r;
    body.radius = body.r;
    body.verts = null;
  } else {
    body.w = opts.w ?? part.w;
    body.h = opts.h ?? part.h;
    let verts = partVerts(part, body.w, body.h);
    const centroid = polygonCentroid(verts);
    verts = verts.map((v) => ({ x: v.x - centroid.x, y: v.y - centroid.y }));
    body.verts = verts;
    body.offset = { x: centroid.x, y: centroid.y };
    body.area = polygonArea(verts);
    body.radius = Math.max(...verts.map((v) => Math.hypot(v.x, v.y)));
  }

  body.mass = body.area * body.density;
  if (body.fixed) {
    body.mass = Infinity;
    body.invMass = 0;
    body.inertia = Infinity;
    body.invInertia = 0;
  } else {
    body.invMass = 1 / body.mass;
    body.inertia = shape === 'circle'
      ? 0.5 * body.mass * body.r * body.r
      : polygonInertia(body.verts, body.density);
    body.invInertia = body.inertia > EPS ? 1 / body.inertia : 0;
  }
  body.wakeInvMass = body.invMass;
  body.wakeInvInertia = body.invInertia;
  return body;
}

export function bodyVerts(body) {
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  return body.verts.map((v) => ({
    x: body.x + v.x * c - v.y * s,
    y: body.y + v.x * s + v.y * c,
  }));
}

export function bodyAnchor(body, local) {
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  return {
    x: body.x + local.x * c - local.y * s,
    y: body.y + local.x * s + local.y * c,
  };
}

// ---------------------------------------------------------------- geometry helpers

function edgeNormals(verts) {
  const cx = verts.reduce((sum, v) => sum + v.x, 0) / verts.length;
  const cy = verts.reduce((sum, v) => sum + v.y, 0) / verts.length;
  return verts.map((a, i) => {
    const b = verts[(i + 1) % verts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = dy / len;
    let ny = -dx / len;
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    if (nx * (mx - cx) + ny * (my - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }
    return { x: nx, y: ny };
  });
}

function project(verts, axis) {
  let min = Infinity;
  let max = -Infinity;
  for (const v of verts) {
    const d = v.x * axis.x + v.y * axis.y;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return { min, max };
}

function closestOnSegment(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 < EPS) return { x: a.x, y: a.y };
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  return { x: a.x + abx * t, y: a.y + aby * t };
}

function clipSegment(a, b, nx, ny, offset) {
  // Keep the part of segment a-b where nx*x + ny*y <= offset.
  const da = nx * a.x + ny * a.y - offset;
  const db = nx * b.x + ny * b.y - offset;
  const out = [];
  if (da <= 0) out.push(a);
  if (db <= 0) out.push(b);
  if (da * db < 0) {
    const t = da / (da - db);
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

// ---------------------------------------------------------------- collision detection

function collideCircleCircle(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const rsum = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rsum * rsum) return null;
  const dist = Math.sqrt(d2);
  const nx = dist > EPS ? dx / dist : 1;
  const ny = dist > EPS ? dy / dist : 0;
  const pen = rsum - dist;
  return {
    nx,
    ny,
    pen,
    points: [{ x: a.x + nx * (a.r - pen * 0.5), y: a.y + ny * (a.r - pen * 0.5) }],
  };
}

// Normal returned points from the polygon toward the circle centre.
function circlePolyNormal(circle, poly) {
  const verts = bodyVerts(poly);
  const normals = edgeNormals(verts);
  let bestDist = Infinity;
  let bestPoint = null;
  let bestIndex = 0;
  for (let i = 0; i < verts.length; i++) {
    const p = closestOnSegment(circle, verts[i], verts[(i + 1) % verts.length]);
    const d2 = (p.x - circle.x) ** 2 + (p.y - circle.y) ** 2;
    if (d2 < bestDist) {
      bestDist = d2;
      bestPoint = p;
      bestIndex = i;
    }
  }
  const dist = Math.sqrt(bestDist);
  let inside = true;
  for (let i = 0; i < verts.length; i++) {
    if (normals[i].x * (circle.x - verts[i].x) + normals[i].y * (circle.y - verts[i].y) > 0) {
      inside = false;
      break;
    }
  }
  if (!inside) {
    if (dist >= circle.r) return null;
    const nx = dist > EPS ? (circle.x - bestPoint.x) / dist : normals[bestIndex].x;
    const ny = dist > EPS ? (circle.y - bestPoint.y) / dist : normals[bestIndex].y;
    return { nx, ny, pen: circle.r - dist, point: bestPoint };
  }
  const n = normals[bestIndex];
  return { nx: n.x, ny: n.y, pen: circle.r + dist, point: bestPoint };
}

function collideCirclePoly(circle, poly, circleIsA) {
  const hit = circlePolyNormal(circle, poly);
  if (!hit) return null;
  const nx = circleIsA ? hit.nx : -hit.nx;
  const ny = circleIsA ? hit.ny : -hit.ny;
  return { nx, ny, pen: hit.pen, points: [hit.point] };
}

function findIncidentEdge(verts, normals, refNormal) {
  let best = 0;
  let bestDot = Infinity;
  for (let i = 0; i < normals.length; i++) {
    const d = normals[i].x * refNormal.x + normals[i].y * refNormal.y;
    if (d < bestDot) {
      bestDot = d;
      best = i;
    }
  }
  return { a: verts[best], b: verts[(best + 1) % verts.length] };
}

function collidePolyPoly(a, b) {
  const va = bodyVerts(a);
  const vb = bodyVerts(b);
  const na = edgeNormals(va);
  const nb = edgeNormals(vb);

  let best = null;
  const test = (verts, normals, owner, other) => {
    for (let i = 0; i < normals.length; i++) {
      const axis = normals[i];
      const pa = project(verts, axis);
      const pb = project(other, axis);
      const overlap = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
      if (overlap <= 0) return false;
      if (!best || overlap < best.overlap) {
        best = { overlap, axis, owner, edge: i };
      }
    }
    return true;
  };
  if (!test(va, na, 'a', vb)) return null;
  if (!test(vb, nb, 'b', va)) return null;

  const refVerts = best.owner === 'a' ? va : vb;
  const refNormals = best.owner === 'a' ? na : nb;
  const incVerts = best.owner === 'a' ? vb : va;
  const incNormals = best.owner === 'a' ? nb : na;
  const refCenter = best.owner === 'a' ? a : b;
  const incCenter = best.owner === 'a' ? b : a;

  let refNormal = refNormals[best.edge];
  if (refNormal.x * (incCenter.x - refCenter.x) + refNormal.y * (incCenter.y - refCenter.y) < 0) {
    refNormal = { x: -refNormal.x, y: -refNormal.y };
  }
  const contactNx = best.owner === 'a' ? refNormal.x : -refNormal.x;
  const contactNy = best.owner === 'a' ? refNormal.y : -refNormal.y;

  const refA = refVerts[best.edge];
  const refB = refVerts[(best.edge + 1) % refVerts.length];
  const sx = refB.x - refA.x;
  const sy = refB.y - refA.y;
  const slen = Math.hypot(sx, sy) || 1;
  const side = { x: sx / slen, y: sy / slen };

  const inc = findIncidentEdge(incVerts, incNormals, refNormal);
  let clipped = clipSegment(inc.a, inc.b, -side.x, -side.y, -(side.x * refA.x + side.y * refA.y));
  if (clipped.length > 0) {
    clipped = clipSegment(clipped[0], clipped[1] ?? clipped[0], side.x, side.y, side.x * refB.x + side.y * refB.y);
  }

  const points = [];
  for (const p of clipped) {
    const sep = refNormal.x * (p.x - refA.x) + refNormal.y * (p.y - refA.y);
    if (sep <= 0.6) {
      points.push({
        x: p.x - refNormal.x * sep * 0.5,
        y: p.y - refNormal.y * sep * 0.5,
        pen: Math.max(0, -sep),
      });
    }
  }
  if (points.length === 0) {
    let deepest = incVerts[0];
    let depth = Infinity;
    for (const v of incVerts) {
      const sep = refNormal.x * (v.x - refA.x) + refNormal.y * (v.y - refA.y);
      if (sep < depth) {
        depth = sep;
        deepest = v;
      }
    }
    points.push({ x: deepest.x, y: deepest.y, pen: Math.max(best.overlap, -depth) });
  }
  return { nx: contactNx, ny: contactNy, pen: best.overlap, points: points.slice(0, 2) };
}

export function collide(a, b) {
  if (a.shape === 'circle' && b.shape === 'circle') return collideCircleCircle(a, b);
  if (a.shape === 'circle') return collideCirclePoly(a, b, true);
  if (b.shape === 'circle') return collideCirclePoly(b, a, false);
  return collidePolyPoly(a, b);
}

function toLocal(body, x, y) {
  const c = Math.cos(-body.angle);
  const s = Math.sin(-body.angle);
  return { x: (x - body.x) * c - (y - body.y) * s, y: (x - body.x) * s + (y - body.y) * c };
}

function localToWorld(body, local) {
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  return {
    x: body.x + local.x * c - local.y * s,
    y: body.y + local.x * s + local.y * c,
  };
}

function pushBoundary(out, body, nx, ny, pen, px, py, mu, e) {
  out.push({
    a: null, b: body, nx, ny,
    pen0: pen,
    px, py,
    lb: toLocal(body, px, py),
    mu, e,
  });
}

function boundsContacts(body, out) {
  if (body.shape === 'circle') {
    if (body.y + body.r > GROUND_Y) {
      pushBoundary(out, body, 0, -1, body.y + body.r - GROUND_Y, body.x, GROUND_Y, body.friction, body.restitution * 0.75);
    }
    if (body.y - body.r < CEIL_Y) {
      pushBoundary(out, body, 0, 1, CEIL_Y - (body.y - body.r), body.x, CEIL_Y, body.friction * 0.5, body.restitution * 0.5);
    }
    if (body.x - body.r < WALL) {
      pushBoundary(out, body, 1, 0, WALL - (body.x - body.r), WALL, body.y, body.friction, body.restitution * 0.6);
    }
    if (body.x + body.r > VIEW.width - WALL) {
      pushBoundary(out, body, -1, 0, body.x + body.r - (VIEW.width - WALL), VIEW.width - WALL, body.y, body.friction, body.restitution * 0.6);
    }
    return;
  }
  const verts = bodyVerts(body);
  for (const v of verts) {
    if (v.y > GROUND_Y) {
      pushBoundary(out, body, 0, -1, v.y - GROUND_Y, v.x, GROUND_Y, body.friction, body.restitution * 0.7);
    }
    if (v.y < CEIL_Y) {
      pushBoundary(out, body, 0, 1, CEIL_Y - v.y, v.x, CEIL_Y, body.friction * 0.5, body.restitution * 0.4);
    }
    if (v.x < WALL) {
      pushBoundary(out, body, 1, 0, WALL - v.x, WALL, v.y, body.friction, body.restitution * 0.5);
    }
    if (v.x > VIEW.width - WALL) {
      pushBoundary(out, body, -1, 0, v.x - (VIEW.width - WALL), VIEW.width - WALL, v.y, body.friction, body.restitution * 0.5);
    }
  }
}

// ---------------------------------------------------------------- solver

function velocityAt(body, rx, ry) {
  return { x: body.vx - body.av * ry, y: body.vy + body.av * rx };
}

function applyImpulse(body, rx, ry, px, py) {
  if (!body || body.invMass === 0) return;
  body.vx += px * body.invMass;
  body.vy += py * body.invMass;
  body.av += (rx * py - ry * px) * body.invInertia * (body.torqueFactor ?? 1);
}

function kin(c) {
  const a = c.a;
  const b = c.b;
  const rax = a ? c.px - a.x : 0;
  const ray = a ? c.py - a.y : 0;
  const rbx = b ? c.px - b.x : 0;
  const rby = b ? c.py - b.y : 0;
  const invMass = (a ? a.invMass : 0) + (b ? b.invMass : 0);
  const va = a ? velocityAt(a, rax, ray) : { x: 0, y: 0 };
  const vb = b ? velocityAt(b, rbx, rby) : { x: 0, y: 0 };
  return {
    a, b, rax, ray, rbx, rby, invMass,
    rvx: vb.x - va.x,
    rvy: vb.y - va.y,
  };
}

function normalK(k, nx, ny) {
  const rnA = k.rax * ny - k.ray * nx;
  const rnB = k.rbx * ny - k.rby * nx;
  return k.invMass + (k.a ? k.a.invInertia * rnA * rnA : 0) + (k.b ? k.b.invInertia * rnB * rnB : 0);
}

function applyFriction(c, k, jn) {
  if (jn <= 0) return;
  const tx = -c.ny;
  const ty = c.nx;
  const vt = k.rvx * tx + k.rvy * ty;
  const rtA = k.rax * ty - k.ray * tx;
  const rtB = k.rbx * ty - k.rby * tx;
  const kt = k.invMass + (k.a ? k.a.invInertia * rtA * rtA : 0) + (k.b ? k.b.invInertia * rtB * rtB : 0);
  if (kt <= EPS) return;
  let jt = -vt / kt;
  const limit = (c.mu ?? 0.5) * jn;
  jt = Math.max(-limit, Math.min(limit, jt));
  applyImpulse(k.a, k.rax, k.ray, -jt * tx, -jt * ty);
  applyImpulse(k.b, k.rbx, k.rby, jt * tx, jt * ty);
}

function solveContact(c) {
  const k = kin(c);
  if (k.invMass === 0) return;
  const vn = k.rvx * c.nx + k.rvy * c.ny;
  if (vn > 0) return;
  const kn = normalK(k, c.nx, c.ny);
  if (kn <= EPS) return;
  const e = Math.abs(vn) < 55 ? 0 : c.e;
  const jn = Math.min((-(1 + e) * vn) / kn, 14000);
  if (jn <= 0) return;
  applyImpulse(k.a, k.rax, k.ray, -jn * c.nx, -jn * c.ny);
  applyImpulse(k.b, k.rbx, k.rby, jn * c.nx, jn * c.ny);
  applyFriction(c, kin(c), jn);
}

// Two-point block solve: both normal impulses at once, so a box resting on two
// corners does not rock left-right as each point is solved in turn.
function solveManifold(m) {
  const pts = m.points;
  if (pts.length < 2) {
    if (pts.length === 1) solveContact(pts[0]);
    return;
  }
  const c1 = pts[0];
  const c2 = pts[1];
  const k1 = kin(c1);
  const k2 = kin(c2);
  if (k1.invMass === 0) return;
  const vn1 = k1.rvx * m.nx + k1.rvy * m.ny;
  const vn2 = k2.rvx * m.nx + k2.rvy * m.ny;
  if (vn1 > 0 && vn2 > 0) return;
  const e = Math.abs(vn1) < 55 && Math.abs(vn2) < 55 ? 0 : m.e;
  const a11 = normalK(k1, m.nx, m.ny);
  const a22 = normalK(k2, m.nx, m.ny);
  const rn1A = k1.rax * m.ny - k1.ray * m.nx;
  const rn1B = k1.rbx * m.ny - k1.rby * m.nx;
  const rn2A = k2.rax * m.ny - k2.ray * m.nx;
  const rn2B = k2.rbx * m.ny - k2.rby * m.nx;
  const a12 = k1.invMass
    + (k1.a ? k1.a.invInertia * rn1A * rn2A : 0)
    + (k1.b ? k1.b.invInertia * rn1B * rn2B : 0);
  const det = a11 * a22 - a12 * a12;
  let j1 = 0;
  let j2 = 0;
  if (det > EPS) {
    j1 = (-(1 + e) * vn1 * a22 + (1 + e) * vn2 * a12) / det;
    j2 = (-(1 + e) * vn2 * a11 + (1 + e) * vn1 * a12) / det;
  }
  if (j1 >= 0 && j2 >= 0 && det > EPS) {
    const p1x = -j1 * m.nx;
    const p1y = -j1 * m.ny;
    const p2x = -j2 * m.nx;
    const p2y = -j2 * m.ny;
    applyImpulse(k1.a, k1.rax, k1.ray, p1x, p1y);
    applyImpulse(k1.b, k1.rbx, k1.rby, -p1x, -p1y);
    applyImpulse(k2.a, k2.rax, k2.ray, p2x, p2y);
    applyImpulse(k2.b, k2.rbx, k2.rby, -p2x, -p2y);
    applyFriction(c1, kin(c1), j1);
    applyFriction(c2, kin(c2), j2);
  } else {
    solveContact(c1);
    solveContact(c2);
  }
}

function solveJointVelocity(joint) {
  const a = joint.a;
  const b = joint.b;
  if (a.invMass + b.invMass === 0) return;
  const pa = bodyAnchor(a, joint.la);
  const pb = bodyAnchor(b, joint.lb);
  let dx = pb.x - pa.x;
  let dy = pb.y - pa.y;
  let dist = Math.hypot(dx, dy);
  if (dist < 0.4) {
    dx = joint.dir.x;
    dy = joint.dir.y;
    dist = 1;
  }
  const nx = dx / dist;
  const ny = dy / dist;
  const rax = pa.x - a.x;
  const ray = pa.y - a.y;
  const rbx = pb.x - b.x;
  const rby = pb.y - b.y;
  const va = velocityAt(a, rax, ray);
  const vb = velocityAt(b, rbx, rby);
  const vn = (vb.x - va.x) * nx + (vb.y - va.y) * ny;
  const rnA = rax * ny - ray * nx;
  const rnB = rbx * ny - rby * nx;
  const k = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
  if (k <= EPS) return;
  const j = -vn / k;
  applyImpulse(a, rax, ray, -j * nx, -j * ny);
  applyImpulse(b, rbx, rby, j * nx, j * ny);
}

function correctPositions(bodies, contacts, joints) {
  for (let iter = 0; iter < POSITION_ITERATIONS; iter++) {
    for (const c of contacts) {
      const a = c.a;
      const b = c.b;
      const invMass = (a ? a.invMass : 0) + (b ? b.invMass : 0);
      if (invMass === 0) continue;
      const pa = a ? localToWorld(a, c.la) : { x: c.px, y: c.py };
      const pb = b ? localToWorld(b, c.lb) : { x: c.px, y: c.py };
      const separation = (pb.x - pa.x) * c.nx + (pb.y - pa.y) * c.ny;
      const pen = c.pen0 - separation;
      if (pen <= SLOP) continue;
      const corr = ((pen - SLOP) * 0.55) / invMass;
      if (a && a.invMass > 0) {
        a.x -= c.nx * corr * a.invMass;
        a.y -= c.ny * corr * a.invMass;
      }
      if (b && b.invMass > 0) {
        b.x += c.nx * corr * b.invMass;
        b.y += c.ny * corr * b.invMass;
      }
    }
    for (const joint of joints) {
      const a = joint.a;
      const b = joint.b;
      const pa = bodyAnchor(a, joint.la);
      const pb = bodyAnchor(b, joint.lb);
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const dist = Math.hypot(dx, dy);
      const err = dist - joint.rest;
      if (Math.abs(err) < 0.2) continue;
      const nx = dist > EPS ? dx / dist : joint.dir.x;
      const ny = dist > EPS ? dy / dist : joint.dir.y;
      const rax = pa.x - a.x;
      const ray = pa.y - a.y;
      const rbx = pb.x - b.x;
      const rby = pb.y - b.y;
      const rnA = rax * ny - ray * nx;
      const rnB = rbx * ny - rby * nx;
      const k = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
      if (k <= EPS) continue;
      const P = (-err * 0.95) / k;
      if (a.invMass > 0) {
        a.x -= nx * P * a.invMass;
        a.y -= ny * P * a.invMass;
        a.angle -= rnA * P * a.invInertia;
      }
      if (b.invMass > 0) {
        b.x += nx * P * b.invMass;
        b.y += ny * P * b.invMass;
        b.angle += rnB * P * b.invInertia;
      }
    }
  }
}

// ---------------------------------------------------------------- step

function substep(world, dt) {
  const gravity = GRAVITY * world.gravityScale;
  const bodies = world.bodies;

  for (const body of bodies) {
    if (body.invMass === 0 || body.sleeping) continue;
    body.vy += gravity * dt;
    if (body.lift > 0) {
      body.vy -= GRAVITY * 0.9 * body.lift * dt;
      body.vx *= 1 / (1 + 1.15 * dt);
      body.vy *= 1 / (1 + 1.15 * dt);
    }
    const drag = 0.055;
    body.vx *= 1 / (1 + drag * dt);
    body.vy *= 1 / (1 + drag * dt);
    body.av *= 1 / (1 + 0.28 * dt);

    const speed = Math.hypot(body.vx, body.vy);
    if (speed > MAX_SPEED) {
      body.vx = (body.vx / speed) * MAX_SPEED;
      body.vy = (body.vy / speed) * MAX_SPEED;
    }
    if (Math.abs(body.av) > 22) body.av = Math.sign(body.av) * 22;
    const motion = Math.hypot(body.vx, body.vy) + Math.abs(body.av) * 26;
    body.torqueFactor = motion < 55 ? 0.06 : 1;
  }

  const contacts = [];
  world.contacts = contacts;
  const manifolds = [];
  const joints = world.joints;

  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    for (let k = i + 1; k < bodies.length; k++) {
      const b = bodies[k];
      if (a.sleeping && b.sleeping) continue;
      if (a.sleeping && Math.hypot(b.vx, b.vy) > 45) wakeBody(world, a);
      if (b.sleeping && Math.hypot(a.vx, a.vy) > 45) wakeBody(world, b);
      if (a.invMass === 0 && b.invMass === 0) continue;
      if (a.group && a.group === b.group) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const reach = a.radius + b.radius + 1;
      if (dx * dx + dy * dy > reach * reach) continue;
      const hit = collide(a, b);
      if (!hit) continue;
      const mu = Math.sqrt(a.friction * b.friction);
      const e = Math.min(a.restitution, b.restitution);
      const pts = [];
      for (const p of hit.points) {
        const c = {
          a, b,
          nx: hit.nx, ny: hit.ny,
          pen0: p.pen ?? hit.pen,
          px: p.x, py: p.y,
          la: toLocal(a, p.x, p.y),
          lb: toLocal(b, p.x, p.y),
          mu, e,
        };
        contacts.push(c);
        pts.push(c);
      }
      manifolds.push({ a, b, nx: hit.nx, ny: hit.ny, points: pts, mu, e });
    }
  }

  for (const body of bodies) {
    if (body.invMass === 0) continue;
    const before = contacts.length;
    boundsContacts(body, contacts);
    for (let i = before; i < contacts.length; i++) {
      const c = contacts[i];
      manifolds.push({ a: null, b: body, nx: c.nx, ny: c.ny, points: [c], mu: c.mu, e: c.e });
    }
  }

  for (let iter = 0; iter < VELOCITY_ITERATIONS; iter++) {
    for (const joint of joints) solveJointVelocity(joint);
    for (const m of manifolds) solveManifold(m);
  }
  if (world.debugSolve) {
    world.debugSolve.push(manifolds.map((m) => {
      const k1 = kin(m.points[0]);
      return [m.a ? m.a.id : 'S', m.b ? m.b.id : 'S', m.points.length,
        (k1.rvx * m.nx + k1.rvy * m.ny).toFixed(1)];
    }));
    world.debugSolve.push(bodies.map((b) => [b.id, b.vy.toFixed(1), b.av.toFixed(2)]));
  }

  if (world.debugLog) world.debugLog.push(['pre', ...bodies.slice(0,4).map((b) => [b.y.toFixed(2), b.vy.toFixed(1)])]);
  for (const body of bodies) {
    if (body.invMass === 0) continue;
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.av * dt;
    if (body.y > GROUND_Y + 420) {
      body.y = GROUND_Y + 420;
      body.vy = 0;
    }
  }

  correctPositions(bodies, contacts, joints);
  if (world.debugLog) world.debugLog.push(['post', ...bodies.slice(0,4).map((b) => [b.y.toFixed(2), b.vy.toFixed(1)]), 'contacts', contacts.length]);

  // Count supports first, then calm resting bodies: piles settle instead of shivering apart.
  for (const body of bodies) body.contacts = 0;
  for (const c of contacts) {
    if (c.a) c.a.contacts += 1;
    if (c.b) c.b.contacts += 1;
  }
  for (const body of bodies) {
    if (body.invMass === 0 || body.sleeping) continue;
    const speed = Math.hypot(body.vx, body.vy);
    const calm = body.contacts > 0 && Math.abs(body.vx) < 4 && Math.abs(body.vy) < 45 && Math.abs(body.av) < 0.18;
    if (calm) {
      body.sleepTimer += 1;
      body.av *= 0.7;
      body.vx *= 0.88;
      if (body.sleepTimer > 16) sleepBody(body);
    } else {
      body.sleepTimer = 0;
    }
    if (body.contacts > 0 && speed < 3 && Math.abs(body.av) < 0.02) body.vy *= 0.5;
  }
}

export function sleepBody(body) {
  if (!body || body.fixed || body.sleeping) return;
  body.sleeping = true;
  body.vx = 0;
  body.vy = 0;
  body.av = 0;
  body.invMass = 0;
  body.invInertia = 0;
}

export function wakeBody(world, body) {
  if (!body || body.fixed || !body.sleeping) return;
  body.sleeping = false;
  body.sleepTimer = 0;
  body.invMass = body.wakeInvMass;
  body.invInertia = body.wakeInvInertia;
  if (world) {
    for (const other of world.bodies) {
      if (other !== body && other.sleeping) {
        const dx = other.x - body.x;
        const dy = other.y - body.y;
        if (dx * dx + dy * dy < 300 * 300) wakeBody(world, other);
      }
    }
  }
}

export function physicsStep(world, dt) {
  const sub = dt / SUBSTEPS;
  for (let i = 0; i < SUBSTEPS; i++) substep(world, sub);
}

export function makeJoint(a, b, la, lb, rest) {
  const pa = bodyAnchor(a, la);
  const pb = bodyAnchor(b, lb);
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const len = Math.hypot(dx, dy) || 1;
  return {
    a, b,
    la: { ...la },
    lb: { ...lb },
    rest: rest ?? len,
    dir: { x: dx / len, y: dy / len },
  };
}
