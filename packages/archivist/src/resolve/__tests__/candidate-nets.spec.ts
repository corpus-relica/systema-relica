import { CandidatePool } from "../candidate-pool";
import { findCandidates, neighbours, kindsOf } from "../candidate-nets";
import { close, similarity } from "../closeness";
import { memoised } from "../reads";
import { fakeReads, hitOf, twoTrinitys } from "./fake-reads";

// #1309: resolve's candidate nets (resolve lab L2/L3).
describe("closeness", () => {
  it("finds near-equal names, containment and a shared word", () => {
    expect(close("Agent Snith", "Agent Smith")).toBe(true);
    expect(close("Smith", "Agent Smith")).toBe(true);
    expect(close("the tall employee", "Tall Employee")).toBe(true);
    expect(close("Trinity", "Morpheus")).toBe(false);
    // "the" is no shared word
    expect(close("the tall employee", "the Blue Note club")).toBe(false);
    expect(similarity("abc", "abc")).toBe(1);
  });
});

describe("CandidatePool", () => {
  it("ranks name hits first, then what only other nets found, by how many found it", () => {
    const pool = new CandidatePool();
    pool.add("description", [hitOf(twoTrinitys, "7"), hitOf(twoTrinitys, "1")]);
    pool.add(
      "name",
      [hitOf(twoTrinitys, "2"), hitOf(twoTrinitys, "1")],
      "used",
    );
    pool.add("neighbour", [hitOf(twoTrinitys, "1"), hitOf(twoTrinitys, "3")]);
    pool.add("cross", [hitOf(twoTrinitys, "3")]);
    // #1310: among name hits, those more nets also found come first, so a
    // name with many hits doesn't cut the one the context points at.
    expect(pool.ranked(10).map((c) => c.uid)).toEqual(["1", "2", "3", "7"]);
    expect(pool.nets("1").sort()).toEqual(["description", "name", "neighbour"]);
    expect(pool.ranked(2).map((c) => c.uid)).toEqual(["1", "2"]);
  });

  it("says unavailable if any of the mention's searches was", () => {
    const pool = new CandidatePool();
    pool.add("name", [], "used");
    pool.add("description", [], "unavailable");
    expect(pool.retrieval()).toEqual({ vectors: "unavailable" });
  });
});

describe("neighbours", () => {
  it("walks a second step through an occurrence or a place, never through a kind", async () => {
    const reads = fakeReads({ ...twoTrinitys, cones: { 4767: ["5644"] } });
    const kinds = await kindsOf(reads);
    const n = await neighbours(reads, kinds, "3");
    expect([...n.keys()].sort()).toEqual(["1", "4", "6", "7"]);
    // Trinity the nurse shares a kind (woman) with Trinity, not a neighbourhood
    expect([...(await neighbours(reads, kinds, "1")).keys()]).not.toContain(
      "2",
    );
  });
});

describe("findCandidates", () => {
  const trinity = {
    mention: "Trinity",
    want: "individual" as const,
    under: "990010",
    context: {
      description: "a hacker in black leather who works with Morpheus",
      related: [{ name: "Morpheus" }],
    },
  };

  it("finds both Trinitys by name, and the right one also by description and neighbours", async () => {
    const reads = memoised(
      fakeReads({ ...twoTrinitys, cones: { 4767: ["5644"] } }),
    );
    const [r] = await findCandidates(reads, [trinity]);
    // The right one first: more nets found it (#1310).
    expect(r.candidates.map((c) => c.uid).slice(0, 2)).toEqual(["1", "2"]);
    expect(r.pool.nets("1").sort()).toEqual([
      "description",
      "name",
      "neighbour",
    ]);
    expect(r.pool.nets("2")).toEqual(["name"]);
  });

  it("searches each variant with the want/under filter", async () => {
    const reads = fakeReads(twoTrinitys);
    const seen: unknown[] = [];
    const search = reads.search.bind(reads);
    reads.search = async (input) => {
      seen.push(input);
      return search(input);
    };
    await findCandidates(reads, [
      { mention: "the Trinity.", want: "individual", under: "990010" },
    ]);
    expect(seen).toContainEqual({
      query: "the Trinity.",
      limit: 10,
      filter: { type: "individuals-of", uid: "990010" },
    });
    expect(seen).toContainEqual({
      query: "Trinity",
      limit: 10,
      filter: { type: "individuals-of", uid: "990010" },
      vectors: false,
    });
  });

  it("counts only the searches that asked for meaning towards the mention's retrieval", async () => {
    const base = fakeReads(twoTrinitys);
    base.search = async (input) => ({
      hits: [],
      // a names-only search never ran meaning search; one that did, here, ran it
      retrieval: { vectors: input.vectors === false ? "unavailable" : "used" },
    });
    const [r] = await findCandidates(base, [
      { mention: "the Trinity.", want: "individual" },
    ]);
    expect(r.pool.retrieval()).toEqual({ vectors: "used" });
  });

  it("feeds a batch's mentions each other's neighbours", async () => {
    const reads = memoised(
      fakeReads({
        ...twoTrinitys,
        cones: { 4767: ["5644"] },
        search: (i) =>
          /morpheus/i.test(i.query) ? [{ uid: "3", trgm: 1 }] : [],
      }),
    );
    const [, trinityR] = await findCandidates(reads, [
      { mention: "Morpheus", want: "individual" },
      { mention: "Trinity", want: "individual" },
    ]);
    // Name search finds no Trinity here; Morpheus's neighbourhood does
    expect(trinityR.candidates.map((c) => c.uid)).toEqual(["1"]);
    expect(trinityR.pool.nets("1")).toEqual(["cross"]);
  });

  it("reads a shared thing once per call", async () => {
    const base = fakeReads({ ...twoTrinitys, cones: { 4767: ["5644"] } });
    await findCandidates(memoised(base), [
      trinity,
      { ...trinity, mention: "Trinity " },
    ]);
    const facts3 = base.calls.filter((c) => c === "facts:3").length;
    expect(facts3).toBe(1);
  });
});
