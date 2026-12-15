import { normWords } from "./normalize.js";
import type { FootageSettings, Note, Removal, Word } from "./types.js";

const MS = 1000;
/** Speech between a flub and its restart beyond this many utterances makes the match `medium`. */
const MAX_BETWEEN = 2;

export interface Utterance {
  index: number;
  start_us: number;
  end_us: number;
  words: Word[];
  norm: string[];
}

/** Utterances: split after a word ending in `.`, `?` or `!`, or where the next gap is ≥ `take.utterance_gap_ms`. */
export function utterances(words: readonly Word[], s: FootageSettings): Utterance[] {
  const groups: Word[][] = [];
  let current: Word[] = [];
  words.forEach((w, i) => {
    current.push(w);
    const next = words[i + 1];
    if (
      !next ||
      /[.?!]["')\]]*$/.test(w.text) ||
      next.start_us - w.end_us >= s.take.utterance_gap_ms * MS
    ) {
      groups.push(current);
      current = [];
    }
  });
  return groups.map((g, index) => ({
    index,
    start_us: (g[0] as Word).start_us,
    end_us: (g.at(-1) as Word).end_us,
    words: g,
    norm: g.flatMap((w) => normWords(w.text)),
  }));
}

function lcs(a: readonly string[], b: readonly string[]): number {
  let prev = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const row = [0];
    for (let j = 0; j < b.length; j++) {
      row.push(
        x === b[j] ? (prev[j] as number) + 1 : Math.max(prev[j + 1] as number, row[j] as number),
      );
    }
    prev = row;
  }
  return prev[b.length] as number;
}

/** 2·LCS / (|a|+|b|) over words; 1 for two empty lists. */
export function similarity(a: readonly string[], b: readonly string[]): number {
  return a.length + b.length === 0 ? 1 : (2 * lcs(a, b)) / (a.length + b.length);
}

/** One script line per non-blank line, trimmed. */
export function parseScript(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

function quote(u: Utterance): string {
  return `"${u.words
    .slice(0, 8)
    .map((w) => w.text)
    .join(" ")}…"`;
}

/** Overlapping or touching removals become one: the lower confidence, evidence joined with "; ". */
export function mergeRemovals(rs: Removal[]): Removal[] {
  const out: Removal[] = [];
  for (const r of [...rs].sort((a, b) => a.start_us - b.start_us)) {
    const prev = out.at(-1);
    if (prev && r.start_us <= prev.end_us) {
      prev.end_us = Math.max(prev.end_us, r.end_us);
      if (r.confidence === "medium") prev.confidence = "medium";
      prev.apply = prev.confidence === "high";
      prev.check = !prev.apply;
      prev.evidence = `${prev.evidence}; ${r.evidence}`;
    } else out.push({ ...r });
  }
  return out;
}

function retake(
  start: number,
  end: number,
  confidence: "high" | "medium",
  evidence: string,
): Removal {
  return {
    id: "",
    kind: "retake",
    start_us: start,
    end_us: end,
    apply: confidence === "high",
    confidence,
    check: confidence === "medium",
    evidence,
  };
}

/**
 * The restart phrase that marks A as a flub: a phrase of two or more words that A ends with
 * ("…sorry, let me start again"), or speech between A and B made only of restart phrases (at most
 * one other word). A lone "again" or "cut" inside a sentence, or inside real speech, is no cue.
 */
function restartCue(
  a: readonly string[],
  between: readonly string[],
  phrases: readonly string[][],
  names: readonly string[],
): string | undefined {
  const k = phrases.findIndex(
    (p) => p.length >= 2 && p.every((w, i) => a[a.length - p.length + i] === w),
  );
  if (k >= 0) return names[k];
  if (between.length === 0) return undefined;
  let rest = [...between];
  let found: string | undefined;
  const order = phrases
    .map((_, i) => i)
    .sort((x, y) => (phrases[y]?.length ?? 0) - (phrases[x]?.length ?? 0));
  for (const i of order) {
    const p = phrases[i] as string[];
    if (p.length === 0) continue;
    for (let at = 0; at + p.length <= rest.length; ) {
      if (p.every((w, q) => rest[at + q] === w)) {
        rest = [...rest.slice(0, at), ...rest.slice(at + p.length)];
        found ??= names[i];
      } else at++;
    }
  }
  return found !== undefined && rest.length <= 1 ? found : undefined;
}

/**
 * Failed takes without a script. Utterance B restarts the latest earlier A that began within
 * `take.window_ms` and whose opening (`take.open_words`, at least 2) matches B's with similarity
 * ≥ `take.open_similarity`; [A.start, B.start) is removed. It is `high` when a restart cue marks A
 * (restartCue), when B repeats A exactly, or when A breaks off unfinished (no `.?!`) and agrees with
 * B's start over its length (≥ `take.high_similarity`) — unless more than two other utterances lie
 * between them. Anything else (two finished sentences that start alike) is `medium`, for review.
 */
export function unscriptedRetakes(
  us: readonly Utterance[],
  words: readonly Word[],
  s: FootageSettings,
): Removal[] {
  const phrases = s.take.restart_phrases.map((p) => normWords(p));
  const out: Removal[] = [];
  for (let j = 1; j < us.length; j++) {
    const b = us[j] as Utterance;
    for (let i = j - 1; i >= 0; i--) {
      const a = us[i] as Utterance;
      if (b.start_us - a.start_us > s.take.window_ms * MS) break;
      const n = Math.min(s.take.open_words, a.norm.length, b.norm.length);
      if (n < 2 || similarity(a.norm.slice(0, n), b.norm.slice(0, n)) < s.take.open_similarity)
        continue;
      const full = similarity(a.norm, b.norm.slice(0, a.norm.length));
      const between = words
        .filter((w) => w.start_us >= a.end_us && w.end_us <= b.start_us)
        .flatMap((w) => normWords(w.text));
      const phrase = restartCue(a.norm, between, phrases, s.take.restart_phrases);
      const finished = /[.?!]["')\]]*$/.test(a.words.at(-1)?.text ?? "");
      const exact = a.norm.join(" ") === b.norm.join(" ");
      const strong = phrase !== undefined || exact || (!finished && full >= s.take.high_similarity);
      const confidence = strong && j - i - 1 <= MAX_BETWEEN ? "high" : "medium";
      const evidence = `restarted: ${quote(a)} → ${quote(b)} (similarity ${full.toFixed(2)})${
        phrase === undefined ? "" : ` after "${phrase}"`
      }`;
      out.push(retake(a.start_us, b.start_us, confidence, evidence));
      break;
    }
  }
  return mergeRemovals(out);
}

interface Attempt {
  line: number;
  first: number;
  last: number;
  norm: string[];
}

/**
 * Failed takes against a script. Each utterance goes to the line sharing the most words with it
 * when most of its words are that line's (LCS / its length ≥ `take.open_similarity`) or it opens
 * like that line (a false start trailing into an apology), else it is unmatched. An utterance starts a new
 * attempt when it opens like its line or follows another line; else it extends the attempt. Per
 * line the last complete attempt (coverage ≥ `take.complete_coverage`) is kept — the last attempt
 * when none is complete, with a note — and every other attempt is removed up to the next attempt at
 * that line or the next other line's speech, whichever is first: `high` for attempts before the kept
 * one, `medium` (for review) for any after it, which may be an ad-lib rather than a flub. Unmatched speech outside a
 * removal and lines never attempted are notes.
 */
export function scriptedRetakes(
  us: readonly Utterance[],
  lines: readonly string[],
  s: FootageSettings,
): { removals: Removal[]; notes: Note[] } {
  const ln = lines.map((l) => normWords(l));
  const assigned: (number | undefined)[] = [];
  let lastLine = 0;
  for (const u of us) {
    let best: number | undefined;
    let bestScore = 0;
    ln.forEach((l, k) => {
      const score = lcs(u.norm, l);
      const better =
        score > bestScore ||
        (score === bestScore && best !== undefined && best < lastLine && k >= lastLine);
      if (better && score > 0) {
        best = k;
        bestScore = score;
      }
    });
    const line = best === undefined ? undefined : (ln[best] as string[]);
    const n = line === undefined ? 0 : Math.min(s.take.open_words, u.norm.length, line.length);
    const opens =
      line !== undefined &&
      n >= 2 &&
      similarity(u.norm.slice(0, n), line.slice(0, n)) >= s.take.open_similarity;
    const ok =
      best !== undefined &&
      u.norm.length > 0 &&
      (bestScore / u.norm.length >= s.take.open_similarity || opens);
    assigned.push(ok ? best : undefined);
    if (ok) lastLine = best as number;
  }

  const attempts: Attempt[] = [];
  let prevLine: number | undefined;
  us.forEach((u, i) => {
    const line = assigned[i];
    if (line === undefined) return;
    const l = ln[line] as string[];
    const current = attempts.at(-1);
    const opens = similarity(u.norm.slice(0, 2), l.slice(0, 2)) >= s.take.open_similarity;
    if (!current || prevLine !== line || opens)
      attempts.push({ line, first: i, last: i, norm: [...u.norm] });
    else {
      current.last = i;
      current.norm.push(...u.norm);
    }
    prevLine = line;
  });

  const removals: Removal[] = [];
  const notes: Note[] = [];
  const startOf = (i: number) => (us[i] as Utterance).start_us;
  ln.forEach((l, line) => {
    const mine = attempts.filter((a) => a.line === line);
    if (mine.length === 0) {
      const later = attempts.find((a) => a.line > line);
      notes.push({
        at_us: later ? startOf(later.first) : ((us.at(-1)?.end_us ?? 0) as number),
        text: `line ${line + 1} not found`,
        check: true,
      });
      return;
    }
    const complete = mine.map((a) => lcs(a.norm, l) / l.length >= s.take.complete_coverage);
    let keep = complete.lastIndexOf(true);
    if (keep < 0) {
      keep = mine.length - 1;
      notes.push({
        at_us: startOf((mine[keep] as Attempt).first),
        text: `line ${line + 1} never delivered in full`,
        check: true,
      });
    }
    mine.forEach((a, k) => {
      if (k === keep) return;
      const nextOwn = mine[k + 1];
      let end = nextOwn ? startOf(nextOwn.first) : ((us.at(-1)?.end_us ?? 0) as number);
      for (let i = a.last + 1; i < us.length; i++) {
        const other = assigned[i];
        if (other !== undefined && other !== line) {
          end = Math.min(end, startOf(i));
          break;
        }
      }
      removals.push(
        retake(
          startOf(a.first),
          end,
          k > keep ? "medium" : "high",
          `line ${line + 1}: a later take was kept (${quote(us[a.first] as Utterance)})`,
        ),
      );
    });
  });

  const merged = mergeRemovals(removals);
  us.forEach((u, i) => {
    if (assigned[i] !== undefined) return;
    if (merged.some((r) => u.start_us >= r.start_us && u.end_us <= r.end_us)) return;
    notes.push({
      at_us: u.start_us,
      text: `unmatched speech: "${u.words.map((w) => w.text).join(" ")}"`,
      check: true,
    });
  });
  notes.sort((a, b) => a.at_us - b.at_us);
  return { removals: merged, notes };
}
