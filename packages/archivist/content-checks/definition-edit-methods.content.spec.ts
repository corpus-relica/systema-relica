import { Pool } from "pg";
import Redis from "ioredis";
import { UPDATE_DENIED_MESSAGE } from "@relica/websocket-contracts";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * changeSupertype and rename — content check (#1262)
 *
 * The definition edits as stored on dev (migration 016):
 *   - changeSupertype(fromUid, toUid, definition?) on anything (1727): the new
 *     1146 first (the given clause, else the old one's), the old one removed,
 *     the kind never without a supertype; refuses a cycle, a change of
 *     category, a supertype it doesn't have;
 *   - rename(name) on anything (2069): entity rename (#1074) with the
 *     caller's scope.
 * reclassify is checked in `reclassify.content.spec.ts`.
 *
 * Content check (#1056): checks the methods as stored on dev, on a throwaway
 * clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */
describe("changeSupertype and rename — content check (#1262)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const ANYTHING = 730000;
  const PHYSICAL_OBJECT = 730044;
  const ROLE = 160170;

  const REQUIRED_METHODS = [
    { kindUid: ANYTHING, name: "changeSupertype" },
    { kindUid: ANYTHING, name: "rename" },
  ];

  const suffix = `de_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const named = (prefix: string) => `${prefix} ${suffix}`;

  let animal: number;
  let dog: number;
  let toy: number;
  let barker: number;

  const kind = async (name: string, parentUid: number, partial = "") =>
    (
      await mintKind(s.factService, {
        name: named(name),
        parentUid,
        collectionUid,
        ...(partial ? { partial_definition: partial } : {}),
      })
    ).uid;

  const invoke = (
    target: number,
    method: string,
    params: Record<string, unknown>,
  ): Promise<any> =>
    s.runtime
      .invoke(
        target,
        method,
        params,
        [collectionUid],
        collectionUid,
        collectionUid,
      )
      .then((r: any) => r.raw ?? r);

  const factCount = async (): Promise<number> =>
    Number((await pgPool.query(`SELECT count(*) FROM facts`)).rows[0].count);

  /** The call is refused with `message` and writes nothing. */
  const refused = async (
    target: number,
    method: string,
    params: Record<string, unknown>,
    message: string | RegExp,
  ) => {
    const before = await factCount();
    await expect(invoke(target, method, params)).rejects.toThrow(message);
    expect(await factCount()).toBe(before);
  };

  const supertypes = async (uid: number) =>
    (
      await pgPool.query(
        `SELECT rh_object_uid, partial_definition, full_definition FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = 1146 ORDER BY fact_uid`,
        [uid],
      )
    ).rows.map((r) => ({
      to: Number(r.rh_object_uid),
      partial: r.partial_definition,
      full: r.full_definition,
    }));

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

    animal = await kind("animal", PHYSICAL_OBJECT);
    dog = await kind("dog", animal);
    toy = await kind("toy dog", animal);
    barker = await kind("barker", ROLE);
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("changeSupertype", () => {
    it("moves a kind and its subtypes, carrying the definition", async () => {
      const poodle = await kind("poodle", dog, "that has curly fur");
      const mini = await kind("miniature poodle", poodle);

      await invoke(poodle, "changeSupertype", { fromUid: dog, toUid: toy });

      expect(await supertypes(poodle)).toEqual([
        {
          to: toy,
          partial: "that has curly fur",
          full: `is a ${named("toy dog")} that has curly fur`,
        },
      ]);
      expect((await supertypes(mini)).map((f) => f.to)).toEqual([poodle]);
      const lineage = await s.cacheService.lineageOf(mini);
      expect(lineage).toContain(toy);
      expect(lineage).not.toContain(dog);
    }, 30000);

    it("uses a given definition instead", async () => {
      const pug = await kind("pug", dog, "that snores");

      await invoke(pug, "changeSupertype", {
        fromUid: dog,
        toUid: toy,
        definition: "that is small",
      });

      expect(await supertypes(pug)).toEqual([
        {
          to: toy,
          partial: "that is small",
          full: `is a ${named("toy dog")} that is small`,
        },
      ]);
    }, 30000);

    it("lets a kind leave 'anything' for a real category", async () => {
      // A kind in no category dispatches all the same since #1262. (`to` is
      // the check's own kind: it sees only its own collection.)
      const loose = await kind("loose kind", ANYTHING);

      await invoke(loose, "changeSupertype", {
        fromUid: ANYTHING,
        toUid: animal,
      });

      expect((await supertypes(loose)).map((f) => f.to)).toEqual([animal]);
    }, 30000);

    it("refuses a cycle, a change of category or a supertype it doesn't have", async () => {
      const spaniel = await kind("spaniel", dog);
      const cocker = await kind("cocker", spaniel);

      await refused(
        spaniel,
        "changeSupertype",
        { fromUid: dog, toUid: cocker },
        /that would be a cycle/,
      );
      await refused(
        spaniel,
        "changeSupertype",
        { fromUid: dog, toUid: barker },
        /a kind keeps its category/,
      );
      await refused(
        spaniel,
        "changeSupertype",
        { fromUid: toy, toUid: animal },
        /isn't a supertype of/,
      );
    }, 30000);

    it("a dry run shows the old fact and its clause leaving", async () => {
      const corgi = await kind("corgi", dog, "that herds");

      const dry = await s.runtime.dryRunInvoke(
        corgi,
        "changeSupertype",
        { fromUid: dog, toUid: toy },
        [collectionUid],
        collectionUid,
        collectionUid,
      );

      expect(dry.wouldDelete).toEqual([
        expect.objectContaining({
          rh_object_uid: dog,
          partial_definition: "that herds",
        }),
      ]);
      expect(dry.validation?.valid).toBe(true);
      expect((await supertypes(corgi)).map((f) => f.to)).toEqual([dog]);
    }, 30000);
  });

  describe("rename", () => {
    const namesOf = async (uid: number): Promise<string[]> =>
      (
        await pgPool.query(
          `SELECT DISTINCT n FROM (
             SELECT lh_object_name AS n FROM facts WHERE lh_object_uid = $1
             UNION ALL SELECT rh_object_name FROM facts WHERE rh_object_uid = $1) x`,
          [uid],
        )
      ).rows.map((r) => r.n);

    it("renames a kind and an individual on every fact that names them", async () => {
      const beagle = await kind("beagle", dog);
      const { uid: snoopy } = await mintIndividual(s.factService, {
        name: named("Snoopy"),
        kindUid: beagle,
        collectionUid,
      });

      const result = await invoke(beagle, "rename", { name: named("harrier") });
      await invoke(snoopy, "rename", { name: named("Snoopy II") });

      expect(Number(result.returnMap.entity)).toBe(beagle);
      expect(await namesOf(beagle)).toEqual([named("harrier")]);
      expect(await namesOf(snoopy)).toEqual([named("Snoopy II")]);
    }, 30000);

    it("refuses an empty name, and a library kind the caller can't write", async () => {
      await refused(
        dog,
        "rename",
        { name: "  " },
        "rename: the new name is empty",
      );
      await refused(
        PHYSICAL_OBJECT,
        "rename",
        { name: named("thing") },
        UPDATE_DENIED_MESSAGE,
      );
    }, 30000);
  });
});
