import type { Build } from "../host/context.js";
import { fullFrame } from "../pixelfont/frame.js";
import {
  FRAME_H,
  FRAME_W,
  frameAt,
  holdKeyframes,
  sheetOffset,
  spriteBox,
} from "../sprite/frames.js";
import { cameraAt, FRAME, facing, type Point, walkerAt } from "./camera.js";

/**
 * A pixel scene (M8.4f): a large background (a world map or an interior) seen through the
 * 480x270 frame. With a path, a walker walks it at constant speed and the camera follows,
 * clamped inside the image and moved in whole art pixels, one step per video frame; without
 * one, the frame shows `view`. `fade` steps to and from the pack's surface colour.
 */
export const pixelScene: Build = (ctx) => {
  const { root, tokens, props } = ctx;
  const stage = fullFrame(root);
  const scale = tokens.number("pixel.scale");
  const size = (props.asset_size as { w: number; h: number } | undefined) ?? FRAME;
  const view = props.view as Point | undefined;
  const path = (props.path as Point[] | undefined) ?? [view ?? { x: size.w / 2, y: size.h / 2 }];
  const { enterMs, endMs } = ctx.timing;
  const total = Math.max(endMs - enterMs, 1);
  const stepMs = ctx.frameMs(1);
  const steps = Math.max(1, Math.ceil(total / stepMs));
  const ts = Array.from({ length: steps }, (_, k) => k / Math.max(1, steps - 1));
  const cams = ts.map((t) => cameraAt(path, t, size));

  const frame = document.createElement("div");
  frame.className = "cw-pixel-scene";
  frame.style.position = "absolute";
  frame.style.left = "0";
  frame.style.top = "0";
  frame.style.width = `${FRAME.w * scale}px`;
  frame.style.height = `${FRAME.h * scale}px`;
  frame.style.overflow = "hidden";
  const image = document.createElement("div");
  image.style.position = "absolute";
  image.style.width = `${size.w * scale}px`;
  image.style.height = `${size.h * scale}px`;
  image.style.imageRendering = "pixelated";
  // The image is larger than the frame on purpose: the camera pans it and the frame clips it, so
  // HyperFrames' escaped_container check (an element mostly outside its offset parent) does not apply.
  image.setAttribute("data-layout-allow-overflow", "");
  const url = ctx.assets?.[String(props.asset)];
  if (url) {
    image.style.backgroundImage = `url("${url}")`;
    image.style.backgroundSize = `${size.w * scale}px ${size.h * scale}px`;
  }
  const at = (c: Point) => ({ transform: `translate(${-c.x * scale}px, ${-c.y * scale}px)` });
  Object.assign(image.style, at(cams[0] as Point));
  frame.append(image);
  const pan = image.animate(holdKeyframes(cams, stepMs, total, at), {
    delay: enterMs,
    duration: total,
    fill: "both",
  });
  pan.pause();

  const walker = props.walker as { sheet: string } | undefined;
  const sheet = walker ? ctx.assets?.[walker.sheet] : undefined;
  if (walker && sheet) {
    const el = document.createElement("div");
    el.style.position = "absolute";
    el.style.width = `${FRAME_W * scale}px`;
    el.style.height = `${FRAME_H * scale}px`;
    el.style.backgroundImage = `url("${sheet}")`;
    el.style.backgroundSize = `${2 * FRAME_W * scale}px ${7 * FRAME_H * scale}px`;
    el.style.imageRendering = "pixelated";
    const frameMs = tokens.ms("pixel.frame");
    const place = (k: number) => {
      const t = ts[k] as number;
      const cam = cams[k] as Point;
      const w = walkerAt(path, t);
      const box = spriteBox({ x: w.x - cam.x, y: w.y - cam.y }, scale);
      const o = sheetOffset(facing(path, t), frameAt(k * stepMs, frameMs), scale);
      return { left: `${box.x}px`, top: `${box.y}px`, backgroundPosition: `${o.x}px ${o.y}px` };
    };
    Object.assign(el.style, place(0));
    frame.append(el);
    const walk = el.animate(
      holdKeyframes(
        ts.map((_, k) => k),
        stepMs,
        total,
        (k) => place(k),
      ),
      { delay: enterMs, duration: total, fill: "both" },
    );
    walk.pause();
  }

  const fade = String(props.fade ?? "none");
  if (fade !== "none") {
    const veil = document.createElement("div");
    veil.style.position = "absolute";
    veil.style.inset = "0";
    veil.style.background = tokens.color("palette.surface");
    veil.style.opacity = "0";
    frame.append(veil);
    const ms = tokens.ms("motion.duration.s");
    if (fade === "in" || fade === "both") {
      const a = veil.animate([{ opacity: 1 }, { opacity: 0 }], {
        delay: enterMs,
        duration: ms,
        fill: "backwards",
      });
      a.pause();
    }
    if (fade === "out" || fade === "both") {
      const a = veil.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay: endMs - ms,
        duration: ms,
        fill: "forwards",
      });
      a.pause();
    }
  }
  stage.append(frame);
};
