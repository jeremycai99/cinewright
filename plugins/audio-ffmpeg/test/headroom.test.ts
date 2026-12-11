import { describe, expect, it } from "vitest";
import { encodeRetryCeiling } from "../src/render.js";

describe("the delivered file's true peak (M8.4i)", () => {
  it("lowers the limiter ceiling by the AAC encode's overshoot, and leaves a passing mix alone", () => {
    // A master limited at -1.5 dBTP came out of the AAC encode at -0.3: 0.7 dB over a -1 target.
    expect(encodeRetryCeiling(-1.5, -1, -0.3)).toBe(-2.4);
    expect(encodeRetryCeiling(-1.5, -1, -1.2)).toBeNull();
    expect(encodeRetryCeiling(-1.5, -1, -1)).toBeNull();
  });
});
