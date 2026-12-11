import { describe, expect, it } from "vitest";
import { ANIMATIONS, frameAt, sheetOffset, spriteBox } from "../src/sprite/frames.js";

describe("the sprite (M8.4e)", () => {
  it("shows the animation's row, swaps its two frames every 200 ms, and places the feet on whole art pixels", () => {
    expect(ANIMATIONS).toEqual([
      "idle",
      "talk",
      "gesture",
      "walk_down",
      "walk_up",
      "walk_left",
      "walk_right",
    ]);
    expect(sheetOffset("walk_left", 0, 4)).toEqual({ x: 0, y: -5 * 32 * 4 });
    expect(sheetOffset("idle", 1, 4)).toEqual({ x: -16 * 4, y: 0 });
    expect(frameAt(0, 200)).toBe(0);
    expect(frameAt(199, 200)).toBe(0);
    expect(frameAt(200, 200)).toBe(1);
    expect(frameAt(400, 200)).toBe(0);
    // Feet at (10.6, 20.2) round to (11, 20); the frame's top-left is 8 left and 32 up, times scale.
    expect(spriteBox({ x: 10.6, y: 20.2 }, 4)).toEqual({ x: 3 * 4, y: -12 * 4, w: 64, h: 128 });
  });
});
