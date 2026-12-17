import { describe, it, expect } from "@jest/globals";
import { ORIENTATION_EXCEPTIONS } from "@relica/types";

import {
  SWAPPED_TAGS,
  phraseFrom,
  relationReadings,
} from "./relation-readings";

// #1248: the relations whose stored facts can't be read by the usual rule
// are in ONE list, each with why and the issue that retires it.

describe("the orientation exceptions", () => {
  it("give each relation a reason and the issue that retires it", () => {
    for (const e of ORIENTATION_EXCEPTIONS) {
      expect(e.reason.length).toBeGreaterThan(20);
      expect(e.retiredBy).toMatch(/^#\d+$/);
    }
  });

  it("list each relation once", () => {
    const relations = ORIENTATION_EXCEPTIONS.map((e) => e.relation);
    expect(new Set(relations).size).toBe(relations.length);
  });

  it("are the 13 swapped-tag relations checked in #1124, 5138 with its subtypes, its subtypes with 2012's tags (#17), and 5630 (#21)", () => {
    expect([...SWAPPED_TAGS].sort()).toEqual(
      [
        "5017",
        "5019",
        "5171",
        "5418",
        "5530",
        "5531",
        "5536",
        "5651",
        "5670",
        "5750",
        "5758",
        "5759",
        "5795",
      ].sort(),
    );
    expect(
      ORIENTATION_EXCEPTIONS.filter((e) => e.kind === "stored-role-2-first"),
    ).toEqual([expect.objectContaining({ relation: "5138", subtypes: true })]);
    expect(
      ORIENTATION_EXCEPTIONS.filter(
        (e) => e.kind === "stored-role-2-first-tags-swapped",
      ).map((e) => e.relation),
    ).toEqual(["4692", "5880", "5895", "5896", "5630"]);
  });

  it("leave out relations whose phrase already says which end is which", () => {
    const listed = new Set(ORIENTATION_EXCEPTIONS.map((e) => e.relation));
    for (const relation of ["5620", "5343", "5738"]) {
      expect(listed.has(relation)).toBe(false);
    }
  });
});

describe("phraseFrom (#1248)", () => {
  it("reads a fact from either role, phrases before the name", () => {
    const participant = relationReadings(
      "5644",
      "involvement as participant",
      ["has as participant"],
      ["is participant in", "is participant of"],
    );
    expect(phraseFrom(participant, 1)).toBe("has as participant");
    expect(phraseFrom(participant, 2)).toBe("is participant in");
  });

  it("falls back to the name when a role has no phrase", () => {
    const composition = relationReadings("1254", "composition", [], []);
    expect(phraseFrom(composition, 1)).toBe("composition");
    expect(phraseFrom(composition, 2)).toBe("composition");
  });

  it("follows the swapped tags and 5138", () => {
    const concerning = relationReadings(
      "5530",
      "by definition being involved as concerned",
      ["is by definition intended as indergoer of a"],
      ["is by definition concerning a"],
    );
    expect(phraseFrom(concerning, 1)).toBe("is by definition concerning a");

    const located = relationReadings(
      "5138",
      "being located in a physical object",
      ["is a location that includes"],
      ["is located in"],
    );
    expect(phraseFrom(located, 2)).toBe("is located in");
    expect(phraseFrom(located, 1)).toBe("is a location that includes");
  });
});
