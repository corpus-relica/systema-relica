import { Pool } from "pg";
import Redis from "ioredis";
import { MethodInterpreterService } from "../../dsl/method-interpreter.service";
import { MethodContext } from "../../method-runtime.types";
import { PullService } from "../../../pull/pull.service";
import { MethodResolutionService } from "../method-resolution.service";
import { TypeDetectorService } from "../type-detector";
import { EntityNature, QuintessentialType } from "../resolution.types";
import {
  e2ePool,
  e2eRedis,
  mintFixtureKind,
  mintIndividual,
} from "../../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../../test/e2e/method-services";

/**
 * End-to-end tests for the method resolution layer.
 *
 * Tests the full pipeline: method execution → type detection → canonical spec
 * selection → Pull hydration → verify against PostgreSQL rows + Redis cache.
 *
 * Platform (#1081): the methods are fixture bodies run through the
 * interpreter, copies of the seeded shapes (addQuantitativeAspect, createKind,
 * connect, addInvolvement, removeAspect's answer), and the things they act on
 * are minted here, so a change to dev's methods or data can't change what
 * this checks. The interpreter's queries answer nothing, so the remove shape
 * always matches nothing: what is checked is how an empty answer hydrates.
 */
describe("Method resolution — E2E", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let interpreter: MethodInterpreterService;
  let resolutionService: MethodResolutionService;
  let typeDetector: TypeDetectorService;

  const PHYSICAL_OBJECT_UID = 730044;
  const OCCURRENCE_UID = 193671;
  const ASPECT_UID = 790229;
  const CONNECTION = 1487;
  const PARTICIPANT = 5644;

  let collectionUid: number;
  let thingKindUid: number;
  let aspectKindUid: number;
  let doingKindUid: number;
  let instanceUid: number;
  let instanceName: string;

  // addQuantitativeAspect's shape, without its lookups (queries answer nothing).
  const QUANTITATIVE_ASPECT_DSL = [
    "let $aspect = new($aspectName)",
    "let $entityRef = $entityUid.$entityName",
    "let $aspectKindRef = $aspectKindUid.$aspectKindName",
    "let $scalarKindRef = 928234",
    "let $value = new($valueStr)",
    "$aspect > 1225 > $aspectKindRef",
    "$value > 1726 > $scalarKindRef",
    "$aspect > 5025 > $value",
    "$entityRef > 1727 > $aspect",
    "return $aspect",
  ].join("\n");
  const CREATE_KIND_DSL = [
    "let $newKind = new($name)",
    "let $supertypeRef = $supertypeUid.$supertypeName",
    "$newKind > 1146 > $supertypeRef [definedAs=$description]",
    "return $newKind",
  ].join("\n");
  const CONNECT_DSL = [
    "let $entityRef = $entityUid.$entityName",
    "let $targetRef = $targetUid.$targetName",
    `let $f = $entityRef > ${CONNECTION} > $targetRef`,
    "return $f",
  ].join("\n");
  const ADD_INVOLVEMENT_DSL = [
    "let $occRef = $entityUid.$entityName",
    "let $objRef = $objectUid.$objectName",
    "let $f = $occRef > $involvementRelUid > $objRef",
    "return $f",
  ].join("\n");
  // removeAspect's answer: the facts its query found, as `removed`.
  const REMOVE_ASPECT_DSL = [
    "let $selfRef = $entityUid.$entityName",
    "let $aspectRef = $aspectUid.$aspectName",
    "let [$removed, $aspects] = query: $selfRef > =1727 > $aspectRef",
    "for_each $f, $a in $removed, $aspects:",
    "  delete: $a",
    "return $removed",
  ].join("\n");

  let counter = 0;
  const uniqueName = (prefix: string) => `fx ${prefix} ${++counter}`;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> =>
    (await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params)).rows;

  const buildContext = (
    entityUid: number,
    kindUid: number,
    params: Record<string, unknown>,
  ): MethodContext => ({
    factService: s.factService as any,
    gellishBaseService: s.gellishBaseService as any,
    cacheService: s.cacheService as any,
    conceptService: s.conceptService as any,
    graphService: s.graphService as any,
    entityUid,
    kindUid,
    visibleCollections: [collectionUid],
    defaultCollectionId: collectionUid,
    collectionUid,
    params,
  });

  const individual = async (name: string, kindUid: number): Promise<number> =>
    (
      await mintIndividual(s.factService, {
        name,
        kindUid,
        collectionUid,
      })
    ).uid;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );

    typeDetector = new TypeDetectorService(s.graphService, s.cacheService);
    resolutionService = new MethodResolutionService(
      new PullService(s.graphService, s.cacheService, s.gellishBaseService),
      typeDetector,
      s.cacheService,
      s.graphService,
    );
    interpreter = new MethodInterpreterService({
      execute: jest.fn().mockResolvedValue({
        facts: [],
        groundingFacts: [],
        vars: [],
        totalCount: 0,
      }),
    } as any);

    thingKindUid = await mintFixtureKind(s.factService, {
      name: "fx_resolutionThing",
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    });
    aspectKindUid = await mintFixtureKind(s.factService, {
      name: "fx_resolutionAspect",
      parentUid: ASPECT_UID,
      parentName: "aspect",
      collectionUid,
    });
    doingKindUid = await mintFixtureKind(s.factService, {
      name: "fx_resolutionDoing",
      parentUid: OCCURRENCE_UID,
      parentName: "occurrence",
      collectionUid,
    });
    instanceName = uniqueName("thing");
    instanceUid = await individual(instanceName, thingKindUid);
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  // Helper: execute method + resolve
  const executeAndResolve = async (definition: string, ctx: MethodContext) => {
    const result = await interpreter.execute(definition, ctx);
    return resolutionService.resolve(result, [collectionUid]);
  };

  describe("a quantitative aspect → hydrated aspect model", () => {
    it("should return resolved entity with value, kind, and name fields matching PG data", async () => {
      const ctx = buildContext(instanceUid, thingKindUid, {
        entityUid: instanceUid,
        entityName: instanceName,
        aspectName: uniqueName("aspect"),
        aspectKindUid,
        aspectKindName: "fx_resolutionAspect",
        valueStr: "42.5",
      });

      const resolved = await executeAndResolve(QUANTITATIVE_ASPECT_DSL, ctx);

      expect(resolved.type).toBe("resolved");
      if (resolved.type !== "resolved") return;
      expect(resolved.entities).toHaveLength(1);

      const entity = resolved.entities[0];
      expect(entity.quintType).toBe(QuintessentialType.ASPECT);
      expect(entity.nature).toBe(EntityNature.INDIVIDUAL);
      expect(entity.model._uid).toBeDefined();

      const classFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1225",
        [entity.uid],
      );
      expect(classFacts).toHaveLength(1);
      expect(Number(classFacts[0].rh_object_uid)).toBe(aspectKindUid);

      const valueFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 5025",
        [entity.uid],
      );
      expect(valueFacts).toHaveLength(1);
    }, 20000);
  });

  describe("a new kind → hydrated kind model", () => {
    it("should return resolved kind with name matching PG data", async () => {
      const kindName = uniqueName("kind");
      const ctx = buildContext(0, PHYSICAL_OBJECT_UID, {
        name: kindName,
        supertypeUid: PHYSICAL_OBJECT_UID,
        supertypeName: "physical object",
        description: "that is a test kind for E2E",
      });

      const resolved = await executeAndResolve(CREATE_KIND_DSL, ctx);

      expect(resolved.type).toBe("resolved");
      if (resolved.type !== "resolved") return;
      expect(resolved.entities).toHaveLength(1);

      const entity = resolved.entities[0];
      expect(entity.nature).toBe(EntityNature.KIND);
      expect(entity.quintType).toBe(QuintessentialType.PHYSICAL_OBJECT);

      const specFacts = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1146",
        [entity.uid],
      );
      expect(specFacts).toHaveLength(1);
      expect(Number(specFacts[0].rh_object_uid)).toBe(PHYSICAL_OBJECT_UID);
      expect(specFacts[0].lh_object_name).toBe(kindName);
      expect(entity.model.name).toBeDefined();
      expect(await s.cacheService.lineageOf(entity.uid)).toContain(
        PHYSICAL_OBJECT_UID,
      );
    }, 20000);
  });

  describe("type detection across quintessential types", () => {
    it("should correctly detect Physical Object individual", async () => {
      const detection = await typeDetector.detect(instanceUid);

      expect(detection.kind).toBe("entity");
      if (detection.kind !== "entity") return;
      expect(detection.nature).toBe(EntityNature.INDIVIDUAL);
      expect(detection.quintType).toBe(QuintessentialType.PHYSICAL_OBJECT);

      const lineage = await s.cacheService.lineageOf(thingKindUid);
      expect(lineage).toContain(PHYSICAL_OBJECT_UID);
    });

    it("should correctly detect Physical Object kind", async () => {
      const detection = await typeDetector.detect(thingKindUid);

      expect(detection.kind).toBe("entity");
      if (detection.kind !== "entity") return;
      expect(detection.nature).toBe(EntityNature.KIND);
      expect(detection.quintType).toBe(QuintessentialType.PHYSICAL_OBJECT);
    });

    it("should correctly detect Aspect kind", async () => {
      const detection = await typeDetector.detect(aspectKindUid);

      expect(detection.kind).toBe("entity");
      if (detection.kind !== "entity") return;
      expect(detection.nature).toBe(EntityNature.KIND);
      expect(detection.quintType).toBe(QuintessentialType.ASPECT);
    });
  });

  describe("deletion method answer", () => {
    it("answers `removed` as a list, empty when nothing matched (#1315)", async () => {
      const created = await interpreter.execute(
        QUANTITATIVE_ASPECT_DSL,
        buildContext(instanceUid, thingKindUid, {
          entityUid: instanceUid,
          entityName: instanceName,
          aspectName: uniqueName("aspect"),
          aspectKindUid,
          aspectKindName: "fx_resolutionAspect",
          valueStr: "99",
        }),
      );
      const aspectUid = Number(created.returnMap.aspect);
      expect(
        await queryFacts(
          "lh_object_uid = $1 AND rel_type_uid = 1727 AND rh_object_uid = $2",
          [instanceUid, aspectUid],
        ),
      ).toHaveLength(1);

      const resolved = await executeAndResolve(
        REMOVE_ASPECT_DSL,
        buildContext(instanceUid, thingKindUid, { aspectUid }),
      );

      expect(resolved.type).toBe("resolved");
      if (resolved.type !== "resolved") return;
      expect(resolved.returnMap.removed).toEqual([]);
      expect(resolved.raw.deletedFacts).toEqual([]);
    }, 20000);
  });

  describe("relation method fact envelope", () => {
    it("should return resolved fact envelope for a connection with LH/rel/RH matching PG", async () => {
      const targetName = uniqueName("target");
      const targetUid = await individual(targetName, thingKindUid);
      const ctx = buildContext(instanceUid, thingKindUid, {
        entityUid: instanceUid,
        entityName: instanceName,
        targetUid,
        targetName,
      });

      const resolved = await executeAndResolve(CONNECT_DSL, ctx);

      expect(resolved.type).toBe("resolved");
      if (resolved.type !== "resolved") return;
      expect(resolved.facts).toHaveLength(1);
      expect(resolved.entities).toHaveLength(0);

      const factEnvelope = resolved.facts[0];
      expect(factEnvelope._factUid).toBeDefined();
      expect(factEnvelope.lh._uid).toBe(instanceUid);
      expect(factEnvelope.rel._uid).toBe(CONNECTION);
      expect(factEnvelope.rh._uid).toBe(targetUid);

      const connectionFact = await queryFacts("fact_uid = $1", [
        factEnvelope._factUid,
      ]);
      expect(connectionFact).toHaveLength(1);
      expect(Number(connectionFact[0].rel_type_uid)).toBe(CONNECTION);
      expect(Number(connectionFact[0].lh_object_uid)).toBe(instanceUid);
      expect(Number(connectionFact[0].rh_object_uid)).toBe(targetUid);
      expect(factEnvelope.lh.name).toBe(connectionFact[0].lh_object_name);
      expect(factEnvelope.rh.name).toBe(connectionFact[0].rh_object_name);
    }, 20000);

    it("should return resolved fact envelope for an involvement with occurrence/object/rel context", async () => {
      const occurrenceName = uniqueName("doing");
      const occurrenceUid = await individual(occurrenceName, doingKindUid);
      const ctx = buildContext(occurrenceUid, doingKindUid, {
        entityUid: occurrenceUid,
        entityName: occurrenceName,
        objectUid: instanceUid,
        objectName: instanceName,
        involvementRelUid: PARTICIPANT,
      });

      const resolved = await executeAndResolve(ADD_INVOLVEMENT_DSL, ctx);

      expect(resolved.type).toBe("resolved");
      if (resolved.type !== "resolved") return;
      expect(resolved.facts).toHaveLength(1);

      const factEnvelope = resolved.facts[0];
      expect(factEnvelope.rel._uid).toBe(PARTICIPANT);
      expect(factEnvelope.lh._uid).toBe(occurrenceUid);
      expect(factEnvelope.rh._uid).toBe(instanceUid);

      const pgFact = await queryFacts("fact_uid = $1", [factEnvelope._factUid]);
      expect(pgFact).toHaveLength(1);
      expect(Number(pgFact[0].rel_type_uid)).toBe(PARTICIPANT);
    }, 20000);
  });
});
