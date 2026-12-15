import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { extractAudio, probe } from "../../src/footage/media.js";
import { FootageError } from "../../src/footage/types.js";

// Needs Docker and the render image: CINEWRIGHT_CONTAINER_TESTS=1, CINEWRIGHT_IMAGE.
const run = process.env.CINEWRIGHT_CONTAINER_TESTS === "1";
const IMAGE = process.env.CINEWRIGHT_IMAGE ?? "cinewright-render:dev";

/** Make a test clip with FFmpeg in the render image: 5 s of testsrc2, with or without a 1 kHz tone. */
export function makeClip(dir: string, name: string, audio: boolean, seconds = 5): string {
  execFileSync("docker", [
    ...["run", "--rm", "--network", "none", "--platform", "linux/amd64"],
    ...["--mount", `type=bind,source=${dir},target=/out`, "--entrypoint", "ffmpeg", IMAGE],
    ...[
      "-nostdin",
      "-v",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      `testsrc2=size=320x240:rate=30:duration=${seconds}`,
    ],
    ...(audio
      ? ["-f", "lavfi", "-i", `sine=frequency=1000:sample_rate=48000:duration=${seconds}`]
      : []),
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p"],
    ...(audio ? ["-c:a", "aac", "-ac", "2"] : []),
    `/out/${name}`,
  ]);
  return join(dir, name);
}

describe.skipIf(!run)("footage media in the render image", () => {
  let dir = "";
  let withAudio = "";
  let silent = "";
  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "cw-media-")));
    withAudio = makeClip(dir, "clip.mp4", true);
    silent = makeClip(dir, "silent.mp4", false);
  }, 300_000);

  it("probe reads fps, duration and audio", async () => {
    const info = await probe(withAudio, IMAGE);
    expect(info).toMatchObject({
      fps: "30/1",
      vfr: false,
      sample_rate: 48_000,
      channels: 2,
      has_audio: true,
    });
    expect(Math.abs(info.duration_us - 5_000_000)).toBeLessThanOrEqual(34_000);
    expect(info.sha256).toMatch(/^[0-9a-f]{64}$/);
  }, 300_000);

  it("a video with no audio is no_audio", async () => {
    expect((await probe(silent, IMAGE)).has_audio).toBe(false);
    const work = realpathSync(mkdtempSync(join(tmpdir(), "cw-work-")));
    await expect(extractAudio(silent, work, IMAGE)).rejects.toMatchObject({ code: "no_audio" });
    await expect(extractAudio(silent, work, IMAGE)).rejects.toBeInstanceOf(FootageError);
  }, 300_000);

  it("extractAudio writes 16 kHz mono and source-rate mono", async () => {
    const work = realpathSync(mkdtempSync(join(tmpdir(), "cw-work-")));
    const { stt, source } = await extractAudio(withAudio, work, IMAGE);
    const header = (p: string) => {
      const b = readFileSync(p);
      return { channels: b.readUInt16LE(22), rate: b.readUInt32LE(24), bits: b.readUInt16LE(34) };
    };
    expect(header(stt)).toEqual({ channels: 1, rate: 16_000, bits: 16 });
    expect(header(source)).toEqual({ channels: 1, rate: 48_000, bits: 16 });
  }, 300_000);
});
