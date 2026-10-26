import Redis from "ioredis";
import { Pool } from "pg";
import {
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
import { PullService } from "../../../pull/pull.service";
import { MethodResolutionService } from "../method-resolution.service";
import { TypeDetectorService } from "../type-detector";

/**
 * Platform: a piece of information stored as a value (`memo > 1726 > kind`,
 * #1121) resolves with its name, text, kinds, subjects (each with its
 * relation, along the 1273 cone) and carriers (#1360), so `getEntity`
 * answers it whole. A value of another kind keeps the aspect shape.
 *
 * Fixtures: fx_memo ⊂ information, fx_hue ⊂ aspect, fx_gadget ⊂ physical
 * object (the subjects and the carrier are gadgets).
 */
describe("resolving a piece of information — platform E2E (#1360)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let resolution: MethodResolutionService;
  let collectionUid: number;
  let memoKind: number;
  let hueKind: number;
  let gadgetKind: number;

  const INFORMATION = 970002;
  const ASPECT = 790229;
  const PHYSICAL_OBJECT = 730044;
  const TEXT = "the runthrough went well, but the demo ran long";

  const valueOf = async (name: string, kind: number, text = "") => {
    const [row] = await insertFacts(s.factService, [
      {
        lh_object_uid: 1,
        lh_object_name: name,
        rel_type_uid: 1726,
        rel_type_name: "is a qualification of",
        rh_object_uid: kind,
        rh_object_name: "",
        partial_definition: text,
        full_definition: text ? `is a fx_memo ${text}` : "",
        collection_uid: collectionUid,
      },
    ]);
    return Number(row.lh_object_uid);
  };

  const relate = (lh: number, rel: number, relName: string, rh: number) =>
    insertFacts(s.factService, [
      {
        lh_object_uid: lh,
        lh_object_name: "",
        rel_type_uid: rel,
        rel_type_name: relName,
        rh_object_uid: rh,
        rh_object_name: "",
        collection_uid: collectionUid,
      },
    ]);

  const gadget = async (name: string) =>
    (
      await mintIndividual(s.factService, {
        name,
        kindUid: gadgetKind,
        collectionUid,
      })
    ).uid;

  /** The hydrated model of `uid`, as `getEntity` (`return $entityUid`) answers it. */
  const modelOf = async (uid: number): Promise<any> => {
    const resolved = await resolution.resolve(
      { returnMap: { entityUid: uid } },
      [collectionUid],
    );
    if (resolved.type !== "resolved") throw new Error("not resolved");
    return (resolved.returnMap.entityUid as any).model;
  };

  /** A pulled node's scalars as plain values, UIDs as numbers. */
  const plain = (node: any) =>
    Object.fromEntries(
      Object.entries(node)
        .filter(([key]) => !key.startsWith("_"))
        .map(([key, scalar]: [string, any]) => [
          key,
          key === "uid" || key === "relationUid"
            ? Number(scalar.value)
            : scalar.value,
        ]),
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    resolution = new MethodResolutionService(
      new PullService(s.graphService, s.cacheService, s.gellishBaseService),
      new TypeDetectorService(s.graphService, s.cacheService),
      s.cacheService,
      s.graphService,
    );
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );

    memoKind = await mintFixtureKind(s.factService, {
      name: "fx_memo",
      parentUid: INFORMATION,
      collectionUid,
    });
    hueKind = await mintFixtureKind(s.factService, {
      name: "fx_hue",
      parentUid: ASPECT,
      collectionUid,
    });
    gadgetKind = await mintFixtureKind(s.factService, {
      name: "fx_gadget",
      parentUid: PHYSICAL_OBJECT,
      collectionUid,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("answers a piece's name, text, kinds, subjects with their relations, and carriers", async () => {
    const memo = await valueOf("fx demo feedback", memoKind, TEXT);
    const demo = await gadget("fx demo");
    const presenter = await gadget("fx presenter");
    const printout = await gadget("fx printout");
    await relate(demo, 5046, "is described in", memo);
    await relate(presenter, 1273, "is described by information", memo);
    await relate(printout, 4996, "is presenter of", memo);

    const model = await modelOf(memo);

    expect(model.name.value).toBe("fx demo feedback");
    expect(model.text.value).toBe(TEXT);
    expect(model.kinds.map(plain)).toEqual([
      { uid: memoKind, name: "fx_memo" },
    ]);
    expect(model.subjects.map(plain)).toEqual(
      expect.arrayContaining([
        {
          uid: demo,
          name: "fx demo",
          relationUid: 5046,
          relation: "is described in",
        },
        {
          uid: presenter,
          name: "fx presenter",
          relationUid: 1273,
          relation: "is described by information",
        },
      ]),
    );
    expect(model.subjects).toHaveLength(2);
    expect(model.carriers.map(plain)).toEqual([
      { uid: printout, name: "fx printout" },
    ]);
  }, 30000);

  it("a piece about nothing, on nothing, answers empty lists", async () => {
    const memo = await valueOf("fx bare memo", memoKind, "nothing yet");

    const model = await modelOf(memo);

    expect(model.text.value).toBe("nothing yet");
    expect(model.subjects).toEqual([]);
    expect(model.carriers).toEqual([]);
  }, 30000);

  it("a value of another kind keeps the aspect shape", async () => {
    const teal = await valueOf("fx teal", hueKind);

    const model = await modelOf(teal);

    expect(model.name.value).toBe("fx teal");
    expect(model.text).toBeUndefined();
    expect(model.kinds).toBeUndefined();
  }, 30000);

  it("_taxonomy lists each kind once, its dispatch kind first", async () => {
    const memo = await valueOf("fx listed memo", memoKind, "once");
    const gizmo = await gadget("fx gizmo");

    const memoTaxonomy: number[] = (await modelOf(memo))._taxonomy;
    const gizmoTaxonomy: number[] = (await modelOf(gizmo))._taxonomy;

    expect(memoTaxonomy[0]).toBe(memoKind);
    expect(memoTaxonomy).toContain(INFORMATION);
    expect(memoTaxonomy).toEqual([...new Set(memoTaxonomy)]);
    expect(gizmoTaxonomy[0]).toBe(gadgetKind);
    expect(gizmoTaxonomy).toContain(PHYSICAL_OBJECT);
    expect(gizmoTaxonomy).toEqual([...new Set(gizmoTaxonomy)]);
  }, 30000);
});
