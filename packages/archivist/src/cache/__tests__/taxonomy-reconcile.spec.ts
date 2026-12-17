import { linearize } from "c3-linearization";
import { CacheService, lineageKey, subtypesKey } from "../cache.service";
import { checkTaxonomyInvariant } from "../taxonomy-invariant";
import { LineageC3Error } from "../../linearization/linearization.service";
import { fallbackLineage } from "../../linearization/fallback-lineage";
import { runInScope } from "../../graph/transaction-scope";
import { compareUids, Uid } from "@relica/types";

/**
 * #1047: reconcile brings the lineage and subtypes caches in line with the
 * taxonomy in Postgres for the given entities and everything below them.
 * Postgres is a parent map here; Redis is an in-memory fake.
 */
const ROOT = "730000";

class FakeRedis {
  lists = new Map<string, string[]>();
  sets = new Map<string, Set<string>>();

  async lrange(key: string) {
    return [...(this.lists.get(key) ?? [])];
  }
  async smembers(key: string) {
    return [...(this.sets.get(key) ?? [])];
  }
  async sismember(key: string, member: string) {
    return this.sets.get(key)?.has(member) ? 1 : 0;
  }
  multi() {
    const ops: (() => void)[] = [];
    const tx = {
      del: (key: string) => (ops.push(() => this.lists.delete(key)), tx),
      rpush: (key: string, ...values: string[]) => (
        ops.push(() =>
          this.lists.set(key, [...(this.lists.get(key) ?? []), ...values]),
        ),
        tx
      ),
      sadd: (key: string, member: string) => (
        ops.push(() => {
          if (!this.sets.has(key)) this.sets.set(key, new Set());
          this.sets.get(key)!.add(member);
        }),
        tx
      ),
      srem: (key: string, member: string) => (
        ops.push(() => {
          this.sets.get(key)?.delete(member);
          if (this.sets.get(key)?.size === 0) this.sets.delete(key);
        }),
        tx
      ),
      exec: async () => ops.map((op) => (op(), [null, 1])),
    };
    return tx;
  }
  lineage(uid: Uid) {
    return [...(this.lists.get(lineageKey(uid)) ?? [])];
  }
  subtypes(uid: Uid) {
    return [...(this.sets.get(subtypesKey(uid)) ?? [])].sort(compareUids);
  }
}

describe("CacheService.reconcile (#1047)", () => {
  let redis: FakeRedis;
  let parents: Record<Uid, Uid[]>;
  let broken: Set<Uid>;
  let failing: Set<Uid>;
  let cache: CacheService;
  let linearization: {
    calculateLineage: jest.Mock;
    lineageWithOrder: jest.Mock;
  };

  /**
   * C3 over the parents map, or the fallback when C3 finds a conflict, as
   * lineageWithOrder does over Postgres (#46).
   */
  const lineageFor = async (uid: Uid) => {
    if (failing.has(uid)) throw new Error("connection lost");
    if (broken.has(uid)) throw new LineageC3Error(uid, "circular dependency");
    if (!parents[uid]?.length) return { lineage: [], order: "c3" };
    const graph: Record<Uid, Uid[]> = {};
    const visit = (u: Uid) => {
      if (graph[u] || !parents[u]?.length) return;
      graph[u] = parents[u];
      parents[u].forEach(visit);
    };
    visit(uid);
    try {
      return { lineage: linearize(graph)[uid], order: "c3" };
    } catch {
      return { lineage: fallbackLineage(uid, graph), order: "fallback" };
    }
  };

  const invariant = (uids: Uid[]) =>
    checkTaxonomyInvariant(uids, cache, linearization as any);

  beforeEach(() => {
    redis = new FakeRedis();
    parents = {};
    broken = new Set();
    failing = new Set();
    linearization = {
      lineageWithOrder: jest.fn(lineageFor),
      calculateLineage: jest.fn(
        async (uid: Uid) => (await lineageFor(uid)).lineage,
      ),
    };
    cache = new CacheService(redis as any, linearization as any);
  });

  /** Postgres state change followed by the reconcile a write path runs. */
  const setParents = async (uid: Uid, list: Uid[]) => {
    parents[uid] = list;
    return cache.reconcile([uid]);
  };

  it("adds a new kind under its parent and every ancestor", async () => {
    await setParents("1", [ROOT]);
    await setParents("2", ["1"]);

    expect(redis.lineage("2")).toEqual(["2", "1", ROOT]);
    expect(redis.subtypes("1")).toEqual(["2"]);
    expect(redis.subtypes(ROOT)).toEqual(["1", "2"]);
    expect(redis.lineage(ROOT)).toEqual([]);
    expect(await invariant([ROOT])).toEqual([]);
  });

  it("adds a second parent in C3 order", async () => {
    await setParents("1", [ROOT]);
    await setParents("3", [ROOT]);
    await setParents("2", ["1"]);
    await setParents("2", ["1", "3"]);

    expect(redis.lineage("2")).toEqual(["2", "1", "3", ROOT]);
    expect(redis.subtypes("3")).toEqual(["2"]);
    expect(await invariant([ROOT])).toEqual([]);
  });

  it("handles a diamond", async () => {
    await setParents("1", [ROOT]);
    await setParents("2", ["1"]);
    await setParents("3", ["1"]);
    await setParents("4", ["2", "3"]);

    expect(redis.lineage("4")).toEqual(["4", "2", "3", "1", ROOT]);
    expect(redis.subtypes("1")).toEqual(["2", "3", "4"]);
    expect(await invariant([ROOT])).toEqual([]);
  });

  it("moves a kind and its descendants when it is reparented", async () => {
    await setParents("1", [ROOT]);
    await setParents("3", [ROOT]);
    await setParents("2", ["1"]);
    await setParents("5", ["2"]);

    await setParents("2", ["3"]);

    expect(redis.lineage("2")).toEqual(["2", "3", ROOT]);
    expect(redis.lineage("5")).toEqual(["5", "2", "3", ROOT]);
    expect(redis.subtypes("1")).toEqual([]);
    expect(redis.subtypes("3")).toEqual(["2", "5"]);
    expect(await invariant([ROOT, "1"])).toEqual([]);
  });

  it("removes one of two parents", async () => {
    await setParents("1", [ROOT]);
    await setParents("3", [ROOT]);
    await setParents("2", ["1", "3"]);

    await setParents("2", ["1"]);

    expect(redis.lineage("2")).toEqual(["2", "1", ROOT]);
    expect(redis.subtypes("3")).toEqual([]);
    expect(await invariant([ROOT, "3"])).toEqual([]);
  });

  it("drops an entity off the spine when its last parent goes, keeping its own subtypes", async () => {
    await setParents("1", [ROOT]);
    await setParents("2", ["1"]);

    await setParents("1", []);

    expect(redis.lineage("1")).toEqual([]);
    expect(redis.lineage("2")).toEqual(["2", "1"]);
    expect(redis.subtypes("1")).toEqual(["2"]);
    expect(redis.subtypes(ROOT)).toEqual([]);
    expect(await invariant([ROOT, "1"])).toEqual([]);
  });

  it("removes the entity from its own subtypes set when it rewrites its lineage", async () => {
    await setParents("1", [ROOT]);
    await setParents("3", [ROOT]);
    redis.sets.set(subtypesKey("1"), new Set(["1"])); // old residue

    await setParents("1", ["3"]);

    expect(redis.subtypes("1")).toEqual([]);
    expect(await invariant([ROOT])).toEqual([]);
  });

  it("writes nothing and leaves the subtree alone when the lineage is unchanged", async () => {
    await setParents("1", [ROOT]);
    await setParents("2", ["1"]);
    await setParents("3", ["2"]);
    linearization.lineageWithOrder.mockClear();
    const multi = jest.spyOn(redis, "multi");

    const summary = await cache.reconcile(["1"]); // e.g. a second, redundant parent fact

    expect(summary.entities).toBe(1);
    expect(linearization.lineageWithOrder).toHaveBeenCalledTimes(1);
    expect(multi).not.toHaveBeenCalled();
  });

  it("recomputes the subtree only below an entity whose lineage changed", async () => {
    await setParents("1", [ROOT]);
    await setParents("4", [ROOT]);
    await setParents("2", ["1"]);
    await setParents("3", ["2"]);
    linearization.lineageWithOrder.mockClear();

    parents["2"] = ["4"];
    const summary = await cache.reconcile(["1", "2"]);

    expect(summary.entities).toBe(3); // 1 (unchanged), 2 (moved), 3 (below 2)
    expect(redis.lineage("3")).toEqual(["3", "2", "4", ROOT]);
    expect(await invariant([ROOT])).toEqual([]);
  });

  it("drops the lineage of an entity with no C3 lineage and carries on", async () => {
    await setParents("1", [ROOT]);
    await setParents("2", [ROOT]);
    broken.add("1");

    const summary = await cache.reconcile(["1", "2"]);

    expect(summary.c3Errors).toEqual(["1"]);
    expect(redis.lineage("1")).toEqual([]);
    expect(redis.subtypes(ROOT)).toEqual(["2"]);
    expect(redis.lineage("2")).toEqual(["2", ROOT]);
  });

  it("gives a kind C3 can't order the fallback lineage and reports it (#46)", async () => {
    await setParents("1", [ROOT]);
    await setParents("2", ["1"]);
    await setParents("3", ["1"]);
    await setParents("4", ["2", "3"]);
    await setParents("5", ["3", "2"]);

    const summary = await setParents("6", ["4", "5"]);

    expect(summary.c3Fallbacks).toEqual(["6"]);
    expect(summary.c3Errors).toEqual([]);
    expect(redis.lineage("6")).toEqual(["6", "4", "5", "2", "3", "1", ROOT]);
    expect(redis.subtypes("2")).toEqual(["4", "5", "6"]);
    expect(await invariant([ROOT])).toEqual([]);
  });

  it("leaves an entity untouched when its lineage cannot be computed, without throwing", async () => {
    await setParents("1", [ROOT]);
    failing.add("1");
    parents["1"] = [];

    const summary = await cache.reconcile(["1"]);

    expect(summary.failed).toEqual(["1"]);
    expect(redis.lineage("1")).toEqual(["1", ROOT]);
    expect(redis.subtypes(ROOT)).toEqual(["1"]);
  });

  it("accepts string UIDs and ignores duplicates and non-UIDs", async () => {
    parents["1"] = [ROOT];

    const summary = await cache.reconcile(["1", 1, "x", 0, -5] as any);

    expect(summary.entities).toBe(1);
    expect(redis.lineage("1")).toEqual(["1", ROOT]);
  });

  describe("inside a rolled-back scope (dry-run overlay)", () => {
    const inScope = <T>(fn: () => Promise<T>) =>
      runInScope({ query: jest.fn() } as any, fn).result;

    it("writes nothing to Redis, but the scope reads its own changes", async () => {
      await setParents("1", [ROOT]);
      await setParents("2", ["1"]);
      parents["3"] = ["1"];
      parents["2"] = [ROOT]; // reparent inside the dry run

      const seen = await inScope(async () => {
        await cache.reconcile(["3", "2"]);
        return {
          lineage3: await cache.lineageOf("3"),
          lineage2: await cache.lineageOf("2"),
          under1: (await cache.allDescendantsOf("1")).sort(compareUids),
          underRoot: (await cache.allDescendantsOf(ROOT)).sort(compareUids),
          has: await cache.hasSubtype("1", "2"),
          violations: await invariant([ROOT]),
        };
      });

      expect(seen).toEqual({
        lineage3: ["3", "1", ROOT],
        lineage2: ["2", ROOT],
        under1: ["3"],
        underRoot: ["1", "2", "3"],
        has: false,
        violations: [],
      });
      expect(redis.lineage("3")).toEqual([]);
      expect(redis.lineage("2")).toEqual(["2", "1", ROOT]);
      expect(redis.subtypes("1")).toEqual(["2"]);
    });

    it("keeps the changes of each scope to that scope", async () => {
      await setParents("1", [ROOT]);
      parents["2"] = ["1"];

      await inScope(() => cache.reconcile(["2"]));
      const later = await inScope(async () => cache.lineageOf("2"));

      expect(later).toEqual([]);
      expect(await cache.lineageOf("2")).toEqual([]);
    });
  });

  it("reports what the invariant checker catches", async () => {
    await setParents("1", [ROOT]);
    await setParents("2", ["1"]);
    redis.lists.set(lineageKey("2"), ["2", ROOT]); // missing 1
    redis.sets.get(subtypesKey("1"))!.add("9"); // 9 has no lineage

    const rules = (await invariant([ROOT])).map((v) => `${v.uid}:${v.rule}`);

    expect(rules).toEqual(
      expect.arrayContaining([
        "2:lineage-mismatch",
        "1:subtype-without-ancestor",
      ]),
    );
  });
});
