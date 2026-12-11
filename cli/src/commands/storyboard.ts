import { readFileSync } from "node:fs";
import { storyboard as applyStoryboard, type Storyboard } from "@cinewright/engine";
import { parse, UsageError } from "../args.js";
import { EXIT } from "../exit-codes.js";
import { type Io, printJson } from "../io.js";
import { findProject, openStore } from "../project.js";

export const STORYBOARD_USAGE =
  "usage: cinewright storyboard apply --file <storyboard.json> [--project <dir>] [--json]";

/**
 * `cinewright storyboard apply` (M8.4h): write a storyboard (engine/schema/storyboard.schema.json)
 * into the project: the voiceless cast, one sequence per section, one scene and shot per
 * storyboard shot with its pixel layers, and an open line per storyboard line for the Writer.
 * A storyboard that fails its schema or names a missing asset or cast member exits 3 and
 * writes nothing.
 */
export async function storyboard(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(argv, {
    file: { type: "string" },
    project: { type: "string" },
    json: { type: "boolean" },
  });
  if (positionals[0] !== "apply") throw new UsageError("storyboard takes one subcommand: apply");
  if (!values.file) throw new UsageError("storyboard apply needs --file <storyboard.json>");
  let doc: Storyboard;
  try {
    doc = JSON.parse(readFileSync(values.file, "utf8")) as Storyboard;
  } catch (error) {
    throw new UsageError(`cannot read ${values.file}: ${(error as Error).message}`);
  }
  const store = await openStore(io, findProject(io, values.project));
  const r = await applyStoryboard(store, doc);
  if (values.json) printJson(io, r);
  else if (r.status === "applied") io.stdout(`applied revision ${r.revision}\n`);
  else for (const f of r.findings) io.stderr(`${f.rule} ${f.entity}: ${f.message}\n`);
  return r.status === "applied" ? EXIT.ok : EXIT.invalid;
}
