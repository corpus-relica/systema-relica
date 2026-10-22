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
} from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";

/**
 * Intended-subject methods — content check (#1016)
 *
 * A goal is a STATE individual bearing an intention, created deliberately
 * WITHOUT 5448 "being in state" occupancy — the subject is not in the desired
 * state yet. This check covers (1) the relation kind that links a goal to its
 * concerned subject and (2) the writer/reader pair on 790123 state.
 *
 *   `intended being in state` ⊂ 4658 "binary relation between individual
 *   things" — a SIBLING of 5448, NOT a subtype, so every 5448 cone read
 *   (getCurrentStates/getStates) and =5448 exact read stays clean of
 *   prospective facts. Roles: 4731 → 5450 "adopter of state" (reused verbatim
 *   from 5448), 4733 → 5114 "objective" (deliberate divergence from 5448's
 *   5451 "adopted state" — the state is an OBJECTIVE, not an adoption).
 *   Storage is adopter-first, matching 5448: `subject > rel > goal`.
 *
 *   setIntendedSubject(subjectUid) → { subject }
 *     Dup-guarded on the exact triple (`$subject > =rel > $self`); accumulate
 *     semantics (owns-pattern #870) — a goal may carry several subjects.
 *
 *   getIntendedSubject() → { subjects }
 *     `* > =rel > $self` — EXACT match. 4658 has 15+ direct subtypes incl.
 *     5448 itself, so a bare (cone) read at any 4658-family relation would
 *     sweep siblings; `=` everywhere, reader AND dup-guard.
 *
 * The relation kind's UID is a dev allocation, so it is resolved by name +
 * parent (1146 → 4658); the check fails if it is missing.
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */

const STATE_KIND_UID = 790123; // mount kind (state) — occurrence ⊂ state
const ACTIVITY_KIND_UID = 193437; // occurrence-lineage fixture kind
const PHYSICAL_OBJECT_UID = 730044; // subject fixture kind

const BINARY_INDIVIDUAL_REL = 4658; // binary relation between individual things
const BEING_IN_STATE_REL = 5448; // actual occupancy — the sibling to stay clear of
const ADOPTER_OF_STATE_ROLE = 5450;
const OBJECTIVE_ROLE = 5114;
const ADOPTED_STATE_ROLE = 5451; // 5448's role-2 — must NOT be on the new kind

const INTENDED_REL_NAME = "intended being in state";
// The library split (#1110), applied to this kind by migration 033 (#1144)
const INTENDED_REL_PARTIAL_DEFINITION =
  "that indicates that the relator is intended (but not asserted) to be in a state; the state is the objective to be achieved or avoided";
const INTENDED_REL_FULL_DEFINITION = `is a binary relation between individual things ${INTENDED_REL_PARTIAL_DEFINITION}`;

/**
 * Methods that must exist on dev: the writer/reader pair on 790123, plus the
 * state-side reader used for the non-interference check.
 */
const REQUIRED_METHODS: Array<{ kindUid: number; name: string }> = [
  { kindUid: STATE_KIND_UID, name: "setIntendedSubject" },
  { kindUid: STATE_KIND_UID, name: "getIntendedSubject" },
  { kindUid: PHYSICAL_OBJECT_UID, name: "getCurrentStates" },
];

describe("Intended-subject methods — content check (#1016)", () => {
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
  let mintCollectionUid: number; // where the relation kind lands (vocabulary home)
  let intendedRel: number; // resolved by name + parent

  // Fixture individuals
  let goalUid: number; // state-classified goal (direct 790123), NO 5448 occupancy
  let occGoalUid: number; // activity-classified goal (occurrence lineage)
  let subjectUid: number; // physical object — the intended adopter
  let subject2Uid: number; // second subject (accumulate semantics)
  let actualStateUid: number; // a state subject2 ACTUALLY occupies (5448)

  const suffix = `is1016_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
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

  /** Fixture fact insert through FactService (bypasses the method runtime). */
  const insertFact = async (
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

  /**
   * The harness's `collectionUid` is an arbitrary pick (#943 lore) — fine for
   * fixtures, wrong for vocabulary. Minted vocabulary lives in the operator's
   * facts collection (#1010 precedent); its UID is seed-allocated, so resolve
   * by name (both apostrophe spellings are live).
   */
  const resolveMintCollection = async (): Promise<number> => {
    const res = await pgPool.query(
      `SELECT collection_uid FROM facts
       WHERE collection_name IN ('Marc''s Facts', 'Marc’s Facts') AND collection_uid > 0
       GROUP BY collection_uid ORDER BY COUNT(*) DESC LIMIT 1`,
    );
    return res.rows.length ? Number(res.rows[0].collection_uid) : collectionUid;
  };

  /** The relation kind, looked up by name + parent (1146 → 4658). */
  const resolveIntendedRel = async (): Promise<number> => {
    const res = await pgPool.query(
      "SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1146 AND lh_object_name = $1 AND rh_object_uid = $2 LIMIT 1",
      [INTENDED_REL_NAME, BINARY_INDIVIDUAL_REL],
    );
    if (res.rows.length === 0) {
      throw new Error(
        `Content check: relation kind '${INTENDED_REL_NAME}' ⊂ ${BINARY_INDIVIDUAL_REL} is not defined in the dev snapshot`,
      );
    }
    return Number(res.rows[0].lh_object_uid);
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

  /** Rows `* > =intendedRel > goal` at the SQL level. */
  const intendedFactsOf = async (goal: number): Promise<any[]> =>
    queryFacts("rh_object_uid = $1 AND rel_type_uid = $2", [goal, intendedRel]);

  const subjectsOf = async (goal: number): Promise<number[]> => {
    const r = await invokeOn(goal, "getIntendedSubject");
    return (r.returnMap?.subjects ?? []).map(Number).sort();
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

    // The relation kind and the collection it should live in
    mintCollectionUid = await resolveMintCollection();
    intendedRel = await resolveIntendedRel();

    // Fixtures
    goalUid = await createIndividual(
      STATE_KIND_UID,
      "state",
      uniqueName("RoofFixedGoal"),
    );
    occGoalUid = await createIndividual(
      ACTIVITY_KIND_UID,
      "activity",
      uniqueName("OccGoal"),
    );
    subjectUid = await createIndividual(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("Roof"),
    );
    subject2Uid = await createIndividual(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("Gutter"),
    );
    actualStateUid = await createIndividual(
      STATE_KIND_UID,
      "state",
      uniqueName("GutterCloggedState"),
    );
  }, 120000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (graphService) {
      try {
        await (graphService as any)?.pgPool?.end?.();
      } catch {
        /* ignore */
      }
    }
    if (pgPool) await pgPool.end();
    if (redis) redis.disconnect();
  });

  const itWithTimeout = (
    name: string,
    fn: () => Promise<void>,
    timeout?: number,
  ) => it(name, fn, timeout ?? 30000);

  // ==================================================================
  // Relation kind — definition correctness
  // ==================================================================

  itWithTimeout(
    "defines `intended being in state` ⊂ 4658 with 4731→5450 / 4733→5114 and the definition on the 1146 fact",
    async () => {
      expect(intendedRel).toBeGreaterThan(0);

      // 1146 → 4658 (sibling of 5448, NOT a subtype of it)
      const spec = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1146",
        [intendedRel],
      );
      expect(spec.length).toBe(1);
      expect(Number(spec[0].rh_object_uid)).toBe(BINARY_INDIVIDUAL_REL);
      expect(String(spec[0].lh_object_name)).toBe(INTENDED_REL_NAME);
      expect(String(spec[0].partial_definition)).toBe(
        INTENDED_REL_PARTIAL_DEFINITION,
      );
      expect(String(spec[0].full_definition)).toBe(
        INTENDED_REL_FULL_DEFINITION,
      );
      // vocabulary home, not the harness's arbitrary fixture collection
      expect(Number(spec[0].collection_uid)).toBe(mintCollectionUid);

      // role-1 4731 → 5450 adopter of state (reused verbatim from 5448)
      const r1 = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4731",
        [intendedRel],
      );
      expect(r1.length).toBe(1);
      expect(Number(r1[0].rh_object_uid)).toBe(ADOPTER_OF_STATE_ROLE);

      // role-2 4733 → 5114 objective (NOT 5451 adopted state)
      const r2 = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4733",
        [intendedRel],
      );
      expect(r2.length).toBe(1);
      expect(Number(r2[0].rh_object_uid)).toBe(OBJECTIVE_ROLE);
      expect(Number(r2[0].rh_object_uid)).not.toBe(ADOPTED_STATE_ROLE);

      // the #841 closest-first walk resolves both roles ON the new kind
      const roles = await gellishBaseService.getRequiredRoles(intendedRel);
      expect(Number(roles.role1?.uid)).toBe(ADOPTER_OF_STATE_ROLE);
      expect(Number(roles.role1?.definedOn)).toBe(intendedRel);
      expect(Number(roles.role2?.uid)).toBe(OBJECTIVE_ROLE);
      expect(Number(roles.role2?.definedOn)).toBe(intendedRel);
    },
  );

  itWithTimeout(
    "defines `intended being in state` ⊂ 4658 exactly once",
    async () => {
      const rows = await queryFacts(
        "rel_type_uid = 1146 AND lh_object_name = $1 AND rh_object_uid = $2",
        [INTENDED_REL_NAME, BINARY_INDIVIDUAL_REL],
      );
      expect(rows.length).toBe(1);
    },
  );

  // ==================================================================
  // Registry
  // ==================================================================

  itWithTimeout(
    "defines both methods on 790123, exactly once each",
    async () => {
      for (const name of ["setIntendedSubject", "getIntendedSubject"]) {
        const def = await registry.lookup(STATE_KIND_UID, name);
        expect(def).toBeTruthy();
        const rows = await queryFacts(
          `rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
          [name],
        );
        expect(rows.length).toBe(1);
        const wiring = await queryFacts(
          "rel_type_uid = 2069 AND lh_object_uid = $1 AND rh_object_name = $2",
          [STATE_KIND_UID, name],
        );
        expect(wiring.length).toBe(1);
      }
    },
  );

  // ==================================================================
  // getIntendedSubject — empty before any set
  // ==================================================================

  itWithTimeout(
    "getIntendedSubject is empty before any subject is set",
    async () => {
      expect(await subjectsOf(goalUid)).toEqual([]);
    },
  );

  // ==================================================================
  // setIntendedSubject — write adopter-first, no 5448, round-trip
  // ==================================================================

  itWithTimeout(
    "setIntendedSubject writes `subject > rel > goal` (adopter-first), asserts NO 5448 occupancy, returns the subject",
    async () => {
      const r = await invokeOn(goalUid, "setIntendedSubject", {
        subjectUid,
      });
      expect(Number(r.returnMap?.subject)).toBe(subjectUid);
      expect((r.createdFacts ?? []).length).toBe(1);

      const rows = await intendedFactsOf(goalUid);
      expect(rows.length).toBe(1);
      expect(Number(rows[0].lh_object_uid)).toBe(subjectUid);
      expect(Number(rows[0].rel_type_uid)).toBe(intendedRel);
      expect(Number(rows[0].rh_object_uid)).toBe(goalUid);

      // goal-first orientation never written
      const reversed = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [goalUid, intendedRel],
      );
      expect(reversed.length).toBe(0);

      // the subject is NOT asserted to be in the goal state
      const occupancy = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [subjectUid, BEING_IN_STATE_REL],
      );
      expect(occupancy.length).toBe(0);

      expect(await subjectsOf(goalUid)).toEqual([subjectUid]);
    },
    60000,
  );

  itWithTimeout(
    "setIntendedSubject is duplicate-safe: re-linking the same subject is a no-op",
    async () => {
      const r = await invokeOn(goalUid, "setIntendedSubject", {
        subjectUid,
      });
      expect(Number(r.returnMap?.subject)).toBe(subjectUid);
      expect(r.createdFacts ?? []).toEqual([]);

      const rows = await intendedFactsOf(goalUid);
      expect(rows.length).toBe(1);
      expect(await subjectsOf(goalUid)).toEqual([subjectUid]);
    },
  );

  itWithTimeout(
    "setIntendedSubject accumulates: a second subject adds a second fact and the reader returns both",
    async () => {
      const r = await invokeOn(goalUid, "setIntendedSubject", {
        subjectUid: subject2Uid,
      });
      expect(Number(r.returnMap?.subject)).toBe(subject2Uid);
      expect((r.createdFacts ?? []).length).toBe(1);

      const rows = await intendedFactsOf(goalUid);
      expect(rows.map((x) => Number(x.lh_object_uid)).sort()).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
      expect(await subjectsOf(goalUid)).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
    },
  );

  // ==================================================================
  // Non-interference — intended (new rel) ⊥ actual (5448) siblings
  // ==================================================================

  itWithTimeout(
    "intended-subject and actual-occupancy facts coexist without cross-talk (sibling ⊥ 5448)",
    async () => {
      // subject2 ACTUALLY occupies a different state, and — to make the sweep
      // detectable — ALSO actually occupies the goal state (goal achieved)
      await insertFact(
        subject2Uid,
        uniqueName("Gutter"),
        BEING_IN_STATE_REL,
        "being in state",
        actualStateUid,
        uniqueName("GutterCloggedState"),
      );
      await insertFact(
        subjectUid,
        uniqueName("Roof"),
        BEING_IN_STATE_REL,
        "being in state",
        goalUid,
        uniqueName("RoofFixedGoal"),
      );

      // getIntendedSubject: exact =rel — unchanged by the 5448 rows (no
      // duplication of `subject`, no leak of anything via the 4658 cone)
      expect(await subjectsOf(goalUid)).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
      expect(await subjectsOf(actualStateUid)).toEqual([]);

      // state-side reader (bare 5448 cone on 730044): the intended link is
      // NOT an occupancy — subject2 is current in actualState only, never in
      // the goal it merely intends; subject is current in the goal ONLY
      // because of its 5448 row
      const s2 = await invokeOn(subject2Uid, "getCurrentStates");
      const s2States = (s2.returnMap?.currentStates ?? []).map(Number);
      expect(s2States).toContain(actualStateUid);
      expect(s2States).not.toContain(goalUid);

      const s1 = await invokeOn(subjectUid, "getCurrentStates");
      const s1States = (s1.returnMap?.currentStates ?? []).map(Number);
      expect(s1States).toEqual([goalUid]);

      // and at the SQL level the exact 5448 rows never carry the new rel
      const s1Occ = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [subjectUid, BEING_IN_STATE_REL],
      );
      expect(s1Occ.length).toBe(1);
      expect(Number(s1Occ[0].rh_object_uid)).toBe(goalUid);
    },
    60000,
  );

  // ==================================================================
  // Dual-kind dispatch — single 790123 wiring serves both lineages
  // ==================================================================

  itWithTimeout(
    "single 790123 wiring dispatches on an occurrence-classified individual too",
    async () => {
      expect(await subjectsOf(occGoalUid)).toEqual([]);

      const r = await invokeOn(occGoalUid, "setIntendedSubject", {
        subjectUid,
      });
      expect(Number(r.returnMap?.subject)).toBe(subjectUid);
      expect((r.createdFacts ?? []).length).toBe(1);

      expect(await subjectsOf(occGoalUid)).toEqual([subjectUid]);
      // the state-classified goal's subjects are untouched
      expect(await subjectsOf(goalUid)).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
    },
    60000,
  );
});
