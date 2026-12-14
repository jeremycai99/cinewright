import { describe, expect, it } from "vitest";
import { apply } from "../../../engine/test/helpers.js";
import { envelope, gainAt } from "../src/envelope.js";
import { premixGraph } from "../src/graph.js";
import { parseEbur128 } from "../src/measure.js";
import { planMix, typingSamples } from "../src/plan.js";
import { mixKey } from "../src/render.js";
import { mixProject, NEUTRAL, solve } from "./project.js";

const lin = (db: number) => 10 ** (db / 20);

describe("planMix", () => {
  it("places each take at its line's start, in samples on the project timeline", async () => {
    const store = await mixProject();
    const solved = solve(store);
    const plan = planMix({ ir: store.ir(), deliverableId: "web_landscape", pack: NEUTRAL, solved });
    const take = plan.clips.find((c) => c.bus === "voice" && c.asset.startsWith("take_b01.l01_"));
    // 1600 samples per frame at 48 kHz and 30 fps.
    expect(take).toMatchObject({
      start: (solved.table.lines["b01.l01"]?.start ?? -1) * 1600,
      trim: 0,
    });
    expect(plan.length).toBe(solved.frames * 1600);
  });

  it("trims a take that would start before the timeline", async () => {
    const store = await mixProject();
    const solved = solve(store);
    const l01 = solved.table.lines["b01.l01"];
    if (l01) l01.start = -3;
    const plan = planMix({ ir: store.ir(), deliverableId: "web_landscape", pack: NEUTRAL, solved });
    const take = plan.clips.find((c) => c.asset.startsWith("take_b01.l01_"));
    expect(take).toMatchObject({ start: 0, trim: 4800 });
  });

  it("offsets a second sequence's clips by its start", async () => {
    const store = await mixProject();
    const solved = solve(store);
    const plan = planMix({ ir: store.ir(), deliverableId: "web_landscape", pack: NEUTRAL, solved });
    const take = plan.clips.find((c) => c.asset.startsWith("take_b01.l03_"));
    const seqB = solved.sequences.seq_b?.start ?? -1;
    expect(seqB).toBeGreaterThan(0);
    expect(take?.start).toBe((seqB + (solved.table.lines["b01.l03"]?.start ?? 0)) * 1600);
  });

  it("fills the first sequence with its bed, and the second has none", async () => {
    const store = await mixProject();
    const solved = solve(store);
    const plan = planMix({ ir: store.ir(), deliverableId: "web_landscape", pack: NEUTRAL, solved });
    const beds = plan.clips.filter((c) => c.bus === "music");
    expect(beds).toHaveLength(1);
    expect(beds[0]).toMatchObject({
      start: 0,
      length: (solved.sequences.seq_a?.frames ?? 0) * 1600,
      loop: false,
    });
    expect(plan.targets).toEqual({ integrated_lufs: -14, tolerance_lu: 1, true_peak_dbtp: -1 });
  });
});

describe("the duck envelope", () => {
  it("reaches the bus gain plus the pack's depth during speech, with linear ramps", async () => {
    const store = await mixProject();
    const plan = planMix({
      ir: store.ir(),
      deliverableId: "web_landscape",
      pack: NEUTRAL,
      solved: solve(store),
    });
    const span = plan.duck.spans[0];
    if (!span) throw new Error("no span");
    // Neutral: music bus -8 dB, depth -12 dB, attack 120 ms, release 600 ms.
    expect(span.gain_db).toBe(-20);
    expect(plan.duck.attack).toBe(5760);
    const mid = Math.floor((span.start + span.end) / 2);
    expect(gainAt(plan.duck, mid)).toBeCloseTo(lin(-20), 12);
    expect(gainAt(plan.duck, span.start - plan.duck.attack - 1)).toBeCloseTo(lin(-8), 12);
    expect(gainAt(plan.duck, span.start - plan.duck.attack / 2)).toBeCloseTo(
      (lin(-8) + lin(-20)) / 2,
      12,
    );
    const env = envelope(plan);
    expect(env).toHaveLength(plan.length);
    expect(env[mid]).toBe(Math.fround(lin(-20)));
  });
});

describe("the mix key", () => {
  it("changes with any plan input and with the render image", async () => {
    const store = await mixProject();
    const plan = planMix({
      ir: store.ir(),
      deliverableId: "web_landscape",
      pack: NEUTRAL,
      solved: solve(store),
    });
    const k = mixKey(plan, "sha256:image-a");
    expect(mixKey(structuredClone(plan), "sha256:image-a")).toBe(k);
    expect(mixKey(plan, "sha256:image-b")).not.toBe(k);
    const moved = structuredClone(plan);
    (moved.clips[0] as { start: number }).start += 1;
    expect(mixKey(moved, "sha256:image-a")).not.toBe(k);
    expect(
      mixKey({ ...plan, duck: { ...plan.duck, attack: plan.duck.attack + 1 } }, "sha256:image-a"),
    ).not.toBe(k);
  });
});

describe("premixGraph and parseEbur128", () => {
  it("builds one chain per clip, multiplies the music by the envelope, and cuts to the mix length", async () => {
    const store = await mixProject();
    const plan = planMix({
      ir: store.ir(),
      deliverableId: "web_landscape",
      pack: NEUTRAL,
      solved: solve(store),
    });
    const { inputs, filter } = premixGraph(plan);
    expect(inputs.filter((a) => a === "-i")).toHaveLength(plan.clips.length + 1);
    expect(filter).toContain("amultiply[mus]");
    expect(filter).toContain(`atrim=end_sample=${plan.length}`);
    expect(filter).toContain("pan=stereo|c0=c0|c1=c0");
  });

  it("reads the summary's integrated loudness and true peak", () => {
    const stderr =
      "[Parsed_ebur128_0 @ 0x1] t: 1 M: -20\n[Parsed_ebur128_0] Summary:\n\n  Integrated loudness:\n    I:         -14.2 LUFS\n    Threshold: -24.4 LUFS\n\n  True peak:\n    Peak:       -1.0 dBFS\n";
    expect(parseEbur128(stderr)).toEqual({ integrated_lufs: -14.2, true_peak_dbtp: -1 });
    expect(parseEbur128("Summary:\n I: -inf LUFS\n Peak: -inf dBFS").integrated_lufs).toBe(
      Number.NEGATIVE_INFINITY,
    );
  });
});

describe("babble (M8.4m)", () => {
  it("starts a sound effect tied to a line at that line's start, not the scene's", async () => {
    const store = await mixProject({ music: false });
    await apply(store, [
      {
        op: "insert",
        entity: "demo",
        path: "/assets",
        value: {
          id: "sfx_babble_l02",
          hash: `sha256:${"a".repeat(64)}`,
          media_type: "audio/wav",
          bytes: 96044,
          role: "sfx",
          scene: "s01",
          line: "b01.l02",
          provenance: { provider: "library-audio", model: "library:babble_narrator" },
          license: { terms: "CC0-1.0", commercial_use: true },
          audio: { sample_rate: 48000, channels: 1, samples: 48000 },
        },
      },
    ]);
    const solved = solve(store);
    const plan = planMix({ ir: store.ir(), deliverableId: "web_landscape", pack: NEUTRAL, solved });
    const clip = plan.clips.find((c) => c.asset === "sfx_babble_l02");
    expect(clip?.start).toBe((solved.table.lines["b01.l02"]?.start ?? -1) * 1600);
  });

  it("ducks the music under babble the way it ducks under a voiced line (M8.4r)", async () => {
    const store = await mixProject();
    // the second line is not voiced: it babbles instead
    await apply(store, [
      { op: "unset", entity: "b01.l02", path: "/take" },
      {
        op: "insert",
        entity: "demo",
        path: "/assets",
        value: {
          id: "sfx_babble_l02",
          hash: `sha256:${"a".repeat(64)}`,
          media_type: "audio/wav",
          bytes: 96044,
          role: "sfx",
          scene: "s01",
          line: "b01.l02",
          provenance: { provider: "library-audio", model: "library:babble_narrator" },
          license: { terms: "CC0-1.0", commercial_use: true },
          audio: { sample_rate: 48000, channels: 1, samples: 48000 },
        },
      },
    ]);
    const solved = solve(store);
    // as in a voiceless project, where a line's hold comes from its text
    solved.table.lines["b01.l02"] = { start: 60, end: 100, words: [] };
    const plan = planMix({ ir: store.ir(), deliverableId: "web_landscape", pack: NEUTRAL, solved });
    const clip = plan.clips.find((c) => c.asset === "sfx_babble_l02");
    if (!clip) throw new Error("no babble clip");
    const span = plan.duck.spans.find((s) => s.start === clip.start);
    // Neutral: music bus -8 dB plus depth -12 dB, for as long as the babble plays.
    expect(span).toEqual({ start: clip.start, end: clip.start + clip.length, gain_db: -20 });
  });

  it("does not duck under a sound effect that is not tied to a line", async () => {
    const store = await mixProject();
    const before = planMix({
      ir: store.ir(),
      deliverableId: "web_landscape",
      pack: NEUTRAL,
      solved: solve(store),
    });
    await apply(store, [
      {
        op: "insert",
        entity: "demo",
        path: "/assets",
        value: {
          id: "sfx_door",
          hash: `sha256:${"b".repeat(64)}`,
          media_type: "audio/wav",
          bytes: 96044,
          role: "sfx",
          scene: "s01",
          provenance: { provider: "library-audio", model: "library:door" },
          license: { terms: "CC0-1.0", commercial_use: true },
          audio: { sample_rate: 48000, channels: 1, samples: 48000 },
        },
      },
    ]);
    const after = planMix({
      ir: store.ir(),
      deliverableId: "web_landscape",
      pack: NEUTRAL,
      solved: solve(store),
    });
    expect(after.duck.spans).toEqual(before.duck.spans);
  });

  it("plays babble only while the line types out, looping a short sound", () => {
    // 40 characters at 30 ms each, at 48 kHz.
    expect(typingSamples("x".repeat(40), 30, 48000)).toBe(57600);
  });
});

describe("ambience (M8.4s)", () => {
  it("loops a scene's ambience for the whole scene, fading in and out, without ducking", async () => {
    const store = await mixProject();
    const before = planMix({
      ir: store.ir(),
      deliverableId: "web_landscape",
      pack: NEUTRAL,
      solved: solve(store),
    });
    await apply(store, [
      {
        op: "insert",
        entity: "demo",
        path: "/assets",
        value: {
          id: "sfx_birds",
          hash: `sha256:${"c".repeat(64)}`,
          media_type: "audio/wav",
          bytes: 96044,
          role: "sfx",
          scene: "s01",
          ambience: true,
          provenance: { provider: "library-audio", model: "library:birds" },
          license: { terms: "CC0-1.0", commercial_use: true },
          audio: { sample_rate: 48000, channels: 1, samples: 24000 },
        },
      },
    ]);
    const solved = solve(store);
    const plan = planMix({ ir: store.ir(), deliverableId: "web_landscape", pack: NEUTRAL, solved });
    const clip = plan.clips.find((c) => c.asset === "sfx_birds");
    const span = solved.scenes.s01;
    const seq = solved.sequences.seq_a;
    if (!clip || !span || !seq) throw new Error("missing");
    const at = (frame: number) => (frame * 48000) / 30;
    expect(clip.bus).toBe("sfx");
    expect(clip.start).toBe(Math.floor(at(seq.start + span.start)));
    expect(clip.length).toBe(Math.floor(at(seq.start + span.end)) - clip.start);
    expect(clip.loop).toBe(true);
    expect(clip.fade).toBe(plan.bed_fade);
    expect(plan.duck.spans).toEqual(before.duck.spans);
    const { filter } = premixGraph(plan);
    const i = plan.clips.indexOf(clip);
    const chain = filter.split(";").find((part) => part.startsWith(`[${i}:a]`)) ?? "";
    expect(chain).toContain(`afade=t=in:start_sample=0:nb_samples=${plan.bed_fade}`);
    expect(chain).toContain(
      `afade=t=out:start_sample=${clip.length - plan.bed_fade}:nb_samples=${plan.bed_fade}`,
    );
  });
});
