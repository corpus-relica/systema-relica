/**
 * Chat types, kept out of `index.tsx` to break a cycle: the components there
 * import `ProgressSteps`, which needs `ProgressStep`. Re-exported from `index`
 * so existing imports keep working.
 */

export interface Message {
  role: "user" | "assistant";
  content: string;
  /**
   * The steps that produced this answer (#989), attached when it arrives.
   *
   * Kept ON the message rather than in a live list, so they stay above the
   * answer they produced. Left in the live list they end up BELOW it — the
   * answer is appended after them — which reads as though the agent did the
   * work after replying.
   */
  steps?: ProgressStep[];
}

/**
 * One observable thing the agent did during a turn (#989).
 *
 * Mirrors `ChatProgressEventSchema` in `@relica/websocket-contracts`, which
 * NOUS emits and Portal forwards. `step` is monotonic from 1 so a client can
 * detect a gap; `toolCallId` pairs a result back to its call, which matters
 * because the agent can issue several calls at once.
 */
export interface ProgressStep {
  step: number;
  kind: "tool_call" | "tool_result" | "thought";
  tool?: string;
  toolCallId?: string;
  args?: Record<string, unknown>;
  summary?: string;
  timestamp?: number;
}

/**
 * Something the agent did to the user's environment (#995).
 *
 * Deliberately NOT a `ProgressStep`. Progress steps are turn-scoped and
 * deduplicated by a monotonic `step` the emitter guarantees; environment
 * events arrive from Aperture's stream with no such number, so folding them in
 * would collide with real steps and reorder the turn's account of itself.
 *
 * The reason this exists at all: the agent loads and selects on its own
 * initiative now, and a graph that rearranges itself with no visible cause is
 * indistinguishable from a bug.
 */
export interface EnvironmentActivity {
  id: number;
  description: string;
}
