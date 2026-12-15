import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { transcribeAudio } from "../../src/footage/transcript.js";
import { TranscribeError } from "../../src/jobs/transcribe.js";
import { plugins } from "../helpers.js";

let work = "";
let wav = "";
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "cw-ft-"));
  wav = join(work, "audio16k.wav");
  writeFileSync(wav, Buffer.from("RIFF-not-really-audio"));
});

describe("transcribeAudio", () => {
  it("converts sample times to microseconds", async () => {
    const { stt } = await plugins();
    const t = await transcribeAudio(wav, work, { stt, language: "en", env: {} });
    expect(t).toMatchObject({ plugin: "stub_stt", version: "0.1.0", model: "stub", reused: false });
    expect(t.words).toEqual([{ text: "hello", start_us: 0, end_us: 56_250 }]); // 900 samples at 16 kHz
  });

  it("a cached transcript is reused when the key matches", async () => {
    const { stt } = await plugins();
    const first = await transcribeAudio(wav, work, { stt, language: "en", env: {} });
    const second = await transcribeAudio(wav, work, { stt: [], language: "en", env: {} }); // no plugin needed
    expect(second).toEqual({ ...first, reused: true });
  });

  it("a changed language misses the cache", async () => {
    const { stt } = await plugins();
    await transcribeAudio(wav, work, { stt, language: "en", env: {} });
    expect((await transcribeAudio(wav, work, { stt, language: "de", env: {} })).reused).toBe(false);
  });

  it("a plugin failure is a TranscribeError naming the plugin", async () => {
    const { stt } = await plugins();
    await expect(transcribeAudio(wav, work, { stt, language: "xx", env: {} })).rejects.toThrow(
      TranscribeError,
    );
    await expect(transcribeAudio(wav, work, { stt, language: "xx", env: {} })).rejects.toThrow(
      /stub_stt/,
    );
  });

  it("no plugin offering stt.transcribe is a TranscribeError", async () => {
    await expect(transcribeAudio(wav, work, { stt: [], language: "en", env: {} })).rejects.toThrow(
      TranscribeError,
    );
  });
});
