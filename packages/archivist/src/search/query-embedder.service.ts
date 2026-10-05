import { Injectable, Logger } from "@nestjs/common";
import {
  EMBED_COOLDOWN_MS,
  EmbeddingClient,
  isEmbedFailure,
} from "../embedding/embedding-client.service";
import { EMBEDDING_DIMENSIONS } from "../embedding/embed-sync";

export type QueryVector =
  | { ok: true; vector: number[]; model: string }
  | { ok: false; why: "slow" | "paused" | "failed"; message: string };

/** How long a search waits for its term's vector before answering by name. */
export const QUERY_EMBED_DEADLINE_MS = 800;
/** Timeouts in a row that pause meaning search for EMBED_COOLDOWN_MS. */
export const SLOW_IN_A_ROW = 3;
/** Search terms whose vectors are kept. */
export const QUERY_VECTOR_CACHE_SIZE = 500;

/**
 * A search term's vector for search:hybrid (#965), through the same
 * EmbeddingClient as the backfill. Never throws.
 *
 * - Recent terms are kept (least recently used out first), so a picker's
 *   repeated or refined searches and the eval don't ask NOUS again; a term
 *   asked for while its vector is on the way waits for the same call.
 * - Kept vectors are dropped when NOUS answers with another model.
 * - A search waits QUERY_EMBED_DEADLINE_MS. A slow answer only affects that
 *   search: the vector still arrives and is kept for the next one. After
 *   SLOW_IN_A_ROW slow answers in a row, meaning search pauses for
 *   EMBED_COOLDOWN_MS. NOUS down or failing pauses it too (EmbeddingClient).
 */
@Injectable()
export class QueryEmbedder {
  private readonly logger = new Logger(QueryEmbedder.name);
  private readonly kept = new Map<
    string,
    { vector: number[]; model: string }
  >();
  private readonly coming = new Map<string, Promise<QueryVector>>();
  private slowInARow = 0;
  private pausedUntil = 0;

  /** Overridable in tests. */
  deadlineMs = QUERY_EMBED_DEADLINE_MS;
  capacity = QUERY_VECTOR_CACHE_SIZE;
  now: () => number = () => Date.now();

  constructor(private readonly embeddings: EmbeddingClient) {}

  async vectorOf(query: string): Promise<QueryVector> {
    const term = query.trim().replace(/\s+/g, " ");
    const kept = this.kept.get(term);
    if (kept) {
      this.kept.delete(term);
      this.kept.set(term, kept);
      return { ok: true, ...kept };
    }
    if (this.now() < this.pausedUntil) {
      return {
        ok: false,
        why: "paused",
        message: "Meaning search is paused after slow answers",
      };
    }

    let call = this.coming.get(term);
    if (!call) {
      call = this.ask(term).finally(() => this.coming.delete(term));
      this.coming.set(term, call);
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), this.deadlineMs);
    });
    const answer = await Promise.race([call, late]);
    clearTimeout(timer);

    if (answer === "late") {
      this.slowInARow++;
      if (this.slowInARow >= SLOW_IN_A_ROW) {
        this.pausedUntil = this.now() + EMBED_COOLDOWN_MS;
        this.slowInARow = 0;
        this.logger.warn(
          `${SLOW_IN_A_ROW} search terms in a row took over ${this.deadlineMs} ms to embed; names only for ${EMBED_COOLDOWN_MS / 1000}s`,
        );
      }
      return {
        ok: false,
        why: "slow",
        message: `No vector within ${this.deadlineMs} ms`,
      };
    }
    if (answer.ok) this.slowInARow = 0;
    return answer;
  }

  private async ask(term: string): Promise<QueryVector> {
    const result = await this.embeddings.embed([term], "query");
    if (isEmbedFailure(result)) {
      return { ok: false, why: "failed", message: result.message };
    }
    const vector = result.vectors[0];
    if (!vector || vector.length !== EMBEDDING_DIMENSIONS) {
      return {
        ok: false,
        why: "failed",
        message: `NOUS answered a ${vector?.length ?? 0}-dimension vector; the embeddings are ${EMBEDDING_DIMENSIONS}`,
      };
    }
    this.keep(term, vector, result.model);
    return { ok: true, vector, model: result.model };
  }

  private keep(term: string, vector: number[], model: string): void {
    const another = [...this.kept.values()].some((k) => k.model !== model);
    if (another) this.kept.clear();
    this.kept.delete(term);
    this.kept.set(term, { vector, model });
    while (this.kept.size > this.capacity) {
      this.kept.delete(this.kept.keys().next().value);
    }
  }
}
