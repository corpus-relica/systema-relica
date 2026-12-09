import { Pool } from "pg";
import Redis from "ioredis";
import { e2ePool, e2eRedis, mintIndividual } from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * End-to-end tests for aspect methods dispatched on State entities (#689).
 *
 * Provisions a synthetic state instance directly under State (790123),
 * then exercises the full addQualifiedAspect → getAspects → removeAspect
 * lifecycle through MethodRuntimeService.invoke against a live PostgreSQL
 * + Redis. This proves that:
 *
 *   1. The graph contains the four aspect methods wired to State
 *      (via 2069 dual-registration).
 *   2. TypeDetectorService recognises a State individual.
 *   3. MethodRuntimeService.resolveDispatchChain finds the State-registered
 *      method via the dispatch chain walk.
 *   4. The kind-agnostic DSL bodies actually create real facts in PG when
 *      $entityUid resolves to a state entity.
 *
 * Content check (#1056, moved from src/ in #1081): checks the methods as
 * stored on dev, on a throwaway clone of the dev snapshot (`yarn workspace
 * @relica/archivist content:check`). It installs nothing, and fails if a
 * method is missing. A failure is a finding about dev content.
 */
describe("Aspect methods on State entities — content check (#689)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const STATE_UID = 790123;

  let collectionUid: number;
  let stateInstanceUid: number;
  let stateInstanceName: string;

  // Discovered from existing DB rows — same approach as remove-aspect.e2e.spec.ts
  let aspectKindUid: number;
  let qualificationUid: number;

  const uniqueName = (prefix: string) =>
    `${prefix}_aspects_on_state_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const REQUIRED_METHODS = [
    { kindUid: 790123, name: "addQualifiedAspect" },
    { kindUid: 790123, name: "addQuantitativeAspect" },
    { kindUid: 790123, name: "getAspects" },
    { kindUid: 790123, name: "removeAspect" },
  ];

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await s.registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );

    // An existing qualified aspect gives an aspect kind and one of its values.
    const aspectRows = await pgPool.query(
      `SELECT f1.rh_object_uid AS aspect_uid,
              f2.rh_object_uid AS aspect_kind_uid,
              f3.rh_object_uid AS qualification_uid
         FROM facts f1
         JOIN facts f2 ON f2.lh_object_uid = f1.rh_object_uid AND f2.rel_type_uid = 1225
         JOIN facts f3 ON f3.lh_object_uid = f1.rh_object_uid AND f3.rel_type_uid = 5020
         WHERE f1.rel_type_uid = 1727
         ORDER BY f1.fact_uid
         LIMIT 1`,
    );
    if (aspectRows.rows.length === 0) {
      throw new Error(
        "Content check: no qualified aspect in the dev snapshot to take an aspect kind and value from",
      );
    }
    aspectKindUid = Number(aspectRows.rows[0].aspect_kind_uid);
    qualificationUid = Number(aspectRows.rows[0].qualification_uid);

    // Provision a synthetic state instance classified directly under State
    // (790123). The runtime will detect it as an INDIVIDUAL of quintType
    // STATE, walk lineageOf(790123), and look up methods at 790123.
    stateInstanceName = uniqueName("TestState");
    ({ uid: stateInstanceUid } = await mintIndividual(s.factService, {
      name: stateInstanceName,
      kindUid: STATE_UID,
      kindName: "state",
      collectionUid,
    }));
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("full lifecycle — addQualifiedAspect → getAspects → removeAspect on a state instance", () => {
    let createdAspectUid: number;
    let possessionFactUid: number;

    it("addQualifiedAspect dispatches to the State-registered method and writes real facts", async () => {
      await s.runtime.invoke(
        stateInstanceUid,
        "addQualifiedAspect",
        { aspectKindUid, qualificationUid },
        [collectionUid],
        collectionUid,
      );

      // Verify the possession fact (1727) lh = stateInstanceUid lands in PG
      const posRows = await pgPool.query(
        `SELECT fact_uid, lh_object_uid, rh_object_uid, rel_type_uid
           FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = 1727
          ORDER BY fact_uid DESC
          LIMIT 1`,
        [stateInstanceUid],
      );
      expect(posRows.rows).toHaveLength(1);
      const posRow = posRows.rows[0];
      possessionFactUid = Number(posRow.fact_uid);
      createdAspectUid = Number(posRow.rh_object_uid);

      // Verify the aspect's classification (1225) and qualification (5020) facts also exist
      const aspectFacts = await pgPool.query(
        `SELECT fact_uid, rel_type_uid, rh_object_uid
           FROM facts
          WHERE lh_object_uid = $1
          ORDER BY fact_uid ASC`,
        [createdAspectUid],
      );
      const relUids = aspectFacts.rows.map((r) => Number(r.rel_type_uid));
      expect(relUids).toEqual(expect.arrayContaining([1225, 5020]));

      const classRow = aspectFacts.rows.find(
        (r) => Number(r.rel_type_uid) === 1225,
      );
      expect(classRow).toBeDefined();
      expect(Number(classRow.rh_object_uid)).toBe(aspectKindUid);

      const qualRow = aspectFacts.rows.find(
        (r) => Number(r.rel_type_uid) === 5020,
      );
      expect(qualRow).toBeDefined();
      expect(Number(qualRow.rh_object_uid)).toBe(qualificationUid);
    }, 15000);

    it("getAspects on the state instance returns the aspect created above", async () => {
      const result: any = await s.runtime.invoke(
        stateInstanceUid,
        "getAspects",
        {},
        [collectionUid],
        collectionUid,
      );

      // Passthrough resolver wraps the raw MethodResult in { type: 'passthrough', raw }
      const raw = result?.raw ?? result;
      const results: number[] = (
        (raw?.returnMap?.results as number[]) ?? []
      ).map(Number);

      expect(results).toContain(createdAspectUid);
    }, 15000);

    it("removeAspect on the state instance deletes the aspect and its possession fact", async () => {
      await s.runtime.invoke(
        stateInstanceUid,
        "removeAspect",
        { aspectUid: createdAspectUid },
        [collectionUid],
        collectionUid,
      );

      // The 1727 possession fact should be gone (with the aspect)
      const posAfter = await pgPool.query(
        `SELECT fact_uid FROM facts WHERE fact_uid = $1`,
        [possessionFactUid],
      );
      expect(posAfter.rows).toHaveLength(0);

      // The aspect entity should have no remaining facts
      const aspectFactsAfter = await pgPool.query(
        `SELECT fact_uid FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
        [createdAspectUid],
      );
      expect(aspectFactsAfter.rows).toHaveLength(0);
    }, 15000);
  });

  describe("addQuantitativeAspect — dispatches to State-registered method", () => {
    it("writes a quantitative aspect to a state instance", async () => {
      await s.runtime.invoke(
        stateInstanceUid,
        "addQuantitativeAspect",
        {
          aspectKindUid,
          valueStr: "42.00",
        },
        [collectionUid],
        collectionUid,
      );

      const posRows = await pgPool.query(
        `SELECT fact_uid, rh_object_uid
           FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = 1727
          ORDER BY fact_uid DESC
          LIMIT 1`,
        [stateInstanceUid],
      );
      expect(posRows.rows).toHaveLength(1);

      const aspectUid = Number(posRows.rows[0].rh_object_uid);

      // The quantitative aspect should have a 5025 (scale-value) fact pointing
      // at the number as written (#28, MDR-003)
      const valueRows = await pgPool.query(
        `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 5025 LIMIT 1`,
        [aspectUid],
      );
      expect(valueRows.rows).toHaveLength(1);
      expect(String(valueRows.rows[0].rh_object_uid)).toBe("#4200E-2");
    }, 15000);
  });
});
