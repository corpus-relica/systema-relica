import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { FactService } from "../../fact/fact.service";
import { EntityService } from "../../entity/entity.service";
import { CacheService } from "../../cache/cache.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { UIDService } from "../../uid/uid.service";
import { coneOf, NAME_FAMILY_UID } from "../../search/never-fuzzy";
import { EntityRetrievalService } from "../entity-retrieval.service";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintKind,
  nonLibraryCollectionsSql,
} from "../../../test/e2e/harness";
import { Uid } from "@relica/types";

/**
 * #1450: a rename keeps a thing's own naming facts, against the file's clone.
 * A naming fact (1980 and its subtypes) relates a thing to itself and holds
 * an ALIAS on the left, except the library's symbols, "megaohm is symbolised
 * by Mohm" (5523), which hold the name on the left and the symbol on the
 * right. The alias must survive a rename; the thing's own name follows it.
 */
describe("entity rename keeps naming facts — E2E (#1450)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let entityRetrieval: EntityRetrievalService;
  let home: Uid;

  const PHYSICAL_OBJECT_UID = "730044";
  const SYMBOL_UID = "5523";

  const uniqueName = (prefix: string) =>
    `${prefix}_naming_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  /** A fresh kind, so no two cases share a row (no duplicate refusal, #810). */
  const freshKind = async () => {
    const name = uniqueName("Kind");
    const kind = await mintKind(factService, {
      name,
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid: home,
    });
    return { ...kind, name };
  };

  /** One self-referential naming fact on `uid`, as stored. */
  const nameFact = async (
    uid: Uid,
    relTypeUid: Uid,
    phrase: string,
    lhName: string,
    rhName: string,
  ) => {
    const [row] = await insertFacts(factService, [
      {
        lh_object_uid: uid,
        lh_object_name: lhName,
        rel_type_uid: relTypeUid,
        rel_type_name: phrase,
        rh_object_uid: uid,
        rh_object_name: rhName,
        collection_uid: home,
      },
    ]);
    return row.fact_uid;
  };

  const row = async (factUid: Uid) =>
    (
      await pgPool.query(
        `SELECT lh_object_name, rel_type_name, rh_object_name
           FROM facts WHERE fact_uid = $1`,
        [factUid],
      )
    ).rows[0];

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();

    const collRows = await pgPool.query(nonLibraryCollectionsSql(1));
    home = collRows.rows[0].collection_uid;

    graphService = new GraphServicePg(new ConfigService());
    const linearization = new LinearizationService(graphService, null as any);
    cacheService = new CacheService(redis, linearization);
    const gellishBaseService = new GellishBaseService(
      graphService,
      cacheService,
    );
    (linearization as any).gellishBaseService = gellishBaseService;
    const uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    const entityService = new EntityService(
      graphService,
      cacheService,
      gellishBaseService,
    );
    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      entityService,
      uidService,
      { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
      { executeQuery: jest.fn() } as any,
    );
    entityRetrieval = new EntityRetrievalService(
      cacheService,
      graphService,
      factService,
    );
  });

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  /**
   * Every naming relation with self rows on dev, with the phrase its facts
   * use (Clarity2 NAME_RELATIONS for those Add Name writes). `nameOnLeft`:
   * the library's symbol reading, where the alias (the symbol) is on the
   * right.
   */
  const CASES: Array<{
    label: string;
    rel: Uid;
    phrase: string;
    nameOnLeft?: boolean;
  }> = [
    { label: "1981 synonym", rel: "1981", phrase: "is a synonym of" },
    {
      label: "1982 abbreviation",
      rel: "1982",
      phrase: "is an abbreviation of",
    },
    { label: "1983 code", rel: "1983", phrase: "is a code for" },
    { label: "1984 noun form", rel: "1984", phrase: "is a noun form of" },
    { label: "1985 active form", rel: "1985", phrase: "is an active form of" },
    { label: "6066 base phrase", rel: "6066", phrase: "is a base phrase for" },
    {
      label: "1986 inverse phrase",
      rel: "1986",
      phrase: "is an inverse phrase for",
    },
    { label: "5522 sameness of a term", rel: "5522", phrase: "is the same as" },
    {
      label: "5523 is symbolised by",
      rel: SYMBOL_UID,
      phrase: "is symbolised by",
      nameOnLeft: true,
    },
    {
      label: "5523 is a symbol for",
      rel: SYMBOL_UID,
      phrase: "is a symbol for",
    },
  ];

  it.each(CASES)(
    "renames the thing and keeps the alias: $label",
    async ({ rel, phrase, nameOnLeft }) => {
      const kind = await freshKind();
      const alias = uniqueName("Alias");
      const factUid = nameOnLeft
        ? await nameFact(kind.uid, rel, phrase, kind.name, alias)
        : await nameFact(kind.uid, rel, phrase, alias, kind.name);
      // The case tests the reading it names only if the phrase was kept.
      expect((await row(factUid)).rel_type_name).toBe(phrase);

      const newName = uniqueName("Renamed");
      const result = await entityRetrieval.renameEntity(
        kind.uid,
        newName,
        null,
      );
      expect(result.success).toBe(true);

      expect(await row(factUid)).toEqual({
        lh_object_name: nameOnLeft ? newName : alias,
        rel_type_name: phrase,
        rh_object_name: nameOnLeft ? alias : newName,
      });
      // The rename still reaches the thing's definition.
      expect((await row(kind.factUid)).lh_object_name).toBe(newName);
    },
    20000,
  );

  it("keeps the alias on every relation in the 1980 cone", async () => {
    const family = await coneOf(cacheService, NAME_FAMILY_UID);
    expect(family).toEqual(
      expect.arrayContaining([
        "1980",
        "1981",
        "1982",
        "1983",
        "1986",
        SYMBOL_UID,
      ]),
    );

    for (const rel of family.filter((uid) => uid !== SYMBOL_UID)) {
      const kind = await freshKind();
      const alias = uniqueName(`Alias${rel}`);
      // No phrase sent: Archivist names the relation itself (#1109).
      const factUid = await nameFact(kind.uid, rel, "", alias, kind.name);

      const newName = uniqueName("Renamed");
      const result = await entityRetrieval.renameEntity(
        kind.uid,
        newName,
        null,
      );
      expect(result.success).toBe(true);

      const stored = await row(factUid);
      expect({
        rel,
        lh: stored.lh_object_name,
        rh: stored.rh_object_name,
      }).toEqual({ rel, lh: alias, rh: newName });
    }
  }, 120000);
});
