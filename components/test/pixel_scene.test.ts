import { describe, expect, it } from "vitest";
import { cameraAt, facing, irisRadius, pathIssue, walkerAt } from "../src/pixel_scene/camera.js";

const MAP = { w: 2880, h: 1620 };

describe("the walking camera (M8.4f)", () => {
  it("follows the walker along the path at constant speed", () => {
    const path = [
      { x: 1000, y: 800 },
      { x: 1060, y: 800 },
      { x: 1060, y: 840 },
    ];
    expect(walkerAt(path, 0)).toEqual({ x: 1000, y: 800 });
    expect(walkerAt(path, 0.5)).toEqual({ x: 1050, y: 800 });
    expect(walkerAt(path, 1)).toEqual({ x: 1060, y: 840 });
    expect(facing(path, 0.2)).toBe("walk_right");
    expect(facing(path, 0.9)).toBe("walk_down");
    expect(cameraAt(path, 0.5, MAP)).toEqual({ x: 1050 - 240, y: 800 - 135 });
  });

  it("clamps the frame inside the image and rounds to whole art pixels (Review Focus 4)", () => {
    const path = [
      { x: 3.3, y: 2.7 },
      { x: 2877.9, y: 1617.1 },
    ];
    for (let i = 0; i <= 50; i += 1) {
      const c = cameraAt(path, i / 50, MAP);
      expect(Number.isInteger(c.x) && Number.isInteger(c.y)).toBe(true);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(MAP.w - 480);
      expect(c.y).toBeLessThanOrEqual(MAP.h - 270);
    }
    // An image no bigger than the frame is shown from its top-left.
    expect(cameraAt([{ x: 100, y: 100 }], 0.3, { w: 480, h: 270 })).toEqual({ x: 0, y: 0 });
  });

  it("raises pixel_scene.out_of_bounds for a path point outside the image (Review Focus 3)", () => {
    expect(pathIssue([{ x: 10, y: 10 }], undefined, MAP)).toBeNull();
    expect(
      pathIssue(
        [
          { x: 10, y: 10 },
          { x: 2900, y: 10 },
        ],
        undefined,
        MAP,
      ),
    ).toMatch(/2900/);
    expect(pathIssue(undefined, { x: 10, y: 1700 }, MAP)).toMatch(/1700/);
  });
});

describe("the iris door (M8.4o)", () => {
  it("closes from a circle that covers the whole frame to nothing, in whole art pixels", () => {
    const centre = { x: 100, y: 200 };
    // The farthest frame corner from (100, 200) is (480, 0): sqrt(380^2 + 200^2) = 429.4.
    expect(irisRadius(0, centre)).toBe(430);
    expect(irisRadius(1, centre)).toBe(0);
    const mid = irisRadius(0.5, centre);
    expect(Number.isInteger(mid) && mid > 0 && mid < 430).toBe(true);
  });
});
