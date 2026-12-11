/**
 * The dialogue box's arithmetic (M8.4d), kept apart from the DOM so it can be tested: where the
 * box, portrait and text sit on the 480x270 art grid (times the pixel scale), which portrait
 * frame an expression shows, how many characters have typed out, and how a line wraps.
 */
export const EXPRESSIONS = ["calm", "talk", "wow", "shock", "smug"] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** The portrait sheet is five 64x64 frames in a row; an expression picks one. */
export function portraitOffset(expression: string, scale: number): number {
  const index = Math.max(0, EXPRESSIONS.indexOf(expression as Expression));
  return index === 0 ? 0 : -index * 64 * scale;
}

/** Characters typed out `elapsedMs` after the box appears, one per `perCharMs`. */
export function visibleChars(elapsedMs: number, perCharMs: number, total: number): number {
  if (elapsedMs <= 0) return 0;
  return Math.min(total, Math.floor(elapsedMs / perCharMs));
}

/** Greedy word wrap at `perLine` characters; a word longer than a line gets its own line. */
export function wrapText(text: string, perLine: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > perLine) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

/** Why a line does not fit a box, or null when it does. */
export function dialogueIssue(
  text: string,
  limits: { maxWords: number; maxLines: number; charsPerLine: number },
): string | null {
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words === 0) return "the line has no text";
  if (words > limits.maxWords) return `${words} words; a box holds at most ${limits.maxWords}`;
  const lines = wrapText(text, limits.charsPerLine).length;
  if (lines > limits.maxLines) return `${lines} lines; a box holds at most ${limits.maxLines}`;
  return null;
}

/** Box, portrait and text positions in screen pixels at `scale` (art grid times scale). */
export function dialogueGeometry(scale: number): {
  box: { x: number; y: number; w: number; h: number };
  portrait: { x: number; y: number; size: number };
  text: { x: number; y: number; lineGap: number };
} {
  return {
    box: { x: 6 * scale, y: 194 * scale, w: 468 * scale, h: 72 * scale },
    portrait: { x: 10 * scale, y: 198 * scale, size: 64 * scale },
    text: { x: 84 * scale, y: 206 * scale, lineGap: 14 * scale },
  };
}
