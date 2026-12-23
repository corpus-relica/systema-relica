import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";

import { GraphServicePg } from "../graph/graph.service.pg";
import { CacheService } from "../cache/cache.service";
import { EntityRetrievalService } from "../entity-retrieval/entity-retrieval.service";
import { inTransactionScope } from "../graph/transaction-scope";
import { embeddableThingsQuery } from "../graph/queries.pg";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import {
  ThingChange,
  ThingChangeBus,
} from "../events/thing-change-bus.service";
import { EmbeddingClient, isEmbedFailure } from "./embedding-client.service";
import { EmbeddingBackfillService } from "./embedding-backfill.service";
import {
  EMBED_BATCH,
  EMBEDDING_DIMENSIONS,
  loadEmbedSources,
  readThingTexts,
  storeEmbeddings,
} from "./embed-sync";
import {
  DEFINING_RELS,
  FactRow,
  membershipsOf,
  membershipsOfEdit,
  thingsOf,
  thingsOfEdit,
  thingsOfEntityDeletion,
} from "./affected-things";
import { MEMBERSHIP_REL, publicGroupQuery } from "../fact/public-collections";
import { Uid } from "@relica/types";

const ROUND_SIZE = 500;

export const MAX_PENDING = 5_000;

export interface SyncResult {
  embedded: number;
  unchanged: number;
  removed: number;
  failed: number;
}

const deleteRowsQuery = `
  DELETE FROM entity_embeddings WHERE uid = ANY($1::text[]) RETURNING uid
`;

const definedByQuery = `
  SELECT DISTINCT lh_object_uid AS uid FROM facts
  WHERE rh_object_uid = $1::text AND rel_type_uid IN (${DEFINING_RELS.map((uid) => `'${uid}'`).join(", ")})
`;

@Injectable()
export class EmbeddingRefreshService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmbeddingRefreshService.name);
  private readonly pending = new Set<Uid>();
  private readonly lookups = new Set<Promise<void>>();
  private timer: NodeJS.Timeout | null = null;
  private firstPendingAt: number | null = null;
  private draining: Promise<void> = Promise.resolve();
  private running = false;
  private overflowing = false;
  private publicGroup: Promise<Uid | null> | null = null;
  private unsubscribe: (() => void)[] = [];

  enabled = process.env.EMBEDDINGS_REFRESH !== "off";
  debounceMs = 1_500;
  maxWaitMs = 10_000;

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly entityRetrieval: EntityRetrievalService,
    private readonly client: EmbeddingClient,
    private readonly changes: ThingChangeBus,
    private readonly deletions: DeletionEventBus,
    private readonly backfill: EmbeddingBackfillService,
  ) {}

  onModuleInit(): void {
    if (!this.enabled) {
      this.logger.log("Embeddings refresh is off (EMBEDDINGS_REFRESH=off)");
    }
    this.unsubscribe = [
      this.changes.onChange((change) => this.onChange(change)),
      this.deletions.onFactsDeleted((event) => {
        this.enqueue(thingsOf(event.deletedFacts));
        this.watchMemberships(event.deletedFacts, (group) =>
          membershipsOf(event.deletedFacts, group),
        );
      }),
      this.deletions.onEntitiesDeleted((event) =>
        this.enqueue(thingsOfEntityDeletion(event.uids, event.deletedFacts)),
      ),
    ];
  }

  onModuleDestroy(): void {
    this.unsubscribe.forEach((off) => off());
    this.unsubscribe = [];
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private onChange(change: ThingChange): void {
    switch (change.kind) {
      case "facts-created":
        this.enqueue(thingsOf(change.rows));
        this.watchMemberships(change.rows, (group) =>
          membershipsOf(change.rows, group),
        );
        break;
      case "fact-changed":
        this.enqueue(thingsOfEdit(change.before, change.after));
        this.watchMemberships([change.before, change.after], (group) =>
          membershipsOfEdit(change.before, change.after, group),
        );
        break;
      case "entity-renamed":
        this.enqueue([change.uid]);
        this.lookUp(async () => {
          const defined = await this.graphService.execQuery<{ uid: Uid }>(
            definedByQuery,
            [change.uid],
          );
          this.enqueue(defined.map((row) => row.uid));
        });
        break;
      case "collection-updated":
      case "thing-changed":
        this.enqueue([change.uid]);
        break;
      case "facts-resynced":
        this.enqueue(thingsOf(change.rows));
        this.watchMemberships(change.rows, (group) =>
          membershipsOf(change.rows, group),
        );
        break;
    }
  }

  /** Asks for these things to be re-embedded soon, and returns at once. */
  enqueue(uids: Uid[]): void {
    if (!this.enabled || inTransactionScope() || uids.length === 0) return;
    let dropped = 0;
    for (const uid of uids) {
      if (this.pending.has(uid)) continue;
      if (this.pending.size >= MAX_PENDING) {
        dropped++;
        continue;
      }
      this.pending.add(uid);
    }
    if (dropped && !this.overflowing) {
      this.overflowing = true;
      this.logger.warn(
        `Embeddings refresh has ${MAX_PENDING} things waiting; ${dropped}+ more left to the next backfill`,
      );
    }
    this.schedule();
  }

  /** Resolves once nothing is waiting to be re-embedded. */
  async idle(): Promise<void> {
    for (;;) {
      await Promise.allSettled([...this.lookups]);
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
        this.firstPendingAt = null;
        this.startDrain();
      }
      await this.draining;
      if (this.lookups.size === 0 && this.pending.size === 0 && !this.timer) {
        return;
      }
    }
  }

  /**
   * Brings the embeddings of these things in line with their facts, and answers
   * what it changed. Things NOUS couldn't embed are counted as failed, not
   * thrown; a database error is thrown.
   */
  async sync(uids: Uid[]): Promise<SyncResult> {
    const result: SyncResult = {
      embedded: 0,
      unchanged: 0,
      removed: 0,
      failed: 0,
    };
    const sources = await loadEmbedSources(
      this.cacheService,
      this.entityRetrieval,
    );
    const embeddable = await this.graphService.execQuery<{ uid: Uid }>(
      embeddableThingsQuery,
      ["", uids.length, uids, null, sources.temporal, sources.numbers],
    );
    const { texts } = await readThingTexts(
      this.graphService,
      embeddable.map((row) => row.uid),
      sources,
    );

    const keep = new Set(texts.map((t) => t.uid));
    const gone = uids.filter((uid) => !keep.has(uid));
    if (gone.length) {
      const removed = await this.graphService.execQuery(deleteRowsQuery, [
        gone,
      ]);
      result.removed = removed.length;
    }

    const changed = texts.filter((t) => t.storedHash !== t.hash);
    result.unchanged = texts.length - changed.length;
    for (let i = 0; i < changed.length; i += EMBED_BATCH) {
      const batch = changed.slice(i, i + EMBED_BATCH);
      const answer = await this.client.embed(
        batch.map((t) => t.text),
        "document",
      );
      if (isEmbedFailure(answer)) {
        result.failed += changed.length - i;
        this.logger.warn(
          `Embeddings refresh left ${things(changed.length - i)} stale until the next backfill: ` +
            `${answer.reason}: ${answer.message}`,
        );
        if (answer.reason === "invalid") continue;
        break;
      }
      if (answer.dimensions !== EMBEDDING_DIMENSIONS) {
        result.failed += changed.length - i;
        this.logger.error(
          `Embeddings refresh wrote nothing: NOUS embeds with ${answer.dimensions} dimensions ` +
            `(${answer.model}); entity_embeddings holds ${EMBEDDING_DIMENSIONS}`,
        );
        break;
      }
      const written = await storeEmbeddings(
        this.graphService,
        batch,
        answer.vectors,
        answer.model,
      );
      result.embedded += written.length;
    }
    return result;
  }

  private schedule(): void {
    if (this.pending.size === 0) return;
    const now = Date.now();
    if (this.firstPendingAt === null) this.firstPendingAt = now;
    if (this.timer) clearTimeout(this.timer);
    const wait = Math.max(
      0,
      Math.min(this.debounceMs, this.firstPendingAt + this.maxWaitMs - now),
    );
    this.timer = setTimeout(() => {
      this.timer = null;
      this.firstPendingAt = null;
      this.startDrain();
    }, wait);
    this.timer.unref?.();
  }

  private startDrain(): void {
    if (this.running) return;
    this.running = true;
    this.draining = this.drainLoop().finally(() => {
      this.running = false;
    });
  }

  private async drainLoop(): Promise<void> {
    while (this.pending.size > 0) {
      const round = [...this.pending].slice(0, ROUND_SIZE);
      round.forEach((uid) => this.pending.delete(uid));
      if (this.pending.size < MAX_PENDING) this.overflowing = false;
      try {
        const result = await this.sync(round);
        this.logger.debug(
          `Embeddings refresh: ${result.embedded} embedded, ${result.unchanged} unchanged, ` +
            `${result.removed} removed, ${result.failed} stale`,
        );
      } catch (error) {
        this.logger.error(
          `Embeddings refresh failed for ${things(round.length)}; left to the next backfill`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  /**
   * Queues an embeddings backfill for each collection these facts make public
   * or stop being public.
   */
  private watchMemberships(
    rows: FactRow[],
    collectionsIn: (group: Uid) => Uid[],
  ): void {
    if (!this.enabled || inTransactionScope()) return;
    if (!rows.some((row) => row?.rel_type_uid === MEMBERSHIP_REL)) {
      return;
    }
    this.lookUp(async () => {
      const group = await this.publicGroupUid();
      if (group == null) return;
      for (const collectionUid of collectionsIn(group)) {
        this.logger.log(
          `Collection ${collectionUid} joined or left the public collections: queuing its embeddings backfill`,
        );
        this.backfill.queue({ collectionUid });
      }
    });
  }

  private publicGroupUid(): Promise<Uid | null> {
    this.publicGroup ??= this.graphService
      .execQuery<{ uid: Uid }>(publicGroupQuery, [])
      .then((rows) => (rows[0] ? rows[0].uid : null))
      .catch((error) => {
        this.publicGroup = null;
        throw error;
      });
    return this.publicGroup;
  }

  /**
   * Runs work beside the write that caused it, so its failure never reaches
   * that write.
   */
  private lookUp(work: () => Promise<void>): void {
    if (!this.enabled || inTransactionScope()) return;
    const lookup: Promise<void> = work()
      .catch((error) =>
        this.logger.error(
          "Embeddings refresh lookup failed; left to the next backfill",
          error instanceof Error ? error.stack : String(error),
        ),
      )
      .finally(() => this.lookups.delete(lookup));
    this.lookups.add(lookup);
  }
}

function things(count: number): string {
  return `${count} ${count === 1 ? "thing" : "things"}`;
}
