import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type CleanOptions,
  cleanFootage,
  renderFootage,
  setFootageRemoval,
} from "../../src/footage/clean.js";
import { readCutList } from "../../src/footage/cutlist.js";
import type { SourceInfo, Word } from "../../src/footage/types.js";

const SEC = 1_000_000;

/** A mono s16 WAV at 48 kHz: quiet noise, loud where `loud` spans say. */
function wav(path: string, seconds: number, loud: [number, number][]): void {
  const rate = 48_000;
  const n = seconds * rate;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const on = loud.some(([a, z]) => t >= a && t < z);
    b.writeInt16LE(on ? Math.round(8000 * Math.sin(i / 7)) : (i % 3) - 1, 44 + i * 2);
  }
  writeFileSync(path, b);
}

/** Words of `lines` at 0.3 s each with 0.1 s gaps; `pause` seconds after each line. */
function speak(lines: [string, number][], startS: number): Word[] {
  const out: Word[] = [];
  let t = startS * SEC;
  for (const [text, pause] of lines) {
    const ws = text.split(" ");
    ws.forEach((w, i) => {
      out.push({ text: w, start_us: t, end_us: t + 300_000 });
      t += 300_000 + (i < ws.length - 1 ? 100_000 : 0);
    });
    t += pause * SEC;
  }
  return out;
}

let dir = "";
let video = "";
let info: SourceInfo;
let rendered: string[] = [];

function options(words: Word[], over: Partial<CleanOptions> = {}): CleanOptions {
  return {
    video,
    image: "render:test",
    stt: [],
    deps: {
      probe: async () => info,
      extractAudio: async (_v, work) => {
        const loud = words.map((w) => [w.start_us / SEC, w.end_us / SEC] as [number, number]);
        wav(join(work, "audio.wav"), 20, loud);
        writeFileSync(join(work, "audio16k.wav"), "x");
        return { stt: join(work, "audio16k.wav"), source: join(work, "audio.wav") };
      },
      transcribeAudio: async () => ({
        words,
        plugin: "stub_stt",
        version: "0.1.0",
        model: "stub",
        reused: false,
      }),
      renderCut: async (o) => {
        rendered.push(o.out);
        writeFileSync(o.out, "mp4");
      },
    },
    ...over,
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cw-clean-"));
  video = join(dir, "talk.mp4");
  writeFileSync(video, "video");
  info = {
    path: video,
    sha256: "b".repeat(64),
    duration_us: 20 * SEC,
    fps: "30/1",
    vfr: false,
    sample_rate: 48_000,
    channels: 1,
    has_audio: true,
  };
  rendered = [];
});

describe("cleanFootage", () => {
  it("writes cutlist.json and report.txt in <name>.cinewright", async () => {
    const words = speak(
      [
        ["Welcome to the show.", 3],
        ["Today we talk about bridges.", 1],
      ],
      1,
    );
    const r = await cleanFootage(options(words));
    expect(r.workDir).toBe(join(dir, "talk.cinewright"));
    const cut = readCutList(r.cutlist);
    expect(cut.source.sha256).toBe(info.sha256);
    expect(cut.removals.map((x) => x.evidence)).toEqual([
      "leading silence",
      expect.stringMatching(/ms pause$/),
      "trailing silence",
    ]);
    expect(readFileSync(r.report, "utf8")).toContain("REMOVED");
    expect(r.output).toBeUndefined();
    expect(rendered).toEqual([]);
  });

  it("a retake absorbs the silence removals inside it", async () => {
    const words = speak(
      [
        ["So the main", 3],
        ["So the main idea is simple.", 1],
      ],
      1,
    );
    const cut = readCutList((await cleanFootage(options(words))).cutlist);
    const retake = cut.removals.find((x) => x.kind === "retake");
    expect(retake).toBeDefined();
    const inside = cut.removals.filter(
      (x) =>
        x.kind === "silence" &&
        x.start_us < (retake?.end_us ?? 0) &&
        x.end_us > (retake?.start_us ?? 0),
    );
    expect(inside).toEqual([]);
    // the retake cut keeps a lead pad before the kept take's first word
    expect(retake?.end_us).toBeLessThan(words[3]?.start_us ?? 0);
    expect(retake?.end_us).toBeGreaterThanOrEqual((words[3]?.start_us ?? 0) - 100_000);
  });

  it("--yes applies medium removals and renders", async () => {
    const words = speak(
      [
        ["So the next thing is speed.", 1],
        ["So the next thing is cost, which matters.", 1],
      ],
      1,
    );
    const r = await cleanFootage(options(words, { yes: true }));
    const cut = readCutList(r.cutlist);
    expect(cut.removals.find((x) => x.kind === "retake")).toMatchObject({
      confidence: "medium",
      apply: true,
    });
    expect(r.output).toBe(join(dir, "talk.clean.mp4"));
    expect(rendered).toEqual([join(dir, "talk.clean.mp4")]);
  });

  it("I7: --set reaches the render", async () => {
    let fade = 0;
    const o = options(speak([["Hello there.", 1]], 1), {
      yes: true,
      set: { "join.fade_ms": "20" },
    });
    const deps = o.deps ?? {};
    await cleanFootage({
      ...o,
      deps: {
        ...deps,
        renderCut: async (r) => {
          fade = r.s.join.fade_ms;
          writeFileSync(r.out, "mp4");
        },
      },
    });
    expect(fade).toBe(20);
  });

  it("no words is FootageError no_speech", async () => {
    await expect(cleanFootage(options([]))).rejects.toMatchObject({ code: "no_speech" });
  });

  it("render refuses a changed source", async () => {
    const r = await cleanFootage(options(speak([["Hello there.", 1]], 1)));
    info = { ...info, sha256: "c".repeat(64) };
    await expect(
      renderFootage({ video, image: "render:test", deps: options([]).deps ?? {} }),
    ).rejects.toMatchObject({ code: "source_changed" });
    expect(existsSync(join(r.workDir, "cutlist.json"))).toBe(true);
  });

  it("render refuses an existing output without force", async () => {
    await cleanFootage(options(speak([["Hello there.", 1]], 1)));
    writeFileSync(join(dir, "talk.clean.mp4"), "old");
    const deps = options([]).deps ?? {};
    await expect(renderFootage({ video, image: "render:test", deps })).rejects.toMatchObject({
      code: "exists",
    });
    expect(await renderFootage({ video, image: "render:test", deps, force: true })).toBe(
      join(dir, "talk.clean.mp4"),
    );
  });

  it("set flips a removal and rewrites the report", async () => {
    const r = await cleanFootage(
      options(
        speak(
          [
            ["Hello there.", 3],
            ["Bye now.", 1],
          ],
          1,
        ),
      ),
    );
    setFootageRemoval(r.workDir, "r2", false);
    expect(readCutList(r.cutlist).removals[1]?.apply).toBe(false);
    expect(readFileSync(r.report, "utf8")).toMatch(/r2 .*apply: no/);
  });
});
