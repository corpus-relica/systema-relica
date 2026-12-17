import { Injectable, Logger } from "@nestjs/common";
import {
  NOUSSocketClient,
  NOUSUnavailableError,
} from "@relica/websocket-clients";
import type {
  NOUSPlacement,
  NOUSPlaceRequest,
  NOUSPlaceResponse,
} from "@relica/websocket-contracts";

/** How long, after a failure, placing is answered `unavailable` without asking NOUS. */
export const PLACE_COOLDOWN_MS = 30_000;

export type PlaceFailureReason =
  | "unavailable" // NOUS isn't connected, or we're cooling down after a failure
  | "not_configured" // NOUS has no key for the placer's judge
  | "invalid" // the request itself was wrong; retrying won't help
  | "provider_error"; // NOUS or the judge failed or timed out

export type PlaceSuccess = {
  ok: true;
  placements: NOUSPlacement[];
  model: string;
  cutoff: number;
  calibrated: boolean;
};

export type PlaceFailure = {
  ok: false;
  reason: PlaceFailureReason;
  message: string;
};

export type PlaceResult = PlaceSuccess | PlaceFailure;

/** Narrows under Archivist's settings (no strictNullChecks), as `isJudgeFailure` does. */
export const isPlaceFailure = (
  result: PlaceResult | NOUSPlaceResponse,
): result is PlaceFailure | Extract<NOUSPlaceResponse, { ok: false }> =>
  result.ok === false;

/**
 * Archivist's way to ask NOUS's placer where new concepts go (#1427): a
 * stateless call carrying the spine Archivist read under the caller's scope,
 * like resolve's judge (ADR-026 "Scope Clarification"). It NEVER throws:
 * suggest-supertype answers the search candidates, every status `review`, on
 * `ok: false`. Like `JudgeClient`, it never queues: NOUS away is `unavailable`
 * at once, and after a failure that might pass it pauses PLACE_COOLDOWN_MS,
 * then lets one call through.
 */
@Injectable()
export class PlacementClient {
  private readonly logger = new Logger(PlacementClient.name);
  private coolingUntil = 0;
  private probing = false;

  /** Overridable in tests. */
  now: () => number = () => Date.now();

  constructor(private readonly nous: NOUSSocketClient) {}

  async place(request: NOUSPlaceRequest): Promise<PlaceResult> {
    if (!request.concepts.length) {
      return { ok: false, reason: "invalid", message: "Nothing to place" };
    }
    const afterFailure = this.coolingUntil > 0;
    if (this.now() < this.coolingUntil || (afterFailure && this.probing)) {
      return {
        ok: false,
        reason: "unavailable",
        message: "The placer is paused after a recent failure",
      };
    }
    if (afterFailure) this.probing = true;
    try {
      const result = await this.ask(request);
      if (isPlaceFailure(result)) {
        if (result.reason !== "invalid")
          this.coolDown(result.reason, result.message);
      } else {
        if (afterFailure) this.logger.log("The placer is back");
        this.coolingUntil = 0;
      }
      return result;
    } finally {
      this.probing = false;
    }
  }

  private async ask(request: NOUSPlaceRequest): Promise<PlaceResult> {
    try {
      const answer = await this.nous.place(request);
      if (isPlaceFailure(answer)) {
        return { ok: false, reason: answer.code, message: answer.message };
      }
      if (answer.placements?.length !== request.concepts.length) {
        return {
          ok: false,
          reason: "provider_error",
          message: `The placer answered ${answer.placements?.length ?? 0} of ${request.concepts.length} concepts`,
        };
      }
      return {
        ok: true,
        placements: answer.placements,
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

  private coolDown(reason: PlaceFailureReason, message: string): void {
    if (this.coolingUntil === 0) {
      this.logger.warn(
        `Placer unavailable (${reason}: ${message}); suggest-supertype answers review for ${PLACE_COOLDOWN_MS / 1000}s`,
      );
    }
    this.coolingUntil = this.now() + PLACE_COOLDOWN_MS;
  }
}
