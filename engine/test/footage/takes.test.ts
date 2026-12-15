import { describe, expect, it } from "vitest";
import { footageSettings } from "../../src/footage/settings.js";
import {
  scriptedRetakes,
  similarity,
  unscriptedRetakes,
  utterances,
} from "../../src/footage/takes.js";
import type { Word } from "../../src/footage/types.js";

const S = footageSettings();
const SEC = 1_000_000;

/** Speak `lines` in order: each word 0.3 s with 0.1 s between words; `pause` seconds after each line. */
function speak(lines: [text: string, pauseS: number][], startS = 0): Word[] {
  const words: Word[] = [];
  let t = startS * SEC;
  for (const [text, pause] of lines) {
    const ws = text.split(" ");
    ws.forEach((w, i) => {
      words.push({ text: w, start_us: t, end_us: t + 300_000 });
      t += 300_000 + (i < ws.length - 1 ? 100_000 : 0);
    });
    t += pause * SEC;
  }
  return words;
}
const firstWordAt = (words: Word[], i: number) => words[i]?.start_us;

describe("utterances", () => {
  it("utterances split at sentence ends and long gaps", () => {
    const us = utterances(
      speak([
        ["Hello there.", 0.2],
        ["So the main", 1],
        ["idea is", 0.5],
      ]),
      S,
    );
    expect(us.map((u) => u.norm.join(" "))).toEqual(["hello there", "so the main", "idea is"]);
  });

  it("similarity is 2·LCS over the total length", () => {
    expect(similarity(["a", "b", "c"], ["a", "c"])).toBeCloseTo(0.8);
    expect(similarity([], [])).toBe(1);
  });
});

describe("unscripted retakes", () => {
  const run = (words: Word[]) => unscriptedRetakes(utterances(words, S), words, S);

  it("a false start before a full take is high and applied", () => {
    const words = speak([
      ["So the main", 1],
      ["So the main idea is simple.", 1],
    ]);
    const rs = run(words);
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ kind: "retake", confidence: "high", apply: true, check: false });
    expect([rs[0]?.start_us, rs[0]?.end_us]).toEqual([0, firstWordAt(words, 3)]);
    expect(rs[0]?.evidence).toMatch(
      /^restarted: "So the main…" → "So the main idea is simple\.…" \(similarity 1\.00\)$/,
    );
  });

  it("a restart phrase makes a weak match high", () => {
    const words = speak([
      ["The bridge opened in May, sorry, let me start again", 1],
      ["The bridge was opened in June.", 1],
    ]);
    const rs = run(words);
    expect(rs[0]).toMatchObject({ confidence: "high", apply: true });
    expect(rs[0]?.evidence).toContain('after "let me start again"');
  });

  it("a chain keeps only the last attempt", () => {
    const words = speak([
      ["So the main", 1],
      ["So the main idea", 1],
      ["So the main idea is simple.", 1],
    ]);
    const rs = run(words);
    expect(rs).toHaveLength(1);
    expect([rs[0]?.start_us, rs[0]?.end_us]).toEqual([0, firstWordAt(words, 7)]);
  });

  it("similar openings are medium, not applied", () => {
    const words = speak([
      ["So the next thing is speed.", 1],
      ["So the next thing is cost, which matters.", 1],
    ]);
    const rs = run(words);
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ confidence: "medium", apply: false, check: true });
  });

  it("C1: a lone restart word ending a sentence is not a restart cue", () => {
    const rs = run(
      speak([
        ["Run the tests again.", 1],
        ["Run the tests with coverage.", 1],
      ]),
    );
    expect(rs[0]).toMatchObject({ confidence: "medium", apply: false, check: true });
  });

  it("C1: a restart word inside real speech between is not a restart cue", () => {
    const rs = run(
      speak([
        ["Click the save button.", 1],
        ["Then cut the clip.", 1],
        ["Click the share button now.", 1],
      ]),
    );
    expect(rs.length).toBeGreaterThan(0);
    for (const r of rs) expect(r).toMatchObject({ confidence: "medium", apply: false });
  });

  it("C1: a finished sentence that a longer one extends is medium", () => {
    const rs = run(
      speak([
        ["Why does this matter?", 1],
        ["Why does this matter for you?", 1],
      ]),
    );
    expect(rs[0]).toMatchObject({ confidence: "medium", apply: false });
  });

  it("C1: two finished sentences one word apart are medium", () => {
    const rs = run(
      speak([
        ["Copy the first file into the project folder now please.", 1],
        ["Copy the second file into the project folder now please.", 1],
      ]),
    );
    expect(rs[0]).toMatchObject({ confidence: "medium", apply: false });
  });

  it("C1: an exact repeat of a finished sentence is high", () => {
    const rs = run(
      speak([
        ["The main idea is simple.", 1],
        ["The main idea is simple.", 1],
      ]),
    );
    expect(rs[0]).toMatchObject({ confidence: "high", apply: true });
  });

  it("C1: a standalone apology between a finished flub and its retake is high", () => {
    const words = speak([
      ["The main idea of this.", 1],
      ["Sorry, let me start again.", 1],
      ["The main idea of this project is simple.", 1],
    ]);
    const rs = run(words);
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ confidence: "high", apply: true });
    expect([rs[0]?.start_us, rs[0]?.end_us]).toEqual([0, firstWordAt(words, 10)]);
  });

  it("two unrelated sentences give no removal", () => {
    expect(
      run(
        speak([
          ["Welcome to the show.", 1],
          ["Today we talk about bridges.", 1],
        ]),
      ),
    ).toEqual([]);
  });

  it("a repeat outside window_ms is not a retake", () => {
    const words = [
      ...speak([["So the main", 0]]),
      ...speak([["So the main idea is simple.", 0]], 70),
    ];
    expect(run(words)).toEqual([]);
  });

  it("a repeat with other speech between is at most medium", () => {
    const words = speak([
      ["The key point is speed.", 1],
      ["Trains are fast.", 1],
      ["Planes are faster.", 1],
      ["Rockets are fastest.", 1],
      ["The key point is speed.", 1],
    ]);
    const rs = run(words);
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ confidence: "medium", apply: false });
  });
});

describe("scripted retakes", () => {
  const SCRIPT = [
    "Welcome to the footage cleaning test.",
    "The main idea of this project is simple.",
    "Thanks for watching.",
  ];
  const run = (words: Word[], lines = SCRIPT) => scriptedRetakes(utterances(words, S), lines, S);

  it("scripted: keeps the last complete attempt of each line", () => {
    const words = speak([
      ["Welcome to the footage cleaning test.", 1],
      ["The main idea of this project is easy.", 1],
      ["The main idea of this project is simple.", 1],
      ["Thanks for watching.", 1],
    ]);
    const { removals, notes } = run(words);
    expect(removals).toHaveLength(1);
    expect([removals[0]?.start_us, removals[0]?.end_us]).toEqual([
      firstWordAt(words, 6),
      firstWordAt(words, 14),
    ]);
    expect(removals[0]).toMatchObject({
      kind: "retake",
      confidence: "high",
      apply: true,
      check: false,
    });
    expect(notes).toEqual([]);
  });

  it("scripted: a line split by a pause is one attempt", () => {
    const words = speak([
      ["Welcome to the footage cleaning test.", 1],
      ["The main idea of this", 1.5],
      ["project is simple.", 1],
      ["Thanks for watching.", 1],
    ]);
    expect(run(words)).toEqual({ removals: [], notes: [] });
  });

  it("scripted: never delivered in full adds a note and keeps the last attempt", () => {
    const words = speak([
      ["Welcome to the footage cleaning test.", 1],
      ["The main idea", 1],
      ["The main idea of", 1],
      ["Thanks for watching.", 1],
    ]);
    const { removals, notes } = run(words);
    expect([removals[0]?.start_us, removals[0]?.end_us]).toEqual([
      firstWordAt(words, 6),
      firstWordAt(words, 9),
    ]);
    expect(notes).toEqual([
      { at_us: firstWordAt(words, 9), text: "line 2 never delivered in full", check: true },
    ]);
  });

  it("scripted: an aside between attempts is removed; one elsewhere is a note", () => {
    const words = speak([
      ["Welcome to the footage cleaning test.", 1],
      ["The main idea of this thing", 1],
      ["oh no", 1],
      ["The main idea of this project is simple.", 1],
      ["by the way", 1],
      ["Thanks for watching.", 1],
    ]);
    const { removals, notes } = run(words);
    expect(removals).toHaveLength(1);
    expect([removals[0]?.start_us, removals[0]?.end_us]).toEqual([
      firstWordAt(words, 6),
      firstWordAt(words, 14),
    ]);
    expect(notes).toEqual([
      { at_us: firstWordAt(words, 22), text: 'unmatched speech: "by the way"', check: true },
    ]);
  });

  it("scripted: a false start that trails into an apology is an attempt", () => {
    const words = speak([
      ["Welcome to the footage cleaning test.", 1],
      ["The main idea of this sorry let me start again", 1],
      ["The main idea of this project is simple.", 1],
      ["Thanks for watching.", 1],
    ]);
    const { removals, notes } = run(words);
    expect([removals[0]?.start_us, removals[0]?.end_us]).toEqual([
      firstWordAt(words, 6),
      firstWordAt(words, 16),
    ]);
    expect(notes).toEqual([]);
  });

  it("scripted: a line never attempted is a note", () => {
    const words = speak([
      ["Welcome to the footage cleaning test.", 1],
      ["Thanks for watching.", 1],
    ]);
    expect(run(words).notes).toEqual([
      { at_us: firstWordAt(words, 6), text: "line 2 not found", check: true },
    ]);
  });

  it("I4: scripted: an attempt after the kept complete one is medium, for review", () => {
    const words = speak([
      ["Welcome to the footage cleaning test.", 1],
      ["The main idea of this project is simple.", 1],
      ["The main", 1],
      ["Thanks for watching.", 1],
    ]);
    const { removals, notes } = run(words);
    expect([removals[0]?.start_us, removals[0]?.end_us]).toEqual([
      firstWordAt(words, 14),
      firstWordAt(words, 16),
    ]);
    expect(notes).toEqual([]);
    expect(removals[0]).toMatchObject({ confidence: "medium", apply: false, check: true });
  });
});
