import {
  EmbeddingRefreshService,
  MAX_PENDING,
} from "../embedding-refresh.service";
import { EMBEDDING_DIMENSIONS } from "../embed-sync";
import type { EmbedResult } from "../embedding-client.service";
import { hashEmbedText } from "../embed-text";
import { ThingChangeBus } from "../../events/thing-change-bus.service";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { runInScope } from "../../graph/transaction-scope";
import {
  embeddableThingsQuery,
  embedTextPartsQuery,
} from "../../graph/queries.pg";
import { Uid } from "@relica/types";

const MODEL = "openai/text-embedding-3-large@1536";
const PUBLIC_GROUP = "1000000500";

type Thing = {
  name: string | null;
  names: string[];
  definition: string | null;
  parents: string[];
  /** false: a date, a number value … (embeddableThingsQuery leaves it out) */
  embeddable?: boolean;
};

const thing = (name: string, over: Partial<Thing> = {}): Thing => ({
  name,
  names: [],
  definition: null,
  parents: ["kind"],
  ...over,
});

/** The facts' things and the embedding rows, as the refresh's queries see them. */
class FakeGraph {
  rows = new Map<Uid, { hash: string; model: string }>();
  children = new Map<Uid, Uid[]>();
  reads: Uid[][] = [];
  /** Every thing the refresh looked at. */
  asked: Uid[] = [];

  constructor(public things: Map<Uid, Thing>) {}

  async execQuery(sql: string, params: any[]): Promise<any[]> {
    if (sql === embeddableThingsQuery) {
      const [, , uids] = params;
      this.asked.push(...uids);
      return uids
        .filter((uid: Uid) => {
          const t = this.things.get(uid);
          return t && t.embeddable !== false;
        })
        .map((uid: Uid) => ({ uid }));
    }
    if (sql === embedTextPartsQuery) {
      this.reads.push(params[0]);
      return params[0]
        .filter((uid: Uid) => this.things.has(uid))
        .map((uid: Uid) => ({ uid, ...this.things.get(uid) }));
    }
    if (sql.includes("SELECT uid, source_text_hash")) {
      return params[0]
        .filter((uid: Uid) => this.rows.has(uid))
        .map((uid: Uid) => ({
          uid,
          source_text_hash: this.rows.get(uid)!.hash,
          model_id: this.rows.get(uid)!.model,
        }));
    }
    if (sql.includes("INSERT INTO entity_embeddings")) {
      const [uids, , hashes, model] = params;
      uids.forEach((uid: Uid, i: number) =>
        this.rows.set(uid, { hash: hashes[i], model }),
      );
      return uids.map((uid: Uid) => ({ uid }));
    }
    if (sql.includes("DELETE FROM entity_embeddings")) {
      const removed = params[0].filter((uid: Uid) => this.rows.has(uid));
      removed.forEach((uid: Uid) => this.rows.delete(uid));
      return removed.map((uid: Uid) => ({ uid }));
    }
    if (sql.includes("SELECT DISTINCT lh_object_uid AS uid FROM facts")) {
      return (this.children.get(params[0]) ?? []).map((uid) => ({
        uid,
      }));
    }
    if (sql.includes("public fact collections")) {
      return [{ uid: PUBLIC_GROUP }];
    }
    throw new Error(`unexpected query: ${sql.slice(0, 60)}`);
  }
}

class FakeClient {
  calls: string[][] = [];
  script: EmbedResult[] = [];
  dimensions = EMBEDDING_DIMENSIONS;

  async embed(texts: string[]): Promise<EmbedResult> {
    this.calls.push(texts);
    const next = this.script.shift();
    if (next) return next;
    return {
      ok: true,
      vectors: texts.map(() => new Array(this.dimensions).fill(0)),
      model: MODEL,
      dimensions: this.dimensions,
      truncated: [],
    };
  }
}

function setup(things: Map<Uid, Thing> = new Map()) {
  const graph = new FakeGraph(things);
  const client = new FakeClient();
  const changes = new ThingChangeBus();
  const deletions = new DeletionEventBus();
  const backfill = { queue: jest.fn() };
  const refresh = new EmbeddingRefreshService(
    graph as any,
    { allDescendantsOf: async () => [] } as any,
    { getPublicCollectionUids: async () => ["1"] } as any,
    client as any,
    changes,
    deletions,
    backfill as any,
  );
  refresh.enabled = true;
  refresh.onModuleInit();
  return { graph, client, changes, deletions, backfill, refresh };
}

const fact = (lh: Uid, rel: Uid, rh: Uid) => ({
  lh_object_uid: lh,
  rel_type_uid: rel,
  rh_object_uid: rh,
});

describe("EmbeddingRefreshService (#964)", () => {
  it("embeds a thing once its defining fact is written", async () => {
    const { graph, client, changes, refresh } = setup(
      new Map([["10", thing("car", { definition: "is a vehicle" })]]),
    );

    changes.factsCreated([fact("10", "1146", "20")]);
    await refresh.idle();

    expect(client.calls).toEqual([["car: is a vehicle"]]);
    expect(graph.rows.get("10")).toEqual({
      hash: hashEmbedText("car: is a vehicle"),
      model: MODEL,
    });
  });

  it("returns at once and embeds nothing until the debounce ends", async () => {
    const { client, changes, refresh } = setup(new Map([["10", thing("car")]]));
    refresh.debounceMs = 60_000;

    changes.factsCreated([fact("10", "1146", "20")]);
    await new Promise((resolve) => setImmediate(resolve));

    expect(client.calls).toEqual([]);
    await refresh.idle();
    expect(client.calls).toHaveLength(1);
  });

  it("collects a burst into few NOUS calls, each thing once", async () => {
    const things = new Map(
      Array.from({ length: 300 }, (_, i) => [
        String(1000 + i),
        thing(`thing ${i}`),
      ]),
    );
    const { client, changes, refresh } = setup(things);

    for (const uid of things.keys()) {
      changes.factsCreated([fact(uid, "1146", "20"), fact(uid, "1981", uid)]);
    }
    await refresh.idle();

    expect(client.calls.map((c) => c.length)).toEqual([256, 44]);
  });

  it("skips things whose text didn't change", async () => {
    const { graph, client, changes, refresh } = setup(
      new Map([["10", thing("car")]]),
    );
    graph.rows.set("10", {
      hash: hashEmbedText("car: is a kind"),
      model: MODEL,
    });

    changes.factsCreated([fact("10", "1981", "10")]);
    await refresh.idle();

    expect(client.calls).toEqual([]);
  });

  it("ignores facts that shape no text", async () => {
    const { graph, changes, refresh } = setup(new Map([["10", thing("car")]]));

    changes.factsCreated([fact("10", "1190", "20"), fact("10", "1727", "30")]);
    await refresh.idle();

    expect(graph.reads).toEqual([]);
  });

  it("re-embeds both sides of an edit that moved a fact", async () => {
    const { graph, changes, refresh } = setup(
      new Map([
        ["10", thing("car")],
        ["11", thing("bus")],
      ]),
    );

    changes.factChanged(fact("10", "1146", "20"), fact("11", "1146", "20"));
    await refresh.idle();

    expect([...graph.rows.keys()].sort()).toEqual(["10", "11"]);
  });

  it("on a rename, re-reads the things the entity defines too", async () => {
    const { graph, client, changes, refresh } = setup(
      new Map([
        ["20", thing("money unit")],
        ["21", thing("dollar", { parents: ["money unit"] })],
        ["22", thing("euro", { definition: "is the EU's currency" })],
      ]),
    );
    graph.children.set("20", ["21", "22"]);
    graph.rows.set("22", {
      hash: hashEmbedText("euro: is the EU's currency"),
      model: MODEL,
    });

    changes.entityRenamed("20", "money unit", []);
    await refresh.idle();

    expect(client.calls.flat().sort()).toEqual([
      "dollar: is a money unit",
      "money unit: is a kind",
    ]);
  });

  it("re-embeds a collection that was renamed or redescribed (#1377)", async () => {
    const { graph, changes, refresh } = setup(
      new Map([["30", thing("Field notes")]]),
    );

    changes.collectionUpdated("30", "Field notes", [
      fact("30", "1225", "970178"),
    ]);
    await refresh.idle();

    expect([...graph.rows.keys()]).toEqual(["30"]);
  });

  it("re-embeds what facts announced after direct SQL now read (#951)", async () => {
    const { graph, client, changes, refresh } = setup(
      new Map([
        ["10", thing("car", { definition: "is a vehicle that rolls" })],
      ]),
    );

    changes.factsResynced([fact("10", "1146", "20")], ["2"]);
    await refresh.idle();

    expect(client.calls).toEqual([["car: is a vehicle that rolls"]]);
    expect([...graph.rows.keys()]).toEqual(["10"]);
  });

  it("removes the row of a thing that lost its last defining fact", async () => {
    const { graph, deletions, refresh } = setup(new Map());
    graph.rows.set("10", { hash: "old", model: MODEL });

    deletions.factsDeleted([{ fact_uid: "1", ...fact("10", "1146", "20") }]);
    await refresh.idle();

    expect(graph.rows.has("10")).toBe(false);
  });

  it("removes a deleted entity's row and re-reads the things it defined", async () => {
    const { graph, deletions, refresh } = setup(
      new Map([["21", thing("dollar")]]),
    );
    graph.rows.set("20", { hash: "old", model: MODEL });

    deletions.entitiesDeleted(
      ["20"],
      [{ fact_uid: "1", ...fact("21", "1146", "20") }],
    );
    await refresh.idle();

    expect(graph.rows.has("20")).toBe(false);
    expect(graph.rows.has("21")).toBe(true);
  });

  it("removes the row of a thing no longer embeddable", async () => {
    const { graph, changes, refresh } = setup(
      new Map([["10", thing("12.5", { embeddable: false })]]),
    );
    graph.rows.set("10", { hash: "old", model: MODEL });

    changes.factsCreated([fact("10", "1726", "910132")]);
    await refresh.idle();

    expect(graph.rows.has("10")).toBe(false);
  });

  it.each([
    ["unavailable", { ok: false, reason: "unavailable", message: "down" }],
    [
      "not configured",
      { ok: false, reason: "not_configured", message: "no key" },
    ],
  ])(
    "leaves rows stale when NOUS is %s, without throwing",
    async (_, answer) => {
      const { graph, client, changes, refresh } = setup(
        new Map([["10", thing("car")]]),
      );
      client.script = [answer as EmbedResult];

      changes.factsCreated([fact("10", "1146", "20")]);
      await refresh.idle();

      expect(graph.rows.size).toBe(0);
      expect(await refresh.sync(["10"])).toMatchObject({ embedded: 1 });
    },
  );

  it("writes nothing when NOUS answers with another size", async () => {
    const { graph, client, refresh } = setup(new Map([["10", thing("car")]]));
    client.dimensions = 3072;

    expect(await refresh.sync(["10"])).toMatchObject({
      failed: 1,
      embedded: 0,
    });
    expect(graph.rows.size).toBe(0);
  });

  it("does nothing for a dry run", async () => {
    const { graph, client, refresh } = setup(new Map([["10", thing("car")]]));

    await runInScope({ query: jest.fn() } as any, async () => {
      refresh.enqueue(["10"]);
    }).result;
    await refresh.idle();

    expect(client.calls).toEqual([]);
    expect(graph.reads).toEqual([]);
  });

  it("does nothing when switched off", async () => {
    const { graph, changes, refresh } = setup(new Map([["10", thing("car")]]));
    refresh.enabled = false;

    changes.factsCreated([fact("10", "1146", "20")]);
    await refresh.idle();

    expect(graph.reads).toEqual([]);
  });

  it(`keeps at most ${MAX_PENDING} things waiting`, async () => {
    const { graph, refresh } = setup();
    refresh.debounceMs = 60_000;

    refresh.enqueue(
      Array.from({ length: MAX_PENDING + 10 }, (_, i) => String(i + 1)),
    );
    await refresh.idle();

    expect(graph.asked).toHaveLength(MAX_PENDING);
  });

  it("queues a collection backfill when a collection joins or leaves the public ones", async () => {
    const { changes, deletions, backfill, refresh } = setup();

    changes.factsCreated([
      fact("5", "1227", PUBLIC_GROUP),
      fact("6", "1227", "999"),
    ]);
    deletions.factsDeleted([
      { fact_uid: "1", ...fact("7", "1227", PUBLIC_GROUP) },
    ]);
    changes.factChanged(
      fact("8", "1227", PUBLIC_GROUP),
      fact("8", "1227", "999"),
    );
    changes.factsResynced([fact("9", "1227", PUBLIC_GROUP)], []);
    await refresh.idle();

    expect(backfill.queue.mock.calls.map(([p]) => p)).toEqual([
      { collectionUid: "5" },
      { collectionUid: "7" },
      { collectionUid: "8" },
      { collectionUid: "9" },
    ]);
  });

  it("stops listening when the module is destroyed", async () => {
    const { graph, changes, refresh } = setup(new Map([["10", thing("car")]]));
    refresh.onModuleDestroy();

    changes.factsCreated([fact("10", "1146", "20")]);
    await refresh.idle();

    expect(graph.reads).toEqual([]);
  });
});
