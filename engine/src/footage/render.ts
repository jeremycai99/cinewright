import { existsSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { keptRanges } from "./cutlist.js";
import { renderTool } from "./media.js";
import {
  type CutList,
  FootageError,
  type FootageSettings,
  type Region,
  type SourceInfo,
} from "./types.js";

export interface Segment {
  start_frame: number;
  end_frame: number;
  start_sample: number;
  end_sample: number;
}

function ratio(fps: string): [number, number] {
  const [num, den] = fps.split("/").map(Number);
  return [num as number, den as number];
}

/**
 * Kept ranges as whole frames, with samples derived from the frames (not from the µs times), so
 * each segment's audio is exactly as long as its picture and many cuts cannot drift.
 */
export function segments(kept: readonly Region[], fps: string, sampleRate: number): Segment[] {
  const [num, den] = ratio(fps);
  const frame = (us: number) => Math.round((us * num) / (den * 1e6));
  const sample = (f: number) => Math.round((f * sampleRate * den) / num);
  return kept
    .map((r) => ({ start_frame: frame(r.start_us), end_frame: frame(r.end_us) }))
    .filter((r) => r.end_frame > r.start_frame)
    .map((r) => ({ ...r, start_sample: sample(r.start_frame), end_sample: sample(r.end_frame) }));
}

/**
 * The FFmpeg arguments and filter graph for a cut: every source retimed to its nominal rate
 * (`fps`), then per segment `trim`/`atrim`, a `join.fade_ms` fade at every join (none at the very start or end), `concat`, then the
 * `encode` settings (or `preview`), single-threaded and bit-exact for reproducible output.
 */
export function ffmpegArgs(o: {
  input: string;
  output: string;
  /** Where FFmpeg reads the filter graph: a long cut list overflows a command-line argument. */
  graphPath: string;
  info: SourceInfo;
  segments: readonly Segment[];
  s: FootageSettings;
  preview: boolean;
}): { args: string[]; graph: string } {
  const n = o.segments.length;
  const fade = o.s.join.fade_ms / 1000;
  const parts: string[] = [
    `[0:v]fps=${o.info.fps},split=${n}${o.segments.map((_, i) => `[sv${i}]`).join("")}`,
    `[0:a]asplit=${n}${o.segments.map((_, i) => `[sa${i}]`).join("")}`,
  ];
  o.segments.forEach((g, i) => {
    parts.push(
      `[sv${i}]trim=start_frame=${g.start_frame}:end_frame=${g.end_frame},setpts=PTS-STARTPTS[v${i}]`,
    );
    const len = (g.end_sample - g.start_sample) / o.info.sample_rate;
    const fades: string[] = [];
    if (len > 2 * fade) {
      if (i > 0) fades.push(`afade=t=in:d=${fade}`);
      if (i < n - 1) fades.push(`afade=t=out:st=${(len - fade).toFixed(6)}:d=${fade}`);
    }
    parts.push(
      `[sa${i}]atrim=start_sample=${g.start_sample}:end_sample=${g.end_sample},asetpts=PTS-STARTPTS${fades.map((f) => `,${f}`).join("")}[a${i}]`,
    );
  });
  const scale = o.preview ? `,scale=-2:${o.s.preview.height}` : "";
  parts.push(
    `${o.segments.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${n}:v=1:a=1[cv][a]`,
    `[cv]null${scale}[v]`,
  );
  const e = o.s.encode;
  const graph = parts.join(";");
  const args = [
    ...["-nostdin", "-v", "error", "-y", "-filter_threads", "1", "-i", o.input],
    ...["-filter_complex_script", o.graphPath, "-map", "[v]", "-map", "[a]"],
    ...["-c:v", e.codec, "-preset", o.preview ? o.s.preview.preset : e.preset],
    ...[
      "-crf",
      String(o.preview ? o.s.preview.crf : e.crf),
      "-pix_fmt",
      e.pix_fmt,
      "-threads",
      String(e.threads),
    ],
    ...[
      "-r",
      o.info.fps,
      "-c:a",
      e.audio_codec,
      "-b:a",
      `${e.audio_bitrate_kbps}k`,
      "-ar",
      String(o.info.sample_rate),
    ],
    ...[
      "-fflags",
      "+bitexact",
      "-flags:v",
      "+bitexact",
      "-flags:a",
      "+bitexact",
      "-map_metadata",
      "-1",
    ],
    ...["-movflags", "+faststart", "-f", "mp4", o.output],
  ];
  return { args, graph };
}

/** The render's time limit: 10 minutes, or 200 ms per kept frame (slow single-threaded emulated encodes), whichever is longer. */
export function renderTimeoutMs(frames: number): number {
  return Math.max(600_000, 120_000 + frames * 200);
}

/**
 * Render the cut list's kept ranges to `out`, through a temporary file in the same folder that is
 * renamed into place only on success. A failure is `render_failed` and leaves nothing behind.
 */
export async function renderCut(o: {
  video: string;
  out: string;
  cut: CutList;
  info: SourceInfo;
  s: FootageSettings;
  image: string;
  preview: boolean;
}): Promise<void> {
  const segs = segments(keptRanges(o.cut), o.info.fps, o.info.sample_rate);
  if (segs.length === 0)
    throw new FootageError("render_failed", "the cut list keeps nothing to render");
  const tmpName = `.${basename(o.out)}.partial`;
  const tmp = `${dirname(o.out)}/${tmpName}`;
  const graphName = `.${basename(o.out)}.graph`;
  const graphFile = `${dirname(o.out)}/${graphName}`;
  try {
    const { args, graph } = ffmpegArgs({
      input: `/x/in/${basename(o.video)}`,
      output: `/x/out/${tmpName}`,
      graphPath: `/x/out/${graphName}`,
      info: o.info,
      segments: segs,
      s: o.s,
      preview: o.preview,
    });
    writeFileSync(graphFile, graph);
    const frames = segs.reduce((n, g) => n + g.end_frame - g.start_frame, 0);
    const r = await renderTool({
      image: o.image,
      entrypoint: "ffmpeg",
      inDir: dirname(o.video),
      outDir: dirname(o.out),
      args,
      timeoutMs: renderTimeoutMs(frames),
    });
    if (r.timedOut) throw new FootageError("render_failed", "ffmpeg ran past its time limit");
    if (r.code !== 0)
      throw new FootageError(
        "render_failed",
        `ffmpeg exited ${r.code}: ${r.stderr.trim().split("\n").slice(-2).join(" | ")}`,
      );
    renameSync(tmp, o.out);
  } finally {
    if (existsSync(tmp)) rmSync(tmp, { force: true });
    if (existsSync(graphFile)) rmSync(graphFile, { force: true });
  }
}
