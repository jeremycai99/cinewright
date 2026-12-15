import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const engine = vi.hoisted(() => ({
  cleanFootage: vi.fn(),
  renderFootage: vi.fn(),
  setFootageRemoval: vi.fn(),
}));
vi.mock("@cinewright/engine", async (original) => ({ ...(await original<object>()), ...engine }));

const { FootageError, TranscribeError } = await import("@cinewright/engine");
const { run } = await import("./run.js");

const CWD = "/work";
const ENV = { CINEWRIGHT_IMAGE: "render:test" };
const RESULT = {
  workDir: "/work/talk.cinewright",
  cutlist: "/work/talk.cinewright/cutlist.json",
  report: "/work/talk.cinewright/report.txt",
  removed_us: 12_300_000,
  check: 2,
};

beforeEach(() => {
  for (const f of Object.values(engine)) f.mockReset();
});

describe("cinewright footage", () => {
  it("usage errors exit 2", async () => {
    expect((await run(["footage"], ENV, CWD)).code).toBe(2);
    expect((await run(["footage", "clean"], ENV, CWD)).code).toBe(2);
    expect((await run(["footage", "clean", "talk.mp4"], {}, CWD)).code).toBe(2); // no image
    expect(
      (await run(["footage", "clean", "talk.mp4", "--set", "gap.max_ms"], ENV, CWD)).code,
    ).toBe(2);
    expect((await run(["footage", "set", "r1", "maybe"], ENV, CWD)).code).toBe(2);
    expect(engine.cleanFootage).not.toHaveBeenCalled();
  });

  it("clean passes resolved paths, settings and plugins", async () => {
    engine.cleanFootage.mockResolvedValue(RESULT);
    const r = await run(
      ["footage", "clean", "talk.mp4", "--script", "s.txt", "--set", "gap.max_ms=800", "--yes"],
      ENV,
      CWD,
    );
    expect(r.code, r.stderr).toBe(0);
    const o = engine.cleanFootage.mock.calls[0]?.[0];
    expect(o).toMatchObject({
      video: join(CWD, "talk.mp4"),
      script: join(CWD, "s.txt"),
      set: { "gap.max_ms": "800" },
      yes: true,
      image: "render:test",
    });
    expect(Array.isArray(o.stt)).toBe(true);
    expect(r.stdout).toContain("removed 0:12.3");
    expect(r.stdout).toContain("2 to check");
  });

  it("--json prints the result", async () => {
    engine.cleanFootage.mockResolvedValue(RESULT);
    const r = await run(["footage", "clean", "talk.mp4", "--json"], ENV, CWD);
    expect(JSON.parse(r.stdout)).toEqual({ status: "ok", ...RESULT });
  });

  it.each([
    ["unreadable", 3],
    ["no_audio", 3],
    ["no_speech", 3],
    ["invalid_cutlist", 3],
    ["source_changed", 4],
    ["exists", 4],
    ["render_failed", 8],
  ] as const)("FootageError %s exits %i", async (code, exit) => {
    engine.cleanFootage.mockRejectedValue(new FootageError(code, `boom ${code}`));
    const r = await run(["footage", "clean", "talk.mp4", "--json"], ENV, CWD);
    expect(r.code).toBe(exit);
    expect(JSON.parse(r.stdout)).toEqual({ status: "error", code, message: `boom ${code}` });
  });

  it("an STT failure exits 9", async () => {
    engine.cleanFootage.mockRejectedValue(
      new TranscribeError("transcribing with stt_whisperx: unsupported"),
    );
    const r = await run(["footage", "clean", "talk.mp4"], ENV, CWD);
    expect(r.code).toBe(9);
    expect(r.stderr).toContain("stt_whisperx");
  });

  it("set r3 keep turns the removal off", async () => {
    const r = await run(["footage", "set", "r3", "keep", "--work", "talk.cinewright"], ENV, CWD);
    expect(r.code, r.stderr).toBe(0);
    expect(engine.setFootageRemoval).toHaveBeenCalledWith(
      join(CWD, "talk.cinewright"),
      "r3",
      false,
    );
    await run(["footage", "set", "r3", "cut"], ENV, CWD);
    expect(engine.setFootageRemoval).toHaveBeenLastCalledWith(CWD, "r3", true);
  });

  it("render passes out, force and preview", async () => {
    engine.renderFootage.mockResolvedValue("/work/talk.preview.mp4");
    const r = await run(
      [
        "footage",
        "render",
        "talk.mp4",
        "--preview",
        "--force",
        "--set",
        "join.fade_ms=20",
        "--json",
      ],
      ENV,
      CWD,
    );
    expect(r.code, r.stderr).toBe(0);
    expect(engine.renderFootage.mock.calls[0]?.[0]).toMatchObject({
      video: join(CWD, "talk.mp4"),
      preview: true,
      force: true,
      image: "render:test",
      set: { "join.fade_ms": "20" },
    });
    expect(JSON.parse(r.stdout)).toEqual({ status: "ok", output: "/work/talk.preview.mp4" });
  });
});
