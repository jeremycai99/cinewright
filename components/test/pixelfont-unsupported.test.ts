import { describe, expect, it } from "vitest";
import { unsupportedChars } from "../src/index.js";

describe("unsupportedChars (M8.4k, final review)", () => {
  it("names each character the pixel font has no glyph for, once, in order", () => {
    expect(unsupportedChars("Café — café!")).toEqual(["É", "—"]);
  });

  it("is empty for text the font covers, in either case", () => {
    expect(unsupportedChars("pass@2 and pass^2: 100% vs 80%.")).toEqual([]);
  });
});
