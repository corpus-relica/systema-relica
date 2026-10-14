import { Pool } from "pg";
import Redis from "ioredis";
import { DeleteScope } from "@relica/websocket-contracts";
import { FactService } from "../fact.service";
import { ConceptService } from "../../concept/concept.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { LastDefinitionError } from "../grounding";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #810: deleting a thing's last defining fact (1146/1225/1726 or a subtype)
 * is refused while other facts still mention the thing; one of several may
 * go, a duplicate row may go, and a delete that removes everything about the
 * thing is allowed. Defining facts count in every collection.
 *
 * Real services against the file's clone. The caller owns collection `own`;
 * collection `hidden` is not visible to it.
 */
describe("deleting a last defining fact — E2E (#810)", () => {
  const PHYSICAL_OBJECT = 730044;
  const ARTEFACT = 730063;
  const token = `ground${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let conceptService: ConceptService;
  let own: number;
  let hidden: number;
  let scope: DeleteScope;

  const name = (label: string) => `${token} ${label}`;

  const kindOf = (label: string, parentUid = PHYSICAL_OBJECT) =>
    mintKind(factService, {
      name: name(label),
      parentUid,
      collectionUid: own,
    });

  const exists = async (factUid: number) =>
    (await pgPool.query("SELECT 1 FROM facts WHERE fact_uid = $1", [factUid]))
      .rowCount === 1;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    factService = services.factService;
    conceptService = services.conceptService;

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

  it("refuses a kind's only supertype while its individual mentions it", async () => {
    const gizmo = await kindOf("gizmo");
    await mintIndividual(factService, {
      name: name("my gizmo"),
      kindUid: gizmo.uid,
      collectionUid: own,
    });

    await expect(factService.deleteFact(gizmo.factUid, scope)).rejects.toThrow(
      new LastDefinitionError(
        `"${name("gizmo")}" would be left without a supertype or classification. Add its new one first, or delete the whole thing.`,
      ),
    );
    expect(await exists(gizmo.factUid)).toBe(true);
  });

  it("refuses an individual's only classification while a fact mentions it", async () => {
    const kind = await kindOf("widget");
    const one = await mintIndividual(factService, {
      name: name("widget one"),
      kindUid: kind.uid,
      collectionUid: own,
    });
    const two = await mintIndividual(factService, {
      name: name("widget two"),
      kindUid: kind.uid,
      collectionUid: own,
    });
    await insertFacts(factService, [
      {
        lh_object_uid: one.uid,
        rel_type_uid: 1190,
        rh_object_uid: two.uid,
        collection_uid: own,
      },
    ]);

    await expect(
      factService.deleteFact(one.factUid, scope),
    ).rejects.toBeInstanceOf(LastDefinitionError);
    expect(await exists(one.factUid)).toBe(true);
  });

  it("lets one of two supertypes go", async () => {
    const gadget = await kindOf("gadget");
    const [second] = await insertFacts(factService, [
      {
        lh_object_uid: gadget.uid,
        lh_object_name: name("gadget"),
        rel_type_uid: 1146,
        rel_type_name: "is a specialization of",
        rh_object_uid: ARTEFACT,
        collection_uid: own,
      },
    ]);
    await mintIndividual(factService, {
      name: name("my gadget"),
      kindUid: gadget.uid,
      collectionUid: own,
    });

    await expect(
      factService.deleteFact(gadget.factUid, scope),
    ).resolves.toMatchObject({ result: "success" });
    expect(await exists(Number(second.fact_uid))).toBe(true);
  });

  it("counts a defining fact the caller can't see", async () => {
    const doohickey = await kindOf("doohickey");
    await insertFacts(factService, [
      {
        lh_object_uid: doohickey.uid,
        lh_object_name: name("doohickey"),
        rel_type_uid: 1146,
        rel_type_name: "is a specialization of",
        rh_object_uid: ARTEFACT,
        collection_uid: hidden,
      },
    ]);
    await mintIndividual(factService, {
      name: name("my doohickey"),
      kindUid: doohickey.uid,
      collectionUid: own,
    });

    await expect(
      factService.deleteFact(doohickey.factUid, scope),
    ).resolves.toMatchObject({ result: "success" });
  });

  it("lets a duplicate row go", async () => {
    const thingummy = await kindOf("thingummy");
    // The same supertype again, written by a caller who sees only `hidden`
    // (the duplicate rule looks only where the writer can see).
    const [copy] = await factService
      .submitBinaryFacts(
        [
          {
            lh_object_uid: thingummy.uid,
            lh_object_name: name("thingummy"),
            rel_type_uid: 1146,
            rel_type_name: "is a specialization of",
            rh_object_uid: PHYSICAL_OBJECT,
            collection_uid: hidden,
          },
        ],
        {
          visibleCollections: [hidden],
          writableCollections: [hidden],
          isAdmin: false,
        },
      )
      .then((r: any) => r.facts);
    await mintIndividual(factService, {
      name: name("my thingummy"),
      kindUid: thingummy.uid,
      collectionUid: own,
    });

    await expect(
      factService.deleteFact(thingummy.factUid, scope),
    ).resolves.toMatchObject({ result: "success" });
    expect(await exists(Number(copy.fact_uid))).toBe(true);
  });

  it("lets a thing nothing else mentions go entirely", async () => {
    const lonely = await kindOf("lonely");

    await expect(
      factService.deleteFact(lonely.factUid, scope),
    ).resolves.toMatchObject({ result: "success" });
    expect(await exists(lonely.factUid)).toBe(false);
  });

  it("lets a batch remove a thing with every fact that mentions it", async () => {
    const sprocket = await kindOf("sprocket");
    const mine = await mintIndividual(factService, {
      name: name("my sprocket"),
      kindUid: sprocket.uid,
      collectionUid: own,
    });

    await factService.deleteFacts([sprocket.factUid, mine.factUid], scope);
    expect(await exists(sprocket.factUid)).toBe(false);
    expect(await exists(mine.factUid)).toBe(false);
  });

  it("refuses a batch that leaves a mentioned thing undefined, deleting none of it", async () => {
    const cog = await kindOf("cog");
    const other = await kindOf("other cog");
    await mintIndividual(factService, {
      name: name("my cog"),
      kindUid: cog.uid,
      collectionUid: own,
    });

    await expect(
      factService.deleteFacts([other.factUid, cog.factUid], scope),
    ).rejects.toBeInstanceOf(LastDefinitionError);
    expect(await exists(other.factUid)).toBe(true);
    expect(await exists(cog.factUid)).toBe(true);
  });

  describe("whole-entity delete", () => {
    it("refuses deleting a kind whose individual is still mentioned elsewhere, naming it", async () => {
      const crank = await kindOf("crank");
      const mine = await mintIndividual(factService, {
        name: name("my crank"),
        kindUid: crank.uid,
        collectionUid: own,
      });
      const shed = await mintIndividual(factService, {
        name: name("shed"),
        kindUid: crank.uid,
        collectionUid: own,
      });
      await insertFacts(factService, [
        {
          lh_object_uid: mine.uid,
          rel_type_uid: 1190,
          rh_object_uid: shed.uid,
          collection_uid: own,
        },
      ]);

      await expect(
        conceptService.deleteEntity(crank.uid, scope),
      ).rejects.toThrow(
        new LastDefinitionError(
          `Deleting this would leave "${name("my crank")}", "${name("shed")}" without a supertype or classification. Give them a new one first, or delete them too.`,
        ),
      );
      expect(await exists(crank.factUid)).toBe(true);
    });

    it("lets a kind go with individuals nothing else mentions", async () => {
      const lever = await kindOf("lever");
      const mine = await mintIndividual(factService, {
        name: name("my lever"),
        kindUid: lever.uid,
        collectionUid: own,
      });

      await expect(
        conceptService.deleteEntity(lever.uid, scope),
      ).resolves.toMatchObject({ result: "success" });
      expect(await exists(mine.factUid)).toBe(false);
    });

    it("lets a batch take the kind and the individuals it would orphan", async () => {
      const pulley = await kindOf("pulley");
      const one = await mintIndividual(factService, {
        name: name("pulley one"),
        kindUid: pulley.uid,
        collectionUid: own,
      });
      const two = await mintIndividual(factService, {
        name: name("pulley two"),
        kindUid: pulley.uid,
        collectionUid: own,
      });
      await insertFacts(factService, [
        {
          lh_object_uid: one.uid,
          rel_type_uid: 1190,
          rh_object_uid: two.uid,
          collection_uid: own,
        },
      ]);

      await conceptService.deleteEntities(
        [pulley.uid, one.uid, two.uid],
        scope,
      );
      expect(await exists(pulley.factUid)).toBe(false);
      expect(await exists(one.factUid)).toBe(false);
    });
  });
});
