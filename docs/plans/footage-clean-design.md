# Footage clean — Design

**Status:** approved 2026-12-14. Written 2026-12-14. The implementation plan is `docs/plans/footage-clean.md`.

## Intent

The maintainer records talking-head and presenter videos. Editing them by hand means two chores:
- cutting out dead air;
- finding each flubbed take and keeping only the corrected retake that follows it.

`cinewright footage clean` does both. It reads a recording, proposes a cut list, and renders the cleaned video once the cut list is approved. The user should be able to drop in a raw recording and get back a tight, watchable cut. They review a short list of proposed cuts rather than scrubbing a timeline.

This is the first piece of real footage in Cinewright. The roadmap places footage in v0.4 (`docs/DESIGN_SPEC.md` §Roadmap). The cut list is designed so it can later become a footage track in the IR.

## Goals, non-goals, anti-goals

**Goals**
- **Tighten silence.** Every pause longer than a set limit is shortened to a short natural gap. Cuts fall between words, never inside one.
- **Remove failed takes.** When the speaker stops and says the same thing again, keep the last complete attempt and remove the earlier ones.
- **Use a script when there is one.** With a script, take detection matches each attempt against the script lines. Without one, it looks for repeated openings in the transcript.
- **Propose first, then render.** The cut list and a readable report come first; rendering comes after approval (D25's propose-then-approve rule). A `--yes` flag runs both in one step for fully automatic use.
- **Deterministic.** The same recording, settings and image give the same cut list and the same output (D33). The transcript is frozen, so a rerun never calls STT again.
- **Never touch the source.** Output always goes to a new file.

**Non-goals (this milestone)**
- Removing filler words ("um", "uh") inside a sentence. This could be a later flag; it needs the same word timings.
- Languages other than English. The STT plugin is English only and says so (`unsupported`).
- Multi-camera recordings, or audio recorded separately from the camera (syncing two sources).
- Colour, loudness normalisation, captions and titles. The cleaned file can go through the normal Cinewright pipeline later.
- Trimmed video plates and footage audio in HyperFrames compositions. This is v0.4 work, which this cut list feeds.

**Anti-goals: failures even if everything technically runs**
- Clipping the start or end of a word, or an audible click at a join.
- Keeping the flubbed take and dropping the good one. This is worse than leaving both in.
- Cutting a deliberate pause, for example the speaker going quiet while something happens on screen, without the user seeing it in the review list.
- Audio drifting out of sync with the picture after many cuts.
- Silently giving up. Any recording the tool can't handle (no speech found, not English, no audio track) stops with a clear message and writes no output.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **A standalone command.** It writes a cut list and renders it with FFmpeg. | It needs no Cinewright project, cast or brief, so it works on any recording today. It reuses STT, the silence scan and the render image. It does not yet put footage on a Cinewright timeline. |
| B | **Footage as a layer in the IR.** Trimmed video plates plus a footage audio track, composited by HyperFrames. | This is the eventual home, but it needs in-points on plates, a footage audio path into the mixer, and IR schema changes (all v0.4). It is far more work before the user gets anything. |
| C | **Export only a timeline** (OTIO or FCPXML) for Resolve or Premiere. | It is cheap, and the user keeps fine control in their editor. But it doesn't give "automatic": the user must still open an editor and export. It is kept as an optional extra output of A (task 7). |

A was picked in conversation on 2026-12-14. The cut list format is designed for B: each kept range is a source in/out pair, which is exactly what a trimmed plate and an OTIO clip need.

## How it works

```
recording.mp4
  └─ probe (ffprobe): duration, frame rate, audio stream; refuse if no audio
  └─ extract audio: 16 kHz mono WAV for STT, plus the source audio for the energy scan
  └─ transcribe (stt_whisperx, stt.transcribe): words with start/end, frozen by content hash
  └─ speech regions: words → regions, refined with the PCM energy scan
  └─ take detection: scripted (--script) or unscripted (repeated openings)
  └─ cut list + report  ──(user reviews, may flip any cut)──▶  render (FFmpeg) → recording.clean.mp4
```

### Working folder
- Each recording gets a folder next to it, `<name>.cinewright/`, or `--work <dir>` if given.
- It holds:
  - `transcript.json`, keyed by the sha256 of the audio, the plugin id and version, and the language;
  - `cutlist.json`;
  - `report.txt`.
- A rerun reuses the transcript when its key matches. Changing a setting only redoes detection, which takes milliseconds.

### Transcription
- It reuses `stt_whisperx` through the plugin pool, as `engine/src/jobs/transcribe.ts` does for takes.
- That job is tied to a take; it is generalised to any audio file and cache folder (`transcribeAudio`).
- Times come back as samples at 16 kHz.
- Long recordings are fine: WhisperX segments with voice activity detection.

**Risk, checked first (task 1).** Whisper tends to "clean up" speech. It may drop a false start ("So the main— so the main idea is" becomes "So the main idea is"), which hides the evidence of a retake. The spike measures this on real recordings. If short false starts are lost, the mitigations, in order, are:
1. Give the decoder a disfluent initial prompt, a known way to get closer to verbatim output.
2. Use a larger model than `faster-whisper-small`. This needs a new pinned model in the audio image, which means a download, so ask first.
3. Treat a word whose duration is too long for its letters as a sign of hidden speech, and flag it for review.

### Speech regions and silence
1. **Group words.** Words are grouped into speech regions, splitting where the gap between words is at least `gap.split_ms`.
2. **Pad and snap edges.** Each region gets `pad.lead_ms` before and `pad.tail_ms` after. Each edge is then moved to the quietest 10 ms point within the pad, measured on the source audio. Transcript word edges are approximate; snapping to a quiet point is what prevents clipped consonants and clicks.
3. **Tighten each gap.** Every gap between regions longer than `gap.max_ms` is shortened to `gap.keep_ms`, not removed outright, so speech keeps a natural rhythm. A cut shorter than `cut.min_ms` isn't worth making and is skipped.
4. **Flag long gaps.** Gaps longer than `gap.review_ms` are still tightened, but marked `check` in the report. These are the likely deliberate pauses (a demo, a slide change).
5. **Edges of the recording.** Leading and trailing silence (before the first word, after the last) is removed down to `pad.lead_ms` and `pad.tail_ms`. If it is longer than `gap.review_ms`, it is marked `check`.
6. **Sound the transcript missed.** A silence removal holding at least `energy.min_sound_ms` (300 ms) of sound within `energy.speech_drop_db` (15 dB) of the median speech level is marked `check`. It is likely speech the transcript dropped.

The energy scan is a 10 ms RMS on the source audio. It is new code in `engine/src/footage/energy.ts`; `critic-media`'s `scanPcm` finds runs rather than levels, so nothing is moved.

### Take detection
The transcript's speech regions are split further into **utterances**, at sentence ends (a word ending in `.`, `?` or `!`) and at gaps of at least `take.utterance_gap_ms`. Detection works on utterances, with words normalised: lower case, punctuation stripped, numbers in spoken form (reusing `normalize.spoken_form`'s rules where possible).

**Scripted mode (`--script file.txt`)**
1. **Read the script.** One line of the script is one line to deliver; blank lines are ignored.
2. **Match utterances to lines.** Each utterance, or a run of consecutive utterances, is matched to script lines with a word-level alignment. This is a sequence match over normalised words, which tolerates small paraphrases.
3. **Collect attempts per line.** The attempts at a line are the utterances matched to it. An attempt is **complete** when it covers at least `take.complete_coverage` of the line's words.
4. **Keep the last complete attempt.** For each line, keep the last complete attempt and remove every earlier attempt at it, complete or partial. A partial attempt after the kept one is proposed as `medium` for review, because it may be an ad-lib.
5. **No complete attempt.** If a line has none, keep the last attempt and flag it `check` ("line 7 never delivered in full").
6. **Unmatched speech.** Speech that matches no script line (an aside, a cough, "okay, again") is removed if it lies between attempts at the same line. Otherwise it is kept and flagged.

**Unscripted mode (no script)**
1. **A restart.** Utterance B restarts earlier utterance A when both of these hold:
   - B's first `take.open_words` normalised words match A's opening, with similarity of at least `take.open_similarity`;
   - A started no more than `take.window_ms` before B.
2. **Remove the earlier attempt.** A, from its start to B's start, is removed as a failed take. This includes any words between them, such as "sorry, let me redo that".
3. **Chains.** These resolve to the last attempt: A, A′ and A″ keep only A″.
4. **Confidence.**

   | Level | When | What happens |
   |---|---|---|
   | `high` | A restart cue: A ends with a restart phrase of two or more words ("…sorry, let me start again"), or the speech between A and B is made only of restart phrases (the list is in settings). Or B repeats A exactly. Or A breaks off unfinished (no `.`, `?` or `!`) and agrees with B's start with similarity at least `take.high_similarity`. Never when more than two other utterances lie between them. | Cut is applied |
   | `medium` | Everything else above the threshold, such as two finished sentences that start alike | Cut is proposed, but marked `check` and not applied unless `--yes` is given |

   (Changed after the final review, 2026-12-14. A lone "again" or "cut", or a finished sentence that a longer one extends, had been cutting real content at `high`.)

5. **Optional LLM judge.** `--judge` sends only the `medium` cases to the LLM plugin (`llm.generate`, `plugins/llm-anthropic`; `llm.estimate` gives the cost shown first) with the two utterances' text. It asks which one to keep, or whether the speaker said two different things. Answers are frozen in the working folder. It is off by default, because it costs money and needs the API key; the run prints its estimated cost first.

### The cut list
`cutlist.json` is validated by a JSON schema in `engine/schema/cutlist.schema.json`. It also carries a `notes` list for flags that remove nothing.

- **Times** are integer microseconds in the source's own timeline. This is my call: it is exact enough to snap to any frame rate or sample rate, and needs no rational. The renderer snaps video to whole frames and audio to whole samples.
- **The `apply` field.** Every removal carries `apply: true | false`. The user reviews by flipping it, either by editing the file or with `cinewright footage set <id> keep|cut`. Rendering always reads the file, so the review is never lost.

```json
{
  "schema_version": 1,
  "source": { "path": "talk.mp4", "sha256": "…", "duration_us": 612480000, "fps": "30000/1001", "sample_rate": 48000 },
  "settings_hash": "…",
  "transcript": { "plugin": "stt_whisperx", "version": "0.1.0", "model": "…" },
  "removals": [
    { "id": "r1", "kind": "silence", "start_us": 0, "end_us": 2310000, "apply": true, "confidence": "high", "check": false, "evidence": "leading silence" },
    { "id": "r7", "kind": "retake", "start_us": 48120000, "end_us": 55900000, "apply": true, "confidence": "high", "check": false,
      "evidence": "restarted: \"the main idea of this…\" → \"the main idea of this project is…\" (similarity 0.92)" }
  ]
}
```

The kept ranges are the complement of the applied removals; they are computed, not stored.

### Report
`report.txt` is written for a person to read. It has:
- **Totals:** source length, cleaned length, and time removed by kind.
- **The `check` items first,** each with its id, source timecode, length, transcript text either side, and why it was flagged.
- **Every other removal,** one line each.

`--preview` also renders a low-resolution draft (540p, fast preset), so the user can watch before the full render.

### Render
- **Where it runs.** FFmpeg runs in the render image, as `plugins/export-mp4` does, with the network off. It uses one `filter_complex`: `trim`/`atrim` for each kept range, then `concat`.
- **Video.** Hard cuts (jump cuts). A short crossfade could be a later flag.
- **Audio.** A `afade` of `join.fade_ms` (default 8 ms) out and in at every join, so there are no clicks.
- **Sync.** It cannot drift. Every range is cut to a whole frame, and its audio is that frame span in samples, so each segment's audio and video lengths match exactly.
- **Variable frame rate.** Phone recordings are often VFR. They are converted to the probed nominal rate as constant frame rate before cutting, and the report says so.
- **Output.** Same resolution and frame rate as the source. H.264 and AAC, with the delivery settings `export-mp4` uses. Re-encoding is required: copying streams can only cut at keyframes.
- **Name.** The output is `<name>.clean.mp4`, or `--out`. An existing file is never overwritten without `--force`.

### Commands

```
cinewright footage clean <video> [--script <file>] [--work <dir>] [--judge] [--preview] [--yes] [--out <file>] [--json]
cinewright footage set <id> keep|cut [--work <dir>]
cinewright footage render <video> [--work <dir>] [--out <file>] [--force] [--json]
```

- **`clean`** stops after writing the cut list and report. With `--yes`, it renders straight away, applying `high` and `medium` cuts.
- **`render`** refuses if the source's hash no longer matches the cut list.
- **Thin CLI.** Like every CLI command, these are a thin shell over engine functions in `engine/src/footage/` (M8's rule). Exit codes use `cli/src/exit-codes.ts`.

### Settings and defaults
Defaults live in `engine/settings.json` under `footage`. Every value can be overridden with `--set key=value`, and the overrides are part of `settings_hash`. All defaults below are my calls; task 1 will check them on real recordings.

| Key | Default | Why |
|---|---|---|
| `gap.split_ms` | 350 | A pause long enough to be a breath between phrases |
| `gap.max_ms` | 500 | Gaps up to this stay untouched |
| `gap.keep_ms` | 250 | What a long gap is shortened to: natural, not breathless |
| `gap.review_ms` | 5000 | Longer pauses are likely deliberate; flag them |
| `pad.lead_ms` / `pad.tail_ms` | 100 / 200 | Word edges from alignment are approximate; tails decay slowly |
| `cut.min_ms` | 300 | A smaller cut gains little and risks a jumpy picture |
| `join.fade_ms` | 8 | Long enough to hide a click, too short to hear |
| `take.utterance_gap_ms` | 700 | |
| `take.open_words` | 4 | Fewer words match by chance ("so the next thing") |
| `take.open_similarity` / `take.high_similarity` | 0.75 / 0.9 | |
| `take.window_ms` | 60000 | A restart comes soon after the flub |
| `take.complete_coverage` | 0.9 | |

## Testing
- **Host unit tests (no container).**
  - Speech regions, gap tightening and snapping, on synthetic word lists and synthetic PCM.
  - Take detection, scripted and unscripted, on hand-written transcript JSON. This covers restarts, chains, near-misses that must not be cut (two different sentences that start alike), unmatched asides, and a line never delivered in full.
  - The filter graph builder, given a cut list, checked against expected FFmpeg arguments.
- **End-to-end fixture.**
  - A synthetic recording built from `tts_kokoro`: a script with one line flubbed and then redone, a restart phrase, a 3 s pause and an 8 s pause, over a test-pattern picture.
  - It has known ground truth.
  - The container test checks:
    - the cut list matches the ground truth within the pad tolerances;
    - the output's length equals the sum of kept ranges to the frame;
    - audio and video lengths match;
    - two runs give the same `framemd5` and PCM hash (D33).
- **Real recordings.** Kept in `fixtures/personal/` (git-ignored; M8), which never gates CI. The maintainer's own recordings are used in task 1 and checked again at the end.

## Tasks (about one milestone)
1. **Spike on 2–3 real recordings (throwaway).**
   - Measure whether WhisperX keeps false starts and restarts.
   - Measure word-edge accuracy at cuts.
   - Hand-tune the defaults.
   - Outcome: settings values, and the model and prompt decision (ask before any new model download).
2. **Speech regions and silence tightening,** with the cut list schema and settings. Host tests.
3. **Take detection,** scripted and unscripted, with confidence. Host tests.
4. **Media intake.**
   - Probe, audio extract, `transcribeAudio` with the working-folder cache.
   - Move the shared PCM energy scan out of critic-media.
   - Container test.
5. **Renderer.** Filter graph, VFR handling, fades, sync guarantee. Container test, including determinism.
6. **Commands and report.**
   - `footage clean`, `footage set`, `footage render`, `--preview`, `--yes`.
   - The end-to-end kokoro fixture.
7. **Extras, if wanted:**
   - the `--judge` LLM pass for `medium` take cases;
   - `--otio` export of the kept ranges as a timeline for Resolve and Premiere, with the path normalisation the spec notes.

## Left to the builder
- The sequence-alignment algorithm for scripted matching. A word-level `difflib`-style matcher is enough; no new dependency.
- The exact restart phrase list, and how "numbers in spoken form" is shared between Python and TypeScript.
- The report's layout.

## Open questions for the maintainer
1. **Script or no script.** Do your recordings usually follow a written script? If not, unscripted mode carries the weight, and task 1 should test it first.
2. **Output.** A finished MP4, or a timeline to keep editing in Resolve or Premiere? If a timeline, OTIO export moves from task 7 into the core.
3. **Sample recordings for task 1.** Two or three typical raw recordings, ideally with real flubs. They stay local, in `fixtures/personal/`, never committed.
