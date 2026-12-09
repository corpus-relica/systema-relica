import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { numberKindOf, numberUidOf, NUMBER_KINDS } from "@relica/types";
import { MethodRegistry } from "../src/method-runtime/method-registry";
import { MethodRuntimeService } from "../src/method-runtime/method-runtime.service";
import { MethodInterpreterService } from "../src/method-runtime/dsl/method-interpreter.service";
import { QueryService } from "../src/query/query.service";
import { GellishToSQLConverter } from "../src/query/GellishToSQLConverter";
import { QueryResultProcessor } from "../src/query/query-result-processor.service";
import { GraphServicePg } from "../src/graph/graph.service.pg";
import { FactService } from "../src/fact/fact.service";
import { CacheService } from "../src/cache/cache.service";
import { GellishBaseService } from "../src/gellish-base/gellish-base.service";
import { LinearizationService } from "../src/linearization/linearization.service";
import { UIDService } from "../src/uid/uid.service";
import { EntityService } from "../src/entity/entity.service";
import { TypeDetectorService } from "../src/method-runtime/resolution/type-detector";
import { ResolvedResult } from "../src/method-runtime/resolution/resolution.types";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";

/**
 * Envelope aspect instance methods — content check (#848)
 *
 * Five instance methods (2069-wired) dispatching on the aspect root 790229,
 * closing the T1 aspect gap of the quintessential envelope (spec §4/§9):
 *
 *   requalify(qualificationUid)         — replace the 5020 target in place
 *   setValue(valueStr, unit?, unitName?) — replace the 5025 valuation fact
 *   getPossessor()                      — reverse-1727 read
 *   getQualification()                  — current 5020 target
 *   getValue()                          — current 5025 value (+ fact for UoM)
 *
 * requalify and setValue are validate-then-swap (#859): an invalid target
 * guard-skips BEFORE the deprecate loop, and a text that isn't a number
 * fails the call before any step runs (#28: the silent skip became a
 * refusal that says how a number is written); either way the existing value
 * is untouched. A value is the number as written, by its `#` UID (MDR-003).
 * The number tests were rewritten with #28 and wait, with
 * `number-values.content.spec.ts`, for their first run under #30.
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */

const ASPECT_ROOT_UID = 790229;
const PHYSICAL_OBJECT_UID = 730044;
const ANYTHING_UID = 730000;
const QUALIFICATION_REL = 5020; // is qualified as
const VALUE_REL = 5025; // has on scale a value
const QUALIFICATION_OF_REL = 1726; // is a qualification of

/** The five aspect instance methods under check (2069-wired on 790229). */
const ASPECT_METHOD_NAMES = [
  "requalify",
  "setValue",
  "getPossessor",
  "getQualification",
  "getValue",
];

/**
 * Methods that must exist on dev: the five aspect instance methods, plus the
 * possessor-side attach methods (730044) that build the fixture aspects.
 */
const REQUIRED_METHODS: Array<{ kindUid: number; name: string }> = [
  ...ASPECT_METHOD_NAMES.map((name) => ({ kindUid: ASPECT_ROOT_UID, name })),
  { kindUid: PHYSICAL_OBJECT_UID, name: "addQualifiedAspect" },
  { kindUid: PHYSICAL_OBJECT_UID, name: "addQuantitativeAspect" },
];

describe("Envelope aspect instance methods — content check (#848)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  let collectionUid: number;

  // Fixture ontology
  let widgetKindUid: number; // ⊂ 730044 physical object
  let priorityKindUid: number; // ⊂ 790229 aspect (qualified)
  let temperatureKindUid: number; // ⊂ 790229 aspect (quantified)
  let highUid: number; // qualification vocabulary of priority
  let lowUid: number;
  let unitUid: number; // UoM entity
  let unitName: string;

  // Fixture individuals
  let widgetUid: number;
  let qualifiedAspectUid: number; // priority aspect on the widget
  let quantAspectUid: number; // temperature aspect on the widget
  let initialValueStr: string;
  let newValueStr: string;

  const suffix = `env848_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  const createKind = async (
    parentKindUid: number,
    parentKindName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintKind(factService, {
      name,
      parentUid: parentKindUid,
      parentName: parentKindName,
      collectionUid,
    });
    return uid;
  };

  const createFact = async (
    lhUid: number,
    lhName: string,
    relUid: number,
    relName: string,
    rhUid: number,
    rhName: string,
  ): Promise<number> => {
    const [row] = await insertFacts(factService, [
      {
        lh_object_uid: lhUid,
        lh_object_name: lhName,
        rel_type_uid: relUid,
        rel_type_name: relName,
        rh_object_uid: rhUid,
        rh_object_name: rhName,
        collection_uid: collectionUid,
      },
    ]);
    return Number(row.fact_uid);
  };

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintIndividual(factService, {
      name,
      kindUid,
      kindName,
      collectionUid,
    });
    return uid;
  };

  const invokeOn = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const result: ResolvedResult = await runtime.invoke(
      entityUid,
      methodName,
      params,
      [collectionUid],
      collectionUid,
    );
    return unwrap(result);
  };

  const activeFacts = (entityUid: number, relUid: number) =>
    queryFacts("lh_object_uid = $1 AND rel_type_uid = $2", [entityUid, relUid]);

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    await pgPool.query("SELECT 1");

    await redis.connect();
    await redis.ping();

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      throw new Error("Content check: no collection found in the dev snapshot");
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    const configService = new ConfigService();
    graphService = new GraphServicePg(configService);
    await graphService.execQuery("SELECT 1");

    const linearizationService = new LinearizationService(
      graphService,
      null as any,
    );
    cacheService = new CacheService(redis, linearizationService);
    const gellishBaseService = new GellishBaseService(
      graphService,
      cacheService,
    );
    (linearizationService as any).gellishBaseService = gellishBaseService;

    uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      { deleteEntity: jest.fn() } as any,
      uidService,
      null as any, // validationService: the real one, below
      { executeQuery: jest.fn() } as any,
    );
    withRealValidation(factService);

    const entityService = new EntityService(
      graphService,
      cacheService,
      gellishBaseService,
    );
    const typeDetector = new TypeDetectorService(graphService, cacheService);
    const converter = new GellishToSQLConverter({} as any);
    const processor = new QueryResultProcessor();
    const queryService = new QueryService(
      graphService,
      gellishBaseService,
      converter,
      processor,
    );
    const interpreter = new MethodInterpreterService(queryService);
    registry = new MethodRegistry(graphService);

    const defKindUid = await registry.resolveMethodDefKindUid();
    if (!defKindUid) {
      throw new Error(
        "Content check: Relica method definition kind not found in the dev snapshot",
      );
    }

    const passthroughResolution = {
      resolve: async (raw: any): Promise<ResolvedResult> => ({
        type: "passthrough",
        raw,
      }),
    };

    runtime = new MethodRuntimeService(
      registry,
      interpreter,
      factService,
      gellishBaseService,
      cacheService,
      entityService as any,
      graphService,
      passthroughResolution as any,
      typeDetector,
    );

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    // ----------------------------------------------------------------
    // Fixture ontology: a PO kind, two aspect kinds, a qualification
    // vocabulary and a UoM entity.
    // ----------------------------------------------------------------
    widgetKindUid = await createKind(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("Widget"),
    );
    priorityKindUid = await createKind(
      ASPECT_ROOT_UID,
      "aspect",
      uniqueName("priority"),
    );
    temperatureKindUid = await createKind(
      ASPECT_ROOT_UID,
      "aspect",
      uniqueName("temperature"),
    );

    // Qualification vocabulary: high/low ⊂ priority, wired via 1726
    highUid = await createKind(
      priorityKindUid,
      uniqueName("priority"),
      uniqueName("high"),
    );
    lowUid = await createKind(
      priorityKindUid,
      uniqueName("priority"),
      uniqueName("low"),
    );
    await createFact(
      highUid,
      uniqueName("high"),
      QUALIFICATION_OF_REL,
      "is a qualification of",
      priorityKindUid,
      uniqueName("priority"),
    );
    await createFact(
      lowUid,
      uniqueName("low"),
      QUALIFICATION_OF_REL,
      "is a qualification of",
      priorityKindUid,
      uniqueName("priority"),
    );

    // UoM entity (only stamped into uom_uid/uom_name — lineage irrelevant)
    unitName = uniqueName("degreeC");
    unitUid = await createKind(ANYTHING_UID, "anything", unitName);

    // ----------------------------------------------------------------
    // Fixture individuals: a widget with one qualified and one
    // quantified aspect, attached via the possessor-side methods.
    // ----------------------------------------------------------------
    widgetUid = await createIndividual(
      widgetKindUid,
      uniqueName("Widget"),
      uniqueName("TheWidget"),
    );

    const qualResult = await invokeOn(widgetUid, "addQualifiedAspect", {
      aspectKindUid: priorityKindUid,
      qualificationUid: highUid,
    });
    qualifiedAspectUid = Number(qualResult.returnMap?.aspect);
    if (!qualifiedAspectUid) {
      throw new Error("Content check: addQualifiedAspect returned no aspect");
    }

    // Unique numbers, so no test meets a number the snapshot already has.
    // Each has two decimals: a rational number with two decimals (#28).
    initialValueStr = `${Date.now()}.10`;
    newValueStr = `${Date.now()}.55`;

    const quantResult = await invokeOn(widgetUid, "addQuantitativeAspect", {
      aspectKindUid: temperatureKindUid,
      valueStr: initialValueStr,
      unit: unitUid,
      unitName,
    });
    quantAspectUid = Number(quantResult.returnMap?.aspect);
    if (!quantAspectUid) {
      throw new Error(
        "Content check: addQuantitativeAspect returned no aspect",
      );
    }
  }, 60000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (graphService) {
      try {
        await (graphService as any)?.pgPool?.end?.();
      } catch {
        /* ignore */
      }
    }
    if (redis) {
      try {
        redis.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (pgPool) {
      try {
        await pgPool.end();
      } catch {
        /* ignore */
      }
    }
  }, 30000);

  // =====================================================================
  // Dispatch: aspect individual → its (dynamic) kind → 790229
  // =====================================================================

  it("dispatches on an aspect individual via the nearest-root lineage walk", async () => {
    // getPossessor is wired on 790229 only; the aspect individual is
    // classified under a dynamically created kind ⊂ 790229.
    const raw = await invokeOn(qualifiedAspectUid, "getPossessor");
    expect(raw.returnMap).toBeDefined();
    expect(Number(raw.returnMap.possessor)).toBe(widgetUid);
  }, 30000);

  it("lists the five methods for an aspect individual (inherited from 790229)", async () => {
    const methods = await runtime.listMethods(qualifiedAspectUid, [
      collectionUid,
    ]);
    const names = methods.map((m: any) => m.name);
    for (const name of ASPECT_METHOD_NAMES) {
      expect(names).toContain(name);
    }
  }, 30000);

  // =====================================================================
  // Readers
  // =====================================================================

  it("getQualification returns the current 5020 target", async () => {
    const raw = await invokeOn(qualifiedAspectUid, "getQualification");
    expect(Number(raw.returnMap?.qualification)).toBe(highUid);
  }, 30000);

  it("getValue returns the value entity and the 5025 fact (value + UoM)", async () => {
    const raw = await invokeOn(quantAspectUid, "getValue");
    expect(raw.returnMap).toBeDefined();

    // The value is the number as written, by its # UID (#28, MDR-003).
    const valueUid = String(raw.returnMap.value);
    const valueFactUid = Number(raw.returnMap.valueFact);
    expect(valueUid).toBe(numberUidOf(initialValueStr));
    expect(valueFactUid).toBeGreaterThan(0);

    // The value entity's name is the value string
    const valueClassFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [valueUid, QUALIFICATION_OF_REL],
    );
    expect(valueClassFacts.length).toBe(1);
    expect(valueClassFacts[0].lh_object_name).toBe(initialValueStr);
    expect(String(valueClassFacts[0].rh_object_uid)).toBe(
      NUMBER_KINDS.decimals[2],
    );

    // The returned fact is the 5025 valuation fact and carries the UoM
    const factRows = await queryFacts("fact_uid = $1", [valueFactUid]);
    expect(factRows.length).toBe(1);
    expect(Number(factRows[0].lh_object_uid)).toBe(quantAspectUid);
    expect(Number(factRows[0].rel_type_uid)).toBe(VALUE_REL);
    expect(String(factRows[0].rh_object_uid)).toBe(valueUid);
    expect(Number(factRows[0].uom_uid)).toBe(unitUid);
    expect(factRows[0].uom_name).toBe(unitName);
  }, 30000);

  it("getPossessor works for the quantified aspect too", async () => {
    const raw = await invokeOn(quantAspectUid, "getPossessor");
    expect(Number(raw.returnMap?.possessor)).toBe(widgetUid);
  }, 30000);

  it("getQualification on an unqualified aspect returns no qualification key", async () => {
    // The quantitative aspect has no 5020 fact
    const raw = await invokeOn(quantAspectUid, "getQualification");
    expect(raw.returnMap?.qualification).toBeUndefined();
  }, 30000);

  // =====================================================================
  // requalify — in-place 5020 replacement
  // =====================================================================

  it("requalify replaces the 5020 target in place, leaving exactly one active fact", async () => {
    const before = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(before.length).toBe(1);
    const oldFactUid = Number(before[0].fact_uid);
    expect(Number(before[0].rh_object_uid)).toBe(highUid);

    const raw = await invokeOn(qualifiedAspectUid, "requalify", {
      qualificationUid: lowUid,
    });

    // Old fact deprecated, one new fact written
    expect(raw.deletedFacts).toContain(oldFactUid);
    expect(raw.createdFacts.length).toBe(1);
    expect(Number(raw.returnMap?.qualification)).toBe(lowUid);
    expect(Number(raw.returnMap?.aspect)).toBe(qualifiedAspectUid);

    // Exactly one active 5020 fact remains, pointing at the new target
    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].rh_object_uid)).toBe(lowUid);
    expect(Number(after[0].fact_uid)).not.toBe(oldFactUid);

    // The aspect entity itself is untouched (no delete-recreate)
    const classFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225",
      [qualifiedAspectUid],
    );
    expect(classFacts.length).toBe(1);
    expect(Number(classFacts[0].rh_object_uid)).toBe(priorityKindUid);

    // Reader agrees
    const readBack = await invokeOn(qualifiedAspectUid, "getQualification");
    expect(Number(readBack.returnMap?.qualification)).toBe(lowUid);
  }, 30000);

  it("requalify is idempotent-safe: requalifying to the same target still leaves exactly one fact", async () => {
    const raw = await invokeOn(qualifiedAspectUid, "requalify", {
      qualificationUid: lowUid,
    });
    expect(raw.deletedFacts.length).toBe(1);
    expect(raw.createdFacts.length).toBe(1);

    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].rh_object_uid)).toBe(lowUid);
  }, 30000);

  // =====================================================================
  // setValue — in-place 5025 replacement
  // =====================================================================

  it("setValue replaces the 5025 valuation fact (value + UoM), leaving exactly one active fact", async () => {
    const before = await activeFacts(quantAspectUid, VALUE_REL);
    expect(before.length).toBe(1);
    const oldFactUid = Number(before[0].fact_uid);
    const oldValueUid = String(before[0].rh_object_uid);

    const raw = await invokeOn(quantAspectUid, "setValue", {
      valueStr: newValueStr,
      unit: unitUid,
      unitName,
    });

    expect(raw.deletedFacts).toContain(oldFactUid);
    // The value is the number as written: its UID follows from the text
    // (#28, MDR-003). Never Number() a number's UID: it is "#…", so NaN.
    const newValueUid = String(raw.returnMap?.value);
    expect(newValueUid).toBe(numberUidOf(newValueStr));
    expect(newValueUid).not.toBe(oldValueUid);
    expect(Number(raw.returnMap?.aspect)).toBe(quantAspectUid);

    // Exactly one active 5025 fact remains — new value, UoM stamped
    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(String(after[0].rh_object_uid)).toBe(newValueUid);
    expect(after[0].rh_object_name).toBe(newValueStr);
    expect(Number(after[0].uom_uid)).toBe(unitUid);
    expect(after[0].uom_name).toBe(unitName);

    // The number is a value of the kind its writing gives, exactly once
    const valueClass = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [newValueUid, QUALIFICATION_OF_REL],
    );
    expect(valueClass.length).toBe(1);
    expect(String(valueClass[0].rh_object_uid)).toBe(numberKindOf(newValueUid));
    expect(numberKindOf(newValueUid)).toBe(NUMBER_KINDS.decimals[2]);

    // Reader agrees
    const readBack = await invokeOn(quantAspectUid, "getValue");
    expect(String(readBack.returnMap?.value)).toBe(newValueUid);
  }, 30000);

  it("setValue with the same value string gives the same number and does not duplicate its classification", async () => {
    const before = await activeFacts(quantAspectUid, VALUE_REL);
    expect(before.length).toBe(1);
    const valueUid = String(before[0].rh_object_uid);

    const raw = await invokeOn(quantAspectUid, "setValue", {
      valueStr: newValueStr,
      unit: unitUid,
      unitName,
    });

    // The same text is the same number: old fact replaced by one new fact
    expect(String(raw.returnMap?.value)).toBe(valueUid);
    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(String(after[0].rh_object_uid)).toBe(valueUid);

    // The not_exists guard prevents a duplicate 1726 classification fact
    const valueClass = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [valueUid, QUALIFICATION_OF_REL],
    );
    expect(valueClass.length).toBe(1);
  }, 30000);

  it("addQuantitativeAspect with a value that exists reuses it and adds no second classification (#1138)", async () => {
    const numberUid = numberUidOf(initialValueStr);
    const classifications = () =>
      queryFacts("lh_object_uid = $1 AND rel_type_uid = $2", [
        numberUid,
        QUALIFICATION_OF_REL,
      ]);
    const before = await classifications();
    expect(before.length).toBe(1);

    const raw = await invokeOn(widgetUid, "addQuantitativeAspect", {
      aspectKindUid: temperatureKindUid,
      valueStr: initialValueStr,
      unit: unitUid,
      unitName,
    });

    const [valuation] = await activeFacts(
      Number(raw.returnMap?.aspect),
      VALUE_REL,
    );
    expect(String(valuation.rh_object_uid)).toBe(numberUid);
    expect((await classifications()).length).toBe(1);
  }, 30000);

  it("setValue without a unit writes the valuation fact with no UoM", async () => {
    const bareValueStr = `${Date.now()}.77`;
    const raw = await invokeOn(quantAspectUid, "setValue", {
      valueStr: bareValueStr,
    });

    expect(String(raw.returnMap?.value)).toBe(numberUidOf(bareValueStr));

    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(after[0].rh_object_name).toBe(bareValueStr);
    expect(after[0].uom_uid == null || Number(after[0].uom_uid) === 0).toBe(
      true,
    );
  }, 30000);

  // =====================================================================
  // #859 validate-then-swap — an invalid revision must be a no-op that
  // leaves the existing value intact (no deprecate, no garbage write)
  // =====================================================================

  it("requalify to a target that is not a qualification of the aspect's kind guard-skips, preserving the existing value (#859)", async () => {
    const before = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(before.length).toBe(1);
    const goodFactUid = Number(before[0].fact_uid);
    const goodTargetUid = Number(before[0].rh_object_uid);

    // widgetKindUid exists but has no 1726 "is a qualification of" fact —
    // pre-#859 this destroyed the good 5020 fact and wrote a garbage one.
    const raw = await invokeOn(qualifiedAspectUid, "requalify", {
      qualificationUid: widgetKindUid,
    });

    expect(raw.guardSkipped).toBe(true);
    expect(raw.createdFacts).toEqual([]);
    expect(raw.deletedFacts).toEqual([]);

    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].fact_uid)).toBe(goodFactUid);
    expect(Number(after[0].rh_object_uid)).toBe(goodTargetUid);
  }, 30000);

  it("requalify to a qualifier of a DIFFERENT aspect kind guard-skips too (#859)", async () => {
    const before = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(before.length).toBe(1);
    const goodFactUid = Number(before[0].fact_uid);

    // highUid IS a 1726 qualifier — but of priority, and the QUANTIFIED
    // aspect is classified under temperature, so the correlated join is
    // empty. Run it against the quantified aspect (which has no 5020 fact,
    // but must also not gain a garbage one).
    const raw = await invokeOn(quantAspectUid, "requalify", {
      qualificationUid: highUid,
    });

    expect(raw.guardSkipped).toBe(true);
    expect(raw.createdFacts).toEqual([]);
    expect(raw.deletedFacts).toEqual([]);

    const quantQuals = await activeFacts(quantAspectUid, QUALIFICATION_REL);
    expect(quantQuals.length).toBe(0);

    // And the qualified aspect's good fact is untouched by the whole affair
    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].fact_uid)).toBe(goodFactUid);
  }, 30000);

  it("requalify to a still-valid target keeps working after the guard (control)", async () => {
    const raw = await invokeOn(qualifiedAspectUid, "requalify", {
      qualificationUid: highUid,
    });

    expect(raw.guardSkipped).toBeUndefined();
    expect(raw.createdFacts.length).toBe(1);
    expect(raw.deletedFacts.length).toBe(1);

    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].rh_object_uid)).toBe(highUid);
  }, 30000);

  it("setValue with a text that isn't a number is refused, preserving the existing valuation (#859, #28)", async () => {
    const before = await activeFacts(quantAspectUid, VALUE_REL);
    expect(before.length).toBe(1);
    const goodFactUid = Number(before[0].fact_uid);
    const goodValueName = before[0].rh_object_name;

    // Pre-#859 this deprecated the good 5025 fact and interned a garbage
    // "not-a-number" value entity in its place; #859 skipped it silently.
    // Since #28 the call fails, saying how a number is written: the text is
    // read into a number before any step runs.
    await expect(
      invokeOn(quantAspectUid, "setValue", { valueStr: "not-a-number" }),
    ).rejects.toThrow(/isn't a number as it must be written/);

    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].fact_uid)).toBe(goodFactUid);
    expect(after[0].rh_object_name).toBe(goodValueName);

    // No garbage value entity was persisted either
    const garbage = await queryFacts(
      "lh_object_name = $1 AND rel_type_uid = $2",
      ["not-a-number", QUALIFICATION_OF_REL],
    );
    expect(garbage.length).toBe(0);
  }, 30000);

  it("setValue with an empty value is refused too (#859, #28)", async () => {
    const before = await activeFacts(quantAspectUid, VALUE_REL);
    expect(before.length).toBe(1);
    const goodFactUid = Number(before[0].fact_uid);

    await expect(
      invokeOn(quantAspectUid, "setValue", { valueStr: "" }),
    ).rejects.toThrow();

    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].fact_uid)).toBe(goodFactUid);
  }, 30000);

  it("setValue with a number keeps working after a refusal (control)", async () => {
    const controlValueStr = `${Date.now()}.99`;
    const raw = await invokeOn(quantAspectUid, "setValue", {
      valueStr: controlValueStr,
    });

    expect(raw.guardSkipped).toBeUndefined();
    expect(String(raw.returnMap?.value)).toBe(numberUidOf(controlValueStr));

    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(after[0].rh_object_name).toBe(controlValueStr);
  }, 30000);
});
