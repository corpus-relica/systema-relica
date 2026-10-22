import { Pool } from "pg";
import Redis from "ioredis";
import {
  DELETE_DENIED_MESSAGE,
  DeleteScope,
} from "@relica/websocket-contracts";
import { FactService } from "../fact.service";
import { ConceptService } from "../../concept/concept.service";
import { EntityRetrievalService } from "../../entity-retrieval/entity-retrieval.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CutOffError } from "../grounding";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #1073: a delete or an edit may not cut a thing off from 730000 "anything".
 * A thing is grounded when its 1146/1726 chain reaches the root, or a kind it
 * is classified as does. #810 already refuses leaving a thing with no
 * defining fact, so these fixtures keep one: a kind that is also classified
 * stays defined (and grounded) when its supertype link goes, while
 * everything below it loses its route.
 *
 * Real services against the file's clone. The caller owns collection `own`;
 * collection `hidden` is not visible to it.
 */
describe("deletes and edits that would cut things off — E2E (#1073)", () => {
  const PHYSICAL_OBJECT = 730044;
  const SPECIALIZATION = 1146;
  const CLASSIFICATION = 1225;
  /** Library kind defined only by a 5277, so already cut off (#1207). */
  const ALREADY_CUT_OFF = 491346;
  const token = `cutoff${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let conceptService: ConceptService;
  let entityRetrieval: EntityRetrievalService;
  let own: number;
  let hidden: number;
  let scope: DeleteScope;
  let n = 0;

  const name = (label: string) => `${token} ${label}`;

  const factRow = async (factUid: number) =>
    (await pgPool.query("SELECT * FROM facts WHERE fact_uid = $1", [factUid]))
      .rows[0];

  /**
   * Root ← Collected ← Leaf, all kinds of physical object in `own`; Fido is
   * a Leaf (in `fidoIn`). With `classified`, Collected is also classified
   * as a Root.
   */
  async function tree(opts: { classified?: boolean; fidoIn?: number } = {}) {
    const tag = `${++n}`;
    const root = await mintKind(factService, {
      name: name(`root ${tag}`),
      parentUid: PHYSICAL_OBJECT,
      collectionUid: own,
    });
    const collected = await mintKind(factService, {
      name: name(`collected ${tag}`),
      parentUid: root.uid,
      collectionUid: own,
    });
    const leaf = await mintKind(factService, {
      name: name(`leaf ${tag}`),
      parentUid: collected.uid,
      collectionUid: own,
    });
    const fido = await mintIndividual(factService, {
      name: name(`Fido ${tag}`),
      kindUid: leaf.uid,
      collectionUid: opts.fidoIn ?? own,
    });
    if (opts.classified) {
      await insertFacts(factService, [
        {
          lh_object_uid: collected.uid,
          rel_type_uid: CLASSIFICATION,
          rh_object_uid: root.uid,
          collection_uid: own,
        },
      ]);
    }
    return { tag, root, collected, leaf, fido };
  }

  const cutOff = (...names: string[]) =>
    new CutOffError(
      `This would cut ${names.map((n) => `"${n}"`).join(", ")} off from "anything" (730000): ` +
        (names.length === 1
          ? "none of its supertypes or classifications would lead there any more. Give it a new one first."
          : "none of their supertypes or classifications would lead there any more. Give them new ones first."),
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    factService = services.factService;
    conceptService = services.conceptService;
    entityRetrieval = services.entityRetrieval;

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE collection_uid IS NOT NULL AND collection_uid > 0
       ORDER BY collection_uid LIMIT 2`,
    );
    [own, hidden] = collections.rows.map((row) => Number(row.collection_uid));
    scope = {
      visibleCollections: [own],
      writableCollections: [own],
      isAdmin: false,
    };
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("fact deletes", () => {
    it("refuses a supertype link whose loss cuts off what is below", async () => {
      const { collected, tag } = await tree({ classified: true });

      const refusal = factService.deleteFact(collected.factUid, scope);

      await expect(refusal).rejects.toBeInstanceOf(CutOffError);
      await expect(refusal).rejects.toThrow(name(`leaf ${tag}`));
      await expect(refusal).rejects.toThrow(name(`Fido ${tag}`));
      expect(await factRow(collected.factUid)).toBeDefined();
    });

    it("denies opaquely when a thing it would cut off is hidden", async () => {
      const { collected } = await tree({ classified: true, fidoIn: hidden });

      await expect(
        factService.deleteFact(collected.factUid, scope),
      ).rejects.toThrow(DELETE_DENIED_MESSAGE);
      expect(await factRow(collected.factUid)).toBeDefined();
    });

    it("refuses an internal caller too, naming everything", async () => {
      const { collected, tag } = await tree({
        classified: true,
        fidoIn: hidden,
      });

      const refusal = factService.deleteFact(collected.factUid, null);

      await expect(refusal).rejects.toBeInstanceOf(CutOffError);
      await expect(refusal).rejects.toThrow(name(`Fido ${tag}`));
    });

    it("lets a link go while another supertype still leads to the root", async () => {
      const { collected } = await tree();
      await insertFacts(factService, [
        {
          lh_object_uid: collected.uid,
          rel_type_uid: SPECIALIZATION,
          rh_object_uid: PHYSICAL_OBJECT,
          collection_uid: own,
        },
      ]);

      await expect(
        factService.deleteFact(collected.factUid, scope),
      ).resolves.toMatchObject({ result: "success" });
    });

    it("lets an already cut-off kind lose a link", async () => {
      const stray = await mintKind(factService, {
        name: name("stray"),
        parentUid: ALREADY_CUT_OFF,
        collectionUid: own,
      });
      await insertFacts(factService, [
        {
          lh_object_uid: stray.uid,
          rel_type_uid: 1726,
          rh_object_uid: ALREADY_CUT_OFF,
          collection_uid: own,
        },
      ]);

      await expect(
        factService.deleteFact(stray.factUid, scope),
      ).resolves.toMatchObject({ result: "success" });
    });

    it("judges a batch as a whole: a thing it removes entirely is no loss", async () => {
      const { leaf, fido } = await tree();

      const results = await factService.deleteFacts(
        [leaf.factUid, fido.factUid],
        scope,
      );

      expect(results).toEqual([
        expect.objectContaining({ result: "success" }),
        expect.objectContaining({ result: "success" }),
      ]);
    });

    it("refuses a batch before deleting anything", async () => {
      const { collected, leaf } = await tree({ classified: true });
      const other = await mintKind(factService, {
        name: name("other"),
        parentUid: PHYSICAL_OBJECT,
        collectionUid: own,
      });

      await expect(
        factService.deleteFacts([other.factUid, collected.factUid], scope),
      ).rejects.toBeInstanceOf(CutOffError);
      expect(await factRow(other.factUid)).toBeDefined();
      expect(await factRow(leaf.factUid)).toBeDefined();
    });
  });

  describe("entity deletes", () => {
    it("refuses deleting a kind when what is below it would be cut off", async () => {
      const { collected, leaf, root, tag } = await tree();
      // Leaf stays defined (#810) through a classification of its own.
      await insertFacts(factService, [
        {
          lh_object_uid: leaf.uid,
          rel_type_uid: CLASSIFICATION,
          rh_object_uid: root.uid,
          collection_uid: own,
        },
      ]);

      await expect(
        conceptService.deleteEntity(collected.uid, scope),
      ).rejects.toThrow(cutOff(name(`Fido ${tag}`)));
      expect(await factRow(collected.factUid)).toBeDefined();
    });
  });

  describe("collection drops and empties", () => {
    const COLLECTION_OF_FACTS = 970178;

    /**
     * A collection holding Collected's supertype link; Root and Leaf live
     * in `own`. An admin who sees both drops it.
     */
    async function collectionTree() {
      const collection = await mintIndividual(factService, {
        name: name(`collection ${++n}`),
        kindUid: COLLECTION_OF_FACTS,
      });
      const root = await mintKind(factService, {
        name: name(`root ${n}`),
        parentUid: PHYSICAL_OBJECT,
        collectionUid: own,
      });
      const collected = await mintKind(factService, {
        name: name(`collected ${n}`),
        parentUid: root.uid,
        collectionUid: collection.uid,
      });
      // Collected stays defined in `own` (#810), so only the route is lost.
      await insertFacts(factService, [
        {
          lh_object_uid: collected.uid,
          rel_type_uid: CLASSIFICATION,
          rh_object_uid: root.uid,
          collection_uid: own,
        },
      ]);
      const leaf = await mintKind(factService, {
        name: name(`leaf ${n}`),
        parentUid: collected.uid,
        collectionUid: own,
      });
      const admin: DeleteScope = {
        visibleCollections: [own, collection.uid],
        writableCollections: [own],
        isAdmin: true,
        defaultCollectionId: own,
      };
      return { collection, collected, leaf, admin, tag: `${n}` };
    }

    it("refuses a drop that would cut things off", async () => {
      const { collection, collected, admin, tag } = await collectionTree();

      const result = await entityRetrieval.deleteCollection(
        collection.uid,
        admin,
      );

      expect(result).toEqual({
        success: false,
        error: cutOff(name(`leaf ${tag}`)).message,
      });
      expect(await factRow(collected.factUid)).toBeDefined();
    });

    it("refuses an internal caller's drop too", async () => {
      const { collection } = await collectionTree();

      const result = await entityRetrieval.deleteCollection(
        collection.uid,
        null,
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/off from "anything"/);
    });

    it("says so in the references answer, before anyone tries", async () => {
      const { collection, admin, tag } = await collectionTree();

      const references = await entityRetrieval.getCollectionReferences(
        collection.uid,
        admin,
      );

      expect(references.refusal).toBe(cutOff(name(`leaf ${tag}`)).message);
    });

    it("refuses an empty that would cut things off", async () => {
      const { collection, admin } = await collectionTree();

      await expect(
        entityRetrieval.emptyCollection(collection.uid, admin),
      ).rejects.toBeInstanceOf(CutOffError);
    });

    it("denies opaquely when what would be cut off is hidden", async () => {
      const { collection } = await collectionTree();
      const sees: DeleteScope = {
        visibleCollections: [collection.uid],
        writableCollections: [],
        isAdmin: true,
      };

      const result = await entityRetrieval.deleteCollection(
        collection.uid,
        sees,
      );

      expect(result).toEqual({ success: false, error: DELETE_DENIED_MESSAGE });
    });
  });

  describe("fact edits", () => {
    it("refuses moving a supertype link off the taxonomy (FactPanel, #838)", async () => {
      const { collected, tag } = await tree();

      const refusal = factService.upsertFact(
        collected.factUid,
        { rel_type_uid: CLASSIFICATION },
        scope,
      );

      await expect(refusal).rejects.toBeInstanceOf(CutOffError);
      await expect(refusal).rejects.toThrow(name(`leaf ${tag}`));
      expect(Number((await factRow(collected.factUid)).rel_type_uid)).toBe(
        SPECIALIZATION,
      );
    });

    it("refuses a direction swap that leaves the child no route (#837)", async () => {
      const { collected, leaf, tag } = await tree();

      await expect(
        factService.upsertFact(
          leaf.factUid,
          { lh_object_uid: collected.uid, rh_object_uid: leaf.uid },
          scope,
        ),
      ).rejects.toThrow(cutOff(name(`leaf ${tag}`)));
    });

    it("allows re-parenting by edit", async () => {
      const { collected, leaf } = await tree();

      await factService.upsertFact(
        collected.factUid,
        { rh_object_uid: PHYSICAL_OBJECT },
        scope,
      );

      expect(Number((await factRow(collected.factUid)).rh_object_uid)).toBe(
        PHYSICAL_OBJECT,
      );
      expect(await factRow(leaf.factUid)).toBeDefined();
    });

    it("judges a batch of edits as a whole, not in its order", async () => {
      const { collected, leaf, root } = await tree();

      // Alone, the first edit would cut Leaf off; the second puts Leaf
      // straight under Root.
      const result = await factService.upsertFactsBatch(
        [
          { fact_uid: collected.factUid, rel_type_uid: CLASSIFICATION },
          { fact_uid: leaf.factUid, rh_object_uid: root.uid },
        ],
        scope,
      );

      expect(result.failed).toEqual([]);
      expect(result.successful).toHaveLength(2);
    });

    it("refuses a batch of edits before writing any", async () => {
      const { collected, leaf } = await tree();

      await expect(
        factService.upsertFactsBatch(
          [
            { fact_uid: leaf.factUid, partial_definition: "edited" },
            { fact_uid: collected.factUid, rel_type_uid: CLASSIFICATION },
          ],
          scope,
        ),
      ).rejects.toBeInstanceOf(CutOffError);
      expect((await factRow(leaf.factUid)).partial_definition).not.toBe(
        "edited",
      );
    });
  });
});
