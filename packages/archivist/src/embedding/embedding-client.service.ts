import { Injectable, Logger } from "@nestjs/common";
import {
  NOUSSocketClient,
  NOUSUnavailableError,
} from "@relica/websocket-clients";
import {
  EMBED_MAX_TEXTS_PER_REQUEST,
  NOUSEmbedResponse,
} from "@relica/websocket-contracts";

export const EMBED_COOLDOWN_MS = 30_000;

export type EmbedFailureReason =
  | "unavailable"
  | "not_configured"
  | "invalid"
  | "provider_error";

export type EmbedSuccess = {
  ok: true;
  vectors: number[][];
  model: string;
  dimensions: number;
  truncated: number[];
};

export type EmbedFailure = {
  ok: false;
  reason: EmbedFailureReason;
  message: string;
};

export type EmbedResult = EmbedSuccess | EmbedFailure;

export const isEmbedFailure = (
  result: EmbedResult | NOUSEmbedResponse,
): result is EmbedFailure | Extract<NOUSEmbedResponse, { ok: false }> =>
  result.ok === false;

@Injectable()
export class EmbeddingClient {
  private readonly logger = new Logger(EmbeddingClient.name);
  private coolingUntil = 0;
  private pausedBy: EmbedFailure | null = null;
  private probing = false;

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
      return this.whilePaused();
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
        this.pausedBy = null;
      }
      return result;
    } finally {
      this.probing = false;
    }
  }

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
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, reason: "provider_error", message };
    }
  }

  private whilePaused(): EmbedFailure {
    if (this.pausedBy?.reason === "not_configured") return { ...this.pausedBy };
    return {
      ok: false,
      reason: "unavailable",
      message: "Embeddings are paused after a recent failure",
    };
  }

  private coolDown(reason: EmbedFailureReason, message: string): void {
    if (this.coolingUntil === 0) {
      this.logger.warn(
        `Embeddings unavailable (${reason}: ${message}); trigram-only for ${EMBED_COOLDOWN_MS / 1000}s`,
      );
    }
    this.coolingUntil = this.now() + EMBED_COOLDOWN_MS;
    this.pausedBy = { ok: false, reason, message };
  }
}
