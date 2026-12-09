import "reflect-metadata";
import { MODULE_METADATA } from "@nestjs/common/constants";

import { CoreModule } from "../../core/core.module";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";
import { WebSocketModule } from "../../websocket/websocket.module";
import {
  hourKey,
  LAST_WRITE_KEY,
  StatsCountersService,
} from "../stats-counters.service";
import { StatsModule } from "../stats.module";
import { Uid } from "@relica/types";

/** Just the Redis commands the counters use, in memory. */
class FakeRedis {
  hashes = new Map<string, Map<string, number>>();
  strings = new Map<string, string>();
  ttl = new Map<string, number>();
  fail = false;

  multi() {
    const ops: (() => unknown)[] = [];
    const tx = {
      hincrby: (key: string, field: string, by: number) => {
        ops.push(() => {
          const hash = this.hashes.get(key) ?? new Map();
          hash.set(field, (hash.get(field) ?? 0) + by);
          this.hashes.set(key, hash);
        });
        return tx;
      },
      expire: (key: string, seconds: number) => {
        ops.push(() => this.ttl.set(key, seconds));
        return tx;
      },
      set: (key: string, value: string) => {
        ops.push(() => this.strings.set(key, value));
        return tx;
      },
      hgetall: (key: string) => {
        ops.push(() =>
          Object.fromEntries(
            [...(this.hashes.get(key) ?? new Map())].map(([k, v]) => [
              k,
              String(v),
            ]),
          ),
        );
        return tx;
      },
      get: (key: string) => {
        ops.push(() => this.strings.get(key) ?? null);
        return tx;
      },
      exec: async () => {
        if (this.fail) throw new Error("Redis went away");
        return ops.map((op) => [null, op()]);
      },
    };
    return tx;
  }
}

const MARCS = "1000000000";
const BENSONS = "1000006985";
const PRIVATE = "1900000001";

const scope = (visible: number[]) => ({
  visibleCollections: visible,
  writableCollections: [],
  isAdmin: false,
});

const row = (fact_uid: Uid, collection_uid: Uid | null, author = "benson") => ({
  fact_uid,
  lh_object_uid: "1",
  rel_type_uid: "1146",
  rh_object_uid: "2",
  collection_uid,
  author,
});

describe("dashboard write counters (#1043)", () => {
  let redis: FakeRedis;
  let changes: ThingChangeBus;
  let deletions: DeletionEventBus;
  let counters: StatsCountersService;
  let clock: Date;
  const flush = () => new Promise((resolve) => setImmediate(resolve));

  beforeEach(() => {
    redis = new FakeRedis();
    changes = new ThingChangeBus();
    deletions = new DeletionEventBus();
    const graph = {
      execQuery: jest.fn(async (_sql: string, [uids]: [number[]]) =>
        uids.map((uid) => ({
          collection_uid: String(uid),
          collection_name: uid === MARCS ? "Marc's Facts" : "benson's Facts",
        })),
      ),
    };
    counters = new StatsCountersService(
      redis as any,
      graph as any,
      changes,
      deletions,
    );
    clock = new Date("2026-10-24T16:30:00.000Z");
    counters.now = () => clock;
    counters.onModuleInit();
  });

  afterEach(() => counters.onModuleDestroy());

  it("counts each announcement into the current hour, per collection, for 25 hours", async () => {
    changes.factsCreated([row("1", MARCS), row("2", MARCS), row("3", null)]);
    changes.factChanged(row("1", MARCS), row("1", BENSONS));
    deletions.factsDeleted([row("4", BENSONS)]);
    deletions.entitiesDeleted(["9"], [row("5", MARCS), row("6", MARCS)]);
    changes.entityRenamed("9", "new name", []);
    changes.factsResynced([row("7", MARCS) as any], ["8", "9"]);
    changes.thingChanged("9");
    await flush();

    const key = hourKey(clock);
    expect(key).toBe("rlc:stats:counters:2026102416");
    expect(Object.fromEntries(redis.hashes.get(key)!)).toEqual({
      [`created:${MARCS}`]: 2,
      "created:global": 1,
      [`updated:${BENSONS}`]: 1,
      [`deleted:${BENSONS}`]: 1,
      [`deleted:${MARCS}`]: 2,
      renamed: 1,
      resynced: 3,
    });
    expect(redis.ttl.get(key)).toBe(25 * 3600);
  });

  it("answers the last 24 hours, the caller's collections by name, the rest as other", async () => {
    clock = new Date("2026-10-24T14:10:00.000Z");
    changes.factsCreated([row("1", PRIVATE)]);
    clock = new Date("2026-10-24T16:30:00.000Z");
    changes.factsCreated([row("2", MARCS), row("3", null), row("4", PRIVATE)]);
    deletions.factsDeleted([row("5", BENSONS)]);
    await flush();

    const read = await counters.read(scope([MARCS, BENSONS]));
    expect(read.hours).toHaveLength(24);
    expect(read.hours[0].hour).toBe("2026-10-23T17:00:00.000Z");
    const current = read.hours[23];
    expect(current.hour).toBe("2026-10-24T16:00:00.000Z");
    expect(current.total).toEqual({ created: 3, updated: 0, deleted: 1 });
    expect(current.other).toEqual({ created: 1, updated: 0, deleted: 0 });
    expect(current.collections).toEqual(
      expect.arrayContaining([
        {
          uid: MARCS,
          name: "Marc's Facts",
          created: 1,
          updated: 0,
          deleted: 0,
        },
        { uid: null, name: null, created: 1, updated: 0, deleted: 0 },
        {
          uid: BENSONS,
          name: "benson's Facts",
          created: 0,
          updated: 0,
          deleted: 1,
        },
      ]),
    );
    expect(current.collections).toHaveLength(3);
    // Two hours earlier: a private collection only, so only `other`.
    expect(read.hours[21].collections).toEqual([]);
    expect(read.hours[21].other.created).toBe(1);
    expect(JSON.stringify(read)).not.toContain(String(PRIVATE));
  });

  it("names the last writer only for a write the caller can see", async () => {
    changes.factsCreated([row("1", PRIVATE, "hugo")]);
    await flush();
    expect((await counters.read(scope([MARCS]))).lastWrite).toEqual({
      at: "2026-10-24T16:30:00.000Z",
      author: null,
      collection: null,
    });
    expect((await counters.read(scope([PRIVATE]))).lastWrite).toEqual({
      at: "2026-10-24T16:30:00.000Z",
      author: "hugo",
      collection: { uid: PRIVATE, name: "benson's Facts" },
    });

    changes.factsCreated([row("2", null, "benson")]);
    await flush();
    expect((await counters.read(scope([]))).lastWrite).toEqual({
      at: "2026-10-24T16:30:00.000Z",
      author: "benson",
      collection: { uid: null, name: null },
    });
    expect(redis.strings.has(LAST_WRITE_KEY)).toBe(true);
  });

  it("never throws when Redis fails, and counts nothing after it unsubscribes", async () => {
    redis.fail = true;
    expect(() => changes.factsCreated([row("1", MARCS)])).not.toThrow();
    await flush();
    redis.fail = false;
    counters.onModuleDestroy();
    changes.factsCreated([row("2", MARCS)]);
    await flush();
    expect(redis.hashes.size).toBe(0);
  });
});

describe("dashboard counters wiring (#1043)", () => {
  const metadata = (key: string, module: unknown): any[] =>
    Reflect.getMetadata(key, module as object) ?? [];

  it("StatsModule runs the counters where the buses are provided", () => {
    expect(metadata(MODULE_METADATA.PROVIDERS, StatsModule)).toContain(
      StatsCountersService,
    );
    expect(metadata(MODULE_METADATA.IMPORTS, StatsModule)).toContain(
      CoreModule,
    );
    expect(metadata(MODULE_METADATA.IMPORTS, WebSocketModule)).toContain(
      StatsModule,
    );
  });
});
