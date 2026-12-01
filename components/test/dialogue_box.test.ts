import { describe, expect, it } from "vitest";
import {
  dialogueGeometry,
  dialogueIssue,
  portraitOffset,
  visibleChars,
  wrapText,
} from "../src/dialogue_box/layout.js";

const LIMITS = { maxWords: 12, maxLines: 2, charsPerLine: 38 };

describe("the dialogue box (M8.4d)", () => {
  it("draws the speaker, the portrait frame for its expression and the line's text, revealed over time", () => {
    expect(portraitOffset("calm", 4)).toBe(0);
    expect(portraitOffset("wow", 4)).toBe(-2 * 64 * 4);
    expect(portraitOffset("smug", 4)).toBe(-4 * 64 * 4);
    expect(visibleChars(0, 30, 40)).toBe(0);
    expect(visibleChars(300, 30, 40)).toBe(10);
    expect(visibleChars(60_000, 30, 40)).toBe(40);
    expect(wrapText("Huge speedup incoming. The scale will love it!", 38)).toEqual([
      "Huge speedup incoming. The scale will",
      "love it!",
    ]);
    const g = dialogueGeometry(4);
    expect(g.box).toEqual({ x: 24, y: 776, w: 1872, h: 288 });
    expect(g.portrait).toEqual({ x: 40, y: 792, size: 256 });
    expect(g.text).toEqual({ x: 336, y: 824, lineGap: 56 });
  });

  it("raises dialogue.too_long for 13 words or a third box line (Review Focus 1)", () => {
    expect(
      dialogueIssue("one two three four five six seven eight nine ten eleven twelve", LIMITS),
    ).toBeNull();
    expect(
      dialogueIssue(
        "one two three four five six seven eight nine ten eleven twelve thirteen",
        LIMITS,
      ),
    ).toMatch(/13 words/);
    const third =
      "Supercalifragilisticexpialidocious Supercalifragilisticexpialidocious Supercalifragilisticexpialidocious";
    expect(dialogueIssue(third, LIMITS)).toMatch(/3 lines/);
    expect(dialogueIssue("", LIMITS)).toMatch(/no text/);
  });
});
