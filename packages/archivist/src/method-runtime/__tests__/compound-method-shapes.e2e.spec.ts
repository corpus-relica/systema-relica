import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  mintFixtureKind,
  mintIndividual,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * Platform: the compound shapes graph methods are built from, run live
 * through the method runtime with fixture methods (#1081). Until #1081 only
 * the seeded methods exercised them against Postgres (changeInto, endState,
 * the anchor wrappers, findOrCreatePoint, createKind …); those specs are
 * content checks now, so these pin the shapes themselves:
 * - a wrapper's nested invoke: the callee's facts count as the caller's;
 * - `let $x = invoke:` captures the callee's FIRST return value;
 * - a destructured capture, returned under the caller's own keys;
 * - an optional ref the caller may give, made by an invoke when it doesn't
 *   (`if: $xUid not_exists`), and an optional arg forwarded with `$x?`;
 * - independent `if:` blocks, each with its own optional param;
 * - interning with `findOrNew` + `if: not_exists`: the second call writes
 *   nothing and answers the same thing;
 * - `[definedAs=]` on a fact step, and the empty columns without it.
 */
describe("compound method shapes — platform E2E (#1081)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let kindUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  // 5754 "relation between physical objects": any two physical objects
  // may play its roles, so the fixture facts pass Submit's check (#1266).
  const LINK = 5754;
  const KIND_NAME = "fx_shapesKind";

  const SELF = "let $self = $entityUid.$entityName";

  const METHODS: Array<{
    name: string;
    params?: Array<{ name: string; type: string; required: boolean }>;
    dsl: string;
    isStatic?: boolean;
  }> = [
    {
      name: "fx_link",
      params: [{ name: "targetUid", type: "number", required: true }],
      dsl: [
        SELF,
        "let $target = $targetUid.$targetName",
        `let $link = $self > ${LINK} > $target`,
        "return $link",
      ].join("\n"),
    },
    {
      // Delegates, then writes one fact of its own.
      name: "fx_link_wrapper",
      params: [
        { name: "targetUid", type: "number", required: true },
        { name: "otherUid", type: "number", required: true },
      ],
      dsl: [
        SELF,
        "let $other = $otherUid.$otherName",
        "let $link = invoke: fx_link($self, targetUid=$targetUid)",
        `$self > ${LINK} > $other`,
        "return $link",
      ].join("\n"),
    },
    {
      name: "fx_make",
      params: [
        { name: "name", type: "string", required: true },
        { name: "ofKindUid", type: "number", required: true },
      ],
      dsl: [
        "let $kind = $ofKindUid.$ofKindName",
        "let $made = new($name)",
        "$made > 1225 > $kind",
        "return $made",
      ].join("\n"),
    },
    {
      // Two return values; the first is what `let $x = invoke:` captures.
      name: "fx_pair",
      params: [
        { name: "name", type: "string", required: true },
        { name: "ofKindUid", type: "number", required: true },
      ],
      dsl: [
        SELF,
        "let $made = invoke: fx_make($self, name=$name, ofKindUid=$ofKindUid)",
        `let $link = $self > ${LINK} > $made`,
        "return:",
        "  made: $made",
        "  link: $link",
      ].join("\n"),
    },
    {
      name: "fx_first_of_pair",
      params: [
        { name: "name", type: "string", required: true },
        { name: "ofKindUid", type: "number", required: true },
      ],
      dsl: [
        SELF,
        "let $first = invoke: fx_pair($self, name=$name, ofKindUid=$ofKindUid)",
        "return $first",
      ].join("\n"),
    },
    {
      name: "fx_renamed_pair",
      params: [
        { name: "name", type: "string", required: true },
        { name: "ofKindUid", type: "number", required: true },
      ],
      dsl: [
        SELF,
        "let { made: $thing, link: $fact } = invoke: fx_pair($self, name=$name, ofKindUid=$ofKindUid)",
        "return:",
        "  thing: $thing",
        "  linkFact: $fact",
      ].join("\n"),
    },
    {
      // changeInto's shape: use the partner given, or make one.
      name: "fx_ensure_partner",
      params: [
        { name: "partnerUid", type: "number", required: false },
        { name: "newName", type: "string", required: true },
        { name: "ofKindUid", type: "number", required: true },
      ],
      dsl: [
        SELF,
        "let $partner = $partnerUid.$partnerName?",
        "if: $partnerUid not_exists",
        "  let $partner = invoke: fx_make($self, name=$newName, ofKindUid=$ofKindUid)",
        `$self > ${LINK} > $partner`,
        "return $partner",
      ].join("\n"),
    },
    {
      // Forwards an optional arg it may not have been given.
      name: "fx_forward_partner",
      params: [
        { name: "partnerUid", type: "number", required: false },
        { name: "newName", type: "string", required: true },
        { name: "ofKindUid", type: "number", required: true },
      ],
      dsl: [
        SELF,
        "let $partner = invoke: fx_ensure_partner($self, partnerUid=$partnerUid?, newName=$newName, ofKindUid=$ofKindUid)",
        "return $partner",
      ].join("\n"),
    },
    {
      // endState's shape: independent blocks, one with a nested invoke.
      name: "fx_two_ifs",
      params: [
        { name: "aUid", type: "number", required: false },
        { name: "bUid", type: "number", required: false },
      ],
      dsl: [
        SELF,
        "let $b = $bUid.$bName?",
        "if: $aUid exists",
        "  invoke: fx_link($self, targetUid=$aUid)",
        "if: $bUid exists",
        `  $self > ${LINK} > $b`,
        "return $self",
      ].join("\n"),
    },
    {
      // findOrCreatePoint's shape, called on the kind.
      name: "fx_intern",
      isStatic: true,
      params: [{ name: "label", type: "string", required: true }],
      dsl: [
        "let $kind = $entityUid.$entityName",
        "let $thing = findOrNew($label, 1225, $kind)",
        "let $known = query: $thing > 1225 > *",
        "if: $known not_exists",
        "  $thing > 1225 > $kind",
        "return $thing",
      ].join("\n"),
    },
    {
      // createKind's shape, called on the supertype.
      name: "fx_define_kind",
      isStatic: true,
      params: [
        { name: "name", type: "string", required: true },
        { name: "definition", type: "string", required: false },
      ],
      dsl: [
        "let $supertype = $entityUid.$entityName",
        "let $newKind = new($name)",
        "$newKind > 1146 > $supertype [definedAs=$definition]",
        "return $newKind",
      ].join("\n"),
    },
  ];

  let counter = 0;
  const unique = (label: string): string => `fx ${label} ${++counter}`;

  const invokeOn = async (
    uid: number,
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const resolved: any = await s.runtime.invoke(
      uid,
      method,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  const individual = async (label = "thing"): Promise<number> =>
    (
      await mintIndividual(s.factService, {
        name: unique(label),
        kindUid,
        kindName: KIND_NAME,
        collectionUid,
      })
    ).uid;

  const linksFrom = async (uid: number): Promise<number[]> =>
    (
      await pgPool.query(
        `SELECT rh_object_uid FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = $2 ORDER BY fact_uid`,
        [uid, LINK],
      )
    ).rows.map((row) => Number(row.rh_object_uid));

  const factRow = async (factUid: number): Promise<any> =>
    (await pgPool.query(`SELECT * FROM facts WHERE fact_uid = $1`, [factUid]))
      .rows[0];

  const classificationsOf = async (uid: number): Promise<number> =>
    Number(
      (
        await pgPool.query(
          `SELECT count(*) AS n FROM facts
            WHERE lh_object_uid = $1 AND rel_type_uid = 1225`,
          [uid],
        )
      ).rows[0].n,
    );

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
    for (const method of METHODS) {
      await defineFixtureMethod(s.author, { ...method, kindUid });
    }
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("a wrapper's nested invoke", () => {
    it("counts the callee's facts as the caller's, and answers what the callee answered", async () => {
      const self = await individual();
      const target = await individual("target");
      const other = await individual("other");

      const result = await invokeOn(self, "fx_link_wrapper", {
        targetUid: target,
        otherUid: other,
      });

      expect(result.createdFacts).toHaveLength(2);
      expect(await linksFrom(self)).toEqual([target, other]);
      const link = await factRow(Number(result.returnMap.link));
      expect(Number(link.lh_object_uid)).toBe(self);
      expect(Number(link.rh_object_uid)).toBe(target);
    }, 20000);

    it("writes the same fact as calling the callee directly", async () => {
      const viaWrapper = await individual();
      const direct = await individual();
      const target = await individual("target");
      const other = await individual("other");

      const wrapped = await invokeOn(viaWrapper, "fx_link_wrapper", {
        targetUid: target,
        otherUid: other,
      });
      const plain = await invokeOn(direct, "fx_link", { targetUid: target });

      const shape = (row: any) => ({
        rel: Number(row.rel_type_uid),
        relName: row.rel_type_name,
        rh: Number(row.rh_object_uid),
        collection: Number(row.collection_uid),
      });
      expect(shape(await factRow(Number(wrapped.returnMap.link)))).toEqual(
        shape(await factRow(Number(plain.returnMap.link))),
      );
    }, 20000);
  });

  describe("capturing what a callee returns", () => {
    it("`let $x = invoke:` captures the callee's first return value", async () => {
      const self = await individual();

      const result = await invokeOn(self, "fx_first_of_pair", {
        name: unique("made"),
        ofKindUid: kindUid,
      });

      const made = Number(result.returnMap.first);
      expect(await linksFrom(self)).toEqual([made]);
      expect(await classificationsOf(made)).toBe(1);
    }, 20000);

    it("a destructured capture answers under the caller's own keys", async () => {
      const self = await individual();

      const result = await invokeOn(self, "fx_renamed_pair", {
        name: unique("made"),
        ofKindUid: kindUid,
      });

      expect(Object.keys(result.returnMap).sort()).toEqual([
        "linkFact",
        "thing",
      ]);
      const thing = Number(result.returnMap.thing);
      const link = await factRow(Number(result.returnMap.linkFact));
      expect(Number(link.lh_object_uid)).toBe(self);
      expect(Number(link.rh_object_uid)).toBe(thing);
      expect(result.createdFacts).toHaveLength(2);
    }, 20000);
  });

  describe("an optional ref, made when not given", () => {
    it("makes the partner when none is given", async () => {
      const self = await individual();

      const result = await invokeOn(self, "fx_ensure_partner", {
        newName: unique("partner"),
        ofKindUid: kindUid,
      });

      const partner = Number(result.returnMap.partner);
      expect(partner).not.toBe(self);
      expect(result.createdFacts).toHaveLength(2);
      expect(await classificationsOf(partner)).toBe(1);
      expect(await linksFrom(self)).toEqual([partner]);
    }, 20000);

    it("uses the partner given and makes nothing", async () => {
      const self = await individual();
      const given = await individual("given");

      const result = await invokeOn(self, "fx_ensure_partner", {
        partnerUid: given,
        newName: unique("unused"),
        ofKindUid: kindUid,
      });

      expect(Number(result.returnMap.partner)).toBe(given);
      expect(result.createdFacts).toHaveLength(1);
      expect(await linksFrom(self)).toEqual([given]);
    }, 20000);

    it("forwards an optional arg with `$x?`: absent stays absent", async () => {
      const self = await individual();

      const result = await invokeOn(self, "fx_forward_partner", {
        newName: unique("partner"),
        ofKindUid: kindUid,
      });

      const partner = Number(result.returnMap.partner);
      expect(result.createdFacts).toHaveLength(2);
      expect(await linksFrom(self)).toEqual([partner]);
    }, 20000);

    it("forwards an optional arg with `$x?`: given reaches the callee", async () => {
      const self = await individual();
      const given = await individual("given");

      const result = await invokeOn(self, "fx_forward_partner", {
        partnerUid: given,
        newName: unique("unused"),
        ofKindUid: kindUid,
      });

      expect(Number(result.returnMap.partner)).toBe(given);
      expect(result.createdFacts).toHaveLength(1);
    }, 20000);
  });

  describe("independent `if:` blocks", () => {
    it.each([
      ["neither", false, false, 0],
      ["only the first", true, false, 1],
      ["only the second", false, true, 1],
      ["both", true, true, 2],
    ])(
      "%s given: each block runs on its own param",
      async (_label, giveA, giveB, facts) => {
        const self = await individual();
        const a = await individual("a");
        const b = await individual("b");

        const result = await invokeOn(self, "fx_two_ifs", {
          ...(giveA ? { aUid: a } : {}),
          ...(giveB ? { bUid: b } : {}),
        });

        expect(result.guardSkipped).not.toBe(true);
        expect(result.createdFacts).toHaveLength(facts);
        expect(await linksFrom(self)).toEqual([
          ...(giveA ? [a] : []),
          ...(giveB ? [b] : []),
        ]);
      },
      20000,
    );
  });

  describe("interning with findOrNew", () => {
    it("the second call with the same label writes nothing and answers the same thing", async () => {
      const label = unique("interned");

      const first = await invokeOn(kindUid, "fx_intern", { label });
      const second = await invokeOn(kindUid, "fx_intern", { label });

      const thing = Number(first.returnMap.thing);
      expect(first.createdFacts).toHaveLength(1);
      expect(second.createdFacts).toHaveLength(0);
      expect(Number(second.returnMap.thing)).toBe(thing);
      expect(await classificationsOf(thing)).toBe(1);
    }, 20000);

    it("different labels give different things", async () => {
      const one = await invokeOn(kindUid, "fx_intern", {
        label: unique("one"),
      });
      const two = await invokeOn(kindUid, "fx_intern", {
        label: unique("two"),
      });

      expect(Number(one.returnMap.thing)).not.toBe(Number(two.returnMap.thing));
      expect(two.createdFacts).toHaveLength(1);
    }, 20000);
  });

  describe("definition columns of a fact step", () => {
    it("`[definedAs=]` stores the clause as partial and the sentence as full", async () => {
      const result = await invokeOn(kindUid, "fx_define_kind", {
        name: unique("defined"),
        definition: "that is only a test",
      });

      const [factUid] = result.createdFacts;
      const row = await factRow(Number(factUid));
      expect(row.partial_definition).toBe("that is only a test");
      expect(row.full_definition).toBe(`is a ${KIND_NAME} that is only a test`);
    }, 20000);

    it("without a definition both columns are empty strings, not NULL (#1008)", async () => {
      const result = await invokeOn(kindUid, "fx_define_kind", {
        name: unique("undefined"),
      });

      const [factUid] = result.createdFacts;
      const row = await factRow(Number(factUid));
      expect(row.partial_definition).toBe("");
      expect(row.full_definition).toBe("");
    }, 20000);
  });
});
