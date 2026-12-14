import { readFileSync } from "node:fs";
import { type Finding, finding, type InlinedIr, type Store } from "@cinewright/core";
import { Ajv2020 } from "ajv/dist/2020.js";

/**
 * Storyboards for the presentation workflow (M8.4h). A storyboard names a voiceless cast, the
 * sections, and one shot per scene: a pixel background (a world map or an interior) seen at a
 * view or walked along a path, the characters on screen, and each line's speaker, expression
 * and intent. `storyboard` writes it as one job patch: the cast (voiced: false), one sequence per
 * section, one scene and shot per storyboard shot with its layers, and an open line per
 * storyboard line for the Writer to fill.
 */

type Point = { x: number; y: number };

export interface StoryShot {
  id: string;
  section: string;
  place: string;
  seconds?: number;
  view?: Point;
  path?: Point[];
  walker?: string;
  /** The walker rides (M8.4o): a vehicle sheet in the sprite rows, with its frame size. */
  ride?: { sheet: string; frame: { w: number; h: number } };
  fade?: "none" | "in" | "out" | "both";
  /** People pinned to the background (M8.4o), in image pixels: they stay put as the camera moves. */
  figures?: { sheet: string; at: Point; animation: string }[];
  /** How the shot's fades look (M8.4o): a plain fade, or an iris on the walker. */
  door?: "fade" | "iris";
  on_screen?: { cast: string; at: Point; animation: string; emote?: string }[];
  lines?: { speaker: string; expression: string; intent: string }[];
  weather?: string;
  sfx?: string[];
  /** M8.4s: a library sound that loops quietly under the whole scene. */
  ambience?: string;
  clock: string;
  /** What the place is (a diagram component), then how it works (M8.4l). */
  sign?: { what: string; how?: string };
  /** Background people and animals (M8.4n): a sprite sheet standing, or pacing a path. */
  extras?: {
    sheet: string;
    at: Point;
    animation?: string;
    path?: Point[];
    speed?: number;
    loop?: boolean;
  }[];
  /** Ambient life (M8.4n): falling leaves, birds, fireflies, smoke, sparkles, dust, butterflies. */
  ambient?: {
    kind: string;
    count: number;
    area?: { x: number; y: number; w: number; h: number };
    at?: Point;
    seed?: number;
  }[];
  end_card?: boolean;
}

export interface Storyboard {
  parody_label: string;
  /** M8.4q: a credit line the end card shows under the parody label. */
  credit?: string;
  cast: { id: string; name: string; sheet: string; portrait: string }[];
  sections: { id: string; title: string; season?: string }[];
  shots: StoryShot[];
}

export interface StoryboardResult {
  status: "applied" | "invalid";
  findings: Finding[];
  revision?: number;
}

const SCHEMA = JSON.parse(
  readFileSync(new URL("../../schema/storyboard.schema.json", import.meta.url), "utf8"),
) as object;
const validate = new Ajv2020({ strict: false, allErrors: true }).compile(SCHEMA);
const AUTHOR = { kind: "job", name: "storyboard" } as const;
const REGION = { landscape: { region: "main" }, portrait: { region: "main" } };

/** The storyboard's problems: schema errors, and ids it names that do not exist. */
export function storyboardFindings(ir: InlinedIr, doc: Storyboard): Finding[] {
  if (!validate(doc))
    return (validate.errors ?? []).map((e) =>
      finding(
        "storyboard.invalid",
        "error",
        "storyboard",
        `${e.instancePath || "/"} ${e.message}`,
        {},
      ),
    );
  const out: Finding[] = [];
  const assets = new Set((ir.assets.value ?? []).map((a) => a.id));
  const cast = new Set(doc.cast.map((c) => c.id));
  const sections = new Set(doc.sections.map((s) => s.id));
  const seen = new Set<string>();
  const needAsset = (id: string, where: string) => {
    if (!assets.has(id) && !seen.has(`a:${id}`)) {
      seen.add(`a:${id}`);
      out.push(
        finding(
          "storyboard.unknown_asset",
          "error",
          id,
          `${where} names asset ${id}, which the project does not have`,
          {},
        ),
      );
    }
  };
  const needCast = (id: string, where: string) => {
    if (!cast.has(id) && !seen.has(`c:${id}`)) {
      seen.add(`c:${id}`);
      out.push(
        finding(
          "storyboard.unknown_cast",
          "error",
          id,
          `${where} names ${id}, who is not in the storyboard's cast`,
          {},
        ),
      );
    }
  };
  for (const c of doc.cast) {
    needAsset(c.sheet, `cast ${c.id}`);
    needAsset(c.portrait, `cast ${c.id}`);
  }
  const ids = new Set<string>();
  for (const s of doc.shots) {
    if (ids.has(s.id))
      out.push(
        finding("storyboard.duplicate_shot", "error", s.id, `shot ${s.id} appears twice`, {}),
      );
    ids.add(s.id);
    if (!sections.has(s.section))
      out.push(
        finding(
          "storyboard.unknown_section",
          "error",
          s.section,
          `shot ${s.id} names section ${s.section}`,
          {},
        ),
      );
    needAsset(s.place, `shot ${s.id}`);
    for (const x of s.extras ?? []) needAsset(x.sheet, `shot ${s.id}`);
    for (const f of s.figures ?? []) needAsset(f.sheet, `shot ${s.id}`);
    // A shot's id becomes its scene's; it must not be taken by an asset or a cast member.
    if (assets.has(s.id) || cast.has(s.id))
      out.push(
        finding(
          "storyboard.taken_id",
          "error",
          s.id,
          `shot ${s.id} has the id of ${assets.has(s.id) ? "an asset" : "a cast member"}; rename the shot`,
          {},
        ),
      );
    // Sound effects are names the sound library resolves at compose, not project assets.
    if (s.walker) needCast(s.walker, `shot ${s.id}`);
    if (s.ride) {
      needAsset(s.ride.sheet, `shot ${s.id}`);
      if (!s.walker)
        out.push(
          finding(
            "storyboard.ride_without_walker",
            "error",
            s.id,
            `shot ${s.id} has a ride but no walker to ride it`,
            {},
          ),
        );
    }
    for (const o of s.on_screen ?? []) needCast(o.cast, `shot ${s.id}`);
    for (const l of s.lines ?? []) needCast(l.speaker, `shot ${s.id}`);
  }
  return out;
}

function fps(ir: InlinedIr): { num: number; den: number } {
  for (const d of ir.deliverables.value ?? []) {
    const profile = d.profile.value;
    const body = profile === undefined ? undefined : ir.profiles[profile]?.body;
    if (body) return body.frame_rate;
  }
  return { num: 30, den: 1 };
}

/** Write a storyboard into the project as one job patch, or report why it cannot be. */
export async function storyboard(store: Store, doc: Storyboard): Promise<StoryboardResult> {
  const ir = store.ir();
  const findings = storyboardFindings(ir, doc);
  if (findings.length > 0) return { status: "invalid", findings };
  const rate = fps(ir);
  const cast = new Map(doc.cast.map((c) => [c.id, c]));
  const existing = new Set((ir.cast.value ?? []).map((c) => c.id));
  const ops: Record<string, unknown>[] = [];
  for (const c of doc.cast) {
    if (existing.has(c.id)) continue;
    ops.push({
      op: "insert",
      entity: ir.id,
      path: "/cast",
      value: {
        id: c.id,
        role: "character",
        display_name: c.name,
        voice: { description: { language: "en" }, lexicon: {}, bindings: {} },
        performance: { baseline: "in character" },
        on_screen: true,
        voiced: false,
      },
    });
  }
  const beats: Record<string, unknown>[] = [];
  const sequences = new Map<string, Record<string, unknown>[]>();
  doc.shots.forEach((s, index) => {
    const v = `${s.id}.v`;
    const lineIds = (s.lines ?? []).map((_, n) => `b_${s.id}.l${String(n + 1).padStart(2, "0")}`);
    if (lineIds.length > 0)
      beats.push({
        id: `b_${s.id}`,
        summary: s.lines?.[0]?.intent ?? s.id,
        lines: (s.lines ?? []).map((l, n) => ({
          id: lineIds[n],
          speaker: l.speaker,
          direction: l.intent,
        })),
      });
    const sceneProps = {
      asset: s.place,
      ...(s.view ? { view: s.view } : {}),
      ...(s.path ? { path: s.path } : {}),
      ...(s.walker
        ? {
            walker: s.ride
              ? { sheet: s.ride.sheet, frame: s.ride.frame }
              : { sheet: cast.get(s.walker)?.sheet },
          }
        : {}),
    };
    const fades = s.fade !== undefined && s.fade !== "none";
    const layers: Record<string, unknown>[] = [
      {
        id: `${v}.bg`,
        component: "pixel_scene",
        props: { ...sceneProps, ...(s.figures?.length ? { figures: s.figures } : {}) },
        layout: REGION,
      },
      ...(s.extras ?? []).map((x, n) => ({
        id: `${v}.x${n + 1}`,
        component: "sprite",
        props: {
          sheet: x.sheet,
          animation: x.animation ?? "idle",
          at: x.at,
          ...(x.path ? { path: x.path, speed: x.speed ?? 20 } : {}),
          ...(x.loop ? { loop: true } : {}),
        },
        layout: REGION,
      })),
      ...(s.ambient ?? []).map((a, n) => ({
        id: `${v}.amb${n + 1}`,
        component: "ambient",
        props: {
          kind: a.kind,
          count: a.count,
          seed: a.seed ?? index * 10 + n + 1,
          ...(a.area ? { area: a.area } : {}),
          ...(a.at ? { at: a.at } : {}),
          // M8.4p: on a walking shot the field moves with the camera.
          ...(s.path ? { pan: { asset: s.place, path: s.path } } : {}),
        },
        layout: REGION,
      })),
      ...(s.on_screen ?? []).map((o) => ({
        id: `${v}.c_${o.cast}`,
        component: "sprite",
        props: {
          sheet: cast.get(o.cast)?.sheet,
          animation: o.animation,
          at: o.at,
          ...(o.emote ? { emote: o.emote } : {}),
        },
        layout: REGION,
      })),
      ...(s.weather
        ? [
            {
              id: `${v}.wx`,
              component: "weather",
              props: { kind: s.weather, density: "light", seed: index + 1 },
              layout: REGION,
            },
          ]
        : []),
      // The fade or iris (M8.4p) is its own layer: over the cast, extras and ambient life, so
      // nothing floats on the black, and under the labels and the dialogue.
      ...(fades
        ? [
            {
              id: `${v}.door`,
              component: "pixel_scene",
              props: {
                ...sceneProps,
                veil_only: true,
                fade: s.fade,
                ...(s.door ? { door: s.door } : {}),
              },
              layout: REGION,
            },
          ]
        : []),
      {
        id: `${v}.tag`,
        component: "pixel_label",
        props: { text: "PARODY", at: { x: 4, y: 4 }, accent: true },
        layout: REGION,
      },
      {
        id: `${v}.clock`,
        component: "pixel_label",
        props: { text: s.clock, at: { x: 476, y: 4 }, anchor: "right" },
        layout: REGION,
      },
      ...(s.sign
        ? [
            { text: s.sign.what, y: 4, accent: true },
            ...(s.sign.how ? [{ text: s.sign.how, y: 18, accent: false }] : []),
          ].map((l, n) => ({
            id: `${v}.sign${n + 1}`,
            component: "pixel_label",
            props: {
              text: l.text,
              at: { x: 240, y: l.y },
              anchor: "center",
              ...(l.accent ? { accent: true } : {}),
            },
            layout: REGION,
          }))
        : []),
      ...(s.end_card || index === 0
        ? [
            {
              id: `${v}.label`,
              component: "pixel_label",
              props: {
                text: doc.parody_label,
                at: { x: 240, y: index === 0 ? 20 : 128 },
                anchor: "center",
              },
              layout: REGION,
            },
          ]
        : []),
      ...(s.end_card && doc.credit
        ? [
            {
              id: `${v}.credit`,
              component: "pixel_label",
              props: { text: doc.credit, at: { x: 240, y: 144 }, anchor: "center" },
              layout: REGION,
            },
          ]
        : []),
      ...(s.lines ?? []).map((l, n) => ({
        id: `${v}.box${n + 1}`,
        component: "dialogue_box",
        props: {
          speaker: cast.get(l.speaker)?.name,
          portrait: cast.get(l.speaker)?.portrait,
          expression: l.expression,
          line: lineIds[n],
        },
        timing: {
          enter: { line: lineIds[n], point: "start", offset: 0 },
          exit: { line: lineIds[n], point: "end", offset: 0 },
        },
        layout: REGION,
      })),
    ];
    const scene: Record<string, unknown> = {
      id: s.id,
      intent: s.lines?.[0]?.intent ?? `At ${s.place}`,
      lines: lineIds,
      ...(s.seconds
        ? {
            duration: {
              target: Math.round((s.seconds * rate.num) / rate.den),
              flex: 0.2,
              sync: "voiceover",
            },
          }
        : {}),
      transition_out: { type: "cut" },
      ...(s.sfx?.length || s.ambience
        ? { sound: { sfx: s.sfx ?? [], ...(s.ambience ? { ambience: s.ambience } : {}) } }
        : {}),
      shots: [
        {
          id: v,
          type: "motion_graphics",
          framing: "full_frame",
          layout: { landscape: { template: "full" }, portrait: { template: "full" } },
          layers,
        },
      ],
    };
    const list = sequences.get(s.section) ?? [];
    list.push(scene);
    sequences.set(s.section, list);
  });
  for (const b of beats) ops.push({ op: "insert", entity: "script", path: "/beats", value: b });
  for (const section of doc.sections) {
    const scenes = sequences.get(section.id);
    if (!scenes) continue;
    ops.push({
      op: "insert",
      entity: ir.id,
      path: "/sequences",
      value: {
        id: section.id,
        title: section.title,
        ...(section.season ? { mood: [section.season] } : {}),
        scenes,
      },
    });
  }
  const r = await store.apply({
    base_revision: store.revision(),
    author: AUTHOR,
    mode: "apply",
    reason: "storyboard",
    ops,
  } as never);
  if (r.status !== "applied")
    return {
      status: "invalid",
      findings: [
        finding(
          "storyboard.rejected",
          "error",
          "storyboard",
          `the storyboard patch was ${r.status}: ${JSON.stringify(r).slice(0, 600)}`,
          {},
        ),
      ],
    };
  return { status: "applied", findings: [], revision: store.revision() };
}
