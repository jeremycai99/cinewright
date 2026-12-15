import { resolve } from "node:path";
import {
  cleanFootage,
  FootageError,
  findPlugins,
  PluginCallError,
  renderFootage,
  setFootageRemoval,
  TranscribeError,
  timecode,
} from "@cinewright/engine";
import { parse, UsageError } from "../args.js";
import { EXIT } from "../exit-codes.js";
import { type Io, printJson } from "../io.js";
import { pluginPath } from "./narrate.js";

export const FOOTAGE_USAGE =
  "usage: cinewright footage clean <video> [--script <file>] [--work <dir>] [--language en] [--set <key=value>]... [--preview] [--yes] [--out <file>] [--force] [--image <ref>] [--plugins <dir>]... [--provider <id>] [--json]\n       cinewright footage set <id> keep|cut [--work <dir>] [--json]\n       cinewright footage render <video> [--work <dir>] [--out <file>] [--force] [--preview] [--set <key=value>]... [--image <ref>] [--json]";

const EXIT_OF: Record<FootageError["code"], number> = {
  unreadable: EXIT.invalid,
  no_audio: EXIT.invalid,
  no_speech: EXIT.invalid,
  invalid_cutlist: EXIT.invalid,
  source_changed: EXIT.conflict,
  exists: EXIT.conflict,
  render_failed: EXIT.render,
};

function settings(given: readonly string[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const kv of given ?? []) {
    const at = kv.indexOf("=");
    if (at <= 0) throw new UsageError(`--set takes key=value, not ${kv}`);
    out[kv.slice(0, at)] = kv.slice(at + 1);
  }
  return out;
}

/**
 * `cinewright footage` (docs/plans/footage-clean-design.md): propose a cut list that tightens
 * silences and removes failed takes (`clean`), flip one proposed cut (`set`), and render the
 * approved cut list (`render`). A thin shell over the engine's footage functions.
 */
export async function footage(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(argv, {
    script: { type: "string" },
    work: { type: "string" },
    language: { type: "string" },
    set: { type: "string", multiple: true },
    preview: { type: "boolean" },
    yes: { type: "boolean" },
    out: { type: "string" },
    force: { type: "boolean" },
    image: { type: "string" },
    plugins: { type: "string", multiple: true },
    provider: { type: "string" },
    json: { type: "boolean" },
  });
  const [sub, ...args] = positionals;
  const at = (p: string | undefined) => (p === undefined ? undefined : resolve(io.cwd, p));
  const opt = <K extends string, V>(key: K, value: V | undefined) =>
    (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
  const image = () => {
    const ref = values.image ?? io.env.CINEWRIGHT_IMAGE;
    if (!ref) throw new UsageError("--image <ref> (or CINEWRIGHT_IMAGE) is required");
    return ref;
  };
  const video = () => {
    if (args.length !== 1) throw new UsageError(`footage ${sub} takes one video`);
    return resolve(io.cwd, args[0] as string);
  };
  try {
    if (sub === "clean") {
      const v = video();
      const set = settings(values.set);
      const result = await cleanFootage({
        video: v,
        image: image(),
        stt: await findPlugins("stt", pluginPath(io, values.plugins)),
        env: io.env,
        set,
        ...opt("script", at(values.script)),
        ...opt("workDir", at(values.work)),
        ...opt("language", values.language),
        ...opt("yes", values.yes),
        ...opt("preview", values.preview),
        ...opt("out", at(values.out)),
        ...opt("force", values.force),
        ...opt("provider", values.provider),
      });
      if (values.json) printJson(io, { status: "ok", ...result });
      else {
        io.stdout(`removed ${timecode(result.removed_us)}; ${result.check} to check\n`);
        io.stdout(`report: ${result.report}\ncut list: ${result.cutlist}\n`);
        if (result.output) io.stdout(`rendered: ${result.output}\n`);
      }
      return EXIT.ok;
    }
    if (sub === "set") {
      const [id, choice] = args;
      if (!id || (choice !== "keep" && choice !== "cut") || args.length !== 2)
        throw new UsageError("footage set takes <id> keep|cut");
      const work = at(values.work) ?? io.cwd;
      setFootageRemoval(work, id, choice === "cut");
      if (values.json) printJson(io, { status: "ok", id, apply: choice === "cut" });
      else io.stdout(`${id}: ${choice}\n`);
      return EXIT.ok;
    }
    if (sub === "render") {
      const output = await renderFootage({
        video: video(),
        image: image(),
        ...opt("workDir", at(values.work)),
        ...opt("out", at(values.out)),
        ...opt("force", values.force),
        ...opt("preview", values.preview),
        ...opt("set", values.set ? settings(values.set) : undefined),
      });
      if (values.json) printJson(io, { status: "ok", output });
      else io.stdout(`rendered: ${output}\n`);
      return EXIT.ok;
    }
    throw new UsageError("footage takes a subcommand: clean, set or render");
  } catch (error) {
    const fail = (code: number, kind: string, message: string) => {
      if (values.json) printJson(io, { status: "error", code: kind, message });
      else io.stderr(`cinewright footage: ${message}\n`);
      return code;
    };
    if (error instanceof FootageError) return fail(EXIT_OF[error.code], error.code, error.message);
    if (error instanceof TranscribeError || error instanceof PluginCallError)
      return fail(EXIT.provider, "provider", error.message);
    throw error;
  }
}
