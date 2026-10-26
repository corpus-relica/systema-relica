import { Pool } from "pg";
import Redis from "ioredis";
import { e2ePool, e2eRedis, mintKind } from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * End-to-end tests for the Vantage-API anchor wrapper methods (#737):
 *   - anchorAtPoint  → setOccurrencePoint
 *   - anchorWithPeriod → setOccurrencePeriod
 *   - anchorBegin → setOccurrenceBegin
 *   - anchorEnd → setOccurrenceEnd
 *
 * Each wrapper is a thin delegation — produces identical facts to its target.
 *
 * Content check (#1056, moved from src/ in #1081): checks the methods as
 * stored on dev, on a throwaway clone of the dev snapshot (`yarn workspace
 * @relica/archivist content:check`). It installs nothing, and fails if a
 * method is missing. A failure is a finding about dev content.
 */
describe("Anchor wrapper methods — content check (#737)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;

  const OCCURRENCE_UID = 193671;
  const POINT_IN_TIME_UID = 550023;
  const PERIOD_IN_TIME_UID = 2064;

  let collectionUid: number;
  let occurrenceKindUid: number;
  let occurrenceKindName: string;

  const uniqueName = (prefix: string) =>
    `${prefix}_anchor_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  const findClassificationFactByEntity = async (
    entityUid: number,
  ): Promise<any | null> => {
    const rows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225",
      [entityUid],
    );
    return rows[0] ?? null;
  };

  const createOccurrence = async (prefix: string): Promise<number> => {
    const name = uniqueName(prefix);
    const res: any = await s.runtime.invoke(
      occurrenceKindUid,
      "createOccurrence",
      { name, kindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(res);
    return Number(raw.returnMap?.newEntity);
  };

  const REQUIRED_METHODS = [
    { kindUid: 193671, name: "createOccurrence" },
    { kindUid: 790123, name: "anchorAtPoint" },
    { kindUid: 790123, name: "anchorWithPeriod" },
    { kindUid: 790123, name: "anchorBegin" },
    { kindUid: 790123, name: "anchorEnd" },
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

    occurrenceKindName = uniqueName("TestAnchorKind");
    // FactService maintains the kind's lineage cache.
    ({ uid: occurrenceKindUid } = await mintKind(s.factService, {
      name: occurrenceKindName,
      parentUid: OCCURRENCE_UID,
      parentName: "occurrence",
      collectionUid,
    }));
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("anchorAtPoint", () => {
    it("produces the same 4-fact direct-point anchor as setOccurrencePoint", async () => {
      const occUid = await createOccurrence("AnchorPt");

      const atMs = Date.now();
      const res: any = await s.runtime.invoke(
        occUid,
        "anchorAtPoint",
        { atMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(res);

      expect(raw.createdFacts).toHaveLength(4);

      // 4800 fact: occurrence → point
      const locRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4800",
        [occUid],
      );
      expect(locRows).toHaveLength(1);
      const pointUid = Number(locRows[0].rh_object_uid);

      // Point classified as point-in-time (550023)
      const pointClass = await findClassificationFactByEntity(pointUid);
      expect(pointClass).toBeDefined();
      expect(Number(pointClass.rh_object_uid)).toBe(POINT_IN_TIME_UID);
      // the interned point (#1139): <ms>·<time-in-ms UID>
      expect(pointClass.lh_object_name).toMatch(new RegExp(`^${atMs}·\\d+$`));

      // No period facts (4872, 1384, 1281) on the occurrence
      const periodRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid IN (4872, 1384, 1281)",
        [occUid],
      );
      expect(periodRows).toHaveLength(0);
    }, 30000);
  });

  describe("anchorWithPeriod", () => {
    it("produces the same 10-fact period chain as setOccurrencePeriod", async () => {
      const occUid = await createOccurrence("AnchorPeriod");

      const beginMs = Date.now();
      const endMs = beginMs + 3600_000;
      const res: any = await s.runtime.invoke(
        occUid,
        "anchorWithPeriod",
        { beginMs, endMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(res);

      expect(raw.createdFacts).toHaveLength(10);

      // 4872 fact: occurrence → period
      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occUid],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);

      // Period classified as period-in-time (2064)
      const periodClass = await findClassificationFactByEntity(periodUid);
      expect(Number(periodClass.rh_object_uid)).toBe(PERIOD_IN_TIME_UID);

      // Period has begin (1384) and end (1281)
      const beginRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1384",
        [periodUid],
      );
      expect(beginRows).toHaveLength(1);
      const beginPointUid = Number(beginRows[0].rh_object_uid);

      const endRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endRows).toHaveLength(1);
      const endPointUid = Number(endRows[0].rh_object_uid);
      expect(endPointUid).not.toBe(beginPointUid);
    }, 30000);
  });

  describe("anchorBegin", () => {
    it("opens a period with begin point, no end (same as setOccurrenceBegin)", async () => {
      const occUid = await createOccurrence("AnchorBegin");

      const atMs = Date.now();
      const res: any = await s.runtime.invoke(
        occUid,
        "anchorBegin",
        { atMs },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(res);

      expect(raw.createdFacts.length).toBeGreaterThanOrEqual(5);

      // 4872 fact exists
      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occUid],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);

      // Period has begin (1384) but no end (1281)
      const beginRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1384",
        [periodUid],
      );
      expect(beginRows).toHaveLength(1);

      const endRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endRows).toHaveLength(0);
    }, 30000);
  });

  describe("anchorEnd", () => {
    it("closes an existing open period (same as setOccurrenceEnd)", async () => {
      const occUid = await createOccurrence("AnchorEnd");

      // First open a period via anchorBegin
      const beginMs = Date.now();
      await s.runtime.invoke(
        occUid,
        "anchorBegin",
        { atMs: beginMs },
        [collectionUid],
        collectionUid,
      );

      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occUid],
      );
      const periodUid = Number(duringRows[0].rh_object_uid);

      // Now close via anchorEnd
      const endMs = beginMs + 3600_000;
      const endRes: any = await s.runtime.invoke(
        occUid,
        "anchorEnd",
        { atMs: endMs },
        [collectionUid],
        collectionUid,
      );
      const endRaw = unwrap(endRes);

      expect(endRaw.createdFacts.length).toBeGreaterThanOrEqual(1);

      // Period now has both 1384 and 1281
      const endRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endRows).toHaveLength(1);
    }, 30000);

    it("gives an occurrence with no period one that only ends (#1349)", async () => {
      const occUid = await createOccurrence("AnchorEndNoPeriod");

      const res: any = await s.runtime.invoke(
        occUid,
        "anchorEnd",
        { atMs: Date.now() },
        [collectionUid],
        collectionUid,
      );
      const raw = unwrap(res);

      // periodUntil: period 1225 + new point (3) + 1281, then 4872 = 6
      expect(raw.createdFacts).toHaveLength(6);
      const duringRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 4872",
        [occUid],
      );
      expect(duringRows).toHaveLength(1);
      const periodUid = Number(duringRows[0].rh_object_uid);
      const beginRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1384",
        [periodUid],
      );
      expect(beginRows).toHaveLength(0);
      const endRows = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = 1281",
        [periodUid],
      );
      expect(endRows).toHaveLength(1);
    }, 30000);
  });
});
