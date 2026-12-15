import { describe, expect, it } from "vitest";
import { nominalRate } from "../../src/footage/media.js";
import { sttTimeoutMs } from "../../src/footage/transcript.js";

describe("nominalRate", () => {
  it("I1: a constant-rate source keeps its exact r_frame_rate", () => {
    expect(nominalRate("2998/100", "30/1")).toEqual({ fps: "30/1", vfr: false });
    expect(nominalRate("30000/1001", "30000/1001")).toEqual({ fps: "30000/1001", vfr: false });
  });

  it("a variable-rate source snaps its average to the nearest standard rate", () => {
    expect(nominalRate("2992/100", "30/1")).toEqual({ fps: "30000/1001", vfr: true }); // 29.92 is nearer 29.97
    expect(nominalRate("29995/1000", "60/1")).toEqual({ fps: "30/1", vfr: true });
    expect(nominalRate("1497/50", "120/1")).toEqual({ fps: "30000/1001", vfr: true });
  });
});

describe("sttTimeoutMs", () => {
  it("I3: the transcription time limit grows with the recording", () => {
    expect(sttTimeoutMs(60_000_000)).toBe(3_600_000);
    expect(sttTimeoutMs(2 * 3_600_000_000)).toBeGreaterThanOrEqual(6 * 3_600_000);
  });
});
