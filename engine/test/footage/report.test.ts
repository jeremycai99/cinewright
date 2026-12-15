import { describe, expect, it } from "vitest";
import { formatReport } from "../../src/footage/report.js";
import type { CutList, Removal, Word } from "../../src/footage/types.js";

const SEC = 1_000_000;
function removal(id: string, startS: number, endS: number, over: Partial<Removal> = {}): Removal {
  return {
    id,
    kind: "silence",
    start_us: startS * SEC,
    end_us: endS * SEC,
    apply: true,
    confidence: "high",
    check: false,
    evidence: "pause",
    ...over,
  };
}
const CUT: CutList = {
  schema_version: 1,
  source: {
    path: "/m/talk.mp4",
    sha256: "a".repeat(64),
    duration_us: 100 * SEC,
    fps: "30/1",
    sample_rate: 48_000,
  },
  settings_hash: "h",
  transcript: { plugin: "stt_whisperx", version: "0.1.0", model: "m" },
  removals: [
    removal("r1", 0, 2, { evidence: "leading silence" }),
    removal("r2", 10, 18, {
      kind: "retake",
      confidence: "medium",
      apply: false,
      check: true,
      evidence: "restarted: x",
    }),
    removal("r3", 30, 37, { check: true, evidence: "7000 ms pause" }),
  ],
  notes: [{ at_us: 50 * SEC, text: "line 3 never delivered in full", check: true }],
};
const WORDS: Word[] = [
  { text: "before", start_us: 9 * SEC, end_us: 9.5 * SEC },
  { text: "flubbed", start_us: 10.5 * SEC, end_us: 11 * SEC },
  { text: "after", start_us: 18.2 * SEC, end_us: 18.6 * SEC },
];

describe("formatReport", () => {
  const text = formatReport(CUT, WORDS);

  it("check items come first", () => {
    const check = text.indexOf("CHECK");
    const removed = text.indexOf("REMOVED");
    expect(check).toBeGreaterThan(-1);
    expect(removed).toBeGreaterThan(check);
    const r2 = text.indexOf("r2 ");
    expect(r2).toBeGreaterThan(check);
    expect(r2).toBeLessThan(removed);
    expect(text.slice(check, removed)).toContain("line 3 never delivered in full");
    expect(text.slice(check, removed)).toContain('cut: "flubbed"');
    expect(text.slice(removed)).toContain("r1 ");
  });

  it("totals add up: source − removed = cleaned", () => {
    // applied: r1 2 s + r3 7 s = 9 s; r2 is not applied
    expect(text).toContain("Source 1:40.0");
    expect(text).toContain("Cleaned 1:31.0");
    expect(text).toContain("Removed 0:09.0 (silence 0:09.0, retakes 0:00.0)");
  });
});
