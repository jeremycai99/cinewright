import { describe, expect, it } from "vitest";
import { normWords } from "../../src/footage/normalize.js";

describe("normWords", () => {
  it("normWords spells numbers and strips punctuation", () =>
    expect(normWords("In 2014, it's £13 — 3 times!")).toEqual([
      "in",
      "twenty",
      "fourteen",
      "it's",
      "thirteen",
      "pounds",
      "three",
      "times",
    ]));

  it("spells cardinals and the years around 2000", () => {
    expect(normWords("1999 2005 347 0")).toEqual([
      "nineteen",
      "ninety",
      "nine",
      "two",
      "thousand",
      "five",
      "three",
      "hundred",
      "forty",
      "seven",
      "zero",
    ]);
    expect(normWords("$5 1,200")).toEqual(["five", "dollars", "one", "thousand", "two", "hundred"]);
  });
});
