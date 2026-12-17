import { Pool } from "pg";
import Redis from "ioredis";
import { DeleteScope } from "@relica/websocket-contracts";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { DuplicateFactError } from "../duplicates";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
  nonLibraryCollectionsSql,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";
import { Uid } from "@relica/types";

/**
 * #810: a fact with the same relation between the same two things, either
 * way round, is refused by every create path, naming the fact; for a name
 * fact (a thing related to itself) the names count too. A copy the caller
 * can't see doesn't count, and `relate` still answers the existing fact.
 *
 * Real services against the file's clone. The caller sees and writes
 * collection `own`; collection `hidden` is not visible to it.
 */
describe("duplicate facts — E2E (#810)", () => {
  const PHYSICAL_OBJECT = "730044";
  const PART_OF = "1190";
  const SYNONYM = "1981";
  const token = `dup${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let own: Uid;
  let hidden: Uid;
  let scope: DeleteScope;
  let kind: Uid;
  let room: Uid;
  let flat: Uid;
  /** 1190's first inverse phrase, from the clone ("is an assembly of" on Gellish 2020). */
  let inversePhrase: string;

  const name = (label: string) => `${token} ${label}`;

  const partOf = (lh: Uid, rh: Uid, collection = own) => ({
    lh_object_uid: lh,
    rel_type_uid: PART_OF,
    rh_object_uid: rh,
    collection_uid: collection,
  });

  const synonym = (uid: Uid, label: string) => ({
    lh_object_uid: uid,
    lh_object_name: label,
    rel_type_uid: SYNONYM,
    rel_type_name: "is a synonym of",
    rh_object_uid: uid,
    rh_object_name: name("room"),
    collection_uid: own,
  });

  const count = async (lh: Uid, rel: Uid, rh: Uid) =>
    Number(
      (
        await pgPool.query(
          `SELECT count(*) FROM facts WHERE rel_type_uid = $2
             AND ((lh_object_uid = $1 AND rh_object_uid = $3)
               OR (lh_object_uid = $3 AND rh_object_uid = $1))`,
          [lh, rel, rh],
        )
      ).rows[0].count,
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    inversePhrase = (
      await pgPool.query(
        `SELECT lh_object_name FROM facts
          WHERE rel_type_uid = '1986' AND lh_object_uid = $1 AND rh_object_uid = $1
          ORDER BY length(fact_uid), fact_uid LIMIT 1`,
        [PART_OF],
      )
    ).rows[0].lh_object_name;
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    factService = services.factService;

    const collections = await pgPool.query(nonLibraryCollectionsSql(2));
    [own, hidden] = collections.rows.map((row) => row.collection_uid as Uid);
    scope = {
      visibleCollections: [own],
      writableCollections: [own],
      isAdmin: false,
    };

    kind = (
      await mintKind(factService, {
        name: name("space"),
        parentUid: PHYSICAL_OBJECT,
        collectionUid: own,
      })
    ).uid;
    room = (
      await mintIndividual(factService, {
        name: name("room"),
        kindUid: kind,
        collectionUid: own,
      })
    ).uid;
    flat = (
      await mintIndividual(factService, {
        name: name("flat"),
        kindUid: kind,
        collectionUid: own,
      })
    ).uid;
    await insertFacts(factService, [partOf(room, flat)]);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("refuses the same fact again, naming it, and writes nothing", async () => {
    await expect(
      factService.submitBinaryFacts([partOf(room, flat)], scope),
    ).rejects.toThrow(
      new RegExp(
        `^Not written: ${name("room")} .+ ${name("flat")} already exists \\(fact \\d+\\)\\.$`,
      ),
    );
    expect(await count(room, PART_OF, flat)).toBe(1);
  });

  it("refuses it read the other way round (the inverse phrase, sides swapped)", async () => {
    await expect(
      factService.submitBinaryFact(
        { ...partOf(flat, room), rel_type_name: inversePhrase },
        scope,
      ),
    ).rejects.toBeInstanceOf(DuplicateFactError);
    expect(await count(room, PART_OF, flat)).toBe(1);
  });

  it("writes the opposite fact: the same phrase the other way round", async () => {
    // "flat is a part of room" says something else (here, a cycle); the
    // duplicate rule leaves it to Submit's other checks.
    const kindA = await mintKind(factService, {
      name: name("kind A"),
      parentUid: PHYSICAL_OBJECT,
      collectionUid: own,
    });
    const kindB = await mintKind(factService, {
      name: name("kind B"),
      parentUid: kindA.uid,
      collectionUid: own,
    });
    await expect(
      factService.submitBinaryFacts(
        [
          {
            lh_object_uid: kindA.uid,
            rel_type_uid: "1146",
            rh_object_uid: kindB.uid,
            collection_uid: own,
          },
        ],
        scope,
      ),
    ).resolves.toBeDefined();
    expect(await count(kindA.uid, "1146", kindB.uid)).toBe(2);
  });

  it("refuses a batch that gives one fact twice, writing none of it", async () => {
    const other = (
      await mintIndividual(factService, {
        name: name("hall"),
        kindUid: kind,
        collectionUid: own,
      })
    ).uid;
    await expect(
      factService.submitBinaryFacts(
        [partOf(other, flat), partOf(other, flat)],
        scope,
      ),
    ).rejects.toThrow(/is given twice \(also fact 1 of this batch\)/);
    expect(await count(other, PART_OF, flat)).toBe(0);
  });

  it("allows two different synonyms of one thing, not the same one twice", async () => {
    await factService.submitBinaryFacts(
      [synonym(room, name("den")), synonym(room, name("lounge"))],
      scope,
    );
    expect(await count(room, SYNONYM, room)).toBe(2);

    await expect(
      factService.submitBinaryFacts([synonym(room, name("den"))], scope),
    ).rejects.toThrow(/already exists/);
    expect(await count(room, SYNONYM, room)).toBe(2);
  });

  it("doesn't count a copy the caller can't see", async () => {
    const hall = (
      await mintIndividual(factService, {
        name: name("annex"),
        kindUid: kind,
        collectionUid: own,
      })
    ).uid;
    await insertFacts(factService, [partOf(hall, flat, hidden)]);

    await expect(
      factService.submitBinaryFacts([partOf(hall, flat)], scope),
    ).resolves.toBeDefined();
    expect(await count(hall, PART_OF, flat)).toBe(2);
  });

  it("checkBatch reports what submit would refuse", async () => {
    const result = await factService.checkBatch(
      [{ ...partOf(flat, room), rel_type_name: inversePhrase }],
      [own],
      [own],
    );
    expect(result.valid).toBe(false);
    expect(result.validationErrors).toEqual([
      expect.objectContaining({
        index: 0,
        field: "general",
        message: expect.stringMatching(/already exists \(fact \d+\)$/),
      }),
    ]);
  });

  it("relate still answers the existing fact, the same way round", async () => {
    const before = await count(room, PART_OF, flat);
    const related = await factService.relateByTriple(
      room,
      PART_OF,
      flat,
      { collection_uid: own },
      scope,
    );
    expect(related.lh_object_uid).toBe(room);
    expect(await count(room, PART_OF, flat)).toBe(before);
  });
});
