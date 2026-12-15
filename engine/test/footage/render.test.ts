import { describe, expect, it } from "vitest";
import { ffmpegArgs, renderTimeoutMs, segments } from "../../src/footage/render.js";
import { footageSettings } from "../../src/footage/settings.js";
import type { SourceInfo } from "../../src/footage/types.js";

const S = footageSettings();
const INFO: SourceInfo = {
  path: "/media/talk.mp4",
  sha256: "a".repeat(64),
  duration_us: 60_000_000,
  fps: "30000/1001",
  vfr: false,
  sample_rate: 48_000,
  channels: 2,
  has_audio: true,
};

describe("segments", () => {
  it("segments snap to whole frames and derive samples from frames", () => {
    expect(segments([{ start_us: 10_010_000, end_us: 20_020_000 }], "30000/1001", 48_000)).toEqual([
      { start_frame: 300, end_frame: 600, start_sample: 480_480, end_sample: 960_960 },
    ]);
  });

  it("audio and video lengths match for every segment", () => {
    const kept = Array.from({ length: 50 }, (_, i) => ({
      start_us: i * 1_234_567,
      end_us: i * 1_234_567 + 777_777,
    }));
    for (const s of segments(kept, "30000/1001", 44_100)) {
      const video = ((s.end_frame - s.start_frame) * 1001) / 30000;
      const audio = (s.end_sample - s.start_sample) / 44_100;
      expect(Math.abs(video - audio)).toBeLessThan(1 / 44_100);
    }
  });

  it("segments of zero frames are dropped", () => {
    expect(segments([{ start_us: 0, end_us: 10_000 }], "30/1", 48_000)).toEqual([]);
  });
});

describe("ffmpegArgs", () => {
  const segs = segments(
    [
      { start_us: 0, end_us: 2_000_000 },
      { start_us: 3_000_000, end_us: 5_000_000 },
      { start_us: 8_000_000, end_us: 9_000_000 },
    ],
    INFO.fps,
    INFO.sample_rate,
  );
  const base = {
    input: "/x/in/talk.mp4",
    output: "/x/out/t.mp4",
    graphPath: "/x/out/.t.graph",
    segments: segs,
    s: S,
  };
  const { args, graph } = ffmpegArgs({ ...base, info: INFO, preview: false });

  it("no fade-in on the first segment, no fade-out on the last", () => {
    const audio = graph.split(";").filter((p) => p.includes("atrim"));
    expect(audio).toHaveLength(3);
    expect(audio[0]).not.toContain("afade=t=in");
    expect(audio[0]).toContain("afade=t=out");
    expect(audio[1]).toContain("afade=t=in:d=0.008");
    expect(audio[2]).not.toContain("afade=t=out");
    expect(graph).toContain("concat=n=3:v=1:a=1");
  });

  it("encodes with the footage settings, bit-exact and without metadata", () => {
    expect(args).toEqual(
      expect.arrayContaining([
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-threads",
        "1",
      ]),
    );
    expect(args).toEqual(
      expect.arrayContaining(["-c:a", "aac", "-b:a", "192k", "-map_metadata", "-1"]),
    );
    expect(args.at(-1)).toBe("/x/out/t.mp4");
  });

  it("I2: the filter graph goes in a script file, not on the command line", () => {
    expect(args).toEqual(expect.arrayContaining(["-filter_complex_script", "/x/out/.t.graph"]));
    expect(args).not.toContain("-filter_complex");
    expect(args.join(" ")).not.toContain("atrim");
  });

  it("I1: every source is retimed to its nominal rate before cutting", () => {
    expect(graph).toContain("fps=30000/1001");
    const vfr = ffmpegArgs({ ...base, info: { ...INFO, vfr: true }, preview: false });
    expect(vfr.graph).toContain("fps=30000/1001");
  });

  it("preview scales to 540 and uses the preview encoder", () => {
    const p = ffmpegArgs({ ...base, info: INFO, preview: true });
    expect(p.graph).toContain("scale=-2:540");
    expect(p.args).toEqual(expect.arrayContaining(["-preset", "veryfast", "-crf", "28"]));
  });
});

describe("renderTimeoutMs", () => {
  it("I3: the render time limit grows with the frames kept", () => {
    expect(renderTimeoutMs(100)).toBeGreaterThanOrEqual(600_000);
    expect(renderTimeoutMs(108_000)).toBeGreaterThanOrEqual(6 * 3_600_000); // an hour at 30 fps
  });
});
