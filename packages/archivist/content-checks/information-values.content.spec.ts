import { Pool } from "pg";
import Redis from "ioredis";
import { e2ePool, e2eRedis, mintIndividual } from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * Information stored as values (#1186): a piece of information is a value of
 * an information kind (`x > 1726 > note`, #1121), and a method runs on it as
 * on an individual of that kind. A value of any other kind (a colour, a unit)
 * takes no methods.
 *
 *   - a note made by recordInformation takes describes and presentOn, and
 *     getCarriers reads the carrier back;
 *   - the library's editions of MSS SP-75 (values of "MSS standard", both
 *     next versions of the standard) read as a tree with two current
 *     versions;
 *   - the library's red (a value of colour) is refused, naming what it is a
 *     value of, and recordInformation isn't offered on colour.
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */
describe("information stored as values — content check (#1186)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const INFORMATION = 970002;
  const NOTE = 490217;
  const PERSON = 990010;
  const ELECTRONIC_DATA_FILE = 490533;

  const REQUIRED_METHODS = [
    { kindUid: INFORMATION, name: "recordInformation" },
    { kindUid: INFORMATION, name: "describes" },
    { kindUid: INFORMATION, name: "presentOn" },
    { kindUid: INFORMATION, name: "getCarriers" },
    { kindUid: INFORMATION, name: "getVersions" },
    { kindUid: INFORMATION, name: "getCurrentVersions" },
  ];

  const suffix = `iv1186_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const named = (prefix: string) => `${prefix} ${suffix}`;

  const invoke = (
    target: number,
    method: string,
    params: Record<string, unknown> = {},
    visible: number[] = [collectionUid],
  ): Promise<any> =>
    s.runtime
      .invoke(target, method, params, visible, collectionUid, collectionUid)
      .then((r: any) => r.raw ?? r);

  const uidsOf = (values: unknown): number[] =>
    (Array.isArray(values) ? values : [values]).map(Number);

  /** A library value by its name and its kind's name, with its collection. */
  const libraryValue = async (name: string, kindName: string) => {
    const { rows } = await pgPool.query(
      `SELECT lh_object_uid, rh_object_uid, collection_uid FROM facts
        WHERE rel_type_uid = 1726 AND lh_object_name = $1 AND rh_object_name = $2
        ORDER BY fact_uid LIMIT 1`,
      [name, kindName],
    );
    if (!rows.length) {
      throw new Error(
        `Content check: no "${name}" (a value of ${kindName}) in the dev snapshot`,
      );
    }
    return {
      uid: Number(rows[0].lh_object_uid),
      kind: Number(rows[0].rh_object_uid),
      collection: Number(rows[0].collection_uid),
    };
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
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
  }, 60000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("a note made by recordInformation takes describes and presentOn", async () => {
    const note = Number(
      (
        await invoke(NOTE, "recordInformation", {
          name: named("standup notes"),
          text: "that the demo moved to Tuesday",
        })
      ).returnMap?.information,
    );
    const subject = (
      await mintIndividual(s.factService, {
        name: named("Sam"),
        kindUid: PERSON,
        collectionUid,
      })
    ).uid;
    const file = (
      await mintIndividual(s.factService, {
        name: named("standup.md"),
        kindUid: ELECTRONIC_DATA_FILE,
        collectionUid,
      })
    ).uid;

    await invoke(note, "describes", { subjectUid: subject });
    await invoke(note, "presentOn", { carrierUid: file });

    const rows = (
      await pgPool.query(
        `SELECT lh_object_uid, rel_type_uid FROM facts
          WHERE rh_object_uid = $1 AND rel_type_uid IN (5046, 4996) ORDER BY rel_type_uid`,
        [note],
      )
    ).rows.map((r) => [Number(r.lh_object_uid), Number(r.rel_type_uid)]);
    expect(rows).toEqual([
      [file, 4996],
      [subject, 5046],
    ]);
    const carriers = await invoke(note, "getCarriers");
    expect(uidsOf(carriers.returnMap?.carriers)).toEqual([file]);
  }, 30000);

  it("the library's editions of a standard read as a version tree with two current versions", async () => {
    const standard = await libraryValue("MSS SP-75", "MSS standard");
    const of1993 = await libraryValue(
      "MSS SP-75, 1993 edition",
      "MSS standard",
    );
    const of1998 = await libraryValue(
      "MSS SP-75, 1998 edition",
      "MSS standard",
    );
    const visible = [standard.collection, collectionUid];

    const versions = await invoke(of1998.uid, "getVersions", {}, visible);
    expect(uidsOf(versions.returnMap?.versions)).toEqual([
      standard.uid,
      of1993.uid,
      of1998.uid,
    ]);
    const current = await invoke(
      standard.uid,
      "getCurrentVersions",
      {},
      visible,
    );
    expect(uidsOf(current.returnMap?.current)).toEqual([
      of1993.uid,
      of1998.uid,
    ]);
  }, 30000);

  it("a colour takes no methods, and is told what it is a value of", async () => {
    const red = await libraryValue("red", "colour");
    const visible = [red.collection, collectionUid];

    await expect(
      invoke(red.uid, "describes", { subjectUid: red.kind }, visible),
    ).rejects.toThrow(
      `is a value of "colour" (${red.kind}), so it takes no methods: of the values, only pieces of information do`,
    );
    await expect(s.runtime.listMethods(red.uid, visible)).rejects.toThrow(
      /so it takes no methods/,
    );
  }, 30000);

  it("recordInformation is offered on information kinds only", async () => {
    const red = await libraryValue("red", "colour");

    await expect(
      invoke(red.kind, "recordInformation", { name: named("x") }, [
        red.collection,
        collectionUid,
      ]),
    ).rejects.toThrow(/No method "recordInformation"/);
  }, 30000);
});
