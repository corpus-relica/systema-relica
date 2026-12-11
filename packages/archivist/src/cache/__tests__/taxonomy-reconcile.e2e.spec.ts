import { LastDefinitionError } from "../../fact/grounding";
import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { FactService } from "../../fact/fact.service";
import { CacheService, lineageKey, subtypesKey } from "../cache.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { UIDService } from "../../uid/uid.service";
import { EntityService } from "../../entity/entity.service";
import { EntityRetrievalService } from "../../entity-retrieval/entity-retrieval.service";
import { checkTaxonomyInvariant } from "../taxonomy-invariant";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { Uid } from "@relica/types";

/**
 * #1047: every write path that creates, deletes or changes a 1146/1726 fact
 * leaves the lineage and subtypes caches equal to what Postgres implies.
 * Each test builds a small taxonomy under its own fresh kind and checks the
 * invariant over that kind's cone after exercising one path.
 */
const PHYSICAL_OBJECT = "730044";
const ASPECT = "790229";
const SPECIALIZATION = "1146";
const QUALIFICATION = "1726";
const COLLECTION_OF_FACTS = "970178";

describe("taxonomy caches follow every write path — E2E (#1047)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let linearization: LinearizationService;
  let cache: CacheService;
  let factService: FactService;
  let entityService: EntityService;
  let gellishBaseService: GellishBaseService;
  let entityRetrieval: EntityRetrievalService;

  const uniqueName = (prefix: string) =>
    `${prefix}_tax_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  /** A kind under `parentUid`, created through FactService.submitBinaryFacts. */
  const kind = async (prefix: string, parentUid: Uid) =>
    (
      await mintKind(factService, {
        name: uniqueName(prefix),
        parentUid,
        relTypeUid: SPECIALIZATION,
      })
    ).uid;

  /** A second supertype for an existing kind. */
  const alsoSubtype = (lh: Uid, rh: Uid) =>
    insertFacts(factService, [
      { lh_object_uid: lh, rel_type_uid: SPECIALIZATION, rh_object_uid: rh },
    ]);

  /** The fact that makes `lh` a subtype of `rh`. */
  const taxonomyFact = async (lh: Uid, rh: Uid): Promise<Uid> => {
    const { rows } = await pgPool.query(
      "SELECT fact_uid FROM facts WHERE lh_object_uid = $1 AND rh_object_uid = $2 AND rel_type_uid IN ('1146', '1726')",
      [lh, rh],
    );
    return rows[0].fact_uid;
  };

  const factCount = async (uid: Uid): Promise<number> => {
    const { rows } = await pgPool.query(
      "SELECT count(*)::int AS n FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1",
      [uid],
    );
    return rows[0].n;
  };

  const expectInvariant = async (uids: Uid[]) =>
    expect(await checkTaxonomyInvariant(uids, cache, linearization)).toEqual(
      [],
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();

    graphService = new GraphServicePg(new ConfigService());
    linearization = new LinearizationService(graphService, null as any);
    cache = new CacheService(redis, linearization);
    gellishBaseService = new GellishBaseService(graphService, cache);
    (linearization as any).gellishBaseService = gellishBaseService;

    const uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    factService = new FactService(
      graphService,
      gellishBaseService,
      cache,
      { deleteEntity: jest.fn() } as any,
      uidService,
      { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
      { executeQuery: jest.fn() } as any,
    );
    entityService = new EntityService(graphService, cache, gellishBaseService);
    entityRetrieval = new EntityRetrievalService(
      cache,
      graphService,
      factService,
    );
  }, 15000);

  afterAll(async () => {
    await (graphService as any)?.pgPool?.end?.();
    redis?.disconnect();
    await pgPool?.end();
  });

  describe("insert paths", () => {
    it("FactService.submitBinaryFacts: a chain of kinds", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const b = await kind("B", a);

      const rootLineage = await cache.lineageOf(root);
      expect(rootLineage[0]).toBe(root);
      expect(rootLineage).toContain(PHYSICAL_OBJECT);
      expect(await cache.lineageOf(b)).toEqual([b, a, ...rootLineage]);
      expect((await cache.allDescendantsOf(root)).sort()).toEqual(
        [a, b].sort(),
      );
      await expectInvariant([root]);
    });

    it("FactService.submitBinaryFact (single): a new kind", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const created = await factService.submitBinaryFact(
        {
          lh_object_uid: "1",
          lh_object_name: uniqueName("Single"),
          rel_type_uid: SPECIALIZATION,
          rh_object_uid: root,
        },
        null,
      );
      const uid = created.lh_object_uid;

      expect(await cache.lineageOf(uid)).toEqual([
        uid,
        ...(await cache.lineageOf(root)),
      ]);
      expect(await cache.hasSubtype(root, uid)).toBe(true);
      await expectInvariant([root]);
    });

    it("FactService.relateByTriple: a second parent, in C3 order", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const b = await kind("B", root);
      const child = await kind("Child", a);

      await factService.relateByTriple(
        child,
        SPECIALIZATION,
        b,
        undefined,
        null,
      );

      const lineage = await cache.lineageOf(child);
      expect(lineage.slice(0, 4)).toEqual([child, a, b, root]);
      expect(await cache.hasSubtype(b, child)).toBe(true);
      await expectInvariant([root]);
    });

    it("parent order: the deeper parent first, whatever the insertion order (#1059)", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const shallow = await kind("Shallow", root);
      const mid = await kind("Mid", root);
      const deep = await kind("Deep", mid);

      // shallow first, then deep
      const first = await kind("First", shallow);
      await factService.relateByTriple(
        first,
        SPECIALIZATION,
        deep,
        undefined,
        null,
      );
      // deep first, then shallow
      const second = await kind("Second", deep);
      await factService.relateByTriple(
        second,
        SPECIALIZATION,
        shallow,
        undefined,
        null,
      );

      const tail = [deep, mid, shallow, root];
      expect((await cache.lineageOf(first)).slice(0, 5)).toEqual([
        first,
        ...tail,
      ]);
      expect((await cache.lineageOf(second)).slice(0, 5)).toEqual([
        second,
        ...tail,
      ]);
      await expectInvariant([root]);
    });

    it("parent order: across categories, the category get_entity_category reports comes first (#1059)", async () => {
      const aspectBranch = await kind("AspectBranch", ASPECT);
      const deepAspect = await kind("DeepAspect", aspectBranch);
      const shallowPhysical = await kind("ShallowPhysical", PHYSICAL_OBJECT);

      // the deeper aspect parent first, then the physical-object one
      const child = await kind("Child", deepAspect);
      await factService.relateByTriple(
        child,
        SPECIALIZATION,
        shallowPhysical,
        undefined,
        null,
      );

      const lineage = await cache.lineageOf(child);
      expect(lineage.slice(0, 2)).toEqual([child, shallowPhysical]);
      // physical object outranks aspect, so dispatch meets its root first
      expect(lineage.indexOf(PHYSICAL_OBJECT)).toBeLessThan(
        lineage.indexOf(ASPECT),
      );
      expect(await gellishBaseService._getCategoryInternal(child)).toBe(
        "physical object",
      );
      await expectInvariant([aspectBranch, shallowPhysical]);
    });

    it("a 1726 qualification joins the taxonomy like a specialization", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const value = (
        await mintKind(factService, {
          name: uniqueName("Value"),
          parentUid: root,
          relTypeUid: QUALIFICATION,
          relTypeName: "is a qualification of",
        })
      ).uid;

      expect((await cache.lineageOf(value)).slice(0, 2)).toEqual([value, root]);
      await expectInvariant([root]);
    });

    // #30: a number's UID is its written value ("#34E-1"), never digits. A
    // cache that reads UIDs as numbers drops it (NaN) with no error.
    it("a # number joins its kind's lineage and cone like any other value", async () => {
      const ONE_DECIMAL = "928233"; // rational number with one decimal
      // #22: a number no library holds (Gellish 2020 has 77.1).
      const number = "#987651E-1";
      await insertFacts(factService, [
        {
          lh_object_uid: number,
          lh_object_name: "98765.1",
          rel_type_uid: QUALIFICATION,
          rel_type_name: "is a qualification of",
          rh_object_uid: ONE_DECIMAL,
        },
      ]);

      const lineage = await cache.lineageOf(number);
      expect(lineage.slice(0, 2)).toEqual([number, ONE_DECIMAL]);
      expect(lineage).toContain("730000");
      expect(await redis.lrange(lineageKey(number), 0, -1)).toEqual(lineage);
      expect(await cache.allDescendantsOf(ONE_DECIMAL)).toContain(number);
      expect(await redis.sismember(subtypesKey(ONE_DECIMAL), number)).toBe(1);
      await expectInvariant([number]);
    });

    it("a new parent above a kind with descendants reaches the whole subtree", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const b = await kind("B", a);
      const leaf = await kind("Leaf", b);
      const extra = await kind("Extra", root);

      await factService.relateByTriple(
        a,
        SPECIALIZATION,
        extra,
        undefined,
        null,
      );

      expect(await cache.lineageOf(leaf)).toContain(extra);
      expect((await cache.allDescendantsOf(extra)).sort()).toEqual(
        [a, b, leaf].sort(),
      );
      await expectInvariant([root]);
    });
  });

  describe("delete paths", () => {
    /** A seeded kind with subtypes and no instances (#1042). */
    const seededKind = async (): Promise<Uid> => {
      const { rows } = await pgPool.query(`
        SELECT k.lh_object_uid AS uid
        FROM facts k
        WHERE k.rel_type_uid = '1146'
          AND EXISTS (SELECT 1 FROM facts c WHERE c.rel_type_uid = '1146' AND c.rh_object_uid = k.lh_object_uid)
          AND NOT EXISTS (SELECT 1 FROM facts i WHERE i.rel_type_uid = '1225' AND i.rh_object_uid = k.lh_object_uid)
        ORDER BY k.fact_uid
        LIMIT 1`);
      return rows[0].uid;
    };

    it("deleting the only runtime fact on a seeded kind leaves its caches intact (#1042)", async () => {
      const seeded = await seededKind();
      const lineage = await cache.lineageOf(seeded);
      const subtypes = (await cache.allDescendantsOf(seeded)).sort();
      expect(lineage.length).toBeGreaterThan(1);

      const instance = await mintIndividual(factService, {
        name: uniqueName("Instance"),
        kindUid: seeded,
      });
      await factService.deleteFact(instance.factUid, null);

      expect(await cache.lineageOf(seeded)).toEqual(lineage);
      expect((await cache.allDescendantsOf(seeded)).sort()).toEqual(subtypes);
    });

    it("deleteFact: removing one of two parents", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const b = await kind("B", root);
      const child = await kind("Child", a);
      await factService.relateByTriple(
        child,
        SPECIALIZATION,
        b,
        undefined,
        null,
      );

      await factService.deleteFact(await taxonomyFact(child, b), null);

      expect(await cache.lineageOf(child)).not.toContain(b);
      expect(await cache.hasSubtype(b, child)).toBe(false);
      await expectInvariant([root, b]);
    });

    it("deleteFact: a kind with descendants keeps its last parent (#810); moved, its cone follows", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const other = await kind("Other", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const b = await kind("B", a);
      const leaf = await kind("Leaf", b);
      const before = await cache.lineageOf(leaf);

      await expect(
        factService.deleteFact(await taxonomyFact(a, root), null),
      ).rejects.toBeInstanceOf(LastDefinitionError);
      expect(await cache.lineageOf(leaf)).toEqual(before);

      await factService.relateByTriple(
        a,
        SPECIALIZATION,
        other,
        undefined,
        null,
      );
      await factService.deleteFact(await taxonomyFact(a, root), null);

      expect((await cache.lineageOf(leaf)).slice(0, 4)).toEqual([
        leaf,
        b,
        a,
        other,
      ]);
      expect(await cache.allDescendantsOf(root)).toEqual([]);
      expect(await cache.allDescendantsOf(other)).toEqual(
        expect.arrayContaining([a, b, leaf]),
      );
      await expectInvariant([root, other, a]);
    });

    it("deleteFact: removing the only parent of a kind nothing else mentions", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);

      await factService.deleteFact(await taxonomyFact(a, root), null);

      expect(await cache.lineageOf(a)).toEqual([]);
      expect(await cache.allDescendantsOf(root)).toEqual([]);
      await expectInvariant([root, a]);
    });

    it("deleteFact: removing a 1726", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const value = (
        await mintKind(factService, {
          name: uniqueName("Value"),
          parentUid: root,
          relTypeUid: QUALIFICATION,
          relTypeName: "is a qualification of",
        })
      ).uid;

      await factService.deleteFact(await taxonomyFact(value, root), null);

      expect(await cache.lineageOf(value)).toEqual([]);
      expect(await cache.hasSubtype(root, value)).toBe(false);
      await expectInvariant([root]);
    });

    it("unrelateByTriple: removing a parent", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const b = await kind("B", root);
      const child = await kind("Child", a);
      await factService.relateByTriple(
        child,
        SPECIALIZATION,
        b,
        undefined,
        null,
      );

      const result = await factService.unrelateByTriple(
        child,
        SPECIALIZATION,
        b,
        null,
      );

      expect(result.success).toBe(true);
      expect(await cache.hasSubtype(b, child)).toBe(false);
      await expectInvariant([root, b]);
    });

    it("EntityService.deleteEntity: its facts go from Postgres and its subtypes lose it", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const other = await kind("Other", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const b = await kind("B", a);
      // B keeps a parent once A goes: a delete may not leave it undefined (#810).
      await factService.relateByTriple(
        b,
        SPECIALIZATION,
        other,
        undefined,
        null,
      );
      const leaf = await kind("Leaf", b);
      await mintIndividual(factService, {
        name: uniqueName("Instance"),
        kindUid: a,
      });

      const result = await entityService.deleteEntity(a, null);

      expect(result.deletedFacts).toHaveLength(3); // parent, child, instance
      expect(await factCount(a)).toBe(0);
      expect(await cache.lineageOf(a)).toEqual([]);
      expect((await cache.lineageOf(b)).slice(0, 2)).toEqual([b, other]);
      expect((await cache.lineageOf(leaf)).slice(0, 3)).toEqual([
        leaf,
        b,
        other,
      ]);
      expect(await cache.allDescendantsOf(root)).toEqual([]);
      expect(await cache.allDescendantsOf(a)).toEqual([]);
      await expectInvariant([root, a, b, other]);
    });

    // The leaf sits in the collection too: a leaf outside it would be cut
    // off from the root, which refuses the delete (#1073).
    it("deleteCollection with delete_facts: the collection taxonomy facts leave the caches", async () => {
      const collection = await mintIndividual(factService, {
        name: uniqueName("Collection"),
        kindUid: COLLECTION_OF_FACTS,
      });
      const root = await kind("Root", PHYSICAL_OBJECT);
      const inCollection = (
        await mintKind(factService, {
          name: uniqueName("Collected"),
          parentUid: root,
          collectionUid: collection.uid,
        })
      ).uid;
      const leaf = (
        await mintKind(factService, {
          name: uniqueName("Leaf"),
          parentUid: inCollection,
          collectionUid: collection.uid,
        })
      ).uid;

      const result = await entityRetrieval.deleteCollection(
        collection.uid,
        null,
      );

      expect(result.success).toBe(true);
      expect(await cache.lineageOf(inCollection)).toEqual([]);
      expect(await cache.lineageOf(leaf)).toEqual([]);
      expect(await cache.allDescendantsOf(root)).toEqual([]);
      await expectInvariant([root, inCollection]);
    });
  });

  describe("update paths", () => {
    // The child keeps a second supertype, so the swap cuts nothing off from
    // the root, which would be refused (#1073).
    it("FactService.upsertFact: FactPanel direction swap on a 1146 (#837)", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const parent = await kind("Parent", root);
      const child = await kind("Child", parent);
      await alsoSubtype(child, root);
      const factUid = await taxonomyFact(child, parent);

      await factService.upsertFact(
        factUid,
        { lh_object_uid: parent, rh_object_uid: child },
        null,
      );

      expect(await cache.lineageOf(child)).not.toContain(parent);
      expect(await cache.lineageOf(parent)).toContain(child);
      expect(await cache.hasSubtype(parent, child)).toBe(false);
      await expectInvariant([root, parent, child]);
    });

    // A keeps a second supertype, so leaving the taxonomy cuts nothing off
    // from the root, which would be refused (#1073).
    it("FactService.upsertFact: relation-type swap off the taxonomy and back (#838)", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      await alsoSubtype(a, PHYSICAL_OBJECT);
      const leaf = await kind("Leaf", a);
      const factUid = await taxonomyFact(a, root);

      await factService.upsertFact(factUid, { rel_type_uid: "1225" }, null);

      expect(await cache.lineageOf(a)).not.toContain(root);
      expect(await cache.lineageOf(leaf)).not.toContain(root);
      expect(await cache.allDescendantsOf(root)).toEqual([]);
      await expectInvariant([root, a]);

      await factService.upsertFact(
        factUid,
        { rel_type_uid: SPECIALIZATION },
        null,
      );

      expect((await cache.lineageOf(leaf)).slice(0, 3)).toEqual([
        leaf,
        a,
        root,
      ]);
      await expectInvariant([root, a]);
    });

    it("FactService.upsertFactsBatch: reparenting a kind with descendants", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const from = await kind("From", root);
      const to = await kind("To", root);
      const moved = await kind("Moved", from);
      const leaf = await kind("Leaf", moved);

      const result = await factService.upsertFactsBatch(
        [{ fact_uid: await taxonomyFact(moved, from), rh_object_uid: to }],
        null,
      );

      expect(result.failed).toEqual([]);
      expect(await cache.lineageOf(leaf)).toContain(to);
      expect(await cache.lineageOf(leaf)).not.toContain(from);
      expect(await cache.allDescendantsOf(from)).toEqual([]);
      await expectInvariant([root, from, to]);
    });

    it("an edit that leaves the triple alone reconciles nothing", async () => {
      const root = await kind("Root", PHYSICAL_OBJECT);
      const a = await kind("A", root);
      const reconcile = jest.spyOn(cache, "reconcile");

      await factService.upsertFact(
        await taxonomyFact(a, root),
        { partial_definition: "edited" },
        null,
      );

      expect(reconcile).toHaveBeenCalledWith([]);
      reconcile.mockRestore();
    });
  });
});
