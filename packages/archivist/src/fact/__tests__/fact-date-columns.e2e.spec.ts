import Redis from "ioredis";
import { Pool } from "pg";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
  mintIndividual,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";
import { statedTimestamp } from "../start-of-validity";

/**
 * #1453, against the file's clone: `effective_from` and `latest_update` are
 * timestamptz since migration 036, so a stated value that isn't a date must
 * never reach them, and no create path may store '' in either.
 */
describe("fact date columns — E2E (#1453)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let kindUid: number;

  const PHYSICAL_OBJECT = 730044;
  const LINK_REL = 5754;
  const NOT_DATES = ["not a date", "2023-02-31", ""];

  const unique = (prefix: string) =>
    `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  /** The two columns as stored text (varchar or timestamptz alike) */
  const datesOf = async (factUid: number) =>
    (
      await pgPool.query(
        `SELECT effective_from::text AS effective_from,
                latest_update::text AS latest_update
           FROM facts WHERE fact_uid = $1`,
        [factUid],
      )
    ).rows[0];
  /** A stored date's instant, from either column type's text */
  const instant = (text: string | null) => Date.parse(statedTimestamp(text)!);

  const pair = async () => {
    const a = await mintIndividual(s.factService, {
      name: unique("fx dates a"),
      kindUid,
      collectionUid,
    });
    const b = await mintIndividual(s.factService, {
      name: unique("fx dates b"),
      kindUid,
      collectionUid,
    });
    return { a, b };
  };

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    kindUid = await mintFixtureKind(s.factService, {
      name: "fx_date_columns",
      parentUid: PHYSICAL_OBJECT,
      parentName: "physical object",
      collectionUid,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("no create path stores an empty string in either date column", async () => {
    const written: number[] = [];
    for (const blank of ["", null]) {
      const { a, b } = await pair();
      const [viaBatch] = await insertFacts(s.factService, [
        {
          lh_object_uid: a.uid,
          rel_type_uid: LINK_REL,
          rh_object_uid: b.uid,
          collection_uid: collectionUid,
          effective_from: blank,
          latest_update: blank,
        } as any,
      ]);
      written.push(Number(viaBatch.fact_uid));

      const second = await pair();
      const single = await s.factService.submitBinaryFact(
        {
          lh_object_uid: second.a.uid,
          rel_type_uid: LINK_REL,
          rh_object_uid: second.b.uid,
          collection_uid: collectionUid,
          effective_from: blank,
          latest_update: blank,
        } as any,
        null,
      );
      written.push(Number((single as any).fact_uid));

      const third = await pair();
      const related = await s.factService.relateByTriple(
        third.a.uid,
        LINK_REL,
        third.b.uid,
        {
          collection_uid: collectionUid,
          effective_from: blank,
          latest_update: blank,
        } as any,
        null,
      );
      written.push(Number(related.fact_uid));
    }

    expect(written).toHaveLength(6);
    for (const factUid of written) {
      const row = await datesOf(factUid);
      expect([factUid, row.effective_from]).toEqual([factUid, null]);
      // the date of latest change is the write time, never ''
      expect(row.latest_update).toBeTruthy();
      expect(row.latest_update).not.toBe("");
    }
  }, 60000);

  it("a stated start that is not a date is dropped on every create path", async () => {
    for (const stated of NOT_DATES) {
      const { a, b } = await pair();
      const [viaBatch] = await insertFacts(s.factService, [
        {
          lh_object_uid: a.uid,
          rel_type_uid: LINK_REL,
          rh_object_uid: b.uid,
          collection_uid: collectionUid,
          effective_from: stated,
          latest_update: stated,
        } as any,
      ]);
      const second = await pair();
      const related = await s.factService.relateByTriple(
        second.a.uid,
        LINK_REL,
        second.b.uid,
        {
          collection_uid: collectionUid,
          effective_from: stated,
          latest_update: stated,
        } as any,
        null,
      );
      // submitBinaryFact: the path fact:create and fact:submitFact take
      const third = await pair();
      const single: any = await s.factService.submitBinaryFact(
        {
          lh_object_uid: third.a.uid,
          rel_type_uid: LINK_REL,
          rh_object_uid: third.b.uid,
          collection_uid: collectionUid,
          effective_from: stated,
          latest_update: stated,
        } as any,
        null,
      );
      for (const factUid of [
        Number(viaBatch.fact_uid),
        Number(related.fact_uid),
        Number(single.fact_uid),
      ]) {
        const row = await datesOf(factUid);
        // a link fact (not 1146/1726) gets no start when none is readable
        expect([stated, row.effective_from]).toEqual([stated, null]);
        // and the write time as its date of latest change
        expect(Date.now() - instant(row.latest_update)).toBeLessThan(60000);
      }
    }
  }, 60000);

  it("an in-process edit with an empty or unreadable date leaves the column readable", async () => {
    const { a, b } = await pair();
    const [row] = await insertFacts(s.factService, [
      {
        lh_object_uid: a.uid,
        rel_type_uid: LINK_REL,
        rh_object_uid: b.uid,
        collection_uid: collectionUid,
        effective_from: "1999-05-04",
      } as any,
    ]);
    const factUid = Number(row.fact_uid);
    expect(instant((await datesOf(factUid)).effective_from)).toBe(
      Date.parse("1999-05-04T00:00:00Z"),
    );

    // unreadable text: not written, the start stays
    await s.factService.upsertFact(
      factUid,
      { effective_from: "2023-02-31", partial_definition: "edited" },
      null,
    );
    expect(instant((await datesOf(factUid)).effective_from)).toBe(
      Date.parse("1999-05-04T00:00:00Z"),
    );

    // '' clears it
    await s.factService.upsertFact(factUid, { effective_from: "" }, null);
    expect((await datesOf(factUid)).effective_from).toBeNull();

    // a date sets it again, as UTC
    await s.factService.upsertFact(
      factUid,
      { effective_from: "2001-02-03" },
      null,
    );
    expect(instant((await datesOf(factUid)).effective_from)).toBe(
      Date.parse("2001-02-03T00:00:00Z"),
    );
  }, 60000);
});
