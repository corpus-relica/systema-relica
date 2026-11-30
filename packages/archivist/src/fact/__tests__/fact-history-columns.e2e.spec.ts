import Redis from "ioredis";
import { Pool } from "pg";
import { DeleteScope } from "@relica/websocket-contracts";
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
import { FactHandlers } from "../../websocket/handlers/fact.handlers";
import { HistoryStatusRefusedError } from "../wire-columns";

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
 * #1452, against the file's clone: a fact's history columns on the wire.
 * A wire create keeps a stated start of validity and ignores the client's
 * successor, latest update and created_at; a wire edit ignores all four;
 * a history status is refused and nothing is written. In-process writers
 * (method steps, method authoring) still set them.
 */
describe("history columns on the wire — E2E (#1452)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let handlers: FactHandlers;
  let own: number;
  let kindUid: number;
  let userScope: DeleteScope;

  const PHYSICAL_OBJECT = 730044;
  // 5754 "relation between physical objects": any two physical objects may
  // play its roles, so the facts pass Submit's check (#1266).
  const LINK_REL = 5754;
  const STATED = "1999-05-04T00:00:00.000Z";
  const CLIENT = {
    successor_uid: 2000000001,
    latest_update: "2001-01-01T00:00:00.000Z",
    created_at: "2002-02-02T00:00:00.000Z",
  };

  let seq = 0;
  /** Two new things a link fact can relate */
  const pair = async () => {
    seq += 1;
    const a = await mintIndividual(s.factService, {
      name: `fx history ${seq} a`,
      kindUid,
      collectionUid: own,
    });
    const b = await mintIndividual(s.factService, {
      name: `fx history ${seq} b`,
      kindUid,
      collectionUid: own,
    });
    return { a, b };
  };
  const link = async () => {
    const { a, b } = await pair();
    const [row] = await insertFacts(s.factService, [
      {
        lh_object_uid: a.uid,
        rel_type_uid: LINK_REL,
        rh_object_uid: b.uid,
        collection_uid: own,
      },
    ]);
    return Number(row.fact_uid);
  };
  const stored = async (factUid: number) =>
    (
      await pgPool.query(
        `SELECT partial_definition, approval_status, successor_uid,
                effective_from, latest_update, created_at
           FROM facts WHERE fact_uid = $1`,
        [factUid],
      )
    ).rows.map(isoDates)[0];
  const factCount = async () =>
    Number((await pgPool.query(`SELECT count(*) AS n FROM facts`)).rows[0].n);
  const iso = (v: unknown) =>
    v == null ? v : new Date(String(v)).toISOString();

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    handlers = new FactHandlers(s.factService, s.gellishBaseService);
    own = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    userScope = {
      visibleCollections: [own],
      writableCollections: [own],
      defaultCollectionId: own,
      isAdmin: false,
    };
    kindUid = await mintFixtureKind(s.factService, {
      name: "fx_history_columns",
      parentUid: PHYSICAL_OBJECT,
      parentName: "physical object",
      collectionUid: own,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("a wire update applies the other changes and stores no successor, start or latest update from the client", async () => {
    const factUid = await link();
    const before = await stored(factUid);

    await handlers.handleFactUpdate(
      {
        fact_uid: factUid,
        partial_definition: "edited on the wire",
        effective_from: STATED,
        ...CLIENT,
        callerScope: userScope,
      },
      {} as any,
    );

    const after = await stored(factUid);
    expect(after.partial_definition).toBe("edited on the wire");
    expect(after.successor_uid).toBe(before.successor_uid);
    expect(after.effective_from).toBe(before.effective_from);
    expect(after.latest_update).toBe(before.latest_update);
    expect(iso(after.created_at)).toBe(iso(before.created_at));
  }, 20000);

  it("a wire create keeps a stated start of validity and ignores the client's successor, latest update and created_at", async () => {
    const { a, b } = await pair();
    const written = await handlers.handleFactCreate(
      {
        lh_object_uid: a.uid,
        rel_type_uid: LINK_REL,
        rh_object_uid: b.uid,
        collection_uid: own,
        effective_from: STATED,
        ...CLIENT,
        callerScope: userScope,
      } as any,
      {} as any,
    );

    const row = await stored(Number((written as any).fact_uid));
    expect(row.effective_from).toBe(STATED);
    expect(row.successor_uid).toBeNull();
    expect(row.latest_update).not.toBe(CLIENT.latest_update);
    expect(iso(row.created_at)).not.toBe(CLIENT.created_at);
    // both are the write time
    expect(Date.now() - Date.parse(row.latest_update)).toBeLessThan(60000);
    expect(Date.now() - Date.parse(iso(row.created_at) as string)).toBeLessThan(
      60000,
    );
  }, 20000);

  it("a wire create with status replaced is refused and writes nothing", async () => {
    const { a, b } = await pair();
    const before = await factCount();
    const sent = {
      lh_object_uid: a.uid,
      rel_type_uid: LINK_REL,
      rh_object_uid: b.uid,
      collection_uid: own,
      approval_status: "replaced",
    };

    await expect(
      handlers.handleFactCreate(
        { ...sent, callerScope: userScope } as any,
        {} as any,
      ),
    ).rejects.toThrow(HistoryStatusRefusedError);
    await expect(
      handlers.handleFactSubmitBatch(
        { facts: [sent], callerScope: userScope },
        {} as any,
      ),
    ).rejects.toThrow(HistoryStatusRefusedError);

    expect(await factCount()).toBe(before);
  }, 20000);

  it("a wire create with status proposed is stored as proposed", async () => {
    const { a, b } = await pair();
    const result: any = await handlers.handleFactSubmitBatch(
      {
        facts: [
          {
            lh_object_uid: a.uid,
            rel_type_uid: LINK_REL,
            rh_object_uid: b.uid,
            collection_uid: own,
            approval_status: "proposed",
          },
        ],
        callerScope: userScope,
      },
      {} as any,
    );
    expect(result.success).not.toBe(false);
    const [fact] = result.facts;
    expect((await stored(Number(fact.fact_uid))).approval_status).toBe(
      "proposed",
    );
  }, 20000);

  it("a method-style in-process write can still set the history columns", async () => {
    const factUid = await link();
    const successor = await link();

    await s.factService.upsertFact(
      factUid,
      { successor_uid: successor, effective_from: STATED },
      null,
    );

    const row = await stored(factUid);
    expect(Number(row.successor_uid)).toBe(successor);
    expect(row.effective_from).toBe(STATED);
  }, 20000);

  it("in-process submitBinaryFacts and relateByTriple still take a stated successor, latest update and history status", async () => {
    const successor = await link();
    const stated = {
      successor_uid: successor,
      latest_update: CLIENT.latest_update,
      effective_from: STATED,
      approval_status: "replaced",
    };

    // The path method steps flush through, with a user's scope as the
    // interpreter passes it
    const first = await pair();
    const { facts } = await s.factService.submitBinaryFacts(
      [
        {
          lh_object_uid: first.a.uid,
          rel_type_uid: LINK_REL,
          rh_object_uid: first.b.uid,
          collection_uid: own,
          ...stated,
        } as any,
      ],
      userScope,
    );
    const viaBatch = await stored(Number(facts[0].fact_uid));

    const second = await pair();
    const related = await s.factService.relateByTriple(
      second.a.uid,
      LINK_REL,
      second.b.uid,
      { collection_uid: own, ...stated } as any,
      userScope,
    );
    const viaRelate = await stored(Number(related.fact_uid));

    for (const row of [viaBatch, viaRelate]) {
      expect(Number(row.successor_uid)).toBe(successor);
      expect(row.latest_update).toBe(CLIENT.latest_update);
      expect(row.effective_from).toBe(STATED);
      expect(row.approval_status).toBe("replaced");
    }
  }, 20000);

  it("a wire create keeps creator_uid and a wire edit ignores creator_uid, author_uid and reason (#1453)", async () => {
    const { a, b } = await pair();
    const written: any = await handlers.handleFactCreate(
      {
        lh_object_uid: a.uid,
        rel_type_uid: LINK_REL,
        rh_object_uid: b.uid,
        collection_uid: own,
        creator_uid: 1000000081,
        author_uid: 1000006983,
        reason: "a client's reason",
        callerScope: userScope,
      } as any,
      {} as any,
    );
    const factUid = Number(written.fact_uid);
    const people = async () =>
      (
        await pgPool.query(
          `SELECT creator_uid, author_uid, reason FROM facts WHERE fact_uid = $1`,
          [factUid],
        )
      ).rows[0];
    expect(await people()).toEqual({
      creator_uid: "1000000081",
      author_uid: "1000006983",
      reason: null,
    });

    await handlers.handleFactUpdate(
      {
        fact_uid: factUid,
        partial_definition: "edited on the wire",
        creator_uid: 1000000001,
        author_uid: 1000000002,
        reason: "another reason",
        callerScope: userScope,
      },
      {} as any,
    );
    expect(await people()).toEqual({
      creator_uid: "1000000081",
      author_uid: "1000006983",
      reason: null,
    });
    expect((await stored(factUid)).partial_definition).toBe(
      "edited on the wire",
    );
  }, 20000);
});
