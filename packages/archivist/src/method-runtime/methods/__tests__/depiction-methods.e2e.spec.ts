import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { MethodAuthorService } from '../../method-author.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';
import { ConceptService } from '../../../concept/concept.service';
import { TypeDetectorService } from '../../resolution/type-detector';
import { ResolvedResult } from '../../resolution/resolution.types';
import type { ParamDef, MethodReturnEntry } from '@relica/websocket-contracts';

/**
 * Graph-borne depiction methods — E2E (#937, Capability B)
 *
 * Three instance methods (2069-wired) on 730000 (anything — operator-decided
 * mount: 5046's domain is "individual thing", so aspects/occurrences may
 * legitimately be depicted):
 *
 *   addDepiction(url)        → { image, url }   (share-everything write)
 *   linkDepiction(imageUid)  → { image }        (private helper: guarded link)
 *   getDepictions()          → { images, urls } (read side)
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
 * The definitions are authored via MethodAuthorService in beforeAll with an
 * update-if-different guard (#859 envelope pattern) and intentionally LEFT IN
 * THE DB: running this suite IS the deploy/reconcile path. #928 mint UIDs are
 * resolved BY NAME (reseed-tolerant).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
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

/**
 * The three method definitions (single source of truth for #937 Capability B).
 * returnMap keys and params[].name strings are wire API — pinned below.
 */
const buildMethodSpecs = (
  u: MintUids,
): Array<{
  name: string;
  params: ParamDef[];
  returns: MethodReturnEntry[];
  description: string;
  dsl: string;
}> => [
  {
    name: 'linkDepiction',
    params: [
      { name: 'imageUid', type: 'uid', required: true, description: 'Existing image-content entity (⊂ 492043) this entity is depicted in' },
    ],
    returns: [{ key: 'image', description: 'The image-content entity UID (echoed; link written only if absent)' }],
    description: 'Link this entity as depicted in an EXISTING image (1000004332, depicted-entity first). Duplicate-safe: no-ops if the link already exists. Helper for addDepiction; callable directly when the image entity is already known.',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $image = $imageUid.$imageName',
      `let $links = query: $selfRef > ${u.isDepictedIn} > $image`,
      'if: $links not_exists',
      `  $selfRef > ${u.isDepictedIn} > $image`,
      'return:',
      '  image: $image',
    ].join('\n'),
  },
  {
    name: 'addDepiction',
    params: [
      { name: 'url', type: 'string', required: true, description: 'Image URL. One URL = one picture = one image/file/url-string stack, ever (share-everything interning). NOTE: URLs containing a comma are not supported (DSL nameExpr parsing).' },
    ],
    returns: [
      { key: 'image', description: 'The image-content entity this entity is now depicted in (minted or reused)' },
      { key: 'url', description: 'The interned URL-string entity (its name IS the URL)' },
    ],
    description: 'Depict this entity in an image at the given URL, minting the full 3-layer media stack (image ⊂ 492043, file ⊂ 490534 carrying it via 4996, URL string ⊂ 1000004341 addressed via 1000004333) — or reusing the existing stack when the URL is already in the graph (structural lookup from the interned URL entity, so legacy stacks are reused too). Repeat invocation on the same entity+URL is a no-op.',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $urlStringKind = ${u.urlString}`,
      `let $imageKind = ${IMAGE_KIND}`,
      `let $fileKind = ${FILE_KIND}`,
      // Intern the URL entity by name (its name IS the URL — load-bearing)
      'let $urlRef = findOrNew($url, 1225, $urlStringKind)',
      'let $newImage = new(image at $url)',
      'let $newFile = new(file at $url)',
      // Structural reuse: walk back from the URL entity (name-agnostic)
      `let $files = query: * > ${u.urlAddressOf} > $urlRef`,
      `let $images = query: $files > ${PRESENTATION_REL} > *`,
      'let $existingImage = first($images)',
      'if: $images not_exists',
      `  $urlRef > 1225 > $urlStringKind`,
      `  $newImage > 1225 > $imageKind`,
      `  $newFile > 1225 > $fileKind`,
      `  $newFile > ${PRESENTATION_REL} > $newImage`,
      `  $newFile > ${u.urlAddressOf} > $urlRef`,
      '  let $image = invoke: linkDepiction($selfRef, imageUid=$newImage)',
      'if: $images exists',
      '  let $image = invoke: linkDepiction($selfRef, imageUid=$existingImage)',
      'return:',
      '  image: $image',
      '  url: $urlRef',
    ].join('\n'),
  },
  {
    name: 'getDepictions',
    params: [],
    returns: [
      { key: 'images', description: 'Image-content entity UIDs this entity is depicted in (1000004332 targets)' },
      { key: 'urls', description: 'URL-string entity UIDs of those images (entity name IS the URL); an image without a carrier/URL contributes nothing here' },
    ],
    description: 'Read the images this entity is depicted in (1000004332) and their URLs (via the carrier file: 4996 back to the file, 1000004333 out to the URL string, whose entity name is the URL).',
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $images = query: $selfRef > ${u.isDepictedIn} > *`,
      'let $urls = query:',
      `  $selfRef > ${u.isDepictedIn} > ?1`,
      `  ?2 > ${PRESENTATION_REL} > ?1`,
      `  ?2 > ${u.urlAddressOf} > ?3`,
      'return:',
      '  images: $images',
      '  urls: $urls',
    ].join('\n'),
  },
];

describe('Graph-borne depiction methods — E2E (#937)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  let collectionUid: number;
  let uids: MintUids;
  let methodSpecs: ReturnType<typeof buildMethodSpecs>;

  // Fixture individuals
  let entityA: number;
  let entityB: number;
  let bareEntity: number;

  // Results threaded across tests
  let imageUid: number;
  let fileUid: number;
  let urlEntityUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `dep937_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;
  const TEST_URL = `https://media.example.test/${suffix}/hero.jpg`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  const resolveKind = async (name: string, parentUid: number): Promise<number> => {
    const res = await pgPool.query(
      `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1146 AND lh_object_name = $1 AND rh_object_uid = $2 LIMIT 1`,
      [name, parentUid],
    );
    if (res.rows.length === 0) throw new Error(`kind not seeded: "${name}" ⊂ ${parentUid} (run the #928 mint script)`);
    return Number(res.rows[0].lh_object_uid);
  };

  const createIndividual = async (kindUid: number, kindName: string, name: string): Promise<number> => {
    const entityUid = (await uidService.reserveEntityUID(1))[0];
    const factUid = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 1225, 'is classified as a', $4, $5, $6)`,
      [factUid, entityUid, name, kindUid, kindName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${entityUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    createdEntityUids.push(entityUid);
    return entityUid;
  };

  /** Author-or-update on 730000 (update-if-different, #859 envelope pattern). */
  const ensureMethod = async (spec: ReturnType<typeof buildMethodSpecs>[number]): Promise<void> => {
    const existing = await registry.lookup(ANYTHING_UID, spec.name);
    if (existing) {
      if (existing.definition !== spec.dsl && existing.entityUid) {
        await authorService.updateDefinition(existing.entityUid, {
          dsl: spec.dsl,
          params: spec.params,
          returns: spec.returns,
          description: spec.description,
        });
      }
      return;
    }
    await authorService.defineMethod(
      spec.name,
      ANYTHING_UID,
      spec.params,
      spec.dsl,
      spec.returns,
      spec.description,
      false, // instance-dispatched (2069-wired)
    );
  };

  const invokeOn = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const result: ResolvedResult = await runtime.invoke(entityUid, methodName, params, [collectionUid]);
    const raw = unwrap(result);
    if (raw?.createdFacts?.length) createdFactUids.push(...raw.createdFacts.map(Number));
    return raw;
  };

  beforeAll(async () => {
    pgPool = new Pool({ host: 'localhost', port: 5432, user: 'postgres', password: 'password', database: 'postgres' });
    redis = new Redis({ host: 'localhost', port: 6379, password: 'redis', lazyConnect: true });

    try {
      await pgPool.query('SELECT 1');
    } catch (err) {
      console.warn('Skipping E2E: PostgreSQL unavailable.', (err as Error).message);
      return;
    }
    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn('Skipping E2E: Redis unavailable.', (err as Error).message);
      return;
    }

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: no collection found.');
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

      const linearizationService = new LinearizationService(graphService, null as any);
      cacheService = new CacheService(redis, linearizationService);
      const gellishBaseService = new GellishBaseService(graphService, cacheService);
      (linearizationService as any).gellishBaseService = gellishBaseService;

      uidService = new UIDService(graphService);
      await uidService.onModuleInit();

      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        { deleteEntity: jest.fn() } as any,
        uidService,
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      const conceptService = new ConceptService(graphService, cacheService, gellishBaseService);
      const typeDetector = new TypeDetectorService(graphService, cacheService);
      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      const interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);

      const defKindUid = await registry.resolveMethodDefKindUid();
      if (!defKindUid) {
        console.warn('Skipping E2E: Relica method definition kind not found');
        return;
      }

      const passthroughResolution = {
        resolve: async (raw: any): Promise<ResolvedResult> => ({ type: 'passthrough', raw }),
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

      authorService = new MethodAuthorService(registry, factService, uidService, graphService);

      // Resolve #928 mint UIDs by name (reseed-tolerant)
      uids = {
        isDepictedIn: await resolveKind('is depicted in', 5046),
        urlAddressOf: await resolveKind('URL address of a physical object', 5070),
        urlString: await resolveKind('URL string', 910827),
      };

      // Warm the fixture kind's lineage (dispatch walks it to the 730000 mount)
      await cacheService.lineageOf(LAKE_KIND_UID);

      // Author the three depiction methods on 730000 (idempotent, left in
      // DB — the definitions ARE the deliverable).
      methodSpecs = buildMethodSpecs(uids);
      for (const spec of methodSpecs) {
        await ensureMethod(spec);
      }

      // Fixtures: throwaway individuals; the media stack itself is created
      // BY addDepiction in the tests (the write path is under test).
      entityA = await createIndividual(LAKE_KIND_UID, 'lake', uniqueName('DepictedA'));
      entityB = await createIndividual(LAKE_KIND_UID, 'lake', uniqueName('DepictedB'));
      bareEntity = await createIndividual(LAKE_KIND_UID, 'lake', uniqueName('Undepicted'));

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: setup failed.', (err as Error).message);
    }
  }, 120000);

  afterAll(async () => {
    if (pgPool) {
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(`DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`, [createdFactUids]);
        } catch { /* ignore */ }
      }
      for (const uid of createdEntityUids) {
        try {
          await pgPool.query(`DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`, [uid]);
        } catch { /* ignore */ }
        if (redis) {
          try {
            await redis.del(`rlc:entity:${uid}:subtypes`);
            await redis.del(`rlc:entity:${uid}:lineage`);
            await redis.del(`rlc:entity:${uid}:facts`);
          } catch { /* ignore */ }
        }
      }
      await pgPool.end();
    }
    if (redis) redis.disconnect();
  });

  const itIfReady = (name: string, fn: () => Promise<void>, timeout?: number) =>
    it(name, async () => {
      if (!servicesReady) {
        console.warn(`skipped (services not ready): ${name}`);
        return;
      }
      await fn();
    }, timeout ?? 30000);

  // ==================================================================
  // Authoring / registry
  // ==================================================================

  itIfReady('authors all three methods on 730000, exactly once each', async () => {
    for (const spec of buildMethodSpecs(uids)) {
      const def = await registry.lookup(ANYTHING_UID, spec.name);
      expect(def).toBeTruthy();
      expect(def!.definition).toBe(spec.dsl);
      const rows = await queryFacts(
        `rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
        [spec.name],
      );
      expect(rows.length).toBe(1);
    }
  });

  itIfReady('ensureMethod is idempotent (re-run authors nothing new)', async () => {
    for (const spec of buildMethodSpecs(uids)) {
      await ensureMethod(spec);
      const rows = await queryFacts(
        `rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
        [spec.name],
      );
      expect(rows.length).toBe(1);
    }
  });

  // ==================================================================
  // addDepiction — mint branch
  // ==================================================================

  itIfReady('mints the full 3-layer stack for a fresh URL (6 facts, #936-shape orientations)', async () => {
    const r = await invokeOn(entityA, 'addDepiction', { url: TEST_URL });

    imageUid = Number(r.returnMap?.image);
    urlEntityUid = Number(r.returnMap?.url);
    expect(imageUid).toBeGreaterThan(0);
    expect(urlEntityUid).toBeGreaterThan(0);
    expect(r.createdFacts?.length).toBe(6);

    // URL-string entity: classified 1225 → urlString kind, NAME IS the URL
    const urlCls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [urlEntityUid, CLASSIFICATION_REL]);
    expect(urlCls.length).toBe(1);
    expect(Number(urlCls[0].rh_object_uid)).toBe(uids.urlString);
    expect(String(urlCls[0].lh_object_name)).toBe(TEST_URL);

    // image: classified ⊂ 492043
    const imgCls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [imageUid, CLASSIFICATION_REL]);
    expect(imgCls.map((f) => Number(f.rh_object_uid))).toContain(IMAGE_KIND);

    // carrier-first: file > 4996 > image — exactly one carrier file
    const carrier = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [PRESENTATION_REL, imageUid]);
    expect(carrier.length).toBe(1);
    fileUid = Number(carrier[0].lh_object_uid);

    // file: classified ⊂ 490534
    const fileCls = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [fileUid, CLASSIFICATION_REL]);
    expect(fileCls.map((f) => Number(f.rh_object_uid))).toContain(FILE_KIND);

    // file-first: file > 1000004333 > urlString
    const addr = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [fileUid, uids.urlAddressOf, urlEntityUid]);
    expect(addr.length).toBe(1);

    // depicted-entity first: E > 1000004332 > image
    const link = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [entityA, uids.isDepictedIn, imageUid]);
    expect(link.length).toBe(1);

    createdEntityUids.push(imageUid, fileUid, urlEntityUid);
  }, 60000);

  // ==================================================================
  // addDepiction — dup semantics (share-everything)
  // ==================================================================

  itIfReady('same entity + same URL re-invoke is a complete no-op (0 facts, same image)', async () => {
    const r = await invokeOn(entityA, 'addDepiction', { url: TEST_URL });
    expect(r.createdFacts?.length ?? 0).toBe(0);
    expect(Number(r.returnMap?.image)).toBe(imageUid);
    expect(Number(r.returnMap?.url)).toBe(urlEntityUid);

    // still exactly one stack + one link in the DB
    const links = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [entityA, uids.isDepictedIn]);
    expect(links.length).toBe(1);
    const carriers = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [PRESENTATION_REL, imageUid]);
    expect(carriers.length).toBe(1);
  });

  itIfReady('second entity + same URL reuses the whole stack (exactly 1 new fact: the link)', async () => {
    const r = await invokeOn(entityB, 'addDepiction', { url: TEST_URL });
    expect(r.createdFacts?.length).toBe(1);
    expect(Number(r.returnMap?.image)).toBe(imageUid); // SHARED image
    expect(Number(r.returnMap?.url)).toBe(urlEntityUid); // SHARED url entity

    const link = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [entityB, uids.isDepictedIn, imageUid]);
    expect(link.length).toBe(1);

    // no second image/file/url minted for this URL
    const urlEntities = await queryFacts('lh_object_name = $1 AND rel_type_uid = $2', [TEST_URL, CLASSIFICATION_REL]);
    expect(urlEntities.length).toBe(1);
    const carriers = await queryFacts('rel_type_uid = $1 AND rh_object_uid = $2', [PRESENTATION_REL, imageUid]);
    expect(carriers.length).toBe(1);
  });

  itIfReady('linkDepiction is directly invocable and duplicate-safe', async () => {
    // re-linking an already-linked pair: no-op
    const rDup = await invokeOn(entityB, 'linkDepiction', { imageUid });
    expect(rDup.createdFacts?.length ?? 0).toBe(0);
    expect(Number(rDup.returnMap?.image)).toBe(imageUid);

    // linking a fresh pair writes exactly the one fact
    const rNew = await invokeOn(bareEntity, 'linkDepiction', { imageUid });
    expect(rNew.createdFacts?.length).toBe(1);
    const link = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3', [bareEntity, uids.isDepictedIn, imageUid]);
    expect(link.length).toBe(1);
  });

  // ==================================================================
  // getDepictions — read side
  // ==================================================================

  itIfReady('getDepictions returns images + URL entities (3-hop correlated walk)', async () => {
    const r = await invokeOn(entityA, 'getDepictions');
    expect(r.returnMap?.images).toEqual([imageUid]);
    // uid currency = RH of the last positive statement = the URL-string
    // entity, whose NAME is the URL itself
    expect(r.returnMap?.urls).toEqual([urlEntityUid]);
  });

  itIfReady('getDepictions round-trips for the second (reusing) entity too', async () => {
    const r = await invokeOn(entityB, 'getDepictions');
    expect(r.returnMap?.images).toEqual([imageUid]);
    expect(r.returnMap?.urls).toEqual([urlEntityUid]);
  });

  itIfReady('getDepictions is empty for an entity with no depictions', async () => {
    // bareEntity got a direct linkDepiction above — use a fresh individual
    const fresh = await createIndividual(LAKE_KIND_UID, 'lake', uniqueName('NeverDepicted'));
    const r = await invokeOn(fresh, 'getDepictions');
    expect(r.returnMap?.images ?? []).toEqual([]);
    expect(r.returnMap?.urls ?? []).toEqual([]);
  });
});
