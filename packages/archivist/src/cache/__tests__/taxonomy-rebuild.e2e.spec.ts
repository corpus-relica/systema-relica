import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { FactService } from "../../fact/fact.service";
import { CacheService, lineageKey, subtypesKey } from "../cache.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { UIDService } from "../../uid/uid.service";
import { TaxonomyRebuildService } from "../taxonomy-rebuild.service";
import { TaxonomyHandlers } from "../../websocket/handlers/taxonomy.handlers";
import { checkTaxonomyInvariant } from "../taxonomy-invariant";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintKind,
} from "../../../test/e2e/harness";
import { Uid } from "@relica/types";

/**
 * #1047: the admin paths that bypass write-path maintenance.
 * - taxonomy:reconcile after a surgical psql patch;
 * - taxonomy:rebuild, the bootstrap build: it fails loudly, removes residue
 *   nothing implies, and produces the same keys as write-path maintenance.
 *
 * The rebuild covers the whole clone (the dev taxonomy, ~33k entities).
 */
const PHYSICAL_OBJECT = "730044";
const SPECIALIZATION = "1146";

describe("taxonomy cache administration — E2E (#1047)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let linearization: LinearizationService;
  let cache: CacheService;
  let factService: FactService;
  let rebuild: TaxonomyRebuildService;
  let handlers: TaxonomyHandlers;

  const uniqueName = (prefix: string) =>
    `${prefix}_taxadmin_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const kind = async (prefix: string, parentUid: Uid) =>
    (
      await mintKind(factService, {
        name: uniqueName(prefix),
        parentUid,
        relTypeUid: SPECIALIZATION,
      })
    ).uid;

  /** The caches for `uids` as Redis holds them. */
  const snapshot = async (uids: Uid[]) =>
    Promise.all(
      uids.map(async (uid) => ({
        uid,
        lineage: await redis.lrange(lineageKey(uid), 0, -1),
        subtypes: (await redis.smembers(subtypesKey(uid))).sort(),
      })),
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();

    graphService = new GraphServicePg(new ConfigService());
    linearization = new LinearizationService(graphService, null as any);
    cache = new CacheService(redis, linearization);
    const gellishBaseService = new GellishBaseService(graphService, cache);
    (linearization as any).gellishBaseService = gellishBaseService;

    const uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    factService = new FactService(
      graphService,
      gellishBaseService,
      cache,
      { deleteEntity: jest.fn() } as any,
      uidService,
      { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
      { executeQuery: jest.fn() } as any,
    );
    rebuild = new TaxonomyRebuildService(graphService, linearization, redis);
    handlers = new TaxonomyHandlers(cache, rebuild);
  }, 15000);

  afterAll(async () => {
    await (graphService as any)?.pgPool?.end?.();
    redis?.disconnect();
    await pgPool?.end();
  });

  afterEach(() => jest.restoreAllMocks());

  describe("taxonomy:reconcile", () => {
    it("brings the caches in line after a raw psql change", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const [{ uid: patched }] = (
        await pgPool.query("SELECT nextval('entity_uid_seq') AS uid")
      ).rows.map((row) => ({ uid: row.uid }));
      await pgPool.query(
        // e2e-policy-exception: a surgical psql patch is the scenario under test
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name)
         VALUES (nextval('fact_uid_seq')::text, $1, $2, '1146', 'is a specialization of', $3, '')`,
        [patched, uniqueName("Patched"), a],
      );
      expect(await cache.lineageOf(patched)).toEqual([]);

      const summary = await handlers.handleReconcile({ uids: [patched] });

      expect(summary).toEqual({
        entities: 1,
        c3Errors: [],
        c3Fallbacks: [],
        failed: [],
      });
      expect((await cache.lineageOf(patched)).slice(0, 3)).toEqual([
        patched,
        a,
        root,
      ]);
      expect(
        await checkTaxonomyInvariant([root], cache, linearization),
      ).toEqual([]);
    });

    it("rejects a payload without UIDs", async () => {
      await expect(handlers.handleReconcile({ uids: [] })).rejects.toThrow(
        "needs { uids",
      );
      await expect(handlers.handleReconcile({})).rejects.toThrow(
        "needs { uids",
      );
    });
  });

  describe("taxonomy:rebuild", () => {
    const STALE = "999999991";
    /** [UID, written text, kind]: 98765.3 and 98765.30 are different
     *  numbers (#28). No library holds them (#22: Gellish 2020 has 3.4,
     *  3.40, -5 and 12000, so a write of those is a duplicate). */
    const NUMBERS: [Uid, string, Uid][] = [
      ["#987653E-1", "98765.3", "928233"],
      ["#9876530E-2", "98765.30", "928234"],
      ["#-98765", "-98765", "920005"],
      ["#987650", "987650", "920245"],
    ];

    const lineageKeyCount = async (): Promise<number> => {
      let cursor = "0";
      let count = 0;
      do {
        const [next, keys] = await redis.scan(
          cursor,
          "MATCH",
          "rlc:entity:*:lineage",
          "COUNT",
          5000,
        );
        cursor = next;
        count += keys.length;
      } while (cursor !== "0");
      return count;
    };

    it("fails loudly on a query error and leaves Redis alone", async () => {
      await redis.rpush(lineageKey(STALE), STALE); // e2e-policy-exception: residue the rebuild must keep on failure
      jest
        .spyOn(graphService, "execQuery")
        .mockRejectedValueOnce(new Error("database went away"));

      expect(rebuild.start().status).toBe("running");
      const status = await rebuild.finished();

      expect(status.status).toBe("error");
      expect(status.error).toBe("database went away");
      expect(await redis.exists(lineageKey(STALE))).toBe(1);
      // #1043: the outcome outlives the process.
      const later = new TaxonomyRebuildService(
        graphService,
        linearization,
        redis,
      );
      expect(await later.lastRebuild()).toEqual(
        expect.objectContaining({
          status: "error",
          error: "database went away",
          finishedAt: status.finishedAt,
        }),
      );
    });

    it("rebuilds everything: residue goes, write-path state stays (# numbers included), C3 failures are reported", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const b = await kind("B", root);
      const diamond = await kind("Diamond", a);
      await factService.relateByTriple(
        diamond,
        SPECIALIZATION,
        b,
        undefined,
        null,
      );
      const leaf = await kind("Leaf", diamond);
      // A specialization cycle has no C3 lineage.
      const cycleA = await kind("CycleA", root);
      const cycleB = await kind("CycleB", cycleA);
      await factService.relateByTriple(
        cycleA,
        SPECIALIZATION,
        cycleB,
        undefined,
        null,
      );
      // #46: two parents that state their shared supertypes in opposite
      // orders (same depth, so the defining fact UID decides): C3 has no
      // order for a kind under both, and it gets the fallback lineage.
      const p = await kind("P", root);
      const q = await kind("Q", root);
      const x = await kind("X", p);
      await factService.relateByTriple(x, SPECIALIZATION, q, undefined, null);
      const y = await kind("Y", q);
      await factService.relateByTriple(y, SPECIALIZATION, p, undefined, null);
      const conflict = await kind("Conflict", x);
      await factService.relateByTriple(
        conflict,
        SPECIALIZATION,
        y,
        undefined,
        null,
      );

      // #30: numbers, whose UIDs are their written values. The spike's
      // rebuild read UIDs as numbers, pruned every key it couldn't read and
      // still answered "complete".
      await insertFacts(
        factService,
        NUMBERS.map(([uid, name, kindUid]) => ({
          lh_object_uid: uid,
          lh_object_name: name,
          rel_type_uid: "1726",
          rel_type_name: "is a qualification of",
          rh_object_uid: kindUid,
        })),
      );
      const numbers = NUMBERS.map(([uid]) => uid);

      const minted = [
        root,
        a,
        b,
        diamond,
        leaf,
        p,
        q,
        x,
        y,
        conflict,
        ...numbers,
      ];
      const writePathState = await snapshot(minted);
      for (const [uid, , kindUid] of NUMBERS) {
        const { lineage } = writePathState.find((state) => state.uid === uid)!;
        expect(lineage.slice(0, 2)).toEqual([uid, kindUid]);
      }
      const conflictLineage = writePathState.find(
        (state) => state.uid === conflict,
      )!.lineage;
      expect(conflictLineage.slice(0, 6)).toEqual([conflict, x, y, p, q, root]);
      expect(conflictLineage).toContain(PHYSICAL_OBJECT);
      const lineagesBefore = await lineageKeyCount();

      // Residue the rebuild must remove.
      await redis.rpush(lineageKey(STALE), STALE); // e2e-policy-exception: planted stale lineage key
      await redis.sadd(subtypesKey(a), String(a)); // e2e-policy-exception: planted self-member
      await redis.sadd(subtypesKey(b), STALE); // e2e-policy-exception: planted extra member
      await redis.sadd(subtypesKey(STALE), String(a)); // e2e-policy-exception: planted stale subtypes key

      const started = Date.now();
      rebuild.start();
      const status = await rebuild.finished();
      console.log(
        `[#1047] rebuild of the clone: ${Date.now() - started} ms, ` +
          `${status.lineageKeys} lineages, ${status.subtypesKeys} subtypes sets, ` +
          `${status.staleKeysRemoved} stale keys removed, ${status.c3Errors.length} C3 errors, ` +
          `${status.c3Fallbacks.length} ordered without C3`,
      );

      expect(status.status).toBe("complete");
      expect(status.processed).toBe(status.total);
      expect(status.c3Errors).toEqual(expect.arrayContaining([cycleA, cycleB]));
      expect(status.c3Errors).not.toContain(conflict);
      expect(status.c3Fallbacks).toEqual(expect.arrayContaining([conflict]));
      expect(status.staleKeysRemoved).toBeGreaterThanOrEqual(2);
      expect(await rebuild.lastRebuild()).toEqual({
        status: "complete",
        startedAt: status.startedAt,
        finishedAt: status.finishedAt,
        lineageKeys: status.lineageKeys,
        subtypesKeys: status.subtypesKeys,
        c3Errors: status.c3Errors.length,
        c3Fallbacks: status.c3Fallbacks.length,
        error: null,
      });

      expect(await redis.exists(lineageKey(STALE))).toBe(0);
      expect(await redis.exists(subtypesKey(STALE))).toBe(0);
      expect(await redis.exists(lineageKey(cycleA))).toBe(0);
      expect(await snapshot(minted)).toEqual(writePathState);
      // Nothing but the two cycle kinds lost its lineage.
      expect(await lineageKeyCount()).toBeGreaterThanOrEqual(
        lineagesBefore - 2,
      );
      expect(status.lineageKeys).toBe(await lineageKeyCount());
      expect(
        await checkTaxonomyInvariant([root, ...numbers], cache, linearization),
      ).toEqual([]);
    }, 300_000);
  });
});
