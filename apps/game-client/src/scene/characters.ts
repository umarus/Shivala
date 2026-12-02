/**
 * The cast of the chase, drawn with canvas primitives only (J4-I3): one adult adventurer and
 * four wild animals, one per scenery. Original, provisional shapes made for this game; they
 * copy no existing character. Each figure is drawn in a local space 100 units tall, feet on
 * y = 0, facing right.
 */

type Ctx = CanvasRenderingContext2D;

export type AdventurerPose = 'idle' | 'run' | 'stumble' | 'caught' | 'halt';

export interface AdventurerState {
  readonly pose: AdventurerPose;
  /** Running cycle, in radians-like units: grows with the distance run. */
  readonly cycle: number;
  /** Clock of the pose (idle breathing, time since caught). */
  readonly timeMs: number;
  /** Scenery speed, to stretch the scarf. */
  readonly speed: number;
}

const SKIN = '#8a5a3c';
const SHIRT = '#e2c48a';
const TROUSERS = '#4d5f3a';
const BOOT = '#3a2618';
const PACK = '#b5532f';
const HAT = '#6d4526';
const SCARF = '#d9432f';

function limb(ctx: Ctx, x: number, y: number, a1: number, l1: number, a2: number, l2: number, width: number, color: string): [number, number] {
  // Angles from the vertical pointing down; positive swings forward (to the right).
  const kx = x + Math.sin(a1) * l1;
  const ky = y + Math.cos(a1) * l1;
  const ex = kx + Math.sin(a2) * l2;
  const ey = ky + Math.cos(a2) * l2;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(kx, ky);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  return [ex, ey];
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawHat(ctx: Ctx, x: number, y: number): void {
  ctx.fillStyle = HAT;
  ctx.beginPath();
  ctx.ellipse(x, y, 15, 3.6, -0.06, 0, Math.PI * 2);
  ctx.fill();
  roundedRect(ctx, x - 8, y - 10, 16, 10.5, 4);
  ctx.fill();
  ctx.fillStyle = '#e9b949';
  ctx.fillRect(x - 8, y - 3.4, 16, 2.2);
}

export function drawAdventurer(ctx: Ctx, x: number, groundY: number, size: number, state: AdventurerState): void {
  const scale = size / 108;
  ctx.save();
  ctx.translate(x, groundY);
  ctx.scale(scale, scale);

  const running = state.pose === 'run' || state.pose === 'stumble';
  const phi = state.cycle;
  const t = state.timeMs / 1_000;

  if (state.pose === 'caught') {
    // Down on the trail, hat knocked off, stars turning: comic, never violent.
    const settle = Math.min(1, state.timeMs / 500);
    ctx.save();
    ctx.translate(6, -9);
    ctx.rotate(-1.42 * settle);
    ctx.translate(0, 46);
    drawBody(ctx, 0.3, 0.9, 0);
    ctx.restore();
    const fly = Math.min(1, state.timeMs / 700);
    ctx.save();
    ctx.translate(26 + 22 * fly, -70 * Math.sin(fly * Math.PI) - 5);
    ctx.rotate(fly * 2.2);
    drawHat(ctx, 0, 0);
    ctx.restore();
    ctx.fillStyle = '#ffe27a';
    for (let i = 0; i < 3; i += 1) {
      const a = t * 4 + (i * Math.PI * 2) / 3;
      star(ctx, -34 + Math.cos(a) * 13, -24 + Math.sin(a) * 4.5, 3.4);
    }
    ctx.restore();
    return;
  }

  const bob = running ? -Math.abs(Math.sin(phi)) * 3.2 : Math.sin(t * 2) * 0.7;
  const lean = running ? 0.16 + Math.min(0.1, state.speed * 0.018) : state.pose === 'halt' ? 0.05 : 0;
  ctx.translate(0, bob);
  ctx.rotate(lean);

  // Scarf trailing behind the neck.
  const stretch = running ? 20 + Math.min(16, state.speed * 4) : 9;
  const wave = Math.sin((running ? phi * 1.6 : t * 2.4) + 1) * (running ? 4 : 1.6);
  ctx.strokeStyle = SCARF;
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-3, -80);
  ctx.quadraticCurveTo(-3 - stretch * 0.5, -84 + wave, -3 - stretch, -78 - wave * 0.8 + (running ? 0 : 9));
  ctx.stroke();

  drawBody(ctx, running ? Math.sin(phi) : state.pose === 'halt' ? 0.25 : 0, running ? 1 : 0, running ? phi : 0);

  // Head: idle, he glances back at the bushes now and then.
  const glance = state.pose === 'idle' && t % 5 > 3.6 ? -1 : 1;
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(1.5, -90, 9, 0, Math.PI * 2);
  ctx.fill();
  // Short beard: an adult.
  ctx.fillStyle = '#3b2617';
  ctx.beginPath();
  ctx.arc(1.5 + glance * 1.2, -88.5, 8.2, 0.15, Math.PI - 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1c120b';
  ctx.beginPath();
  ctx.arc(1.5 + glance * 4.6, -92, 1.25, 0, Math.PI * 2);
  ctx.fill();
  drawHat(ctx, 1.5, -97);
  ctx.restore();
}

/** Torso, pack, legs and arms. `swing` in [-1, 1]; `effort` 0 standing, 1 running. */
function drawBody(ctx: Ctx, swing: number, effort: number, phi: number): void {
  // Far leg and far arm first (darker), then the torso, then the near limbs.
  const legA = swing * 0.95 * effort;
  const kneeA = effort * (0.35 + 0.95 * Math.max(0, Math.sin(phi - 1.15)));
  const legB = -swing * 0.95 * effort;
  const kneeB = effort * (0.35 + 0.95 * Math.max(0, Math.sin(phi + Math.PI - 1.15)));
  const [fx, fy] = limb(ctx, -1, -44, legB, 22, legB - kneeB, 22, 8.5, '#3c4a2d');
  boot(ctx, fx, fy, legB - kneeB, '#2b1c11');
  limb(ctx, 0, -73, swing * 0.9 * effort + 0.05, 15, swing * 0.9 * effort + 1.25 * effort + 0.1, 14, 6, '#c9a86c');

  // Backpack.
  ctx.fillStyle = PACK;
  roundedRect(ctx, -19, -79, 13, 30, 5);
  ctx.fill();
  ctx.fillStyle = '#8f3f22';
  ctx.fillRect(-19, -66, 13, 3);
  // Torso.
  ctx.fillStyle = SHIRT;
  roundedRect(ctx, -9.5, -81, 19, 40, 7);
  ctx.fill();
  // Belt.
  ctx.fillStyle = '#5a3a20';
  ctx.fillRect(-9.5, -47, 19, 4.2);
  ctx.fillStyle = '#e9b949';
  ctx.fillRect(-2, -47, 4.4, 4.2);
  // Strap of the pack.
  ctx.strokeStyle = '#8f3f22';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-7, -80);
  ctx.lineTo(6, -50);
  ctx.stroke();

  const [nx, ny] = limb(ctx, 1, -44, legA, 22, legA - kneeA, 22, 9, TROUSERS);
  boot(ctx, nx, ny, legA - kneeA, BOOT);
  const [hx, hy] = limb(ctx, 1, -73, -swing * 0.9 * effort - 0.05, 15, -swing * 0.9 * effort + 1.25 * effort + 0.05, 14, 6.4, SHIRT);
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(hx, hy, 3.4, 0, Math.PI * 2);
  ctx.fill();
}

function boot(ctx: Ctx, x: number, y: number, angle: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-angle * 0.6);
  ctx.fillStyle = color;
  roundedRect(ctx, -4.5, -4, 13, 7.5, 3);
  ctx.fill();
  ctx.restore();
}

function star(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? r : r * 0.45;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
    else ctx.lineTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
  }
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------------------
// The animals
// ---------------------------------------------------------------------------

export interface BeastKind {
  readonly name: string;
  /** Height of the figure, as a share of the scene height. */
  readonly size: number;
  readonly body: string;
  readonly belly: string;
  readonly dark: string;
  readonly eye: string;
  /** Half-length and half-height of the trunk, leg length and thickness, head radius. */
  readonly rx: number;
  readonly ry: number;
  readonly leg: number;
  readonly legWidth: number;
  readonly head: number;
  readonly feature: 'tusks' | 'horn' | 'ears' | 'stripes';
  readonly tail: 'tuft' | 'short' | 'long';
}

/** One animal per scenery (SPEC §10): warthog, rhinoceros, black panther, tiger. */
export const BEASTS: readonly BeastKind[] = [
  { name: 'phacochère', size: 0.2, body: '#8a6a52', belly: '#a58468', dark: '#4e3a2c', eye: '#fff3c4', rx: 30, ry: 17, leg: 22, legWidth: 6.5, head: 15, feature: 'tusks', tail: 'tuft' },
  { name: 'rhinocéros', size: 0.27, body: '#8f959b', belly: '#a9aeb3', dark: '#5d6267', eye: '#ffffff', rx: 38, ry: 22, leg: 22, legWidth: 10, head: 17, feature: 'horn', tail: 'short' },
  { name: 'panthère', size: 0.23, body: '#20202c', belly: '#2d2d3d', dark: '#0f0f18', eye: '#ffd84a', rx: 37, ry: 12.5, leg: 28, legWidth: 5.5, head: 10.5, feature: 'ears', tail: 'long' },
  { name: 'tigre', size: 0.25, body: '#e58f2e', belly: '#f6dcae', dark: '#2a1a10', eye: '#d8ff7a', rx: 39, ry: 14, leg: 27, legWidth: 6.5, head: 12, feature: 'stripes', tail: 'long' },
];

export function drawBeast(ctx: Ctx, x: number, groundY: number, size: number, kind: BeastKind, cycle: number, still: boolean): void {
  const height = kind.leg + kind.ry * 2 + kind.head * 0.6;
  const scale = size / height;
  ctx.save();
  ctx.translate(x, groundY);
  ctx.scale(scale, scale);
  const gallop = still ? 0 : 1;
  const bodyY = -(kind.leg * 1.08 + kind.ry * 0.45) + (still ? 0 : Math.sin(cycle * 2) * 2.2);
  const pitch = still ? 0 : Math.sin(cycle) * 0.07;
  ctx.translate(0, bodyY);
  ctx.rotate(pitch);

  const legPair = (hipX: number, phase: number, color: string): void => {
    const a = Math.sin(cycle + phase) * 0.85 * gallop;
    const knee = gallop * (0.25 + 0.7 * Math.max(0, Math.sin(cycle + phase - 1.2)));
    const sign = hipX > 0 ? 1 : -1;
    limbPath(ctx, hipX, kind.ry * 0.45, a, kind.leg * 0.52, a - knee * sign, kind.leg * 0.56, kind.legWidth, color);
  };
  // Far legs.
  legPair(-kind.rx * 0.62, Math.PI + 0.5, kind.dark);
  legPair(kind.rx * 0.62, 0.5, kind.dark);

  // Tail.
  ctx.strokeStyle = kind.body;
  ctx.lineCap = 'round';
  ctx.lineWidth = kind.tail === 'long' ? 4.2 : 2.6;
  ctx.beginPath();
  ctx.moveTo(-kind.rx * 0.95, -kind.ry * 0.2);
  if (kind.tail === 'long') {
    const sway = Math.sin(cycle * 0.9) * 6;
    ctx.bezierCurveTo(-kind.rx - 16, -kind.ry * 0.2 + 8, -kind.rx - 26, -kind.ry - 2 + sway, -kind.rx - 34, -kind.ry - 8 + sway);
  } else if (kind.tail === 'tuft') {
    ctx.lineTo(-kind.rx - 5, -kind.ry - 13);
  } else {
    ctx.lineTo(-kind.rx - 8, kind.ry * 0.3);
  }
  ctx.stroke();
  if (kind.tail === 'tuft') {
    ctx.fillStyle = kind.dark;
    ctx.beginPath();
    ctx.arc(-kind.rx - 5, -kind.ry - 14, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Trunk.
  ctx.fillStyle = kind.body;
  ctx.beginPath();
  ctx.ellipse(0, 0, kind.rx, kind.ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = kind.belly;
  ctx.beginPath();
  ctx.ellipse(2, kind.ry * 0.45, kind.rx * 0.72, kind.ry * 0.5, 0, 0, Math.PI);
  ctx.fill();
  if (kind.feature === 'stripes') {
    ctx.strokeStyle = kind.dark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = -3; i <= 3; i += 1) {
      const sx = i * kind.rx * 0.24;
      const top = -Math.sqrt(Math.max(0, 1 - (sx / kind.rx) ** 2)) * kind.ry;
      ctx.moveTo(sx, top + 0.5);
      ctx.lineTo(sx - 3, top + kind.ry * 0.9);
    }
    ctx.stroke();
  }
  if (kind.feature === 'tusks') {
    // Bristly mane along the back.
    ctx.fillStyle = kind.dark;
    ctx.beginPath();
    for (let i = 0; i < 7; i += 1) {
      const mx = -kind.rx * 0.5 + i * kind.rx * 0.2;
      ctx.moveTo(mx - 3, -kind.ry * 0.86);
      ctx.lineTo(mx, -kind.ry - 7);
      ctx.lineTo(mx + 3, -kind.ry * 0.86);
    }
    ctx.fill();
  }

  // Near legs.
  legPair(-kind.rx * 0.5, Math.PI, kind.body);
  legPair(kind.rx * 0.5, 0, kind.body);

  // Head.
  const hx = kind.rx * 0.98;
  const hy = kind.feature === 'horn' ? kind.ry * 0.15 : -kind.ry * 0.45;
  ctx.fillStyle = kind.body;
  ctx.beginPath();
  ctx.ellipse(hx, hy, kind.head * 1.15, kind.head * 0.9, 0.25, 0, Math.PI * 2);
  ctx.fill();
  // Ears.
  ctx.beginPath();
  ctx.moveTo(hx - kind.head * 0.7, hy - kind.head * 0.55);
  ctx.lineTo(hx - kind.head * 0.5, hy - kind.head * 1.45);
  ctx.lineTo(hx - kind.head * 0.05, hy - kind.head * 0.75);
  ctx.closePath();
  ctx.fill();
  if (kind.feature === 'horn') {
    ctx.fillStyle = '#e8e2d2';
    ctx.beginPath();
    ctx.moveTo(hx + kind.head * 0.75, hy - kind.head * 0.35);
    ctx.lineTo(hx + kind.head * 1.55, hy - kind.head * 1.7);
    ctx.lineTo(hx + kind.head * 1.15, hy - kind.head * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx + kind.head * 0.3, hy - kind.head * 0.7);
    ctx.lineTo(hx + kind.head * 0.6, hy - kind.head * 1.3);
    ctx.lineTo(hx + kind.head * 0.75, hy - kind.head * 0.6);
    ctx.closePath();
    ctx.fill();
  }
  if (kind.feature === 'tusks') {
    ctx.fillStyle = kind.dark;
    ctx.beginPath();
    ctx.ellipse(hx + kind.head * 1.05, hy + kind.head * 0.25, kind.head * 0.5, kind.head * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f4efe0';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(hx + kind.head * 0.7, hy + kind.head * 0.5);
    ctx.quadraticCurveTo(hx + kind.head * 1.1, hy + kind.head * 0.9, hx + kind.head * 1.2, hy - kind.head * 0.15);
    ctx.stroke();
  }
  if (kind.feature === 'stripes' || kind.feature === 'ears') {
    // Muzzle.
    ctx.fillStyle = kind.belly;
    ctx.beginPath();
    ctx.ellipse(hx + kind.head * 0.75, hy + kind.head * 0.3, kind.head * 0.5, kind.head * 0.38, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = kind.dark;
    ctx.beginPath();
    ctx.arc(hx + kind.head * 1.15, hy + kind.head * 0.15, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Eye.
  ctx.fillStyle = kind.eye;
  ctx.beginPath();
  ctx.ellipse(hx + kind.head * 0.3, hy - kind.head * 0.2, 2.6, 2, 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.beginPath();
  ctx.arc(hx + kind.head * 0.38, hy - kind.head * 0.2, 1.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function limbPath(ctx: Ctx, x: number, y: number, a1: number, l1: number, a2: number, l2: number, width: number, color: string): void {
  const kx = x + Math.sin(a1) * l1;
  const ky = y + Math.cos(a1) * l1;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(kx, ky);
  ctx.lineTo(kx + Math.sin(a2) * l2, ky + Math.cos(a2) * l2);
  ctx.stroke();
}
