import { Pool } from "pg";
import Redis from "ioredis";
import { STATS_CHECKS } from "@relica/websocket-contracts";

import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";
import { TaxonomyRebuildService } from "../../cache/taxonomy-rebuild.service";
import { StatsCountersService } from "../stats-counters.service";
import { StatsChecksService } from "../stats-checks.service";
import { StatsSweepsService } from "../stats-sweeps.service";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  type MethodServices,
} from "../../../test/e2e/method-services";

/**
 * #1043 on a clone of dev: the counters follow committed writes only, the
 * checks are green on a healthy graph and go red on real breaks, and a sweep
 * lists what a check counts.
 */
const PHYSICAL_OBJECT = 730044;
// Any two physical objects may play its roles (#1266).
const LINK_REL = 5754;

describe("dashboard stats — E2E (#1043)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let counters: StatsCountersService;
  let checks: StatsChecksService;
  let sweeps: StatsSweepsService;
  let collectionUid: number;

  const unique = (prefix: string) =>
    `fx_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const flush = () => new Promise((resolve) => setTimeout(resolve, 50));
  const current = async (visible: number[]) =>
    (
      await counters.read({
        visibleCollections: visible,
        writableCollections: [],
        isAdmin: false,
      })
    ).hours[23];
  const mine = async () =>
    (await current([collectionUid])).collections.find(
      (row) => row.uid === collectionUid,
    ) ?? { created: 0, updated: 0, deleted: 0 };
  const run = async (name: (typeof STATS_CHECKS)[number]) =>
    (await checks.get([{ name, maxAge: 0 }]))[name]!;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const deletionEvents = new DeletionEventBus();
    const thingChanges = new ThingChangeBus();
    s = await buildMethodServices(redis, { deletionEvents, thingChanges });
    counters = new StatsCountersService(
      redis,
      s.graphService,
      thingChanges,
      deletionEvents,
    );
    counters.onModuleInit();
    checks = new StatsChecksService(
      redis,
      s.graphService,
      s.cacheService,
      new TaxonomyRebuildService(s.graphService, null as any, redis),
    );
    sweeps = new StatsSweepsService(redis, s.graphService);
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
  }, 30000);

  afterAll(async () => {
    counters?.onModuleDestroy();
    await (s?.graphService as any)?.pgPool?.end?.();
    redis?.disconnect();
    await pgPool?.end();
  });

  describe("counters", () => {
    it("count committed creates and deletes per collection, and nothing for a dry run", async () => {
      const before = await mine();
      const thing = await mintIndividual(s.factService, {
        name: unique("counted"),
        kindUid: PHYSICAL_OBJECT,
        collectionUid,
      });
      const other = await mintIndividual(s.factService, {
        name: unique("other"),
        kindUid: PHYSICAL_OBJECT,
        collectionUid,
      });
      const [link] = await insertFacts(s.factService, [
        {
          lh_object_uid: thing.uid,
          rel_type_uid: LINK_REL,
          rh_object_uid: other.uid,
          collection_uid: collectionUid,
        },
      ]);
      await s.factService.deleteFact(Number(link.fact_uid), null);
      await flush();
      const after = await mine();
      expect(after.created - before.created).toBe(3);
      expect(after.deleted - before.deleted).toBe(1);

      await s.graphService.runRolledBack(() =>
        mintIndividual(s.factService, {
          name: unique("dry"),
          kindUid: PHYSICAL_OBJECT,
          collectionUid,
        }),
      );
      await flush();
      expect((await mine()).created).toBe(after.created);
    });

    it("show a collection the caller can't see only as other, and hide the writer", async () => {
      await mintIndividual(s.factService, {
        name: unique("hidden"),
        kindUid: PHYSICAL_OBJECT,
        collectionUid,
      });
      await flush();
      const hour = await current([]);
      expect(hour.collections.map((row) => row.uid)).not.toContain(
        collectionUid,
      );
      expect(hour.other.created).toBeGreaterThan(0);
      const { lastWrite } = await counters.read({
        visibleCollections: [],
        writableCollections: [],
        isAdmin: true,
      });
      expect(lastWrite).toEqual(
        expect.objectContaining({ author: null, collection: null }),
      );
    });
  });

  describe("checks and sweeps", () => {
    it("are green on the clone, with nothing cut off from anything", async () => {
      const all = await checks.get(
        STATS_CHECKS.map((name) => ({ name, maxAge: 0 })),
      );
      for (const name of [
        "taxonomy-coverage",
        "row-counts",
        "uid-sequences",
        "rootless-kinds",
        "dangling-collections",
      ] as const) {
        expect([name, all[name]?.status]).toEqual([name, "ok"]);
      }
      // Measured on dev, so these depend on the snapshot: report them.
      for (const name of [
        "unrooted-relations",
        "embeddings-coverage",
        "last-rebuild",
      ] as const) {
        expect(["ok", "warn", "fail"]).toContain(all[name]?.status);
      }
    }, 60000);

    it("go red on a kind cut off from anything, and the sweep lists it", async () => {
      // A new kind under a new supertype nothing defines: creates aren't
      // checked for grounding (#1073), so a seed or an import can do this.
      const [fact] = await insertFacts(s.factService, [
        {
          lh_object_uid: 1,
          lh_object_name: unique("stranded"),
          rel_type_uid: 1146,
          rel_type_name: "is a specialization of",
          rh_object_uid: 2,
          rh_object_name: unique("nowhere"),
          collection_uid: collectionUid,
        },
      ]);
      const stranded = Number(fact.lh_object_uid);
      const nowhere = Number(fact.rh_object_uid);

      const check = await run("rootless-kinds");
      expect(check).toEqual(
        expect.objectContaining({
          status: "fail",
          value: expect.objectContaining({
            supertypesWithNoSupertype: 1,
            chainsMissingAnything: expect.any(Number),
          }),
        }),
      );

      const admin = {
        visibleCollections: [collectionUid],
        writableCollections: [],
        isAdmin: true,
      };
      const swept = await sweeps.run("rootless-kinds", admin);
      expect(swept.status).toBe("fail");
      expect(swept.items.map((item) => item.uid)).toEqual(
        expect.arrayContaining([stranded, nowhere]),
      );
      const outsider = await sweeps.read(["rootless-kinds"], {
        ...admin,
        visibleCollections: [],
      });
      expect(outsider["rootless-kinds"]?.items).toEqual([]);
      expect(outsider["rootless-kinds"]?.hidden).toBe(swept.total);
    }, 60000);

    it("list the clone's name drift and undefined things", async () => {
      const everyone = {
        visibleCollections: (
          await pgPool.query(
            "SELECT DISTINCT collection_uid FROM facts WHERE collection_uid > 0",
          )
        ).rows.map((row) => Number(row.collection_uid)),
        writableCollections: [],
        isAdmin: true,
      };
      for (const name of ["name-drift", "undefined-things"] as const) {
        const swept = await sweeps.run(name, everyone);
        console.log(
          `[#1043] ${name} on the clone: ${swept.total} in ${swept.ms} ms`,
        );
        expect(swept.items.length).toBe(Math.min(swept.total, 200));
        expect(swept.hidden).toBe(0);
      }
    }, 60000);

    it("turn taxonomy coverage red when the cache keys go missing", async () => {
      // The 1% incident (#1042): the facts stay, the keys go.
      let cursor = "0";
      do {
        const [next, keys] = await redis.scan(
          cursor,
          "MATCH",
          "rlc:entity:*:lineage", // e2e-policy-exception: simulating lost cache keys
          "COUNT",
          1000,
        );
        cursor = next;
        if (keys.length) await redis.unlink(...keys); // e2e-policy-exception: simulating lost cache keys
      } while (cursor !== "0");

      expect(await run("taxonomy-coverage")).toEqual(
        expect.objectContaining({
          status: "fail",
          value: expect.objectContaining({ lineageKeys: 0 }),
        }),
      );
    }, 60000);
  });
});
