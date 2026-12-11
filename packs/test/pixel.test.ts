import { fileURLToPath } from "node:url";
import { loadPack, resolvePackTokens } from "@cinewright/core";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

describe("the pixel pack (M8.4c)", () => {
  it("validates, and defines the reading time, the dialogue box and the art grid", () => {
    const pack = loadPack("pixel", [ROOT]);
    expect(pack.id).toBe("pixel");
    const t = resolvePackTokens(pack, "landscape");
    expect(t["dialogue.read.base"]?.value).toBe(1000);
    expect(t["dialogue.read.per_word"]?.value).toBe(333);
    expect(t["dialogue.box.max_words"]?.value).toBe(12);
    expect(t["dialogue.box.max_lines"]?.value).toBe(2);
    expect(t["dialogue.box.chars_per_line"]?.value).toBe(38);
    expect(t["dialogue.box.type_per_char"]?.value).toBe(30);
    expect(t["pixel.scale"]?.value).toBe(4);
    expect(t["pixel.art_width"]?.value).toBe(480);
    expect(t["pixel.art_height"]?.value).toBe(270);
    expect(t["dialogue.box.fill"]?.value).toBe("#28305C");
  });
});
