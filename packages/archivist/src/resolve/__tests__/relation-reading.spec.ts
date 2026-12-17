import { fitsEnds, readingOf } from "../relation-reading";
import { fakeReads, type FakeGraph } from "./fake-reads";
import { Uid } from "@relica/types";

// #1309: which reading of a relation a mention used, and which relations its ends fit.
describe("readingOf", () => {
  const graph: FakeGraph = {
    things: {
      1190: {
        name: "assembly relation of a part in a whole individual physical object",
        meta: { nature: "kind", category: "relation" },
      },
      5138: {
        name: "being located in a physical object",
        meta: { nature: "kind", category: "relation" },
      },
      4692: {
        name: "containment of an individual physical object",
        meta: { nature: "kind", category: "relation" },
      },
      5530: {
        name: "concerning",
        meta: { nature: "kind", category: "relation" },
      },
      5287: {
        name: "parentship between father and child",
        meta: { nature: "kind", category: "relation" },
      },
      990125: {
        name: "marriage",
        meta: { nature: "kind", category: "relation" },
      },
    },
    // Gellish 2020's phrases (#17): 6066 base phrases, 1986 inverse phrases.
    facts: [
      ["1190", "6066", "is a part of", "1190"],
      ["1190", "1986", "has as part", "1190"],
      ["1190", "1981", "part-whole relation", "1190"], // a name, no reading
      ["5138", "6066", "is a location that includes", "5138"],
      ["5138", "1986", "is located in", "5138"],
      ["4692", "6066", "is contained by", "4692"],
      ["4692", "1986", "is container of", "4692"],
      ["5530", "6066", "is concerned in", "5530"],
      ["5530", "1986", "is by definition concerning a", "5530"],
      ["5287", "6066", "is a father of", "5287"],
      ["5287", "1986", "has as father", "5287"],
      ["990125", "6066", "is married with", "990125"],
      ["990125", "1986", "is married by", "990125"],
    ],
    cones: { 5138: ["4692"] },
  };
  const reads = fakeReads(graph);
  const name = (uid: Uid) => graph.things[uid].name;

  it("puts role 1 first for a forward phrase and role 2 first for an inverse one", async () => {
    expect(
      await readingOf(reads, "1190", name("1190"), "is a part of"),
    ).toEqual({
      first: "role1",
      phrase: "is a part of",
      via: "6066",
    });
    expect(await readingOf(reads, "1190", name("1190"), "has as part")).toEqual(
      {
        first: "role2",
        phrase: "has as part",
        via: "1986",
      },
    );
  });

  it("reads 5138's inverse phrase role 2 first (the located thing is role 2)", async () => {
    expect(
      await readingOf(reads, "5138", name("5138"), "is located in"),
    ).toEqual({
      first: "role2",
      phrase: "is located in",
      via: "1986",
    });
  });

  it("reads 4692's base phrase role 2 first: it kept 2012's tags (#17)", async () => {
    expect(
      await readingOf(reads, "4692", name("4692"), "is contained by"),
    ).toEqual({
      first: "role2",
      phrase: "is contained by",
      via: "6066",
    });
  });

  it("never reads a relation's other name (1981) as a reading (#17)", async () => {
    expect(
      await readingOf(reads, "1190", name("1190"), "part-whole relation"),
    ).toBeUndefined();
  });

  it("follows the swapped tags", async () => {
    expect(
      await readingOf(
        reads,
        "5530",
        name("5530"),
        "is by definition concerning a",
      ),
    ).toMatchObject({ first: "role1", via: "1986" });
  });

  it("picks the closest wording when none matches exactly", async () => {
    expect(
      await readingOf(reads, "1190", name("1190"), "has as parts"),
    ).toMatchObject({ phrase: "has as part", first: "role2" });
    expect(
      await readingOf(reads, "5287", name("5287"), "is the father of"),
    ).toMatchObject({ phrase: "is a father of", first: "role1" });
  });

  // #1310: "is married to" is nearer "is married by" (role 2) than "is married
  // with" (role 1), but not by enough to say which way round it reads.
  it("gives no reading when neither direction is clearly closer", async () => {
    expect(
      await readingOf(reads, "990125", name("990125"), "is married to"),
    ).toBeUndefined();
    expect(
      await readingOf(reads, "990125", name("990125"), "Is Married  With"),
    ).toMatchObject({ first: "role1", via: "6066" });
  });
});

describe("fitsEnds", () => {
  const graph: FakeGraph = {
    things: {},
    facts: [],
    roles: {
      5138: {
        role1: { uid: "10", name: "reference location" },
        role2: { uid: "11", name: "located" },
      },
    },
    players: { 10: ["303"], 11: ["1"] },
  };
  const reads = fakeReads(graph);

  it("keeps a relation whose roles the ends can play, either way round", async () => {
    expect(
      await fitsEnds(reads, "5138", [
        { name: "Trinity", uid: "1" },
        { name: "room 303", uid: "303" },
      ]),
    ).toBe(true);
    expect(
      await fitsEnds(reads, "5138", [
        { name: "room 303", uid: "303" },
        { name: "Trinity", uid: "1" },
      ]),
    ).toBe(true);
  });

  it("rules out one whose roles they can't play", async () => {
    expect(
      await fitsEnds(reads, "5138", [
        { name: "Trinity", uid: "1" },
        { name: "Neo", uid: "7" },
      ]),
    ).toBe(false);
  });

  it("never rules out on unknown ends or undeclared roles", async () => {
    expect(
      await fitsEnds(reads, "5138", [
        { name: "Trinity" },
        { name: "room 303", uid: "303" },
      ]),
    ).toBe(true);
    expect(
      await fitsEnds(reads, "1190", [
        { name: "a", uid: "1" },
        { name: "b", uid: "7" },
      ]),
    ).toBe(true);
    expect(await fitsEnds(reads, "5138", undefined)).toBe(true);
  });
});
