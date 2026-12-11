import { describe, expect, it } from "vitest";
import { writerToPatch } from "../../src/agents/roles/writer.js";

/** A script a storyboard wrote: open lines with a voiceless speaker and a direction (M8.4h). */
const IR = {
  id: "cpu_farm",
  cast: {
    value: [
      { id: "farmer", role: { value: "character" } },
      { id: "jensen", role: { value: "character" } },
    ],
  },
  script: {
    id: "script",
    beats: {
      value: [
        {
          id: "b_weigh",
          lines: {
            value: [
              {
                id: "b_weigh.l01",
                text: { state: "open" },
                speaker: { state: "agent", value: "jensen" },
                direction: { state: "agent", value: "Promises a huge speedup" },
              },
            ],
          },
        },
      ],
    },
  },
};

describe("the Writer on a storyboarded script (M8.4k, final review)", () => {
  it("fills the open lines by id and keeps their beats, speakers and directions", () => {
    const ops = writerToPatch(
      {} as never,
      {
        beats: [
          {
            id: "b_weigh",
            summary: "x",
            lines: [{ id: "b_weigh.l01", text: "Huge speedup incoming." }],
          },
        ],
      },
      IR as never,
      {} as never,
    );
    expect(ops).toEqual([
      { op: "set", entity: "b_weigh.l01", path: "/text", value: "Huge speedup incoming." },
    ]);
  });

  it("ignores lines the storyboard did not make instead of replacing the script", () => {
    const ops = writerToPatch(
      {} as never,
      {
        beats: [
          {
            id: "b_new",
            summary: "x",
            lines: [
              { id: "b_new.l01", text: "Extra." },
              { id: "b_weigh.l01", text: "Kept." },
            ],
          },
        ],
      },
      IR as never,
      {} as never,
    );
    expect(ops).toEqual([{ op: "set", entity: "b_weigh.l01", path: "/text", value: "Kept." }]);
  });
});
