import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXIT } from "../src/exit-codes.js";
import { run } from "./run.js";
import { PROFILES, tempDir } from "./tree.js";

const ENV = { CINEWRIGHT_FIXED_TIME: "2026-12-01T00:00:00Z" };

describe("storyboard apply (M8.4h)", () => {
  it("refuses a storyboard naming assets the project lacks, listing each, and needs --file", async () => {
    const dir = join(tempDir(), "farm");
    const init = ["init", dir, "--id", "cpu_farm", "--pack", "pixel", "--workflow", "presentation"];
    const r0 = await run([...init, "--deliverable", `web=${PROFILES}landscape_1080p30.json`], ENV);
    expect(r0.code, r0.stderr).toBe(0);
    const file = join(tempDir(), "board.json");
    writeFileSync(
      file,
      JSON.stringify({
        parody_label: "Parody.",
        cast: [
          { id: "farmer", name: "Farmer", sheet: "farmer_sheet", portrait: "farmer_portrait" },
        ],
        sections: [{ id: "intro", title: "Intro" }],
        shots: [{ id: "dawn", section: "intro", place: "world_spring", clock: "SPRING 1" }],
      }),
    );
    const r = await run(["storyboard", "apply", "--file", file, "--project", dir], ENV);
    expect(r.code).toBe(EXIT.invalid);
    expect(r.stderr).toContain("storyboard.unknown_asset world_spring");
    expect(r.stderr).toContain("storyboard.unknown_asset farmer_sheet");
    expect((await run(["storyboard", "apply", "--project", dir], ENV)).code).toBe(EXIT.usage);
  });
});
