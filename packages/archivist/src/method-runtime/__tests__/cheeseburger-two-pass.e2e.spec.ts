import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { MethodRegistry } from "../method-registry";
import { MethodRuntimeService } from "../method-runtime.service";
import { MethodInterpreterService } from "../dsl/method-interpreter.service";
import { MethodAuthorService } from "../method-author.service";
import { QueryService } from "../../query/query.service";
import { GellishToSQLConverter } from "../../query/GellishToSQLConverter";
import { QueryResultProcessor } from "../../query/query-result-processor.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { FactService } from "../../fact/fact.service";
import { CacheService } from "../../cache/cache.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { UIDService } from "../../uid/uid.service";
import { ConceptService } from "../../concept/concept.service";
import { TypeDetectorService } from "../resolution/type-detector";
import { ResolvedResult } from "../resolution/resolution.types";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { withRealValidation } from "../../../test/e2e/method-services";

/**
 * Cheeseburger two-pass — E2E (#784, re-modeled #821)
 *
 * Burger-world re-modeled so roles are Gellish roles, not physical objects:
 *   - cook/server/diner are roles ⊂ actor (5036)
 *   - involvement relations ⊂ involvement in an occurrence (4767), occurrence-first,
 *     each requires-role-2 (4733) = the player role (mirrors 5644). The player's role
 *     is DERIVABLE from the relation definition — never classified on the individual.
 *   - a person plays the role; the same person can be cook, server and diner.
 *   - assembly is its own occurrence; states are cooked/assembled/eaten.
 */
describe("Cheeseburger two-pass — E2E (#784, re-modeled #821)", () => {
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

  const PHYSICAL_OBJECT_UID = 730044;
  const OCCURRENCE_UID = 193671;
  const STATE_UID = 790123;
  const ACTOR_UID = 5036; // role anchor for cook/server/diner
  const INVOLVEMENT_UID = 4767; // involvement in an occurrence
  const REQ_ROLE2 = 4733; // requires a role-2 as a
  const CAN_PLAY = 4714; // can have a role as a
  const INPUT_REL = 4785; // involvement as input
  const OUTPUT_REL = 4786; // involvement as output
  const PARTICIPANT_REL = 5644; // subjectTo default involvement
  const PART_OF = 1190;
  const IN_STATE = 5448;
  const CAUSE_BEGIN = 4671;
  const CAUSE_END = 4672;
  const CHANGED_INTO = 1199;

  let collectionUid: number;

  // --- Pass 1: Ontology kinds ---
  let burgerPattyKindUid: number;
  let cheeseKindUid: number;
  let bunKindUid: number;
  let cheeseburgerKindUid: number;
  let personKindUid: number;

  let cookRoleUid: number;
  let serverRoleUid: number;
  let dinerRoleUid: number;

  let invCookUid: number;
  let invServerUid: number;
  let invDinerUid: number;

  let cookedStateKindUid: number;
  let assembledStateKindUid: number;
  let eatenStateKindUid: number;

  let cookingOccKindUid: number;
  let assemblyOccKindUid: number;
  let servingOccKindUid: number;
  let eatingOccKindUid: number;

  // --- Pass 2: Individuals ---
  let pattyUid: number;
  let cheeseUid: number;
  let bunUid: number;
  let cheeseburgerUid: number;
  let personUid: number; // Gordon — a person, NOT a "chef"

  const suffix = `cb_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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

  // a plain fact (role requirement, capability, etc.) — not a specialization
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

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    try {
      await pgPool.query("SELECT 1");
    } catch (err) {
      console.warn(
        "Skipping E2E: PostgreSQL unavailable.",
        (err as Error).message,
      );
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn("Skipping E2E: Redis unavailable.", (err as Error).message);
      return;
    }

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn("Skipping E2E: no collection found.");
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    try {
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
        console.warn("Skipping E2E: Relica method definition kind not found");
        return;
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

      authorService = new MethodAuthorService(
        registry,
        factService,
        uidService,
        graphService,
      );

      // ========================================
      // PASS 1: Create the re-modeled Cheeseburger World ontology
      // ========================================

      // Physical object kinds (+ person — the player; NOT "chef")
      burgerPattyKindUid = await createKind(
        PHYSICAL_OBJECT_UID,
        "physical object",
        uniqueName("BurgerPatty"),
      );
      cheeseKindUid = await createKind(
        PHYSICAL_OBJECT_UID,
        "physical object",
        uniqueName("Cheese"),
      );
      bunKindUid = await createKind(
        PHYSICAL_OBJECT_UID,
        "physical object",
        uniqueName("Bun"),
      );
      cheeseburgerKindUid = await createKind(
        PHYSICAL_OBJECT_UID,
        "physical object",
        uniqueName("Cheeseburger"),
      );
      personKindUid = await createKind(
        PHYSICAL_OBJECT_UID,
        "physical object",
        uniqueName("Person"),
      );

      // Roles ⊂ actor (5036)
      cookRoleUid = await createKind(ACTOR_UID, "actor", uniqueName("cook"));
      serverRoleUid = await createKind(
        ACTOR_UID,
        "actor",
        uniqueName("server"),
      );
      dinerRoleUid = await createKind(ACTOR_UID, "actor", uniqueName("diner"));

      // Involvement relations ⊂ 4767, occurrence-first: requires-role-2 = the player role
      invCookUid = await createKind(
        INVOLVEMENT_UID,
        "involvement in an occurrence",
        uniqueName("involvement as cook"),
      );
      invServerUid = await createKind(
        INVOLVEMENT_UID,
        "involvement in an occurrence",
        uniqueName("involvement as server"),
      );
      invDinerUid = await createKind(
        INVOLVEMENT_UID,
        "involvement in an occurrence",
        uniqueName("involvement as diner"),
      );
      await createFact(
        invCookUid,
        uniqueName("involvement as cook"),
        REQ_ROLE2,
        "requires a role-2 as a",
        cookRoleUid,
        uniqueName("cook"),
      );
      await createFact(
        invServerUid,
        uniqueName("involvement as server"),
        REQ_ROLE2,
        "requires a role-2 as a",
        serverRoleUid,
        uniqueName("server"),
      );
      await createFact(
        invDinerUid,
        uniqueName("involvement as diner"),
        REQ_ROLE2,
        "requires a role-2 as a",
        dinerRoleUid,
        uniqueName("diner"),
      );

      // Player capability: a person can play cook/server/diner
      await createFact(
        personKindUid,
        uniqueName("Person"),
        CAN_PLAY,
        "can have a role as a",
        cookRoleUid,
        uniqueName("cook"),
      );
      await createFact(
        personKindUid,
        uniqueName("Person"),
        CAN_PLAY,
        "can have a role as a",
        serverRoleUid,
        uniqueName("server"),
      );
      await createFact(
        personKindUid,
        uniqueName("Person"),
        CAN_PLAY,
        "can have a role as a",
        dinerRoleUid,
        uniqueName("diner"),
      );

      // State kinds
      cookedStateKindUid = await createKind(
        STATE_UID,
        "state",
        uniqueName("Cooked"),
      );
      assembledStateKindUid = await createKind(
        STATE_UID,
        "state",
        uniqueName("Assembled"),
      );
      eatenStateKindUid = await createKind(
        STATE_UID,
        "state",
        uniqueName("Eaten"),
      );

      // Occurrence kinds (+ assembly)
      cookingOccKindUid = await createKind(
        OCCURRENCE_UID,
        "occurrence",
        uniqueName("BurgerCooking"),
      );
      assemblyOccKindUid = await createKind(
        OCCURRENCE_UID,
        "occurrence",
        uniqueName("BurgerAssembly"),
      );
      servingOccKindUid = await createKind(
        OCCURRENCE_UID,
        "occurrence",
        uniqueName("Serving"),
      );
      eatingOccKindUid = await createKind(
        OCCURRENCE_UID,
        "occurrence",
        uniqueName("Eating"),
      );

      // FactService maintains the lineage caches of the kinds above.

      // ----------------------------------------------------------------
      // Domain methods — kind/relation refs are interpolated directly
      // (the seed uses @{N} tokens for the same effect); only individuals
      // + the person are runtime params. Mirrors the seeded signatures.
      // ----------------------------------------------------------------
      await authorService.defineMethod(
        "cook",
        burgerPattyKindUid,
        [
          { name: "personUid", type: "uid", required: true },
          { name: "atMs", type: "number", required: true },
        ],
        [
          "let $entityRef = $entityUid.$entityName",
          `let { occurrence: $cookOcc } = invoke: subjectTo($entityRef, occurrenceKindUid=${cookingOccKindUid})`,
          `invoke: addInvolvement($cookOcc, objectUid=$personUid, involvementRelUid=${invCookUid})`,
          `invoke: enterState($entityRef, stateKindUid=${cookedStateKindUid})`,
          "invoke: anchorBegin($cookOcc, atMs=$atMs)",
          "return:",
          "  cookOcc: $cookOcc",
        ].join("\n"),
      );

      await authorService.defineMethod(
        "assembleBurger",
        cheeseburgerKindUid,
        [
          { name: "pattyUid", type: "uid", required: true },
          { name: "cheeseUid", type: "uid", required: true },
          { name: "bunUid", type: "uid", required: true },
          { name: "personUid", type: "uid", required: true },
        ],
        [
          "let $entityRef = $entityUid.$entityName",
          "let $pattyRef = $pattyUid.$pattyName",
          "let $cheeseRef = $cheeseUid.$cheeseName",
          "let $bunRef = $bunUid.$bunName",
          `let { occurrence: $asmOcc } = invoke: subjectTo($entityRef, occurrenceKindUid=${assemblyOccKindUid}, involvementRelUid=${OUTPUT_REL})`,
          `invoke: addInvolvement($asmOcc, objectUid=$personUid, involvementRelUid=${invCookUid})`,
          `invoke: addInvolvement($asmOcc, objectUid=$pattyUid, involvementRelUid=${INPUT_REL})`,
          `invoke: addInvolvement($asmOcc, objectUid=$cheeseUid, involvementRelUid=${INPUT_REL})`,
          `invoke: addInvolvement($asmOcc, objectUid=$bunUid, involvementRelUid=${INPUT_REL})`,
          "invoke: makePartOf($pattyRef, wholeUid=$entityUid)",
          "invoke: makePartOf($cheeseRef, wholeUid=$entityUid)",
          "invoke: makePartOf($bunRef, wholeUid=$entityUid)",
          `invoke: enterState($entityRef, stateKindUid=${assembledStateKindUid})`,
          "return:",
          "  asmOcc: $asmOcc",
        ].join("\n"),
      );

      await authorService.defineMethod(
        "serve",
        cheeseburgerKindUid,
        [{ name: "personUid", type: "uid", required: true }],
        [
          "let $entityRef = $entityUid.$entityName",
          `let { occurrence: $servOcc } = invoke: subjectTo($entityRef, occurrenceKindUid=${servingOccKindUid})`,
          `invoke: addInvolvement($servOcc, objectUid=$personUid, involvementRelUid=${invServerUid})`,
          "return:",
          "  servOcc: $servOcc",
        ].join("\n"),
      );

      await authorService.defineMethod(
        "eat",
        cheeseburgerKindUid,
        [{ name: "personUid", type: "uid", required: true }],
        [
          "let $entityRef = $entityUid.$entityName",
          `let { viaOccurrence: $eatOcc } = invoke: transitionTo($entityRef, toStateKindUid=${eatenStateKindUid}, viaOccurrenceKindUid=${eatingOccKindUid})`,
          `invoke: addInvolvement($eatOcc, objectUid=$personUid, involvementRelUid=${invDinerUid})`,
          "return:",
          "  eatOcc: $eatOcc",
        ].join("\n"),
      );

      // ========================================
      // PASS 2 setup: Create individuals — Gordon is a PERSON, not a chef
      // ========================================
      pattyUid = await createIndividual(
        burgerPattyKindUid,
        uniqueName("BurgerPatty"),
        uniqueName("ThePatty"),
      );
      cheeseUid = await createIndividual(
        cheeseKindUid,
        uniqueName("Cheese"),
        uniqueName("TheCheese"),
      );
      bunUid = await createIndividual(
        bunKindUid,
        uniqueName("Bun"),
        uniqueName("TheBun"),
      );
      cheeseburgerUid = await createIndividual(
        cheeseburgerKindUid,
        uniqueName("Cheeseburger"),
        uniqueName("TheCheeseburger"),
      );
      personUid = await createIndividual(
        personKindUid,
        uniqueName("Person"),
        uniqueName("Gordon"),
      );

      servicesReady = true;
    } catch (err) {
      console.warn("Skipping E2E: setup failed.", (err as Error).message);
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

  // ================================================================
  // PASS 2: Scenario — domain methods only.
  // Tests run sequentially; shared entity state is intentional.
  // ================================================================

  it("cook: patty enters cooked state; the person plays the cook role (derivable, not classified)", async () => {
    if (!servicesReady) return;

    const atMs = 1000000000000;

    const result: any = await runtime.invoke(
      pattyUid,
      "cook",
      { personUid, atMs },
      [collectionUid],
      collectionUid,
    );

    const raw = unwrap(result);
    expect(raw.createdFacts.length).toBeGreaterThan(0);

    const cookOccUid = raw.returnMap?.cookOcc;
    expect(cookOccUid).toBeDefined();

    // cooking occurrence is classified under the cooking occ kind
    const occClassFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
      [cookOccUid, cookingOccKindUid],
    );
    expect(occClassFacts.length).toBe(1);

    // patty is subject of the cooking occurrence (subjectTo default 5644)
    const subjectFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [cookOccUid, PARTICIPANT_REL, pattyUid],
    );
    expect(subjectFacts.length).toBe(1);

    // the person plays the cook role: occurrence → involvement-as-cook → person
    const cookInvFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [cookOccUid, invCookUid, personUid],
    );
    expect(cookInvFacts.length).toBe(1);

    // role is DERIVABLE from the relation definition: involvement-as-cook requires-role-2 = cook
    const relDef = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [invCookUid, REQ_ROLE2, cookRoleUid],
    );
    expect(relDef.length).toBe(1);

    // and the person is NEVER classified as a cook (the whole point of the re-model)
    const misclassified = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
      [personUid, cookRoleUid],
    );
    expect(misclassified.length).toBe(0);

    // patty is in the cooked state
    const stateFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [pattyUid, IN_STATE],
    );
    expect(stateFacts.length).toBeGreaterThanOrEqual(1);
    const stateUid = Number(stateFacts[0].rh_object_uid);

    const stateClassFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
      [stateUid, cookedStateKindUid],
    );
    expect(stateClassFacts.length).toBe(1);
  }, 30000);

  it("assembleBurger: parts wired; burger is output, ingredients are inputs; enters assembled state", async () => {
    if (!servicesReady) return;

    const result: any = await runtime.invoke(
      cheeseburgerUid,
      "assembleBurger",
      { pattyUid, cheeseUid, bunUid, personUid },
      [collectionUid],
      collectionUid,
    );

    const raw = unwrap(result);
    expect(raw.createdFacts.length).toBeGreaterThan(0);

    // 3 part-of facts (1190) — each ingredient is part of the cheeseburger
    const partFacts = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [PART_OF, cheeseburgerUid],
    );
    expect(partFacts.length).toBe(3);
    const partUids = partFacts.map((f: any) => Number(f.lh_object_uid)).sort();
    expect(partUids).toEqual([pattyUid, cheeseUid, bunUid].sort());

    // the assembly occurrence: burger is OUTPUT, person is cook, ingredients are INPUTS
    const outputFacts = await queryFacts(
      "rel_type_uid = $1 AND rh_object_uid = $2",
      [OUTPUT_REL, cheeseburgerUid],
    );
    expect(outputFacts.length).toBe(1);
    const asmOccUid = Number(outputFacts[0].lh_object_uid);

    // assembleBurger returns its occurrence (symmetric with cook/serve/eat)
    expect(raw.returnMap?.asmOcc).toBe(asmOccUid);

    const cookInvFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [asmOccUid, invCookUid, personUid],
    );
    expect(cookInvFacts.length).toBe(1);

    const inputFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [asmOccUid, INPUT_REL],
    );
    expect(inputFacts.map((f: any) => Number(f.rh_object_uid)).sort()).toEqual(
      [pattyUid, cheeseUid, bunUid].sort(),
    );

    // cheeseburger is in the assembled state
    const stateFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [cheeseburgerUid, IN_STATE],
    );
    expect(stateFacts.length).toBeGreaterThanOrEqual(1);
    const stateUid = Number(stateFacts[0].rh_object_uid);

    const stateClassFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
      [stateUid, assembledStateKindUid],
    );
    expect(stateClassFacts.length).toBe(1);
  }, 30000);

  it("serve: a serving occurrence with the person as server; no lifecycle state change", async () => {
    if (!servicesReady) return;

    const result: any = await runtime.invoke(
      cheeseburgerUid,
      "serve",
      { personUid },
      [collectionUid],
      collectionUid,
    );

    const raw = unwrap(result);
    expect(raw.createdFacts.length).toBeGreaterThan(0);

    const servOccUid = raw.returnMap?.servOcc;
    expect(servOccUid).toBeDefined();

    // serving occurrence is classified under the serving occ kind
    const occClassFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
      [servOccUid, servingOccKindUid],
    );
    expect(occClassFacts.length).toBe(1);

    // burger is subject of serving
    const subjectFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [servOccUid, PARTICIPANT_REL, cheeseburgerUid],
    );
    expect(subjectFacts.length).toBe(1);

    // the person plays the server role
    const serverInvFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [servOccUid, invServerUid, personUid],
    );
    expect(serverInvFacts.length).toBe(1);

    // serving produces NO state transition — burger stays assembled (no served state)
    const causeFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid IN ($2, $3)",
      [servOccUid, CAUSE_BEGIN, CAUSE_END],
    );
    expect(causeFacts.length).toBe(0);
  }, 30000);

  it("eat: transitions the burger assembled → eaten via an eating occurrence; person is diner; terminal", async () => {
    if (!servicesReady) return;

    const result: any = await runtime.invoke(
      cheeseburgerUid,
      "eat",
      { personUid },
      [collectionUid],
      collectionUid,
    );

    const raw = unwrap(result);
    expect(raw.createdFacts.length).toBeGreaterThan(0);

    const eatOccUid = raw.returnMap?.eatOcc;
    expect(eatOccUid).toBeDefined();

    // eating occurrence causes end of the assembled state (4672)
    const causeEndFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [eatOccUid, CAUSE_END],
    );
    expect(causeEndFacts.length).toBe(1);
    const endedStateUid = Number(causeEndFacts[0].rh_object_uid);
    const endedClass = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
      [endedStateUid, assembledStateKindUid],
    );
    expect(endedClass.length).toBe(1);

    // and causes begin of the eaten state (4671)
    const causeBeginFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [eatOccUid, CAUSE_BEGIN],
    );
    expect(causeBeginFacts.length).toBe(1);
    const eatenStateUid = Number(causeBeginFacts[0].rh_object_uid);

    const eatenClass = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = $2",
      [eatenStateUid, eatenStateKindUid],
    );
    expect(eatenClass.length).toBe(1);

    // state succession: assembled > 1199 > eaten
    const successionFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [endedStateUid, CHANGED_INTO, eatenStateUid],
    );
    expect(successionFacts.length).toBe(1);

    // the person plays the diner role
    const dinerInvFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3",
      [eatOccUid, invDinerUid, personUid],
    );
    expect(dinerInvFacts.length).toBe(1);

    // eaten is terminal — no successor
    const successorFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = $2",
      [eatenStateUid, CHANGED_INTO],
    );
    expect(successorFacts.length).toBe(0);
  }, 30000);
});
