import { describe, expect, it } from "vitest";
import { quietestPoint, rmsEnvelope } from "../../src/footage/energy.js";
import { footageSettings } from "../../src/footage/settings.js";
import { flagSound, silenceRemovals, speechRegions } from "../../src/footage/silence.js";
import { FootageError, type Region, type Word } from "../../src/footage/types.js";

const S = footageSettings();
const W = 10_000; // energy window in µs
const SEC = 1_000_000;

/** A flat -60 dBFS envelope covering `durationUs`. */
function flat(durationUs: number): Float64Array {
  return new Float64Array(Math.ceil(durationUs / W)).fill(-60);
}
function word(text: string, startS: number, endS: number): Word {
  return { text, start_us: Math.round(startS * SEC), end_us: Math.round(endS * SEC) };
}

describe("speech regions", () => {
  it("groups words split by less than split_ms into one region", () => {
    const words = [word("one", 1, 1.4), word("two", 1.7, 2)]; // 300 ms gap
    expect(speechRegions(words, flat(5 * SEC), 5 * SEC, S)).toHaveLength(1);
  });

  it("region edges snap to the quietest window inside the pad", () => {
    const env = flat(5 * SEC);
    const dip = Math.floor((2 * SEC - 60_000) / W); // the window 60 ms before the word
    env[dip] = -90;
    const [r] = speechRegions([word("hi", 2, 2.5)], env, 5 * SEC, S);
    expect(r?.start_us).toBe(dip * W + W / 2);
  });

  it("with no dip, edges keep the whole pad", () => {
    const [r] = speechRegions([word("hi", 2, 2.5)], flat(5 * SEC), 5 * SEC, S);
    expect(r?.start_us).toBeLessThanOrEqual(2 * SEC - 90_000);
    expect(r?.end_us).toBeGreaterThanOrEqual(2.5 * SEC + 190_000);
  });

  it("no words is FootageError no_speech", () => {
    expect(() => speechRegions([], flat(SEC), SEC, S)).toThrow(FootageError);
    try {
      speechRegions([], flat(SEC), SEC, S);
    } catch (e) {
      expect((e as FootageError).code).toBe("no_speech");
    }
  });
});

describe("silence removals", () => {
  const regions = (...pairs: [number, number][]): Region[] =>
    pairs.map(([a, b]) => ({ start_us: a * SEC, end_us: b * SEC }));

  it("a 2 s gap becomes one removal leaving keep_ms", () => {
    const rs = silenceRemovals(regions([0, 1], [3, 4]), 4 * SEC, S);
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ kind: "silence", apply: true, confidence: "high", check: false });
    expect((rs[0]?.end_us ?? 0) - (rs[0]?.start_us ?? 0)).toBe(2 * SEC - 250_000);
    expect(rs[0]?.start_us).toBe(SEC + 125_000);
  });

  it("a gap under max_ms is untouched", () => {
    expect(silenceRemovals(regions([0, 1], [1.45, 2]), 2 * SEC, S)).toEqual([]);
  });

  it("a removal shorter than min_ms is skipped", () => {
    expect(silenceRemovals(regions([0, 1], [1.52, 2]), 2 * SEC, S)).toEqual([]); // 520 ms → 270 ms
  });

  it("a gap over review_ms is check", () => {
    const rs = silenceRemovals(regions([0, 1], [7, 8], [11, 12]), 12 * SEC, S);
    expect(rs.map((r) => r.check)).toEqual([true, false]);
    expect(rs[0]?.evidence).toBe("6000 ms pause");
  });

  it("leading and trailing silence are removed", () => {
    const rs = silenceRemovals(regions([2, 3]), 6 * SEC, S);
    expect(rs.map((r) => [r.start_us, r.end_us, r.evidence])).toEqual([
      [0, 2 * SEC, "leading silence"],
      [3 * SEC, 6 * SEC, "trailing silence"],
    ]);
  });
});

describe("review flags", () => {
  const regions = (...pairs: [number, number][]): Region[] =>
    pairs.map(([a, b]) => ({ start_us: a * SEC, end_us: b * SEC }));

  it("I5: long leading or trailing silence is check", () => {
    const rs = silenceRemovals(regions([8, 9]), 20 * SEC, S);
    expect(rs.map((r) => [r.evidence, r.check])).toEqual([
      ["leading silence", true],
      ["trailing silence", true],
    ]);
  });

  it("I6: sound inside a silence removal is check", () => {
    const env = flat(10 * SEC);
    const words = [word("hello", 1, 1.5), word("again", 6, 6.5)];
    for (const w of words) for (let i = w.start_us / W; i < w.end_us / W; i++) env[i] = -20;
    for (let i = (3 * SEC) / W; i < (3.4 * SEC) / W; i++) env[i] = -25; // 400 ms of untranscribed sound
    const [r] = flagSound(silenceRemovals(regions([0, 2], [5.5, 7]), 10 * SEC, S), env, words, S);
    expect(r).toMatchObject({ check: true });
    expect(r?.evidence).toContain("sound inside");
  });

  it("I6: a short click inside a silence removal is not flagged", () => {
    const env = flat(10 * SEC);
    const words = [word("hello", 1, 1.5), word("again", 6, 6.5)];
    for (const w of words) for (let i = w.start_us / W; i < w.end_us / W; i++) env[i] = -20;
    for (let i = (3 * SEC) / W; i < (3.1 * SEC) / W; i++) env[i] = -25; // 100 ms
    const [r] = flagSound(silenceRemovals(regions([0, 2], [5.5, 7]), 10 * SEC, S), env, words, S);
    expect(r?.check).toBe(false);
  });
});

describe("energy", () => {
  it("rmsEnvelope gives dBFS per window with a -120 floor", () => {
    const pcm = new Int16Array(960).fill(0);
    pcm.fill(32767, 480);
    const env = rmsEnvelope(pcm, 1, 48_000, 10);
    expect(Array.from(env)).toEqual([-120, 0]);
  });

  it("quietestPoint prefers the window farthest from the word on a tie", () => {
    const env = flat(SEC);
    expect(quietestPoint(env, W, 100_000, 200_000, "early")).toBe(105_000);
    expect(quietestPoint(env, W, 100_000, 200_000, "late")).toBe(200_000);
  });
});
