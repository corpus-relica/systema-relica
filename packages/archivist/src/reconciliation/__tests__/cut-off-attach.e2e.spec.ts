import { Pool } from "pg";
import Redis from "ioredis";
import {
  CREATE_DENIED_MESSAGE,
  type DeleteScope,
} from "@relica/websocket-contracts";

import { FactService } from "../../fact/fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";
import { groundingOf } from "../../fact/grounding";
import { checkKey } from "../../stats/stats-checks.service";
import { sweepKey } from "../../stats/stats-sweeps.service";
import { AttachService } from "../attach.service";
import { ADMIN_WHY } from "../cut-off.service";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";
import { byUid } from "../../graph/uid-order";
import { Uid } from "@relica/types";

/**
 * #1397 on the file's clone: a dead end attached under a kind that reaches
 * "anything" grounds it and everything below it in one fact; every refusal
 * writes nothing. The caller owns `own` and sees every collection but
 * `hidden`; `shared` is visible but not theirs.
 */
describe("re-attaching a thing cut off from anything — E2E (#1397)", () => {
  const PHYSICAL_OBJECT = "730044";
  const ROLE = "160170";
  const RELATION = "2850";
  const CORRELATION = "4679";
  const SPECIALIZATION = "1146";
  const QUALIFICATION = "1726";
  const CLASSIFICATION = "1225";
  const token = `cutattach${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let cacheService: CacheService;
  let thingChanges: ThingChangeBus;
  let service: AttachService;
  let own: Uid;
  let shared: Uid;
  let hidden: Uid;
  let scope: DeleteScope;
  let n = 0;

  const name = (label: string) => `${token} ${label}`;
  const run = (sql: string, params: unknown[]) =>
    graphService.execQuery(sql, params as any);
  const factsAbout = async (uid: Uid) =>
    (
      await pgPool.query(
        "SELECT * FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1146'",
        [uid],
      )
    ).rows;

  /** Nowhere ← Collected ← Leaf, with a value of Leaf and an individual. */
  async function stranded(collection = own) {
    const tag = `${++n}`;
    const link = (
      lh: Uid,
      lhName: string,
      rel: Uid,
      rh: Uid,
      rhName: string,
    ) => ({
      lh_object_uid: lh,
      lh_object_name: name(`${lhName} ${tag}`),
      rel_type_uid: rel,
      rh_object_uid: rh,
      rh_object_name: name(`${rhName} ${tag}`),
      collection_uid: collection,
    });
    const facts = await insertFacts(factService, [
      link("1", "Collected", SPECIALIZATION, "2", "Nowhere"),
      link("3", "Leaf", SPECIALIZATION, "1", "Collected"),
      link("4", "leafy", QUALIFICATION, "3", "Leaf"),
      link("5", "Fido", CLASSIFICATION, "3", "Leaf"),
    ]);
    return {
      tag,
      nowhere: facts[0].rh_object_uid,
      collected: facts[0].lh_object_uid,
      leaf: facts[1].lh_object_uid,
      leafy: facts[2].lh_object_uid,
      fido: facts[3].lh_object_uid,
    };
  }

  const attach = (breakUid: Uid, targetUid: Uid, as = scope) =>
    service.attach({ breakUid, targetUid, author: "benson" }, as);

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    thingChanges = new ThingChangeBus();
    const services = await buildMethodServices(redis, { thingChanges });
    graphService = services.graphService;
    factService = services.factService;
    cacheService = services.cacheService;
    service = new AttachService(
      graphService,
      factService,
      cacheService,
      services.gellishBaseService,
      redis,
    );

    const collections = (
      await pgPool.query(
        `SELECT collection_uid FROM facts
         WHERE collection_uid IS NOT NULL
         GROUP BY collection_uid
         ORDER BY ${byUid("collection_uid")}`,
      )
    ).rows.map((row): Uid => row.collection_uid);
    // #22: none of the three may define a target the tests attach under
    // (on Gellish 2020, 1045 defines relation and 1047 correlation), or
    // hiding it makes the target unseen and the attach is denied.
    const targetHomes = new Set(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts
           WHERE lh_object_uid = ANY($1::text[])
             AND rel_type_uid IN ('1146', '1225', '1726')
             AND collection_uid IS NOT NULL`,
          [[PHYSICAL_OBJECT, ROLE, RELATION, CORRELATION]],
        )
      ).rows.map((row): Uid => row.collection_uid),
    );
    [own, shared, hidden] = collections.filter((uid) => !targetHomes.has(uid));
    scope = {
      visibleCollections: collections.filter((uid) => uid !== hidden),
      writableCollections: [own],
      defaultCollectionId: own,
      isAdmin: false,
    };
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("previews what an attach would write and fix, and writes nothing", async () => {
    const { nowhere, tag } = await stranded();
    const preview = await service.preview(
      {
        breakUid: nowhere,
        targetUid: PHYSICAL_OBJECT,
        definition: " that is collected ",
        author: "benson",
      },
      scope,
    );
    expect(preview).toEqual({
      fact: expect.objectContaining({
        lh_object_uid: nowhere,
        lh_object_name: name(`Nowhere ${tag}`),
        rel_type_uid: SPECIALIZATION,
        rh_object_uid: PHYSICAL_OBJECT,
        collection_uid: own,
        partial_definition: "that is collected",
        full_definition: expect.stringMatching(/^is a .+ that is collected$/),
      }),
      fixes: { kinds: 3, values: 1, individuals: 1 },
      hiddenFixes: 0,
      category: "physical object",
      reasons: [],
    });
    expect(await factsAbout(nowhere)).toEqual([]);
  }, 60000);

  it("attaches the break, grounding it and everything below it", async () => {
    const { nowhere, collected, leaf, leafy, fido } = await stranded();
    await redis.set(checkKey("rootless-kinds"), "{}"); // e2e-policy-exception: a stored dashboard result attach must drop
    await redis.set(sweepKey("rootless-kinds"), "{}"); // e2e-policy-exception: a stored dashboard result attach must drop
    const announced: string[] = [];
    const stop = thingChanges.onChange((change) => announced.push(change.kind));

    const result = await attach(nowhere, PHYSICAL_OBJECT);

    expect(result).toEqual(
      expect.objectContaining({
        outcome: "attached",
        fixes: { kinds: 3, values: 1, individuals: 1 },
      }),
    );
    const [written] = await factsAbout(nowhere);
    expect(written).toEqual(
      expect.objectContaining({
        rh_object_uid: PHYSICAL_OBJECT,
        collection_uid: own,
        author: "benson",
      }),
    );
    const grounding = await groundingOf(run, [
      nowhere,
      collected,
      leaf,
      leafy,
      fido,
    ]);
    expect([...grounding.values()].every((g) => g.grounded)).toBe(true);
    expect(await cacheService.lineageOf(leaf)).toEqual(
      expect.arrayContaining([nowhere, PHYSICAL_OBJECT, "730000"]),
    );
    stop();
    expect(announced).toContain("facts-created");
    expect(await redis.get(checkKey("rootless-kinds"))).toBeNull();
    expect(await redis.get(sweepKey("rootless-kinds"))).toBeNull();

    // A second attach finds a supertype and writes nothing more.
    const again = await attach(nowhere, PHYSICAL_OBJECT);
    expect(again).toEqual({
      outcome: "refused",
      reasons: [expect.stringContaining("already has a supertype")],
    });
    expect(await factsAbout(nowhere)).toHaveLength(1);
  }, 60000);

  it("refuses a target that isn't a kind, is cut off, or is below the break", async () => {
    const { nowhere, leaf } = await stranded();
    const other = await stranded();
    const thing = await mintIndividual(factService, {
      name: name("a thing"),
      kindUid: PHYSICAL_OBJECT,
      collectionUid: own,
    });

    for (const [target, reason] of [
      [thing.uid, "isn't a kind"],
      [other.collected, 'is cut off from "anything" itself'],
      [leaf, "would make a loop"],
      [nowhere, "can't be its own supertype"],
    ] as const) {
      const result = await attach(nowhere, target);
      expect(result).toEqual({
        outcome: "refused",
        reasons: expect.arrayContaining([expect.stringContaining(reason)]),
      });
    }
    expect(await factsAbout(nowhere)).toEqual([]);
  }, 60000);

  it("refuses a role or relation over individuals, except a correlation", async () => {
    const roleCase = await stranded();
    expect(await attach(roleCase.nowhere, ROLE)).toEqual({
      outcome: "refused",
      reasons: [expect.stringContaining("is a role")],
    });
    expect(await attach(roleCase.nowhere, RELATION)).toEqual({
      outcome: "refused",
      reasons: [expect.stringContaining("only kinds of correlation")],
    });
    expect((await attach(roleCase.nowhere, CORRELATION)).outcome).toBe(
      "attached",
    );
  }, 60000);

  it("refuses a break the caller can't write, which an admin can attach", async () => {
    const { nowhere } = await stranded(shared);
    expect(await attach(nowhere, PHYSICAL_OBJECT)).toEqual({
      outcome: "refused",
      reasons: [ADMIN_WHY],
    });
    expect(
      (await attach(nowhere, PHYSICAL_OBJECT, { ...scope, isAdmin: true }))
        .outcome,
    ).toBe("attached");
  }, 60000);

  it("denies opaquely a break or a target the caller can't see", async () => {
    const unseen = await stranded(hidden);
    await expect(attach(unseen.nowhere, PHYSICAL_OBJECT)).rejects.toThrow(
      CREATE_DENIED_MESSAGE,
    );
    const mine = await stranded();
    await expect(attach(mine.nowhere, unseen.collected)).rejects.toThrow(
      CREATE_DENIED_MESSAGE,
    );
  }, 60000);

  it("refuses a thing nothing cut off hangs below", async () => {
    // Defined nowhere, and its only subtype also has a grounded supertype.
    const root = await mintKind(factService, {
      name: name("grounded"),
      parentUid: PHYSICAL_OBJECT,
      collectionUid: own,
    });
    const [link] = await insertFacts(factService, [
      {
        lh_object_uid: root.uid,
        rel_type_uid: SPECIALIZATION,
        rh_object_uid: "1",
        rh_object_name: name("lonely"),
        collection_uid: own,
      },
    ]);
    expect(await attach(link.rh_object_uid, PHYSICAL_OBJECT)).toEqual({
      outcome: "refused",
      reasons: [expect.stringContaining("Nothing below")],
    });
  }, 60000);
});
