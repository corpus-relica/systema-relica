import { Pool } from "pg";
import Redis from "ioredis";
import { e2ePool, e2eRedis } from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * findOrCreatePoint interns a point in time by its value — content check.
 *
 * The first call for a value writes the point (`point > 1225 > 550023`), its
 * value (`value > 1726 > time in milliseconds`) and `point > 5025 > value`;
 * a second call for the same value writes nothing and answers the same
 * point; another value gives another point. It is the kind's method (1727 on
 * 550023, #1304), so it is called on the point-in-time kind.
 *
 * Content check (#1056, moved from src/ in #1081): checks the method as
 * stored on dev, on a throwaway clone of the dev snapshot (`yarn workspace
 * @relica/archivist content:check`). It installs nothing, and fails if the
 * method is missing. A failure is a finding about dev content. The shape it
 * relies on (findOrNew + `if: not_exists`) is pinned as platform by
 * compound-method-shapes.e2e.spec.ts.
 */
describe("findOrCreatePoint — content check", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let timeInMs: number;

  const POINT_IN_TIME_KIND_UID = 550023;

  const REQUIRED_METHODS = [
    { kindUid: POINT_IN_TIME_KIND_UID, name: "findOrCreatePoint" },
  ];

  const queryFacts = async (where: string, params: any[]): Promise<any[]> =>
    (await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params)).rows;

  const findOrCreatePoint = async (valueMs: number): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      POINT_IN_TIME_KIND_UID,
      "findOrCreatePoint",
      { valueMs, unitUid: timeInMs, unitName: "time in milliseconds" },
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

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
    // Relica-made (its UID differs per environment), so found by name.
    const [unit] = await queryFacts(
      `lh_object_name = 'time in milliseconds' AND rel_type_uid = 1146
         AND rh_object_uid = 4690 ORDER BY fact_uid LIMIT 1`,
      [],
    );
    if (!unit) {
      throw new Error(
        "Content check: no 'time in milliseconds' kind under 4690 in the dev snapshot",
      );
    }
    timeInMs = Number(unit.lh_object_uid);
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  const uniqueValueMs = () => Date.now() + Math.floor(Math.random() * 1000000);

  it("first call creates point entity with 3 structural facts in PostgreSQL", async () => {
    const result = await findOrCreatePoint(uniqueValueMs());

    expect(result.createdFacts).toHaveLength(3);
    const pointUid = Number(result.returnMap.point);

    // point → 1225 → point-in-time (550023)
    const classifyFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1225 AND rh_object_uid = 550023",
      [pointUid],
    );
    expect(classifyFacts).toHaveLength(1);

    // point → 5025 → value entity
    const scaleFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 5025",
      [pointUid],
    );
    expect(scaleFacts).toHaveLength(1);
    const valueEntityUid = Number(scaleFacts[0].rh_object_uid);

    // value → 1726 → time in milliseconds
    const qualFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = 1726 AND rh_object_uid = $2",
      [valueEntityUid, timeInMs],
    );
    expect(qualFacts).toHaveLength(1);
  }, 20000);

  it("second call with same (valueMs, unitUid) returns same point, 0 new facts", async () => {
    const valueMs = uniqueValueMs();

    const first = await findOrCreatePoint(valueMs);
    expect(first.createdFacts).toHaveLength(3);
    const pointUid = Number(first.returnMap.point);

    const second = await findOrCreatePoint(valueMs);

    expect(Number(second.returnMap.point)).toBe(pointUid);
    expect(second.createdFacts ?? []).toHaveLength(0);
  }, 20000);

  it("different valueMs produces different point entities", async () => {
    const valueA = uniqueValueMs();
    const valueB = valueA + 999999;

    const resultA = await findOrCreatePoint(valueA);
    const resultB = await findOrCreatePoint(valueB);

    expect(Number(resultA.returnMap.point)).not.toBe(
      Number(resultB.returnMap.point),
    );
    expect(resultA.createdFacts).toHaveLength(3);
    expect(resultB.createdFacts).toHaveLength(3);
  }, 20000);
});
