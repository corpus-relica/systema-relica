import { Pool } from "pg";
import Redis from "ioredis";
import { numberKindOf, numberUidOf, NUMBER_KINDS } from "@relica/types";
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
 * Numbers as values — content check (#28, MDR-003).
 *
 * A number is identified by its written value: "3.4" is `#34E-1`, "3.40" is
 * `#340E-2`. addQuantitativeAspect and setValue compute that UID and the
 * number's kind from the text they are given, look nothing up by name, and
 * write the number's own `1726` only when the caller sees none.
 *
 * NOT YET RUN. Written with #28, on a branch where the fact columns are
 * still bigint (#29), the method runtime and GEL still take number UIDs
 * (#30) and the loader doesn't read `#` cells (#34). Its first run is a
 * done-when item of #30; expect to adjust details then. Every UID here is
 * text, as it will be.
 *
 * Content check (#1056): checks the methods as stored on dev, on a throwaway
 * clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing.
 * Every write goes through `runtime.invoke`, so it also proves Submit's
 * check accepts a `#` number that has no stored fact yet (#1266).
 */
describe("numbers as values — content check (#28)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: string;
  let gadgetKindUid: string;
  let aspectKindUid: string;

  const PHYSICAL_OBJECT_UID = "730044";
  const ASPECT_UID = "790229";

  const REQUIRED_METHODS = [
    { kindUid: PHYSICAL_OBJECT_UID, name: "addQuantitativeAspect" },
    { kindUid: ASPECT_UID, name: "setValue" },
    { kindUid: ASPECT_UID, name: "getValue" },
  ];

  const uniqueName = (prefix: string) =>
    `${prefix}_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  /** A whole number no library has, new on every call: 17 digits, never starting with 0. */
  let made = 0;
  const uniqueWhole = () =>
    `${Math.floor(Math.random() * 9) + 1}${Date.now()}${String(made++).padStart(3, "0")}`;

  /** A number nothing on the clone uses, with exactly `decimals` decimals. */
  const uniqueNumber = (decimals: number) =>
    decimals === 0
      ? uniqueWhole()
      : `${uniqueWhole()}.${"7".repeat(decimals - 1)}3`;

  const rows = async (sql: string, params: unknown[]): Promise<any[]> =>
    (await pgPool.query(sql, params)).rows;

  /** The number's own `1726` facts, everywhere on the clone. */
  const kindFactsOf = (numberUid: string) =>
    rows(
      `SELECT * FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1726' ORDER BY fact_uid`,
      [numberUid],
    );

  /** The aspect's value facts (`aspect > 5025 > number`). */
  const valueFactsOf = (aspectUid: string) =>
    rows(
      `SELECT * FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '5025' ORDER BY fact_uid`,
      [aspectUid],
    );

  const factCount = async () =>
    Number((await rows(`SELECT count(*) AS n FROM facts`, []))[0].n);

  const invoke = async (
    target: string,
    method: string,
    params: Record<string, unknown>,
  ): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      target as any,
      method,
      params,
      [collectionUid] as any,
      collectionUid as any,
      collectionUid as any,
    );
    return resolved.raw ?? resolved;
  };

  const newOwner = async (): Promise<string> =>
    String(
      (
        await mintIndividual(s.factService, {
          name: uniqueName("gadget"),
          kindUid: gadgetKindUid as any,
          collectionUid: collectionUid as any,
        })
      ).uid,
    );

  /** `owner` gets an aspect valued `valueStr`; the call's result and the aspect. */
  const measure = async (owner: string, valueStr: unknown) => {
    const result = await invoke(owner, "addQuantitativeAspect", {
      aspectKindUid,
      valueStr,
    });
    return { result, aspectUid: String(result.returnMap.aspect) };
  };

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await s.registry.lookup(kindUid as any, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    collectionUid = String(
      (
        await rows(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= '1000000000' AND collection_uid NOT LIKE '#%' ORDER BY collection_uid LIMIT 1`,
          [],
        )
      )[0].collection_uid,
    );

    // An aspect kind dev already measures something by.
    const measured = await rows(
      `SELECT k.rh_object_uid AS aspect_kind_uid
         FROM facts p
         JOIN facts k ON k.lh_object_uid = p.rh_object_uid AND k.rel_type_uid = '1225'
         JOIN facts v ON v.lh_object_uid = p.rh_object_uid AND v.rel_type_uid = '5025'
        WHERE p.rel_type_uid = '1727'
        ORDER BY p.fact_uid
        LIMIT 1`,
      [],
    );
    if (measured.length === 0) {
      throw new Error(
        "Content check: no quantitative aspect in the dev snapshot to take an aspect kind from",
      );
    }
    aspectKindUid = String(measured[0].aspect_kind_uid);

    gadgetKindUid = String(
      (
        await mintKind(s.factService, {
          name: uniqueName("Gadget"),
          parentUid: PHYSICAL_OBJECT_UID as any,
          parentName: "physical object",
          collectionUid: collectionUid as any,
        })
      ).uid,
    );
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("addQuantitativeAspect", () => {
    it("3.4 and 3.40 are two numbers, each with its own UID and kind", async () => {
      const owner = await newOwner();

      const short = await measure(owner, "3.4");
      const long = await measure(owner, "3.40");

      const [shortValue] = await valueFactsOf(short.aspectUid);
      expect(shortValue.rh_object_uid).toBe("#34E-1");
      expect(shortValue.rh_object_name).toBe("3.4");
      const [longValue] = await valueFactsOf(long.aspectUid);
      expect(longValue.rh_object_uid).toBe("#340E-2");
      expect(longValue.rh_object_name).toBe("3.40");

      // Each is a value of the kind its writing gives, and of no other.
      for (const [uid, kind] of [
        ["#34E-1", NUMBER_KINDS.decimals[1]],
        ["#340E-2", NUMBER_KINDS.decimals[2]],
      ]) {
        const kinds = (await kindFactsOf(uid)).map((f) => f.rh_object_uid);
        expect(kinds.length).toBeGreaterThan(0);
        expect(new Set(kinds)).toEqual(new Set([kind]));
      }
    }, 30000);

    it("writes a new number's kind once: the second use adds none", async () => {
      const text = uniqueNumber(3);
      const uid = numberUidOf(text)!;
      expect(await kindFactsOf(uid)).toHaveLength(0);

      const first = await measure(await newOwner(), text);

      // aspect 1225, number 1726, aspect 5025, owner 1727
      expect(first.result.createdFacts).toHaveLength(4);
      const kinds = await kindFactsOf(uid);
      expect(kinds).toHaveLength(1);
      expect(kinds[0]).toMatchObject({
        lh_object_uid: uid,
        lh_object_name: text,
        rh_object_uid: NUMBER_KINDS.decimals[3],
        collection_uid: collectionUid,
      });
      expect(kinds[0].rh_object_name).not.toBe("");
      expect(kinds[0].rel_type_name).not.toBe("");

      const second = await measure(await newOwner(), text);

      // No number fact this time: the caller sees one.
      expect(second.result.createdFacts).toHaveLength(3);
      expect(await kindFactsOf(uid)).toHaveLength(1);
      const [a] = await valueFactsOf(first.aspectUid);
      const [b] = await valueFactsOf(second.aspectUid);
      expect(a.rh_object_uid).toBe(uid);
      expect(b.rh_object_uid).toBe(uid);
    }, 30000);

    it.each([
      [0, NUMBER_KINDS.natural, ""],
      [0, NUMBER_KINDS.integer, "-"],
      [1, NUMBER_KINDS.decimals[1], ""],
      [2, NUMBER_KINDS.decimals[2], ""],
      [3, NUMBER_KINDS.decimals[3], "-"],
      [4, NUMBER_KINDS.decimals[4], ""],
      [5, NUMBER_KINDS.rational, ""],
      [9, NUMBER_KINDS.rational, "-"],
    ])(
      "a number with %i decimals is a value of %s (sign %p)",
      async (decimals, kind, sign) => {
        const text = `${sign}${uniqueNumber(decimals)}`;
        const uid = numberUidOf(text)!;
        expect(numberKindOf(uid)).toBe(kind);

        const { aspectUid } = await measure(await newOwner(), text);

        const [value] = await valueFactsOf(aspectUid);
        expect(value.rh_object_uid).toBe(uid);
        expect(value.rh_object_name).toBe(text);
        const kinds = await kindFactsOf(uid);
        expect(kinds).toHaveLength(1);
        expect(kinds[0].rh_object_uid).toBe(kind);
      },
      30000,
    );

    it("takes a JS number as JavaScript writes it", async () => {
      const { aspectUid } = await measure(await newOwner(), 72.5);

      const [value] = await valueFactsOf(aspectUid);
      expect(value.rh_object_uid).toBe("#725E-1");
      expect(value.rh_object_name).toBe("72.5");
    }, 30000);

    it.each(["12 in", "1,000", "1e3", ".5", "5.", "+5", "007", "-0", "abc"])(
      "refuses %p, saying how a number is written, and writes nothing",
      async (text) => {
        const owner = await newOwner();
        const before = await factCount();

        await expect(measure(owner, text)).rejects.toThrow(
          /isn't a number as it must be written/,
        );

        expect(await factCount()).toBe(before);
      },
      30000,
    );
  });

  describe("setValue", () => {
    it("replaces the value with the number as written, and answers its UID", async () => {
      const { aspectUid } = await measure(await newOwner(), uniqueNumber(2));
      const [old] = await valueFactsOf(aspectUid);
      const text = uniqueNumber(1);
      const uid = numberUidOf(text)!;

      const result = await invoke(aspectUid, "setValue", { valueStr: text });

      expect(result.deletedFacts.map(String)).toContain(String(old.fact_uid));
      expect(String(result.returnMap.value)).toBe(uid);
      expect(String(result.returnMap.aspect)).toBe(aspectUid);
      const after = await valueFactsOf(aspectUid);
      expect(after).toHaveLength(1);
      expect(after[0].rh_object_uid).toBe(uid);
      expect(after[0].rh_object_name).toBe(text);
      const kinds = await kindFactsOf(uid);
      expect(kinds).toHaveLength(1);
      expect(kinds[0].rh_object_uid).toBe(NUMBER_KINDS.decimals[1]);

      const read = await invoke(aspectUid, "getValue", {});
      expect(String(read.returnMap.value)).toBe(uid);
    }, 30000);

    it("shares a number with addQuantitativeAspect: one entity, one kind fact", async () => {
      const text = uniqueNumber(2);
      const uid = numberUidOf(text)!;
      const set = await measure(await newOwner(), uniqueNumber(2));
      await invoke(set.aspectUid, "setValue", { valueStr: text });

      const added = await measure(await newOwner(), text);

      const [a] = await valueFactsOf(set.aspectUid);
      const [b] = await valueFactsOf(added.aspectUid);
      expect(a.rh_object_uid).toBe(uid);
      expect(b.rh_object_uid).toBe(uid);
      expect(await kindFactsOf(uid)).toHaveLength(1);
    }, 30000);

    it("to the value it already has leaves one value fact and one kind fact", async () => {
      const text = uniqueNumber(4);
      const uid = numberUidOf(text)!;
      const { aspectUid } = await measure(await newOwner(), text);

      await invoke(aspectUid, "setValue", { valueStr: text });

      const after = await valueFactsOf(aspectUid);
      expect(after).toHaveLength(1);
      expect(after[0].rh_object_uid).toBe(uid);
      expect(await kindFactsOf(uid)).toHaveLength(1);
    }, 30000);

    it.each(["not-a-number", "12 in", "3,4", ".5"])(
      "refuses %p and keeps the value it had",
      async (text) => {
        const { aspectUid } = await measure(await newOwner(), uniqueNumber(2));
        const [good] = await valueFactsOf(aspectUid);
        const before = await factCount();

        await expect(
          invoke(aspectUid, "setValue", { valueStr: text }),
        ).rejects.toThrow(/isn't a number as it must be written/);

        const after = await valueFactsOf(aspectUid);
        expect(after).toHaveLength(1);
        expect(after[0].fact_uid).toBe(good.fact_uid);
        expect(after[0].rh_object_uid).toBe(good.rh_object_uid);
        expect(await factCount()).toBe(before);
      },
      30000,
    );
  });

  describe("a number is a value, whether or not a fact about it is stored", () => {
    it("has the type of a value before its first fact", async () => {
      const uid = numberUidOf(uniqueNumber(3))!;
      expect(await kindFactsOf(uid)).toHaveLength(0);

      expect(await s.entityRetrieval.getEntityType(uid)).toBe("qualification");
    }, 30000);

    it("takes no methods", async () => {
      const text = uniqueNumber(1);
      await measure(await newOwner(), text);

      await expect(invoke(numberUidOf(text)!, "getValue", {})).rejects.toThrow(
        /is a number, so it takes no methods/,
      );
    }, 30000);
  });
});
