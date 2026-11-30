import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/** The two date columns as ISO text: a timestamptz reads as a Date (#1453) */
const isoDates = (row: any) =>
  row && {
    ...row,
    effective_from:
      row.effective_from instanceof Date
        ? row.effective_from.toISOString()
        : row.effective_from,
    latest_update:
      row.latest_update instanceof Date
        ? row.latest_update.toISOString()
        : row.latest_update,
  };

/**
 * #1451, against the file's clone: a new fact's start of validity
 * (`effective_from`, Gellish column 9) is the one its writer states;
 * otherwise a new 1146 or 1726 starts now (a concept starts when it is
 * proposed) and every other fact gets none, never the clock.
 */
describe("start of validity at write time — E2E (#1451)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let kindUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const KIND_NAME = "fx_start_kind";
  const STATED = "1999-05-04T00:00:00.000Z";

  const unique = (prefix: string) =>
    `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const startOf = async (factUid: number) =>
    (
      await pgPool.query(
        `SELECT effective_from, latest_update FROM facts WHERE fact_uid = $1`,
        [factUid],
      )
    ).rows.map(isoDates)[0];

  const expectStartedNow = async (factUid: number, before: number) => {
    const { effective_from } = await startOf(factUid);
    expect(effective_from).toBeTruthy();
    expect(Date.parse(effective_from)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(effective_from)).toBeLessThanOrEqual(Date.now() + 1000);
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
    kindUid = await mintFixtureKind(s.factService, {
      name: KIND_NAME,
      parentUid: PHYSICAL_OBJECT_UID,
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

  it("no start for a classification, on a batch write and on relateByTriple", async () => {
    const individual = await mintIndividual(s.factService, {
      name: unique("fx_thing"),
      kindUid,
      kindName: KIND_NAME,
      collectionUid,
    });
    expect((await startOf(individual.factUid)).effective_from).toBeNull();

    const otherKind = await mintFixtureKind(s.factService, {
      name: unique("fx_other_kind"),
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    });
    const related = await s.factService.relateByTriple(
      individual.uid,
      1225,
      otherKind,
      { collection_uid: collectionUid } as any,
      null,
    );
    const stored = await startOf(Number(related.fact_uid));
    expect(stored.effective_from).toBeNull();
    // The date of latest change is still the write time.
    expect(stored.latest_update).toBeTruthy();
  }, 20000);

  it("start for a 1146 and a 1726: a new kind and a new value start now", async () => {
    const before = Date.now();
    const kind = await mintKind(s.factService, {
      name: unique("fx_new_kind"),
      parentUid: kindUid,
      parentName: KIND_NAME,
      collectionUid,
    });
    await expectStartedNow(kind.factUid, before);

    const [value] = await insertFacts(s.factService, [
      {
        lh_object_uid: 1,
        lh_object_name: unique("fx_value"),
        rel_type_uid: 1726,
        rel_type_name: "is a qualification of",
        rh_object_uid: kindUid,
        rh_object_name: KIND_NAME,
        collection_uid: collectionUid,
      },
    ]);
    await expectStartedNow(Number(value.fact_uid), before);

    const otherKind = await mintFixtureKind(s.factService, {
      name: unique("fx_second_parent"),
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid,
    });
    const related = await s.factService.relateByTriple(
      kind.uid,
      1146,
      otherKind,
      { collection_uid: collectionUid } as any,
      null,
    );
    await expectStartedNow(Number(related.fact_uid), before);
  }, 20000);

  it("stated start is kept, for a classification and for a specialization", async () => {
    const individual = await mintIndividual(s.factService, {
      name: unique("fx_dated_thing"),
      kindUid,
      kindName: KIND_NAME,
      collectionUid,
      effective_from: STATED,
    });
    expect((await startOf(individual.factUid)).effective_from).toBe(STATED);

    const kind = await mintKind(s.factService, {
      name: unique("fx_dated_kind"),
      parentUid: kindUid,
      parentName: KIND_NAME,
      collectionUid,
      effective_from: STATED,
    });
    expect((await startOf(kind.factUid)).effective_from).toBe(STATED);
  }, 20000);

  it("method fact steps follow the rule: a kind a method makes starts now, an individual it makes has no start", async () => {
    const makeKind = unique("fx_makeKind");
    const makeThing = unique("fx_makeThing");
    await defineFixtureMethod(s.author, {
      name: makeKind,
      kindUid,
      params: [{ name: "kindName", type: "string", required: true }],
      dsl: [
        "let $self = $entityUid.$entityName",
        "let $kind = new($kindName)",
        "$kind > 1146 > $self",
      ].join("\n"),
      isStatic: true,
    });
    await defineFixtureMethod(s.author, {
      name: makeThing,
      kindUid,
      params: [{ name: "thingName", type: "string", required: true }],
      dsl: [
        "let $self = $entityUid.$entityName",
        "let $thing = new($thingName)",
        "$thing > 1225 > $self",
      ].join("\n"),
      isStatic: true,
    });

    const createdBy = async (
      method: string,
      params: Record<string, string>,
    ) => {
      const resolved: any = await s.runtime.invoke(
        kindUid,
        method,
        params,
        [collectionUid],
        collectionUid,
        collectionUid,
      );
      const [created] = (resolved.raw ?? resolved).createdFacts;
      return Number(created);
    };

    const before = Date.now();
    await expectStartedNow(
      await createdBy(makeKind, { kindName: unique("fx made kind") }),
      before,
    );
    const thingFact = await createdBy(makeThing, {
      thingName: unique("fx made thing"),
    });
    expect((await startOf(thingFact)).effective_from).toBeNull();
  }, 30000);
});
