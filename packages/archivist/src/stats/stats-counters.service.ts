import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { Redis } from "ioredis";
import { InjectRedis } from "@nestjs-modules/ioredis";
import type {
  DeleteScope,
  StatsCounters,
  StatsHour,
  StatsWriteCounts,
} from "@relica/websocket-contracts";

import { GraphServicePg } from "../graph/graph.service.pg";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import {
  ThingChangeBus,
  type ThingChange,
} from "../events/thing-change-bus.service";
import { byFactUid } from "../graph/uid-order";
import { isUid, Uid } from "@relica/types";

const HOUR_PREFIX = "rlc:stats:counters:";
export const LAST_WRITE_KEY = "rlc:stats:last-write";
/** An hour's bucket outlives the day the dashboard shows by an hour. */
const BUCKET_TTL_SECONDS = 25 * 3600;
const HOURS = 24;
/** The bucket field for facts with no collection (global facts). */
const GLOBAL = "global";

type WriteKind = keyof StatsWriteCounts;
/** A fact row as a bus hands it over; only these columns are read. */
type Row = object;
const column = (row: Row | undefined, name: string): unknown =>
  row ? (row as Record<string, unknown>)[name] : undefined;

/** `rlc:stats:counters:2026102416`: the UTC hour a bucket counts. */
export const hourKey = (at: Date) =>
  HOUR_PREFIX + at.toISOString().slice(0, 13).replace(/[-T]/g, "");

/** The row's collection UID, or `GLOBAL` for a fact with none. */
const collectionOf = (row: Row): Uid | typeof GLOBAL => {
  const uid = column(row, "collection_uid");
  return typeof uid === "string" && isUid(uid) ? uid : GLOBAL;
};

const zero = (): StatsWriteCounts => ({ created: 0, updated: 0, deleted: 0 });

/**
 * The dashboard's write counters (#1043): committed writes, counted from the
 * announcements the services already make after COMMIT (ThingChangeBus,
 * DeletionEventBus), so a dry run or a rolled-back invoke counts nothing and
 * no write path needs its own counting. Each announcement is one Redis
 * MULTI into the current hour's hash, which expires after 25 hours.
 *
 * Counted: facts created, updated (edits, collection renames' own rows) and
 * deleted, per collection; entity renames; facts announced after direct SQL
 * (`facts:touched`). A write that announces nothing is not counted (#951's
 * policy spec keeps new write paths on the buses). Counting never throws.
 */
@Injectable()
export class StatsCountersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StatsCountersService.name);
  private unsubscribe: (() => void)[] = [];
  /** The clock; tests replace it. */
  now: () => Date = () => new Date();

  constructor(
    @InjectRedis() private readonly redis: Redis,
    private readonly graphService: GraphServicePg,
    private readonly changes: ThingChangeBus,
    private readonly deletions: DeletionEventBus,
  ) {}

  onModuleInit(): void {
    this.unsubscribe = [
      this.changes.onChange((change) => this.onChange(change)),
      this.deletions.onFactsDeleted((event) =>
        this.count("deleted", event.deletedFacts),
      ),
      this.deletions.onEntitiesDeleted((event) =>
        this.count("deleted", event.deletedFacts),
      ),
    ];
  }

  onModuleDestroy(): void {
    this.unsubscribe.forEach((off) => off());
    this.unsubscribe = [];
  }

  private onChange(change: ThingChange): void {
    switch (change.kind) {
      case "facts-created":
        return this.count("created", change.rows);
      case "fact-changed":
        return this.count("updated", [change.after]);
      case "collection-updated":
        return this.count("updated", change.rows);
      case "entity-renamed":
        return this.record({ renamed: 1 });
      case "facts-resynced":
        return this.record({
          resynced: change.rows.length + change.missing.length,
        });
      case "thing-changed":
        return;
    }
  }

  private count(kind: WriteKind, rows: Row[]): void {
    if (!rows?.length) return;
    const fields: Record<string, number> = {};
    for (const row of rows) {
      const field = `${kind}:${collectionOf(row)}`;
      fields[field] = (fields[field] ?? 0) + 1;
    }
    const last = rows[rows.length - 1];
    this.record(fields, {
      at: this.now().toISOString(),
      author:
        typeof column(last, "author") === "string"
          ? (column(last, "author") as string)
          : null,
      collection: collectionOf(last),
    });
  }

  private record(
    fields: Record<string, number>,
    lastWrite?: { at: string; author: string | null; collection: string },
  ): void {
    const key = hourKey(this.now());
    const tx = this.redis.multi();
    for (const [field, by] of Object.entries(fields)) {
      tx.hincrby(key, field, by);
    }
    tx.expire(key, BUCKET_TTL_SECONDS);
    if (lastWrite) tx.set(LAST_WRITE_KEY, JSON.stringify(lastWrite));
    tx.exec().catch((error) =>
      this.logger.warn(`Couldn't count a write: ${error}`),
    );
  }

  /**
   * The last 24 hours, oldest first, as the caller may see them: their
   * visible collections by name (global facts as `uid: null`), every other
   * collection summed into `other`, and the last writer's name only for a
   * write the caller can see.
   */
  async read(scope: DeleteScope): Promise<StatsCounters> {
    const visible = new Set<string>(scope.visibleCollections);
    const sees = (collection: string) =>
      collection === GLOBAL || visible.has(collection);

    const now = this.now();
    const starts = Array.from({ length: HOURS }, (_, i) => {
      const at = new Date(now);
      at.setUTCMinutes(0, 0, 0);
      at.setUTCHours(at.getUTCHours() - (HOURS - 1 - i));
      return at;
    });
    const tx = this.redis.multi();
    starts.forEach((at) => tx.hgetall(hourKey(at)));
    tx.get(LAST_WRITE_KEY);
    const results = (await tx.exec()) ?? [];
    const buckets = results
      .slice(0, HOURS)
      .map(([, value]) => (value ?? {}) as Record<string, string>);
    const lastStored = results[HOURS]?.[1] as string | null | undefined;

    const shown = new Set<string>();
    for (const bucket of buckets) {
      for (const field of Object.keys(bucket)) {
        const collection = field.split(":")[1];
        if (collection && collection !== GLOBAL && sees(collection)) {
          shown.add(collection);
        }
      }
    }
    const last = lastStored ? JSON.parse(lastStored) : null;
    if (last && last.collection !== GLOBAL && sees(last.collection)) {
      shown.add(last.collection);
    }
    const names = await this.collectionNames([...shown]);

    const hours: StatsHour[] = buckets.map((bucket, i) => {
      const total = zero();
      const other = zero();
      const byCollection = new Map<string, StatsWriteCounts>();
      let renamed = 0;
      let resynced = 0;
      for (const [field, raw] of Object.entries(bucket)) {
        const n = Number(raw) || 0;
        const [kind, collection] = field.split(":");
        if (kind === "renamed") renamed += n;
        else if (kind === "resynced") resynced += n;
        else if (
          kind === "created" ||
          kind === "updated" ||
          kind === "deleted"
        ) {
          total[kind] += n;
          if (!sees(collection)) other[kind] += n;
          else {
            if (!byCollection.has(collection))
              byCollection.set(collection, zero());
            byCollection.get(collection)![kind] += n;
          }
        }
      }
      return {
        hour: starts[i].toISOString(),
        total,
        collections: [...byCollection].map(([collection, counts]) => ({
          uid: collection === GLOBAL ? null : collection,
          name: collection === GLOBAL ? null : names.get(collection) ?? null,
          ...counts,
        })),
        other,
        renamed,
        resynced,
      };
    });

    const seen = last ? sees(last.collection) : false;
    return {
      hours,
      lastWrite: last
        ? {
            at: last.at,
            author: seen ? last.author : null,
            collection: seen
              ? last.collection === GLOBAL
                ? { uid: null, name: null }
                : {
                    uid: last.collection as Uid,
                    name: names.get(last.collection) ?? null,
                  }
              : null,
          }
        : null,
    };
  }

  /** Each collection's name, as its facts carry it. */
  private async collectionNames(uids: Uid[]): Promise<Map<Uid, string>> {
    if (uids.length === 0) return new Map();
    const rows = await this.graphService.execQuery<{
      collection_uid: Uid;
      collection_name: string;
    }>(
      `SELECT DISTINCT ON (collection_uid) collection_uid, collection_name
       FROM facts WHERE collection_uid = ANY($1::text[])
       ORDER BY collection_uid, ${byFactUid("fact_uid", true)}`,
      [uids],
    );
    return new Map(
      rows.map((row) => [row.collection_uid, row.collection_name]),
    );
  }
}
