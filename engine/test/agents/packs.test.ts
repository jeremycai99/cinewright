import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { installedPacks } from "../../src/agents/setup.js";

const PACKS = fileURLToPath(new URL("../../../packs/", import.meta.url));

describe("the packs the Producer may choose (M8.4c)", () => {
  it("lists general packs and leaves out a pack marked listed: false (the pixel pack)", () => {
    const ids = installedPacks([PACKS]).map((p) => p.id);
    expect(ids).toEqual(["neutral", "playful"]);
  });
});
