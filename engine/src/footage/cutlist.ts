import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { type CutList, FootageError, type Note, type Region, type Removal } from "./types.js";

const SCHEMA = JSON.parse(
  readFileSync(new URL("../../schema/cutlist.schema.json", import.meta.url), "utf8"),
) as object;
const validate = new Ajv2020({ strict: false, allErrors: true }).compile(SCHEMA);

/** A cut list checked by its schema and for what the schema cannot say: ranges, overlaps, unique ids. */
export function validateCutList(json: unknown): CutList {
  if (!validate(json)) {
    const e = validate.errors?.[0];
    throw new FootageError(
      "invalid_cutlist",
      `cut list ${e?.instancePath || "/"} ${e?.message ?? "is invalid"}`,
    );
  }
  const cut = json as unknown as CutList;
  const ids = new Set<string>();
  const sorted = [...cut.removals].sort((a, b) => a.start_us - b.start_us);
  let prevEnd = 0;
  for (const r of sorted) {
    if (ids.has(r.id))
      throw new FootageError("invalid_cutlist", `cut list removal ${r.id} appears twice`);
    ids.add(r.id);
    if (r.end_us <= r.start_us || r.end_us > cut.source.duration_us)
      throw new FootageError(
        "invalid_cutlist",
        `cut list removal ${r.id} is outside the recording or empty`,
      );
    if (r.start_us < prevEnd)
      throw new FootageError("invalid_cutlist", `cut list removal ${r.id} overlaps another`);
    prevEnd = r.end_us;
  }
  return cut;
}

export function readCutList(path: string): CutList {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new FootageError(
      "invalid_cutlist",
      `cannot read the cut list ${path}: ${(error as Error).message}`,
    );
  }
  return validateCutList(json);
}

/** The cut list in a fixed key order, removals by start and numbered r1..rN, notes by time. */
function canonical(cut: CutList): CutList {
  const removals: Removal[] = [...cut.removals]
    .sort((a, b) => a.start_us - b.start_us || a.end_us - b.end_us)
    .map((r, i) => ({
      id: `r${i + 1}`,
      kind: r.kind,
      start_us: r.start_us,
      end_us: r.end_us,
      apply: r.apply,
      confidence: r.confidence,
      check: r.check,
      evidence: r.evidence,
    }));
  const notes: Note[] = [...cut.notes]
    .sort((a, b) => a.at_us - b.at_us || a.text.localeCompare(b.text))
    .map((n) => ({ at_us: n.at_us, text: n.text, check: true }));
  const s = cut.source;
  return {
    schema_version: 1,
    source: {
      path: s.path,
      sha256: s.sha256,
      duration_us: s.duration_us,
      fps: s.fps,
      sample_rate: s.sample_rate,
    },
    settings_hash: cut.settings_hash,
    transcript: {
      plugin: cut.transcript.plugin,
      version: cut.transcript.version,
      model: cut.transcript.model,
    },
    removals,
    notes,
  };
}

/** Write the cut list byte-stably (validated first), through a temporary file. */
export function writeCutList(path: string, cut: CutList): void {
  const c = validateCutList(canonical(cut));
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(c, null, 2)}\n`);
  renameSync(tmp, path);
}

/** What the render keeps: [0, duration) minus every applied removal. */
export function keptRanges(cut: CutList): Region[] {
  const applied = cut.removals.filter((r) => r.apply).sort((a, b) => a.start_us - b.start_us);
  const out: Region[] = [];
  let at = 0;
  for (const r of applied) {
    if (r.start_us > at) out.push({ start_us: at, end_us: r.start_us });
    at = Math.max(at, r.end_us);
  }
  if (at < cut.source.duration_us) out.push({ start_us: at, end_us: cut.source.duration_us });
  return out;
}

export function setRemoval(cut: CutList, id: string, apply: boolean): CutList {
  if (!cut.removals.some((r) => r.id === id))
    throw new FootageError("invalid_cutlist", `the cut list has no removal ${id}`);
  return { ...cut, removals: cut.removals.map((r) => (r.id === id ? { ...r, apply } : r)) };
}
