/**
 * A walking extra (M8.4n): it walks its path at a constant speed, turns at the end and walks
 * back, over and over. Positions are whole art pixels.
 */
type Point = { x: number; y: number };
type Walk = "walk_down" | "walk_up" | "walk_left" | "walk_right";

const heading = (a: Point, b: Point): Walk => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "walk_right" : "walk_left";
  return dy >= 0 ? "walk_down" : "walk_up";
};

/** Where the extra is after walking `distance` art pixels, and which way it faces. */
export function pacing(
  path: readonly Point[],
  distance: number,
  loop = false,
): { at: Point; animation: Walk } {
  const segs = path
    .slice(1)
    .map((b, i) => Math.hypot(b.x - (path[i] as Point).x, b.y - (path[i] as Point).y));
  const length = segs.reduce((a, b) => a + b, 0);
  const first = path[0] as Point;
  if (path.length < 2 || length === 0)
    return { at: { x: Math.round(first.x), y: Math.round(first.y) }, animation: "walk_down" };
  // A looping extra laps the path (a closed track); otherwise it walks there and back.
  const span = loop ? length : 2 * length;
  const d = ((distance % span) + span) % span;
  const back = !loop && d > length;
  let left = back ? 2 * length - d : d;
  for (let i = 0; i < segs.length; i += 1) {
    const len = segs[i] as number;
    if (left <= len || i === segs.length - 1) {
      const a = path[i] as Point;
      const b = path[i + 1] as Point;
      const f = len === 0 ? 0 : Math.min(1, left / len);
      return {
        at: { x: Math.round(a.x + (b.x - a.x) * f), y: Math.round(a.y + (b.y - a.y) * f) },
        animation: back ? heading(b, a) : heading(a, b),
      };
    }
    left -= len;
  }
  return { at: { x: Math.round(first.x), y: Math.round(first.y) }, animation: "walk_down" };
}
