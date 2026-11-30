import Redis from "ioredis";
import { Pool } from "pg";
import type { MethodScriptStep } from "@relica/websocket-contracts";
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
import { ThingChangeBus } from "../../events/thing-change-bus.service";
import { MethodAuthor } from "../method-runtime.types";

/**
 * #1454, against the file's clone: a fact a method writes carries who called
 * it, the session's username as `author` and person UID as `author_uid`, on
 * every entry point (invoke, invokeWithFactDetails, both dry runs, script dry
 * run and commit) and through nested `invoke:` steps. A call with no caller
 * (in-process) still says "system". The caller owns its collection.
 */
describe("method facts carry their caller — platform E2E (#1454)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let thingChanges: ThingChangeBus;
  let collectionUid: number;
  let kindUid: number;

  const BENSON: MethodAuthor = { username: "benson", personUid: 1000006983 };
  const HUGO: MethodAuthor = { username: "HugoEbris", personUid: 1000000081 };
  const LINK = 5754; // relation between physical objects

  const unique = (prefix: string) =>
    `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const people = async (factUids: number[]) =>
    (
      await pgPool.query(
        `SELECT fact_uid, author, author_uid FROM facts
          WHERE fact_uid = ANY($1::bigint[]) ORDER BY fact_uid`,
        [factUids],
      )
    ).rows.map((r) => ({
      fact_uid: Number(r.fact_uid),
      author: r.author,
      author_uid: r.author_uid === null ? null : Number(r.author_uid),
    }));
  const createdOf = (resolved: any): number[] =>
    ((resolved.raw ?? resolved).createdFacts ?? []).map(Number);
  const scope = (): [number[], number, number] => [
    [collectionUid],
    collectionUid,
    collectionUid,
  ];
  const outerParams = () => ({
    thingName: unique("fx caller thing"),
    otherName: unique("fx caller other"),
    innerName: unique("fx caller inner"),
  });

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    thingChanges = new ThingChangeBus();
    s = await buildMethodServices(redis, { thingChanges });
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    kindUid = await mintFixtureKind(s.factService, {
      name: "fx_caller_kind",
      parentUid: 730044,
      parentName: "physical object",
      collectionUid,
    });
    // an existing individual of the kind, for the for_each body to link to
    await mintIndividual(s.factService, {
      name: unique("fx caller existing"),
      kindUid,
      kindName: "fx_caller_kind",
      collectionUid,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_caller_inner",
      kindUid,
      isStatic: true,
      params: [{ name: "innerName", type: "string", required: true }],
      dsl: [
        "let $self = $entityUid.$entityName",
        "let $thing = new($innerName)",
        "$thing > 1225 > $self",
        "return $thing",
      ].join("\n"),
    });
    await defineFixtureMethod(s.author, {
      name: "fx_caller_outer",
      kindUid,
      isStatic: true,
      params: [
        { name: "thingName", type: "string", required: true },
        { name: "otherName", type: "string", required: true },
        { name: "innerName", type: "string", required: true },
      ],
      dsl: [
        "let $self = $entityUid.$entityName",
        "let $thing = new($thingName)",
        "let $other = new($otherName)",
        "let [$fuid, $ent] = query: * > =1225 > $self",
        // fact steps
        "$thing > 1225 > $self",
        "$other > 1225 > $self",
        // a fact capture
        `let $f = $thing > ${LINK} > $other`,
        // a for_each body
        "for_each $q, $e in $fuid, $ent:",
        `  $other > ${LINK} > $e`,
        // a nested invoke
        "invoke: fx_caller_inner($self, innerName=$innerName)",
        "return $thing",
      ].join("\n"),
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("an invoke writes the caller's username and person UID on the facts of a fact step, a fact capture, a for_each body and a nested invoke, and announces them so", async () => {
    const announced: any[] = [];
    const off = thingChanges.onChange((change: any) => {
      if (change.kind === "facts-created") announced.push(...change.rows);
    });
    try {
      // invokeWithFactDetails: the entry the wire handler uses
      const params = outerParams();
      const detailed: any = await s.runtime.invokeWithFactDetails(
        kindUid,
        "fx_caller_outer",
        params,
        ...scope(),
        false,
        [],
        { author: BENSON },
      );
      const created = createdOf(detailed);
      // two 1225s, the capture, at least one for_each link, the inner 1225
      expect(created.length).toBeGreaterThanOrEqual(5);
      const stored = await people(created);
      expect(stored).toHaveLength(created.length);
      for (const row of stored) {
        expect(row).toMatchObject({ author: "benson", author_uid: 1000006983 });
      }
      for (const row of detailed.createdFactRows) {
        expect([row.author, Number(row.author_uid)]).toEqual([
          "benson",
          1000006983,
        ]);
      }
      // the inner invoke's fact names the inner thing
      const inner = await pgPool.query(
        `SELECT author, author_uid FROM facts WHERE lh_object_name = $1`,
        [params.innerName],
      );
      expect(inner.rows).toEqual([
        { author: "benson", author_uid: "1000006983" },
      ]);

      // and once through invoke itself
      const plain = await s.runtime.invoke(
        kindUid,
        "fx_caller_outer",
        outerParams(),
        ...scope(),
        false,
        [],
        { author: BENSON },
      );
      for (const row of await people(createdOf(plain))) {
        expect(row).toMatchObject({ author: "benson", author_uid: 1000006983 });
      }

      // the COMMIT's announcement says the same
      const ours = announced.filter((r) =>
        [...created, ...createdOf(plain)].includes(Number(r.fact_uid)),
      );
      expect(ours.length).toBe(created.length + createdOf(plain).length);
      for (const row of ours) {
        expect([row.author, Number(row.author_uid)]).toEqual([
          "benson",
          1000006983,
        ]);
      }
    } finally {
      off();
    }
  }, 60000);

  it("dryRunInvoke answers the caller's username on wouldCreate, with a DSL override and without", async () => {
    const without = await s.runtime.dryRunInvoke(
      kindUid,
      "fx_caller_outer",
      outerParams(),
      ...scope(),
      undefined,
      false,
      [],
      { author: BENSON },
    );
    const overrideParams = outerParams();
    const withOverride = await s.runtime.dryRunInvoke(
      kindUid,
      "fx_caller_outer",
      overrideParams,
      ...scope(),
      [
        "let $self = $entityUid.$entityName",
        "let $thing = new($thingName)",
        "$thing > 1225 > $self",
        "invoke: fx_caller_inner($self, innerName=$innerName)",
      ].join("\n"),
      false,
      [],
      { author: BENSON },
    );
    for (const [name, result] of [
      ["no override", without],
      ["override", withOverride],
    ] as const) {
      expect([name, result.wouldCreate.length > 0]).toEqual([name, true]);
      for (const row of result.wouldCreate) {
        expect([name, row.author, Number(row.author_uid)]).toEqual([
          name,
          "benson",
          1000006983,
        ]);
      }
    }
    // the override's nested invoke wrote the inner fact, as the caller
    expect(
      withOverride.wouldCreate.some(
        (row) => row.lh_object_name === overrideParams.innerName,
      ),
    ).toBe(true);
  }, 60000);

  it("a call with no caller says system and no person UID, on invoke, dry run, script dry run and script commit", async () => {
    const invoked = await s.runtime.invoke(
      kindUid,
      "fx_caller_inner",
      { innerName: unique("fx caller nobody") },
      ...scope(),
    );
    const dry = await s.runtime.dryRunInvoke(
      kindUid,
      "fx_caller_inner",
      { innerName: unique("fx caller nobody") },
      ...scope(),
    );
    const steps: MethodScriptStep[] = [
      {
        target: kindUid,
        method: "fx_caller_inner",
        args: { innerName: unique("fx caller nobody") },
      },
    ];
    const scriptDry: any = await s.runtime.dryRunScript(steps, ...scope());
    expect(scriptDry.ok).toBe(true);
    const committed: any = await s.runtime.commitScript(
      steps,
      scriptDry.key,
      ...scope(),
    );
    expect(committed.outcome).toBe("committed");

    for (const row of await people(createdOf(invoked))) {
      expect(row).toMatchObject({ author: "system", author_uid: null });
    }
    for (const row of [...dry.wouldCreate, ...scriptDry.wouldCreate]) {
      expect([row.author, row.author_uid]).toEqual(["system", null]);
    }
    const committedUids = (committed.created ?? []).map((f: any) =>
      Number(f.fact_uid),
    );
    expect(committedUids.length).toBeGreaterThan(0);
    for (const row of await people(committedUids)) {
      expect(row).toMatchObject({ author: "system", author_uid: null });
    }
  }, 60000);

  it("a caller with a username and no person UID writes author_uid null", async () => {
    const invoked = await s.runtime.invoke(
      kindUid,
      "fx_caller_inner",
      { innerName: unique("fx caller no person") },
      ...scope(),
      false,
      [],
      { author: { username: "benson", personUid: null } },
    );
    const rows = await people(createdOf(invoked));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row).toMatchObject({ author: "benson", author_uid: null });
    }
  }, 60000);

  it("a script dry-run key equals its commit key for the same caller, and the commit writes that caller's username and person UID", async () => {
    const steps: MethodScriptStep[] = [
      {
        target: kindUid,
        method: "fx_caller_inner",
        args: { innerName: unique("fx caller script") },
      },
    ];
    const dry: any = await s.runtime.dryRunScript(
      steps,
      ...scope(),
      false,
      [],
      { author: BENSON },
    );
    expect(dry.ok).toBe(true);
    const committed: any = await s.runtime.commitScript(
      steps,
      dry.key,
      ...scope(),
      false,
      [],
      { author: BENSON },
    );
    expect(committed.outcome).toBe("committed");
    const uids = (committed.created ?? []).map((f: any) => Number(f.fact_uid));
    expect(uids.length).toBeGreaterThan(0);
    for (const row of await people(uids)) {
      expect(row).toMatchObject({ author: "benson", author_uid: 1000006983 });
    }
  }, 60000);

  it("a script dry-run by one caller is refused as changed when another caller commits it, writing nothing", async () => {
    const innerName = unique("fx caller other committer");
    const steps: MethodScriptStep[] = [
      { target: kindUid, method: "fx_caller_inner", args: { innerName } },
    ];
    const dry: any = await s.runtime.dryRunScript(
      steps,
      ...scope(),
      false,
      [],
      { author: BENSON },
    );
    expect(dry.ok).toBe(true);
    const committed: any = await s.runtime.commitScript(
      steps,
      dry.key,
      ...scope(),
      false,
      [],
      { author: HUGO },
    );
    expect(committed).toMatchObject({ outcome: "refused", reason: "changed" });
    const { rows } = await pgPool.query(
      `SELECT count(*) AS n FROM facts WHERE lh_object_name = $1`,
      [innerName],
    );
    expect(Number(rows[0].n)).toBe(0);
  }, 60000);

  it("the creators list of the export finds a method-written fact by its caller's username", async () => {
    const username = unique("fx_exporter");
    const invoked = await s.runtime.invoke(
      kindUid,
      "fx_caller_inner",
      { innerName: unique("fx caller exported") },
      ...scope(),
      false,
      [],
      { author: { username, personUid: null } },
    );
    const written = createdOf(invoked).length;
    expect(written).toBeGreaterThan(0);
    const creators = (await s.factService.getUniqueFactValues("author", [
      collectionUid,
    ])) as string[];
    expect(creators).toContain(username);
    expect(
      await s.factService.getFilteredFactsCount({
        collections: [collectionUid],
        creators: [username],
      }),
    ).toBe(written);
    expect(
      await s.factService.getFilteredFactsCount({
        collections: [collectionUid],
        creators: ["nobody_1454"],
      }),
    ).toBe(0);
  }, 60000);
});
