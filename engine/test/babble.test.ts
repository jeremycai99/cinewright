import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { initProject, loadCatalog, loadPack, Store, sha256Bytes } from "@cinewright/core";
import { afterEach, describe, expect, it } from "vitest";
import { library } from "../../plugins/library-audio/test/helpers.js";
import { compose } from "../src/jobs/composer.js";
import { type Storyboard, storyboard } from "../src/jobs/storyboard.js";
import { findPlugins } from "../src/plugins/registry.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OPTIONS = { sessionId: "t", now: () => "2026-12-01T00:00:00Z" };
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const ASSETS = [
  "world_summer",
  "library_sun",
  "farmer_sheet",
  "farmer_portrait",
  "jensen_sheet",
  "jensen_portrait",
  "jingle",
];

async function project(): Promise<Store> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cw-storyboard-")));
  dirs.push(dir);
  await initProject(
    join(dir, "p"),
    {
      id: "cpu_farm",
      deliverables: [
        { id: "web", profilePath: join(ROOT, "registry/profiles/landscape_web.json") },
      ],
      pack: loadPack("pixel", [join(ROOT, "packs")]),
      budget: 5,
    },
    OPTIONS,
  );
  const store = await Store.open(join(dir, "p"), OPTIONS);
  const r = await store.apply({
    base_revision: store.revision(),
    author: { kind: "user" },
    mode: "apply",
    reason: "assets",
    ops: ASSETS.map((id) => ({
      op: "insert",
      entity: "cpu_farm",
      path: "/assets",
      value: {
        id,
        hash: sha256Bytes(Buffer.from(id)),
        media_type: id === "jingle" ? "audio/wav" : "image/png",
        bytes: id.length,
        role: id === "jingle" ? "sfx" : "image",
        provenance: { provider: "user" },
        license: { terms: "own work", commercial_use: true },
      },
    })),
  } as never);
  if (r.status !== "applied") throw new Error(JSON.stringify(r));
  return store;
}

const LIBRARY_PLUGIN = fileURLToPath(new URL("../../plugins/library-audio/", import.meta.url));
const CATALOG = loadCatalog(fileURLToPath(new URL("../../components/src/", import.meta.url)));
const PIXEL = loadPack("pixel", [join(ROOT, "packs")]);

const BOARD: Storyboard = {
  parody_label: "Parody.",
  cast: [
    { id: "farmer", name: "Farmer", sheet: "farmer_sheet", portrait: "farmer_portrait" },
    { id: "jensen", name: "Jensen", sheet: "jensen_sheet", portrait: "jensen_portrait" },
  ],
  sections: [{ id: "tour", title: "Architecture", season: "summer" }],
  shots: [
    {
      id: "weigh",
      section: "tour",
      place: "world_summer",
      view: { x: 300, y: 400 },
      lines: [
        { speaker: "jensen", expression: "wow", intent: "Promises a speedup" },
        { speaker: "farmer", expression: "talk", intent: "Answers" },
      ],
      clock: "SUMMER 3  2:00 PM",
    },
  ],
};

describe("babble for voiceless lines (M8.4m)", () => {
  it("asks the library for babble_<speaker> once per voiceless line, tied to that line", async () => {
    const store = await project();
    expect((await storyboard(store, BOARD)).status).toBe("applied");
    const dir = library([
      { id: "babble_jensen", kind: "sfx" as const, seconds: 2, tags: ["babble_jensen"] },
      { id: "babble_farmer", kind: "sfx" as const, seconds: 2, tags: ["babble_farmer"] },
    ]);
    await compose(store, {
      music: await findPlugins("music", [LIBRARY_PLUGIN]),
      pack: PIXEL,
      catalog: CATALOG,
      env: { CINEWRIGHT_AUDIO_LIBRARY_PATH: dir },
    });
    const babble = (store.ir().assets.value ?? []).filter(
      (a) => a.role === "sfx" && a.line !== undefined,
    );
    expect(babble.map((a) => [a.line, a.provenance.model])).toEqual([
      ["b_weigh.l01", "library:babble_jensen"],
      ["b_weigh.l02", "library:babble_farmer"],
    ]);
  });
});
