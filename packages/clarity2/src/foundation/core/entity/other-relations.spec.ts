import { OTHER_FACTS_SHOWN, otherRelations } from "./other-relations";
import { Uid } from "@relica/types";

const MARC = "1000000081";

const row = (
  factUid: Uid,
  lh: [Uid, string],
  rel: [Uid, string],
  rh: [Uid, string],
) => ({
  fact_uid: factUid,
  lh_object_uid: lh[0],
  lh_object_name: lh[1],
  rel_type_uid: rel[0],
  rel_type_name: rel[1],
  rh_object_uid: rh[0],
  rh_object_name: rh[1],
});

describe("otherRelations (#1228)", () => {
  it("shows a fact as its stored sentence, whichever side the entity is on", () => {
    const father = row(
      "1",
      ["1000000091", "Jean-Claude"],
      ["1000001", "is father of"],
      [MARC, "Marc-Philippe"],
    );

    expect(otherRelations(MARC, [father])).toEqual([
      {
        relation: { uid: "1000001", name: "is father of" },
        total: 1,
        facts: [
          {
            factUid: "1",
            lh: { uid: "1000000091", name: "Jean-Claude" },
            phrase: "is father of",
            rh: { uid: MARC, name: "Marc-Philippe" },
          },
        ],
      },
    ]);
  });

  it("leaves out the common part: taxonomy, classification, values and names", () => {
    const facts = [
      row(
        "1",
        [MARC, "Marc-Philippe"],
        ["1225", "is classified as a"],
        ["990001", "person"],
      ),
      row(
        "2",
        [MARC, "Marc-Philippe"],
        ["1726", "is a qualification of"],
        ["990002", "x"],
      ),
      row(
        "3",
        [MARC, "Marc"],
        ["1981", "is a synonym of"],
        [MARC, "Marc-Philippe"],
      ),
    ];

    expect(otherRelations(MARC, facts)).toEqual([]);
  });

  it("leaves out what a section covers, in the covered role only (#1248)", () => {
    const facts = [
      // a state's thing: covered with the state as role 2
      row(
        "1",
        ["1000003765", "San Francisco"],
        ["5448", "is in state"],
        [MARC, "s"],
      ),
      // the same relation with the state as role 1: not covered
      row("2", [MARC, "s"], ["5448", "is in state"], ["99", "odd"]),
    ];

    const other = otherRelations(MARC, facts, [{ rels: "5448", plays: 2 }]);

    expect(other).toHaveLength(1);
    expect(other[0].facts[0].factUid).toBe("2");
  });

  it("leaves out facts a section read through a cone, by fact UID", () => {
    const facts = [
      row(
        "1",
        [MARC, "occ"],
        ["1000006675", "involvement as driver"],
        ["5", "Dana"],
      ),
      row(
        "2",
        [MARC, "occ"],
        ["1000006676", "involvement as witness"],
        ["6", "Wren"],
      ),
    ];

    expect(
      otherRelations(MARC, facts, [], new Set(["1"])).map(
        (g) => g.relation.uid,
      ),
    ).toEqual(["1000006676"]);
  });

  it("lists each fact once, the busiest relation first, the first ones of each", () => {
    const facts = [
      row("1", [MARC, "x"], ["5", "a"], ["2", "y"]),
      row("1", [MARC, "x"], ["5", "a"], ["2", "y"]), // the same fact twice
      ...Array.from({ length: OTHER_FACTS_SHOWN + 2 }, (_, i) =>
        row(`${100 + i}`, [MARC, "x"], ["6", "b"], [`${200 + i}`, `t${i}`]),
      ),
    ];

    const other = otherRelations(MARC, facts);

    expect(other.map((g) => [g.relation.uid, g.total, g.facts.length])).toEqual(
      [
        ["6", OTHER_FACTS_SHOWN + 2, OTHER_FACTS_SHOWN],
        ["5", 1, 1],
      ],
    );
  });

  it("ignores facts that don't touch the entity", () => {
    expect(
      otherRelations(MARC, [row("1", ["1", "a"], ["5", "r"], ["2", "b"])]),
    ).toEqual([]);
  });
});
