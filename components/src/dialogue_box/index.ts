import type { Build } from "../host/context.js";
import { pixelText } from "../pixelfont/draw.js";
import { fullFrame } from "../pixelfont/frame.js";
import { dialogueGeometry, portraitOffset, visibleChars, wrapText } from "./layout.js";

/**
 * A game-style dialogue box (M8.4d): a pixel portrait in the speaker's expression, a name tab,
 * and the line typed out in Cinewright's pixel font, all on the 480x270 art grid at the pixel
 * scale. The compiler gives the layer its line's text (`line_text`); the full text also sits in
 * a transparent span over the text area, so render checks see it.
 */
export const dialogueBox: Build = (ctx) => {
  const { root, tokens, props } = ctx;
  const stage = fullFrame(root);
  const scale = tokens.number("pixel.scale");
  const g = dialogueGeometry(scale);
  const text = String(props.line_text ?? "");
  const lines = wrapText(text, tokens.number("dialogue.box.chars_per_line"));
  const place = (el: HTMLElement, x: number, y: number, w?: number, h?: number) => {
    el.style.position = "absolute";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    if (w !== undefined) el.style.width = `${w}px`;
    if (h !== undefined) el.style.height = `${h}px`;
    el.style.boxSizing = "border-box";
  };
  const frame = document.createElement("div");
  place(frame, 0, 0);
  frame.className = "cw-dialogue";
  frame.style.visibility = "hidden";

  const edge = tokens.color("dialogue.box.edge");
  const highlight = tokens.color("dialogue.box.hi");
  const box = document.createElement("div");
  place(box, g.box.x, g.box.y, g.box.w, g.box.h);
  box.style.background = tokens.color("dialogue.box.fill");
  box.style.border = `${scale}px solid ${edge}`;
  box.style.boxShadow = `inset 0 0 0 ${scale}px ${highlight}`;
  frame.append(box);

  const portraitFrame = document.createElement("div");
  place(portraitFrame, g.portrait.x, g.portrait.y, g.portrait.size, g.portrait.size);
  portraitFrame.style.background = tokens.color("dialogue.box.portrait_bg");
  portraitFrame.style.outline = `${scale}px solid ${edge}`;
  const url = ctx.assets?.[String(props.portrait)];
  if (url) {
    const face = document.createElement("div");
    place(face, 0, 0, g.portrait.size, g.portrait.size);
    face.style.backgroundImage = `url("${url}")`;
    face.style.backgroundSize = `${5 * g.portrait.size}px ${g.portrait.size}px`;
    face.style.backgroundPosition = `${portraitOffset(String(props.expression), scale)}px 0`;
    face.style.imageRendering = "pixelated";
    portraitFrame.append(face);
  }
  frame.append(portraitFrame);

  const speaker = String(props.speaker ?? "").toUpperCase();
  const tab = document.createElement("div");
  place(
    tab,
    g.box.x + 6 * scale,
    g.box.y - 11 * scale,
    (speaker.length * 6 + 9) * scale,
    12 * scale,
  );
  tab.style.background = edge;
  const name = pixelText([speaker], tokens.color("dialogue.box.name"), scale, 0);
  place(name.svg as unknown as HTMLElement, 5 * scale, 3 * scale);
  tab.append(name.svg);
  frame.append(tab);

  const body = pixelText(lines, tokens.color("dialogue.box.text"), scale, g.text.lineGap);
  place(body.svg as unknown as HTMLElement, g.text.x, g.text.y);
  frame.append(body.svg);

  const readable = document.createElement("span");
  place(readable, g.text.x, g.text.y, g.box.w - (g.text.x - g.box.x) - 8 * scale);
  readable.textContent = text;
  readable.style.color = "transparent";
  readable.style.fontSize = `${7 * scale}px`;
  readable.style.lineHeight = `${g.text.lineGap}px`;
  frame.append(readable);
  stage.append(frame);

  const { enterMs, endMs } = ctx.timing;
  const hold = frame.animate([{ visibility: "visible" }, { visibility: "visible" }], {
    delay: enterMs,
    duration: Math.max(endMs - enterMs, 0),
    fill: "none",
  });
  hold.pause();
  const perChar = tokens.ms("dialogue.box.type_per_char");
  const typing = props.typing !== false;
  body.chars.forEach((ch, i) => {
    if (!typing) return;
    ch.style.visibility = "hidden";
    // The character appears once visibleChars counts it (i + 1 characters typed).
    let at = 0;
    while (visibleChars(at, perChar, body.chars.length) < i + 1) at += perChar;
    const show = ch.animate([{ visibility: "visible" }, { visibility: "visible" }], {
      delay: enterMs + at,
      duration: Math.max(endMs - enterMs - at, 0),
      fill: "none",
    });
    show.pause();
  });
};
