import { Pool } from "pg";
import Redis from "ioredis";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../../test/e2e/method-services";

/**
 * Dual-branch same-varname composite write — #925 capability probe.
 *
 * The city/media tranche's recordWeather (#929) needs a mint-or-transition
 * shape: two mutually-exclusive `if:` blocks that each bind the SAME new ref
 * name (`$newState`) — one via `invoke: enterState` (first write), the other
 * via a destructured `invoke: transitionTo` capture (subsequent writes) —
 * with `$newState` then consumed by a top-level step after the branches
 * (here: `invoke: addQualifiedAspect` against the state, mirroring the
 * weather aspect bundle).
 *
 * Every individual mechanic has live precedent (conditional invoke inside
 * `if:` — changeInto; destructured captures — transitionTo; negated
 * current-state query — getCurrentStates), but no live method exercises two
 * complementary branches targeting one var name. This spec is the E2E proof.
 *
 * The probe method is a THROWAWAY (#925 decision): defined on a test-created
 * PO kind (not 730044), on the spec's own clone (dropped after the file).
 */
describe("dual-branch same-varname composite write — content check probe (#925)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const PHYSICAL_OBJECT_UID = 730044;
  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const ASPECT_UID = 790229;
  const HAS_STATE_REL = 5448;
  const SUCCESSOR_STATE_REL = 1199;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const HAS_ASPECT_REL = 1727;

  const METHOD_NAME = "fx_probeMintOrTransition";

  // The shape under test: both `if:` branches bind $newState; the
  // addQualifiedAspect invoke and the return block consume it afterward.
  const PROBE_DSL = [
    "let $selfRef = $entityUid.$entityName",
    "let $currentStates = query:",
    "  $selfRef > 5448 > ?1",
    "  !? > 4672 > ?1",
    "let $currentState = first($currentStates)",
    "if: $currentState not_exists",
    "  let $newState = invoke: fx_enterState($selfRef, stateKindUid=$stateKindUid)",
    "if: $currentState exists",
    "  let { toState: $newState, viaOccurrence: $viaOcc } = invoke: fx_transitionTo($selfRef, toStateKindUid=$stateKindUid, viaOccurrenceKindUid=$occurrenceKindUid)",
    "let $aspect = invoke: fx_addQualifiedAspect($newState, aspectKindUid=$aspectKindUid, qualificationUid=$qualificationUid)",
    "return:",
    "  newState: $newState",
    "  aspect: $aspect",
  ].join("\n");

  // The callees, as fixtures (#1081): copies of the seeded enterState,
  // addQualifiedAspect and transitionTo (with changeInto's writes inlined),
  // so a change to dev's methods can't change what this probe checks.
  const ENTER_STATE_DSL = [
    "let $poRef = $entityUid.$entityName",
    "let $stateKindRef = $stateKindUid.$stateKindName",
    "let $stateName = str($entityName - $stateKindName)",
    "let $state = new($stateName)",
    "$state > 1225 > $stateKindRef",
    "$poRef > 5448 > $state",
    "return $state",
  ].join("\n");
  const TRANSITION_TO_DSL = [
    "let $poRef = $entityUid.$entityName",
    "let $terminalStates = query:",
    "  $poRef > 5448 > ?1",
    "  !?1 > 1199 > ?",
    "let $fromState = first($terminalStates)",
    "guard: $fromState exists",
    "let $stateKindRef = $toStateKindUid.$toStateKindName",
    "let $occKindRef = $viaOccurrenceKindUid.$viaOccurrenceKindName",
    "let $newStateName = str($entityName - $toStateKindName)",
    "let $newState = new($newStateName)",
    "let $viaName = str($entityName - $viaOccurrenceKindName)",
    "let $via = new($viaName)",
    "$newState > 1225 > $stateKindRef",
    "$poRef > 5448 > $newState",
    "$via > 1225 > $occKindRef",
    "$fromState > 1199 > $newState",
    "$via > 4672 > $fromState",
    "$via > 4671 > $newState",
    "return:",
    "  toState: $newState",
    "  viaOccurrence: $via",
  ].join("\n");
  const ADD_QUALIFIED_ASPECT_DSL = [
    "let $aspect = new($entityName-$aspectKindName)",
    "let $entityRef = $entityUid.$entityName",
    "let $aspectKindRef = $aspectKindUid.$aspectKindName",
    "let $qualificationRef = $qualificationUid.$qualificationName",
    "$aspect > 1225 > $aspectKindRef",
    "$aspect > 5020 > $qualificationRef",
    "$entityRef > 1727 > $aspect",
    "return $aspect",
  ].join("\n");

  const PROBE_PARAMS = [
    { name: "stateKindUid", type: "uid", required: true },
    { name: "occurrenceKindUid", type: "uid", required: true },
    { name: "aspectKindUid", type: "uid", required: true },
    { name: "qualificationUid", type: "uid", required: true },
  ];

  const PROBE_RETURNS = [
    { key: "newState", description: "The minted or transitioned-to state." },
    {
      key: "aspect",
      description: "Qualified aspect created against the new state.",
    },
  ];

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;
  let aspectKindUid: number;
  let qualificationUid: number;
  let poUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_dualBranch_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const createKind = async (
    name: string,
    supertypeUid: number,
    supertypeName: string,
  ): Promise<number> => {
    const { uid } = await mintKind(s.factService, {
      name,
      parentUid: supertypeUid,
      parentName: supertypeName,
      collectionUid,
    });
    return uid;
  };

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintIndividual(s.factService, {
      name,
      kindUid,
      kindName,
      collectionUid,
    });
    return uid;
  };

  /** Invoke a method via the s.runtime and return the raw MethodResult. */
  const invokeRaw = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
  ): Promise<any> => {
    const result: any = await s.runtime.invoke(
      entityUid,
      methodName,
      params,
      [collectionUid],
      collectionUid,
    );
    return unwrap(result);
  };

  const factRows = async (relUid: number, lhUid?: number, rhUid?: number) => {
    const conditions = ["rel_type_uid = $1"];
    const params: number[] = [relUid];
    if (lhUid !== undefined) {
      params.push(lhUid);
      conditions.push(`lh_object_uid = $${params.length}`);
    }
    if (rhUid !== undefined) {
      params.push(rhUid);
      conditions.push(`rh_object_uid = $${params.length}`);
    }
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${conditions.join(" AND ")}`,
      params,
    );
    return res.rows;
  };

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

    // Provision throwaway kinds (FactService maintains their lineage caches)
    poKindUid = await createKind(
      uniqueName("TestPOKind"),
      PHYSICAL_OBJECT_UID,
      "physical object",
    );
    stateKindUid = await createKind(
      uniqueName("TestStateKind"),
      STATE_UID,
      "state",
    );
    occurrenceKindUid = await createKind(
      uniqueName("TestOccKind"),
      OCCURRENCE_UID,
      "occurrence",
    );
    aspectKindUid = await createKind(
      uniqueName("TestAspectKind"),
      ASPECT_UID,
      "aspect",
    );
    qualificationUid = await createIndividual(
      aspectKindUid,
      "test aspect kind",
      uniqueName("TestQualification"),
    );

    // The probe and its callees, on the test kinds (not the roots)
    await defineFixtureMethod(s.author, {
      name: "fx_enterState",
      kindUid: poKindUid,
      params: [{ name: "stateKindUid", type: "uid", required: true }],
      dsl: ENTER_STATE_DSL,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_transitionTo",
      kindUid: poKindUid,
      params: [
        { name: "toStateKindUid", type: "uid", required: true },
        { name: "viaOccurrenceKindUid", type: "uid", required: true },
      ],
      dsl: TRANSITION_TO_DSL,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_addQualifiedAspect",
      kindUid: stateKindUid,
      params: [
        { name: "aspectKindUid", type: "uid", required: true },
        { name: "qualificationUid", type: "uid", required: true },
      ],
      dsl: ADD_QUALIFIED_ASPECT_DSL,
    });
    const probeUid = await defineFixtureMethod(s.author, {
      name: METHOD_NAME,
      kindUid: poKindUid,
      params: PROBE_PARAMS,
      returns: PROBE_RETURNS,
      dsl: PROBE_DSL,
    });
    expect(probeUid).toBeGreaterThan(0);

    // One PO individual shared by the sequential first/second write tests
    poUid = await createIndividual(
      poKindUid,
      "physical object",
      uniqueName("ProbePO"),
    );
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("is defined on the test kind and resolvable via registry.lookup", async () => {
    const def = await s.registry.lookup(poKindUid, METHOD_NAME);
    expect(def).toBeDefined();
    expect(def!.name).toBe(METHOD_NAME);
  });

  let firstStateUid: number;

  it("first write takes the MINT branch — enterState binding is visible to the post-branch aspect invoke", async () => {
    const raw = await invokeRaw(poUid, METHOD_NAME, {
      stateKindUid,
      occurrenceKindUid,
      aspectKindUid,
      qualificationUid,
    });

    const newState = raw.returnMap?.newState;
    const aspect = raw.returnMap?.aspect;
    expect(typeof newState).toBe("number");
    expect(typeof aspect).toBe("number");
    firstStateUid = newState;

    // Mint branch ran: PO occupies the new state, and nothing has ended it
    expect(await factRows(HAS_STATE_REL, poUid, newState)).toHaveLength(1);
    expect(
      await factRows(IS_CAUSE_OF_END_OF_REL, undefined, newState),
    ).toHaveLength(0);
    // No transition machinery on a first write
    expect(
      await factRows(SUCCESSOR_STATE_REL, undefined, newState),
    ).toHaveLength(0);

    // THE probe assertion: $newState (bound inside the mint `if:` block) was
    // consumed by the top-level addQualifiedAspect invoke after the branch.
    expect(await factRows(HAS_ASPECT_REL, newState, aspect)).toHaveLength(1);
  }, 30000);

  it("second write takes the TRANSITION branch — destructured binding is visible to the post-branch aspect invoke", async () => {
    expect(typeof firstStateUid).toBe("number");

    const raw = await invokeRaw(poUid, METHOD_NAME, {
      stateKindUid,
      occurrenceKindUid,
      aspectKindUid,
      qualificationUid,
    });

    const newState = raw.returnMap?.newState;
    const aspect = raw.returnMap?.aspect;
    expect(typeof newState).toBe("number");
    expect(typeof aspect).toBe("number");
    expect(newState).not.toBe(firstStateUid);

    // Transition branch ran: 1199 succession + 4672 end-cause against state 1
    expect(
      await factRows(SUCCESSOR_STATE_REL, firstStateUid, newState),
    ).toHaveLength(1);
    expect(
      (await factRows(IS_CAUSE_OF_END_OF_REL, undefined, firstStateUid)).length,
    ).toBeGreaterThanOrEqual(1);
    // New state is occupied and open
    expect(await factRows(HAS_STATE_REL, poUid, newState)).toHaveLength(1);
    expect(
      await factRows(IS_CAUSE_OF_END_OF_REL, undefined, newState),
    ).toHaveLength(0);

    // THE probe assertion, transition side: $newState from the destructured
    // capture inside the second `if:` block reached the top-level invoke.
    expect(await factRows(HAS_ASPECT_REL, newState, aspect)).toHaveLength(1);
    // And the aspect went on the NEW state, not the ended one
    expect(await factRows(HAS_ASPECT_REL, firstStateUid, aspect)).toHaveLength(
      0,
    );
  }, 30000);

  it("absence-of-fact query inside the method saw exactly one current state on the second write", async () => {
    // Mirror the method's own negated query directly against the DB: after
    // two writes, exactly one 5448 target of the PO has no 4672 against it.
    const res = await pgPool.query(
      `SELECT f.rh_object_uid FROM facts f
       WHERE f.lh_object_uid = $1 AND f.rel_type_uid = $2
         AND NOT EXISTS (
           SELECT 1 FROM facts e
           WHERE e.rel_type_uid = $3 AND e.rh_object_uid = f.rh_object_uid
         )`,
      [poUid, HAS_STATE_REL, IS_CAUSE_OF_END_OF_REL],
    );
    expect(res.rows).toHaveLength(1);
    expect(Number(res.rows[0].rh_object_uid)).not.toBe(firstStateUid);
  }, 30000);
});
