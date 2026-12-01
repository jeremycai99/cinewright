import { describe, expect, it } from "vitest";
import { unsupportedChars } from "../src/index.js";

describe("the pixel font's arrow (M8.4l)", () => {
  it("draws > so signs can show the diagram's arrows", () => {
    expect(unsupportedChars("TYPED ACTION > DISPATCHER")).toEqual([]);
  });
});
