import { describe, expect, it } from "vitest";
import { GLYPHS, glyphRects, textWidth } from "../src/pixelfont/glyphs.js";

describe("the pixel font (M8.4c)", () => {
  it("covers every character the storyboard uses and measures text in art pixels", () => {
    const needed = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.!?,:-'/+()%@^ ";
    for (const ch of needed) expect(GLYPHS[ch]?.length, ch).toBe(35);
    expect(textWidth("1.00")).toBe(23);
    expect(textWidth("")).toBe(0);
    // An unknown character is drawn as "?"; lower case is drawn upper case.
    expect(glyphRects("~")).toEqual(glyphRects("?"));
    expect(glyphRects("a")).toEqual(glyphRects("A"));
    // "I" is 11 cells; the second glyph starts 6 art pixels in.
    expect(glyphRects("I")).toHaveLength(11);
    expect(Math.min(...glyphRects(" I").map((r) => r.x))).toBe(7);
  });
});
