import type { Build } from "../host/context.js";
import { pixelText } from "../pixelfont/draw.js";
import { fullFrame } from "../pixelfont/frame.js";
import { textWidth } from "../pixelfont/glyphs.js";

/**
 * A small pixel label (M8.4h): text in the pixel font on a box in the dialogue colours, placed
 * on the art grid (left, right or centre anchored): the PARODY tag, the clock, an end card.
 */
export const pixelLabel: Build = (ctx) => {
  const { root, tokens, props } = ctx;
  const stage = fullFrame(root);
  const scale = tokens.number("pixel.scale");
  const text = String(props.text ?? "").toUpperCase();
  const at = props.at as { x: number; y: number };
  const w = textWidth(text) + 8;
  const anchor = String(props.anchor ?? "left");
  const left =
    anchor === "right" ? at.x - w : anchor === "center" ? at.x - Math.floor(w / 2) : at.x;
  const edge = tokens.color("dialogue.box.edge");
  const box = document.createElement("div");
  box.className = "cw-pixel-label";
  box.style.position = "absolute";
  box.style.left = `${Math.round(left) * scale}px`;
  box.style.top = `${Math.round(at.y) * scale}px`;
  box.style.width = `${w * scale}px`;
  box.style.height = `${12 * scale}px`;
  box.style.boxSizing = "border-box";
  box.style.background = tokens.color("dialogue.box.fill");
  box.style.border = `${scale}px solid ${edge}`;
  const label = pixelText(
    [text],
    tokens.color(props.accent === true ? "dialogue.box.name" : "dialogue.box.text"),
    scale,
    0,
  );
  label.svg.style.left = `${3 * scale}px`;
  label.svg.style.top = `${2 * scale}px`;
  box.append(label.svg);
  const readable = document.createElement("span");
  readable.textContent = text;
  readable.style.position = "absolute";
  readable.style.color = "transparent";
  readable.style.fontSize = `${7 * scale}px`;
  readable.style.left = `${3 * scale}px`;
  box.append(readable);
  stage.append(box);
  const { enterMs, endMs } = ctx.timing;
  root.style.visibility = "hidden";
  const hold = root.animate([{ visibility: "visible" }, { visibility: "visible" }], {
    delay: enterMs,
    duration: Math.max(endMs - enterMs, 0),
    fill: "none",
  });
  hold.pause();
};
