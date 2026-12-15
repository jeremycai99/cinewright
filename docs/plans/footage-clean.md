# Footage clean — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** draft, written 2026-12-14. The design was approved 2026-12-14. Its three open questions (script or not, MP4 or timeline, sample recordings) are unanswered, so this plan builds both scripted and unscripted modes, makes MP4 the core output, and leaves OTIO to optional Task 9.

**Goal:** `cinewright footage clean <video>` proposes a cut list that tightens silences and removes failed takes. `cinewright footage render` turns an approved cut list into `<name>.clean.mp4`.

**Architecture:**
- Pure host logic (speech regions, take detection, cut list, filter graph) lives in `engine/src/footage/` and is unit-tested without Docker.
- Media work runs in containers:
  - ffprobe and FFmpeg in the render image (`CINEWRIGHT_IMAGE`);
  - STT through the existing `stt_whisperx` plugin in the audio image (`CINEWRIGHT_AUDIO_IMAGE`).
- The CLI command is a thin shell over two engine functions, `cleanFootage` and `renderFootage`.

**Tech Stack:** TypeScript (Node, vitest, ajv 8.20.0 already in engine), FFmpeg/ffprobe from the render image, WhisperX 3.8.6 from the audio image. No new dependency.

**Spec:** `docs/plans/footage-clean-design.md`. Also cited: `docs/DESIGN_SPEC.md` D25 (propose then apply), D33 (determinism), and M8's thin-CLI rule.

## Global Constraints

- **Determinism.** Times in the cut list are integer microseconds in the source timeline (`*_us`). Rounding is `Math.round` everywhere. The same source, settings and images give a byte-identical `cutlist.json` and identical `framemd5` and PCM hashes of the output.
- **Source and output.**
  - Never write into or over the source file.
  - Never overwrite an existing output without `--force`.
  - Every container mounts its input read-only and runs with `--network none`.
- **English only.** `--language` defaults to `en`. Any other value reaches the plugin, which answers `unsupported`; the command then exits 9 naming the language.
- **Settings.** The defaults below live in `engine/settings.json` under a new `"footage"` key, verbatim from the design:
  - `gap.split_ms` 350, `gap.max_ms` 500, `gap.keep_ms` 250, `gap.review_ms` 5000
  - `pad.lead_ms` 100, `pad.tail_ms` 200
  - `cut.min_ms` 300
  - `join.fade_ms` 8
  - `take.utterance_gap_ms` 700, `take.open_words` 4, `take.open_similarity` 0.75, `take.high_similarity` 0.9, `take.window_ms` 60000, `take.complete_coverage` 0.9
  - `energy.window_ms` 10
  - `take.restart_phrases`: `["sorry", "let me start again", "let me start over", "start again", "let me redo that", "one more time", "again", "cut"]`
  - `encode`: `{ "codec": "libx264", "preset": "medium", "crf": 18, "pix_fmt": "yuv420p", "threads": 1, "audio_codec": "aac", "audio_bitrate_kbps": 192 }`
  - `preview`: `{ "height": 540, "preset": "veryfast", "crf": 28 }`
- **Exit codes** (`cli/src/exit-codes.ts`; no new codes):

  | Code | When |
  |---|---|
  | 0 | Done |
  | 2 | Bad flags |
  | 3 | A recording that can't be cleaned (no audio stream, no speech found), or an invalid cut list |
  | 4 | The source hash differs from the cut list's, or the output exists without `--force` |
  | 8 | FFmpeg failed |
  | 9 | STT failed or language unsupported |

- **Git.** One task per branch and PR, each stacked on the last: `footage/t<N>-<slug>`, the first based on `footage-clean-design`. Fixes move up the stack with ordinary merge commits; never force-push or rebase a pushed branch. Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Downloads.** No new model, image or package download without the maintainer's yes.
- **Real recordings.** They live only in `fixtures/personal/footage/` (git-ignored) and never gate CI.

## Changes from the design (rulings made while planning)

1. **Cut list schema location.** The schema is `engine/schema/cutlist.schema.json`, not `core/schema/`: core's schemas describe the project IR, while engine's describe engine artefacts (storyboard, run ledger).
2. **Settings location.** Settings go under `engine/settings.json` → `footage`, not a separate file, following the engine's existing settings.
3. **Energy scan.** It is a new `engine/src/footage/energy.ts` (an RMS envelope), not a move of `critic-media`'s `scanPcm`. That function finds runs; this one needs a windowed level. The only shared piece is the dB-to-amplitude formula.
4. **Sentence ends.** `stt.transcribe` returns words, not segments. Sentence ends come from punctuation on a word's text (`.`, `?` or `!` at its end).
5. **Notes.** The cut list gains a `notes` list (`{ at_us, text, check: true }`) for flags that remove nothing: a script line never delivered in full, unmatched speech, and VFR conversion.

## Review Focus

The input classes and failure modes most likely to bite in real use that no task's main tests cover, and the test each one gets:

1. **Two different sentences that begin alike** ("So the next thing is X." … "So the next thing is Y, which matters.") must not be cut as a retake without review. Test: `takes.test.ts › similar openings are medium, not applied` (Task 3).
2. **A long deliberate pause** (a demo) must be flagged `check` and listed first in the report. Test: `silence.test.ts › a gap over review_ms is check` (Task 2) and `report.test.ts › check items come first` (Task 6).
3. **A recording with no speech or no audio track** must stop with exit 3 and write no output. Test: `clean.test.ts › no words is FootageError no_speech` (Task 6) and `media.container.test.ts › a video with no audio is no_audio` (Task 4).
4. **Audio drift over many cuts.** Test: `render.container.test.ts › 40 cuts keep audio and video lengths equal to the frame` (Task 5).
5. **Rerunning after editing the source.** Test: `clean.test.ts › render refuses a changed source` (Task 6). Rerunning with changed settings must reuse the transcript: `transcript.test.ts › a cached transcript is reused when the key matches` (Task 4).

---

## File structure

| File | Responsibility |
|---|---|
| `engine/src/footage/types.ts` | Shared types: `Word`, `Region`, `Utterance`, `Removal`, `Note`, `CutList`, `SourceInfo`, `FootageSettings`; `FootageError` |
| `engine/src/footage/settings.ts` | Load defaults, apply `--set` overrides, `settingsHash` |
| `engine/src/footage/cutlist.ts` | Validate, read, write, `keptRanges`, `setRemoval` |
| `engine/schema/cutlist.schema.json` | The cut list's JSON schema |
| `engine/src/footage/energy.ts` | RMS envelope; quietest point in a span |
| `engine/src/footage/silence.ts` | Words → speech regions → silence removals |
| `engine/src/footage/normalize.ts` | Normalised word lists for matching |
| `engine/src/footage/takes.ts` | Utterances; unscripted and scripted retake removals |
| `engine/src/footage/media.ts` | ffprobe and audio extraction in the render image |
| `engine/src/footage/transcript.ts` | `transcribeAudio` with the working-folder cache |
| `engine/src/footage/render.ts` | Filter graph (pure) and the FFmpeg run |
| `engine/src/footage/report.ts` | `report.txt` text |
| `engine/src/footage/clean.ts` | `cleanFootage`, `renderFootage` orchestration |
| `engine/src/footage/index.ts` | Re-exports; `engine/src/index.ts` exports `./footage/index.js` |
| `cli/src/commands/footage.ts` | `footage clean / set / render` |
| `engine/test/footage/*.test.ts` | Host tests |
| `engine/test/footage/*.container.test.ts` | Container tests, run with `CINEWRIGHT_CONTAINER_TESTS=1` |

**Commands used throughout:**
- **Host tests:** `pnpm --filter @cinewright/engine test -- footage`
- **Container tests:** `CINEWRIGHT_CONTAINER_TESTS=1 CINEWRIGHT_IMAGE=<render image> CINEWRIGHT_AUDIO_IMAGE=<audio image> pnpm --filter @cinewright/engine test -- container`
- **Whole repo:** `pnpm typecheck && pnpm lint && pnpm test`. Lint has 4 warnings already; none may be added.

---

### Task 1: Spike on real recordings (throwaway)

**Precondition:** two or three recordings in `fixtures/personal/footage/`. If there are none, ledger `Ruling: spike deferred — no recordings`, skip to Task 2, and run this task before Task 8.

**Files:**
- Create (not committed): `fixtures/personal/footage/spike.py`, `fixtures/personal/footage/spike-notes.md`
- Modify (committed): `docs/plans/footage-clean-design.md`, adding a §Spike results section

**Interfaces:** none. Nothing here is product code.

- [ ] **Step 1: Transcribe.** Transcribe each recording in the audio image. `spike.py` runs in the audio image and calls WhisperX with the same model and options as `cinewright_stt_whisperx/plugin.py:transcribe` (`faster-whisper-small`, `batch_size=1`, `language="en"`, CPU, one thread). Use `docker run --network none` with the recording mounted read-only, as in `engine/test/stt-whisperx.container.test.ts`. Save the word list as JSON next to each recording.
- [ ] **Step 2: List and time every flub.** Listen and list every flub and restart by timecode in `spike-notes.md`. Mark which ones the transcript kept and which it dropped (false starts merged away). Also note word edges that are more than 100 ms early or late at 10 sample points.
- [ ] **Step 3: Try a disfluent prompt.** If more than a quarter of the false starts were dropped, rerun with `initial_prompt="Umm, let me think like, hmm... Okay, here's what I'm, like, thinking."` passed through `asr_options`, and compare.
  - Do not try a larger model: that is a download. Write it down as a question for the maintainer.
- [ ] **Step 4: Record the outcome.** Write §Spike results into the design doc:
  - recall of restarts, with and without the prompt;
  - edge error;
  - any settings changed from the defaults, and why.

  If the prompt helped, add a task between 4 and 5: the plugin accepts an optional `initial_prompt` on `stt.transcribe`, with a host test that it reaches `asr_options`, and the transcript cache key includes it.
- [ ] **Step 5: Commit the design doc change.**

```bash
git add docs/plans/footage-clean-design.md
git commit -m "docs(footage): spike results on real recordings"
```

---

### Task 2: Cut list, settings and silence tightening

**Files:**
- Create: `engine/src/footage/{types,settings,cutlist,energy,silence,index}.ts`, `engine/schema/cutlist.schema.json`
- Modify: `engine/settings.json` (add `footage`, values in Global Constraints), `engine/src/index.ts`
- Test: `engine/test/footage/cutlist.test.ts`, `engine/test/footage/silence.test.ts`

**Interfaces (produces):**

```ts
export class FootageError extends Error {
  constructor(readonly code: "no_audio" | "no_speech" | "invalid_cutlist" | "source_changed" | "exists" | "render_failed", message: string);
}
export interface Word { text: string; start_us: number; end_us: number }
export interface Region { start_us: number; end_us: number }   // half-open [start, end)
export interface Removal {
  id: string; kind: "silence" | "retake"; start_us: number; end_us: number;
  apply: boolean; confidence: "high" | "medium"; check: boolean; evidence: string;
}
export interface Note { at_us: number; text: string; check: true }
export interface SourceInfo {
  path: string; sha256: string; duration_us: number;
  fps: string /* "30000/1001" */; vfr: boolean; sample_rate: number; channels: number; has_audio: boolean;
}
export interface CutList {
  schema_version: 1; source: Omit<SourceInfo, "vfr" | "has_audio" | "channels">;
  settings_hash: string; transcript: { plugin: string; version: string; model: string };
  removals: Removal[]; notes: Note[];
}
export type FootageSettings = /* the "footage" object of engine/settings.json, typed field by field */;

export function footageSettings(overrides?: Readonly<Record<string, string>>): FootageSettings; // keys like "gap.max_ms"; unknown key → FootageError("invalid_cutlist")
export function settingsHash(s: FootageSettings): string;            // sha256Hash from @cinewright/core
export function validateCutList(json: unknown): CutList;              // ajv; throws FootageError("invalid_cutlist") naming the first error
export function readCutList(path: string): CutList;
export function writeCutList(path: string, cut: CutList): void;       // removals sorted by start_us, ids r1..rN in that order, 2-space JSON + "\n"
export function keptRanges(cut: CutList): Region[];                   // complement of applied removals within [0, duration_us)
export function setRemoval(cut: CutList, id: string, apply: boolean): CutList;
export function rmsEnvelope(pcm: Int16Array, channels: number, rate: number, windowMs: number): Float64Array; // dBFS per window, -120 floor
export function quietestPoint(env: Float64Array, windowUs: number, fromUs: number, toUs: number): number;  // centre of the lowest window in [from, to]; ties → the earliest
export function speechRegions(words: readonly Word[], env: Float64Array, durationUs: number, s: FootageSettings): Region[];
export function silenceRemovals(regions: readonly Region[], durationUs: number, s: FootageSettings): Removal[]; // ids assigned later by writeCutList
```

**Algorithm (`speechRegions`, `silenceRemovals`):**
1. **Group words.** Words are grouped while `next.start_us - prev.end_us < split_ms`.
2. **Region edges.** For each group (`window_us` = `energy.window_ms` × 1000):
   - start = `quietestPoint(env, window_us, first.start_us - lead, first.start_us)`;
   - end = `quietestPoint(env, window_us, last.end_us, last.end_us + tail)`;
   - both are clamped to `[0, duration_us]`.
3. **Merge** overlapping regions.
4. **Interior gaps.** For each gap `g = next.start - prev.end` with `g > max_ms`, the removal is `[prev.end + keep/2, next.start - keep/2]`:
   - `kind` is `silence`, `confidence` is `high`, `apply` is true;
   - `check` is `g > review_ms`;
   - `evidence` is `"<g> ms pause"`.
5. **Recording edges.** The leading removal is `[0, first.start]` and the trailing one is `[last.end, duration]`, with evidence `"leading silence"` / `"trailing silence"`.
6. **Too short to cut.** Skip any removal shorter than `min_ms`.
7. **No words.** `speechRegions` throws `FootageError("no_speech")`.

- [ ] **Step 1: Write the failing tests**

```ts
// silence.test.ts — env is a flat -60 dBFS envelope except where a test sets quiet dips
it("groups words split by less than split_ms into one region", ...)        // gap 300 ms → 1 region
it("a 2 s gap becomes one removal leaving keep_ms", ...)                   // removal length == gap - 250_000
it("a gap under max_ms is untouched", ...)                                  // 450 ms gap → no removal
it("a removal shorter than min_ms is skipped", ...)                         // gap 520 ms → removal 270 ms → none
it("a gap over review_ms is check", ...)                                    // 6 s gap → check true; 3 s gap → false
it("region edges snap to the quietest window inside the pad", ...)          // dip at start-60 ms → start_us == that window's centre
it("leading and trailing silence are removed", ...)
it("no words is FootageError no_speech", ...)
// cutlist.test.ts
it("keptRanges is the complement of applied removals", ...)                 // [0,10s) minus [2,3)+[5,6) → 3 ranges
it("a removal with apply false stays in the kept ranges", ...)
it("writeCutList is byte-stable and numbers removals by start", ...)        // write twice → identical bytes; ids r1,r2 by start
it("validateCutList rejects overlapping or out-of-range removals", ...)
it("an unknown --set key is rejected", ...)
```

- [ ] **Step 2: Run them and watch them fail.** Run: `pnpm --filter @cinewright/engine test -- footage`. Expected: FAIL, because the modules are missing.
- [ ] **Step 3: Implement.** Write the files above with the signatures given.
  - Overlap and range checks live in `validateCutList` after ajv (the schema can't express them).
  - The schema pins `additionalProperties: false`, integer `*_us ≥ 0`, and `fps` matching `^\d+/\d+$`.
- [ ] **Step 4: Run them and watch them pass.** Run: `pnpm --filter @cinewright/engine test -- footage && pnpm typecheck`. Expected: PASS, exit 0.
- [ ] **Step 5: Commit.** Message: `feat(footage): cut list, settings and silence tightening`.

---

### Task 3: Take detection

**Files:**
- Create: `engine/src/footage/normalize.ts`, `engine/src/footage/takes.ts`
- Test: `engine/test/footage/normalize.test.ts`, `engine/test/footage/takes.test.ts`, `engine/test/fixtures/footage/*.words.json` (hand-written transcripts)

**Interfaces:**
- Consumes: `Word`, `Removal`, `Note`, `FootageSettings` (Task 2).
- Produces:

```ts
export function normWords(text: string): string[];   // lower-case, strip punctuation except inner apostrophes, numerals → spoken words (0–9999, years 1100–2099 as "twenty fourteen"), split on spaces
export interface Utterance { index: number; start_us: number; end_us: number; words: Word[]; norm: string[] }
export function utterances(words: readonly Word[], s: FootageSettings): Utterance[]; // split after a word ending in . ? ! or where the next gap ≥ utterance_gap_ms
export function similarity(a: readonly string[], b: readonly string[]): number;     // 2·LCS / (|a|+|b|); 1 for two empty lists
export function parseScript(text: string): string[];                                // one line per non-blank line, trimmed
export function unscriptedRetakes(us: readonly Utterance[], words: readonly Word[], s: FootageSettings): Removal[];
export function scriptedRetakes(us: readonly Utterance[], lines: readonly string[], s: FootageSettings): { removals: Removal[]; notes: Note[] };
```

**Algorithm, unscripted.** For each utterance B (index j), find the latest A (i < j) such that all of these hold:
- `B.start_us − A.start_us ≤ window_ms`;
- `n = min(open_words, |A.norm|, |B.norm|) ≥ 2`;
- `similarity(A.norm[0:n], B.norm[0:n]) ≥ open_similarity`.

Then add a removal `[A.start_us, B.start_us)`, with `kind: "retake"`. Its confidence is `high` if either of these holds, otherwise `medium`:
- a restart phrase occurs, as a contiguous run of normalised words, in A's last 4 words or in the words between A.end and B.start;
- `similarity(A.norm, B.norm[0:|A.norm|]) ≥ high_similarity`.

`apply` is `confidence === "high"` and `check` is `confidence === "medium"`. `evidence` is `restarted: "<A text, ≤8 words>…" → "<B text, ≤8 words>…" (similarity <x.xx>)`, plus ` after "<phrase>"` when a restart phrase was found. Overlapping removals merge into one, which takes the lower confidence and joins the evidence with `; `.

**Algorithm, scripted.**
1. **Assign.** Each utterance goes to the line L that maximises `LCS(u.norm, L.norm)`, provided `LCS / |u.norm| ≥ open_similarity`. Otherwise it is unmatched.
2. **Group into attempts.** Walk the utterances in order. An utterance assigned to L starts a new attempt when `similarity(u.norm[0:2], L.norm[0:2]) ≥ open_similarity`, or when the previous assigned utterance was a different line. Otherwise it extends the current attempt.
3. **Coverage.** An attempt's coverage is `LCS(concat norm, L.norm) / |L.norm|`. It is complete when coverage ≥ `complete_coverage`.
4. **Keep the last complete attempt.** For each line with a complete attempt, every earlier attempt at L is a removal `[attempt.start, next attempt at L's start)`, with `high`, `apply` true and `check` false.
5. **No complete attempt.** A line with no complete attempt keeps its last attempt, removes the earlier ones as above, and adds a Note `line <k> never delivered in full`.
6. **Unmatched utterances.** One lying inside a removal is removed with it. Otherwise it gets a Note `unmatched speech: "<text>"`.

- [ ] **Step 1: Write the failing tests**

```ts
it("normWords spells numbers and strips punctuation", () =>
  expect(normWords("In 2014, it's £13 — 3 times!")).toEqual(["in","twenty","fourteen","it's","thirteen","pounds","three","times"]));
it("utterances split at sentence ends and long gaps", ...)
it("a false start before a full take is high and applied", ...)            // "So the main" | "So the main idea is simple." → removal [A.start, B.start), high
it("a restart phrase makes a weak match high", ...)                        // A ends "...sorry, let me start again"
it("a chain keeps only the last attempt", ...)                             // A, A′, A″ → one merged removal [A.start, A″.start)
it("similar openings are medium, not applied", ...)                        // "So the next thing is X." / "So the next thing is Y, which matters." → medium, apply false, check true
it("two unrelated sentences give no removal", ...)
it("a repeat outside window_ms is not a retake", ...)
it("scripted: keeps the last complete attempt of each line", ...)
it("scripted: a line split by a pause is one attempt", ...)
it("scripted: never delivered in full adds a note and keeps the last attempt", ...)
it("scripted: an aside between attempts is removed; one elsewhere is a note", ...)
```

- [ ] **Step 2: Run them and watch them fail.** Run: `pnpm --filter @cinewright/engine test -- footage`. Expected: FAIL, because `takes.js` is missing.
- [ ] **Step 3: Implement** the signatures above. The LCS is the plain O(n·m) dynamic programme over word arrays.
- [ ] **Step 4: Run them and watch them pass.** Run: `pnpm --filter @cinewright/engine test -- footage && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(footage): retake detection, scripted and unscripted`.

---

### Task 4: Media intake and cached transcription

**Files:**
- Create: `engine/src/footage/media.ts`, `engine/src/footage/transcript.ts`
- Test: `engine/test/footage/transcript.test.ts` (host, with the stub STT plugin pattern from `engine/test/transcribe.test.ts`), `engine/test/footage/media.container.test.ts`

**Interfaces:**
- Consumes: `SourceInfo`, `Word`, `FootageError` (Task 2).
- Produces:

```ts
export async function probe(video: string, image: string): Promise<SourceInfo>;
// ffprobe -show_streams -show_format -of json in the render image; fps = avg_frame_rate of the first video stream;
// vfr = r_frame_rate !== avg_frame_rate; duration_us from format.duration; sha256 of the file on the host (streamed).
export async function extractAudio(video: string, workDir: string, image: string): Promise<{ stt: string; source: string }>;
// stt: <workDir>/audio16k.wav, mono s16 16 kHz; source: <workDir>/audio.wav, mono s16 at the source rate. No audio → FootageError("no_audio").
export async function transcribeAudio(wav: string, workDir: string, options: {
  stt: readonly FoundPlugin[]; language: string; env?: Readonly<Record<string, string | undefined>>; provider?: string;
}): Promise<{ words: Word[]; plugin: string; version: string; model: string; reused: boolean }>;
// key = sha256Hash({ audio: sha256 of wav bytes, plugin id, version, language }); cache file <workDir>/transcript.json = { key, result }.
// Sample times → µs: Math.round(samples * 1e6 / sample_rate).
```

Docker runs use `dockerRunArgs` and `runDocker` from `@cinewright/plugin-sdk`, following `plugins/export-mp4/src/docker.ts`: input dir mounted read-only at `/x/in`, the work dir at `/x/out`, `--network none`. Plugin calls use the `PluginPool` pattern in `engine/src/jobs/transcribe.ts`. The first plugin offering `stt.transcribe` is chosen, or `--provider`.

- [ ] **Step 1: Write the failing tests**

```ts
// transcript.test.ts (stub plugin returns fixed words at 16 kHz)
it("converts sample times to microseconds", ...)                       // start 16000 → 1_000_000
it("a cached transcript is reused when the key matches", ...)          // second call: reused true, stub called once
it("a changed language misses the cache", ...)
it("a plugin error becomes PluginCallError naming the plugin", ...)
// media.container.test.ts — fixtures made in beforeAll with ffmpeg lavfi (testsrc2 + sine), 5 s
it("probe reads fps, duration and audio", ...)                          // fps "30/1", duration within 1 frame of 5 s
it("a video with no audio is no_audio", ...)
it("extractAudio writes 16 kHz mono and source-rate mono", ...)
```

- [ ] **Step 2: Run them and watch them fail.** Run the host tests, then the container tests (commands at the top). Expected: FAIL, because the modules are missing.
- [ ] **Step 3: Implement** the signatures above.
- [ ] **Step 4: Run them and watch them pass.** Run both commands. Expected: PASS. The container tests need both images; if an image isn't present locally, stop and ask before pulling or building it.
- [ ] **Step 5: Commit.** Message: `feat(footage): probe, audio extraction and cached transcription`.

---

### Task 5: Renderer

**Files:**
- Create: `engine/src/footage/render.ts`
- Test: `engine/test/footage/render.test.ts`, `engine/test/footage/render.container.test.ts`

**Interfaces:**
- Consumes: `CutList`, `SourceInfo`, `keptRanges`, `FootageSettings` (Task 2); `probe` (Task 4).
- Produces:

```ts
export interface Segment { start_frame: number; end_frame: number; start_sample: number; end_sample: number }
export function segments(kept: readonly Region[], fps: string, sampleRate: number): Segment[];
// start_frame = round(start_us · fps / 1e6), end_frame likewise; samples are derived from the frames:
// start_sample = start_frame · rate · den / num (exact rational, then round), so every segment's audio and video lengths match.
// Segments of zero frames are dropped.
export function ffmpegArgs(opts: { input: string; output: string; info: SourceInfo; segments: readonly Segment[]; s: FootageSettings; preview: boolean }): string[];
export async function renderCut(opts: { video: string; out: string; cut: CutList; info: SourceInfo; s: FootageSettings; image: string; preview: boolean }): Promise<void>;
```

**`ffmpegArgs` contents:**
- **Preamble:** `-nostdin -v error -y -filter_threads 1`.
- **VFR sources:** the input is first passed through `fps=<fps>`.
- **Per segment:** `[0:v]trim=start_frame=..:end_frame=..,setpts=PTS-STARTPTS[vN]` and `[0:a]atrim=start_sample=..:end_sample=..,asetpts=PTS-STARTPTS,afade=t=in:d=<fade>,afade=t=out:st=<len−fade>:d=<fade>[aN]`.
  - There is no fade-in on the first segment and no fade-out on the last.
- **Join:** `concat=n=N:v=1:a=1`.
- **Encode:** the `encode` settings with `-threads 1 -fflags +bitexact -map_metadata -1`.
- **Preview:** scales to `preview.height` and uses the preview preset and CRF.

The output is written to a temp name in the output folder and renamed into place on success, so a failed render leaves no partial file.

- [ ] **Step 1: Write the failing tests**

```ts
// render.test.ts
it("segments snap to whole frames and derive samples from frames", ...)   // fps 30000/1001, 48 kHz: frame 300 → sample 480480
it("audio and video lengths match for every segment", ...)
it("no fade-in on the first segment, no fade-out on the last", ...)
it("a VFR source gets an fps filter", ...)
it("preview scales to 540 and uses the preview encoder", ...)
// render.container.test.ts — 60 s lavfi source (testsrc2 + 1 kHz sine with 50 ms silences every 1.5 s)
it("output length equals the sum of kept frames", ...)                    // ffprobe nb_frames
it("40 cuts keep audio and video lengths equal to the frame", ...)
it("two renders give identical framemd5 and PCM hashes", ...)
it("a failed ffmpeg leaves no output file and throws FootageError render_failed", ...)
```

- [ ] **Step 2: Run them and watch them fail.** Expected: FAIL, because `render.js` is missing.
- [ ] **Step 3: Implement** the signatures above.
- [ ] **Step 4: Run them and watch them pass.** Run the host and container commands. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(footage): frame-exact renderer with click-free joins`.

---

### Task 6: Orchestration and report

**Files:**
- Create: `engine/src/footage/report.ts`, `engine/src/footage/clean.ts`
- Test: `engine/test/footage/report.test.ts`, `engine/test/footage/clean.test.ts` (host: probe, extract, transcribe and render are injected as fakes)

**Interfaces:**
- Consumes: everything from Tasks 2–5.
- Produces:

```ts
export function formatReport(cut: CutList, words: readonly Word[]): string;
// Header: source length, cleaned length, removed by kind (m:ss.s). Then "CHECK" section (check removals and notes, by time),
// each: id, source timecode (h:mm:ss.s), length, apply yes/no, ≤10 transcript words either side, evidence. Then "REMOVED" one line each.
export interface CleanOptions {
  video: string; workDir?: string; script?: string; language?: string; set?: Record<string, string>;
  yes?: boolean; preview?: boolean; out?: string; force?: boolean;
  image: string; stt: readonly FoundPlugin[]; env?: Readonly<Record<string, string | undefined>>; provider?: string;
  deps?: Partial<{ probe: typeof probe; extractAudio: typeof extractAudio; transcribeAudio: typeof transcribeAudio; renderCut: typeof renderCut }>;
}
export interface CleanResult { workDir: string; cutlist: string; report: string; output?: string; removed_us: number; check: number }
export async function cleanFootage(o: CleanOptions): Promise<CleanResult>;
export async function renderFootage(o: { video: string; workDir?: string; out?: string; force?: boolean; preview?: boolean; image: string; deps?: CleanOptions["deps"] }): Promise<string>;
export function setFootageRemoval(workDir: string, id: string, apply: boolean): void;
```

**Behaviour:**
- **Working folder.** `workDir` defaults to `<dir>/<basename>.cinewright/`. Output defaults to `<dir>/<basename>.clean.mp4`, or `.preview.mp4` with `--preview`.
- **Combining removals.** `cleanFootage` merges silence and retake removals. Where they overlap, the retake wins its span, and a silence removal fully inside a retake is dropped.
- **Notes.** A VFR source adds the note `variable frame rate converted to <fps>`.
- **`--yes`** sets `apply = true` on `medium` removals and then renders.
- **Files written.** `cleanFootage` writes `cutlist.json` and `report.txt`.
- **`renderFootage` checks first:**
  - it re-hashes the source and throws `FootageError("source_changed")` on a mismatch;
  - it throws `FootageError("exists")` if the output exists and `force` is not set.

- [ ] **Step 1: Write the failing tests**

```ts
it("writes cutlist.json and report.txt in <name>.cinewright", ...)
it("a retake absorbs the silence removals inside it", ...)
it("--yes applies medium removals and renders", ...)
it("no words is FootageError no_speech", ...)
it("render refuses a changed source", ...)
it("render refuses an existing output without force", ...)
it("check items come first", ...)                                          // report.test.ts
it("totals add up: source − removed = cleaned", ...)                       // report.test.ts
```

- [ ] **Step 2: Run them and watch them fail.** Expected: FAIL.
- [ ] **Step 3: Implement** the signatures above.
- [ ] **Step 4: Run them and watch them pass.** Run: `pnpm --filter @cinewright/engine test -- footage && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(footage): clean and render orchestration with review report`.

---

### Task 7: CLI command

**Files:**
- Create: `cli/src/commands/footage.ts`
- Modify: `cli/src/main.ts` (add `footage` to `COMMANDS` and `FOOTAGE_USAGE` to `USAGE`), `cli/README.md` (command list)
- Test: `cli/test/footage.test.ts`, following `cli/test/narrate.test.ts`, with the engine functions mocked at their module boundary

**Interfaces:**
- Consumes: `cleanFootage`, `renderFootage`, `setFootageRemoval`, `FootageError`; `pluginPath` from `cli/src/commands/narrate.ts`; `findPlugins("stt", …)`.
- Produces: `FOOTAGE_USAGE` and `footage(argv: string[], io: Io): Promise<number>`, with this usage text, verbatim:

```
usage: cinewright footage clean <video> [--script <file>] [--work <dir>] [--language en] [--set <key=value>]... [--preview] [--yes] [--out <file>] [--force] [--image <ref>] [--plugins <dir>]... [--provider <id>] [--json]
       cinewright footage set <id> keep|cut [--work <dir>] [--json]
       cinewright footage render <video> [--work <dir>] [--out <file>] [--force] [--preview] [--image <ref>] [--json]
```

- **Image.** `--image`, or `CINEWRIGHT_IMAGE`; missing is a usage error, as in `render`.
- **Error mapping** to exit codes is in Global Constraints: `FootageError` codes `no_audio`, `no_speech` and `invalid_cutlist` are 3; `source_changed` and `exists` are 4; `render_failed` is 8; `PluginCallError` or `TranscribeError` is 9.
- **`--json`** prints `CleanResult`. Text mode prints the totals, the number of check items, and the paths.

- [ ] **Step 1: Write the failing tests:** usage errors → 2; each error code → its exit code; `set r3 keep` flips `apply`; `--json` shape.
- [ ] **Step 2: Run them and watch them fail.** Run: `pnpm --filter @cinewright/cli test -- footage`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and watch them pass.** Run: `pnpm --filter @cinewright/cli test -- footage && pnpm typecheck && pnpm lint`. Expected: PASS, and no new lint warnings.
- [ ] **Step 5: Commit.** Message: `feat(cli): cinewright footage clean, set and render`.

---

### Task 8: End-to-end fixture and real-recording check

**Files:**
- Test: `engine/test/footage/clean.container.test.ts`

**Fixture (built in `beforeAll`):**
1. **Speech.** Kokoro in the audio image (the synthesis snippet in `engine/test/stt-whisperx.container.test.ts`, voice `af_heart`, seed 1234) speaks these clips, each saved separately:
   - `"Welcome to the footage cleaning test."`
   - `"The main idea of this"`
   - `"sorry, let me start again."`
   - `"The main idea of this project is simple."`
   - `"We remove the silence and keep the last take."`
   - `"Thanks for watching."`
2. **Assembly.** FFmpeg in the render image joins them with these gaps after each clip: 0.4 s, 0.3 s, 0.4 s, 3 s, 8 s, 1 s. The picture is a 1280×720 `testsrc2` at 30 fps. The script file holds the four intended lines.

The expected cut list (ground truth) follows from the known clip boundaries.

- [ ] **Step 1: Write the failing tests**

```ts
it("unscripted: one high retake covering the false start and the apology", ...)   // within pad.lead/tail of [clip2.start, clip4.start)
it("scripted: the same retake and no notes", ...)
it("the 3 s pause is tightened, the 8 s pause is tightened and check", ...)
it("render length equals kept frames and passes the sync check", ...)
it("a second run reuses the transcript and writes a byte-identical cutlist", ...)
```

- [ ] **Step 2: Run and confirm the result.** Run the container command. Expected: PASS. If a test fails, the code is wrong, not the fixture: debug it, don't loosen the tolerance.
- [ ] **Step 3: Check against real recordings.** If `fixtures/personal/footage/` has recordings, run `cinewright footage clean` on each. Compare the report with the flubs listed in `spike-notes.md`, and record recall and false cuts in the design doc's §Spike results. This is not a gate; it goes in the PR description.
- [ ] **Step 4: Run the whole repo.** Run: `pnpm typecheck && pnpm lint && pnpm test && uv run pytest`. Expected: all pass.
- [ ] **Step 5: Commit.** Message: `test(footage): end-to-end fixture with a known retake`.

---

### Task 9 (optional, only if the maintainer asks): LLM judge and OTIO export

These are left out unless the maintainer answers the design's open question 2 with "timeline", or asks for the judge. When asked, each becomes its own task in this format:

- **Judge.** `--judge` sends `medium` retakes to `llm.generate`, with the cost from `llm.estimate` printed first and the run capped by the budget rules. Answers are frozen in `<work>/judge.json`, keyed by the two utterances' text.
- **OTIO.** `--otio <file>` writes one track whose clips are `keptRanges` over the source media reference, with the file-URL normalisation noted in DESIGN_SPEC §Professional interchange.
