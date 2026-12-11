/**
 * Ambient life for pixel scenes (M8.4n): seeded particles (falling leaves, birds, fireflies,
 * smoke, sparkles, dust, butterflies), each on a loop of its own, always on whole art pixels.
 */
export const KINDS = [
  "leaves",
  "birds",
  "fireflies",
  "smoke",
  "sparkles",
  "dust",
  "butterflies",
] as const;
export type Kind = (typeof KINDS)[number];
export type Area = { x: number; y: number; w: number; h: number };

export interface Particle {
  x: number;
  y: number;
  /** Where in its loop the particle starts, 0..1. */
  offset: number;
  /** The loop's length, in pixel.frame units. */
  period: number;
  /** Which of the kind's colours (0..2). */
  tint: number;
  /** How far it sways or wanders, in art pixels. */
  amp: number;
}

const PERIODS: Record<Kind, [number, number]> = {
  leaves: [30, 50],
  birds: [25, 45],
  fireflies: [10, 20],
  smoke: [12, 18],
  sparkles: [8, 16],
  dust: [40, 70],
  butterflies: [20, 35],
};

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` particles of `kind` scattered over `area`, the same for the same seed. */
export function particles(kind: Kind, count: number, area: Area, seed: number): Particle[] {
  const r = rng(seed * 7919 + KINDS.indexOf(kind) + 1);
  const [lo, hi] = PERIODS[kind];
  return Array.from({ length: count }, () => ({
    x: area.x + r() * area.w,
    y: area.y + r() * area.h,
    offset: r(),
    period: Math.round(lo + r() * (hi - lo)),
    tint: Math.floor(r() * 3),
    amp: 3 + r() * 5,
  }));
}

const TAU = Math.PI * 2;

/** Where a particle is at `phase` (0..1) of its loop, whether it shows, and its drawing frame. */
export function particleAt(
  kind: Kind,
  p: Particle,
  phase: number,
  area: Area,
): { x: number; y: number; visible: boolean; frame: number } {
  const f = Math.min(1, Math.max(0, phase));
  let x = p.x;
  let y = p.y;
  let visible = true;
  let frame = Math.floor(f * 40) % 2;
  switch (kind) {
    case "leaves":
      y = area.y + f * area.h;
      x = p.x + p.amp * Math.sin(TAU * f * 2);
      break;
    case "birds":
      x = area.x - 10 + f * (area.w + 20);
      y = p.y + 2 * Math.sin(TAU * f * 3);
      frame = Math.floor(f * 30) % 2;
      break;
    case "fireflies":
      x = p.x + p.amp * Math.sin(TAU * f);
      y = p.y + (p.amp / 2) * Math.cos(TAU * f * 2);
      visible = (f * 4 + p.tint * 0.3) % 1 < 0.55;
      break;
    case "smoke":
      x = p.x + 3 * Math.sin(TAU * f) + f * 4;
      y = p.y - f * 30;
      frame = Math.min(2, Math.floor(f * 3));
      visible = f < 0.85;
      break;
    case "sparkles":
      visible = f < 0.3;
      frame = f < 0.15 ? 0 : 1;
      break;
    case "dust":
      x = area.x + ((p.x - area.x + f * 20) % area.w);
      y = p.y + 3 * Math.sin(TAU * f);
      break;
    case "butterflies":
      x = p.x + p.amp * 2 * Math.sin(TAU * f);
      y = p.y + p.amp * Math.sin(TAU * f * 2);
      break;
  }
  if (kind === "leaves") y = Math.min(area.y + area.h, Math.max(area.y, y));
  return { x: Math.round(x), y: Math.round(y), visible, frame };
}

/** The art pixels a particle draws, relative to its position, for a drawing frame. */
export function shape(kind: Kind, frame: number): [number, number][] {
  switch (kind) {
    case "leaves":
      // a 3x2 leaf that flips as it flutters
      return frame === 0
        ? [
            [0, 0],
            [1, 0],
            [2, 0],
            [0, 1],
            [1, 1],
          ]
        : [
            [0, 0],
            [1, 0],
            [1, 1],
            [2, 1],
            [1, -1],
          ];
    case "birds":
      // a 7-pixel gull: wings up, then down
      return frame === 0
        ? [
            [0, 0],
            [-1, -1],
            [-2, -1],
            [-3, -2],
            [1, -1],
            [2, -1],
            [3, -2],
          ]
        : [
            [0, 0],
            [-1, 0],
            [-2, 1],
            [-3, 1],
            [1, 0],
            [2, 1],
            [3, 1],
          ];
    case "smoke": {
      const n = frame + 3;
      const out: [number, number][] = [];
      for (let i = 0; i < n; i += 1)
        for (let j = 0; j < n; j += 1) if ((i + j) % (n + 1) !== n) out.push([i, j]);
      return out;
    }
    case "sparkles":
      return frame === 0
        ? [
            [0, 0],
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
          ]
        : [[0, 0]];
    case "butterflies":
      return frame === 0
        ? [
            [0, 0],
            [-1, -1],
            [1, -1],
          ]
        : [
            [0, 0],
            [-1, 0],
            [1, 0],
          ];
    case "fireflies":
      return [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ];
    default:
      return [[0, 0]];
  }
}

/**
 * Where an ambient field sits when the camera has moved `d` art pixels since the shot began
 * (M8.4p): against the camera, so the particles keep their place in the world. A whole-frame
 * field wraps (it is drawn as 2x2 tiles), so falling leaves never run out; a field tied to one
 * spot (a chimney's smoke, a lamp's dust) slides away with it.
 */
export function panShift(
  d: { x: number; y: number },
  wrap: boolean,
  size: { w: number; h: number } = { w: 480, h: 270 },
): { x: number; y: number } {
  const mod = (v: number, n: number) => ((v % n) + n) % n;
  if (!wrap) return { x: -d.x || 0, y: -d.y || 0 };
  return { x: -mod(d.x, size.w) || 0, y: -mod(d.y, size.h) || 0 };
}
