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
  embedTextPartsQuery,
} from "../graph/queries.pg";
import {
  NAME_FAMILY_UID,
  NUMBER_KINDS,
  TEMPORAL_KINDS,
  coneOf,
  conesOf,
} from "../search/never-fuzzy";
import {
  EmbedFailure,
  EmbedResult,
  EmbedSuccess,
  EmbeddingClient,
  isEmbedFailure,
} from "./embedding-client.service";
import { composeEmbedText, hashEmbedText } from "./embed-text";

/** The `entity_embeddings.embedding` column's size (migration 008). */
export const EMBEDDING_DIMENSIONS = 1536;

/** Things read per step of the walk. */
const PAGE_SIZE = 500;

/** Texts per embed call: a failed call costs at most this many. */
const EMBED_BATCH = 256;

/** How long the job keeps retrying while NOUS is unavailable before giving up. */
export const WAIT_BUDGET_MS = 5 * 60_000;

/** Pause between retries while waiting (Archivist's own cooldown is 30 s). */
export const RETRY_EVERY_MS = 5_000;

const upsertEmbeddingsQuery = `
  INSERT INTO entity_embeddings (uid, embedding, source_text_hash, model_id, updated_at)
  SELECT t.uid, t.vector::vector, t.hash, $4, now()
  FROM unnest($1::bigint[], $2::text[], $3::text[]) AS t(uid, vector, hash)
  ON CONFLICT (uid) DO UPDATE SET
    embedding = EXCLUDED.embedding,
    source_text_hash = EXCLUDED.source_text_hash,
    model_id = EXCLUDED.model_id,
    updated_at = now()
`;

const existingRowsQuery = `
  SELECT uid, source_text_hash, model_id FROM entity_embeddings
  WHERE uid = ANY($1::bigint[])
`;

const pruneQuery = `
  DELETE FROM entity_embeddings WHERE NOT (uid = ANY($1::bigint[]))
`;

interface WalkFilter {
  uids: number[] | null;
  collectionUid: number | null;
  temporal: number[];
  numbers: number[];
}

interface Pending {
  uid: number;
  text: string;
  hash: string;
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
 * One job at a time. A write made while a job runs can be overwritten by the
 * job's older text; the next run (or #964's write-path refresh) fixes it.
 */
@Injectable()
export class EmbeddingBackfillService {
  private readonly logger = new Logger(EmbeddingBackfillService.name);
  private state: EmbeddingBackfillStatus = EmbeddingBackfillService.idle();
  private job: Promise<void> = Promise.resolve();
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

  /** The status once the current job has finished. */
  async finished(): Promise<EmbeddingBackfillStatus> {
    await this.job;
    return this.status();
  }

  private busy(): boolean {
    return this.state.status === "running" || this.state.status === "waiting";
  }

  private async run(
    scope: EmbeddingBackfillScope,
    uids: number[] | null,
  ): Promise<void> {
    try {
      const model = await this.preflight();
      this.state.model = model;

      const [temporal, numbers, nameRels, publicCollections] =
        await Promise.all([
          conesOf(this.cacheService, TEMPORAL_KINDS),
          conesOf(this.cacheService, NUMBER_KINDS),
          coneOf(this.cacheService, NAME_FAMILY_UID),
          this.entityRetrieval.getPublicCollectionUids(),
        ]);
      const filter: WalkFilter = {
        uids: uids && [...new Set(uids)],
        collectionUid: scope.collectionUid ?? null,
        temporal,
        numbers,
      };

      const [{ total }] = await this.graphService.execQuery(
        countEmbeddableThingsQuery,
        [filter.uids, filter.collectionUid, temporal, numbers],
      );
      this.state.total = total;
      if (filter.uids) this.state.excluded = filter.uids.length - total;
      this.state.phase = "embedding";

      const kept = await this.walk(
        filter,
        nameRels,
        publicCollections,
        model,
        scope.force,
      );

      if (scope.kind === "all") {
        this.state.phase = "pruning";
        const removed = await this.graphService.execQuery(
          `${pruneQuery} RETURNING uid`,
          [kept],
        );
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
    nameRels: number[],
    publicCollections: number[],
    model: string,
    force: boolean,
  ): Promise<number[]> {
    const kept: number[] = [];
    let after = 0;
    for (;;) {
      const page = await this.graphService.execQuery(embeddableThingsQuery, [
        after,
        PAGE_SIZE,
        filter.uids,
        filter.collectionUid,
        filter.temporal,
        filter.numbers,
      ]);
      if (page.length === 0) break;
      const uids = page.map((row) => Number(row.uid));
      after = uids[uids.length - 1];

      const [parts, existing] = await Promise.all([
        this.graphService.execQuery(embedTextPartsQuery, [
          uids,
          publicCollections,
          nameRels,
        ]),
        this.graphService.execQuery(existingRowsQuery, [uids]),
      ]);
      const rowOf = new Map(existing.map((row) => [Number(row.uid), row]));

      const pending: Pending[] = [];
      for (const row of parts) {
        const uid = Number(row.uid);
        const text = composeEmbedText(row);
        if (!text) {
          this.state.excluded++;
          continue;
        }
        kept.push(uid);
        const hash = hashEmbedText(text);
        const current = rowOf.get(uid);
        if (
          !force &&
          current?.source_text_hash === hash &&
          current?.model_id === model
        ) {
          this.state.skipped++;
          continue;
        }
        pending.push({ uid, text, hash });
      }
      // A thing with no readable defining fact gives no parts row.
      this.state.excluded += uids.length - parts.length;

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

  private async embedBatch(batch: Pending[], model: string): Promise<void> {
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
    await this.graphService.execQuery(upsertEmbeddingsQuery, [
      batch.map((p) => p.uid),
      answer.vectors.map((v) => JSON.stringify(v)),
      batch.map((p) => p.hash),
      model,
    ]);
    this.state.embedded += batch.length;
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

function failureMessage(answer: EmbedFailure): string {
  return `${answer.reason}: ${answer.message}`;
}
