import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import type { FoundPlugin } from "../plugins/registry.js";
import { readCutList, setRemoval, writeCutList } from "./cutlist.js";
import { quietestPoint, rmsEnvelope } from "./energy.js";
import { extractAudio, probe } from "./media.js";
import { renderCut } from "./render.js";
import { formatReport } from "./report.js";
import { footageSettings, settingsHash } from "./settings.js";
import { flagSound, silenceRemovals, speechRegions } from "./silence.js";
import {
  mergeRemovals,
  parseScript,
  scriptedRetakes,
  unscriptedRetakes,
  utterances,
} from "./takes.js";
import { cachedWords, sttTimeoutMs, transcribeAudio } from "./transcript.js";
import {
  type CutList,
  FootageError,
  type FootageSettings,
  type Note,
  type Removal,
} from "./types.js";

export interface FootageDeps {
  probe: typeof probe;
  extractAudio: typeof extractAudio;
  transcribeAudio: typeof transcribeAudio;
  renderCut: typeof renderCut;
}

export interface CleanOptions {
  video: string;
  workDir?: string;
  script?: string;
  language?: string;
  set?: Record<string, string>;
  yes?: boolean;
  preview?: boolean;
  out?: string;
  force?: boolean;
  image: string;
  stt: readonly FoundPlugin[];
  env?: Readonly<Record<string, string | undefined>>;
  provider?: string;
  deps?: Partial<FootageDeps>;
}

export interface CleanResult {
  workDir: string;
  cutlist: string;
  report: string;
  output?: string;
  removed_us: number;
  check: number;
}

const DEPS: FootageDeps = { probe, extractAudio, transcribeAudio, renderCut };
const stem = (video: string) => basename(video, extname(video));
const defaultWork = (video: string) => join(dirname(video), `${stem(video)}.cinewright`);

/** The samples of a mono s16 WAV (the `data` chunk). */
function readPcm(path: string): Int16Array {
  const b = readFileSync(path);
  let at = 12;
  while (at + 8 <= b.length) {
    const id = b.toString("ascii", at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === "data") {
      const data = b.subarray(at + 8, Math.min(b.length, at + 8 + size));
      return new Int16Array(
        data.buffer.slice(data.byteOffset, data.byteOffset + (data.length & ~1)),
      );
    }
    at += 8 + size + (size & 1);
  }
  throw new FootageError("unreadable", `${path} has no audio data`);
}

/** Retake edges move into the lead pad before the word they cut at, to its quietest point. */
function snapRetakes(rs: readonly Removal[], env: Float64Array, s: FootageSettings): Removal[] {
  const w = s.energy.window_ms * 1000;
  const lead = s.pad.lead_ms * 1000;
  const at = (us: number) => Math.round(quietestPoint(env, w, us - lead, us, "early"));
  return mergeRemovals(rs.map((r) => ({ ...r, start_us: at(r.start_us), end_us: at(r.end_us) })));
}

/** Silence removals minus the retake spans; pieces under `cut.min_ms` are dropped. */
function outside(
  silence: readonly Removal[],
  retakes: readonly Removal[],
  s: FootageSettings,
): Removal[] {
  const out: Removal[] = [];
  for (const r of silence) {
    let pieces = [{ start: r.start_us, end: r.end_us }];
    for (const t of retakes)
      pieces = pieces.flatMap((p) =>
        t.end_us <= p.start || t.start_us >= p.end
          ? [p]
          : [
              { start: p.start, end: t.start_us },
              { start: t.end_us, end: p.end },
            ].filter((q) => q.end > q.start),
      );
    for (const p of pieces)
      if (p.end - p.start >= s.cut.min_ms * 1000)
        out.push({ ...r, start_us: p.start, end_us: p.end });
  }
  return out;
}

function writeReport(workDir: string, cut: CutList): string {
  const path = join(workDir, "report.txt");
  writeFileSync(path, formatReport(cut, cachedWords(workDir)));
  return path;
}

/**
 * Propose a cut list for a recording: probe, extract audio, transcribe (cached), tighten silences,
 * find failed takes (against `script` when given), and write `cutlist.json` and `report.txt` to the
 * working folder. With `yes`, medium-confidence removals are applied too and the cut is rendered.
 */
export async function cleanFootage(o: CleanOptions): Promise<CleanResult> {
  const d = { ...DEPS, ...o.deps };
  const s = footageSettings(o.set ?? {});
  const workDir = o.workDir ?? defaultWork(o.video);
  mkdirSync(workDir, { recursive: true });
  const info = await d.probe(o.video, o.image);
  if (!info.has_audio) throw new FootageError("no_audio", `${o.video} has no audio track`);
  const audio = await d.extractAudio(o.video, workDir, o.image);
  const t = await d.transcribeAudio(audio.stt, workDir, {
    stt: o.stt,
    language: o.language ?? "en",
    callTimeoutMs: sttTimeoutMs(info.duration_us),
    ...(o.env === undefined ? {} : { env: o.env }),
    ...(o.provider === undefined ? {} : { provider: o.provider }),
  });
  const env = rmsEnvelope(readPcm(audio.source), 1, info.sample_rate, s.energy.window_ms);
  const regions = speechRegions(t.words, env, info.duration_us, s);
  const us = utterances(t.words, s);
  const notes: Note[] = [];
  let found: Removal[];
  if (o.script !== undefined) {
    const r = scriptedRetakes(us, parseScript(readFileSync(o.script, "utf8")), s);
    found = r.removals;
    notes.push(...r.notes);
  } else found = unscriptedRetakes(us, t.words, s);
  const retakes = snapRetakes(found, env, s);
  const removals = [
    ...flagSound(
      outside(silenceRemovals(regions, info.duration_us, s), retakes, s),
      env,
      t.words,
      s,
    ),
    ...retakes,
  ].map((r) => (o.yes ? { ...r, apply: true } : r));
  if (info.vfr)
    notes.push({ at_us: 0, text: `variable frame rate converted to ${info.fps}`, check: true });
  const cut: CutList = {
    schema_version: 1,
    source: {
      path: info.path,
      sha256: info.sha256,
      duration_us: info.duration_us,
      fps: info.fps,
      sample_rate: info.sample_rate,
    },
    settings_hash: settingsHash(s),
    transcript: { plugin: t.plugin, version: t.version, model: t.model },
    removals,
    notes,
  };
  const cutlist = join(workDir, "cutlist.json");
  writeCutList(cutlist, cut);
  const written = readCutList(cutlist);
  const report = writeReport(workDir, written);
  const result: CleanResult = {
    workDir,
    cutlist,
    report,
    removed_us: written.removals
      .filter((r) => r.apply)
      .reduce((n, r) => n + r.end_us - r.start_us, 0),
    check: written.removals.filter((r) => r.check).length + written.notes.length,
  };
  if (o.yes) {
    result.output = await renderFootage({
      video: o.video,
      ...(o.set === undefined ? {} : { set: o.set }),
      workDir,
      image: o.image,
      ...(o.out === undefined ? {} : { out: o.out }),
      ...(o.force === undefined ? {} : { force: o.force }),
      ...(o.preview === undefined ? {} : { preview: o.preview }),
      deps: d,
    });
  }
  return result;
}

/**
 * Render the working folder's cut list to `<name>.clean.mp4` (`.preview.mp4` for a preview) or
 * `out`. Refuses a source whose hash changed since the cut list, an existing output without
 * `force`, and an output path that is the source.
 */
export async function renderFootage(o: {
  video: string;
  workDir?: string;
  out?: string;
  force?: boolean;
  preview?: boolean;
  image: string;
  set?: Record<string, string>;
  deps?: Partial<FootageDeps>;
}): Promise<string> {
  const d = { ...DEPS, ...o.deps };
  const workDir = o.workDir ?? defaultWork(o.video);
  const cut = readCutList(join(workDir, "cutlist.json"));
  const info = await d.probe(o.video, o.image);
  if (info.sha256 !== cut.source.sha256)
    throw new FootageError(
      "source_changed",
      `${o.video} changed since its cut list was made; run footage clean again`,
    );
  const out =
    o.out ?? join(dirname(o.video), `${stem(o.video)}.${o.preview ? "preview" : "clean"}.mp4`);
  if (out === o.video) throw new FootageError("exists", "the output would overwrite the source");
  if (existsSync(out) && !o.force)
    throw new FootageError("exists", `${out} exists; pass --force to replace it`);
  await d.renderCut({
    video: o.video,
    out,
    cut,
    info,
    s: footageSettings(o.set ?? {}),
    image: o.image,
    preview: o.preview ?? false,
  });
  return out;
}

/** Flip one removal of the working folder's cut list (`keep` → apply false) and rewrite the report. */
export function setFootageRemoval(workDir: string, id: string, apply: boolean): void {
  const path = join(workDir, "cutlist.json");
  const cut = setRemoval(readCutList(path), id, apply);
  writeCutList(path, cut);
  writeReport(workDir, cut);
}
