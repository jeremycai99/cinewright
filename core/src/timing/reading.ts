import type { InlinedIr } from "../ir/inlined.js";

/**
 * Voiceless lines (M8.4a). A cast member with `voiced: false` never speaks aloud: narration
 * makes no take for its lines, and each line holds for `base + per_word × words` milliseconds
 * (the `dialogue.read` tokens), so a viewer can read it in a text box.
 */
export function isVoiced(ir: InlinedIr, castId: string): boolean {
  const member = (ir.cast.value ?? []).find((c) => c.id === castId);
  return member?.voiced !== false;
}

/** Frames a voiceless line of `words` words holds for, at `fps`. */
export function readingFrames(
  words: number,
  baseMs: number,
  perWordMs: number,
  fps: { num: number; den: number },
): number {
  return Math.round(((baseMs + words * perWordMs) * fps.num) / (1000 * fps.den));
}
