import type { Build } from "../host/context.js";
import { pixelText } from "../pixelfont/draw.js";
import { fullFrame } from "../pixelfont/frame.js";
import { FRAME_H, FRAME_W, frameAt, holdKeyframes, sheetOffset, spriteBox } from "./frames.js";
import { pacing } from "./pacing.js";

const EMOTE = { exclaim: "!", question: "?", heart: "+" } as const;

/**
 * A pixel character (M8.4e): a 16x32 frame from its sheet, the animation's two frames swapped
 * every `pixel.frame`, feet on whole art pixels, and an optional emote bubble above the head.
 */
export const sprite: Build = (ctx) => {
  const { root, tokens, props } = ctx;
  const stage = fullFrame(root);
  const scale = tokens.number("pixel.scale");
  const at = props.at as { x: number; y: number };
  const animation = String(props.animation ?? "idle");
  const box = spriteBox(at, scale);
  const el = document.createElement("div");
  el.className = "cw-sprite";
  el.style.position = "absolute";
  el.style.left = `${box.x}px`;
  el.style.top = `${box.y}px`;
  el.style.width = `${box.w}px`;
  el.style.height = `${box.h}px`;
  el.style.imageRendering = "pixelated";
  const url = ctx.assets?.[String(props.sheet)];
  if (url) {
    el.style.backgroundImage = `url("${url}")`;
    el.style.backgroundSize = `${2 * FRAME_W * scale}px ${7 * FRAME_H * scale}px`;
  }
  const position = (frame: number) => {
    const o = sheetOffset(animation, frame, scale);
    return { backgroundPosition: `${o.x}px ${o.y}px` };
  };
  Object.assign(el.style, position(0));
  stage.append(el);

  const { enterMs, endMs } = ctx.timing;
  const total = Math.max(endMs - enterMs, 1);
  const path = props.path as { x: number; y: number }[] | undefined;
  if (path && path.length >= 2) {
    // A walking extra (M8.4n): paces the path at `speed`, one whole-pixel step per video frame.
    const stepMs = ctx.frameMs(1);
    const speed = Number(props.speed);
    const frameMs = tokens.ms("pixel.frame");
    const steps = Math.max(1, Math.ceil(total / stepMs));
    const walk = (k: number): Keyframe => {
      const now = pacing(path, (speed * k * stepMs) / 1000, props.loop === true);
      const b = spriteBox(now.at, scale);
      const o = sheetOffset(now.animation, frameAt(k * stepMs, frameMs), scale);
      return { left: `${b.x}px`, top: `${b.y}px`, backgroundPosition: `${o.x}px ${o.y}px` };
    };
    Object.assign(el.style, walk(0));
    const pace = el.animate(
      holdKeyframes(
        Array.from({ length: steps }, (_, k) => k),
        stepMs,
        total,
        walk,
      ),
      { delay: enterMs, duration: total, fill: "both" },
    );
    pace.pause();
  } else {
    const swap = el.animate(holdKeyframes([0, 1], tokens.ms("pixel.frame"), total, position), {
      delay: enterMs,
      duration: total,
      fill: "both",
    });
    swap.pause();
  }

  const emote = props.emote as keyof typeof EMOTE | undefined;
  if (emote && emote in EMOTE) {
    const bubble = document.createElement("div");
    bubble.style.position = "absolute";
    bubble.style.left = `${box.x + 4 * scale}px`;
    bubble.style.top = `${box.y - 12 * scale}px`;
    bubble.style.width = `${9 * scale}px`;
    bubble.style.height = `${10 * scale}px`;
    const edge = tokens.color("dialogue.box.edge");
    bubble.style.background = tokens.color("dialogue.box.text");
    bubble.style.outline = `${scale}px solid ${edge}`;
    const mark = pixelText([EMOTE[emote]], edge, scale, 0);
    mark.svg.style.left = `${2 * scale}px`;
    mark.svg.style.top = `${1.5 * scale}px`;
    bubble.append(mark.svg);
    stage.append(bubble);
  }
  const hold = root.animate([{ visibility: "visible" }, { visibility: "visible" }], {
    delay: enterMs,
    duration: total,
    fill: "none",
  });
  root.style.visibility = "hidden";
  hold.pause();
};
