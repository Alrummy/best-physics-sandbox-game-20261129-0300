// Static tuning for Tumbleworks: one logical playfield, the gravity ladder, the six parts
// and the palette the renderer and the toolbar share.

export const VIEW = { width: 1280, height: 720 };

// The playfield. The toolbar is a DOM overlay above the canvas, so the ceiling sits just
// below it: bodies never hide under the buttons.
export const GROUND_Y = 668;
export const CEIL_Y = 120;
export const WALL = 5;

export const STEP = 1 / 60;
export const GRAVITY = 1500;
export const MAX_BODIES = 220;

export const GRAVITY_LEVELS = [
  { id: 'low', label: 'LOW', scale: 0.35, short: '0.35x' },
  { id: 'normal', label: 'NORMAL', scale: 1, short: '1.0x' },
  { id: 'high', label: 'HIGH', scale: 1.8, short: '1.8x' },
  { id: 'zero', label: 'ZERO', scale: 0, short: '0.0x' },
];

export const PALETTE = {
  ink: '#e8eef7',
  dim: '#9fb0c6',
  faint: '#5f7691',
  skyTop: '#08111e',
  skyMid: '#102135',
  skyLow: '#1b3350',
  ground: '#0c1725',
  groundEdge: '#2b425c',
  accent: '#ffc46b',
  accentSoft: '#ffd79a',
  panel: 'rgba(9, 15, 25, 0.82)',
  stroke: 'rgba(255, 255, 255, 0.10)',
  good: '#5ee6c4',
  bad: '#ff7a70',
};

export const FONT = '"Inter", "Segoe UI", "Helvetica Neue", system-ui, -apple-system, sans-serif';
export const MONO = '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace';

// Every part: shape, size, material and the two colours the renderer shades between.
// density is mass per square pixel; lift is balloon buoyancy in gravities.
export const PARTS = [
  {
    id: 'box', key: '1', label: 'Box', tag: 'CRATE', form: 'box',
    w: 66, h: 66, density: 0.0016,
    fill: '#f2ab55', edge: '#8a531c', light: '#ffd79a', deep: '#c07a2e',
    friction: 0.62, restitution: 0.10,
  },
  {
    id: 'ball', key: '2', label: 'Ball', tag: 'BALL', form: 'circle',
    r: 26, density: 0.0018,
    fill: '#ff766c', edge: '#9c2f2b', light: '#ffc7bd', deep: '#d94a43',
    friction: 0.38, restitution: 0.62,
  },
  {
    id: 'plank', key: '3', label: 'Plank', tag: 'PLANK', form: 'box',
    w: 158, h: 18, density: 0.0014,
    fill: '#52cec0', edge: '#1b746d', light: '#b4f5ea', deep: '#2fa79c',
    friction: 0.68, restitution: 0.06,
  },
  {
    id: 'ramp', key: '4', label: 'Ramp', tag: 'RAMP', form: 'wedge',
    w: 158, h: 120, density: 0.0052,
    fill: '#a58bf6', edge: '#5636ad', light: '#dccdff', deep: '#7c5fe0',
    friction: 0.78, restitution: 0.04,
  },
  {
    id: 'heavy', key: '5', label: 'Anvil', tag: 'ANVIL', form: 'box',
    w: 84, h: 84, density: 0.0092,
    fill: '#8496ab', edge: '#33445a', light: '#d3dfec', deep: '#5f7186',
    friction: 0.76, restitution: 0.02,
  },
  {
    id: 'balloon', key: '6', label: 'Balloon', tag: 'BALLOON', form: 'circle',
    r: 31, density: 0.00042, lift: 1.55,
    fill: '#ff8cc2', edge: '#a63a70', light: '#ffd6e9', deep: '#e065a1',
    friction: 0.22, restitution: 0.55,
  },
];

export const PART_BY_ID = Object.fromEntries(PARTS.map((part) => [part.id, part]));

export const PRESETS = [
  { id: 'tower', label: 'Tower', hint: 'a stack that wants to fall' },
  { id: 'bridge', label: 'Bridge', hint: 'a pinned plank span' },
  { id: 'cart', label: 'Cart', hint: 'two wheels, one wild ride' },
  { id: 'dominoes', label: 'Dominoes', hint: 'a chain reaction' },
];
