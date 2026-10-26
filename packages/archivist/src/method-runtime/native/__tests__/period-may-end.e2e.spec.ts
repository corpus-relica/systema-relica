import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
  mintIndividual,
} from "../../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../../test/e2e/method-services";

/**
 * Platform: `assert: periodMayEnd($period)` against Postgres (#1349, #1081).
 * period-validators.spec.ts answers its queries from tables; this runs them:
 * a period with no 1281 end may end, one that ends is refused naming the
 * thing it is the period of (its 4872) and the end's time, and the whole
 * invoke writes nothing. Until #1081 only the seeded closePeriod ran this
 * SQL, and that is content.
 */
describe("assert: periodMayEnd — platform E2E (#1081)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let periodKind: number;
  let occurrenceKind: number;
  let timeInMs: number;

  const PERIOD_UID = 2064;
  const OCCURRENCE_UID = 193671;
  const POINT_IN_TIME_UID = 550023;
  const END_MS = Date.UTC(2026, 0, 2);
  const END_ISO = new Date(END_MS).toISOString();

  // closePeriod's shape, without its own lookups.
  const CLOSE_DSL = [
    "let $period = $entityUid.$entityName",
    "let $point = $pointUid.$pointName",
    "assert: periodMayEnd($period)",
    "$period > 1281 > $point",
  ].join("\n");

  let counter = 0;
  const unique = (label: string): string => `fx ${label} ${++counter}`;

  const close = async (period: number, point: number): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      period,
      "fx_close",
      { pointUid: point },
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  /** A point in time with its ms value, as findOrCreatePoint writes one. */
  const point = async (ms: number): Promise<number> => {
    const [classification] = await insertFacts(s.factService, [
      {
        lh_object_uid: 1,
        lh_object_name: `${ms}·${timeInMs}`,
        rel_type_uid: 1225,
        rh_object_uid: POINT_IN_TIME_UID,
        collection_uid: collectionUid,
      },
      {
        lh_object_uid: 2,
        lh_object_name: String(ms),
        rel_type_uid: 1726,
        rh_object_uid: timeInMs,
        collection_uid: collectionUid,
      },
      {
        lh_object_uid: 1,
        rel_type_uid: 5025,
        rh_object_uid: 2,
        collection_uid: collectionUid,
      },
    ]);
    return Number(classification.lh_object_uid);
  };

  const period = async (): Promise<number> =>
    (
      await mintIndividual(s.factService, {
        name: unique("period"),
        kindUid: periodKind,
        collectionUid,
      })
    ).uid;

  const endsOf = async (uid: number): Promise<number[]> =>
    (
      await pgPool.query(
        `SELECT rh_object_uid FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = 1281 ORDER BY fact_uid`,
        [uid],
      )
    ).rows.map((row) => Number(row.rh_object_uid));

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
    // Relica-made (its UID differs per environment), so found by name.
    const [unit] = (
      await pgPool.query(
        `SELECT lh_object_uid FROM facts
          WHERE lh_object_name = 'time in milliseconds'
            AND rel_type_uid = 1146 AND rh_object_uid = 4690
          ORDER BY fact_uid LIMIT 1`,
      )
    ).rows;
    if (!unit) throw new Error("No 'time in milliseconds' kind under 4690");
    timeInMs = Number(unit.lh_object_uid);

    periodKind = await mintFixtureKind(s.factService, {
      name: "fx_periodKind",
      parentUid: PERIOD_UID,
      parentName: "period in time",
      collectionUid,
    });
    occurrenceKind = await mintFixtureKind(s.factService, {
      name: "fx_occurrenceKind",
      parentUid: OCCURRENCE_UID,
      parentName: "occurrence",
      collectionUid,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_close",
      kindUid: periodKind,
      params: [{ name: "pointUid", type: "number", required: true }],
      dsl: CLOSE_DSL,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("lets a period with no end end", async () => {
    const p = await period();
    const end = await point(END_MS);

    const result = await close(p, end);

    expect(result.createdFacts).toHaveLength(1);
    expect(await endsOf(p)).toEqual([end]);
  }, 20000);

  it("refuses a second end, naming what the period is of and when it ends, and writes nothing", async () => {
    const p = await period();
    const ownerName = unique("meeting");
    const { uid: owner } = await mintIndividual(s.factService, {
      name: ownerName,
      kindUid: occurrenceKind,
      collectionUid,
    });
    await insertFacts(s.factService, [
      {
        lh_object_uid: owner,
        rel_type_uid: 4872,
        rh_object_uid: p,
        collection_uid: collectionUid,
      },
    ]);
    const firstEnd = await point(END_MS);
    const laterEnd = await point(END_MS + 3_600_000);
    await close(p, firstEnd);

    const refusal = close(p, laterEnd);

    await expect(refusal).rejects.toThrow(ownerName);
    await expect(refusal).rejects.toThrow(
      `already ends at ${END_ISO}. reanchorEnd moves an end.`,
    );
    expect(await endsOf(p)).toEqual([firstEnd]);
  }, 20000);

  it("names the period itself when it is the period of nothing", async () => {
    const periodName = unique("lone period");
    const { uid: p } = await mintIndividual(s.factService, {
      name: periodName,
      kindUid: periodKind,
      collectionUid,
    });
    const firstEnd = await point(END_MS);
    await close(p, firstEnd);

    const refusal = close(p, await point(END_MS + 1));

    await expect(refusal).rejects.toThrow(periodName);
    await expect(refusal).rejects.toThrow(`already ends at ${END_ISO}`);
    expect(await endsOf(p)).toEqual([firstEnd]);
  }, 20000);
});
