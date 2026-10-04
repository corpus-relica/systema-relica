import { action, makeObservable, observable, runInAction } from "mobx";
import {
  ENTITY_METADATA_BATCH_LIMIT,
  EntitiesMetadataResultSchema,
} from "@relica/websocket-contracts";
import type { EntityMetadata, ResolveEntities } from "../types";

export const METADATA_CONCURRENCY = 2;
export const METADATA_INACTIVE_LIMIT = 2000;
type Status = "queued" | "pending" | "ready" | "failed" | "omitted";
type Entry = { status: Status; data?: EntityMetadata };

/** Semantic data only: this store never inserts graph nodes, edges or facts. */
export default class EntityMetadataStore {
  private entries = observable.map<number, Entry>([], { deep: false });
  private displayed = new Set<number>();
  private inactive = new Map<number, true>();
  private inFlight = new Set<number>();
  private resolver: ResolveEntities | null = null;
  private running = false;
  private epoch = 0;
  private scheduled = false;
  private requests = 0;

  constructor(private inactiveLimit = METADATA_INACTIVE_LIMIT) {
    if (!Number.isSafeInteger(inactiveLimit) || inactiveLimit < 0) {
      throw new RangeError(
        "Inactive metadata limit must be a nonnegative integer",
      );
    }
    makeObservable<this, "settle">(this, {
      syncDisplayed: action,
      replace: action,
      refresh: action,
      stop: action,
      settle: action,
    });
  }

  get = (uid: number): EntityMetadata | undefined =>
    this.entries.get(uid)?.data;
  getStatus = (uid: number): Status | undefined =>
    this.entries.get(uid)?.status;
  get size() {
    return this.entries.size;
  }

  /** Updating a callback does not invalidate cached data. The host owns user lifetime. */
  setResolver = (resolver: ResolveEntities) => {
    this.resolver = resolver;
  };

  start = () => {
    this.running = true;
    this.schedule();
  };

  stop = () => {
    this.running = false;
    this.epoch++;
    this.scheduled = false;
    this.entries.clear();
    this.displayed.clear();
    this.inactive.clear();
    // Already-issued promises still occupy concurrency slots until they settle.
    // Their epoch prevents publication, including after StrictMode restarts.
  };

  syncDisplayed = (uids: Iterable<number>) => {
    const next = new Set(uids);
    for (const uid of this.displayed) {
      if (!next.has(uid)) {
        this.inactive.delete(uid);
        this.inactive.set(uid, true);
      }
    }
    for (const uid of next) {
      this.inactive.delete(uid);
      const entry = this.entries.get(uid);
      if (
        !entry ||
        (!this.displayed.has(uid) &&
          !entry.data &&
          (entry.status === "failed" || entry.status === "omitted"))
      ) {
        this.entries.set(uid, { status: "queued" });
      }
    }
    this.displayed = next;
    this.prune();
    this.schedule();
  };

  /** Future coherence work can replace data without exposing graph internals. */
  replace = (entities: EntityMetadata[]) => {
    const result = EntitiesMetadataResultSchema.parse({ entities });
    for (const data of result.entities) {
      this.entries.set(data.uid, { status: "ready", data });
      if (!this.displayed.has(data.uid)) {
        this.inactive.delete(data.uid);
        this.inactive.set(data.uid, true);
      }
    }
    this.prune();
  };

  /** Retry explicitly; preserve known data while refreshing or on failure. */
  refresh = (uids: Iterable<number>) => {
    for (const uid of new Set(uids)) {
      if (this.displayed.has(uid)) {
        this.entries.set(uid, { status: "queued", data: this.get(uid) });
      } else {
        this.entries.delete(uid);
        this.inactive.delete(uid);
      }
    }
    this.schedule();
  };

  private prune = () => {
    while (this.inactive.size > this.inactiveLimit) {
      const uid = this.inactive.keys().next().value as number;
      this.inactive.delete(uid);
      this.entries.delete(uid);
    }
  };

  private schedule = () => {
    if (!this.running || this.scheduled) return;
    this.scheduled = true;
    const epoch = this.epoch;
    void Promise.resolve().then(() => {
      if (epoch !== this.epoch) return;
      runInAction(() => {
        this.scheduled = false;
        this.pump();
      });
    });
  };

  private pump = () => {
    if (!this.running || !this.resolver) return;
    while (this.requests < METADATA_CONCURRENCY) {
      const batch = new Map<number, Entry>();
      for (const uid of this.displayed) {
        const entry = this.entries.get(uid);
        if (entry?.status !== "queued" || this.inFlight.has(uid)) continue;
        const pending: Entry = { status: "pending", data: entry.data };
        this.entries.set(uid, pending);
        this.inFlight.add(uid);
        batch.set(uid, pending);
        if (batch.size === ENTITY_METADATA_BATCH_LIMIT) break;
      }
      if (!batch.size) return;
      this.requests++;
      const epoch = this.epoch;
      const resolver = this.resolver;
      void Promise.resolve()
        .then(() =>
          this.running && epoch === this.epoch
            ? resolver([...batch.keys()])
            : [],
        )
        .then(
          (entities) => {
            const result = EntitiesMetadataResultSchema.parse({ entities });
            const byUid = new Map(
              result.entities.map((data) => [data.uid, data]),
            );
            this.settle(batch, epoch, byUid);
          },
          () => this.settle(batch, epoch),
        )
        .catch(() => this.settle(batch, epoch)) // malformed resolver output
        .finally(() =>
          runInAction(() => {
            this.requests--;
            for (const uid of batch.keys()) this.inFlight.delete(uid);
            this.schedule();
          }),
        );
    }
  };

  private settle = (
    batch: Map<number, Entry>,
    epoch: number,
    result?: Map<number, EntityMetadata>,
  ) => {
    if (!this.running || epoch !== this.epoch) return;
    for (const [uid, pending] of batch) {
      // Entry identity is a per-UID generation: refresh/replacement/eviction wins.
      if (this.entries.get(uid) !== pending) continue;
      const data = result?.get(uid);
      this.entries.set(uid, {
        status: data ? "ready" : result ? "omitted" : "failed",
        data: data ?? pending.data,
      });
    }
  };
}
