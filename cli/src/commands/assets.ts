import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { Cas, isEntityId } from "@cinewright/core";
import { pruneTakes, staleTakes } from "@cinewright/engine";
import { parse, UsageError } from "../args.js";
import { EXIT } from "../exit-codes.js";
import { type Io, printJson } from "../io.js";
import { findProject, openStore } from "../project.js";

export const ASSETS_USAGE =
  "usage: cinewright assets prune [--dry-run] [--project <dir>] [--json]\n       cinewright assets add <file> --id <asset_id> --role image|sfx|music [--license <terms>] [--non-commercial] [--project <dir>] [--json]";

const ROLES = ["image", "sfx", "music"] as const;
const MEDIA: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
};

/**
 * `cinewright assets prune` (M8.1): remove takes no line selects (stale narration from re-takes).
 * A selected take and one the user inserted are kept. The removal is a patch, so it is in the log
 * and can be reverted; the bytes stay in the content-addressed store. `--dry-run` lists only.
 */
export async function assets(argv: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(argv, {
    "dry-run": { type: "boolean" },
    id: { type: "string" },
    role: { type: "string" },
    license: { type: "string" },
    "non-commercial": { type: "boolean" },
    project: { type: "string" },
    json: { type: "boolean" },
  });
  if (positionals[0] === "add") return add(positionals[1], values, io);
  if (positionals[0] !== "prune") throw new UsageError("assets takes a subcommand: prune or add");
  const store = await openStore(io, findProject(io, values.project));
  const stale = staleTakes(store);
  if (!values["dry-run"]) {
    const r = await pruneTakes(store, stale);
    if (r && r.status !== "applied") {
      io.stderr(`cinewright assets: prune did not apply: ${JSON.stringify(r)}\n`);
      return EXIT.invalid;
    }
  }
  if (values.json)
    printJson(io, {
      removed: values["dry-run"] ? [] : stale,
      would_remove: values["dry-run"] ? stale : [],
    });
  else if (stale.length === 0) io.stdout("no stale takes\n");
  else
    io.stdout(
      `${values["dry-run"] ? "would remove" : "removed"} ${stale.length} take${stale.length === 1 ? "" : "s"}: ${stale.join(", ")}\n`,
    );
  return EXIT.ok;
}

/**
 * `cinewright assets add` (M8.4b): put a file's bytes in the project's content-addressed store
 * and insert an asset entity (`image`, `sfx` or `music`) naming its hash, as the user's patch.
 * A storyboard or a plate refers to it by id. An id already in use is a conflict. Its licence is
 * `--license` (default "own work"), usable commercially unless `--non-commercial`; provenance
 * names the user.
 */
async function add(
  file: string | undefined,
  values: {
    id?: string;
    role?: string;
    license?: string;
    "non-commercial"?: boolean;
    project?: string;
    json?: boolean;
  },
  io: Io,
): Promise<number> {
  if (!file) throw new UsageError("assets add needs a file");
  if (!values.id || !isEntityId(values.id))
    throw new UsageError("assets add needs --id <asset_id>");
  if (!ROLES.includes(values.role as never))
    throw new UsageError(`--role must be one of ${ROLES.join(", ")}`);
  const media = MEDIA[extname(file).toLowerCase()];
  if (!media) throw new UsageError(`unknown file type ${extname(file) || "(none)"}`);
  const store = await openStore(io, findProject(io, values.project));
  if ((store.ir().assets.value ?? []).some((a) => a.id === values.id)) {
    io.stderr(`cinewright assets: an asset ${values.id} already exists\n`);
    return EXIT.conflict;
  }
  const bytes = readFileSync(file);
  const hash = await new Cas(store.dir).put(bytes);
  const r = await store.apply({
    base_revision: store.revision(),
    author: { kind: "user" },
    mode: "apply",
    reason: `add asset ${values.id}`,
    ops: [
      {
        op: "insert",
        entity: store.ir().id,
        path: "/assets",
        value: {
          id: values.id,
          hash,
          media_type: media,
          bytes: bytes.length,
          role: values.role,
          provenance: { provider: "user" },
          license: {
            terms: values.license ?? "own work",
            commercial_use: !values["non-commercial"],
          },
        },
      },
    ],
  } as never);
  if (r.status !== "applied") {
    io.stderr(`cinewright assets: add did not apply: ${JSON.stringify(r)}\n`);
    return EXIT.invalid;
  }
  const out = {
    id: values.id,
    hash,
    bytes: bytes.length,
    media_type: media,
    revision: store.revision(),
  };
  if (values.json) printJson(io, out);
  else io.stdout(`added ${values.id} (${media}, ${bytes.length} bytes, ${hash})\n`);
  return EXIT.ok;
}
