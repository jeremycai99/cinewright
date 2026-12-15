import { execFileSync } from "node:child_process";
import { join } from "node:path";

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
