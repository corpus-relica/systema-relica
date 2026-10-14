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
import { e2ePool, e2eRedis, mintIndividual } from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";

/**
 * Graph-borne depiction methods — content check (#937, Capability B)
 *
 * Three instance methods (2069-wired) on 730000 (anything — operator-decided
 * mount: 5046's domain is "individual thing", so aspects/occurrences may
 * legitimately be depicted):
 *
 *   addDepiction(url)        → { image, url }   (share-everything write)
 *   linkDepiction(imageUid)  → { image }        (private helper: guarded link)
 *   getDepictions()          → { images, urls } (read side)
 *
 * Since #1327 (migration 024) linkDepiction's instance side is on individual
 * object 730067, the player of 5046's "about" (every category but relation is
 * under it); its kind side stays on anything, so a lookup on 730000 still finds it.
 *
 * addDepiction owns the 3-layer media stack (#936 shape, live-verified):
 *   image ⊂ 492043 (image data set), file ⊂ 490534 (electronic image file),
 *   urlString ⊂ 1000004341 (URL string, entity NAME IS the URL);
 *   E > 1000004332 > image (depicted first), file > 4996 > image
 *   (carrier-first), file > 1000004333 > urlString (file-first).
 *
 * Share-everything dup semantics (operator-decided): one URL = one picture =
 * one stack, ever. Reuse is STRUCTURAL, not name-based — the existing stack is
 * found by walking back from the interned URL entity (RH-anchored query +
 * fan-out hop), so it also reuses #936's legacy per-landmark stacks whose
 * image/file names are not URL-derived. Repeat call on the same entity is a
 * no-op (linkDepiction's both-ref not_exists guard); a second entity gets one
 * new 1000004332 fact onto the EXISTING image.
 *
 * #928 mint UIDs are resolved BY NAME (reseed-tolerant).
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */

const ANYTHING_UID = 730000; // mount kind (library root)
const LAKE_KIND_UID = 700080; // fixture kind (library-stable, warm lineage)

const CLASSIFICATION_REL = 1225;
const IMAGE_KIND = 492043; // image data set (library)
const FILE_KIND = 490534; // electronic image file (library)
const PRESENTATION_REL = 4996; // carrier-first: file > 4996 > image (library)

/** #928 mint UIDs are dev-DB allocations — resolved by (name, parent). */
interface MintUids {
  isDepictedIn: number; // "is depicted in" ⊂ 5046
  urlAddressOf: number; // "URL address of a physical object" ⊂ 5070
  urlString: number; // "URL string" ⊂ 910827
}

/** The three depiction methods under check (2069-wired on 730000). */
const DEPICTION_METHOD_NAMES = [
  "linkDepiction",
  "addDepiction",
  "getDepictions",
];

/** Methods that must exist on dev. */
const REQUIRED_METHODS: Array<{ kindUid: number; name: string }> =
  DEPICTION_METHOD_NAMES.map((name) => ({ kindUid: ANYTHING_UID, name }));

describe("Graph-borne depiction methods — content check (#937)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  let collectionUid: number;
  let uids: MintUids;

  // Fixture individuals
  let entityA: number;
  let entityB: number;
  let bareEntity: number;

  // Results threaded across tests
  let imageUid: number;
  let fileUid: number;
  let urlEntityUid: number;

  const suffix = `dep937_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;
  const TEST_URL = `https://media.example.test/${suffix}/hero.jpg`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  const resolveKind = async (
    name: string,
    parentUid: number,
  ): Promise<number> => {
    const res = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1146 AND lh_object_name = $1 AND rh_object_uid = $2 LIMIT 1`,
      [name, parentUid],
    );
    if (res.rows.length === 0)
      throw new Error(
        `kind not seeded: "${name}" ⊂ ${parentUid} (run the #928 mint script)`,
      );
    return Number(res.rows[0].lh_object_uid);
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

    // Resolve #928 mint UIDs by name (reseed-tolerant)
    uids = {
      isDepictedIn: await resolveKind("is depicted in", 5046),
      urlAddressOf: await resolveKind("URL address of a physical object", 5070),
      urlString: await resolveKind("URL string", 910827),
    };

    // Warm the fixture kind's lineage (dispatch walks it to the 730000 mount)
    await cacheService.lineageOf(LAKE_KIND_UID);

    // Fixtures: throwaway individuals; the media stack itself is created
    // BY addDepiction in the tests (the write path is under test).
    entityA = await createIndividual(
      LAKE_KIND_UID,
      "lake",
      uniqueName("DepictedA"),
    );
    entityB = await createIndividual(
      LAKE_KIND_UID,
      "lake",
      uniqueName("DepictedB"),
    );
    bareEntity = await createIndividual(
      LAKE_KIND_UID,
      "lake",
      uniqueName("Undepicted"),
    );
  }, 120000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (pgPool) await pgPool.end();
    if (redis) redis.disconnect();
  });

  const itWithTimeout = (
    name: string,
    fn: () => Promise<void>,
    timeout?: number,
  ) => it(name, fn, timeout ?? 30000);

  // ==================================================================
  // Registry
  // ==================================================================

  itWithTimeout(
    "defines all three methods on 730000, exactly once each",
    async () => {
      for (const name of DEPICTION_METHOD_NAMES) {
        const def = await registry.lookup(ANYTHING_UID, name);
        expect(def).toBeTruthy();
        const rows = await queryFacts(
          `rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
          [name],
        );
        expect(rows.length).toBe(1);
      }
    },
  );

  // ==================================================================
  // addDepiction — mint branch
  // ==================================================================

  itWithTimeout(
    "mints the full 3-layer stack for a fresh URL (6 facts, #936-shape orientations)",
    async () => {
      const r = await invokeOn(entityA, "addDepiction", { url: TEST_URL });

      imageUid = Number(r.returnMap?.image);
      urlEntityUid = Number(r.returnMap?.url);
      expect(imageUid).toBeGreaterThan(0);
      expect(urlEntityUid).toBeGreaterThan(0);
      expect(r.createdFacts?.length).toBe(6);

      // URL-string entity: classified 1225 → urlString kind, NAME IS the URL
      const urlCls = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [urlEntityUid, CLASSIFICATION_REL],
      );
      expect(urlCls.length).toBe(1);
      expect(Number(urlCls[0].rh_object_uid)).toBe(uids.urlString);
      expect(String(urlCls[0].lh_object_name)).toBe(TEST_URL);

      // image: classified ⊂ 492043
      const imgCls = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [imageUid, CLASSIFICATION_REL],
      );
      expect(imgCls.map((f) => Number(f.rh_object_uid))).toContain(IMAGE_KIND);

      // carrier-first: file > 4996 > image — exactly one carrier file
      const carrier = await queryFacts(
        "rel_type_uid = $1 AND rh_object_uid = $2",
        [PRESENTATION_REL, imageUid],
      );
      expect(carrier.length).toBe(1);
      fileUid = Number(carrier[0].lh_object_uid);

      // file: classified ⊂ 490534
      const fileCls = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [fileUid, CLASSIFICATION_REL],
      );
      expect(fileCls.map((f) => Number(f.rh_object_uid))).toContain(FILE_KIND);

      // file-first: file > 1000004333 > urlString
      const addr = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [fileUid, uids.urlAddressOf, urlEntityUid],
      );
      expect(addr.length).toBe(1);

      // depicted-entity first: E > 1000004332 > image
      const link = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [entityA, uids.isDepictedIn, imageUid],
      );
      expect(link.length).toBe(1);
    },
    60000,
  );

  // ==================================================================
  // addDepiction — dup semantics (share-everything)
  // ==================================================================

  itWithTimeout(
    "same entity + same URL re-invoke is a complete no-op (0 facts, same image)",
    async () => {
      const r = await invokeOn(entityA, "addDepiction", { url: TEST_URL });
      expect(r.createdFacts?.length ?? 0).toBe(0);
      expect(Number(r.returnMap?.image)).toBe(imageUid);
      expect(Number(r.returnMap?.url)).toBe(urlEntityUid);

      // still exactly one stack + one link in the DB
      const links = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [entityA, uids.isDepictedIn],
      );
      expect(links.length).toBe(1);
      const carriers = await queryFacts(
        "rel_type_uid = $1 AND rh_object_uid = $2",
        [PRESENTATION_REL, imageUid],
      );
      expect(carriers.length).toBe(1);
    },
  );

  itWithTimeout(
    "second entity + same URL reuses the whole stack (exactly 1 new fact: the link)",
    async () => {
      const r = await invokeOn(entityB, "addDepiction", { url: TEST_URL });
      expect(r.createdFacts?.length).toBe(1);
      expect(Number(r.returnMap?.image)).toBe(imageUid); // SHARED image
      expect(Number(r.returnMap?.url)).toBe(urlEntityUid); // SHARED url entity

      const link = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [entityB, uids.isDepictedIn, imageUid],
      );
      expect(link.length).toBe(1);

      // no second image/file/url minted for this URL
      const urlEntities = await queryFacts(
        "lh_object_name = $1 AND rel_type_uid = $2",
        [TEST_URL, CLASSIFICATION_REL],
      );
      expect(urlEntities.length).toBe(1);
      const carriers = await queryFacts(
        "rel_type_uid = $1 AND rh_object_uid = $2",
        [PRESENTATION_REL, imageUid],
      );
      expect(carriers.length).toBe(1);
    },
  );

  itWithTimeout(
    "linkDepiction is directly invocable and duplicate-safe",
    async () => {
      // re-linking an already-linked pair: no-op
      const rDup = await invokeOn(entityB, "linkDepiction", { imageUid });
      expect(rDup.createdFacts?.length ?? 0).toBe(0);
      expect(Number(rDup.returnMap?.image)).toBe(imageUid);

      // linking a fresh pair writes exactly the one fact
      const rNew = await invokeOn(bareEntity, "linkDepiction", { imageUid });
      expect(rNew.createdFacts?.length).toBe(1);
      const link = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
        [bareEntity, uids.isDepictedIn, imageUid],
      );
      expect(link.length).toBe(1);
    },
  );

  // ==================================================================
  // getDepictions — read side
  // ==================================================================

  itWithTimeout(
    "getDepictions returns images + URL entities (3-hop correlated walk)",
    async () => {
      const r = await invokeOn(entityA, "getDepictions");
      expect(r.returnMap?.images).toEqual([imageUid]);
      // uid currency = RH of the last positive statement = the URL-string
      // entity, whose NAME is the URL itself
      expect(r.returnMap?.urls).toEqual([urlEntityUid]);
    },
  );

  itWithTimeout(
    "getDepictions round-trips for the second (reusing) entity too",
    async () => {
      const r = await invokeOn(entityB, "getDepictions");
      expect(r.returnMap?.images).toEqual([imageUid]);
      expect(r.returnMap?.urls).toEqual([urlEntityUid]);
    },
  );

  itWithTimeout(
    "getDepictions is empty for an entity with no depictions",
    async () => {
      // bareEntity got a direct linkDepiction above — use a fresh individual
      const fresh = await createIndividual(
        LAKE_KIND_UID,
        "lake",
        uniqueName("NeverDepicted"),
      );
      const r = await invokeOn(fresh, "getDepictions");
      expect(r.returnMap?.images ?? []).toEqual([]);
      expect(r.returnMap?.urls ?? []).toEqual([]);
    },
  );
});
