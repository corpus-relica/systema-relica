import { MERGE, mergeHybrid, VectorMatch } from "../merge-hybrid";
import type { HybridMatch } from "../search.service";
import { Uid } from "@relica/types";

const name = (uid: Uid, trgm: number): HybridMatch => ({
  uid,
  name: `name ${uid}`,
  matchedName: `matched ${uid}`,
  matchedVia: "1981",
  score: trgm,
  sources: { trgm },
});

const meaning = (uid: Uid, similarity: number): VectorMatch => ({
  uid,
  name: `own ${uid}`,
  via: "1146",
  similarity,
});

const uids = (hits: HybridMatch[]) => hits.map((h) => h.uid);

// #965: names first, then meaning matches (decision in ctx 965-hybrid-read-path).
describe("mergeHybrid (#965)", () => {
  it("keeps the name order when meaning search found nothing", () => {
    const names = [name("1", 1), name("2", 0.6), name("3", 0.5)];
    expect(uids(mergeHybrid(names, [], 10))).toEqual(["1", "2", "3"]);
  });

  it("orders meaning matches by similarity when no name matched", () => {
    const hits = mergeHybrid([], [meaning("7", 0.56), meaning("8", 0.44)], 10);
    expect(uids(hits)).toEqual(["7", "8"]);
    expect(hits[0]).toMatchObject({
      name: "own 7",
      matchedName: "own 7",
      matchedVia: "1146",
      sources: { vector: 0.56 },
    });
  });

  it("puts strong names first, then one agreeing weak name, five meaning matches, the weak names, the rest", () => {
    const names = [
      name("1", 1), // the exact name
      name("2", 0.9),
      name("3", 0.6), // weak, the meaning side agrees
      name("4", 0.55), // weak, agrees too
      name("5", 0.52), // weak, names only
    ];
    const meanings = [
      meaning("3", 0.5),
      ...["10", "11", "12", "13", "14", "15", "16"].map((uid, i) =>
        meaning(uid, 0.6 - i / 100),
      ),
      meaning("4", 0.4),
    ];
    expect(uids(mergeHybrid(names, meanings, 100))).toEqual([
      "1",
      "2",
      "3",
      "10",
      "11",
      "12",
      "13",
      "14",
      "4",
      "5",
      "15",
      "16",
    ]);
  });

  it("lists a thing found both ways once, with both scores", () => {
    const hits = mergeHybrid([name("1", 1)], [meaning("1", 0.7)], 10);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      name: "name 1",
      matchedName: "matched 1",
      sources: { trgm: 1, vector: 0.7 },
    });
  });

  it("cuts to the limit after ordering, and scores only the order", () => {
    const hits = mergeHybrid(
      [name("1", 1), name("2", 0.5)],
      [meaning("9", 0.4)],
      2,
    );
    expect(uids(hits)).toEqual(["1", "9"]);
    expect(hits.map((h) => h.score)).toEqual([1, 0.5]);
  });

  it("takes its rules from the bake-off", () => {
    expect(MERGE).toEqual({ strong: 0.8, agreeing: 1, meaningFirst: 5 });
  });
});
