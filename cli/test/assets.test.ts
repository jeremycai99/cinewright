import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Cas, sha256Bytes } from "@cinewright/core";
import { describe, expect, it } from "vitest";
import { EXIT } from "../src/exit-codes.js";
import { run } from "./run.js";
import { PROFILES, tempDir } from "./tree.js";

const ENV = { CINEWRIGHT_FIXED_TIME: "2026-11-21T00:00:00Z" };
/** A 1x1 PNG. */
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex",
);

async function project(): Promise<string> {
  const dir = join(tempDir(), "demo");
  const init = ["init", dir, "--id", "demo", "--pack", "neutral"];
  const r = await run([...init, "--deliverable", `web=${PROFILES}landscape_1080p30.json`], ENV);
  expect(r.code, r.stderr).toBe(0);
  return dir;
}

describe("assets add (M8.4b)", () => {
  it("adds a PNG as an image asset whose hash is its content hash, and refuses a duplicate id or an unknown role", async () => {
    const dir = await project();
    const file = join(tempDir(), "map.png");
    writeFileSync(file, PNG);
    const p = ["--project", dir];
    const r = await run(
      ["assets", "add", file, "--id", "world_summer", "--role", "image", ...p, "--json"],
      ENV,
    );
    expect(r.code, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    const hash = sha256Bytes(readFileSync(file));
    expect(out).toMatchObject({
      id: "world_summer",
      hash,
      bytes: PNG.length,
      media_type: "image/png",
    });
    const shown = JSON.parse((await run(["show", "world_summer", ...p, "--json"], ENV)).stdout);
    expect(JSON.stringify(shown)).toContain(hash);
    expect(JSON.stringify(shown)).toContain('"image"');
    expect(Buffer.from(await new Cas(dir).get(hash)).equals(PNG)).toBe(true);
    const again = await run(
      ["assets", "add", file, "--id", "world_summer", "--role", "image", ...p],
      ENV,
    );
    expect(again.code).toBe(EXIT.conflict);
    const role = await run(
      ["assets", "add", file, "--id", "x_movie", "--role", "movie", ...p],
      ENV,
    );
    expect(role.code).toBe(EXIT.usage);
  });
});
