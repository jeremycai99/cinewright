import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { keptRanges } from "../../src/footage/cutlist.js";
import { probe } from "../../src/footage/media.js";
import { renderCut, segments } from "../../src/footage/render.js";
import { footageSettings } from "../../src/footage/settings.js";
import type { CutList, Removal, SourceInfo } from "../../src/footage/types.js";
import { makeClip } from "./clips.js";

const run = process.env.CINEWRIGHT_CONTAINER_TESTS === "1";
const IMAGE = process.env.CINEWRIGHT_IMAGE ?? "cinewright-render:dev";
const S = footageSettings();

/** Run a shell pipeline in the render image over `file`'s folder; returns stdout. */
function inImage(file: string, script: string): string {
  return execFileSync("docker", [
    ...["run", "--rm", "--network", "none", "--platform", "linux/amd64"],
    ...[
      "--mount",
      `type=bind,source=${dirname(file)},target=/x,readonly`,
      "--entrypoint",
      "sh",
      IMAGE,
    ],
    ...["-c", script.replaceAll("$F", `/x/${basename(file)}`)],
  ])
    .toString()
    .trim();
}
const frames = (f: string) =>
  Number(
    inImage(
      f,
      "ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 $F",
    ),
  );
const samples = (f: string) =>
  Number(inImage(f, "ffmpeg -v error -i $F -map 0:a:0 -f s16le -ac 1 - | wc -c")) / 2;
const hashes = (f: string) =>
  inImage(
    f,
    "ffmpeg -v error -i $F -map 0:v:0 -f framemd5 - | sha256sum; ffmpeg -v error -i $F -map 0:a:0 -f s16le - | sha256sum",
  );

function cutOf(info: SourceInfo, removals: Removal[]): CutList {
  return {
    schema_version: 1,
    source: {
      path: info.path,
      sha256: info.sha256,
      duration_us: info.duration_us,
      fps: info.fps,
      sample_rate: info.sample_rate,
    },
    settings_hash: "x",
    transcript: { plugin: "p", version: "v", model: "m" },
    removals,
    notes: [],
  };
}
function cuts(count: number, every: number, length: number): Removal[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `r${i + 1}`,
    kind: "silence" as const,
    start_us: Math.round((i + 1) * every),
    end_us: Math.round((i + 1) * every + length),
    apply: true,
    confidence: "high" as const,
    check: false,
    evidence: "test",
  }));
}

describe.skipIf(!run)("footage render in the render image", () => {
  let dir = "";
  let src = "";
  let info: SourceInfo;
  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "cw-render-")));
    src = makeClip(dir, "src.mp4", true, 60);
    info = await probe(src, IMAGE);
  }, 600_000);

  it("output length equals the sum of kept frames", async () => {
    const cut = cutOf(info, cuts(5, 9_000_000, 1_500_000));
    const out = join(dir, "five.mp4");
    await renderCut({ video: src, out, cut, info, s: S, image: IMAGE, preview: false });
    const want = segments(keptRanges(cut), info.fps, info.sample_rate).reduce(
      (n, s) => n + s.end_frame - s.start_frame,
      0,
    );
    expect(frames(out)).toBe(want);
  }, 600_000);

  it("40 cuts keep audio and video lengths equal to the frame", async () => {
    const cut = cutOf(info, cuts(40, 1_400_000, 500_000));
    const out = join(dir, "forty.mp4");
    await renderCut({ video: src, out, cut, info, s: S, image: IMAGE, preview: false });
    const video = frames(out) / 30;
    const audio = samples(out) / info.sample_rate;
    expect(Math.abs(video - audio)).toBeLessThanOrEqual(1 / 30 + 1024 / info.sample_rate);
  }, 600_000);

  it("two renders give identical framemd5 and PCM hashes", async () => {
    const cut = cutOf(info, cuts(3, 12_000_000, 2_000_000));
    const a = join(dir, "a.mp4");
    const b = join(dir, "b.mp4");
    await renderCut({ video: src, out: a, cut, info, s: S, image: IMAGE, preview: false });
    await renderCut({ video: src, out: b, cut, info, s: S, image: IMAGE, preview: false });
    expect(hashes(a)).toBe(hashes(b));
  }, 600_000);

  it("a failed ffmpeg leaves no output file and throws FootageError render_failed", async () => {
    const out = join(dir, "bad", "bad.mp4");
    execFileSync("mkdir", ["-p", dirname(out)]);
    const bad = { ...S, encode: { ...S.encode, codec: "no_such_codec" } };
    await expect(
      renderCut({
        video: src,
        out,
        cut: cutOf(info, []),
        info,
        s: bad,
        image: IMAGE,
        preview: false,
      }),
    ).rejects.toMatchObject({ code: "render_failed" });
    expect(existsSync(out)).toBe(false);
    expect(readdirSync(dirname(out))).toEqual([]);
  }, 600_000);
});
