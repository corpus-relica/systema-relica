import { Pool } from "pg";
import Redis from "ioredis";
import { PullService } from "../pull.service";
import { PullEntity, PullSpec } from "../pull.types";
import { GraphServicePg } from "../../graph/graph.service.pg";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #1344: `_recurse` follows a chain of unknown length with one node. On a real
 * clone, a pull with one recursive step answers exactly what the same spec
 * written out once per link answers, for an "occurs before" chain (1388) and a
 * part tree walked from the whole (1190 reversed); a loop is marked, and a
 * link the caller can't see ends the chain.
 *
 * Fixtures, all named with one unique token:
 *   beat kind ⊂ occurrence; B1 > 1388 > B2 > … > B5, each with a performer
 *   L1 > 1388 > L2 > 1388 > L3 > 1388 > L1                      (a loop)
 *   H1 > 1388 > H2 > 1388 > H3, the second link in a hidden collection
 *   part kind ⊂ physical object; wheel 1 and wheel 2 part of the bike, the
 *   kit part of both wheels, the spoke part of the kit
 */
describe("pull _recurse on a real graph — E2E (#1344)", () => {
  const OCCURRENCE_UID = 193671;
  const PHYSICAL_OBJECT_UID = 730044;
  const OCCURS_BEFORE = 1388;
  const PART_OF = 1190;
  const PERFORMER = 4761;
  const token = `rec${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let pull: PullService;
  let visible: number;
  let hidden: number;
  const uid: Record<string, number> = {};

  const beatShape = {
    kind: { _via: 1225, name: { _field: "rh_object_name" } },
    by: { _via: PERFORMER, _array: true, name: { _field: "rh_object_name" } },
  };
  const partsStep = { _via: PART_OF, _reverse: true, _array: true };
  const partsShape = { name: { _field: "lh_object_name" } };

  // The hand-written equivalent: the step written out `depth` times.
  const handNested = (
    shape: Record<string, any>,
    key: string,
    step: Record<string, any>,
    depth: number,
  ): Record<string, any> =>
    depth === 0
      ? { ...shape }
      : {
          ...shape,
          [key]: { ...step, ...handNested(shape, key, step, depth - 1) },
        };

  const withoutSummary = ({ _pull, ...rest }: PullEntity) => rest;

  const chainOf = (start: PullEntity): number[] => {
    const uids = [Number(start._uid)];
    let beat = start;
    while (beat.next && !(beat.next as PullEntity)._loop) {
      beat = beat.next as PullEntity;
      uids.push(Number(beat._uid));
    }
    return uids;
  };

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    pull = new PullService(
      graphService,
      services.cacheService,
      services.gellishBaseService,
    );

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE collection_uid IS NOT NULL AND collection_uid > 0
       ORDER BY collection_uid LIMIT 2`,
    );
    [visible, hidden] = collections.rows.map((row) =>
      Number(row.collection_uid),
    );

    const { factService } = services;
    const kind = async (name: string, parentUid: number) =>
      (uid[name] = (
        await mintKind(factService, {
          name: `${token} ${name}`,
          parentUid,
          collectionUid: visible,
        })
      ).uid);
    const individual = async (name: string, kindName: string) =>
      (uid[name] = (
        await mintIndividual(factService, {
          name: `${token} ${name}`,
          kindUid: uid[kindName],
          collectionUid: visible,
        })
      ).uid);
    const link = (
      lh: string,
      rel: number,
      rh: string,
      collectionUid = visible,
    ) => ({
      lh_object_uid: uid[lh],
      lh_object_name: `${token} ${lh}`,
      rel_type_uid: rel,
      rel_type_name: "",
      rh_object_uid: uid[rh],
      rh_object_name: `${token} ${rh}`,
      collection_uid: collectionUid,
    });

    await kind("beat kind", OCCURRENCE_UID);
    await kind("part kind", PHYSICAL_OBJECT_UID);
    for (const name of [
      "B1",
      "B2",
      "B3",
      "B4",
      "B5",
      "L1",
      "L2",
      "L3",
      "H1",
      "H2",
      "H3",
    ]) {
      await individual(name, "beat kind");
    }
    for (const name of [
      "Old Man",
      "Dick Jones",
      "bike",
      "wheel 1",
      "wheel 2",
      "kit",
      "spoke",
    ]) {
      await individual(name, "part kind");
    }

    await insertFacts(factService, [
      link("B1", OCCURS_BEFORE, "B2"),
      link("B2", OCCURS_BEFORE, "B3"),
      link("B3", OCCURS_BEFORE, "B4"),
      link("B4", OCCURS_BEFORE, "B5"),
      link("B1", PERFORMER, "Old Man"),
      link("B2", PERFORMER, "Dick Jones"),
      link("B3", PERFORMER, "Old Man"),
      link("B4", PERFORMER, "Dick Jones"),
      link("B5", PERFORMER, "Old Man"),
      link("L1", OCCURS_BEFORE, "L2"),
      link("L2", OCCURS_BEFORE, "L3"),
      link("L3", OCCURS_BEFORE, "L1"),
      link("H1", OCCURS_BEFORE, "H2"),
      link("H2", OCCURS_BEFORE, "H3", hidden),
      link("wheel 1", PART_OF, "bike"),
      link("wheel 2", PART_OF, "bike"),
      link("kit", PART_OF, "wheel 1"),
      link("kit", PART_OF, "wheel 2"),
      link("spoke", PART_OF, "kit"),
    ]);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("pulls an occurs-before chain with one recursive node, equal to the hand-nested spec", async () => {
    const result = await pull.pull(
      uid.B1,
      { ...beatShape, next: { _via: OCCURS_BEFORE, _recurse: true } },
      [visible],
    );
    const expected = await pull.pull(
      uid.B1,
      handNested(beatShape, "next", { _via: OCCURS_BEFORE }, 5),
      [visible],
    );

    expect(withoutSummary(result)).toEqual(expected);
    expect(chainOf(result)).toEqual([uid.B1, uid.B2, uid.B3, uid.B4, uid.B5]);
    const second = result.next as PullEntity;
    expect((second.kind as PullEntity).name).toMatchObject({
      value: `${token} beat kind`,
    });
    expect((second.by as PullEntity[]).map((p) => Number(p._uid))).toEqual([
      uid["Dick Jones"],
    ]);
    expect(result._pull).toEqual({ truncated: false, nodes: 4 });
  });

  it("stops after n steps for _recurse: n", async () => {
    const result = await pull.pull(
      uid.B1,
      { ...beatShape, next: { _via: OCCURS_BEFORE, _recurse: 2 } },
      [visible],
    );
    const expected = await pull.pull(
      uid.B1,
      handNested(beatShape, "next", { _via: OCCURS_BEFORE }, 2),
      [visible],
    );

    expect(withoutSummary(result)).toEqual(expected);
    expect(chainOf(result)).toEqual([uid.B1, uid.B2, uid.B3]);
  });

  it("marks a loop where the chain comes back to a thing on it", async () => {
    const result = await pull.pull(
      uid.L1,
      { ...beatShape, next: { _via: OCCURS_BEFORE, _recurse: true } },
      [visible],
    );

    expect(chainOf(result)).toEqual([uid.L1, uid.L2, uid.L3]);
    const third = (result.next as PullEntity).next as PullEntity;
    const back = third.next as PullEntity;
    expect(Number(back._uid)).toBe(uid.L1);
    expect(back._loop).toBe(true);
    expect(back).not.toHaveProperty("kind");
    expect(result._pull).toEqual({ truncated: false, nodes: 3 });
  });

  it("ends the chain at a link in a collection the caller can't see", async () => {
    const result = await pull.pull(
      uid.H1,
      { next: { _via: OCCURS_BEFORE, _recurse: true } },
      [visible],
    );
    expect(chainOf(result)).toEqual([uid.H1, uid.H2]);

    const both = await pull.pull(
      uid.H1,
      { next: { _via: OCCURS_BEFORE, _recurse: true } },
      [visible, hidden],
    );
    expect(chainOf(both)).toEqual([uid.H1, uid.H2, uid.H3]);
  });

  it("walks a part tree from the whole and shows a shared part under both wholes", async () => {
    const spec: PullSpec = {
      parts: {
        ...partsStep,
        ...partsShape,
        sub: { ...partsStep, _recurse: true },
      },
    };
    const result = await pull.pull(uid.bike, spec, [visible]);
    const expected = await pull.pull(
      uid.bike,
      {
        parts: { ...partsStep, ...handNested(partsShape, "sub", partsStep, 3) },
      },
      [visible],
    );

    expect(withoutSummary(result)).toEqual(expected);
    const wheels = result.parts as PullEntity[];
    expect(wheels.map((w) => Number(w._uid)).sort()).toEqual(
      [uid["wheel 1"], uid["wheel 2"]].sort(),
    );
    for (const wheel of wheels) {
      const [kit] = wheel.sub as PullEntity[];
      expect(Number(kit._uid)).toBe(uid.kit);
      expect(kit.name).toMatchObject({ value: `${token} kit` });
      expect((kit.sub as PullEntity[]).map((p) => Number(p._uid))).toEqual([
        uid.spoke,
      ]);
    }
    expect(result._pull).toEqual({ truncated: false, nodes: 4 });
  });
});
