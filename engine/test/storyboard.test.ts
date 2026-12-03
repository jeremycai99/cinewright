import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { initProject, isVoiced, loadPack, Store, sha256Bytes } from "@cinewright/core";
import { afterEach, describe, expect, it } from "vitest";
import { type Storyboard, type StoryShot, storyboard } from "../src/jobs/storyboard.js";
import { loadTemplate } from "../src/reconcile/data.js";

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

const BOARD: Storyboard = {
  parody_label: "Parody. Not affiliated with or endorsed by anyone shown.",
  cast: [
    { id: "farmer", name: "Farmer", sheet: "farmer_sheet", portrait: "farmer_portrait" },
    { id: "jensen", name: "Jensen", sheet: "jensen_sheet", portrait: "jensen_portrait" },
  ],
  sections: [
    { id: "intro", title: "User and task", season: "spring" },
    { id: "tour", title: "Architecture", season: "summer" },
  ],
  shots: [
    {
      id: "dawn",
      section: "intro",
      place: "world_summer",
      seconds: 4,
      view: { x: 300, y: 400 },
      clock: "SPRING 1  6:10 AM",
      sfx: ["jingle"],
    },
    {
      id: "weigh",
      section: "tour",
      place: "world_summer",
      path: [
        { x: 1000, y: 800 },
        { x: 1100, y: 800 },
      ],
      walker: "farmer",
      on_screen: [
        { cast: "jensen", at: { x: 236, y: 170 }, animation: "gesture", emote: "exclaim" },
      ],
      lines: [{ speaker: "jensen", expression: "wow", intent: "Promises a huge speedup" }],
      clock: "SUMMER 3  2:00 PM",
    },
    {
      id: "library",
      section: "tour",
      place: "library_sun",
      view: { x: 240, y: 135 },
      fade: "in",
      clock: "SUMMER 3  3:00 PM",
      end_card: true,
    },
  ],
};

const layersOf = (store: Store, shot: string) =>
  (
    store.ir() as never as {
      sequences: {
        value: {
          scenes: {
            value: {
              shots: {
                value: {
                  id: string;
                  layers: {
                    value: {
                      id: string;
                      component: { value: string };
                      props: Record<string, { value: unknown }>;
                    }[];
                  };
                }[];
              };
            }[];
          };
        }[];
      };
    }
  ).sequences.value
    .flatMap((q) => q.scenes.value)
    .flatMap((s) => s.shots.value)
    .find((s) => s.id === shot)?.layers.value ?? [];

describe("shot signs (M8.4l)", () => {
  it("draws a shot's sign as two top-centre labels: what the place is, then HOW", async () => {
    const store = await project();
    const board = structuredClone(BOARD);
    (board.shots[1] as StoryShot).sign = {
      what: "VALIDATION: INDEPENDENT HOST CHECKS",
      how: "HOW: FIXED-WORK CHECKS > METRICS TO THE LOOP",
    };
    const r = await storyboard(store, board);
    expect(r.findings).toEqual([]);
    const labels = layersOf(store, "weigh.v").filter((l) => l.id.startsWith("weigh.v.sign"));
    expect(
      labels.map((l) => [l.props.text?.value, l.props.at?.value, l.props.anchor?.value]),
    ).toEqual([
      ["VALIDATION: INDEPENDENT HOST CHECKS", { x: 240, y: 4 }, "center"],
      ["HOW: FIXED-WORK CHECKS > METRICS TO THE LOOP", { x: 240, y: 18 }, "center"],
    ]);
  });

  it("refuses a sign too wide to sit between the PARODY tag and the clock", async () => {
    const store = await project();
    const board = structuredClone(BOARD);
    (board.shots[1] as StoryShot).sign = { what: "X".repeat(41) };
    const r = await storyboard(store, board);
    expect(r.status).not.toBe("applied");
    expect(r.findings.map((f) => f.rule)).toContain("storyboard.invalid");
  });
});

describe("scene life (M8.4n)", () => {
  it("adds walking extras as sprites with a path and ambient particles as their own layers", async () => {
    const store = await project();
    const board = structuredClone(BOARD);
    const shot = board.shots[1] as StoryShot;
    shot.extras = [
      {
        sheet: "jensen_sheet",
        at: { x: 60, y: 200 },
        path: [
          { x: 60, y: 200 },
          { x: 140, y: 200 },
        ],
        speed: 20,
      },
      { sheet: "farmer_sheet", at: { x: 400, y: 190 }, animation: "idle" },
    ];
    shot.ambient = [
      { kind: "leaves", count: 10 },
      { kind: "smoke", count: 3, at: { x: 120, y: 60 } },
    ];
    const r = await storyboard(store, board);
    expect(r.findings).toEqual([]);
    const layers = layersOf(store, "weigh.v");
    const extras = layers.filter((l) => l.id.startsWith("weigh.v.x"));
    expect(
      extras.map((l) => [l.component.value, l.props.sheet?.value, l.props.speed?.value ?? null]),
    ).toEqual([
      ["sprite", "jensen_sheet", 20],
      ["sprite", "farmer_sheet", null],
    ]);
    const amb = layers.filter((l) => l.component.value === "ambient");
    expect(amb.map((l) => [l.props.kind?.value, l.props.count?.value])).toEqual([
      ["leaves", 10],
      ["smoke", 3],
    ]);
    // Extras stand behind the cast: their layers come before the characters'.
    const ids = layers.map((l) => l.id);
    expect(ids.indexOf("weigh.v.x1")).toBeLessThan(ids.indexOf("weigh.v.c_jensen"));
  });

  it("refuses a shot whose id is an asset's, before writing anything", async () => {
    const store = await project();
    const board = structuredClone(BOARD);
    (board.shots[0] as StoryShot).id = "library_sun";
    const r = await storyboard(store, board);
    expect(r.findings.map((f) => f.rule)).toContain("storyboard.taken_id");
  });

  it("refuses an extra whose sheet is not an asset", async () => {
    const store = await project();
    const board = structuredClone(BOARD);
    (board.shots[1] as StoryShot).extras = [{ sheet: "ghost_sheet", at: { x: 60, y: 200 } }];
    const r = await storyboard(store, board);
    expect(r.findings.map((f) => f.rule)).toContain("storyboard.unknown_asset");
  });
});

describe("rides and doors (M8.4o)", () => {
  it("draws a ride's sheet at its frame size for the walker, and passes the door style", async () => {
    const store = await project();
    const board = structuredClone(BOARD);
    const shot = board.shots[1] as StoryShot;
    shot.ride = { sheet: "jensen_sheet", frame: { w: 32, h: 32 } };
    shot.door = "iris";
    shot.fade = "out";
    const r = await storyboard(store, board);
    expect(r.findings).toEqual([]);
    const layers = layersOf(store, "weigh.v");
    const bg = layers.find((l) => l.id === "weigh.v.bg");
    expect(bg?.props.walker?.value).toEqual({ sheet: "jensen_sheet", frame: { w: 32, h: 32 } });
    // The fade is its own layer over the cast and the ambient life, under the labels (M8.4p).
    expect(bg?.props.fade).toBeUndefined();
    const door = layers.find((l) => l.id === "weigh.v.door");
    expect(door?.component.value).toBe("pixel_scene");
    expect(door?.props.veil_only?.value).toBe(true);
    expect(door?.props.door?.value).toBe("iris");
    expect(door?.props.fade?.value).toBe("out");
    expect(door?.props.walker?.value).toEqual({ sheet: "jensen_sheet", frame: { w: 32, h: 32 } });
    const ids = layers.map((l) => l.id);
    expect(ids.indexOf("weigh.v.door")).toBeGreaterThan(ids.indexOf("weigh.v.c_jensen"));
    expect(ids.indexOf("weigh.v.door")).toBeLessThan(ids.indexOf("weigh.v.tag"));
  });

  it("pins figures to the background, so they stay put while the camera follows the walker", async () => {
    const store = await project();
    const board = structuredClone(BOARD);
    (board.shots[1] as StoryShot).figures = [
      { sheet: "jensen_sheet", at: { x: 1080, y: 790 }, animation: "gesture" },
    ];
    const r = await storyboard(store, board);
    expect(r.findings).toEqual([]);
    const bg = layersOf(store, "weigh.v").find((l) => l.id === "weigh.v.bg");
    expect(bg?.props.figures?.value).toEqual([
      { sheet: "jensen_sheet", at: { x: 1080, y: 790 }, animation: "gesture" },
    ]);
    const bad = structuredClone(BOARD);
    (bad.shots[1] as StoryShot).figures = [
      { sheet: "ghost_sheet", at: { x: 1, y: 1 }, animation: "idle" },
    ];
    const r2 = await storyboard(await project(), bad);
    expect(r2.findings.map((f) => f.rule)).toContain("storyboard.unknown_asset");
  });

  it("refuses a ride whose sheet is not an asset, and a ride without a walker", async () => {
    const store = await project();
    const board = structuredClone(BOARD);
    (board.shots[1] as StoryShot).ride = { sheet: "ghost_sheet", frame: { w: 32, h: 32 } };
    (board.shots[2] as StoryShot).ride = { sheet: "jensen_sheet", frame: { w: 32, h: 32 } };
    const r = await storyboard(store, board);
    const rules = r.findings.map((f) => f.rule);
    expect(rules).toContain("storyboard.unknown_asset");
    expect(rules).toContain("storyboard.ride_without_walker");
  });
});

describe("ambient life on a moving camera (M8.4p)", () => {
  it("gives a walking shot's ambient layers the scene's image and path, and a still shot's none", async () => {
    const store = await project();
    const board = structuredClone(BOARD);
    (board.shots[1] as StoryShot).ambient = [{ kind: "leaves", count: 4 }];
    (board.shots[2] as StoryShot).ambient = [{ kind: "dust", count: 4 }];
    const r = await storyboard(store, board);
    expect(r.findings).toEqual([]);
    const walking = layersOf(store, "weigh.v").find((l) => l.id === "weigh.v.amb1");
    expect(walking?.props.pan?.value).toEqual({
      asset: "world_summer",
      path: [
        { x: 1000, y: 800 },
        { x: 1100, y: 800 },
      ],
    });
    const still = layersOf(store, "library.v").find((l) => l.id === "library.v.amb1");
    expect(still?.props.pan).toBeUndefined();
  });
});

describe("ambience (M8.4s)", () => {
  it("gives a shot's scene its ambience bed next to its effects", async () => {
    const store = await project();
    const shots = BOARD.shots.map((sh, i) => (i === 1 ? { ...sh, ambience: "birds" } : sh));
    const r = await storyboard(store, { ...BOARD, shots });
    expect(r.findings).toEqual([]);
    const id = BOARD.shots[1]?.id;
    const scene = (store.ir().sequences.value ?? [])
      .flatMap((q) => q.scenes?.value ?? [])
      .find((sc) => sc.id === id);
    expect(scene?.sound?.value?.ambience).toBe("birds");
  });
});

describe("end credit (M8.4q)", () => {
  it("puts the credit under the parody label on the end card, and nowhere else", async () => {
    const store = await project();
    const r = await storyboard(store, { ...BOARD, credit: "Created by Cinewright" });
    expect(r.findings).toEqual([]);
    const end = layersOf(store, "library.v");
    const label = end.find((l) => l.id === "library.v.label");
    const credit = end.find((l) => l.id === "library.v.credit");
    expect(credit?.component.value).toBe("pixel_label");
    expect(credit?.props.text?.value).toBe("Created by Cinewright");
    expect(credit?.props.at?.value).toEqual({ x: 240, y: 144 });
    expect(label?.props.at?.value).toEqual({ x: 240, y: 128 });
    // the opening shot shows the parody label too, but not the credit
    expect(layersOf(store, "dawn.v").some((l) => l.id === "dawn.v.label")).toBe(true);
    expect(layersOf(store, "dawn.v").some((l) => l.id.endsWith(".credit"))).toBe(false);
  });

  it("leaves the end card as it was without a credit", async () => {
    const store = await project();
    await storyboard(store, BOARD);
    expect(layersOf(store, "library.v").some((l) => l.id === "library.v.credit")).toBe(false);
  });
});

describe("storyboard apply (M8.4h)", () => {
  it("turns two sections and three shots into sequences, scenes, layers and open voiceless lines", async () => {
    const store = await project();
    const r = await storyboard(store, BOARD);
    expect(r.findings).toEqual([]);
    expect(r.status).toBe("applied");
    const ir = store.ir();
    expect((ir.sequences.value ?? []).map((q) => q.id)).toEqual(["intro", "tour"]);
    // A section's season becomes its sequence's mood, so the music library can match it.
    expect((ir.sequences.value ?? [])[0]?.mood.value).toEqual(["spring"]);
    const layers = layersOf(store, "weigh.v");
    const kinds = layers.map((l) => l.component.value);
    expect(kinds.filter((k) => k === "pixel_scene")).toHaveLength(1);
    expect(kinds.filter((k) => k === "sprite")).toHaveLength(1);
    expect(kinds.filter((k) => k === "dialogue_box")).toHaveLength(1);
    expect(kinds.filter((k) => k === "pixel_label").length).toBeGreaterThanOrEqual(2);
    const box = layers.find((l) => l.component.value === "dialogue_box");
    const lineId = box?.props.line?.value as string;
    const line = (ir.script.beats.value ?? [])
      .flatMap((b) => b.lines.value ?? [])
      .find((l) => l.id === lineId);
    expect(line?.speaker.value).toBe("jensen");
    expect(line?.text.state).toBe("open");
    expect(line?.direction?.value).toBe("Promises a huge speedup");
    expect(isVoiced(ir, "jensen")).toBe(false);
    const bg = layers.find((l) => l.component.value === "pixel_scene");
    expect(bg?.props.walker?.value).toEqual({ sheet: "farmer_sheet" });
    // The end card carries the parody label.
    expect(JSON.stringify(layersOf(store, "library.v"))).toContain(
      "Not affiliated with or endorsed by anyone shown",
    );
  });

  it("refuses a storyboard naming a missing asset or cast member and writes nothing (Review Focus 5)", async () => {
    const store = await project();
    const before = store.revision();
    const bad: Storyboard = {
      ...BOARD,
      shots: [
        {
          ...(BOARD.shots[1] as Storyboard["shots"][number]),
          place: "world_winter",
          walker: "tim",
          // A sound effect is looked up in the sound library at compose, so it is not checked here.
          sfx: ["thunder"],
        },
      ],
    };
    const r = await storyboard(store, bad);
    expect(r.status).toBe("invalid");
    expect(r.findings).toContainEqual(
      expect.objectContaining({ rule: "storyboard.unknown_asset", entity: "world_winter" }),
    );
    expect(r.findings).toContainEqual(
      expect.objectContaining({ rule: "storyboard.unknown_cast", entity: "tim" }),
    );
    expect(r.findings.map((f) => f.entity)).not.toContain("thunder");
    expect(store.revision()).toBe(before);
  });

  it("has a presentation workflow: the Writer fills lines, then the script gate, with no Producer or Director", () => {
    const t = loadTemplate("presentation");
    expect(t.phases[0]).toMatchObject({ kind: "agent", role: "writer", requires: ["line.text"] });
    expect(t.phases.map((p) => p.role).filter(Boolean)).toEqual(["writer"]);
    expect(t.phases.some((p) => p.gate === "script")).toBe(true);
    expect(t.phases.flatMap((p) => p.steps ?? [])).not.toContain("narrate");
  });
});
