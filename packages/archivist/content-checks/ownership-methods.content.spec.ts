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
  mintIndividual,
  mintKind,
} from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";

/**
 * Ownership method set — owns / removeOwnership / getOwned / getOwner (#870)
 *
 * Envelope §9 (T2). Four thin DSL methods (2 writers + 2 readers) over rel 4907
 * "ownership", which is owner-first: `owner → 4907 → owned` (role-1 640082 owner,
 * role-2 4906 owned; verified live DB). Since #1302 the three called on the
 * owner (owns, removeOwnership, getOwned) are mounted on social entity 990157
 * (a person or an organization); getOwner, called on the owned thing, stays on
 * the universal root 730000 ("anything"). All via 2069 (instance-dispatched).
 *
 *   owns(ownedUid)          — write `$self > 4907 > $owned` (dup-guard; presentOn shape)
 *   removeOwnership(ownedUid) — delete that fact by match (removeFromLocation shape)
 *   getOwned                — `query: $self > 4907 > *`
 *   getOwner                — `query: * > 4907 > $self`
 *
 * owns is dup-guarded: a repeat call is a no-op (no second fact). returnMap
 * keys are wire API — pinned by asserts.
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot
 * (`yarn workspace @relica/archivist content:check`). It installs nothing,
 * and fails if a method is missing. A failure is a finding about dev content.
 */

const ANYTHING_UID = 730000; // getOwner's mount (universal root)
const SOCIAL_ENTITY_UID = 990157; // the owner-side methods' mount (#1302)
const PERSON_UID = 990010; // person ⊂ social entity: the owner fixture's kind parent
const PHYSICAL_OBJECT_UID = 730044; // the owned fixtures' kind parent
const OWNERSHIP_REL = 4907; // "ownership" — owner-first (owner → 4907 → owned)

const REQUIRED_METHODS = [
  { kindUid: SOCIAL_ENTITY_UID, name: "owns" },
  { kindUid: SOCIAL_ENTITY_UID, name: "removeOwnership" },
  { kindUid: SOCIAL_ENTITY_UID, name: "getOwned" },
  { kindUid: ANYTHING_UID, name: "getOwner" },
];

describe("Ownership methods — content check (#870)", () => {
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

  // Fixture ontology / individuals (shared across ordered lifecycle tests)
  let poKindUid: number; // ⊂ 730044 physical object (the owned things)
  let personKindUid: number; // ⊂ 990010 person (the owners)
  let ownerUid: number; // the owner individual
  const ownedUids: number[] = []; // three owned individuals
  let lonelyUid: number; // an individual with no ownership facts either way

  const suffix = `env870_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  const ownershipFacts = (lh: number, rh: number) =>
    queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [lh, OWNERSHIP_REL, rh],
    );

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
    // Fixture: a physical-object kind for three owned things, a person kind
    // for the owner and one lonely owner. FactService maintains the kinds'
    // lineage caches (dispatch walks them up to the 990157 / 730000 mounts).
    // ----------------------------------------------------------------
    poKindUid = await createKind(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("Asset"),
    );

    personKindUid = await createKind(
      PERSON_UID,
      "person",
      uniqueName("Holder"),
    );

    ownerUid = await createIndividual(
      personKindUid,
      uniqueName("Holder"),
      uniqueName("Owner"),
    );
    for (let i = 1; i <= 3; i++) {
      const ownedUid = await createIndividual(
        poKindUid,
        uniqueName("Asset"),
        uniqueName(`owned${i}`),
      );
      ownedUids.push(ownedUid);
    }
    lonelyUid = await createIndividual(
      personKindUid,
      uniqueName("Holder"),
      uniqueName("Lonely"),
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
  // owns — write ownership (dup-guarded)
  // =====================================================================

  it("owns writes a single owner-first 4907 fact", async () => {
    const raw = await invokeOn(ownerUid, "owns", { ownedUid: ownedUids[0] });
    // returnMap.f is the created fact (shape is resolver-dependent) — assert on DB.
    expect(raw.returnMap?.f).toBeDefined();

    const rows = await ownershipFacts(ownerUid, ownedUids[0]);
    expect(rows).toHaveLength(1);
  }, 30000);

  it("owns is idempotent — a repeat call creates no second fact (dup-guard)", async () => {
    const raw = await invokeOn(ownerUid, "owns", { ownedUid: ownedUids[0] });
    // Guard-skip: the `if:` block did not run, so no new fact was captured.
    expect(raw.returnMap?.f === undefined || raw.returnMap?.f === null).toBe(
      true,
    );

    const rows = await ownershipFacts(ownerUid, ownedUids[0]);
    expect(rows).toHaveLength(1);
  }, 30000);

  // =====================================================================
  // getOwned — what an owner owns
  // =====================================================================

  it("getOwned returns every owned entity", async () => {
    // Wire the remaining two owned entities.
    await invokeOn(ownerUid, "owns", { ownedUid: ownedUids[1] });
    await invokeOn(ownerUid, "owns", { ownedUid: ownedUids[2] });

    const raw = await invokeOn(ownerUid, "getOwned");
    const owned = raw.returnMap?.owned;
    expect(Array.isArray(owned)).toBe(true);
    expect(owned.map(Number)).toEqual(expect.arrayContaining(ownedUids));
    expect(owned.length).toBe(3);
  }, 30000);

  // =====================================================================
  // getOwner — who owns an entity
  // =====================================================================

  it("getOwner resolves the owner of an owned entity", async () => {
    const raw = await invokeOn(ownedUids[0], "getOwner");
    const owner = raw.returnMap?.owner;
    expect(Array.isArray(owner)).toBe(true);
    expect(owner.map(Number)).toEqual([ownerUid]);
  }, 30000);

  // =====================================================================
  // removeOwnership — retract ownership (delete by match)
  // =====================================================================

  it("removeOwnership deletes the ownership fact and drops it from getOwned", async () => {
    await invokeOn(ownerUid, "removeOwnership", { ownedUid: ownedUids[0] });

    const rows = await ownershipFacts(ownerUid, ownedUids[0]);
    expect(rows).toHaveLength(0);

    const raw = await invokeOn(ownerUid, "getOwned");
    const owned = (raw.returnMap?.owned ?? []).map(Number);
    expect(owned).not.toContain(ownedUids[0]);
    expect(owned.length).toBe(2);
    expect(owned).toEqual(expect.arrayContaining([ownedUids[1], ownedUids[2]]));
  }, 30000);

  // =====================================================================
  // Empty cases — an entity with no ownership either way
  // =====================================================================

  it("getOwned / getOwner on an unrelated entity return empty sets", async () => {
    const ownedRaw = await invokeOn(lonelyUid, "getOwned");
    const owned = ownedRaw.returnMap?.owned;
    expect(
      owned === undefined || (Array.isArray(owned) && owned.length === 0),
    ).toBe(true);

    const ownerRaw = await invokeOn(lonelyUid, "getOwner");
    const owner = ownerRaw.returnMap?.owner;
    expect(
      owner === undefined || (Array.isArray(owner) && owner.length === 0),
    ).toBe(true);
  }, 30000);

  // =====================================================================
  // Mounts (#1302) — only a social entity is offered the owner side
  // =====================================================================

  it("a plain physical object is not offered owns, but can be asked its owner", async () => {
    await expect(
      invokeOn(ownedUids[1], "owns", { ownedUid: ownedUids[2] }),
    ).rejects.toThrow(/No method "owns" found/);

    const raw = await invokeOn(ownedUids[1], "getOwner");
    expect((raw.returnMap?.owner ?? []).map(Number)).toEqual([ownerUid]);
  }, 30000);
});
