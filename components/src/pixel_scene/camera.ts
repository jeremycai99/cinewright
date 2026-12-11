/**
 * The walking camera (M8.4f): a walker moves along a path at constant speed; the 480x270 frame
 * centres on it, clamped inside the image and rounded to whole art pixels, so nothing blurs.
 */
export interface Point {
  x: number;
  y: number;
}

export const FRAME = { w: 480, h: 270 } as const;

function lengths(path: readonly Point[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    out.push(Math.hypot(b.x - a.x, b.y - a.y));
  }
  return out;
}

/** Which segment the walker is on at fraction t, and how far along it (0..1). */
function locate(path: readonly Point[], t: number): { i: number; f: number } {
  const segs = lengths(path);
  const total = segs.reduce((a, b) => a + b, 0);
  if (path.length < 2 || total === 0) return { i: 0, f: 0 };
  let d = Math.min(1, Math.max(0, t)) * total;
  for (let i = 0; i < segs.length; i += 1) {
    const len = segs[i] as number;
    if (d <= len || i === segs.length - 1) return { i, f: len === 0 ? 0 : Math.min(1, d / len) };
    d -= len;
  }
  return { i: segs.length - 1, f: 1 };
}

/** The walker's position at fraction t of the path, in art pixels. */
export function walkerAt(path: readonly Point[], t: number): Point {
  if (path.length === 1) return { ...(path[0] as Point) };
  const { i, f } = locate(path, t);
  const a = path[i] as Point;
  const b = path[i + 1] as Point;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

/** The walking animation for the direction of travel at fraction t. */
export function facing(
  path: readonly Point[],
  t: number,
): "walk_down" | "walk_up" | "walk_left" | "walk_right" {
  if (path.length < 2) return "walk_down";
  const { i } = locate(path, t);
  const a = path[i] as Point;
  const b = path[i + 1] as Point;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "walk_right" : "walk_left";
  return dy >= 0 ? "walk_down" : "walk_up";
}

/** The frame's top-left in the image at fraction t: centred on the walker, clamped, whole pixels. */
export function cameraAt(
  path: readonly Point[],
  t: number,
  image: { w: number; h: number },
): Point {
  const p = walkerAt(path, t);
  const clamp = (v: number, size: number, frame: number) =>
    size <= frame ? 0 : Math.min(size - frame, Math.max(0, Math.round(v - frame / 2)));
  return { x: clamp(p.x, image.w, FRAME.w), y: clamp(p.y, image.h, FRAME.h) };
}

/** Why a path or view does not fit the image, or null when it does. */
export function pathIssue(
  path: readonly Point[] | undefined,
  view: Point | undefined,
  image: { w: number; h: number },
): string | null {
  for (const p of [...(path ?? []), ...(view ? [view] : [])]) {
    if (p.x < 0 || p.y < 0 || p.x > image.w || p.y > image.h)
      return `point (${p.x}, ${p.y}) is outside the ${image.w}x${image.h} image`;
  }
  return null;
}

/**
 * The iris door's radius at fraction t of its closing (M8.4o): from a circle that just covers
 * the frame's farthest corner from `centre` (t = 0) down to nothing (t = 1), in whole art pixels.
 */
export function irisRadius(t: number, centre: Point): number {
  const far = Math.max(
    ...[0, FRAME.w].flatMap((x) => [0, FRAME.h].map((y) => Math.hypot(x - centre.x, y - centre.y))),
  );
  return Math.round(Math.ceil(far) * (1 - Math.min(1, Math.max(0, t))));
}
