import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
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
import { ConceptService } from "../src/concept/concept.service";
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
 * Occurrence composition readers — getSubOccurrences / getWholeOccurrence (#869)
 *
 * Envelope §9 (T2). Two thin DSL query readers mounted on the occurrence root
 * 193671 via 2069 (instance-dispatched). They complement the `addPart` writer
 * (rel 1254, "composition of an occurrence"), which writes `part → 1254 → whole`
 * (LH=part, RH=whole; verified add-part.e2e.spec.ts).
 *
 *   getSubOccurrences() — the parts of this whole:  `query: * > 1254 > $self`
 *   getWholeOccurrence() — the whole(s) this is part of: `query: $self > 1254 > *`
 *
 * Both return the raw query-result array (symmetric, lossless — matches the
 * issue's literal query spec and the getVersions reader precedent). A whole has
 * many parts; a part typically has one whole (single-element array).
 * returnMap keys (`parts`, `whole`) are wire API — pinned by asserts.
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot
 * (`yarn workspace @relica/archivist content:check`). It installs nothing,
 * and fails if a method is missing. A failure is a finding about dev content.
 */

const OCCURRENCE_UID = 193671; // method mount (occurrence root)
const IS_PART_OF_REL = 1254; // composition of an occurrence (part → whole)

const REQUIRED_METHODS = [
  { kindUid: OCCURRENCE_UID, name: "getSubOccurrences" },
  { kindUid: OCCURRENCE_UID, name: "getWholeOccurrence" },
];

describe("Occurrence composition readers — content check (#869)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  let collectionUid: number;

  // Fixture ontology / individuals (shared across ordered tests)
  let wholeKindUid: number; // ⊂ 193671 occurrence
  let partKindUid: number; // ⊂ 193671 occurrence
  let wholeUid: number; // a whole-occurrence individual
  const partUids: number[] = []; // sub-occurrence individuals wired into wholeUid
  let orphanPartUid: number; // a part-kind individual with NO 1254 fact (leaf)

  const suffix = `env869_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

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

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    await pgPool.query("SELECT 1");
    await redis.connect();
    await redis.ping();

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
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
    gellishBaseService = new GellishBaseService(graphService, cacheService);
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

    const conceptService = new ConceptService(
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

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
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
      conceptService as any,
      graphService,
      passthroughResolution as any,
      typeDetector,
    );

    // ----------------------------------------------------------------
    // Fixture ontology: whole + part occurrence kinds (both ⊂ 193671).
    // FactService maintains their lineage caches.
    // ----------------------------------------------------------------
    wholeKindUid = await createKind(
      OCCURRENCE_UID,
      "occurrence",
      uniqueName("AssemblyProcess"),
    );
    partKindUid = await createKind(
      OCCURRENCE_UID,
      "occurrence",
      uniqueName("AssemblyStep"),
    );

    // The whole occurrence + three sub-occurrences wired part → 1254 → whole.
    wholeUid = await createIndividual(
      wholeKindUid,
      uniqueName("AssemblyProcess"),
      uniqueName("TheAssembly"),
    );
    for (let i = 1; i <= 3; i++) {
      const partUid = await createIndividual(
        partKindUid,
        uniqueName("AssemblyStep"),
        uniqueName(`step${i}`),
      );
      await createFact(
        partUid,
        uniqueName(`step${i}`),
        IS_PART_OF_REL,
        "is a part of",
        wholeUid,
        uniqueName("TheAssembly"),
      );
      partUids.push(partUid);
    }

    // A leaf part-kind individual with NO 1254 fact (empty-result case).
    orphanPartUid = await createIndividual(
      partKindUid,
      uniqueName("AssemblyStep"),
      uniqueName("orphanStep"),
    );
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
  // getSubOccurrences — parts of a whole
  // =====================================================================

  it("getSubOccurrences returns all three sub-occurrences of the whole", async () => {
    const raw = await invokeOn(wholeUid, "getSubOccurrences");
    const parts = raw.returnMap?.parts;
    expect(Array.isArray(parts)).toBe(true);
    expect(parts.map(Number)).toEqual(expect.arrayContaining(partUids));
    expect(parts.length).toBe(3);
  }, 30000);

  it("getSubOccurrences on a leaf occurrence (no parts) returns an empty set", async () => {
    const raw = await invokeOn(orphanPartUid, "getSubOccurrences");
    const parts = raw.returnMap?.parts;
    // Empty query result — either an empty array or no key; both mean "no parts".
    expect(
      parts === undefined || (Array.isArray(parts) && parts.length === 0),
    ).toBe(true);
  }, 30000);

  // =====================================================================
  // getWholeOccurrence — the whole a part belongs to
  // =====================================================================

  it("getWholeOccurrence returns the whole for each sub-occurrence", async () => {
    for (const partUid of partUids) {
      const raw = await invokeOn(partUid, "getWholeOccurrence");
      const whole = raw.returnMap?.whole;
      expect(Array.isArray(whole)).toBe(true);
      expect(whole.map(Number)).toEqual([wholeUid]);
    }
  }, 30000);

  it("getWholeOccurrence on an orphan occurrence (not a part) returns an empty set", async () => {
    const raw = await invokeOn(orphanPartUid, "getWholeOccurrence");
    const whole = raw.returnMap?.whole;
    expect(
      whole === undefined || (Array.isArray(whole) && whole.length === 0),
    ).toBe(true);
  }, 30000);
});
