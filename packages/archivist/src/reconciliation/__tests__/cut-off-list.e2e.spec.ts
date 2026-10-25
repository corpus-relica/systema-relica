import { Pool } from "pg";
import Redis from "ioredis";
import type { CutOffBreak, DeleteScope } from "@relica/websocket-contracts";

import { FactService } from "../../fact/fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CutOffService } from "../cut-off.service";
import { e2ePool, e2eRedis, insertFacts } from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #1397 on the file's clone: things cut off from "anything" are listed by
 * their break, with what hangs below, and nothing the caller can't see is
 * named. Creates aren't checked for grounding (#1073), so the fixtures are
 * plain writes under a kind nobody defines, as a seed or an import makes.
 * The caller owns collection `own`; `hidden` is not visible to it.
 */
describe("things cut off from anything, listed — E2E (#1397)", () => {
  const SPECIALIZATION = 1146;
  const QUALIFICATION = 1726;
  const CLASSIFICATION = 1225;
  const token = `cutlist${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let service: CutOffService;
  let own: number;
  let hidden: number;
  let scope: DeleteScope;

  const name = (label: string) => `${token} ${label}`;
  const link = (
    lh: number,
    lhName: string,
    rel: number,
    rh: number,
    rhName: string,
    collection = own,
  ) => ({
    lh_object_uid: lh,
    lh_object_name: name(lhName),
    rel_type_uid: rel,
    rh_object_uid: rh,
    rh_object_name: name(rhName),
    collection_uid: collection,
  });
  const find = (breaks: CutOffBreak[], uid: number) =>
    breaks.find((b) => b.uid === uid);

  let nowhere: number;
  let collected: number;
  let leaf: number;
  let secretBreak: number;
  let loopA: number;
  let loopB: number;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    factService = services.factService;
    service = new CutOffService(graphService);

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE collection_uid IS NOT NULL AND collection_uid > 0
       ORDER BY collection_uid LIMIT 2`,
    );
    [own, hidden] = collections.rows.map((row) => Number(row.collection_uid));
    scope = {
      visibleCollections: [own],
      writableCollections: [own],
      defaultCollectionId: own,
      isAdmin: false,
    };

    // Nowhere ← Collected ← Leaf, a value of Leaf and Fido, a Leaf.
    const chain = await insertFacts(factService, [
      link(1, "Collected", SPECIALIZATION, 2, "Nowhere"),
      link(3, "Leaf", SPECIALIZATION, 1, "Collected"),
      link(4, "leafy", QUALIFICATION, 3, "Leaf"),
      link(5, "Fido", CLASSIFICATION, 3, "Leaf"),
    ]);
    collected = Number(chain[0].lh_object_uid);
    nowhere = Number(chain[0].rh_object_uid);
    leaf = Number(chain[1].lh_object_uid);
    // Something below Collected that the caller can't see.
    await insertFacts(factService, [
      link(1, "Secret", SPECIALIZATION, collected, "Collected", hidden),
    ]);
    // A break only in a hidden collection.
    const secret = await insertFacts(factService, [
      link(1, "In hidden", SPECIALIZATION, 2, "Hidden nowhere", hidden),
    ]);
    secretBreak = Number(secret[0].rh_object_uid);
    // A ⊂ B ⊂ A, and something under B.
    const loop = await insertFacts(factService, [
      link(1, "Loop A", SPECIALIZATION, 2, "Loop B"),
      link(2, "Loop B", SPECIALIZATION, 1, "Loop A"),
      link(3, "Under the loop", SPECIALIZATION, 2, "Loop B"),
    ]);
    loopA = Number(loop[0].lh_object_uid);
    loopB = Number(loop[0].rh_object_uid);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("lists a dead end with what hangs below it, counting what the caller can't see", async () => {
    const list = await service.list(scope, 200);
    expect(find(list.breaks, nowhere)).toEqual({
      shape: "dead-end",
      uid: nowhere,
      name: name("Nowhere"),
      members: [],
      below: { kinds: 2, values: 1, individuals: 1 },
      hiddenBelow: 1,
      sample: [{ uid: collected, name: name("Collected"), class: "kind" }],
      collection: { uid: own, name: expect.any(String) },
      canAttach: true,
      why: null,
    });
    // Collected and Leaf are below the break, not breaks of their own.
    expect(find(list.breaks, collected)).toBeUndefined();
    expect(find(list.breaks, leaf)).toBeUndefined();
  }, 60000);

  it("lists a loop once, by its lowest member, and offers no attach", async () => {
    const list = await service.list(scope, 200);
    const [low, high] = [loopA, loopB].sort((a, b) => a - b);
    expect(find(list.breaks, low)).toEqual(
      expect.objectContaining({
        shape: "loop",
        members: [{ uid: high, name: expect.any(String), class: "kind" }],
        below: { kinds: 1, values: 0, individuals: 0 },
        canAttach: false,
      }),
    );
    expect(find(list.breaks, high)).toBeUndefined();
  }, 60000);

  it("names nothing about a break the caller can't see, but counts it", async () => {
    const mine = await service.list(scope, 200);
    expect(find(mine.breaks, secretBreak)).toBeUndefined();
    expect(mine.hidden).toBeGreaterThanOrEqual(1);

    const theirs = await service.list(
      { ...scope, visibleCollections: [own, hidden] },
      200,
    );
    expect(find(theirs.breaks, secretBreak)).toEqual(
      expect.objectContaining({
        name: name("Hidden nowhere"),
        collection: { uid: hidden, name: expect.any(String) },
        canAttach: false,
      }),
    );
    expect(find(theirs.breaks, nowhere)?.hiddenBelow).toBe(0);
    expect(theirs.hidden).toBe(mine.hidden - 1);
  }, 60000);

  it("doesn't list a thing that another supertype still grounds", async () => {
    // Collected gets a second supertype that reaches anything: the break and
    // everything below it are grounded, so nothing is left to list.
    await insertFacts(factService, [
      {
        ...link(collected, "Collected", SPECIALIZATION, 730044, ""),
        rh_object_name: "physical object",
      },
    ]);
    const list = await service.list(scope, 200);
    expect(find(list.breaks, nowhere)).toBeUndefined();
  }, 60000);
});
