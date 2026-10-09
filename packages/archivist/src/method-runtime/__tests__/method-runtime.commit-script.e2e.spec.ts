import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import type { MethodScriptStep } from "@relica/websocket-contracts";
import { TestMethodRegistry } from "./test-method-registry";
import { MethodRuntimeService } from "../method-runtime.service";
import { MethodDefinition } from "../method-runtime.types";
import { MethodInterpreterService } from "../dsl/method-interpreter.service";
import { ResolvedResult } from "../resolution/resolution.types";
import { TypeDetectorService } from "../resolution/type-detector";
import { normalisedRows } from "../script/script-key";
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

/**
 * #1276: a reviewed script commits all or nothing. The commit runs the same
 * steps as the dry run in one transaction, and writes only if every step
 * runs, it writes what the dry run showed (same key) and Submit's check
 * accepts it. The caches and the announcements follow the COMMIT.
 *
 * Real runtime, interpreter, FactService, ConceptService, CacheService and
 * both event buses against the file's clone (`yarn test:e2e`, #1048), with
 * fixture methods registered in memory (fx_, #1056). Submit's check runs
 * with a validator that accepts every fact except those of a thing named
 * INVALID_…, so a refusal can be provoked. Rows are checked from the spec's
 * own pool. The test caller owns its collection (#1045, #1102).
 */
describe("MethodRuntimeService.commitScript — E2E (#1276)", () => {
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
  const CONNECTION_REL = 1487;
  let collectionUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_commit_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const define = (name: string, definition: string) =>
    registry.register({
      name,
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition,
    } as MethodDefinition);

  const caller = (): [number[], number, number] => [
    [collectionUid],
    collectionUid,
    collectionUid,
  ];

  const dryRun = (steps: MethodScriptStep[]) =>
    runtime.dryRunScript(steps, ...caller());

  const commit = (steps: MethodScriptStep[], key: string) =>
    runtime.commitScript(steps, key, ...caller());

  const invoke = (
    target: number,
    method: string,
    params: Record<string, unknown>,
  ): Promise<any> => runtime.invoke(target, method, params, ...caller());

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

  const rowsOf = async (factUids: number[]) =>
    (
      await pgPool.query(
        "SELECT * FROM facts WHERE fact_uid = ANY($1::bigint[])",
        [factUids],
      )
    ).rows;

  /** Every change and deletion announced while `run` runs. */
  const announced = async (run: () => Promise<unknown>) => {
    const events: string[] = [];
    const offDeleted = deletionEvents.onFactsDeleted((event: any) =>
      events.push(`deleted ${event.fact_uids.length}`),
    );
    const offChanged = thingChanges.onChange((change: any) =>
      events.push(change.kind),
    );
    try {
      await run();
    } finally {
      offDeleted();
      offChanged();
    }
    return events;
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
      {
        canPlayRoleP: jest.fn().mockResolvedValue(true),
        simpleValidateBinaryFact: jest.fn(async (fact: any) =>
          String(fact.lh_object_name).startsWith("INVALID_")
            ? { isValid: false, field: "lh_object_name", message: "refused" }
            : { isValid: true },
        ),
      } as any,
      { executeQuery: jest.fn() } as any,
      deletionEvents,
      thingChanges,
    );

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

    // An individual of the kind it's called on.
    define(
      "fx_make",
      `let $kindRef = $entityUid.$entityName
let $x = new($name)
$x > 1225 > $kindRef
return $x`,
    );
    // A subtype of the kind it's called on.
    define(
      "fx_make_kind",
      `let $supertype = $entityUid.$entityName
let $k = new($kindName)
$k > 1146 > $supertype
return $k`,
    );
    // Called on an individual: links it to another.
    define(
      "fx_link",
      `let $self = $entityUid.$entityName
let $other = $otherUid.$otherName
let $link = $self > ${CONNECTION_REL} > $other
return $link`,
    );
    define("fx_unlink", "deprecate: $factUid");
    define("fx_fail", "deprecate: $missingFact");
  }, 30000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  /** A kind, an individual of it, and a link from that to a second one. */
  const sceneScript = (names: {
    kind: string;
    a: string;
    b: string;
  }): MethodScriptStep[] => [
    {
      let: "kind",
      target: PHYSICAL_OBJECT_UID,
      method: "fx_make_kind",
      args: { kindName: names.kind },
    },
    { let: "a", target: "$kind", method: "fx_make", args: { name: names.a } },
    {
      let: "b",
      target: PHYSICAL_OBJECT_UID,
      method: "fx_make",
      args: { name: names.b },
    },
    { target: "$a", method: "fx_link", args: { otherUid: "$b" } },
  ];

  it("commits what its dry run showed, in one go", async () => {
    const names = {
      kind: uniqueName("Kind"),
      a: uniqueName("A"),
      b: uniqueName("B"),
    };
    const steps = sceneScript(names);

    const first = await dryRun(steps);
    const second = await dryRun(steps);
    expect(first.ok).toBe(true);
    // Each dry run mints its own UIDs, and still gives the same key
    expect(second.key).toBe(first.key);
    expect(second.wouldCreate[0].lh_object_uid).not.toBe(
      first.wouldCreate[0].lh_object_uid,
    );
    expect(await factsNamed(names.a)).toBe(0);

    const result = await commit(steps, first.key!);

    expect(result.outcome).toBe("committed");
    if (result.outcome !== "committed") return;
    expect(result.created).toHaveLength(first.wouldCreate.length);
    expect(
      await rowsOf(result.created.map((r) => Number(r.fact_uid))),
    ).toHaveLength(first.wouldCreate.length);
    expect(await factsNamed(names.a)).toBe(2); // classified, then linked
    const kind = result.steps[0].values!.k as number;
    expect(await cacheService.lineageOf(kind)).toEqual([
      kind,
      ...(await cacheService.lineageOf(PHYSICAL_OBJECT_UID)),
    ]);
    expect(
      await checkTaxonomyInvariant([kind], cacheService, linearization),
    ).toEqual([]);
  }, 30000);

  it("leaves the same facts, caches and events as the same steps run one by one", async () => {
    const names = {
      kind: uniqueName("Kind"),
      a: uniqueName("A"),
      b: uniqueName("B"),
    };
    const steps = sceneScript(names);

    // One by one, as four real invokes, each committing on its own
    let made: { kind?: number; a?: number; b?: number } = {};
    const oneByOne: { facts: number[]; minted: number[] } = {
      facts: [],
      minted: [],
    };
    const oneByOneEvents = await announced(async () => {
      const k = await invoke(PHYSICAL_OBJECT_UID, "fx_make_kind", {
        kindName: names.kind,
      });
      const a = await invoke(Number(k.raw.returnMap.k), "fx_make", {
        name: names.a,
      });
      const b = await invoke(PHYSICAL_OBJECT_UID, "fx_make", {
        name: names.b,
      });
      made = {
        kind: Number(k.raw.returnMap.k),
        a: Number(a.raw.returnMap.x),
        b: Number(b.raw.returnMap.x),
      };
      const link = await invoke(made.a!, "fx_link", { otherUid: made.b });
      for (const r of [k, a, b, link]) {
        oneByOne.facts.push(...r.raw.createdFacts.map(Number));
      }
      oneByOne.minted = [made.kind!, made.a!, made.b!];
    });

    // The same script, committed (same names, new things again)
    const { key } = await dryRun(steps);
    let committed: any;
    const scriptEvents = await announced(async () => {
      committed = await commit(steps, key!);
    });
    expect(committed.outcome).toBe("committed");
    const scriptKind = committed.steps[0].values.k as number;
    const scriptMinted = [
      scriptKind,
      committed.steps[1].values.x as number,
      committed.steps[2].values.x as number,
    ];

    expect(
      normalisedRows(
        committed.created,
        scriptMinted,
        committed.created.map((r: any) => Number(r.fact_uid)),
      ),
    ).toEqual(
      normalisedRows(
        await rowsOf(oneByOne.facts),
        oneByOne.minted,
        oneByOne.facts,
      ),
    );
    expect(scriptEvents).toEqual(oneByOneEvents);
    expect(await cacheService.lineageOf(scriptKind)).toEqual([
      scriptKind,
      ...(await cacheService.lineageOf(PHYSICAL_OBJECT_UID)),
    ]);
    expect(
      await checkTaxonomyInvariant(
        [scriptKind, made.kind!],
        cacheService,
        linearization,
      ),
    ).toEqual([]);
  }, 30000);

  it("leaves no facts, cache change or events when step N fails", async () => {
    // A link that exists before the script, which the script deletes
    const p = await invoke(PHYSICAL_OBJECT_UID, "fx_make", {
      name: uniqueName("P"),
    });
    const q = await invoke(PHYSICAL_OBJECT_UID, "fx_make", {
      name: uniqueName("Q"),
    });
    const link = await invoke(Number(p.raw.returnMap.x), "fx_link", {
      otherUid: Number(q.raw.returnMap.x),
    });
    const linkUid = Number(link.raw.returnMap.link);

    const names = { kind: uniqueName("Kind"), a: uniqueName("A") };
    const steps: MethodScriptStep[] = [
      {
        let: "kind",
        target: PHYSICAL_OBJECT_UID,
        method: "fx_make_kind",
        args: { kindName: names.kind },
      },
      { target: "$kind", method: "fx_make", args: { name: names.a } },
      {
        target: PHYSICAL_OBJECT_UID,
        method: "fx_unlink",
        args: { factUid: linkUid },
      },
      {
        target: PHYSICAL_OBJECT_UID,
        method: "fx_fail",
        args: { missingFact: 1 },
      },
    ];
    const before = Number(
      (await pgPool.query("SELECT last_value FROM entity_uid_seq")).rows[0]
        .last_value,
    );
    const subtypesBefore = await redis.smembers(
      `rlc:entity:${PHYSICAL_OBJECT_UID}:subtypes`,
    );

    let result: any;
    const events = await announced(async () => {
      result = await commit(steps, "any key: a failing script has none");
    });

    expect(result).toMatchObject({
      outcome: "refused",
      reason: "failed-step",
      failedStep: { index: 3, method: "fx_fail" },
    });
    expect(await factsNamed(names.kind)).toBe(0);
    expect(await factsNamed(names.a)).toBe(0);
    expect(await factExists(linkUid)).toBe(true);
    expect(events).toEqual([]);
    // The kind's UID was drawn (sequences don't roll back) and left no trace
    const after = Number(
      (await pgPool.query("SELECT last_value FROM entity_uid_seq")).rows[0]
        .last_value,
    );
    expect(after).toBeGreaterThan(before);
    for (let uid = before + 1; uid <= after; uid++) {
      expect(await redis.exists(`rlc:entity:${uid}:lineage`)).toBe(0);
    }
    expect(
      (
        await redis.smembers(`rlc:entity:${PHYSICAL_OBJECT_UID}:subtypes`)
      ).sort(),
    ).toEqual(subtypesBefore.sort());
  }, 30000);

  it("writes nothing when what it would write changed since the dry run", async () => {
    // An existing thing the script links to
    const e = await invoke(PHYSICAL_OBJECT_UID, "fx_make", {
      name: uniqueName("E"),
    });
    const eUid = Number(e.raw.returnMap.x);
    const aName = uniqueName("A");
    const steps: MethodScriptStep[] = [
      {
        let: "a",
        target: PHYSICAL_OBJECT_UID,
        method: "fx_make",
        args: { name: aName },
      },
      { target: "$a", method: "fx_link", args: { otherUid: eUid } },
    ];

    const reviewed = await dryRun(steps);
    expect(reviewed.ok).toBe(true);

    // Meanwhile the thing is renamed, as renameEntity does (#833): the link
    // the script writes now carries the new name
    await pgPool.query(
      "UPDATE facts SET lh_object_name = $2 WHERE lh_object_uid = $1",
      [eUid, uniqueName("E renamed")],
    );

    let result: any;
    const events = await announced(async () => {
      result = await commit(steps, reviewed.key!);
    });

    expect(result).toMatchObject({ outcome: "refused", reason: "changed" });
    expect(await factsNamed(aName)).toBe(0);
    expect(events).toEqual([]);

    // Dry-run again, and the new key commits
    const again = await dryRun(steps);
    expect(again.key).not.toBe(reviewed.key);
    expect((await commit(steps, again.key!)).outcome).toBe("committed");
    expect(await factsNamed(aName)).toBe(2);
  }, 30000);

  it("writes nothing when Submit's check refuses what it would write", async () => {
    const name = uniqueName("INVALID_A");
    const steps: MethodScriptStep[] = [
      { target: PHYSICAL_OBJECT_UID, method: "fx_make", args: { name } },
    ];

    const reviewed = await dryRun(steps);
    expect(reviewed.ok).toBe(true);
    expect(reviewed.validation?.valid).toBe(false);

    const result = await commit(steps, reviewed.key!);

    expect(result).toMatchObject({
      outcome: "refused",
      reason: "invalid",
      validation: { valid: false },
    });
    expect(await factsNamed(name)).toBe(0);
  }, 30000);
});
