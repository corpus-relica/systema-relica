import { Logger } from "@nestjs/common";
import {
  EmbeddingBackfillService,
  EMBEDDING_DIMENSIONS,
  RETRY_EVERY_MS,
  WAIT_BUDGET_MS,
} from "../embedding-backfill.service";
import { EmbeddingClient, type EmbedResult } from "../embedding-client.service";
import { composeEmbedText, hashEmbedText } from "../embed-text";
import {
  countEmbeddableThingsQuery,
  embeddableThingsQuery,
  embedTextPartsQuery,
} from "../../graph/queries.pg";
import { compareUids, Uid } from "@relica/types";

const MODEL = "openai/text-embedding-3-large@1536";

type Parts = {
  name: string | null;
  names: string[];
  definition: string | null;
  parents: string[];
};

const thing = (name: string, over: Partial<Parts> = {}): Parts => ({
  name,
  names: [],
  definition: null,
  parents: ["kind"],
  ...over,
});

const unit = (dims = EMBEDDING_DIMENSIONS) => [
  1,
  ...Array.from({ length: dims - 1 }, () => 0),
];

type Row = { hash: string; model: string; vector: string; updated: number };

class FakeGraph {
  rows = new Map<Uid, Row>();
  upserts = 0;
  pruneArgs: Uid[][] = [];
  clock = 0;
  beforeStore?: () => void;

  constructor(public things: Map<Uid, Parts>) {}

  write(uid: Uid, row: Omit<Row, "updated">) {
    this.rows.set(uid, { ...row, updated: ++this.clock });
  }

  async execQuery(sql: string, params: any[]): Promise<any[]> {
    if (sql.includes("SELECT now()")) {
      return [{ now: String(++this.clock) }];
    }
    if (sql === countEmbeddableThingsQuery) {
      return [{ total: this.filtered(params[0]).length }];
    }
    if (sql === embeddableThingsQuery) {
      const [after, limit, uids] = params;
      return this.filtered(uids)
        .filter((uid) => after === "" || compareUids(uid, after) > 0)
        .slice(0, limit)
        .map((uid) => ({ uid }));
    }
    if (sql === embedTextPartsQuery) {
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
      const [uids, vectors, hashes, model, expected] = params;
      const guarded = sql.includes("expected");
      if (guarded) this.beforeStore?.();
      const written: Uid[] = [];
      uids.forEach((uid: Uid, i: number) => {
        const stored = this.rows.get(uid)?.hash ?? null;
        if (guarded && stored !== expected[i]) return;
        this.write(uid, { hash: hashes[i], model, vector: vectors[i] });
        written.push(uid);
      });
      this.upserts++;
      return written.map((uid) => ({ uid }));
    }
    if (sql.includes("DELETE FROM entity_embeddings")) {
      const [kept, before] = params;
      this.pruneArgs.push(kept);
      const keep = new Set(kept);
      const removed = [...this.rows.entries()]
        .filter(([uid, row]) => !keep.has(uid) && row.updated < Number(before))
        .map(([uid]) => uid);
      removed.forEach((uid) => this.rows.delete(uid));
      return removed.map((uid) => ({ uid }));
    }
    throw new Error(`unexpected query: ${sql.slice(0, 60)}`);
  }

  private filtered(uids: Uid[] | null): Uid[] {
    const all = [...this.things.keys()].sort(compareUids);
    return uids ? all.filter((uid) => uids.includes(uid)) : all;
  }
}

class FakeClient {
  calls: string[][] = [];
  script: EmbedResult[] = [];
  model = MODEL;
  dimensions = EMBEDDING_DIMENSIONS;

  async embed(texts: string[]): Promise<EmbedResult> {
    this.calls.push(texts);
    const next = this.script.shift();
    if (next) return next;
    return {
      ok: true,
      vectors: texts.map(() => unit(this.dimensions)),
      model: this.model,
      dimensions: this.dimensions,
      truncated: [],
    };
  }
}

const unavailable: EmbedResult = {
  ok: false,
  reason: "unavailable",
  message: "NOUS is not connected",
};

function setup(things: Map<Uid, Parts>) {
  const graph = new FakeGraph(things);
  const client = new FakeClient();
  const cache = { allDescendantsOf: async () => [] };
  const entities = { getPublicCollectionUids: async () => ["1"] };
  const service = new EmbeddingBackfillService(
    graph as any,
    cache as any,
    entities as any,
    client as any,
  );
  let clock = 0;
  service.now = () => clock;
  service.sleep = async (ms) => {
    clock += ms;
  };
  return { graph, client, service };
}

function setupWithoutKey(things: Map<Uid, Parts>) {
  const graph = new FakeGraph(things);
  const nous = {
    embed: jest.fn(async () => ({
      ok: false as const,
      code: "not_configured" as const,
      message: "OPENAI_API_KEY is not set for NOUS",
    })),
  };
  const client = new EmbeddingClient(nous as any);
  const cache = { allDescendantsOf: async () => [] };
  const entities = { getPublicCollectionUids: async () => ["1"] };
  const service = new EmbeddingBackfillService(
    graph as any,
    cache as any,
    entities as any,
    client,
  );
  let clock = 1_000_000;
  const sleeps: number[] = [];
  client.now = () => clock;
  service.now = () => clock;
  service.sleep = async (ms) => {
    sleeps.push(ms);
    clock += ms;
  };
  return { nous, service, sleeps };
}

function neverAnswering(client: FakeClient) {
  client.embed = async (texts: string[]) => {
    client.calls.push(texts);
    return unavailable;
  };
}

const corpus = (n: number) =>
  new Map(
    Array.from({ length: n }, (_, i) => [
      String(1000 + i),
      thing(`thing ${i}`),
    ]),
  );

describe("EmbeddingBackfillService (#963)", () => {
  it("embeds every thing with its hash and the model, then completes", async () => {
    const { graph, client, service } = setup(
      new Map([
        ["1", thing("car", { definition: "is a vehicle" })],
        ["2", thing("teal", { parents: ["colour"] })],
      ]),
    );

    expect(service.start().status).toBe("running");
    const status = await service.finished();

    expect(status).toMatchObject({
      status: "complete",
      total: 2,
      done: 2,
      progress: 100,
      embedded: 2,
      skipped: 0,
      model: MODEL,
      scope: { kind: "all", force: false },
    });
    expect(client.calls[0]).toEqual(["preflight"]);
    expect(client.calls[1]).toEqual(["car: is a vehicle", "teal: is a colour"]);
    expect(graph.rows.get("1")).toMatchObject({
      hash: hashEmbedText("car: is a vehicle"),
      model: MODEL,
      vector: JSON.stringify(unit()),
    });
  });

  it("skips rows whose text and model are unchanged", async () => {
    const { graph, client, service } = setup(corpus(3));
    service.start();
    await service.finished();
    client.calls = [];

    service.start();
    const status = await service.finished();

    expect(status).toMatchObject({
      embedded: 0,
      skipped: 3,
      status: "complete",
    });
    expect(client.calls).toEqual([["preflight"]]);
    expect(graph.upserts).toBe(1);
  });

  it("re-embeds only the thing whose text changed", async () => {
    const things = corpus(3);
    const { client, service } = setup(things);
    service.start();
    await service.finished();
    client.calls = [];

    things.set("1001", thing("thing 1", { definition: "is new" }));
    service.start();
    const status = await service.finished();

    expect(status).toMatchObject({ embedded: 1, skipped: 2 });
    expect(client.calls[1]).toEqual(["thing 1: is new"]);
  });

  it("re-embeds everything when the model changes, or when forced", async () => {
    const { client, service } = setup(corpus(2));
    service.start();
    await service.finished();

    client.model = "openai/other@1536";
    service.start();
    expect(await service.finished()).toMatchObject({ embedded: 2, skipped: 0 });

    service.start({ force: true });
    expect(await service.finished()).toMatchObject({
      embedded: 2,
      skipped: 0,
      scope: { kind: "all", force: true },
    });
  });

  it("embeds in batches of 256 and walks in pages", async () => {
    const { client, service } = setup(corpus(600));
    service.start();
    const status = await service.finished();

    expect(status).toMatchObject({ embedded: 600, done: 600 });
    expect(client.calls.slice(1).map((c) => c.length)).toEqual([256, 244, 100]);
  });

  it("fails at once when NOUS has no key", async () => {
    const { graph, client, service } = setup(corpus(2));
    client.script = [
      { ok: false, reason: "not_configured", message: "no OPENAI_API_KEY" },
    ];
    service.start();
    const status = await service.finished();

    expect(status.status).toBe("error");
    expect(status.error).toContain("not_configured");
    expect(graph.rows.size).toBe(0);
    expect(client.calls).toHaveLength(1);
  });

  it("drops the queued backfills when NOUS has no key", async () => {
    const { client, service } = setup(corpus(3));
    client.script = [
      { ok: false, reason: "not_configured", message: "no OPENAI_API_KEY" },
    ];
    service.start();
    service.queue({ collectionUid: "5" });
    service.queue({ collectionUid: "6" });
    service.queue({ uids: ["1001"] });

    const status = await service.finished();

    expect(status.status).toBe("error");
    expect(status.error).toContain("not_configured");
    expect(client.calls).toEqual([["preflight"]]);
  });

  it("fails 76 queued backfills at once when NOUS has no key", async () => {
    const { nous, service, sleeps } = setupWithoutKey(corpus(3));
    service.start();
    for (let i = 0; i < 76; i++) {
      service.queue({ collectionUid: String(2000 + i) });
    }

    const status = await service.finished();

    expect(status.status).toBe("error");
    expect(status.error).toContain("not_configured");
    expect(sleeps).toEqual([]);
    expect(nous.embed).toHaveBeenCalledTimes(1);
  });

  it("a backfill queued after one failed for want of a key fails at once too, through the real client", async () => {
    const { nous, service, sleeps } = setupWithoutKey(corpus(3));
    service.start();
    expect((await service.finished()).status).toBe("error");

    service.queue({ collectionUid: "5" });
    const seen: string[] = [service.status().status];
    const status = await service.finished();

    expect(seen).toEqual(["running"]);
    expect(status.status).toBe("error");
    expect(status.error).toContain("not_configured");
    expect(status.scope).toEqual({
      kind: "collection",
      collectionUid: "5",
      force: false,
    });
    expect(sleeps).toEqual([]);
    expect(nous.embed).toHaveBeenCalledTimes(1);
  });

  it("still runs the queued backfills after one that fails for another reason", async () => {
    const { client, service } = setup(corpus(3));
    client.script = [
      {
        ok: true,
        vectors: [unit(3072)],
        model: MODEL,
        dimensions: 3072,
        truncated: [],
      },
    ];
    service.start();
    service.queue({ uids: ["1001"] });

    const status = await service.finished();

    expect(status.status).toBe("complete");
    expect(status.scope).toEqual({ kind: "uids", uidCount: 1, force: false });
    expect(client.calls.filter((c) => c[0] === "preflight")).toHaveLength(2);
  });

  it("fails when NOUS embeds with another size than the table holds", async () => {
    const { client, service } = setup(corpus(1));
    client.dimensions = 3072;
    service.start();
    const status = await service.finished();

    expect(status.status).toBe("error");
    expect(status.error).toContain("3072");
  });

  it("waits while NOUS is unavailable, then carries on", async () => {
    const { service, client } = setup(corpus(2));
    client.script = [unavailable, unavailable, unavailable];
    const seen: string[] = [];
    const sleep = service.sleep;
    service.sleep = async (ms) => {
      seen.push(service.status().status);
      await sleep(ms);
    };

    service.start();
    const status = await service.finished();

    expect(seen).toEqual(["waiting", "waiting", "waiting"]);
    expect(status).toMatchObject({ status: "complete", embedded: 2 });
    expect(status.waitingSince).toBeUndefined();
    expect(status.error).toBeUndefined();
  });

  it("gives up after the wait budget, keeping what it wrote", async () => {
    const { graph, client, service } = setup(corpus(300));
    const answers = client.embed.bind(client);
    let n = 0;
    client.embed = async (texts: string[]) =>
      ++n <= 2 ? answers(texts) : (client.calls.push(texts), unavailable);

    service.start();
    const status = await service.finished();

    expect(status.status).toBe("error");
    expect(status.error).toContain("Gave up");
    expect(graph.rows.size).toBe(256);
    expect(graph.pruneArgs).toHaveLength(0);
    expect(client.calls.length).toBeGreaterThan(WAIT_BUDGET_MS / 30_000);
  });

  it("drops the queued backfills when it gives up waiting for NOUS", async () => {
    const { client, service } = setup(corpus(3));
    neverAnswering(client);
    service.start();
    service.queue({ collectionUid: "5" });
    service.queue({ collectionUid: "6" });
    service.queue({ uids: ["1001"] });

    const status = await service.finished();

    expect(status.status).toBe("error");
    expect(status.error).toContain("Gave up");
    expect(status.scope).toEqual({ kind: "all", force: false });
    expect(service.now()).toBeLessThanOrEqual(WAIT_BUDGET_MS + RETRY_EVERY_MS);
  });

  it("drops the queued backfills when it gives up waiting for NOUS in the middle of a walk", async () => {
    const { graph, client, service } = setup(corpus(300));
    const answers = client.embed.bind(client);
    let n = 0;
    client.embed = async (texts: string[]) =>
      ++n <= 2 ? answers(texts) : (client.calls.push(texts), unavailable);
    service.start();
    service.queue({ collectionUid: "5" });
    service.queue({ uids: ["1001"] });

    const status = await service.finished();

    expect(status.status).toBe("error");
    expect(status.error).toContain("Gave up");
    expect(status.scope).toEqual({ kind: "all", force: false });
    expect(graph.rows.size).toBe(256);
    expect(graph.pruneArgs).toHaveLength(0);
    expect(client.calls.filter((c) => c[0] === "preflight")).toHaveLength(1);
    expect(service.now()).toBeLessThanOrEqual(WAIT_BUDGET_MS + RETRY_EVERY_MS);
  });

  it("waits one budget, not one per queued backfill, when NOUS stays down", async () => {
    const { client, service } = setup(corpus(3));
    neverAnswering(client);
    service.start();
    for (let i = 0; i < 76; i++) {
      service.queue({ collectionUid: String(2000 + i) });
    }

    const status = await service.finished();

    expect(status.status).toBe("error");
    expect(status.error).toContain("Gave up");
    expect(service.now()).toBeLessThanOrEqual(WAIT_BUDGET_MS + RETRY_EVERY_MS);
  });

  it("keeps the queued backfills when NOUS answers again within the wait budget", async () => {
    const { client, service } = setup(corpus(3));
    client.script = [unavailable, unavailable, unavailable];
    service.start();
    service.queue({ collectionUid: "5" });
    service.queue({ uids: ["1001"] });

    const status = await service.finished();

    expect(status.status).toBe("complete");
    expect(status.scope).toEqual({ kind: "uids", uidCount: 1, force: false });
    expect(client.calls.filter((c) => c[0] === "preflight")).toHaveLength(6);
  });

  it("a backfill queued after the give-up waits its own budget", async () => {
    const { client, service } = setup(corpus(3));
    neverAnswering(client);
    service.start();
    expect((await service.finished()).status).toBe("error");
    const gaveUpAt = service.now();

    service.queue({ collectionUid: "5" });
    expect(service.status().status).toBe("running");
    const status = await service.finished();

    expect(status.status).toBe("error");
    expect(status.error).toContain("Gave up");
    expect(status.scope).toEqual({
      kind: "collection",
      collectionUid: "5",
      force: false,
    });
    expect(service.now() - gaveUpAt).toBeGreaterThanOrEqual(WAIT_BUDGET_MS);
  });

  it("says why it dropped the queue", async () => {
    const warn = jest
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => {});
    const drops = () =>
      warn.mock.calls
        .map(([message]) => String(message))
        .filter((message) => message.startsWith("Dropped"));
    try {
      const keyless = setup(corpus(3));
      keyless.client.script = [
        { ok: false, reason: "not_configured", message: "no OPENAI_API_KEY" },
      ];
      keyless.service.start();
      keyless.service.queue({ collectionUid: "5" });
      await keyless.service.finished();

      expect(drops()).toHaveLength(1);
      expect(drops()[0]).toContain("no key");
      expect(drops()[0]).not.toContain("did not answer");

      warn.mockClear();
      const down = setup(corpus(3));
      neverAnswering(down.client);
      down.service.start();
      down.service.queue({ collectionUid: "5" });
      down.service.queue({ collectionUid: "6" });
      await down.service.finished();

      expect(drops()).toHaveLength(1);
      expect(drops()[0]).toContain("Dropped 2 queued");
      expect(drops()[0]).toContain("did not answer within 5 minutes");
      expect(drops()[0]).not.toContain("no key");
    } finally {
      warn.mockRestore();
    }
  });

  it("counts a batch NOUS refuses as failed and carries on", async () => {
    const { graph, client, service } = setup(corpus(300));
    client.script = [
      {
        ok: true,
        vectors: [unit()],
        model: MODEL,
        dimensions: EMBEDDING_DIMENSIONS,
        truncated: [],
      },
      { ok: false, reason: "invalid", message: "bad text" },
    ];
    service.start();
    const status = await service.finished();

    expect(status).toMatchObject({
      status: "complete",
      failed: 256,
      embedded: 44,
    });
    expect(graph.rows.size).toBe(44);
  });

  it("prunes rows of things that are gone after a full run", async () => {
    const things = corpus(3);
    const { graph, service } = setup(things);
    service.start();
    await service.finished();

    things.delete("1002");
    service.start();
    const status = await service.finished();

    expect(status.pruned).toBe(1);
    expect([...graph.rows.keys()].sort()).toEqual(["1000", "1001"]);
  });

  it("never overwrites a row the write-path refresh rewrote meanwhile", async () => {
    const things = corpus(2);
    const { graph, service } = setup(things);
    graph.beforeStore = () => {
      graph.write("1001", { hash: "newer", model: MODEL, vector: "[]" });
      graph.beforeStore = undefined;
    };

    service.start();
    const status = await service.finished();

    expect(status).toMatchObject({ embedded: 1, skipped: 1 });
    expect(graph.rows.get("1001")?.hash).toBe("newer");
  });

  it("keeps a row stored after the job started, though the walk didn't list it", async () => {
    const things = corpus(2);
    const { graph, service } = setup(things);
    graph.beforeStore = () => {
      graph.write("500", { hash: "fresh", model: MODEL, vector: "[]" });
      graph.beforeStore = undefined;
    };

    service.start();
    const status = await service.finished();

    expect(status.pruned).toBe(0);
    expect(graph.rows.has("500")).toBe(true);
  });

  it("leaves a thing with no name out, and prunes its old row", async () => {
    const things = corpus(2);
    const { graph, service } = setup(things);
    service.start();
    await service.finished();

    things.set("1001", thing(null as any, { parents: ["kind"] }));
    service.start();
    const status = await service.finished();

    expect(status).toMatchObject({ excluded: 1, pruned: 1 });
    expect(graph.rows.has("1001")).toBe(false);
  });

  it("embeds only the given things, counts the rest as excluded, and prunes nothing", async () => {
    const { graph, service } = setup(corpus(5));
    service.start({ uids: ["1001", "1003", "1003", "99"] });
    const status = await service.finished();

    expect(status).toMatchObject({
      status: "complete",
      total: 2,
      embedded: 2,
      excluded: 1,
      scope: { kind: "uids", uidCount: 3, force: false },
    });
    expect([...graph.rows.keys()].sort()).toEqual(["1001", "1003"]);
    expect(graph.pruneArgs).toHaveLength(0);
  });

  it("reports the running job instead of starting another", async () => {
    const { client, service } = setup(corpus(2));
    const first = service.start();
    const second = service.start({ force: true });

    expect(second.startedAt).toBe(first.startedAt);
    expect(second.scope).toEqual({ kind: "all", force: false });
    await service.finished();
    expect(client.calls.filter((c) => c[0] === "preflight")).toHaveLength(1);
  });

  it("runs a queued backfill after the running one, and a scope only once", async () => {
    const { client, service } = setup(corpus(3));
    service.start();
    service.queue({ uids: ["1001"] });
    service.queue({ uids: ["1001"] });
    service.queue({ uids: ["1002"] });

    const status = await service.finished();

    expect(client.calls.filter((c) => c[0] === "preflight")).toHaveLength(3);
    expect(status.scope).toEqual({ kind: "uids", uidCount: 1, force: false });
  });

  it("starts a queued backfill at once when none runs", async () => {
    const { service } = setup(corpus(2));

    service.queue({ uids: ["1000"] });

    expect(service.status().status).toBe("running");
    expect((await service.finished()).embedded).toBe(1);
  });

  it("composes texts the way the builder does", () => {
    expect(composeEmbedText(thing("car"))).toBe("car: is a kind");
  });
});
