import { Injectable, Logger } from "@nestjs/common";
import type {
  EmbeddingBackfillPayload,
  EmbeddingBackfillScope,
  EmbeddingBackfillStatus,
} from "@relica/websocket-contracts";

import { GraphServicePg } from "../graph/graph.service.pg";
import { CacheService } from "../cache/cache.service";
import { EntityRetrievalService } from "../entity-retrieval/entity-retrieval.service";
import {
  countEmbeddableThingsQuery,
  embeddableThingsQuery,
} from "../graph/queries.pg";
import {
  EmbedFailure,
  EmbedResult,
  EmbedSuccess,
  EmbeddingClient,
  isEmbedFailure,
} from "./embedding-client.service";
import {
  EMBED_BATCH,
  EMBEDDING_DIMENSIONS,
  EmbedSources,
  ThingText,
  loadEmbedSources,
  needsEmbedding,
  readThingTexts,
  storeEmbeddings,
} from "./embed-sync";
import { Uid, compareUids } from "@relica/types";

export { EMBEDDING_DIMENSIONS } from "./embed-sync";

/** Things read per step of the walk. */
const PAGE_SIZE = 500;

/** How long the job keeps retrying while NOUS is unavailable before giving up. */
export const WAIT_BUDGET_MS = 5 * 60_000;

/** Pause between retries while waiting (Archivist's own cooldown is 30 s). */
export const RETRY_EVERY_MS = 5_000;

/**
 * Rows of things the walk didn't keep, written before the job started ($2):
 * a row the write-path refresh stored after the walk passed its thing is
 * newer than the walk's list, so it stays.
 */
const pruneQuery = `
  DELETE FROM entity_embeddings
  WHERE NOT (uid = ANY($1::text[])) AND updated_at < $2::timestamptz
  RETURNING uid
`;

/** The database's clock: rows' `updated_at` come from it, not from ours. */
const databaseNowQuery = `SELECT now()::text AS now`;

interface WalkFilter {
  uids: Uid[] | null;
  collectionUid: Uid | null;
}

/**
 * Fills `entity_embeddings` (#963): one embedding per thing, from the text
 * `composeEmbedText` makes of its names and definition, embedded by NOUS
 * through `EmbeddingClient`. Prism starts it after a seed; the CLI
 * (`embeddings:backfill`) starts it on demand. Write paths keep rows fresh
 * in between (#964).
 *
 * - Scope: the whole corpus, the things with a fact in one collection, or a
 *   list of things. Numbers and time are never embedded (search/never-fuzzy).
 * - A row whose text hash and model are unchanged is skipped, so a rerun is
 *   cheap; `force` re-embeds anyway, and a new model re-embeds everything.
 * - A full run that walks to the end also removes rows of things that are
 *   gone (deleted, reseeded away, or no longer embeddable).
 * - NOUS unavailable (including the first call after Archivist boots, and
 *   the 30 s cooldown after a failure): status `waiting`, the same batch is
 *   retried, and after WAIT_BUDGET_MS the job stops with `error`. What it
 *   wrote stays, and a rerun skips it. A batch NOUS refuses as `invalid` is
 *   counted as failed and the job carries on.
 *
 * One job at a time. A row the write-path refresh (#964) rewrote while the
 * job ran is never overwritten with the job's older text, nor pruned.
 */
@Injectable()
export class EmbeddingBackfillService {
  private readonly logger = new Logger(EmbeddingBackfillService.name);
  private state: EmbeddingBackfillStatus = EmbeddingBackfillService.idle();
  private job: Promise<void> = Promise.resolve();
  private readonly waiting: EmbeddingBackfillPayload[] = [];
  private waitingSinceMs: number | null = null;

  /** Overridable in tests. */
  now: () => number = () => Date.now();
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly entityRetrieval: EntityRetrievalService,
    private readonly client: EmbeddingClient,
  ) {}

  private static idle(): EmbeddingBackfillStatus {
    return {
      status: "idle",
      total: 0,
      done: 0,
      progress: 0,
      embedded: 0,
      skipped: 0,
      excluded: 0,
      failed: 0,
      truncated: 0,
      pruned: 0,
    };
  }

  status(): EmbeddingBackfillStatus {
    return {
      ...this.state,
      scope: this.state.scope && { ...this.state.scope },
    };
  }

  /** Start a backfill, or report the one already running. */
  start(payload: EmbeddingBackfillPayload = {}): EmbeddingBackfillStatus {
    if (!this.busy()) {
      const scope = scopeOf(payload);
      this.waitingSinceMs = null;
      this.state = {
        ...EmbeddingBackfillService.idle(),
        status: "running",
        scope,
        phase: "preflight",
        startedAt: new Date(this.now()).toISOString(),
      };
      this.job = this.run(scope, payload.uids ?? null);
    }
    return this.status();
  }

  /**
   * Runs this backfill once the current job (and those queued before it) has
   * finished, or now if none runs. A scope already waiting isn't queued
   * twice. For the write-path refresh (#964), which must not lose a job to a
   * running one, as `start` would.
   */
  queue(payload: EmbeddingBackfillPayload): void {
    if (!this.busy()) {
      this.start(payload);
      return;
    }
    const key = jobKey(payload);
    if (this.waiting.some((queued) => jobKey(queued) === key)) return;
    this.waiting.push(payload);
  }

  /** The status once the current job, and every queued one, has finished. */
  async finished(): Promise<EmbeddingBackfillStatus> {
    for (;;) {
      const job = this.job;
      await job;
      if (job === this.job) return this.status();
    }
  }

  private busy(): boolean {
    return this.state.status === "running" || this.state.status === "waiting";
  }

  private async run(
    scope: EmbeddingBackfillScope,
    uids: Uid[] | null,
  ): Promise<void> {
    try {
      const [{ now: startedInDatabase }] = await this.graphService.execQuery(
        databaseNowQuery,
        [],
      );
      const model = await this.preflight();
      this.state.model = model;

      const sources = await loadEmbedSources(
        this.cacheService,
        this.entityRetrieval,
      );
      const filter: WalkFilter = {
        uids: uids && [...new Set(uids)],
        collectionUid: scope.collectionUid ?? null,
      };

      const [{ total }] = await this.graphService.execQuery<{ total: number }>(
        countEmbeddableThingsQuery,
        [filter.uids, filter.collectionUid, sources.temporal, sources.numbers],
      );
      this.state.total = total;
      if (filter.uids) this.state.excluded = filter.uids.length - total;
      this.state.phase = "embedding";

      const kept = await this.walk(filter, sources, model, scope.force);

      if (scope.kind === "all") {
        this.state.phase = "pruning";
        const removed = await this.graphService.execQuery(pruneQuery, [
          kept,
          startedInDatabase,
        ]);
        this.state.pruned = removed.length;
      }

      this.state = {
        ...this.state,
        status: "complete",
        phase: undefined,
        progress: 100,
        waitingSince: undefined,
        finishedAt: new Date(this.now()).toISOString(),
      };
      this.logger.log(
        `Embeddings backfill complete (${scope.kind}): ${this.state.embedded} embedded, ` +
          `${this.state.skipped} unchanged, ${this.state.failed} refused, ` +
          `${this.state.excluded} excluded, ${this.state.pruned} pruned`,
      );
    } catch (error) {
      this.state = {
        ...this.state,
        status: "error",
        error: error instanceof Error ? error.message : String(error),
        finishedAt: new Date(this.now()).toISOString(),
      };
      this.logger.error(`Embeddings backfill failed: ${this.state.error}`);
    }
    const next = this.waiting.shift();
    if (next) this.start(next);
  }

  /** One small embed: NOUS is there, configured, and on the expected model. */
  private async preflight(): Promise<string> {
    const answer = await this.embedWaiting(["preflight"]);
    if (isEmbedFailure(answer)) throw new Error(failureMessage(answer));
    if (answer.dimensions !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `NOUS embeds with ${answer.dimensions} dimensions (${answer.model}); ` +
          `entity_embeddings holds ${EMBEDDING_DIMENSIONS}`,
      );
    }
    return answer.model;
  }

  /**
   * Walks the things in UID order and embeds those whose text or model
   * changed. Returns the UIDs that have (or keep) a row.
   */
  private async walk(
    filter: WalkFilter,
    sources: EmbedSources,
    model: string,
    force: boolean,
  ): Promise<Uid[]> {
    const kept: Uid[] = [];
    // '' sorts before every UID: the first page starts from no key
    let after: Uid | "" = "";
    for (;;) {
      const page = await this.graphService.execQuery<{
        uid: Uid;
      }>(embeddableThingsQuery, [
        after,
        PAGE_SIZE,
        filter.uids,
        filter.collectionUid,
        sources.temporal,
        sources.numbers,
      ]);
      if (page.length === 0) break;
      const uids = page.map((row) => row.uid);
      after = uids[uids.length - 1];

      const { texts, withoutText } = await readThingTexts(
        this.graphService,
        uids,
        sources,
      );
      this.state.excluded += withoutText.length;
      const pending: ThingText[] = [];
      for (const thing of texts) {
        kept.push(thing.uid);
        if (needsEmbedding(thing, model, force)) pending.push(thing);
        else this.state.skipped++;
      }

      for (let i = 0; i < pending.length; i += EMBED_BATCH) {
        await this.embedBatch(pending.slice(i, i + EMBED_BATCH), model);
      }

      this.state.done += uids.length;
      this.state.progress = Math.min(
        99,
        Math.floor((this.state.done / Math.max(this.state.total, 1)) * 100),
      );
    }
    return kept;
  }

  private async embedBatch(batch: ThingText[], model: string): Promise<void> {
    const answer = await this.embedWaiting(batch.map((p) => p.text));
    if (isEmbedFailure(answer)) {
      if (answer.reason === "invalid") {
        this.state.failed += batch.length;
        this.logger.warn(
          `NOUS refused ${batch.length} texts (UIDs ${batch[0].uid}…${batch[batch.length - 1].uid}): ${answer.message}`,
        );
        return;
      }
      throw new Error(failureMessage(answer));
    }
    if (answer.model !== model) {
      throw new Error(
        `NOUS switched model during the backfill (${model} → ${answer.model}); run it again`,
      );
    }
    const written = await storeEmbeddings(
      this.graphService,
      batch,
      answer.vectors,
      model,
      { ifUnchanged: true },
    );
    // A row rewritten meanwhile (by the write-path refresh) holds newer text.
    this.state.embedded += written.length;
    this.state.skipped += batch.length - written.length;
    this.state.truncated += answer.truncated.length;
  }

  /**
   * Embeds, waiting while NOUS is unavailable or failing: status `waiting`
   * and a retry every RETRY_EVERY_MS, until WAIT_BUDGET_MS has passed since
   * the wait began. `invalid` and `not_configured` come back at once.
   */
  private async embedWaiting(texts: string[]): Promise<EmbedResult> {
    for (;;) {
      const answer = await this.client.embed(texts, "document");
      if (!isEmbedFailure(answer)) {
        this.endWait();
        return answer as EmbedSuccess;
      }
      if (answer.reason === "invalid" || answer.reason === "not_configured") {
        this.endWait();
        return answer;
      }
      const now = this.now();
      if (this.waitingSinceMs === null) {
        this.waitingSinceMs = now;
        this.state.status = "waiting";
        this.state.waitingSince = new Date(now).toISOString();
        this.logger.warn(`Embeddings backfill waiting: ${answer.message}`);
      }
      this.state.error = answer.message;
      if (now - this.waitingSinceMs >= WAIT_BUDGET_MS) {
        return {
          ...answer,
          message: `Gave up after waiting ${Math.round(WAIT_BUDGET_MS / 60_000)} min for NOUS: ${answer.message}`,
        };
      }
      await this.sleep(RETRY_EVERY_MS);
    }
  }

  private endWait(): void {
    if (this.waitingSinceMs === null) return;
    this.waitingSinceMs = null;
    this.state.status = "running";
    this.state.waitingSince = undefined;
    this.state.error = undefined;
  }
}

function scopeOf(payload: EmbeddingBackfillPayload): EmbeddingBackfillScope {
  const force = payload.force ?? false;
  if (payload.uids) {
    return { kind: "uids", uidCount: new Set(payload.uids).size, force };
  }
  if (payload.collectionUid != null) {
    return { kind: "collection", collectionUid: payload.collectionUid, force };
  }
  return { kind: "all", force };
}

/** Two payloads with the same key run the same job. */
function jobKey(payload: EmbeddingBackfillPayload): string {
  return JSON.stringify({
    uids: payload.uids && [...new Set(payload.uids)].sort(compareUids),
    collectionUid: payload.collectionUid ?? null,
    force: payload.force ?? false,
  });
}

function failureMessage(answer: EmbedFailure): string {
  return `${answer.reason}: ${answer.message}`;
}
