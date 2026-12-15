import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  keptRanges,
  setRemoval,
  validateCutList,
  writeCutList,
} from "../../src/footage/cutlist.js";
import { footageSettings, settingsHash } from "../../src/footage/settings.js";
import { type CutList, FootageError, type Removal } from "../../src/footage/types.js";

const SEC = 1_000_000;
function removal(startS: number, endS: number, apply = true): Removal {
  return {
    id: "",
    kind: "silence",
    start_us: startS * SEC,
    end_us: endS * SEC,
    apply,
    confidence: "high",
    check: false,
    evidence: "pause",
  };
}
function cut(removals: Removal[]): CutList {
  return {
    schema_version: 1,
    source: {
      path: "talk.mp4",
      sha256: "a".repeat(64),
      duration_us: 10 * SEC,
      fps: "30/1",
      sample_rate: 48_000,
    },
    settings_hash: settingsHash(footageSettings()),
    transcript: { plugin: "stt_whisperx", version: "0.1.0", model: "m" },
    removals,
    notes: [],
  };
}

describe("cut list", () => {
  it("keptRanges is the complement of applied removals", () => {
    expect(keptRanges(cut([removal(2, 3), removal(5, 6)]))).toEqual([
      { start_us: 0, end_us: 2 * SEC },
      { start_us: 3 * SEC, end_us: 5 * SEC },
      { start_us: 6 * SEC, end_us: 10 * SEC },
    ]);
  });

  it("a removal with apply false stays in the kept ranges", () => {
    expect(keptRanges(cut([removal(2, 3, false)]))).toEqual([{ start_us: 0, end_us: 10 * SEC }]);
  });

  it("writeCutList is byte-stable and numbers removals by start", () => {
    const dir = mkdtempSync(join(tmpdir(), "cw-cut-"));
    const c = cut([removal(5, 6), removal(2, 3)]);
    writeCutList(join(dir, "a.json"), c);
    writeCutList(join(dir, "b.json"), { ...c, removals: [...c.removals].reverse() });
    const a = readFileSync(join(dir, "a.json"), "utf8");
    expect(a).toBe(readFileSync(join(dir, "b.json"), "utf8"));
    const parsed = validateCutList(JSON.parse(a));
    expect(parsed.removals.map((r) => [r.id, r.start_us])).toEqual([
      ["r1", 2 * SEC],
      ["r2", 5 * SEC],
    ]);
    expect(a.endsWith("}\n")).toBe(true);
  });

  it("validateCutList rejects overlapping or out-of-range removals", () => {
    const withIds = (rs: Removal[]) => cut(rs.map((r, i) => ({ ...r, id: `r${i + 1}` })));
    expect(() => validateCutList(withIds([removal(2, 4), removal(3, 5)]))).toThrow(FootageError);
    expect(() => validateCutList(withIds([removal(9, 11)]))).toThrow(FootageError);
    expect(() => validateCutList({ ...withIds([]), extra: 1 })).toThrow(FootageError);
  });

  it("setRemoval flips apply by id", () => {
    const c = validateCutList(cut([{ ...removal(2, 3), id: "r1" }]));
    expect(setRemoval(c, "r1", false).removals[0]?.apply).toBe(false);
    expect(() => setRemoval(c, "r9", false)).toThrow(FootageError);
  });

  it("an unknown --set key is rejected", () => {
    expect(() => footageSettings({ "gap.nope": "1" })).toThrow(FootageError);
    expect(footageSettings({ "gap.max_ms": "800" }).gap.max_ms).toBe(800);
  });
});
