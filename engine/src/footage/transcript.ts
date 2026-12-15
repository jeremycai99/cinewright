import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Hash } from "@cinewright/core";
import { type TranscribeResult, validateKindValue } from "@cinewright/plugin-sdk";
import { TranscribeError } from "../jobs/transcribe.js";
import { PluginCallError, PluginPool } from "../plugins/pool.js";
import type { FoundPlugin } from "../plugins/registry.js";
import { sha256File } from "./media.js";
import type { Word } from "./types.js";

export interface TranscribeAudioOptions {
  stt: readonly FoundPlugin[];
  language: string;
  env?: Readonly<Record<string, string | undefined>>;
  provider?: string;
  /** A long recording takes a while on CPU; one hour by default. */
  callTimeoutMs?: number;
}

export interface AudioTranscript {
  words: Word[];
  plugin: string;
  version: string;
  model: string;
  reused: boolean;
}

/** Transcription time limit: an hour, or three times the recording, whichever is longer. */
export function sttTimeoutMs(durationUs: number): number {
  return Math.max(3_600_000, Math.ceil((3 * durationUs) / 1000));
}

interface Cached {
  key: string;
  plugin: string;
  version: string;
  result: TranscribeResult;
}

function toWords(r: TranscribeResult): Word[] {
  return r.words.map((w) => ({
    text: w.text,
    start_us: Math.round((w.start * 1e6) / r.sample_rate),
    end_us: Math.round((w.end * 1e6) / r.sample_rate),
  }));
}

/**
 * The words of a 16 kHz WAV with their times in µs, from the first STT plugin offering
 * `stt.transcribe` (or `provider`). The result is frozen in `<workDir>/transcript.json`, keyed by
 * the audio's sha256, the plugin id and version, and the language; a matching cache calls no plugin.
 */
export async function transcribeAudio(
  wav: string,
  workDir: string,
  options: TranscribeAudioOptions,
): Promise<AudioTranscript> {
  const audio = await sha256File(wav);
  const cachePath = join(workDir, "transcript.json");
  const keyFor = (p: FoundPlugin) =>
    sha256Hash({
      audio,
      plugin: p.manifest.id,
      version: p.manifest.version,
      language: options.language,
    });
  if (existsSync(cachePath)) {
    const cached = JSON.parse(readFileSync(cachePath, "utf8")) as Cached;
    const same = sha256Hash({
      audio,
      plugin: cached.plugin,
      version: cached.version,
      language: options.language,
    });
    const wanted = options.provider === undefined || options.provider === cached.plugin;
    if (cached.key === same && wanted) {
      return {
        words: toWords(cached.result),
        plugin: cached.plugin,
        version: cached.version,
        model: cached.result.model,
        reused: true,
      };
    }
  }
  const offering = options.stt.filter((p) => p.manifest.capabilities.includes("stt.transcribe"));
  const plugin =
    options.provider === undefined
      ? offering[0]
      : offering.find((p) => p.manifest.id === options.provider);
  if (!plugin)
    throw new TranscribeError(
      options.provider === undefined
        ? "no installed STT plugin offers stt.transcribe"
        : `--provider ${options.provider} is not an installed STT plugin offering stt.transcribe`,
    );
  const poolDir = mkdtempSync(join(tmpdir(), "cinewright-footage-stt-"));
  const pool = new PluginPool({
    env: options.env ?? process.env,
    workDir: poolDir,
    callTimeoutMs: options.callTimeoutMs ?? 3_600_000,
  });
  try {
    copyFileSync(wav, join(poolDir, "audio.wav"));
    let result: TranscribeResult;
    try {
      result = (await pool.call(plugin, "stt.transcribe", {
        audio: "audio.wav",
        language: options.language,
      })) as TranscribeResult;
    } catch (error) {
      if (error instanceof PluginCallError)
        throw new TranscribeError(`transcribing with ${plugin.manifest.id}: ${error.message}`);
      throw error;
    }
    if (!validateKindValue("stt", "transcribe_result", result).ok)
      throw new TranscribeError(`${plugin.manifest.id} returned a malformed transcript`);
    const cached: Cached = {
      key: keyFor(plugin),
      plugin: plugin.manifest.id,
      version: plugin.manifest.version,
      result,
    };
    writeFileSync(cachePath, `${JSON.stringify(cached)}\n`);
    return {
      words: toWords(result),
      plugin: plugin.manifest.id,
      version: plugin.manifest.version,
      model: result.model,
      reused: false,
    };
  } finally {
    await pool.shutdown();
    rmSync(poolDir, { recursive: true, force: true });
  }
}

/** The words of the transcript cached in `workDir`, or none when there is no cache. */
export function cachedWords(workDir: string): Word[] {
  const path = join(workDir, "transcript.json");
  if (!existsSync(path)) return [];
  return toWords((JSON.parse(readFileSync(path, "utf8")) as Cached).result);
}
