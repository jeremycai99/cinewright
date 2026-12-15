import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { type CleanResult, cleanFootage } from "../../src/footage/clean.js";
import { keptRanges, readCutList } from "../../src/footage/cutlist.js";
import { segments } from "../../src/footage/render.js";
import type { CutList } from "../../src/footage/types.js";
import { findPlugins } from "../../src/plugins/registry.js";

// Needs Docker, the render image and the audio image:
// CINEWRIGHT_CONTAINER_TESTS=1, CINEWRIGHT_IMAGE, CINEWRIGHT_AUDIO_IMAGE.
const run = process.env.CINEWRIGHT_CONTAINER_TESTS === "1";
const IMAGE = process.env.CINEWRIGHT_IMAGE ?? "cinewright-render:dev";
const AUDIO = process.env.CINEWRIGHT_AUDIO_IMAGE ?? "cinewright-audio:dev";
const PLUGINS = fileURLToPath(new URL("../../../plugins/", import.meta.url));
const SEC = 1_000_000;

// [text, seconds of silence after it]; clip 2 is a false start, clip 3 the apology. Each clip is
// trimmed to its audible speech, so the recorded bounds are where speech starts and ends.
const CLIPS: [string, number][] = [
  ["Welcome to the footage cleaning test.", 0.4],
  ["The main idea of this", 0.3],
  ["sorry, let me start again.", 0.4],
  ["The main idea of this project is simple.", 3],
  ["We remove the silence and keep the last take.", 8],
  ["Thanks for watching.", 1],
];
const LEAD = 1; // seconds of silence before the first clip
const SCRIPT = [CLIPS[0], CLIPS[3], CLIPS[4], CLIPS[5]].map((c) => c?.[0]).join("\n");

const SYNTH = `
import json, wave, numpy as np, torch
from kokoro import KModel, KPipeline
torch.manual_seed(1234); torch.set_num_threads(1)
d = "/opt/models/kokoro-82m"
m = KModel(repo_id="hexgrad/Kokoro-82M", config=f"{d}/config.json", model=f"{d}/kokoro-v1_0.pth").eval()
p = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M", model=m)
clips = ${JSON.stringify(CLIPS)}
rate = 24000
out = [np.zeros(int(${LEAD} * rate), dtype=np.float32)]
bounds = []
t = ${LEAD}
for text, gap in clips:
    a = np.concatenate([r.audio.numpy() for r in p(text, voice=f"{d}/voices/af_heart.pt")])
    loud = np.nonzero(np.abs(a) > 0.01)[0]  # Kokoro pads each clip; keep only the speech
    a = a[loud[0]:loud[-1] + 1]
    bounds.append([t, t + len(a) / rate]); t += len(a) / rate + gap
    out += [a, np.zeros(int(gap * rate), dtype=np.float32)]
a = np.concatenate(out)
w = wave.open("/out/speech.wav", "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
w.writeframes((np.clip(a, -1, 1) * 32767).astype("<i2").tobytes()); w.close()
json.dump(bounds, open("/out/bounds.json", "w"))
`;

function docker(image: string, dir: string, entrypoint: string, args: string[]): void {
  execFileSync("docker", [
    ...["run", "--rm", "--network", "none", "--platform", "linux/amd64"],
    ...[
      "--mount",
      `type=bind,source=${dir},target=/out`,
      "--entrypoint",
      entrypoint,
      image,
      ...args,
    ],
  ]);
}

describe.skipIf(!run)("footage clean end to end", () => {
  let dir = "";
  let video = "";
  let bounds: [number, number][] = [];
  let first: CleanResult;
  let firstCut: CutList;
  const near = (us: number, s: number, before = 0.3, after = 0.15) =>
    us >= (s - before) * SEC && us <= (s + after) * SEC;

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "cw-e2e-")));
    docker(AUDIO, dir, "python", ["-c", SYNTH]);
    bounds = JSON.parse(readFileSync(join(dir, "bounds.json"), "utf8"));
    docker(IMAGE, dir, "ffmpeg", [
      ...["-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30"],
      ...["-i", "/out/speech.wav", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p"],
      ...["-c:a", "aac", "-ar", "48000", "/out/talk.mp4"],
    ]);
    video = join(dir, "talk.mp4");
    writeFileSync(join(dir, "script.txt"), SCRIPT);
    const stt = await findPlugins("stt", [PLUGINS]);
    first = await cleanFootage({ video, image: IMAGE, stt, env: process.env, yes: true });
    firstCut = readCutList(first.cutlist);
  }, 1_800_000);

  const clip = (i: number) => bounds[i] as [number, number];

  it("unscripted: one high retake covering the false start and the apology", () => {
    const retakes = firstCut.removals.filter((r) => r.kind === "retake");
    expect(retakes, JSON.stringify(firstCut.removals, null, 1)).toHaveLength(1);
    expect(retakes[0]?.confidence).toBe("high");
    expect(near(retakes[0]?.start_us ?? -1, clip(1)[0])).toBe(true);
    expect(near(retakes[0]?.end_us ?? -1, clip(3)[0])).toBe(true);
  });

  it("the 3 s pause is tightened, the 8 s pause is tightened and check", () => {
    const pause = (after: number) =>
      firstCut.removals.find(
        (r) => r.kind === "silence" && near(r.start_us, clip(after)[1], 0.1, 0.5),
      );
    expect(pause(3)).toMatchObject({ apply: true, check: false });
    expect(pause(4)).toMatchObject({ apply: true, check: true });
    expect((pause(4)?.end_us ?? 0) - (pause(4)?.start_us ?? 0)).toBeGreaterThan(7 * SEC);
  });

  it("render length equals kept frames and passes the sync check", () => {
    const out = first.output as string;
    const probe = (entries: string, stream: string) =>
      execFileSync("docker", [
        ...["run", "--rm", "--network", "none", "--platform", "linux/amd64"],
        ...[
          "--mount",
          `type=bind,source=${dir},target=/x,readonly`,
          "--entrypoint",
          "ffprobe",
          IMAGE,
        ],
        ...["-v", "error", "-count_frames", "-select_streams", stream, "-show_entries", entries],
        ...["-of", "csv=p=0", `/x/${out.split("/").at(-1)}`],
      ])
        .toString()
        .trim();
    const want = segments(
      keptRanges(firstCut),
      firstCut.source.fps,
      firstCut.source.sample_rate,
    ).reduce((n, s) => n + s.end_frame - s.start_frame, 0);
    expect(Number(probe("stream=nb_read_frames", "v:0"))).toBe(want);
    const audio = Number(probe("stream=duration", "a:0"));
    expect(Math.abs(audio - want / 30)).toBeLessThanOrEqual(1 / 30 + 1024 / 48_000);
  });

  it("scripted: the same retake and no notes", async () => {
    const work = join(dir, "scripted.cinewright");
    mkdirSync(work);
    copyFileSync(join(first.workDir, "transcript.json"), join(work, "transcript.json"));
    const r = await cleanFootage({
      video,
      workDir: work,
      script: join(dir, "script.txt"),
      image: IMAGE,
      stt: [],
      env: process.env,
    });
    const cut = readCutList(r.cutlist);
    const retakes = cut.removals.filter((x) => x.kind === "retake");
    expect(retakes, JSON.stringify(cut, null, 1)).toHaveLength(1);
    expect(near(retakes[0]?.start_us ?? -1, clip(1)[0])).toBe(true);
    expect(near(retakes[0]?.end_us ?? -1, clip(3)[0])).toBe(true);
    expect(cut.notes).toEqual([]);
  }, 600_000);

  it("a second run reuses the transcript and writes a byte-identical cutlist", async () => {
    const before = readFileSync(first.cutlist, "utf8");
    const r = await cleanFootage({
      video,
      image: IMAGE,
      stt: [],
      env: process.env,
      yes: true,
      force: true,
    });
    expect(readFileSync(r.cutlist, "utf8")).toBe(before);
  }, 900_000);
});
