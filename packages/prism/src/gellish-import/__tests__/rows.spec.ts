import { classifySeedUidCell } from "../../batch/seed-uid";
import { IMPORT_ISSUE, JULY_2020 } from "../corrections";
import { RowRules, type RowKey } from "../rows";

/**
 * #18: what happens to each row of a release, decided in load order, and
 * the hand decisions for the July 2020 release.
 */

const row = (over: Partial<RowKey> = {}): RowKey => ({
  factUid: "1000001",
  lh: "41000",
  rel: "1146",
  rh: "40000",
  lhName: "door",
  status: "accepted",
  ...over,
});
const at = (file: string, n: number) => ({ file, row: n });

describe("Gellish import rows (#18)", () => {
  it("keeps a whole row with a fact UID not seen before", () => {
    expect(new RowRules().decide(row(), at("a", 4))).toEqual({ fate: "keep" });
  });

  it.each(["ignore", "ignore inherited", " Ignore "])(
    "skips status %j, as the Gellish Communicator does",
    (status) => {
      expect(new RowRules().decide(row({ status }), at("a", 4))).toMatchObject({
        fate: "skip",
        kind: "ignored-status",
      });
    },
  );

  it.each(["accepted", "proposed", "issue", ""])(
    "keeps status %j",
    (status) => {
      expect(new RowRules().decide(row({ status }), at("a", 4)).fate).toBe(
        "keep",
      );
    },
  );

  it("skips a row with no right-hand object, relation or left-hand object, naming what is missing", () => {
    const rules = new RowRules();
    expect(rules.decide(row({ rh: "" }), at("a", 4))).toMatchObject({
      fate: "skip",
      kind: "incomplete",
      reason: expect.stringMatching(/^no right-hand object/),
    });
    expect(rules.decide(row({ rel: "", lh: "" }), at("a", 5))).toMatchObject({
      reason: expect.stringMatching(/^no left-hand object, no relation/),
    });
  });

  it("skips a fact the decisions leave out, with their reason", () => {
    const rules = new RowRules({ "1000001": "a demo company" });
    expect(rules.decide(row(), at("a", 4))).toEqual({
      fate: "skip",
      kind: "by-hand",
      reason: "a demo company",
    });
    expect([...rules.usedSkips]).toEqual(["1000001"]);
  });

  it("moves a row with no fact UID: the loader gives it one", () => {
    expect(
      new RowRules().decide(row({ factUid: "" }), at("a", 4)),
    ).toMatchObject({
      fate: "move",
      kind: "no-fact-uid",
    });
  });

  it("keeps the first row of a fact UID and moves a later, different fact that uses it", () => {
    const rules = new RowRules();
    expect(rules.decide(row(), at("buildings", 10)).fate).toBe("keep");
    expect(
      rules.decide(row({ lh: "45627", rh: "340118" }), at("roles", 7)),
    ).toMatchObject({
      fate: "move",
      kind: "fact-uid-taken",
      reason: expect.stringContaining("buildings row 10"),
    });
  });

  it("skips a later row that states the same fact under the same fact UID", () => {
    const rules = new RowRules();
    rules.decide(row(), at("Formal base", 10));
    expect(
      rules.decide(row({ status: "proposed" }), at("geography", 7)),
    ).toMatchObject({
      fate: "skip",
      kind: "same-fact",
      reason: expect.stringContaining("Formal base row 10"),
    });
  });

  it("tells two names of one thing apart: a thing related to itself is the same fact only with the same name", () => {
    const rules = new RowRules();
    const name = (factUid: string, lhName: string) =>
      row({ factUid, lh: "45681", rel: "1981", rh: "45681", lhName });
    expect(rules.decide(name("1000001", "trap door"), at("a", 4)).fate).toBe(
      "keep",
    );
    expect(rules.decide(name("1000002", "hatch door"), at("a", 5)).fate).toBe(
      "keep",
    );
    expect(rules.repeatedTriples).toHaveLength(0);
    rules.decide(name("1000003", "trap door"), at("a", 6));
    expect(rules.repeatedTriples).toHaveLength(1);
  });

  it("lists a fact stated twice under two fact UIDs, and keeps both", () => {
    const rules = new RowRules();
    expect(rules.decide(row(), at("a", 4)).fate).toBe("keep");
    expect(rules.decide(row({ factUid: "1000002" }), at("b", 9)).fate).toBe(
      "keep",
    );
    expect(rules.repeatedTriples).toEqual([
      {
        triple: "41000 1146 40000",
        first: { factUid: "1000001", at: at("a", 4) },
        again: { factUid: "1000002", at: at("b", 9) },
      },
    ]);
  });

  describe("the July 2020 decisions", () => {
    it("correct the three number typos to number UIDs and blank fact 1790249's successor", () => {
      expect(
        JULY_2020.cellCorrections.map((c) => [c.factUid, c.from, c.to]),
      ).toEqual([
        ["1927997", "#1.490E-3", "#1490E-3"],
        ["1927998", "#1.740E-3", "#1740E-3"],
        ["1928826", "#225E-4-2", "#225E-2"],
        ["1790249", "1.910.686", ""],
      ]);
      for (const c of JULY_2020.cellCorrections) {
        expect(c.reason.length).toBeGreaterThan(20);
        expect(() => classifySeedUidCell(c.to, 1000)).not.toThrow();
      }
    });

    it("renumber collection 100 to a UID the loader reads as a UID, and define it", () => {
      const to = JULY_2020.collectionRenumbering["100"].uid;
      expect(classifySeedUidCell(to, 1000)).toEqual({ kind: "uid", uid: to });
      const defined = JULY_2020.addedRows.map((r) => r.cells["2"]);
      expect(defined).toEqual(["862232", "862233", to]);
    });

    it("add collection definitions shaped as the release's own: 1225 to 970178, in 970267, proposed by Relica", () => {
      for (const { cells } of JULY_2020.addedRows) {
        expect(cells).toMatchObject({
          "60": "1225",
          "15": "970178",
          "50": "970267",
          "8": "proposed",
          "12": `Relica (#${IMPORT_ISSUE})`,
        });
        expect(cells["101"]).not.toBe("");
        expect(cells["1"]).toBeUndefined(); // the import gives the temp
      }
    });

    it("skip seven facts by hand, each with a reason", () => {
      expect(Object.keys(JULY_2020.skippedFacts).sort()).toEqual([
        "1700178",
        "1700312",
        "1700319",
        "1700322",
        "3706379",
        "3706380",
        "3706381",
      ]);
    });
  });
});
