import { describe, expect, it } from "vitest";
import { panShift, particleAt, particles } from "../src/ambient/motion.js";
import { pacing } from "../src/sprite/pacing.js";

const AREA = { x: 40, y: 20, w: 200, h: 120 };

describe("ambient particles (M8.4n)", () => {
  it("scatters the same particles for the same seed, on whole art pixels inside the area", () => {
    const a = particles("leaves", 12, AREA, 7);
    expect(a).toEqual(particles("leaves", 12, AREA, 7));
    expect(a).toHaveLength(12);
    for (const p of a)
      for (const phase of [0, 0.25, 0.5, 0.75, 0.99]) {
        const at = particleAt("leaves", p, phase, AREA);
        expect(Number.isInteger(at.x) && Number.isInteger(at.y)).toBe(true);
        expect(at.y).toBeGreaterThanOrEqual(AREA.y);
        expect(at.y).toBeLessThanOrEqual(AREA.y + AREA.h);
      }
  });

  it("lets leaves fall and birds cross the area", () => {
    const [leaf] = particles("leaves", 1, AREA, 3);
    expect(particleAt("leaves", leaf!, 0.9, AREA).y).toBeGreaterThan(
      particleAt("leaves", leaf!, 0.1, AREA).y,
    );
    const [bird] = particles("birds", 1, AREA, 3);
    expect(particleAt("birds", bird!, 0, AREA).x).toBeLessThan(AREA.x);
    expect(particleAt("birds", bird!, 1, AREA).x).toBeGreaterThan(AREA.x + AREA.w);
  });

  it("blinks fireflies: some phases hide them", () => {
    const [fly] = particles("fireflies", 1, AREA, 5);
    const shown = Array.from(
      { length: 20 },
      (_, i) => particleAt("fireflies", fly!, i / 20, AREA).visible,
    );
    expect(shown).toContain(true);
    expect(shown).toContain(false);
  });
});

describe("walking extras (M8.4n)", () => {
  const path = [
    { x: 100, y: 150 },
    { x: 160, y: 150 },
  ];
  it("walks the path at its speed, then turns and walks back", () => {
    expect(pacing(path, 0)).toEqual({ at: { x: 100, y: 150 }, animation: "walk_right" });
    expect(pacing(path, 30)).toEqual({ at: { x: 130, y: 150 }, animation: "walk_right" });
    expect(pacing(path, 90)).toEqual({ at: { x: 130, y: 150 }, animation: "walk_left" });
    expect(pacing(path, 115)).toEqual({ at: { x: 105, y: 150 }, animation: "walk_left" });
  });
  it("laps a closed path when it loops, never turning back", () => {
    const lap = [
      { x: 100, y: 100 },
      { x: 140, y: 100 },
      { x: 140, y: 140 },
      { x: 100, y: 100 },
    ];
    const length = 40 + 40 + Math.hypot(40, 40);
    expect(pacing(lap, 20, true).animation).toBe("walk_right");
    expect(pacing(lap, length + 20, true)).toEqual(pacing(lap, 20, true));
  });
});

describe("ambient life that pans with the scene (M8.4p)", () => {
  it("moves the field against the camera, wrapping a whole-frame field so it never runs out", () => {
    expect(panShift({ x: 0, y: 0 }, true)).toEqual({ x: 0, y: 0 });
    expect(panShift({ x: 500, y: -10 }, true)).toEqual({ x: -20, y: -260 });
    expect(panShift({ x: 480, y: 270 }, true)).toEqual({ x: 0, y: 0 });
    // A field in one part of the frame (a chimney's smoke) slides away with its place.
    expect(panShift({ x: 500, y: -10 }, false)).toEqual({ x: -500, y: 10 });
  });
});
