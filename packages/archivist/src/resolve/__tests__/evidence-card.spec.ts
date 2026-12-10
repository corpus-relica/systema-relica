import { CandidatePool } from "../candidate-pool";
import { kindsOf } from "../candidate-nets";
import { evidenceCard, sentence } from "../evidence-card";
import type { ResolveMention } from "@relica/websocket-contracts";
import { fakeReads, hitOf, twoTrinitys, type FakeGraph } from "./fake-reads";
import { Uid } from "@relica/types";

// #1309: what the judge sees about a candidate (resolve lab L4).
describe("evidenceCard", () => {
  const mention: ResolveMention = {
    mention: "Trinity",
    want: "individual",
    context: { related: [{ name: "Morpheus" }] },
  };
  const graph: FakeGraph = {
    ...twoTrinitys,
    cones: { 4767: ["5644"] },
    chains: { 990013: [["person"], ["organism", "social entity"]] },
  };

  async function cardOf(
    g: FakeGraph,
    uid: Uid,
    m = mention,
    nets: Array<"name" | "description" | "neighbour"> = ["name"],
  ) {
    const reads = fakeReads(g);
    const pool = new CandidatePool();
    for (const net of nets)
      pool.add(net, [
        hitOf(g, uid, net === "name" ? { trgm: 1 } : { vector: 0.7 }),
      ]);
    const [candidate] = pool.ranked(1);
    return evidenceCard(reads, await kindsOf(reads), candidate, m);
  }

  it("puts the facts that touch a related thing first, through a shared place", async () => {
    const card = await cardOf(graph, "1", mention, [
      "name",
      "description",
      "neighbour",
    ]);
    expect(card.facts[0]).toBe(
      "Trinity is located in Nebuchadnezzar (with Morpheus)",
    );
    expect(card.signals).toMatchObject({
      foundBy: ["description", "name", "neighbour"],
      nameCloseness: 1,
      meaningCloseness: 0.7,
      exactName: true,
      linkedToRelated: 2,
    });
    expect(card).toMatchObject({
      names: ["Trinity"],
      nature: "individual",
      definition: "a hacker in Morpheus's crew",
      collection: "resolve lab",
      kinds: ["woman"],
      kindChain: [["woman"], ["person"], ["organism", "social entity"]],
    });
  });

  it("links the other Trinity to nothing the document names", async () => {
    const card = await cardOf(graph, "2");
    expect(card.facts).toEqual(["Trinity is located in ‹St. Mary's hospital›"]);
    expect(card.signals.linkedToRelated).toBe(0);
    expect(card.signals.foundBy).toEqual(["name"]);
  });

  it("keeps names and definitions off the facts list, and quotes long names", () => {
    expect(
      sentence({
        fact_uid: "1",
        lh_object_uid: "6",
        lh_object_name: "the crew talks on the ship",
        rel_type_uid: "5644",
        rel_type_name: "has as participant",
        rh_object_uid: "1",
        rh_object_name: "Trinity",
      }),
    ).toBe("‹the crew talks on the ship› has as participant Trinity");
  });

  describe("a relation", () => {
    const relation = (uid: Uid, name: string): FakeGraph => ({
      things: {
        [uid]: { name, meta: { nature: "kind", category: "relation" } },
      },
      // Gellish 2020 (#17): a 6066 base phrase and a 1986 inverse phrase.
      facts: [
        [uid, "6066", "is the location of", uid],
        [uid, "1986", "is located in", uid],
      ],
      cones: { 5138: ["5139"] },
    });

    it("lists its readings by which end they put first", async () => {
      const card = await cardOf(relation("1190", "assembly relation"), "1190", {
        mention: "x",
        want: "relation" as const,
        context: {},
      });
      expect(card.readings).toEqual({
        role1First: ["assembly relation", "is the location of"],
        role2First: ["is located in"],
      });
      expect(card.roles).toEqual({ role1: null, role2: null });
      expect(card.names.sort()).toEqual([
        "assembly relation",
        "is located in",
        "is the location of",
      ]);
    });

    it("reads 5138 and its subtypes role 2 first", async () => {
      const card = await cardOf(relation("5139", "residing in"), "5139", {
        mention: "x",
        want: "relation" as const,
        context: {},
      });
      expect(card.readings).toEqual({
        role1First: ["is the location of"],
        role2First: ["residing in", "is located in"],
      });
    });
  });
});
