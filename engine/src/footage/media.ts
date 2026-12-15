import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { basename, dirname } from "node:path";
import { DEFAULT_LIMITS, dockerRunArgs, type RunResult, runDocker } from "@cinewright/plugin-sdk";
import { FootageError, type SourceInfo } from "./types.js";

/** Frame rates a measured average snaps to when within 1%. */
const STANDARD = ["24000/1001", "24/1", "25/1", "30000/1001", "30/1", "50/1", "60000/1001", "60/1"];

export async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Run ffmpeg or ffprobe of the render image with `inDir` read-only at /x/in and `outDir` at /x/out; the network is off. */
export async function renderTool(options: {
  image: string;
  entrypoint: "ffmpeg" | "ffprobe";
  inDir: string;
  outDir?: string;
  args: string[];
  timeoutMs?: number;
}): Promise<RunResult> {
  const name = `cinewright-footage-${randomUUID()}`;
  const user =
    typeof process.getuid === "function"
      ? { uid: process.getuid(), gid: process.getgid?.() ?? 0 }
      : undefined;
  const run = dockerRunArgs({
    image: options.image,
    name,
    mounts: [
      { source: options.inDir, target: "/x/in", readonly: true },
      ...(options.outDir ? [{ source: options.outDir, target: "/x/out", readonly: false }] : []),
    ],
    ...(user ? { user } : {}),
    limits: DEFAULT_LIMITS,
    entrypoint: options.entrypoint,
    command: options.args,
  });
  return runDocker(run, name, options.timeoutMs ?? 3_600_000);
}

function rate(r: string | undefined): number {
  const [n, d] = (r ?? "0/0").split("/").map(Number);
  return n && d ? n / d : 0;
}

/**
 * The rate to cut at. A constant-rate source keeps its exact `r_frame_rate`. A variable-rate one
 * (average more than 0.1% off `r_frame_rate`, as phones report a tick rate there) uses its average,
 * snapped to the nearest standard rate if within 1%, else to 1/1000 fps.
 */
export function nominalRate(
  avg: string | undefined,
  raw: string | undefined,
): { fps: string; vfr: boolean } {
  const a = rate(avg);
  const r = rate(raw);
  if (!a && !r) throw new FootageError("unreadable", "the video stream has no frame rate");
  const vfr = a > 0 && r > 0 && Math.abs(a - r) / r > 0.001;
  if (!vfr && r > 0) return { fps: raw as string, vfr };
  const measured = a || r;
  const off = (s: string) => Math.abs(rate(s) - measured) / rate(s);
  const std = [...STANDARD].sort((x, y) => off(x) - off(y))[0] as string;
  return { fps: off(std) < 0.01 ? std : `${Math.round(measured * 1000)}/1000`, vfr };
}

interface Probed {
  streams?: {
    codec_type?: string;
    avg_frame_rate?: string;
    r_frame_rate?: string;
    sample_rate?: string;
    channels?: number;
  }[];
  format?: { duration?: string };
}

/** What the renderer and the cut list need to know about a recording (ffprobe in the render image). */
export async function probe(video: string, image: string): Promise<SourceInfo> {
  if (!existsSync(video)) throw new FootageError("unreadable", `no such file: ${video}`);
  const r = await renderTool({
    image,
    entrypoint: "ffprobe",
    inDir: dirname(video),
    args: [
      "-v",
      "error",
      "-show_streams",
      "-show_format",
      "-of",
      "json",
      `/x/in/${basename(video)}`,
    ],
    timeoutMs: 300_000,
  });
  if (r.code !== 0)
    throw new FootageError(
      "unreadable",
      `cannot read ${video}: ${r.stderr.trim().split("\n").at(-1)}`,
    );
  const p = JSON.parse(r.stdout) as Probed;
  const v = p.streams?.find((s) => s.codec_type === "video");
  const a = p.streams?.find((s) => s.codec_type === "audio");
  if (!v) throw new FootageError("unreadable", `${video} has no video stream`);
  const duration = Number(p.format?.duration);
  if (!Number.isFinite(duration) || duration <= 0)
    throw new FootageError("unreadable", `${video} has no duration`);
  const nominal = nominalRate(v.avg_frame_rate, v.r_frame_rate);
  return {
    path: video,
    sha256: await sha256File(video),
    duration_us: Math.round(duration * 1e6),
    fps: nominal.fps,
    vfr: nominal.vfr,
    sample_rate: a ? Number(a.sample_rate) : 48_000,
    channels: a?.channels ?? 0,
    has_audio: a !== undefined,
  };
}

/**
 * The first audio stream as two mono s16 WAVs in `workDir`: `audio16k.wav` for STT and `audio.wav`
 * at the source rate for the energy scan. No audio stream is `no_audio`.
 */
export async function extractAudio(
  video: string,
  workDir: string,
  image: string,
): Promise<{ stt: string; source: string }> {
  const r = await renderTool({
    image,
    entrypoint: "ffmpeg",
    inDir: dirname(video),
    outDir: workDir,
    args: [
      ...["-nostdin", "-v", "error", "-y", "-i", `/x/in/${basename(video)}`],
      ...[
        "-map",
        "0:a:0",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        "-bitexact",
        "/x/out/audio16k.wav",
      ],
      ...["-map", "0:a:0", "-ac", "1", "-c:a", "pcm_s16le", "-bitexact", "/x/out/audio.wav"],
    ],
  });
  if (r.code !== 0) {
    if (/matches no streams/.test(r.stderr))
      throw new FootageError("no_audio", `${video} has no audio track`);
    throw new FootageError(
      "unreadable",
      `extracting the audio of ${video}: ${r.stderr.trim().split("\n").at(-1)}`,
    );
  }
  return { stt: `${workDir}/audio16k.wav`, source: `${workDir}/audio.wav` };
}
