/**
 * Sprite sheet arithmetic (M8.4e). A sheet is 16x32 frames: one row per animation, in
 * ANIMATIONS order, two frames per row. Feet are placed on whole art pixels. A ride (M8.4o) keeps
 * the rows but may use a larger frame.
 */
export const ANIMATIONS = [
  "idle",
  "talk",
  "gesture",
  "walk_down",
  "walk_up",
  "walk_left",
  "walk_right",
] as const;
export type Animation = (typeof ANIMATIONS)[number];

export const FRAME_W = 16;
export const FRAME_H = 32;

/** The sheet's background offset for an animation's frame (0 or 1), at `scale`. */
export function sheetOffset(
  animation: string,
  frame: number,
  scale: number,
  size: { w: number; h: number } = { w: FRAME_W, h: FRAME_H },
): { x: number; y: number } {
  const row = Math.max(0, ANIMATIONS.indexOf(animation as Animation));
  return { x: frame === 0 ? 0 : -size.w * scale, y: row === 0 ? 0 : -row * size.h * scale };
}

/** Which of the two frames shows `elapsedMs` into the animation, swapping every `frameMs`. */
export function frameAt(elapsedMs: number, frameMs: number): number {
  return Math.floor(Math.max(0, elapsedMs) / frameMs) % 2;
}

/** The frame's box for feet at `at` (art pixels, rounded), in screen pixels at `scale`. */
export function spriteBox(
  at: { x: number; y: number },
  scale: number,
  size: { w: number; h: number } = { w: FRAME_W, h: FRAME_H },
): { x: number; y: number; w: number; h: number } {
  const x = Math.round(at.x) - Math.floor(size.w / 2);
  const y = Math.round(at.y) - size.h;
  return { x: x * scale, y: y * scale, w: size.w * scale, h: size.h * scale };
}

/**
 * Keyframes that hold each value for `stepMs` and jump to the next (no tweening between drawn
 * frames or art pixels), over `totalMs`: each step is two keyframes at the same value.
 */
export function holdKeyframes<T>(
  values: readonly T[],
  stepMs: number,
  totalMs: number,
  at: (v: T) => Keyframe,
): Keyframe[] {
  if (totalMs <= 0 || values.length === 0) return [at(values[0] as T), at(values[0] as T)];
  const out: Keyframe[] = [];
  const steps = Math.max(1, Math.ceil(totalMs / stepMs));
  for (let i = 0; i < steps; i += 1) {
    const v = values[i % values.length] as T;
    const start = (i * stepMs) / totalMs;
    const end = Math.min(1, ((i + 1) * stepMs) / totalMs);
    out.push({ ...at(v), offset: Math.min(1, start) });
    out.push({ ...at(v), offset: Math.max(Math.min(1, start), end - 1e-6) });
  }
  out[out.length - 1] = { ...out[out.length - 1], offset: 1 };
  return out;
}
