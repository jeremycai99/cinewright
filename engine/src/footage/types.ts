/** Shared types of `cinewright footage` (docs/plans/footage-clean-design.md). Times are integer µs. */

export type FootageErrorCode =
  | "unreadable"
  | "no_audio"
  | "no_speech"
  | "invalid_cutlist"
  | "source_changed"
  | "exists"
  | "render_failed";

export class FootageError extends Error {
  override name = "FootageError";
  constructor(
    readonly code: FootageErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** A transcribed word, in the source timeline. */
export interface Word {
  text: string;
  start_us: number;
  end_us: number;
}

/** A half-open span [start_us, end_us). */
export interface Region {
  start_us: number;
  end_us: number;
}

export interface Removal {
  id: string;
  kind: "silence" | "retake";
  start_us: number;
  end_us: number;
  apply: boolean;
  confidence: "high" | "medium";
  check: boolean;
  evidence: string;
}

/** A flag that removes nothing: a line never delivered in full, unmatched speech, VFR conversion. */
export interface Note {
  at_us: number;
  text: string;
  check: true;
}

export interface SourceInfo {
  path: string;
  sha256: string;
  duration_us: number;
  /** The nominal frame rate as a rational, e.g. "30000/1001". */
  fps: string;
  vfr: boolean;
  sample_rate: number;
  channels: number;
  has_audio: boolean;
}

export interface CutList {
  schema_version: 1;
  source: Omit<SourceInfo, "vfr" | "has_audio" | "channels">;
  settings_hash: string;
  transcript: { plugin: string; version: string; model: string };
  removals: Removal[];
  notes: Note[];
}

export interface FootageSettings {
  gap: { split_ms: number; max_ms: number; keep_ms: number; review_ms: number };
  pad: { lead_ms: number; tail_ms: number };
  cut: { min_ms: number };
  join: { fade_ms: number };
  energy: { window_ms: number; speech_drop_db: number; min_sound_ms: number };
  take: {
    utterance_gap_ms: number;
    open_words: number;
    open_similarity: number;
    high_similarity: number;
    window_ms: number;
    complete_coverage: number;
    restart_phrases: string[];
  };
  encode: {
    codec: string;
    preset: string;
    crf: number;
    pix_fmt: string;
    threads: number;
    audio_codec: string;
    audio_bitrate_kbps: number;
  };
  preview: { height: number; preset: string; crf: number };
}
