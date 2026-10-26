import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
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

/**
 * Platform: the `assert:` step and the reclassification validator (#868, #892,
 * #898), exercised through a fixture method (#1056).
 *
 * `fx_classifyIfValid` asserts `reclassificationValid($self, $newKind)` and
 * then writes one classification fact, so the write shows whether the gate
 * let it through. The validator is platform code (ASSERT_VALIDATORS →
 * FactService.validateReclassification); whether the real `reclassify` swaps
 * classifications correctly is a content check.
 *
 * Fixture: fx_relR requires fx_role1 (4731) and fx_role2 (4733); fx_KindA can
 * play both (4714), fx_KindA2 ⊂ fx_KindA inherits that, fx_KindB can play
 * neither. `ind > fx_relR > other` makes an individual depend on its roles.
 */
describe("assert: step and reclassification validator — platform E2E (#1056)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const ROLE_ROOT_UID = 160170;
  const RELATION_ROOT_UID = 2850;
  const REQ_ROLE1 = 4731;
  const REQ_ROLE2 = 4733;
  const CAN_PLAY = 4714;
  const CLASSIFICATION = 1225;

  let kindA: number;
  let kindA2: number;
  let kindB: number;
  let role1: number;
  let role2: number;
  let relR: number;
  let otherUid: number;

  const METHOD = "fx_classifyIfValid";
  const DSL = [
    "let $self = $entityUid.$entityName",
    "let $newKind = $newKindUid.$newKindName",
    "assert: reclassificationValid($self, $newKind)",
    "let $classFact = $self > 1225 > $newKind",
    "return $classFact",
  ].join("\n");

  // Name columns matter: the validator reads a fact's relation phrase to
  // decide its orientation, so fixture facts carry real names.
  const names = new Map<number, string>([
    [REQ_ROLE1, "requires role-1 as a"],
    [REQ_ROLE2, "requires role-2 as a"],
    [CAN_PLAY, "can play role"],
    [PHYSICAL_OBJECT_UID, "physical object"],
    [ROLE_ROOT_UID, "role"],
    [RELATION_ROOT_UID, "relation"],
  ]);
  const nameOf = (uid: number) => names.get(uid) ?? "";

  // `coll` overrides the fact's collection: another UID stands for a
  // collection the caller can't see (#898); null = uncollected (global).
  const fact = async (
    lh: number,
    rel: number,
    rh: number,
    coll?: number | null,
  ): Promise<number> => {
    const [row] = await insertFacts(s.factService, [
      {
        lh_object_uid: lh,
        lh_object_name: nameOf(lh),
        rel_type_uid: rel,
        rel_type_name: nameOf(rel),
        rh_object_uid: rh,
        rh_object_name: nameOf(rh),
        collection_uid: coll === undefined ? collectionUid : coll,
      },
    ]);
    return Number(row.fact_uid);
  };

  const kind = async (name: string, parentUid: number) => {
    const uid = await mintFixtureKind(s.factService, {
      name,
      parentUid,
      parentName: nameOf(parentUid),
      collectionUid,
    });
    names.set(uid, name);
    return uid;
  };

  const individual = async (kindUid: number, name: string) => {
    const { uid } = await mintIndividual(s.factService, {
      name,
      kindUid,
      kindName: nameOf(kindUid),
      collectionUid,
    });
    names.set(uid, name);
    return uid;
  };

  const invoke = async (
    entityUid: number,
    newKindUid: number,
  ): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      entityUid,
      METHOD,
      { newKindUid },
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  const classifiersOf = async (uid: number): Promise<number[]> =>
    (
      await pgPool.query(
        `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2 ORDER BY fact_uid`,
        [uid, CLASSIFICATION],
      )
    ).rows.map((row) => Number(row.rh_object_uid));

  /** A fresh fx_KindA individual in `ind > fx_relR > other`. */
  const participant = async (label: string): Promise<number> => {
    const ind = await individual(kindA, `fx_${label}`);
    await fact(ind, relR, otherUid);
    return ind;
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

    kindA = await kind("fx_KindA", PHYSICAL_OBJECT_UID);
    kindA2 = await kind("fx_KindA2", kindA);
    kindB = await kind("fx_KindB", PHYSICAL_OBJECT_UID);
    role1 = await kind("fx_role1", ROLE_ROOT_UID);
    role2 = await kind("fx_role2", ROLE_ROOT_UID);
    relR = await kind("fx_relR", RELATION_ROOT_UID);
    await fact(relR, REQ_ROLE1, role1);
    await fact(relR, REQ_ROLE2, role2);
    await fact(kindA, CAN_PLAY, role1);
    await fact(kindA, CAN_PLAY, role2);
    otherUid = await individual(kindA, "fx_other");

    // Mounted on fx_KindA: its individuals (and fx_KindA2's) dispatch to it.
    await defineFixtureMethod(s.author, {
      name: METHOD,
      kindUid: kindA,
      params: [{ name: "newKindUid", type: "uid", required: true }],
      returns: [{ key: "classFact" }],
      dsl: DSL,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("the assert: step", () => {
    it("lets the method continue when the validator passes", async () => {
      const ind = await participant("pass");

      const result = await invoke(ind, kindA2);

      expect(result.createdFacts).toHaveLength(1);
      expect(await classifiersOf(ind)).toEqual([kindA, kindA2]);
    }, 20000);

    it("aborts the whole method with the validator's message when it fails", async () => {
      const ind = await participant("fail");

      await expect(invoke(ind, kindB)).rejects.toThrow(
        /reclassify blocked: .* cannot become .* would break/,
      );
      expect(await classifiersOf(ind)).toEqual([kindA]);
    }, 20000);

    it("checks the individual on the RH side of a relation too", async () => {
      const ind = await individual(kindA, "fx_rh");
      await fact(otherUid, relR, ind); // ind plays role-2

      await expect(invoke(ind, kindB)).rejects.toThrow(/cannot become/);
      expect((await invoke(ind, kindA2)).createdFacts).toHaveLength(1);
    }, 30000);
  });

  describe("validateReclassification", () => {
    it("counts only breaks the swap causes, never pre-existing invalid facts (#892)", async () => {
      // fx_relS needs fx_roleX, which no kind can play: invalid before and after.
      const roleX = await kind("fx_roleX", ROLE_ROOT_UID);
      const relS = await kind("fx_relS", RELATION_ROOT_UID);
      await fact(relS, REQ_ROLE1, roleX);
      await fact(relS, REQ_ROLE2, roleX);
      const ind = await participant("delta");
      await fact(ind, relS, otherUid);

      const toB = await s.factService.validateReclassification(ind, kindB, [
        collectionUid,
      ]);
      expect(toB.valid).toBe(false);
      expect(toB.violations.map((v) => v.relTypeUid)).toEqual([relR]);

      const toA2 = await s.factService.validateReclassification(ind, kindA2, [
        collectionUid,
      ]);
      expect(toA2.valid).toBe(true);
      expect(toA2.violations).toHaveLength(0);
    }, 30000);

    it("fails closed when the relation cone cache is empty (#892)", async () => {
      const spy = jest
        .spyOn(s.cacheService, "allDescendantsOf")
        .mockResolvedValueOnce([] as any);
      try {
        await expect(
          s.factService.validateReclassification(otherUid, kindB, [
            collectionUid,
          ]),
        ).rejects.toThrow(/relation cone cache .* empty/i);
      } finally {
        spy.mockRestore();
      }
    }, 20000);
  });

  describe("#898: validate globally, deny opaquely", () => {
    // facts.collection_uid has no FK, so a made-up UID is a valid fixture.
    const HIDDEN = 999999901;

    it("a break on an unseen fact is a generic denial that leaks nothing", async () => {
      const ind = await individual(kindA, "fx_hidden");
      const hiddenFactUid = await fact(ind, relR, otherUid, HIDDEN);

      const verdict = await s.factService.validateReclassification(ind, kindB, [
        collectionUid,
      ]);
      expect(verdict).toMatchObject({
        valid: false,
        restricted: true,
        violations: [],
      });

      // An empty scope used to enumerate nothing and pass (fail-open).
      const empty = await s.factService.validateReclassification(
        ind,
        kindB,
        [],
      );
      expect(empty).toMatchObject({
        valid: false,
        restricted: true,
        violations: [],
      });

      let thrown: Error | undefined;
      try {
        await invoke(ind, kindB);
      } catch (err) {
        thrown = err as Error;
      }
      expect(thrown?.message).toMatch(/privileges do not permit/i);
      for (const detail of [hiddenFactUid, relR, HIDDEN]) {
        expect(thrown!.message).not.toContain(String(detail));
      }
      expect(thrown!.message).not.toMatch(/would break|relation\(s\)/i);
      expect(await classifiersOf(ind)).toEqual([kindA]);
    }, 30000);

    it("a break on visible facts only keeps the detailed message", async () => {
      const ind = await participant("visible");

      const verdict = await s.factService.validateReclassification(ind, kindB, [
        collectionUid,
      ]);
      expect(verdict.restricted).toBe(false);
      expect(verdict.violations.map((v) => v.relTypeUid)).toEqual([relR]);

      await expect(invoke(ind, kindB)).rejects.toThrow(
        new RegExp(`would break.*rel ${relR}`),
      );
    }, 30000);

    it("an unseen fact the swap keeps valid does not block", async () => {
      const ind = await individual(kindA, "fx_hiddenOk");
      await fact(ind, relR, otherUid, HIDDEN);

      const verdict = await s.factService.validateReclassification(
        ind,
        kindA2,
        [collectionUid],
      );
      expect(verdict).toMatchObject({
        valid: true,
        restricted: false,
        violations: [],
      });
      expect((await invoke(ind, kindA2)).createdFacts).toHaveLength(1);
    }, 30000);

    it("an uncollected (global) fact is visible to everyone, so the message is detailed", async () => {
      const ind = await individual(kindA, "fx_global");
      await fact(ind, relR, otherUid, null);

      const verdict = await s.factService.validateReclassification(ind, kindB, [
        collectionUid,
      ]);
      expect(verdict.restricted).toBe(false);
      expect(verdict.violations.map((v) => v.relTypeUid)).toEqual([relR]);
    }, 30000);
  });
});
