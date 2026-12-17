import { describe, it, expect } from "@jest/globals";

import { factsPlaying, firstRelatedAs, relatedAs } from "./by-role";
import { otherRelations } from "./other-relations";
import { type ReadingsBook, loadReadings } from "./readings-book";
import { Uid } from "@relica/types";

// #1248: readers ask what a thing is related to by the role it plays, so a
// library fact stored inverse reads like a forward one.

const SCOPE = ["1"];
const ROLE_OF = "5343";
const LOCATED_IN = "5138";

const row = (
  fact_uid: Uid,
  lh: [Uid, string],
  rel: [Uid, string],
  rh: [Uid, string],
) => ({
  fact_uid,
  lh_object_uid: lh[0],
  lh_object_name: lh[1],
  rel_type_uid: rel[0],
  rel_type_name: rel[1],
  rh_object_uid: rh[0],
  rh_object_name: rh[1],
});

const phrase = (relation: Uid, text: string) => ({
  fact_uid: "1",
  lh_object_uid: relation,
  lh_object_name: text,
  rh_object_uid: relation,
});

const bookFor5343 = (): Promise<ReadingsBook> =>
  loadReadings(
    {
      getFactsWithExactRelation: async (uid: Uid, rel: Uid) =>
        uid !== ROLE_OF
          ? []
          : rel === "6066"
            ? [phrase(ROLE_OF, "can by definition have a role as a")]
            : [phrase(ROLE_OF, "is by definition a role of a")],
      getDefinitiveFactsBatch: async () => [],
      getConeUids: async () => new Set([LOCATED_IN]),
    } as any,
    [ROLE_OF, LOCATED_IN],
    SCOPE,
  );

// architecture can by definition have the role "system architecture"
// (library, stored role first, 1490335) and "colour" can have "colour of a
// red test car" (Relica, stored player first, 2000022028).
const ARCHITECTURE = "780012";
const COLOUR = "550003";
const facts = [
  row(
    "1490335",
    ["490300", "system architecture"],
    [ROLE_OF, "is by definition a role of a"],
    [ARCHITECTURE, "architecture"],
  ),
  row(
    "2000022028",
    [COLOUR, "colour"],
    [ROLE_OF, "can by definition have a role as a"],
    ["1900977808", "colour of a red test car"],
  ),
];

describe("relatedAs (#1248)", () => {
  it("finds the role a kind can play however the fact is stored", async () => {
    const book = await bookFor5343();

    expect(relatedAs(ARCHITECTURE, facts, ROLE_OF, 1, book)).toEqual([
      { uid: "490300", name: "system architecture" },
    ]);
    expect(relatedAs(COLOUR, facts, ROLE_OF, 1, book)).toEqual([
      { uid: "1900977808", name: "colour of a red test car" },
    ]);
  });

  it("finds the player from the role's side", async () => {
    const book = await bookFor5343();

    expect(firstRelatedAs("490300", facts, ROLE_OF, 2, book)).toEqual({
      uid: ARCHITECTURE,
      name: "architecture",
    });
    expect(relatedAs("490300", facts, ROLE_OF, 1, book)).toEqual([]);
    expect(factsPlaying(ARCHITECTURE, facts, ROLE_OF, "either", book)).toEqual([
      facts[0],
    ]);
  });

  it("reads a 5138 fact with the place as role 1", async () => {
    const book = await bookFor5343();
    const computer = row(
      "2000002098",
      ["1000000116", "Marc's computer"],
      [LOCATED_IN, "being located in a physical object"],
      ["1000000115", "Marc's desk"],
    );

    expect(relatedAs("1000000116", [computer], LOCATED_IN, 2, book)).toEqual([
      { uid: "1000000115", name: "Marc's desk" },
    ]);
    expect(relatedAs("1000000115", [computer], LOCATED_IN, 1, book)).toEqual([
      { uid: "1000000116", name: "Marc's computer" },
    ]);
  });
});

describe("otherRelations by role (#1248)", () => {
  it("leaves out a covered fact stored inverse, and keeps one the section doesn't read", async () => {
    const book = await bookFor5343();

    // the kind's section reads the roles it can play (role 1)
    expect(
      otherRelations(
        ARCHITECTURE,
        facts,
        [{ rels: [ROLE_OF], plays: 1 }],
        new Set(),
        book,
      ),
    ).toEqual([]);
    // a section reading role 2 doesn't cover it: it shows under Other
    expect(
      otherRelations(
        ARCHITECTURE,
        facts,
        [{ rels: [ROLE_OF], plays: 2 }],
        new Set(),
        book,
      ).map((g) => g.facts.map((f) => f.factUid)),
    ).toEqual([["1490335"]]);
  });
});
