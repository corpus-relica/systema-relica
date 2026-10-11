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
 * Document version lifecycle — newVersion + version readers (#863)
 *
 * Envelope §5 document lifecycle model: a document is a stable **work** node
 * (information) that **5444-includes** its **version slices** (append-only),
 * ordered by **1393** succession. Each slice carries a frozen status aspect
 * (set separately, via addQualifiedAspect — newVersion is status-agnostic).
 *
 * Three instance methods (2069-wired) dispatching on the information root
 * 970002:
 *
 *   newVersion(sliceKindUid, sliceName) — mint a slice, 5444-include it under
 *     the work (append-only), and 1393-chain it to the current head (absent
 *     for the first slice). Status-agnostic.
 *   getVersions()        — the work's included version slices (5444 targets)
 *   getCurrentVersion()  — the 1393-head slice (the one no other slice succeeds)
 *
 * Task 0 (prerequisite): the possessor-side aspect methods are wired to
 * 730044/790123, which information does not reach. On dev they are also
 * mounted on 730067 (individual object — an ancestor of information:
 * information → aspect → individual object), so any information individual
 * can carry a status aspect. The first test checks that mount.
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */

const INFORMATION_UID = 970002; // method mount for the 3 lifecycle methods
const INDIVIDUAL_OBJECT_UID = 730067; // Task-0 aspect-method mount point
const ASPECT_ROOT_UID = 790229;
const DOCUMENT_UID = 490211; // the work + slice kind
const NOTE_UID = 490217; // throwaway note kind (proves Task-0 mount)

const INCLUDES_REL = 5444; // work → slice (append-only inclusion)
const SUCCESSION_REL = 1393; // newer-slice → older-slice
const CLASSIFICATION_REL = 1225;
const QUALIFICATION_REL = 5020; // is qualified as
const QUALIFICATION_OF_REL = 1726; // is a qualification of
const POSSESSION_REL = 1727; // has as aspect

/**
 * Methods that must exist on dev: the three lifecycle methods on 970002, the
 * four aspect methods mounted on 730067 (Task 0), the possessor-side
 * addQualifiedAspect on 730044, and the getQualification reader on 790229
 * used to read back each slice's status.
 */
const REQUIRED_METHODS: Array<{ kindUid: number; name: string }> = [
  { kindUid: INFORMATION_UID, name: "newVersion" },
  { kindUid: INFORMATION_UID, name: "getVersions" },
  { kindUid: INFORMATION_UID, name: "getCurrentVersion" },
  { kindUid: INDIVIDUAL_OBJECT_UID, name: "addQualifiedAspect" },
  { kindUid: INDIVIDUAL_OBJECT_UID, name: "addQuantitativeAspect" },
  { kindUid: INDIVIDUAL_OBJECT_UID, name: "removeAspect" },
  { kindUid: INDIVIDUAL_OBJECT_UID, name: "getAspects" },
  { kindUid: 730044, name: "addQualifiedAspect" },
  { kindUid: ASPECT_ROOT_UID, name: "getQualification" },
];

describe("Document version lifecycle — content check (#863)", () => {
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

  // Fixture ontology
  let reviewStatusKindUid: number; // ⊂ 790229 aspect
  let inProgressUid: number; // qualification ⊂ review status
  let underReviewUid: number; // qualification ⊂ review status

  // Fixture individuals / lifecycle state (shared across ordered tests)
  let workUid: number; // a document (490211) individual
  let slice1Uid: number;
  let slice2Uid: number;
  let slice1StatusAspectUid: number;
  let slice2StatusAspectUid: number;

  const suffix = `env863_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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
      conceptService as any,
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
    // Fixture ontology: a review-status aspect kind + two qualifications.
    // FactService maintains their lineage caches.
    // ----------------------------------------------------------------
    reviewStatusKindUid = await createKind(
      ASPECT_ROOT_UID,
      "aspect",
      uniqueName("review status"),
    );
    inProgressUid = await createKind(
      reviewStatusKindUid,
      uniqueName("review status"),
      uniqueName("in progress"),
    );
    underReviewUid = await createKind(
      reviewStatusKindUid,
      uniqueName("review status"),
      uniqueName("under review"),
    );
    await createFact(
      inProgressUid,
      uniqueName("in progress"),
      QUALIFICATION_OF_REL,
      "is a qualification of",
      reviewStatusKindUid,
      uniqueName("review status"),
    );
    await createFact(
      underReviewUid,
      uniqueName("under review"),
      QUALIFICATION_OF_REL,
      "is a qualification of",
      reviewStatusKindUid,
      uniqueName("review status"),
    );

    // The work: a document (490211) individual
    workUid = await createIndividual(
      DOCUMENT_UID,
      "document",
      uniqueName("TheWork"),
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
  // Task 0 proof: aspect methods reachable from an information individual
  // =====================================================================

  it("addQualifiedAspect dispatches on an information individual after the 730067 mount", async () => {
    // A throwaway note (490217) individual — information, not a physical object.
    const noteUid = await createIndividual(
      NOTE_UID,
      "note",
      uniqueName("scratchNote"),
    );

    const raw = await invokeOn(noteUid, "addQualifiedAspect", {
      aspectKindUid: reviewStatusKindUid,
      qualificationUid: inProgressUid,
    });

    const aspectUid = Number(raw.returnMap?.aspect);
    expect(aspectUid).toBeGreaterThan(0);

    // The status aspect was actually written: a 5020 fact to in-progress
    const qualFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [aspectUid, QUALIFICATION_REL],
    );
    expect(qualFacts.length).toBe(1);
    expect(Number(qualFacts[0].rh_object_uid)).toBe(inProgressUid);

    // ...and the note possesses it (1727)
    const possessionFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [noteUid, POSSESSION_REL, aspectUid],
    );
    expect(possessionFacts.length).toBe(1);
  }, 30000);

  // =====================================================================
  // newVersion — first slice (no succession)
  // =====================================================================

  it("newVersion mints slice 1, 5444-includes it, and writes NO 1393 (first slice)", async () => {
    const raw = await invokeOn(workUid, "newVersion", {
      sliceKindUid: DOCUMENT_UID,
      sliceName: uniqueName("v1"),
    });

    slice1Uid = Number(raw.returnMap?.newSlice);
    expect(slice1Uid).toBeGreaterThan(0);

    // newSlice is the first return key (non-destructured capture contract)
    expect(Object.keys(raw.returnMap)[0]).toBe("newSlice");

    // The slice is classified under the document kind
    const classRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [slice1Uid, CLASSIFICATION_REL],
    );
    expect(classRows.length).toBe(1);
    expect(Number(classRows[0].rh_object_uid)).toBe(DOCUMENT_UID);

    // work > 5444 > slice1 exists (and the inclusion fact UID is returned)
    const inclusionRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [workUid, INCLUDES_REL, slice1Uid],
    );
    expect(inclusionRows.length).toBe(1);
    expect(Number(raw.returnMap.inclusion)).toBe(
      Number(inclusionRows[0].fact_uid),
    );

    // No 1393 succession fact references slice1 (first slice)
    const successionRows = await queryFacts(
      "rel_type_uid = $1 AND (lh_object_uid = $2 OR rh_object_uid = $2)",
      [SUCCESSION_REL, slice1Uid],
    );
    expect(successionRows.length).toBe(0);
    expect(raw.returnMap.succession).toBeUndefined();
  }, 30000);

  it("addQualifiedAspect sets slice 1 status to in-progress (slice is information)", async () => {
    const raw = await invokeOn(slice1Uid, "addQualifiedAspect", {
      aspectKindUid: reviewStatusKindUid,
      qualificationUid: inProgressUid,
    });
    slice1StatusAspectUid = Number(raw.returnMap?.aspect);
    expect(slice1StatusAspectUid).toBeGreaterThan(0);

    const qualFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [slice1StatusAspectUid, QUALIFICATION_REL],
    );
    expect(qualFacts.length).toBe(1);
    expect(Number(qualFacts[0].rh_object_uid)).toBe(inProgressUid);
  }, 30000);

  // =====================================================================
  // newVersion — second slice (append-only + succession)
  // =====================================================================

  it("newVersion mints slice 2, keeps BOTH 5444 facts (append-only), and chains slice2 > 1393 > slice1", async () => {
    const raw = await invokeOn(workUid, "newVersion", {
      sliceKindUid: DOCUMENT_UID,
      sliceName: uniqueName("v2"),
    });

    slice2Uid = Number(raw.returnMap?.newSlice);
    expect(slice2Uid).toBeGreaterThan(0);
    expect(slice2Uid).not.toBe(slice1Uid);

    // Append-only: both inclusion facts present
    const inclusionRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = ANY($3::bigint[])",
      [workUid, INCLUDES_REL, [slice1Uid, slice2Uid]],
    );
    const includedSlices = inclusionRows.map((r) => Number(r.rh_object_uid));
    expect(includedSlices).toEqual(
      expect.arrayContaining([slice1Uid, slice2Uid]),
    );
    expect(inclusionRows.length).toBe(2);

    // slice2 > 1393 > slice1 (succession fact returned)
    const successionRows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [slice2Uid, SUCCESSION_REL, slice1Uid],
    );
    expect(successionRows.length).toBe(1);
    expect(Number(raw.returnMap.succession)).toBe(
      Number(successionRows[0].fact_uid),
    );
  }, 30000);

  it("addQualifiedAspect sets slice 2 status to under-review", async () => {
    const raw = await invokeOn(slice2Uid, "addQualifiedAspect", {
      aspectKindUid: reviewStatusKindUid,
      qualificationUid: underReviewUid,
    });
    slice2StatusAspectUid = Number(raw.returnMap?.aspect);
    expect(slice2StatusAspectUid).toBeGreaterThan(0);

    const qualFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [slice2StatusAspectUid, QUALIFICATION_REL],
    );
    expect(qualFacts.length).toBe(1);
    expect(Number(qualFacts[0].rh_object_uid)).toBe(underReviewUid);
  }, 30000);

  // =====================================================================
  // Readers
  // =====================================================================

  it("getCurrentVersion returns slice 2 (the 1393-head)", async () => {
    const raw = await invokeOn(workUid, "getCurrentVersion");
    expect(Number(raw.returnMap?.current)).toBe(slice2Uid);
  }, 30000);

  it("getVersions returns both slice 1 and slice 2", async () => {
    const raw = await invokeOn(workUid, "getVersions");
    const versions = raw.returnMap?.versions;
    expect(Array.isArray(versions)).toBe(true);
    expect(versions.map(Number)).toEqual(
      expect.arrayContaining([slice1Uid, slice2Uid]),
    );
    expect(versions.length).toBe(2);
  }, 30000);

  // =====================================================================
  // Status-per-slice: each slice's frozen status is independently resolvable
  // =====================================================================

  it("status at slice 1 is in-progress and at slice 2 is under-review (per-slice frozen status)", async () => {
    const s1 = await invokeOn(slice1StatusAspectUid, "getQualification");
    expect(Number(s1.returnMap?.qualification)).toBe(inProgressUid);

    const s2 = await invokeOn(slice2StatusAspectUid, "getQualification");
    expect(Number(s2.returnMap?.qualification)).toBe(underReviewUid);
  }, 30000);
});
