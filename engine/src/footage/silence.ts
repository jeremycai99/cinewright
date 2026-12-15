import { quietestPoint } from "./energy.js";
import {
  FootageError,
  type FootageSettings,
  type Region,
  type Removal,
  type Word,
} from "./types.js";

const MS = 1000;

/**
 * Speech regions: words grouped while the gap between them is under `gap.split_ms`, padded by
 * `pad.lead_ms`/`pad.tail_ms`, each edge moved to the quietest energy window inside its pad, then
 * merged where they overlap. No words is `no_speech`.
 */
export function speechRegions(
  words: readonly Word[],
  env: Float64Array,
  durationUs: number,
  s: FootageSettings,
): Region[] {
  if (words.length === 0) throw new FootageError("no_speech", "no speech found in the recording");
  const windowUs = s.energy.window_ms * MS;
  const groups: Word[][] = [];
  for (const w of words) {
    const g = groups.at(-1);
    const prev = g?.at(-1);
    if (g && prev && w.start_us - prev.end_us < s.gap.split_ms * MS) g.push(w);
    else groups.push([w]);
  }
  const regions: Region[] = [];
  for (const g of groups) {
    const first = g[0] as Word;
    const last = g.at(-1) as Word;
    const start = quietestPoint(
      env,
      windowUs,
      first.start_us - s.pad.lead_ms * MS,
      first.start_us,
      "early",
    );
    const end = quietestPoint(env, windowUs, last.end_us, last.end_us + s.pad.tail_ms * MS, "late");
    const r = {
      start_us: Math.max(0, Math.round(start)),
      end_us: Math.min(durationUs, Math.round(end)),
    };
    const prev = regions.at(-1);
    if (prev && r.start_us <= prev.end_us) prev.end_us = Math.max(prev.end_us, r.end_us);
    else regions.push(r);
  }
  return regions;
}

/**
 * Silence removals between and around speech regions. A gap over `gap.max_ms` is shortened to
 * `gap.keep_ms` (half kept on each side); one over `gap.review_ms` is `check`. Leading and trailing
 * silence go entirely. A removal under `cut.min_ms` is skipped. Ids are assigned by writeCutList.
 */
export function silenceRemovals(
  regions: readonly Region[],
  durationUs: number,
  s: FootageSettings,
): Removal[] {
  const out: Removal[] = [];
  const add = (start: number, end: number, evidence: string, check: boolean) => {
    if (end - start < s.cut.min_ms * MS) return;
    out.push({
      id: "",
      kind: "silence",
      start_us: start,
      end_us: end,
      apply: true,
      confidence: "high",
      check,
      evidence,
    });
  };
  const first = regions[0];
  const last = regions.at(-1);
  if (!first || !last) return out;
  add(0, first.start_us, "leading silence", first.start_us > s.gap.review_ms * MS);
  const half = Math.round((s.gap.keep_ms * MS) / 2);
  for (let i = 1; i < regions.length; i++) {
    const prev = regions[i - 1] as Region;
    const next = regions[i] as Region;
    const gap = next.start_us - prev.end_us;
    if (gap <= s.gap.max_ms * MS) continue;
    add(
      prev.end_us + half,
      next.start_us - half,
      `${Math.round(gap / MS)} ms pause`,
      gap > s.gap.review_ms * MS,
    );
  }
  add(last.end_us, durationUs, "trailing silence", durationUs - last.end_us > s.gap.review_ms * MS);
  return out;
}

/**
 * Silence removals that hold sound: a run of at least `energy.min_sound_ms` within
 * `energy.speech_drop_db` of the median speech level, which is likely speech the transcript
 * dropped. Such a removal is marked `check`; it is still applied.
 */
export function flagSound(
  removals: readonly Removal[],
  env: Float64Array,
  words: readonly Word[],
  s: FootageSettings,
): Removal[] {
  const windowUs = s.energy.window_ms * MS;
  const levels: number[] = [];
  for (const w of words)
    for (
      let i = Math.floor(w.start_us / windowUs);
      i < Math.ceil(w.end_us / windowUs) && i < env.length;
      i++
    )
      levels.push(env[i] as number);
  if (levels.length === 0) return [...removals];
  levels.sort((a, b) => a - b);
  const floor = (levels[Math.floor(levels.length / 2)] as number) - s.energy.speech_drop_db;
  const need = Math.ceil((s.energy.min_sound_ms * MS) / windowUs);
  return removals.map((r) => {
    if (r.kind !== "silence") return r;
    let run = 0;
    let longest = 0;
    for (
      let i = Math.ceil(r.start_us / windowUs);
      (i + 1) * windowUs <= r.end_us && i < env.length;
      i++
    ) {
      run = (env[i] as number) >= floor ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    if (longest < need) return r;
    return {
      ...r,
      check: true,
      evidence: `${r.evidence}; sound inside (${longest * s.energy.window_ms} ms, possibly untranscribed speech)`,
    };
  });
}
