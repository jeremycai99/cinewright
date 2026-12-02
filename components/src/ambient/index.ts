import type { Build } from "../host/context.js";
import { cameraAt, type Point } from "../pixel_scene/camera.js";
import { fullFrame } from "../pixelfont/frame.js";
import { holdKeyframes } from "../sprite/frames.js";
import { type Area, type Kind, panShift, particleAt, particles, shape } from "./motion.js";

const TINTS: Record<Kind, readonly string[]> = {
  leaves: ["pixel.ambient.leaf_a", "pixel.ambient.leaf_b", "pixel.ambient.leaf_c"],
  birds: ["pixel.ambient.bird"],
  fireflies: ["pixel.ambient.firefly"],
  smoke: ["pixel.ambient.smoke"],
  sparkles: ["pixel.ambient.sparkle"],
  dust: ["pixel.ambient.dust"],
  butterflies: ["pixel.ambient.butterfly", "pixel.ambient.leaf_c", "pixel.ambient.sparkle"],
};

/**
 * Ambient life (M8.4n): seeded particles that loop over a pixel scene. Each particle is one art
 * pixel (plus box-shadow pixels for its shape) moved in whole art pixels every video frame; its
 * loop is a whole number of `pixel.frame`s, so the motion keeps the pack's rhythm. With `pan`
 * (M8.4p: the scene's image and walking path) the field moves against the camera, so the
 * particles stay put in the world while the camera follows the walker.
 */
export const ambient: Build = (ctx) => {
  const { root, tokens, props } = ctx;
  const stage = fullFrame(root);
  const scale = tokens.number("pixel.scale");
  const kind = String(props.kind) as Kind;
  const area = (props.area as Area | undefined) ?? {
    x: 0,
    y: 0,
    w: tokens.number("pixel.art_width"),
    h: tokens.number("pixel.art_height"),
  };
  const at = props.at as { x: number; y: number } | undefined;
  const count = Number(props.count);
  const seed = Number(props.seed ?? 0);
  const { enterMs, endMs } = ctx.timing;
  const total = Math.max(endMs - enterMs, 1);
  const stepMs = ctx.frameMs(1);
  const unit = tokens.ms("pixel.frame");
  const list = particles(kind, count, area, seed).map((p) => (at ? { ...p, x: at.x, y: at.y } : p));
  const draw = (parent: HTMLElement) => {
    for (const p of list) {
      const color = tokens.color(TINTS[kind][p.tint % TINTS[kind].length] as string);
      const el = document.createElement("div");
      el.style.position = "absolute";
      el.style.left = "0";
      el.style.top = "0";
      el.style.width = `${scale}px`;
      el.style.height = `${scale}px`;
      el.style.background = color;
      const period = p.period * unit;
      const steps = Math.max(1, Math.ceil(period / stepMs));
      const look = (k: number): Keyframe => {
        const where = particleAt(kind, p, k / steps, area);
        const extra = shape(kind, where.frame)
          .filter(([dx, dy]) => dx !== 0 || dy !== 0)
          .map(([dx, dy]) => `${dx * scale}px ${dy * scale}px 0 ${color}`)
          .join(", ");
        return {
          transform: `translate(${where.x * scale}px, ${where.y * scale}px)`,
          boxShadow: extra || "none",
          opacity: where.visible ? 1 : 0,
        };
      };
      Object.assign(el.style, look(0));
      parent.append(el);
      const loop = el.animate(
        holdKeyframes(
          Array.from({ length: steps }, (_, k) => k),
          stepMs,
          period,
          look,
        ),
        {
          delay: enterMs,
          duration: period,
          iterations: Math.ceil(total / period) + 1,
          iterationStart: p.offset,
          fill: "both",
        },
      );
      loop.pause();
    }
  };
  const pan = props.pan as { asset: string; path: Point[] } | undefined;
  const panSize = props.pan_size as { w: number; h: number } | undefined;
  if (!pan || !panSize) {
    draw(stage);
  } else {
    const fw = tokens.number("pixel.art_width");
    const fh = tokens.number("pixel.art_height");
    const wrap = !props.area && !at;
    const clip = document.createElement("div");
    clip.style.position = "absolute";
    clip.style.left = "0";
    clip.style.top = "0";
    clip.style.width = `${fw * scale}px`;
    clip.style.height = `${fh * scale}px`;
    clip.style.overflow = "hidden";
    const mover = document.createElement("div");
    mover.style.position = "absolute";
    mover.style.left = "0";
    mover.style.top = "0";
    clip.append(mover);
    stage.append(clip);
    const tiles = wrap
      ? [
          [0, 0],
          [fw, 0],
          [0, fh],
          [fw, fh],
        ]
      : [[0, 0]];
    for (const [tx, ty] of tiles) {
      const tile = document.createElement("div");
      tile.style.position = "absolute";
      tile.style.left = `${(tx as number) * scale}px`;
      tile.style.top = `${(ty as number) * scale}px`;
      mover.append(tile);
      draw(tile);
    }
    const steps = Math.max(1, Math.ceil(total / stepMs));
    const cams = Array.from({ length: steps }, (_, k) =>
      cameraAt(pan.path, k / Math.max(1, steps - 1), panSize),
    );
    const c0 = cams[0] as Point;
    const shift = (k: number): Keyframe => {
      const c = cams[k] as Point;
      const o = panShift({ x: c.x - c0.x, y: c.y - c0.y }, wrap, { w: fw, h: fh });
      return { transform: `translate(${o.x * scale}px, ${o.y * scale}px)` };
    };
    Object.assign(mover.style, shift(0));
    const move = mover.animate(
      holdKeyframes(
        cams.map((_, k) => k),
        stepMs,
        total,
        shift,
      ),
      { delay: enterMs, duration: total, fill: "both" },
    );
    move.pause();
  }
  const hold = root.animate([{ visibility: "visible" }, { visibility: "visible" }], {
    delay: enterMs,
    duration: total,
    fill: "none",
  });
  root.style.visibility = "hidden";
  hold.pause();
};
