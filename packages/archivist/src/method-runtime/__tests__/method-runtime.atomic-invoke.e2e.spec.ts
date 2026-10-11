import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { TestMethodRegistry } from "./test-method-registry";
import { MethodRuntimeService } from "../method-runtime.service";
import { MethodDefinition } from "../method-runtime.types";
import { MethodInterpreterService } from "../dsl/method-interpreter.service";
import { ResolvedResult } from "../resolution/resolution.types";
import { TypeDetectorService } from "../resolution/type-detector";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { FactService } from "../../fact/fact.service";
import { ConceptService } from "../../concept/concept.service";
import { CacheService } from "../../cache/cache.service";
import { checkTaxonomyInvariant } from "../../cache/taxonomy-invariant";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { UIDService } from "../../uid/uid.service";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";
import { e2ePool, e2eRedis } from "../../../test/e2e/harness";
import { withRealValidation } from "../../../test/e2e/method-services";

/**
 * #1054: a real method invoke writes all or nothing. One transaction holds
 * the whole invoke, nested invoke: steps included; a failure rolls back
 * every write and delete it made, and the taxonomy caches and the deletion
 * and change announcements follow the COMMIT, never a rolled-back run.
 *
 * Real runtime, interpreter, FactService, ConceptService, CacheService and
 * both event buses against the file's clone (`yarn test:e2e`, #1048). Rows
 * are checked from the spec's own pool, a different connection from the
 * invoke's. The test caller owns its collection, as write and delete scope
 * require (#1045, #1102).
 */
describe("MethodRuntimeService.invoke is atomic — E2E (#1054)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let linearization: LinearizationService;
  let runtime: MethodRuntimeService;
  let registry: TestMethodRegistry;
  let deletionEvents: DeletionEventBus;
  let thingChanges: ThingChangeBus;

  const PHYSICAL_OBJECT_UID = 730044;
  // 5754 "relation between physical objects": any two physical objects may
  // play its roles, so the fixtures pass Submit's check (#1266).
  const LINK_REL = 5754;
  let collectionUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_atomic_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const define = (name: string, definition: string) =>
    registry.register({
      name,
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition,
    } as MethodDefinition);

  const invoke = (name: string, params: Record<string, unknown>) =>
    runtime.invoke(
      PHYSICAL_OBJECT_UID,
      name,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  const factExists = async (factUid: number) =>
    (await pgPool.query("SELECT 1 FROM facts WHERE fact_uid = $1", [factUid]))
      .rows.length === 1;

  const factsNamed = async (name: string) =>
    Number(
      (
        await pgPool.query(
          "SELECT count(*) AS n FROM facts WHERE lh_object_name = $1 OR rh_object_name = $1",
          [name],
        )
      ).rows[0].n,
    );

  /** A linked pair a > 5754 > b, written for real. */
  const seedPair = async () => {
    const result: any = await invoke("fx_seed", {
      aName: uniqueName("A"),
      bName: uniqueName("B"),
    });
    const map = result.raw.returnMap;
    return { a: Number(map.a), b: Number(map.b), link: Number(map.link) };
  };

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    collectionUid = Number(collRows.rows[0].collection_uid);

    graphService = new GraphServicePg(new ConfigService());
    linearization = new LinearizationService(graphService, null as any);
    cacheService = new CacheService(redis, linearization);
    const gellishBaseService = new GellishBaseService(
      graphService,
      cacheService,
    );
    (linearization as any).gellishBaseService = gellishBaseService;

    const uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    deletionEvents = new DeletionEventBus();
    thingChanges = new ThingChangeBus();
    const conceptService = new ConceptService(
      graphService,
      cacheService,
      gellishBaseService,
      deletionEvents,
    );
    const factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      conceptService,
      uidService,
      null as any, // validationService: the real one, below
      { executeQuery: jest.fn() } as any,
      deletionEvents,
      thingChanges,
    );
    withRealValidation(factService);

    registry = new TestMethodRegistry();
    runtime = new MethodRuntimeService(
      registry as any,
      new MethodInterpreterService({
        execute: jest.fn().mockResolvedValue({
          facts: [],
          groundingFacts: [],
          vars: [],
          totalCount: 0,
        }),
      } as any),
      factService,
      gellishBaseService,
      cacheService,
      conceptService,
      graphService,
      {
        resolve: async (raw: any): Promise<ResolvedResult> => ({
          type: "passthrough",
          raw,
        }),
      } as any,
      new TypeDetectorService(graphService, cacheService),
    );

    define(
      "fx_seed",
      `let $kindRef = $entityUid.$entityName
let $a = new($aName)
let $b = new($bName)
$a > 1225 > $kindRef
$b > 1225 > $kindRef
let $link = $a > ${LINK_REL} > $b
return:
  a: $a
  b: $b
  link: $link`,
    );
    define("fx_deprecate", "deprecate: $factUid");
    define(
      "fx_write_then_throw",
      `let $kindRef = $entityUid.$entityName
let $x = new($xName)
$x > 1225 > $kindRef
deprecate: $missingFact`,
    );
    define(
      "fx_write_delete_then_throw",
      `let $kindRef = $entityUid.$entityName
let $x = new($xName)
$x > 1225 > $kindRef
deprecate: $factUid
deprecate: $missingFact`,
    );
    define(
      "fx_write_then_nested_throw",
      `let $kindRef = $entityUid.$entityName
let $y = new($yName)
$y > 1225 > $kindRef
invoke: fx_write_then_throw($kindRef, xName=$xName, missingFact=$missingFact)`,
    );
    define(
      "fx_deprecate_then_write",
      `let $kindRef = $entityUid.$entityName
deprecate: $factUid
let $z = new($zName)
$z > 1225 > $kindRef`,
    );
    define(
      "fx_write_then_deprecate",
      `let $kindRef = $entityUid.$entityName
let $z = new($zName)
$z > 1225 > $kindRef
deprecate: $factUid`,
    );
    define(
      "fx_create_kind_then_dispatch",
      `let $supertype = $entityUid.$entityName
let $newKind = new($kindName)
$newKind > 1146 > $supertype
invoke: fx_noop($newKind)
return $newKind`,
    );
    define(
      "fx_create_kind_then_throw",
      `let $supertype = $entityUid.$entityName
let $newKind = new($kindName)
$newKind > 1146 > $supertype
deprecate: $missingFact`,
    );
    define(
      "fx_noop",
      `let $self = $entityUid.$entityName
return $self`,
    );
  }, 30000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("a failing invoke writes nothing", () => {
    it("rolls back the facts written before the failing step", async () => {
      const xName = uniqueName("X");

      await expect(
        invoke("fx_write_then_throw", { xName, missingFact: 1 }),
      ).rejects.toThrow("not found for deprecation");

      expect(await factsNamed(xName)).toBe(0);
    }, 15000);

    it("puts back a fact it deleted before failing", async () => {
      const pair = await seedPair();
      const xName = uniqueName("X");

      await expect(
        invoke("fx_write_delete_then_throw", {
          xName,
          factUid: pair.link,
          missingFact: 1,
        }),
      ).rejects.toThrow("not found for deprecation");

      expect(await factExists(pair.link)).toBe(true);
      expect(await factsNamed(xName)).toBe(0);
    }, 15000);

    it("rolls back the outer method's writes when a nested invoke fails", async () => {
      const xName = uniqueName("X");
      const yName = uniqueName("Y");

      await expect(
        invoke("fx_write_then_nested_throw", { xName, yName, missingFact: 1 }),
      ).rejects.toThrow("not found for deprecation");

      expect(await factsNamed(yName)).toBe(0);
      expect(await factsNamed(xName)).toBe(0);
    }, 15000);

    it("leaves no taxonomy cache trace of a kind it created", async () => {
      const kindName = uniqueName("Kind");
      const ancestors = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const before = await pgPool.query(
        "SELECT last_value FROM entity_uid_seq",
      );

      await expect(
        invoke("fx_create_kind_then_throw", { kindName, missingFact: 1 }),
      ).rejects.toThrow("not found for deprecation");

      expect(await factsNamed(kindName)).toBe(0);
      // The kind's UID was drawn (sequences don't roll back, #926)
      const after = await pgPool.query("SELECT last_value FROM entity_uid_seq");
      const minted = Number(after.rows[0].last_value);
      expect(minted).toBeGreaterThan(Number(before.rows[0].last_value));
      expect(await redis.exists(`rlc:entity:${minted}:lineage`)).toBe(0);
      for (const ancestor of [PHYSICAL_OBJECT_UID, ...ancestors]) {
        expect(
          await redis.sismember(
            `rlc:entity:${ancestor}:subtypes`,
            String(minted),
          ),
        ).toBe(0);
      }
    }, 15000);

    it("announces nothing", async () => {
      const pair = await seedPair();
      const deleted = jest.fn();
      const changed = jest.fn();
      const offDeleted = deletionEvents.onFactsDeleted(deleted);
      const offChanged = thingChanges.onChange(changed);

      try {
        await expect(
          invoke("fx_write_delete_then_throw", {
            xName: uniqueName("X"),
            factUid: pair.link,
            missingFact: 1,
          }),
        ).rejects.toThrow("not found for deprecation");
      } finally {
        offDeleted();
        offChanged();
      }

      expect(deleted).not.toHaveBeenCalled();
      expect(changed).not.toHaveBeenCalled();
    }, 15000);
  });

  describe("a successful invoke", () => {
    it("writes what it wrote before (#1054 changes nothing here)", async () => {
      const pair = await seedPair();
      const zName = uniqueName("Z");

      await invoke("fx_deprecate_then_write", {
        factUid: pair.link,
        zName,
      });

      expect(await factExists(pair.link)).toBe(false);
      expect(await factsNamed(zName)).toBe(1);
    }, 15000);

    it("dispatches on a kind it created, and leaves the caches right after COMMIT", async () => {
      const kindName = uniqueName("KindThenInvoke");

      const result: any = await invoke("fx_create_kind_then_dispatch", {
        kindName,
      });

      const newKind = Number(result.raw.returnMap.newKind);
      expect(await factsNamed(kindName)).toBe(1);
      expect(await cacheService.lineageOf(newKind)).toEqual([
        newKind,
        ...(await cacheService.lineageOf(PHYSICAL_OBJECT_UID)),
      ]);
      expect(
        await redis.sismember(
          `rlc:entity:${PHYSICAL_OBJECT_UID}:subtypes`,
          String(newKind),
        ),
      ).toBe(1);
      expect(
        await checkTaxonomyInvariant([newKind], cacheService, linearization),
      ).toEqual([]);
    }, 15000);

    it("announces a deletion once, after the whole invoke is visible", async () => {
      const pair = await seedPair();
      const zName = uniqueName("Z");
      const seenAtAnnouncement: Promise<number>[] = [];
      const deleted = jest.fn((_event: any) => {
        // Another connection, at the moment of the announcement
        seenAtAnnouncement.push(factsNamed(zName));
      });
      const off = deletionEvents.onFactsDeleted(deleted);

      try {
        await invoke("fx_deprecate_then_write", {
          factUid: pair.link,
          zName,
        });
      } finally {
        off();
      }

      expect(deleted).toHaveBeenCalledTimes(1);
      expect(deleted.mock.calls[0][0].fact_uids).toEqual([pair.link]);
      // The write that came after the delete was already committed
      expect(await Promise.all(seenAtAnnouncement)).toEqual([1]);
    }, 15000);

    it("announces a creation only once the delete after it is committed too", async () => {
      const pair = await seedPair();
      const linkSeen: Promise<boolean>[] = [];
      const changed = jest.fn((change: any) => {
        if (change.kind === "facts-created") {
          linkSeen.push(factExists(pair.link));
        }
      });
      const off = thingChanges.onChange(changed);

      try {
        // The write comes first: announced mid-invoke, the link would still exist
        await invoke("fx_write_then_deprecate", {
          factUid: pair.link,
          zName: uniqueName("Z"),
        });
      } finally {
        off();
      }

      expect(linkSeen).toHaveLength(1);
      expect(await Promise.all(linkSeen)).toEqual([false]);
    }, 15000);
  });
});
