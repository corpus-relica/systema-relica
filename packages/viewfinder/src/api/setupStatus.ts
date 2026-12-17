import axios from "axios";
import type { SetupStatus } from "@relica/websocket-contracts";

/** What Portal's GET /api/prism/setup/status answers (prism.controller.ts). */
export interface SetupStatusResponse {
  success: boolean;
  status?: SetupStatus;
  error?: string;
}

/**
 * Why the setup status couldn't be read (#1367):
 * - `unreachable`: no answer from Portal (or a proxy saying it's down);
 * - `prism`: Portal answered, but couldn't get the status from Prism;
 * - `portal`: Portal answered with an HTTP error of its own.
 */
export type SetupStatusFailureKind = "unreachable" | "prism" | "portal";

const TITLES: Record<SetupStatusFailureKind, string> = {
  unreachable: "Can't reach the backend",
  prism: "Prism isn't answering",
  portal: "Portal answered with an error",
};

export class SetupStatusFailure extends Error {
  readonly title: string;

  constructor(
    readonly kind: SetupStatusFailureKind,
    message: string,
  ) {
    super(message);
    this.name = "SetupStatusFailure";
    this.title = TITLES[kind];
  }
}

/**
 * The status in Portal's answer. Portal answers HTTP 200 with
 * `{success: false, error}` when Prism fails, so the body flag decides.
 */
export function setupStatusOf(
  body: SetupStatusResponse | undefined,
): SetupStatus {
  if (body?.success && body.status) return body.status;
  throw new SetupStatusFailure(
    "prism",
    `Portal is up, but it couldn't get the setup status from Prism: ${
      body?.error || "its answer had no status"
    }`,
  );
}

/**
 * How long one status request waits for Portal. A backstop: a request that
 * hangs behind Portal (#1367: Prism stopped) would otherwise keep
 * Viewfinder's startup spinner going forever.
 */
export const SETUP_STATUS_TIMEOUT_MS = 10_000;

/** Gateway answers that mean the proxy in front of Portal can't reach it. */
const PROXY_DOWN = new Set([502, 503, 504]);

/** Any error from reading the setup status, as a SetupStatusFailure. */
export function setupStatusFailureOf(error: unknown): SetupStatusFailure {
  if (error instanceof SetupStatusFailure) return error;
  if (axios.isAxiosError(error) && error.response) {
    const status = error.response.status;
    if (PROXY_DOWN.has(status)) {
      return new SetupStatusFailure(
        "unreachable",
        `Viewfinder can't reach Portal (HTTP ${status}). Check that Portal is running.`,
      );
    }
    return new SetupStatusFailure(
      "portal",
      `Portal answered HTTP ${status}: ${error.message}`,
    );
  }
  if (axios.isAxiosError(error) && error.code === "ECONNABORTED") {
    return new SetupStatusFailure(
      "unreachable",
      `Portal didn't answer the setup status within ${
        SETUP_STATUS_TIMEOUT_MS / 1000
      } s.`,
    );
  }
  const detail = error instanceof Error ? ` (${error.message})` : "";
  return new SetupStatusFailure(
    "unreachable",
    `Viewfinder can't reach Portal${detail}. Check that Portal is running.`,
  );
}
