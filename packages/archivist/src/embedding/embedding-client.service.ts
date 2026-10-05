import { Injectable, Logger } from "@nestjs/common";
import {
  NOUSSocketClient,
  NOUSUnavailableError,
} from "@relica/websocket-clients";
import {
  EMBED_MAX_TEXTS_PER_REQUEST,
  NOUSEmbedResponse,
} from "@relica/websocket-contracts";

/** How long, after a failure, calls are answered `unavailable` without asking NOUS. */
export const EMBED_COOLDOWN_MS = 30_000;

export type EmbedFailureReason =
  | "unavailable" // NOUS isn't connected, or we're cooling down after a failure
  | "not_configured" // NOUS has no key or provider for embeddings
  | "invalid" // the request itself was wrong; retrying won't help
  | "provider_error"; // NOUS or its provider failed or timed out

export type EmbedSuccess = {
  ok: true;
  /** One unit-length vector per text, in the texts' order. */
  vectors: number[][];
  /** e.g. `openai/text-embedding-3-large@1536`; store it with each vector. */
  model: string;
  dimensions: number;
  /** Indices of texts NOUS cut before embedding. */
  truncated: number[];
};

export type EmbedFailure = {
  ok: false;
  reason: EmbedFailureReason;
  message: string;
};

export type EmbedResult = EmbedSuccess | EmbedFailure;

/**
 * Archivist builds without strictNullChecks, where `if (result.ok)` doesn't
 * narrow a boolean-tagged union; this guard does, under any settings.
 */
export const isEmbedFailure = (
  result: EmbedResult | NOUSEmbedResponse,
): result is EmbedFailure | Extract<NOUSEmbedResponse, { ok: false }> =>
  result.ok === false;

/**
 * Archivist's way to turn texts into vectors (#962): a stateless call to NOUS,
 * which owns provider, model and dimension. Reads no graph data and carries no
 * scope, so it goes to NOUS directly rather than through Portal (ADR-026
 * "Scope Clarification").
 *
 * It NEVER throws: callers (search, #965; backfill, #963) degrade to
 * trigram-only on `ok: false`. It never queues or retries either: when NOUS is
 * away it answers `unavailable` at once, and after any failure that might pass
 * (NOUS down, provider error, timeout, no key) it answers `unavailable` without
 * asking for EMBED_COOLDOWN_MS, then lets ONE call through as a probe. A
 * request NOUS refused as `invalid` doesn't start a cooldown.
 */
@Injectable()
export class EmbeddingClient {
  private readonly logger = new Logger(EmbeddingClient.name);
  private coolingUntil = 0;
  private probing = false;

  /** Overridable in tests. */
  now: () => number = () => Date.now();

  constructor(private readonly nous: NOUSSocketClient) {}

  async embed(
    texts: string[],
    inputType: "query" | "document" = "document",
  ): Promise<EmbedResult> {
    if (texts.length === 0) {
      return { ok: false, reason: "invalid", message: "No texts to embed" };
    }

    const now = this.now();
    const afterFailure = this.coolingUntil > 0;
    if (now < this.coolingUntil || (afterFailure && this.probing)) {
      return {
        ok: false,
        reason: "unavailable",
        message: "Embeddings are paused after a recent failure",
      };
    }
    if (afterFailure) this.probing = true;

    try {
      const result = await this.embedAll(texts, inputType);
      if (isEmbedFailure(result)) {
        if (result.reason !== "invalid") {
          this.coolDown(result.reason, result.message);
        }
      } else {
        if (afterFailure) this.logger.log("Embeddings are back");
        this.coolingUntil = 0;
      }
      return result;
    } finally {
      this.probing = false;
    }
  }

  /** NOUS takes at most EMBED_MAX_TEXTS_PER_REQUEST per call; send in turn. */
  private async embedAll(
    texts: string[],
    inputType: "query" | "document",
  ): Promise<EmbedResult> {
    const vectors: number[][] = [];
    const truncated: number[] = [];
    let model = "";
    let dimensions = 0;
    for (
      let start = 0;
      start < texts.length;
      start += EMBED_MAX_TEXTS_PER_REQUEST
    ) {
      const part = await this.embedPart(
        texts.slice(start, start + EMBED_MAX_TEXTS_PER_REQUEST),
        inputType,
      );
      if (isEmbedFailure(part)) return part;
      vectors.push(...part.vectors);
      truncated.push(...part.truncated.map((i) => i + start));
      model = part.model;
      dimensions = part.dimensions;
    }
    return { ok: true, vectors, model, dimensions, truncated };
  }

  private async embedPart(
    texts: string[],
    inputType: "query" | "document",
  ): Promise<EmbedResult> {
    try {
      const answer = await this.nous.embed({ texts, inputType });
      if (isEmbedFailure(answer)) {
        return { ok: false, reason: answer.code, message: answer.message };
      }
      return {
        ok: true,
        vectors: answer.vectors,
        model: answer.model,
        dimensions: answer.dimensions,
        truncated: answer.truncated ?? [],
      };
    } catch (error) {
      if (error instanceof NOUSUnavailableError) {
        return { ok: false, reason: "unavailable", message: error.message };
      }
      // The socket's own 30 s timeout, or a dropped connection mid-request.
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, reason: "provider_error", message };
    }
  }

  private coolDown(reason: EmbedFailureReason, message: string): void {
    if (this.coolingUntil === 0) {
      this.logger.warn(
        `Embeddings unavailable (${reason}: ${message}); trigram-only for ${EMBED_COOLDOWN_MS / 1000}s`,
      );
    }
    this.coolingUntil = this.now() + EMBED_COOLDOWN_MS;
  }
}
