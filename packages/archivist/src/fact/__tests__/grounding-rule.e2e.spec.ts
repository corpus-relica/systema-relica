import { Pool } from "pg";
import Redis from "ioredis";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import {
  belowQuery,
  cutOffBy,
  groundingOf,
  isGrounded,
  RunQuery,
} from "../grounding";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #1073: the grounding SQL against the file's clone. A thing is grounded when
 * its 1146/1726 chain reaches 730000, or a kind it is classified as does; a
 * change (facts removed, triples added) is judged before it is made.
 *
 * Root ← Collected ← Leaf, all kinds of physical object; Fido is a Leaf, and
 * Tag is a value of Leaf.
 */
describe("the grounding rule — E2E (#1073)", () => {
  const PHYSICAL_OBJECT = 730044;
  const token = `grounded${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let run: RunQuery;
  let root: { uid: number; factUid: number };
  let collected: { uid: number; factUid: number };
  let leaf: { uid: number; factUid: number };
  let fido: { uid: number; factUid: number };
  let tag: { uid: number; factUid: number };

  const name = (label: string) => `${token} ${label}`;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    factService = services.factService;
    run = (graphService as unknown as { execQuery: RunQuery }).execQuery.bind(
      graphService,
    );

    const [{ collection_uid: own }] = (
      await pgPool.query(
        `SELECT DISTINCT collection_uid FROM facts
          WHERE collection_uid IS NOT NULL AND collection_uid > 0
          ORDER BY collection_uid LIMIT 1`,
      )
    ).rows;
    const collectionUid = Number(own);
    root = await mintKind(factService, {
      name: name("root"),
      parentUid: PHYSICAL_OBJECT,
      collectionUid,
    });
    collected = await mintKind(factService, {
      name: name("collected"),
      parentUid: root.uid,
      collectionUid,
    });
    leaf = await mintKind(factService, {
      name: name("leaf"),
      parentUid: collected.uid,
      collectionUid,
    });
    fido = await mintIndividual(factService, {
      name: name("Fido"),
      kindUid: leaf.uid,
      collectionUid,
    });
    tag = await mintKind(factService, {
      name: name("tag"),
      parentUid: leaf.uid,
      relTypeUid: 1726,
      relTypeName: "is a qualification of",
      collectionUid,
    });
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("grounds kinds and values by their chain, individuals by their kind", async () => {
    const now = await groundingOf(run, [
      collected.uid,
      leaf.uid,
      tag.uid,
      fido.uid,
    ]);
    expect(now.get(collected.uid)).toEqual({
      exists: true,
      lineage: true,
      grounded: true,
    });
    expect(now.get(tag.uid)?.lineage).toBe(true);
    expect(now.get(fido.uid)).toEqual({
      exists: true,
      lineage: false,
      grounded: true,
    });
    expect(await isGrounded(run, 730000)).toBe(true);
  });

  it("judges a change without making it", async () => {
    const without = { removing: [collected.factUid], adding: [] };
    const then = await groundingOf(
      run,
      [collected.uid, leaf.uid, tag.uid, fido.uid],
      without,
    );
    expect(
      [collected, leaf, tag, fido].map((t) => then.get(t.uid)?.grounded),
    ).toEqual([false, false, false, false]);
    // Leaf still mentions Collected, so it still exists.
    expect(then.get(collected.uid)?.exists).toBe(true);
    // Nothing was written.
    expect(await isGrounded(run, leaf.uid)).toBe(true);
  });

  it("counts a triple the change adds", async () => {
    const reparent = {
      removing: [collected.factUid],
      adding: [
        {
          lh_object_uid: collected.uid,
          rel_type_uid: 1146,
          rh_object_uid: PHYSICAL_OBJECT,
        },
      ],
    };
    const then = await groundingOf(run, [leaf.uid, fido.uid], reparent);
    expect(then.get(leaf.uid)?.grounded).toBe(true);
    expect(then.get(fido.uid)?.grounded).toBe(true);
  });

  it("finds everything below a thing: subtypes, values and individuals", async () => {
    const rows = await run(belowQuery, [[collected.uid], [], [], [], []]);
    expect(rows.map((row) => Number(row.uid)).sort()).toEqual(
      [collected.uid, leaf.uid, tag.uid, fido.uid].sort(),
    );
  });

  it("names the thing a removed supertype link would cut off", async () => {
    await expect(
      cutOffBy(run, [{ lh_object_uid: collected.uid, rel_type_uid: 1146 }], {
        removing: [collected.factUid],
        adding: [],
      }),
    ).resolves.toEqual([collected.uid]);
    await expect(
      cutOffBy(run, [{ lh_object_uid: root.uid, rel_type_uid: 1146 }], {
        removing: [],
        adding: [],
      }),
    ).resolves.toEqual([]);
  });
});
