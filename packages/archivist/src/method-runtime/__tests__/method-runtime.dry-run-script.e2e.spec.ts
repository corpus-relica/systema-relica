import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { CREATE_DENIED_MESSAGE } from "@relica/websocket-contracts";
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
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { UIDService } from "../../uid/uid.service";
import { e2ePool, e2eRedis } from "../../../test/e2e/harness";
import { withRealValidation } from "../../../test/e2e/method-services";

/**
 * #1264: a script of method calls runs in ONE rolled-back scope. Later
 * steps dispatch on, and link to, what earlier steps made, and nothing
 * persists, whether the script finishes or stops at a failing step.
 *
 * Same harness as method-runtime.dry-run.e2e.spec.ts: real runtime,
 * interpreter, FactService and CacheService against the file's clone
 * (#1048), with fixture methods registered in memory (named fx_, #1056; none
 * reach the graph). The test caller owns its collection (#1045, #1102).
 */
describe("MethodRuntimeService.dryRunScript — E2E (#1264)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let runtime: MethodRuntimeService;
  let registry: TestMethodRegistry;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  // 5754 "relation between physical objects": any two physical objects may
  // play its roles, so the fixtures pass Submit's check (#1266).
  const LINK_REL = 5754;
  let collectionUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_script_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const define = (name: string, definition: string) =>
    registry.register({
      name,
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition,
    } as MethodDefinition);

  const dryRunScript = (
    steps: any[],
    defaultCollectionId: number | null = collectionUid,
  ) =>
    runtime.dryRunScript(
      steps,
      [collectionUid],
      defaultCollectionId,
      collectionUid,
    );

  const factExists = async (factUid: number) =>
    (await pgPool.query("SELECT 1 FROM facts WHERE fact_uid = $1", [factUid]))
      .rows.length === 1;

  const factsNamed = async (name: string) =>
    (
      await pgPool.query(
        "SELECT fact_uid FROM facts WHERE lh_object_name = $1 OR rh_object_name = $1",
        [name],
      )
    ).rows.length;

  const uids = (rows: Record<string, unknown>[]) =>
    rows.map((row) => Number(row.fact_uid));

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis({ lazyConnect: true });

    try {
      await pgPool.query("SELECT 1");
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn(
        "Skipping E2E: databases unavailable.",
        (err as Error).message,
      );
      return;
    }

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn("Skipping E2E: no collection found.");
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    try {
      graphService = new GraphServicePg(new ConfigService());
      await graphService.execQuery("SELECT 1");

      const linearizationService = new LinearizationService(
        graphService,
        null as any,
      );
      const cacheService = new CacheService(redis, linearizationService);
      const gellishBaseService = new GellishBaseService(
        graphService,
        cacheService,
      );
      (linearizationService as any).gellishBaseService = gellishBaseService;

      const uidService = new UIDService(graphService);
      await uidService.onModuleInit();

      const conceptService = new ConceptService(
        graphService,
        cacheService,
        gellishBaseService,
      );
      const factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        conceptService,
        uidService,
        null as any, // validationService: the real one, below
        { executeQuery: jest.fn() } as any,
      );
      withRealValidation(factService);

      const interpreter = new MethodInterpreterService({
        execute: jest.fn().mockResolvedValue({
          facts: [],
          groundingFacts: [],
          vars: [],
          totalCount: 0,
        }),
      } as any);
      registry = new TestMethodRegistry();

      const passthroughResolution = {
        resolve: async (raw: any): Promise<ResolvedResult> => ({
          type: "passthrough",
          raw,
        }),
      };

      runtime = new MethodRuntimeService(
        registry as any,
        interpreter,
        factService,
        gellishBaseService,
        cacheService,
        conceptService,
        graphService,
        passthroughResolution as any,
        new TypeDetectorService(graphService, cacheService),
      );

      // An individual of the kind it's called on.
      define(
        "fx_make",
        `let $kindRef = $entityUid.$entityName
let $x = new($name)
$x > 1225 > $kindRef
return $x`,
      );
      // Two individuals, returned under two keys.
      define(
        "fx_pair",
        `let $kindRef = $entityUid.$entityName
let $p = new($pName)
let $q = new($qName)
$p > 1225 > $kindRef
$q > 1225 > $kindRef
return:
  p: $p
  q: $q`,
      );
      // Called on an individual: links it to another.
      define(
        "fx_link",
        `let $self = $entityUid.$entityName
let $other = $otherUid.$otherName
let $link = $self > ${LINK_REL} > $other
return $link`,
      );
      define("fx_unlink", "deprecate: $factUid");
      define("fx_fail", "deprecate: $missingFact");

      servicesReady = true;
    } catch (err) {
      console.warn(
        "Skipping E2E: service construction failed.",
        (err as Error).message,
      );
    }
  }, 30000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    try {
      await graphService?.onModuleDestroy();
    } catch {
      /* ignore */
    }
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("later steps dispatch on and link to what earlier steps made; nothing persists", async () => {
    if (!servicesReady) return;
    const a = uniqueName("A");
    const p = uniqueName("P");
    const q = uniqueName("Q");

    const result = await dryRunScript([
      {
        let: "a",
        target: PHYSICAL_OBJECT_UID,
        method: "fx_make",
        args: { name: a },
      },
      {
        let: "pair",
        target: PHYSICAL_OBJECT_UID,
        method: "fx_pair",
        args: { pName: p, qName: q },
      },
      {
        let: "link",
        target: "$a",
        method: "fx_link",
        args: { otherUid: "$pair.q" },
      },
    ]);

    expect(result.ok).toBe(true);
    expect(result.steps.map((s) => s.method)).toEqual([
      "fx_make",
      "fx_pair",
      "fx_link",
    ]);
    const aUid = result.steps[0].values!.x as number;
    const qUid = result.steps[1].values!.q as number;
    expect(result.steps[2].target).toBe(aUid);
    expect(
      result.steps[2].wouldCreate.map((row) =>
        ["lh_object_uid", "rel_type_uid", "rh_object_uid"].map((col) =>
          Number(row[col]),
        ),
      ),
    ).toEqual([[aUid, LINK_REL, qUid]]);
    expect(result.wouldCreate).toHaveLength(4);
    expect(result.wouldDelete).toEqual([]);

    for (const name of [a, p, q]) expect(await factsNamed(name)).toBe(0);
    for (const uid of uids(result.wouldCreate)) {
      expect(await factExists(uid)).toBe(false);
    }
  }, 20000);

  it("a fact made and then deleted shows under both steps and in neither total", async () => {
    if (!servicesReady) return;
    // A link that exists before the run, deleted by the last step.
    const seeded: any = await runtime.invoke(
      PHYSICAL_OBJECT_UID,
      "fx_pair",
      { pName: uniqueName("S"), qName: uniqueName("T") },
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    const { p: sUid, q: tUid } = seeded.raw.returnMap;
    const before: any = await runtime.invoke(
      sUid,
      "fx_link",
      { otherUid: tUid },
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    const beforeLink = before.raw.returnMap.link as number;

    // The existing link goes first: making the same link while it exists
    // would be a duplicate (#810).
    const result = await dryRunScript([
      { target: sUid, method: "fx_unlink", args: { factUid: beforeLink } },
      {
        let: "link",
        target: sUid,
        method: "fx_link",
        args: { otherUid: tUid },
      },
      { target: sUid, method: "fx_unlink", args: { factUid: "$link" } },
    ]);

    const madeLink = result.steps[1].values!.link as number;
    expect(uids(result.steps[0].wouldDelete)).toEqual([beforeLink]);
    expect(uids(result.steps[1].wouldCreate)).toEqual([madeLink]);
    expect(uids(result.steps[2].wouldDelete)).toEqual([madeLink]);
    expect(result.wouldCreate).toEqual([]);
    expect(uids(result.wouldDelete)).toEqual([beforeLink]);

    expect(await factExists(beforeLink)).toBe(true);
    expect(await factExists(madeLink)).toBe(false);
  }, 20000);

  it("a failing step stops the run, keeps the steps before it, and writes nothing", async () => {
    if (!servicesReady) return;
    const a = uniqueName("A");
    const b = uniqueName("B");

    const result = await dryRunScript([
      {
        let: "a",
        target: PHYSICAL_OBJECT_UID,
        method: "fx_make",
        args: { name: a },
      },
      { target: "$a", method: "fx_fail", args: { missingFact: 1 } },
      { target: PHYSICAL_OBJECT_UID, method: "fx_make", args: { name: b } },
    ]);

    expect(result.ok).toBe(false);
    expect(result.failedStep).toMatchObject({
      index: 1,
      target: result.steps[0].values!.x,
      method: "fx_fail",
      message: expect.stringContaining("not found for deprecation"),
    });
    expect(result.steps).toHaveLength(1);
    expect(result.wouldCreate).toHaveLength(1);
    expect(await factsNamed(a)).toBe(0);
    expect(await factsNamed(b)).toBe(0);
  }, 20000);

  it("a caller who may not write here gets the denial as an error", async () => {
    if (!servicesReady) return;
    const a = uniqueName("A");

    await expect(
      dryRunScript(
        [{ target: PHYSICAL_OBJECT_UID, method: "fx_make", args: { name: a } }],
        null,
      ),
    ).rejects.toThrow(CREATE_DENIED_MESSAGE);
    expect(await factsNamed(a)).toBe(0);
  }, 20000);

  it("writes into a collection the caller owns besides the default (#1288)", async () => {
    if (!servicesReady) return;
    const a = uniqueName("A");
    // Some other visible collection than the clone's pick, standing in for
    // a collection the caller owns
    const other = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts
            WHERE collection_uid IS NOT NULL AND collection_uid > 0
              AND collection_uid <> $1 LIMIT 1`,
          [collectionUid],
        )
      ).rows[0].collection_uid,
    );
    const step = [
      { target: PHYSICAL_OBJECT_UID, method: "fx_make", args: { name: a } },
    ];

    const owned = await runtime.dryRunScript(
      step,
      [collectionUid, other],
      collectionUid,
      other,
      false,
      [other],
    );
    expect(owned.ok).toBe(true);
    expect(
      owned.wouldCreate.every((row) => Number(row.collection_uid) === other),
    ).toBe(true);

    // The same collection, seen but not owned
    await expect(
      runtime.dryRunScript(step, [collectionUid, other], collectionUid, other),
    ).rejects.toThrow(CREATE_DENIED_MESSAGE);
    expect(await factsNamed(a)).toBe(0);
  }, 20000);
});
