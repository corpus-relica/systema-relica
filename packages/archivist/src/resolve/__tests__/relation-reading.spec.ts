import { fitsEnds, readingOf } from "../relation-reading";
import { fakeReads, type FakeGraph } from "./fake-reads";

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
      5530: {
        name: "concerning",
        meta: { nature: "kind", category: "relation" },
      },
    },
    facts: [
      [1190, 1981, "is a part of", 1190],
      [1190, 1986, "has as part", 1190],
      [5138, 1981, "is located in", 5138],
      [5138, 1986, "is the location of", 5138],
      [5530, 1981, "is concerned in", 5530],
      [5530, 1986, "is by definition concerning a", 5530],
    ],
  };
  const reads = fakeReads(graph);
  const name = (uid: number) => graph.things[uid].name;

  it("puts role 1 first for a forward phrase and role 2 first for an inverse one", async () => {
    expect(await readingOf(reads, 1190, name(1190), "is a part of")).toEqual({
      first: "role1",
      phrase: "is a part of",
      via: "1981",
    });
    expect(await readingOf(reads, 1190, name(1190), "has as part")).toEqual({
      first: "role2",
      phrase: "has as part",
      via: "1986",
    });
  });

  it("reads 5138's forward phrase role 2 first (the located thing is role 2)", async () => {
    expect(await readingOf(reads, 5138, name(5138), "is located in")).toEqual({
      first: "role2",
      phrase: "is located in",
      via: "1981",
    });
  });

  it("follows the swapped tags", async () => {
    expect(
      await readingOf(reads, 5530, name(5530), "is by definition concerning a"),
    ).toMatchObject({ first: "role1", via: "1986" });
  });

  it("picks the closest wording when none matches exactly", async () => {
    expect(
      await readingOf(reads, 1190, name(1190), "has as parts"),
    ).toMatchObject({ phrase: "has as part", first: "role2" });
  });
});

describe("fitsEnds", () => {
  const graph: FakeGraph = {
    things: {},
    facts: [],
    roles: {
      5138: {
        role1: { uid: 10, name: "reference location" },
        role2: { uid: 11, name: "located" },
      },
    },
    players: { 10: [303], 11: [1] },
  };
  const reads = fakeReads(graph);

  it("keeps a relation whose roles the ends can play, either way round", async () => {
    expect(
      await fitsEnds(reads, 5138, [
        { name: "Trinity", uid: 1 },
        { name: "room 303", uid: 303 },
      ]),
    ).toBe(true);
    expect(
      await fitsEnds(reads, 5138, [
        { name: "room 303", uid: 303 },
        { name: "Trinity", uid: 1 },
      ]),
    ).toBe(true);
  });

  it("rules out one whose roles they can't play", async () => {
    expect(
      await fitsEnds(reads, 5138, [
        { name: "Trinity", uid: 1 },
        { name: "Neo", uid: 7 },
      ]),
    ).toBe(false);
  });

  it("never rules out on unknown ends or undeclared roles", async () => {
    expect(
      await fitsEnds(reads, 5138, [
        { name: "Trinity" },
        { name: "room 303", uid: 303 },
      ]),
    ).toBe(true);
    expect(
      await fitsEnds(reads, 1190, [
        { name: "a", uid: 1 },
        { name: "b", uid: 7 },
      ]),
    ).toBe(true);
    expect(await fitsEnds(reads, 5138, undefined)).toBe(true);
  });
});
