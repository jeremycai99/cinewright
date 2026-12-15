# cinewright CLI

`cinewright` is how people and agents (Claude Code, Codex and others) create and edit a project. Every IR write goes through the IR store: never edit `cinewright.json` or `sequences/*.json` by hand (D25, D40). A file changed outside the store makes the project fail to load (exit 6).

## Commands

```
cinewright init <dir> --id <project_id> --deliverable <id>=<profile name or path> [--deliverable …] [--pack <id>] [--title <text>] [--workflow <id>] [--budget <usd>] [--json]
cinewright patch apply|propose --file <patch.json> [--project <dir>] [--frames] [--json]
cinewright patch approve <pending_id> [--project <dir>] [--json]
cinewright patch reject <pending_id> [--reason <text>] [--project <dir>] [--json]
cinewright patch list --pending [--project <dir>] [--json]
cinewright patch revert <revision> [--project <dir>] [--json]
cinewright show [<id>] [--depth <n>] [--frames] [--resolved --pack <tokens.json> [--deliverable <id>]] [--json] [--project <dir>]
cinewright status [--project <dir>] [--json]
cinewright schema [<kind> | tokens [--json]]
cinewright components [<id>] [--json]
cinewright pack pin <pack_id> [--project <dir>] [--json]
cinewright compile <shot_id> --deliverable <id> [--timing <timing.json>] --out <dir> [--project <dir>] [--json]
cinewright render-shot <shot_id> --deliverable <id> [--timing <timing.json>] [--image <ref>] [--project <dir>] [--json]
cinewright narrate [--project <dir>] [--line <id>]... [--retake <line>]... [--provider <id>] [--plugins <dir>]... [--json]
cinewright timing [--out <file>] [--project <dir>] [--json]
cinewright compose [--project <dir>] [--sequence <id>] [--provider <id>] [--plugins <dir>]... [--json]
cinewright mix --deliverable <id> [--image <ref>] [--project <dir>] [--json]
cinewright plan [--deliverable <id>]... [--run <id>] [--image <ref>] [--plugins <dir>]... [--project <dir>] [--json]
cinewright render [--deliverable <id>]... [--until narrate|timing|compose|shots|mix|captions|assemble|critique] [--no-critics] [--vision] [--approve-final] [--jobs-only] [--retake <line>]... [--provider <id>] [--out <dir>] [--image <ref>] [--plugins <dir>]... [--project <dir>] [--json]
cinewright review [<gate>] [--project <dir>] [--run <id>] [--plugins <dir>]... [--json]
cinewright review budget [--cap <usd>] [--plugins <dir>]... [--project <dir>] [--json]
cinewright review approve <gate> [--project <dir>] [--json]
cinewright review reject <gate> --note <text> [--project <dir>] [--json]
cinewright review variants <gate> <entity> [-n <count>] [--project <dir>]
cinewright review choose <variant> --run <id> [--project <dir>] [--json]
cinewright review waive <finding> --note <text> [--project <dir>] [--json]
cinewright tasks [--project <dir>] [--json]
cinewright tasks show <id> [--project <dir>]
cinewright tasks submit <id> --file <output.json> [--project <dir>]
cinewright export --to <dir> [--deliverable <id>]... [--image <ref>] [--plugins <dir>]... [--project <dir>] [--json]
cinewright log [--decisions | --patches | --events | --spend | --findings] [--entity <id>] [--run <id>] [--limit <n>] [--project <dir>] [--json]
cinewright assets prune [--dry-run] [--project <dir>] [--json]
cinewright assets add <file> --id <asset_id> --role image|sfx|music [--license <terms>] [--non-commercial] [--project <dir>] [--json]
cinewright storyboard apply --file <storyboard.json> [--project <dir>] [--json]
cinewright doctor [--image <ref>] [--plugins <dir>]... [--json]
cinewright footage clean <video> [--script <file>] [--work <dir>] [--language en] [--set <key=value>]... [--preview] [--yes] [--out <file>] [--force] [--image <ref>] [--plugins <dir>]... [--provider <id>] [--json]
cinewright footage set <id> keep|cut [--work <dir>] [--json]
cinewright footage render <video> [--work <dir>] [--out <file>] [--force] [--preview] [--set <key=value>]... [--image <ref>] [--json]
```

`doctor` (M8.5) checks this machine: Docker reachable, the render and audio images present at the digests locked in `container/image.lock.json` and `container/audio/image.lock.json` (or `--image`, `CINEWRIGHT_IMAGE` and `CINEWRIGHT_AUDIO_IMAGE`), the Node version against `.node-version`, Python, each installed plugin's secrets by name (never their values), and the CAS remote in `CINEWRIGHT_CAS_REMOTE`. It exits 0 when a keyless Manual render can work and 3 otherwise; each failing check names what is missing and how to fix it. Missing keys and an unreachable remote are reported as warnings: only agents and tier A fixtures need them. `docs/SETUP.md` is the setup guide.

`footage` (docs/plans/footage-clean-design.md) cleans up a recording made outside a project; it needs no project. `clean` transcribes the recording (English, the first STT plugin, cached in the working folder `<name>.cinewright/` or `--work`), tightens every pause longer than half a second and finds failed takes: an utterance that restarts an earlier one, or with `--script` (one line to deliver per line) every attempt at a line but the last complete one. It writes `cutlist.json` and `report.txt` and stops, so the cuts can be reviewed: uncertain ones are listed first under CHECK and not applied. `set <id> keep|cut` flips one; `render` renders the kept ranges to `<name>.clean.mp4` (`--preview`: a 540p draft) with FFmpeg in the render image, frame-exact with an 8 ms audio fade at each join. `--yes` applies every proposed cut and renders at once. `--set key=value` overrides a default in `engine/settings.json` → `footage`. It never writes over the source or, without `--force`, an existing output. Exit codes: 3 for a recording it cannot clean (unreadable, no audio, no speech) or an invalid cut list, 4 when the source changed since the cut list or the output exists, 8 when FFmpeg fails, 9 when transcription fails.

`init` writes a budget cap (D17): `--budget <usd>`, else the engine's default, `default_budget_usd` in `engine/settings.json` ($5). `--workflow <id>` sets `settings.workflow` to a template in `engine/templates/` (`explainer`, `ad`). `--deliverable` takes a delivery profile name from `registry/profiles/` (`landscape_web`, `vertical_social`; see `registry/README.md`) or a path to a profile file: anything with a `/` or ending in `.json`. An unknown name exits 2 and lists the names. `--pack` chooses the style pack (default `neutral`): `init` sets `style.pack` and pins the pack's version and content hash in `packs`, so a later change to the pack never silently changes the project. When a pack changes on disk, compiling fails with `pack.pin_mismatch` until `cinewright pack pin <id>` records the new pin as a new revision. Packs are found in each folder of `CINEWRIGHT_PACK_PATH` (separated like `PATH`), then in the repository's `packs/`.

`compile` and `render-shot` reach the shot's backend through the engine's plugin registry (M5.4a); the CLI imports no plugin package. `compile` is a developer tool until `cinewright render` (M5.4): it compiles one shot for one deliverable into a HyperFrames composition (`plugins/backend-hyperframes`), and exits 3 listing every compile error with its entity, field and rule. `render-shot` compiles the shot into `.cinewright/compiled/` and renders it in the render image (`--image` or `CINEWRIGHT_IMAGE`) with the network off and run limits, into the disposable cache `.cinewright/cache/renders/<key>/`; a cached render runs no container. A failed render exits 8 naming the shot and the limit or error.

`narrate` is a developer tool until `cinewright render` (M4): for each line (or each `--line`), it keeps a valid user-selected take, reuses a take of the routed TTS provider whose request key still matches, or makes one, and selects it on the line as the `narration` job. `--retake` always makes a new take. Providers are routed by `--provider`, then `settings.providers.tts`, then free plugins the speaker has a binding for, then paid ones whose secrets are set (D29). Plugins are found on `--plugins` folders, `CINEWRIGHT_PLUGIN_PATH`, then the first-party `plugins/`. A provider failure exits 9 naming the line and provider; takes already made are kept, so a re-run makes only the rest. A refused line (a cloned voice with no consent record) exits 3 with its finding.

`compose` (M4.3a) chooses a music bed for each sequence from a music provider (`--provider`, then `settings.providers.music`, then free plugins first) and selects it in `sequence.music`, keeping a bed the user chose and reusing one whose request still matches. The request comes from the pack's `sound.music` tokens, the sequence's mood and `music_bed`, and its solved length; beds are instrumental. Where `sound.sfx.enabled` is true, each name in a scene's `sound.sfx` becomes a sound effect. The first-party `library_audio` plugin reads `library.json` files on `CINEWRIGHT_AUDIO_LIBRARY_PATH`. No matching bed is a `compose.no_match` finding (exit 3); a provider failure exits 9.

`render` (M5.4b) runs every non-agent job in order: narrate each line, solve the timing, compose music, render each shot and transition segment per deliverable, mix, write caption sidecars, and assemble. Each step reports its key and whether its cache hit, so an edit re-does only what it changed. `--until narrate|timing|compose|shots|mix|captions|assemble|critique` stops after a stage; `--out <dir>` copies each deliverable's MP4, `.srt`, `.vtt` and a provenance `manifest.json` there. Error findings (a line with no valid take, a shot that starts outside its scene, a compile error) stop the run after the step that reports them and exit 3; a render failure exits 8; a provider failure exits 9. Last comes the critique step (M6.1a; `--no-critics` skips it): `render.check` per shot (HyperFrames `check` and text boxes at the shot's keyframes, cached in its render entry), a frozen transcript of each selected take that has none, when an STT plugin offers `stt.transcribe` (M6.1c; reused afterwards), every `critic` plugin (first-party: `critic_layout`, `critic_media`, `critic_script`), the licence and consent check, and the solver's findings, merged and deduped by signature into `.cinewright/cache/reports/<assembly key>.json` (`{ deliverable, revision, critics: [{ id, version, baseline? }], findings, measured }`). Each finding prints with its rule, entity path, deliverable, frame and id (`f_…`, stable while the defect persists). `--approve-final` (tier B, M8.3b) runs the whole workflow instead: the agents, the pipeline, the critique and the fix loop, with the final gate approving itself with the reason `auto` (the only approval no person makes, D41). It exits 0 when the run is done, 11 or 12 when it pauses (`--json`: `{ status, run, pause? }`). `--vision` adds the vision critic (M6.2): an agent role with no write scope that scores each shot's keyframe stills and each scene's shots on the rubric in `eval/rubrics/craft/v1.json` (hierarchy, composition, legibility, pack conformance; rhythm, continuity) against the brief, the pack's rules and the craft rules. It is a paid model call per shot and scene, through cassettes per `CINEWRIGHT_CASSETTE_MODE`; its findings (`vision.<criterion>`) are warnings and never block, and its scores are in `measured` as `vision.<criterion>.<target>`. A cassette miss reports `vision.evaluated: 0` instead of failing. Each usable judgment is kept in `.cinewright/cache/vision/` by its request hash, and an identical request (the same stills, text, rubric and role) is answered from it without a call (M8.3k), so a shot no fix touched is not paid for again; delete the folder to judge everything afresh. Any error finding exits 10; the deliverables are still written. A report for the same assembly, revision and critic versions is reused. The `--json` report: `{ status, revision, state_hash, steps: [{ id, kind, key, hit, ms }], deliverables: { <id>: { file, sha256, framemd5, pcm_sha256, frames, captions, manifest?, critique?: { file, findings } } }, findings, until }`, with `status` `findings` when a critic reported an error.

`mix` (M4.4) mixes the solved timeline for one deliverable in the render image (`--image` or `CINEWRIGHT_IMAGE`) with the network off: takes at their lines, the sequence's music bed ducked under speech by the pack's `sound.duck` tokens, sound effects at their scenes, then gain to the profile's integrated loudness and, when needed, a 4× oversampled limiter at its true-peak target. The result is cached by mix key in `.cinewright/cache/mixes/`; it prints the PCM hash (D33). Unmet targets (`mix.loudness_unmet`) exit 3 and cache nothing; a failed mixer exits 8.

`timing` solves the timing (M4.2): scenes from the selected takes and the pack's pacing tokens (`sound.voice`); a line whose speaker has `voiced: false` has no take and holds for the pack's reading time (`dialogue.read`: base plus a per-word time; a pack without it cannot time such a line; `timing.no_text` when it has no text, M8.4a); shots tiled across their scene, sequences end to end. It prints the timeline or, with `--json`, the table, spans and findings; `--out` writes the table. Error findings exit 3. `compile` and `render-shot` use the solved timing when `--timing` is not given.

`plan` (M7.1) starts or resumes a workflow run and stops before paid production, at the storyboard gate (G2). Intake (P0) runs first and exits 3 with its findings: no budget cap, no deliverable, a shot type or transition v0.1 cannot make, or a role or job with no installed plugin (an agent role needs an `llm` plugin; set it to `human` in `settings.roles` otherwise). Then it runs what the reconciler derives from the IR for the project's workflow template (`settings.workflow`, default `explainer`; `engine/templates/`) and autonomy preset (`autonomy`, default `guided`; `engine/presets.json`): an agent task while a field its role fills is open, or when what it read changed since it filled them (outputs that are `user` or `locked` are never redone; that change becomes a warning); a human role's task, which pauses the run for the queue; the gates the preset pauses at (a gate passes when every field it names is locked); and the pipeline steps up to the shots. It exits 11 when the run pauses, printing the pause and the run id (`--json`: `{ status, run, pause: { kind, id } }`). Without `--run` it resumes the latest run that did not finish, else starts one. Agent tasks run the built-in roles (`agents/roles/`; the Producer and Writer since M7.5a) on the first LLM plugin whose secrets are set, through cassettes per `CINEWRIGHT_CASSETTE_MODE` (`off`, `record` or `replay`; files in `CINEWRIGHT_CASSETTES`, default `.cinewright/cassettes`). A call answered from a cassette costs nothing: it is not in the spend log and does not count toward the cap. A role without a definition yet fails its task with `agent.no_role`. `render` runs as a workflow run too, whose one task is the pipeline (`--jobs-only`); it follows the preset once agents can run (M7.4). A run's state is `.cinewright/runs/<run>/`: `ledger.jsonl` (each task started, done or failed, by its key), `events.jsonl` (ids, hashes and timings, with secrets redacted) and `outcome.json`. It is disposable: deleting it re-runs work, never re-decides it, and production state stays in the IR and `log/`.

The budget (M7.7, D17): every paid provider call is appended to `log/spend.jsonl` (`core/schema/spend-entry.schema.json`: run, task and key, plugin, the model the plugin reports, units and USD; each line carries its predecessor's hash, so a rewritten line fails to load). Spent is the sum of that log, so deleting `.cinewright/runs/` never lowers it; it is tracked with the other logs. When a run starts, the estimate to complete (each paid task priced from its plugin's cost model, `budget.task_units` and `budget.unpriced_task_usd` in `engine/settings.json`, plus a fix reserve of `budget.fix_reserve_fraction`) is checked against the cap, and each paid task reserves its estimate before it starts, the fix reserve held back for fixes. A run that would cross the cap pauses before the call and `plan` exits 12, printing spent, reserved, needed and the cap (`--json`: `pause.amounts`). `review budget` prints spent, the cap and the estimate; `review budget --cap <usd>` raises the cap, and the next `plan` resumes the run. Gate packets show the same estimate.

`review` (M7.6) prints the gate packet for each gate of the project's template, or one `<gate>` (`script`, `storyboard`, `final`): the field changes since the gate was last approved, how many fields approving would lock, open suggestions, findings, and the money spent (`log/spend.jsonl`) against the cap. `--json` prints the packet (`engine/schema/gate-packet.schema.json`). `review approve <gate>` locks every field the gate names, as the job `gate.<gate>`; an agent can never approve a gate (D41), and only the final gate can be approved automatically (`--approve-final`, recorded with the reason `auto`, and never while a proposal is pending, since its lock would leave the proposal unapprovable). `review reject <gate> --note` appends the note to the project's `instructions`; the gate's owning role (G1 the writer, G2 and G3 the director) reads it in its next context pack as `user_instruction:<seq>`. The fix loop (M6.3): each critique syncs its findings into `log/findings.jsonl` (raised, attempt, resolved, escalated, waived; append-only and tracked, so deleting `runs/` never resets a bound). Each open finding goes to its owner in `engine/fix-routing.json` (a deterministic fixer first where one exists, then the owning role, a suggestion when a gate locked the field, then a person; an agent owner gets one task for all its findings on one shot), within the bounds in `policies.fix` (default 2 attempts per owner, 1 for a warning, 3 fix rounds per shot, 3 QA rounds). A finding that comes back after it was resolved escalates (`oscillation`), as does one past its bounds; the final gate's packet lists each escalated finding with its attempts, and whether export may proceed: no error finding may stay open or escalated. `review waive <finding> --note` closes one as the user; a missing licence or consent (`clearance.*`) cannot be waived. `review choose <variant> --run <id>` applies a stored variant (`.cinewright/runs/<run>/variants/`) as the user's own patch. `review variants` needs the owning role's agent and exits 9 until roles are defined (M7.5). `tasks` lists what waits for a person, derived from the IR: human-role tasks and gates not yet approved; `tasks show <id>` prints one. `tasks submit <id> --file <output.json>` hands in a human role's output: the same typed output the role's agent returns (`agents/roles/<role>/output.schema.json`), checked by its schema and semantic checks (`human.invalid_output`, exit 3, naming each rule), turned into ops by the same mapping and applied as the user. A role with no definition yet exits 9. A gate the template does not have exits 3.

`status` (M1, M8.1) prints the revision (a patch's `base_revision`), state hash and pending ids, then the latest run and its pause, what waits for a person (human tasks, gates and pending proposals), the open findings (errors, warnings, escalated) and the cost: spent, the estimate to complete and the cap. With `--json` the first three fields are unchanged from M1 (`cli/schema/status.schema.json`).

`export --to <dir>` (M8.1) writes each deliverable's MP4, caption sidecars and provenance manifest, the same bytes `render --out` writes, re-making anything stale first. It writes nothing and exits 10, naming each finding, while an error finding is open or escalated without a user's waiver, or a licence or consent is missing (`cli/schema/export.schema.json`). It also writes nothing and exits 5, naming the pause, while the latest run is paused (at the budget cap, a gate or a human task), since that run's unfinished work would render half-built.

`log` (M8.1) prints one log, newest last: `--patches` (default), `--decisions` (each with the entities its ops touch, so `--entity <shot>` finds a shot's decisions and their citations), `--events` (a run's; `--run`, default the latest), `--spend` (sums to `status`'s spent) or `--findings`. `--limit <n>` keeps the newest (`cli/schema/log.schema.json`).

`assets prune` (M8.1) removes takes no line selects, stale narration from re-takes; a selected take and one the user inserted are kept. It is the user's patch, so it is in the log and can be reverted; the bytes stay in the CAS. `--dry-run` lists only (`cli/schema/assets.schema.json`).

`assets add` (M8.4b) stores a file in the project's content-addressed store and inserts an asset (`image`, `sfx` or `music`, by the file's type: `.png`, `.jpg`, `.wav`, `.mp3`) naming its hash, as the user's patch; a storyboard or a plate then refers to it by id. Its licence is `--license` (default "own work"), usable commercially unless `--non-commercial`, and its provenance names the user. An id already in use exits 4. `--json` prints `{ id, hash, bytes, media_type, revision }`.

`storyboard apply` (M8.4h) writes a storyboard (`engine/schema/storyboard.schema.json`) into a project made with the `presentation` workflow and the `pixel` pack: the voiceless cast (`voiced: false`), one sequence per section, and per storyboard shot one scene and shot with a `pixel_scene` background (a view, or a walker on a path), a `sprite` per character on screen, `pixel_label`s for the PARODY tag, the clock and the parody line (first shot and end cards), and a `dialogue_box` per line, timed to an open line whose `direction` is the line's intent, for the Writer to fill. A section's `season` becomes its sequence's mood, so the music library can match it; a shot's `sfx` names are looked up in the sound library at compose. Images come from `assets add`. A storyboard that fails its schema or names a missing asset or cast member exits 3, listing each finding, and writes nothing; `--json` prints `{ status, findings, revision? }`.

Assets live in the project's content-addressed store, `.cinewright/cas/`. When an asset is missing there, every command fetches it from the read-only remotes in `CINEWRIGHT_CAS_REMOTE` (comma-separated URL templates with a `{hex}` placeholder, `https:` or `file:`; e.g. `https://example.org/cas/{hex}`), tried in order. No credential is sent. A fetched object is stored only if it hashes to the requested hash and is no larger than the asset's recorded size; otherwise the command fails with `cas.remote_corrupt` or `cas.remote_oversized`. A missing asset names the remotes it tried. `uv run cinewright-eval cas-export <project> --to <dir>` writes a project's referenced assets as flat files named by hex, ready to upload to such a remote.

Without `--project`, a command uses the nearest directory upward that holds `cinewright.json`. `--file -` reads the patch from stdin.

## Patches

A patch is JSON (`core/schema/patch.schema.json`):

```json
{
  "base_revision": 7,
  "author": { "kind": "session" },
  "mode": "propose",
  "reason": "Make scene 3 tenser",
  "ops": [{ "op": "set", "entity": "s03_the_problem", "path": "/mood", "value": ["tense", "building", "urgent"] }]
}
```

- **`base_revision`:** the revision you read. `cinewright status` prints the current one, and so does the last line of `patch apply`. (`show --json` prints the stored form, which has no revision.)
- **`author`:**
  - `user` for a person;
  - `session` for an agent acting directly for the user (conversational edits);
  - `agent` with a `role`, or `job` with a `name`, for pipeline work.
  - In v0.1 the caller asserts it, and every log entry records it with the session id (`CINEWRIGHT_SESSION_ID`, D41).
- **`mode`:** `patch apply` and `patch propose` set `mode` from the command.
- **Values** are bare: the store adds `{ value, state }` and sets the state from the author. `cinewright schema <kind>` lists every path of an entity kind with its type, allowed values and an object's keys.
- **Times:** a value whose type is frames (`cinewright schema` says `frames`) also takes `"18s"`, `"1500ms"` or `"HH:MM:SS:FF"`. The string replaces that number only, never an object: scene `duration` is `{ target, flex, sync }`, so the seconds go in `duration.target`:

```json
{
  "base_revision": 7,
  "author": { "kind": "session" },
  "mode": "propose",
  "reason": "Scene 3 runs about 18 seconds, synced to the voiceover",
  "ops": [
    {
      "op": "set",
      "entity": "s03_the_problem",
      "path": "/duration",
      "value": { "target": "18s", "flex": 0.15, "sync": "voiceover" }
    }
  ]
}
```

| Op | Fields | Does |
| --- | --- | --- |
| `set` | `entity`, `path`, `value` | Sets a field or map entry |
| `unset` | `entity`, `path` | Returns a field to `open`, or removes a map entry |
| `insert` | `entity`, `path` (an entity list), `value` (the new entity with its `id`), `after` (id, `null` = first, absent = last) | Adds an entity |
| `remove` | `entity` | Removes an entity from its list |
| `move` | `entity`, `after` | Reorders within the same list |
| `lock` / `unlock` | `entity`, optional `path` | Locks a field, a list, or the whole entity (users; gates may lock) |
| `suggest` | `entity`, `path`, `value` | Stores a suggestion; a patch is all suggestions or none |

**Who may change what** (D25; details in `core/schema/README.md`):
- Agents and jobs write only `open` and `agent` fields, and only change `open` or `agent` lists. A patch that touches a `user` or `locked` field, or removes a `user` item, is stored as a pending suggestion (exit 5) for the user to approve.
- Session patches are proposed first while the project setting `propose_conversational_edits` is on, which is the default.
- Only a user approves (`patch approve`), and a revert acts as the user (`patch revert`). Agent harnesses must never run either without asking the user (D41).

**Checked before it is stored.** A patch stored as pending (a proposal, a session edit proposed first, a suggestion, or a patch blocked by authorship) is first checked as the approving user would apply it: paths, values, times, conflicts and the whole-IR validation. An invalid one exits 3 and a stale one exits 4, and neither is stored, so the user is never asked to approve a patch that cannot apply. Authorship is not checked then: a block is what pending is for.

**A failed approve decides nothing.** When `patch approve` fails, because a later revision changed the same fields (exit 4) or because the project changed so the patch no longer applies (exit 3, for example a lock or a removed reference), the patch stays pending and the log records an `approve_failed` entry. `patch list --pending` shows the last failure under the patch. Then rebase it (read again, propose a new patch, reject the old one), or fix what blocks it and approve again, or reject it.

## Output

The human output is the readable diff, one line per op:
- `~ entity /path: old → new  [state]` for `set` and `unset`;
- `+ entity /list after x: id`, `- id`, `> id first`;
- `lock entity /path`, `unlock entity /path`;
- `? entity /path: value` for `suggest`.

A status line follows: `applied revision N (sha256:…)`, `pending pN (reason)`, `rejected:` with one line per error, or `conflict:` with the fields and revisions. After a failed approve, a last line says the patch stays pending.

`--json` prints `{ status, revision?, state_hash?, pending_id?, reason?, blocked?, errors?, conflicts? }`.

**Errors** are `{ op, entity, pointer, rule, message }`:
- `op` is the index of the op the error is about. Errors from the whole-IR check name the op that wrote there; `op` is null only when no op did, or for the patch as a whole.
- `message` says what was expected: the expected type (`schema.type`), the allowed values (`schema.enum`), the missing field (`schema.required`), or the allowed fields (`schema.additionalProperties`). A malformed op names the field it needs, or the op kinds.
- One round reports every independent problem: an op that fails is skipped and the others still run, an unknown property is skipped and the rest of the entity is still checked, and the whole-IR check runs on what did apply.

`patch list --pending --json` prints `{ revision, pending }`: the current revision, and each pending entry with `approve_failed` when its last approval failed.

`status` prints the current revision, its state hash and the pending ids; `--json` prints `{ revision, state_hash, pending }`.

`schema` lists the entity kinds; `schema <kind>` prints every authorable path of that kind as patch ops address it, generated from `core/schema`: `field`, `list` (its item kind) or `map entry` (`<name>` is the entry), the value's type and allowed values, and an object's keys indented below, `(optional)` when they may be left out.

`schema tokens` prints every style token path with its type, bounds and allowed values (the core vocabulary, `core/schema/pack/README.md`); `--json` prints them as `[{ path, type, enum?, minimum?, maximum? }]`. A style override (`/style/overrides/<path>`) and a `{ "token": <path> }` reference must use one of these paths or one under `ext.`, with a value of that type, or the patch is rejected (`semantic.unknown_token`, `semantic.token_type`, `semantic.token_bounds`).

`components` lists the component catalog (D31) with each summary. `components <id>` prints the component's props, with each type, whether it is required and its description, plus the template regions it fits; `--json` prints its catalog entry and props schema. Every patch is checked against this catalog:
- **Unknown component:** a layer's component must be in the catalog (`semantic.unknown_component`).
- **Props:** each prop set must be one the component declares (`props.unknown`), with a valid value (`props.<keyword>`).
- **Required props:** a missing required prop is caught when the shot compiles, not when a patch applies.

`show` prints the readable view (convention 14):
- the entity's kind and id;
- every field with its state as a trailing comment;
- times in seconds (`--frames` for frames);
- script lines inline in scenes, with their speaker, direction, `on_screen` and `lipsync`;
- pending suggestions under their field;
- child entities `--depth` levels deep (default 1).

`show --json` prints the stored form. The view is output only; never parse it.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Done, including a patch stored as pending because it was proposed (after it passed the checks) |
| 1 | Internal error |
| 2 | Usage |
| 3 | Invalid patch or IR (schema, semantic, path, or an op the author may not send) |
| 4 | Conflict: a revision after `base_revision` changed the same fields; read again and rebase |
| 5 | Blocked by authorship and stored as a pending suggestion |
| 6 | The project failed to load: edited outside the store, a corrupt or missing file |
| 7 | The store lock stayed held by another process (`CINEWRIGHT_LOCK_TIMEOUT_MS`, default 10 s) |
| 8 | A render failed: it hit its timeout or memory limit, or `render-job` failed (`render-shot`, `mix`) |
| 9 | A provider plugin failed, or none was usable (`narrate`, `compose`) |
| 10 | `render` finished and a critic reported an error finding (M6.1a) |
| 11 | A workflow run paused at a gate or for a human task (`plan`, M7.1a) |
| 12 | A workflow run paused at the budget cap (`plan`, M7.7) |

## Test switches

`CINEWRIGHT_SESSION_ID` and `CINEWRIGHT_FIXED_TIME` pin the session id and log time, for reproducible builds such as `test/fixtures/m1-reference/build.sh`.
