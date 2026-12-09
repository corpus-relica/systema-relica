import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";

import { GraphServicePg } from "../../graph/graph.service.pg";
import { LinearizationService } from "../../linearization/linearization.service";
import { CacheService } from "../../cache/cache.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { UIDService } from "../../uid/uid.service";
import { EntityService } from "../../entity/entity.service";
import { FactService } from "../../fact/fact.service";
import { EntityRetrievalService } from "../../entity-retrieval/entity-retrieval.service";
import { ValidationService } from "../../validation/validation.service";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";
import { TestMethodRegistry } from "../../method-runtime/__tests__/test-method-registry";
import { MethodRuntimeService } from "../../method-runtime/method-runtime.service";
import { MethodDefinition } from "../../method-runtime/method-runtime.types";
import { MethodInterpreterService } from "../../method-runtime/dsl/method-interpreter.service";
import { TypeDetectorService } from "../../method-runtime/resolution/type-detector";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { EmbeddingBackfillService } from "../embedding-backfill.service";
import { EmbeddingRefreshService } from "../embedding-refresh.service";
import { EMBEDDING_DIMENSIONS, storeEmbeddings } from "../embed-sync";
import type { EmbedResult } from "../embedding-client.service";
import { hashEmbedText } from "../embed-text";
import { Uid } from "@relica/types";

const MODEL = "test/fake-embedder@1536";

/** NOUS stand-in: one zero vector per text, recording each call. */
class FakeEmbedder {
  calls: string[][] = [];

  async embed(texts: string[]): Promise<EmbedResult> {
    this.calls.push(texts);
    return {
      ok: true,
      vectors: texts.map(() => new Array(EMBEDDING_DIMENSIONS).fill(0)),
      model: MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      truncated: [],
    };
  }

  get texts(): string[] {
    return this.calls.flat().filter((text) => text !== "preflight");
  }
}

/**
 * #964: embeddings follow the writes, whoever writes, on the file's clone
 * with real services and buses and NOUS faked. Fixtures use invented words.
 */
describe("embeddings refresh on writes — E2E (#964)", () => {
  const PHYSICAL_OBJECT_UID = "730044";
  const NUMBER_UID = "910132";
  const PERIOD_UID = "2064";
  /** A collection only these fixtures use, and no one's public. */
  const PRIVATE = "1999096401";

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let gellishBaseService: GellishBaseService;
  let entityService: EntityService;
  let factService: FactService;
  let entityRetrieval: EntityRetrievalService;
  let backfill: EmbeddingBackfillService;
  let refresh: EmbeddingRefreshService;
  let runtime: MethodRuntimeService;
  let registry: TestMethodRegistry;
  let embedder: FakeEmbedder;
  let publicCollection: Uid;
  let publicGroup: Uid;

  const rowOf = async (thing: Uid) =>
    (
      await pgPool.query(
        "SELECT source_text_hash, model_id FROM entity_embeddings WHERE uid = $1",
        [thing],
      )
    ).rows[0];

  const hashOf = async (thing: Uid) =>
    (await rowOf(thing))?.source_text_hash ?? null;

  /** Waits for the refresh to finish what the writes so far asked for. */
  const settled = async () => {
    await refresh.idle();
    await backfill.finished();
  };

  const kind = (name: string, over: Record<string, unknown> = {}) =>
    mintKind(factService, {
      name,
      parentUid: PHYSICAL_OBJECT_UID,
      parentName: "physical object",
      collectionUid: publicCollection,
      ...over,
    });

  const nameFact = (
    thing: Uid,
    alias: string,
    name: string,
    collectionUid: Uid,
  ) => ({
    lh_object_uid: thing,
    lh_object_name: alias,
    rel_type_uid: "1981",
    rel_type_name: "is a synonym of",
    rh_object_uid: thing,
    rh_object_name: name,
    collection_uid: collectionUid,
  });

  const define = (name: string, definition: string) =>
    registry.register({
      name,
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition,
    } as MethodDefinition);

  const invoke = (name: string, params: Record<string, unknown>) =>
    runtime.invoke(
      PHYSICAL_OBJECT_UID,
      name,
      params,
      [publicCollection],
      publicCollection,
      publicCollection,
      true,
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();

    graphService = new GraphServicePg(new ConfigService());
    const linearization = new LinearizationService(graphService, null as any);
    const cacheService = new CacheService(redis, linearization);
    const thingChanges = new ThingChangeBus();
    const deletions = new DeletionEventBus();
    gellishBaseService = new GellishBaseService(graphService, cacheService);
    (linearization as any).gellishBaseService = gellishBaseService;
    const uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    entityService = new EntityService(
      graphService,
      cacheService,
      gellishBaseService,
      deletions,
    );
    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      entityService,
      uidService,
      null as any,
      { executeQuery: async () => undefined } as any,
      deletions,
      thingChanges,
    );
    entityRetrieval = new EntityRetrievalService(
      cacheService,
      graphService,
      factService,
      deletions,
      thingChanges,
    );
    (factService as any).validationService = new ValidationService(
      entityRetrieval,
      gellishBaseService,
    );

    embedder = new FakeEmbedder();
    backfill = new EmbeddingBackfillService(
      graphService,
      cacheService,
      entityRetrieval,
      embedder as any,
    );
    refresh = new EmbeddingRefreshService(
      graphService,
      cacheService,
      entityRetrieval,
      embedder as any,
      thingChanges,
      deletions,
      backfill,
    );
    refresh.enabled = true;
    refresh.debounceMs = 20;
    refresh.onModuleInit();

    registry = new TestMethodRegistry();
    runtime = new MethodRuntimeService(
      registry as any,
      new MethodInterpreterService({ execute: jest.fn() } as any),
      factService,
      gellishBaseService,
      cacheService,
      entityService,
      graphService,
      { resolve: async (raw: any) => ({ type: "passthrough", raw }) } as any,
      new TypeDetectorService(graphService, cacheService),
    );
    define(
      "fx_refresh_mint",
      `let $kindRef = $entityUid.$entityName
let $thing = new($name)
let $classification = $thing > 1225 > $kindRef
return:
  thing: $thing
  classification: $classification`,
    );
    define("fx_refresh_deprecate", "deprecate: $factUid");

    // A public collection outside the library: methods can't write the
    // library (#1340).
    publicCollection = (await entityRetrieval.getPublicCollectionUids())
      .map(Number)
      .find((uid) => uid >= 1_000_000_000)!;
    publicGroup = Number(
      (
        await pgPool.query(
          `SELECT lh_object_uid FROM facts
           WHERE lh_object_name = 'public fact collections'
             AND rel_type_uid = '1225' AND rh_object_uid = '1330' LIMIT 1`,
        )
      ).rows[0].lh_object_uid,
    );
  }, 60000);

  beforeEach(async () => {
    await settled();
    embedder.calls = [];
  });

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    refresh?.onModuleDestroy();
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("embeds a new kind once it is written", async () => {
    const { uid } = await kind("glimmerstone", {
      full_definition: "is a physical object that glows",
    });
    await settled();

    expect(await rowOf(uid)).toEqual({
      source_text_hash: hashEmbedText(
        "glimmerstone: is a physical object that glows",
      ),
      model_id: MODEL,
    });
  });

  it("re-embeds for a public synonym, never for a private one", async () => {
    const { uid } = await kind("brindlewort");
    await settled();
    embedder.calls = [];

    await insertFacts(factService, [
      nameFact(uid, "secret wort", "brindlewort", PRIVATE),
    ]);
    await settled();
    expect(embedder.texts).toEqual([]);

    await insertFacts(factService, [
      nameFact(uid, "speckleweed", "brindlewort", publicCollection),
    ]);
    await settled();
    expect(await hashOf(uid)).toBe(
      hashEmbedText("brindlewort (speckleweed): is a physical object"),
    );
  });

  it("re-embeds after each definition edit", async () => {
    const { uid, factUid } = await kind("quorrel", {
      full_definition: "is a physical object",
    });
    await settled();

    await factService.upsertFact(
      factUid,
      { full_definition: "is a physical object that purrs" },
      null,
    );
    await settled();
    expect(await hashOf(uid)).toBe(
      hashEmbedText("quorrel: is a physical object that purrs"),
    );

    await factService.upsertFact(
      factUid,
      { full_definition: "is a physical object that hisses" },
      null,
    );
    await settled();
    expect(await hashOf(uid)).toBe(
      hashEmbedText("quorrel: is a physical object that hisses"),
    );
  });

  it("on a rename, re-embeds the entity and the things that say its name", async () => {
    const parent = await kind("snorkwidget");
    const plain = await kind("tiny snorkwidget", {
      parentUid: parent.uid,
      parentName: "snorkwidget",
    });
    const defined = await kind("grand snorkwidget", {
      parentUid: parent.uid,
      parentName: "snorkwidget",
      full_definition: "is a large widget",
    });
    await settled();
    embedder.calls = [];

    const renamed = await entityRetrieval.renameEntity(
      parent.uid,
      "snorkgadget",
      null,
    );
    expect(renamed.success).toBe(true);
    await settled();

    expect(embedder.texts.sort()).toEqual([
      "snorkgadget: is a physical object",
      "tiny snorkwidget: is a snorkgadget",
    ]);
    expect(await hashOf(defined.uid)).toBe(
      hashEmbedText("grand snorkwidget: is a large widget"),
    );
    expect(await hashOf(plain.uid)).toBe(
      hashEmbedText("tiny snorkwidget: is a snorkgadget"),
    );
  });

  it("removes the row when the last defining fact is deleted", async () => {
    const { uid, factUid } = await kind("vanishite");
    await settled();
    expect(await rowOf(uid)).toBeDefined();

    await factService.deleteFact(factUid, null);
    await settled();

    expect(await rowOf(uid)).toBeUndefined();
  });

  it("removes a deleted entity's row and re-words the things it defined", async () => {
    const parent = await kind("plonkbox");
    const child = await kind("small plonkbox", {
      parentUid: parent.uid,
      parentName: "plonkbox",
    });
    await insertFacts(factService, [
      {
        lh_object_uid: child.uid,
        lh_object_name: "small plonkbox",
        rel_type_uid: "1146",
        rel_type_name: "is a specialization of",
        rh_object_uid: PHYSICAL_OBJECT_UID,
        rh_object_name: "physical object",
        collection_uid: publicCollection,
      },
    ]);
    await settled();
    expect(await hashOf(child.uid)).toBe(
      hashEmbedText("small plonkbox: is a plonkbox, physical object"),
    );

    await entityService.deleteEntity(parent.uid, null);
    await settled();

    expect(await rowOf(parent.uid)).toBeUndefined();
    expect(await hashOf(child.uid)).toBe(
      hashEmbedText("small plonkbox: is a physical object"),
    );
  });

  it("follows a method's writes and deprecate:, and ignores a dry run", async () => {
    const minted: any = await invoke("fx_refresh_mint", {
      name: "Wibble's gizmo",
    });
    const thing = minted.raw.returnMap.thing;
    await settled();
    expect(await hashOf(thing)).toBe(
      hashEmbedText("Wibble's gizmo: is a physical object"),
    );

    await invoke("fx_refresh_deprecate", {
      factUid: Number(minted.raw.returnMap.classification),
    });
    await settled();
    expect(await rowOf(thing)).toBeUndefined();

    embedder.calls = [];
    await runtime.dryRunInvoke(
      PHYSICAL_OBJECT_UID,
      "fx_refresh_mint",
      { name: "Wobble's gizmo" },
      [publicCollection],
      publicCollection,
      publicCollection,
      undefined,
      true,
    );
    await settled();
    expect(embedder.calls).toEqual([]);
  });

  it("never embeds numbers or periods", async () => {
    const counts = await kind("zorble count", {
      parentUid: NUMBER_UID,
      parentName: "number",
    });
    const value = await mintKind(factService, {
      name: "42.5",
      parentUid: counts.uid,
      parentName: "zorble count",
      relTypeUid: "1726",
      relTypeName: "is a qualification of",
      collectionUid: publicCollection,
    });
    const period = await mintIndividual(factService, {
      name: "zorble period",
      kindUid: PERIOD_UID,
      collectionUid: publicCollection,
    });
    await settled();

    expect(await rowOf(counts.uid)).toBeDefined();
    expect(await rowOf(value.uid)).toBeUndefined();
    expect(await rowOf(period.uid)).toBeUndefined();
  });

  it("collects a burst of writes into few embed calls", async () => {
    // Writes slower than the debounce would drain in between: hold it.
    refresh.debounceMs = 60_000;
    // 99 new kinds (temp UIDs 1–99), then a synonym for each
    const kinds = await insertFacts(
      factService,
      Array.from({ length: 99 }, (_, i) => ({
        lh_object_uid: i + 1,
        lh_object_name: `burstling ${i}`,
        rel_type_uid: "1146",
        rel_type_name: "is a specialization of",
        rh_object_uid: PHYSICAL_OBJECT_UID,
        rh_object_name: "physical object",
        collection_uid: publicCollection,
      })),
    );
    for (const row of kinds) {
      await insertFacts(factService, [
        nameFact(
          row.lh_object_uid,
          `${row.lh_object_name}er`,
          row.lh_object_name,
          publicCollection,
        ),
      ]);
    }
    await settled();

    refresh.debounceMs = 20;

    // each thing embedded once, with its synonym, in one call
    expect(embedder.texts).toHaveLength(99);
    expect(embedder.texts[0]).toMatch(/^burstling \d+ \(burstling \d+er\)/);
    expect(embedder.calls).toHaveLength(1);
  });

  it("never lets a stale write replace a newer row", async () => {
    const { uid } = await kind("clatterbug");
    await settled();
    const read = {
      uid,
      text: "old text",
      hash: "older",
      storedHash: "older",
      storedModel: MODEL,
    };

    const written = await storeEmbeddings(
      graphService,
      [read],
      [new Array(EMBEDDING_DIMENSIONS).fill(0)],
      MODEL,
      { ifUnchanged: true },
    );

    expect(written).toEqual([]);
    expect(await hashOf(uid)).toBe(
      hashEmbedText("clatterbug: is a physical object"),
    );
  });

  it("re-reads a collection when it joins the public ones", async () => {
    const collection = await mintIndividual(factService, {
      name: "murkle collection",
      kindUid: "970178",
      kindName: "collection of facts",
      collectionUid: publicCollection,
    });
    const { uid } = await kind("murkle");
    await insertFacts(factService, [
      nameFact(uid, "hidden murkle", "murkle", collection.uid),
    ]);
    await settled();
    expect(await hashOf(uid)).toBe(
      hashEmbedText("murkle: is a physical object"),
    );

    await insertFacts(factService, [
      {
        lh_object_uid: collection.uid,
        lh_object_name: "murkle collection",
        rel_type_uid: "1227",
        rel_type_name: "is classified as a member of",
        rh_object_uid: publicGroup,
        rh_object_name: "public fact collections",
        collection_uid: publicCollection,
      },
    ]);
    await settled();

    expect(backfill.status().scope).toEqual({
      kind: "collection",
      collectionUid: collection.uid,
      force: false,
    });
    expect(await hashOf(uid)).toBe(
      hashEmbedText("murkle (hidden murkle): is a physical object"),
    );
  });
});
