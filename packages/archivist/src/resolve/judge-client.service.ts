import { Injectable, Logger } from "@nestjs/common";
import {
  NOUSSocketClient,
  NOUSUnavailableError,
} from "@relica/websocket-clients";
import type {
  NOUSJudgeItem,
  NOUSJudgement,
  NOUSJudgeResponse,
} from "@relica/websocket-contracts";

/** How long, after a failure, judging is answered `unavailable` without asking NOUS. */
export const JUDGE_COOLDOWN_MS = 30_000;

export type JudgeFailureReason =
  | "unavailable" // NOUS isn't connected, or we're cooling down after a failure
  | "not_configured" // NOUS has no key for the judge
  | "invalid" // the request itself was wrong; retrying won't help
  | "provider_error"; // NOUS or the judge failed or timed out

export type JudgeSuccess = {
  ok: true;
  judgements: NOUSJudgement[];
  model: string;
  cutoff: number;
  calibrated: boolean;
};

export type JudgeFailure = {
  ok: false;
  reason: JudgeFailureReason;
  message: string;
};

export type JudgeResult = JudgeSuccess | JudgeFailure;

/** Narrows under Archivist's settings (no strictNullChecks), as `isEmbedFailure` does. */
export const isJudgeFailure = (
  result: JudgeResult | NOUSJudgeResponse,
): result is JudgeFailure | Extract<NOUSJudgeResponse, { ok: false }> =>
  result.ok === false;

/**
 * Archivist's way to ask NOUS's judge which candidate a mention means (#1309):
 * a stateless call carrying the cards Archivist read under the caller's scope,
 * like embeddings (ADR-026 "Scope Clarification"). It NEVER throws: resolve
 * answers every verdict `ambiguous` on `ok: false`. Like `EmbeddingClient`, it
 * never queues: NOUS away is `unavailable` at once, and after a failure that
 * might pass it pauses JUDGE_COOLDOWN_MS, then lets one call through.
 */
@Injectable()
export class JudgeClient {
  private readonly logger = new Logger(JudgeClient.name);
  private coolingUntil = 0;
  private probing = false;

  /** Overridable in tests. */
  now: () => number = () => Date.now();

  constructor(private readonly nous: NOUSSocketClient) {}

  async judge(items: NOUSJudgeItem[]): Promise<JudgeResult> {
    if (!items.length) {
      return { ok: false, reason: "invalid", message: "Nothing to judge" };
    }
    const afterFailure = this.coolingUntil > 0;
    if (this.now() < this.coolingUntil || (afterFailure && this.probing)) {
      return {
        ok: false,
        reason: "unavailable",
        message: "The judge is paused after a recent failure",
      };
    }
    if (afterFailure) this.probing = true;
    try {
      const result = await this.ask(items);
      if (isJudgeFailure(result)) {
        if (result.reason !== "invalid")
          this.coolDown(result.reason, result.message);
      } else {
        if (afterFailure) this.logger.log("The judge is back");
        this.coolingUntil = 0;
      }
      return result;
    } finally {
      this.probing = false;
    }
  }

  private async ask(items: NOUSJudgeItem[]): Promise<JudgeResult> {
    try {
      const answer = await this.nous.judge({ items });
      if (isJudgeFailure(answer)) {
        return { ok: false, reason: answer.code, message: answer.message };
      }
      if (answer.judgements?.length !== items.length) {
        return {
          ok: false,
          reason: "provider_error",
          message: `The judge answered ${answer.judgements?.length ?? 0} of ${items.length} mentions`,
        };
      }
      return {
        ok: true,
        judgements: answer.judgements,
        model: answer.model,
        cutoff: answer.cutoff,
        calibrated: answer.calibrated,
      };
    } catch (error) {
      if (error instanceof NOUSUnavailableError) {
        return { ok: false, reason: "unavailable", message: error.message };
      }
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, reason: "provider_error", message };
    }
  }

  private coolDown(reason: JudgeFailureReason, message: string): void {
    if (this.coolingUntil === 0) {
      this.logger.warn(
        `Judge unavailable (${reason}: ${message}); resolve answers ambiguous for ${JUDGE_COOLDOWN_MS / 1000}s`,
      );
    }
    this.coolingUntil = this.now() + JUDGE_COOLDOWN_MS;
  }
}
