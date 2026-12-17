import { describe, it, expect } from "@jest/globals";
import {
  NOUSActions,
  NOUSEvents,
  ProcessChatInputRequestSchema,
  NOUSCallerAuthSchema,
  ChatResponseSchema,
  ChatErrorEventSchema,
  ChatProgressEventSchema,
  EMBED_MAX_TEXTS_PER_REQUEST,
  NOUSEmbedRequestSchema,
  NOUSEmbedResponseSchema,
} from "../nous";
import { PortalSystemEvents } from "../portal/system-events";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A chat request in the shape Portal sent before #987 — no auth, no requestId. */
function makeLegacyChatRequest(overrides: Record<string, unknown> = {}) {
  return {
    message: "what is a physical object?",
    userId: "42",
    context: {
      environmentId: "env-1",
      timestamp: 1_700_000_000_000,
      metadata: { source: "viewfinder" },
    },
    ...overrides,
  };
}

/** A three-segment string of the shape Portal will forward. */
const FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOiI0MiJ9.c2lnbmF0dXJl";

// ---------------------------------------------------------------------------
// Actions and events
// ---------------------------------------------------------------------------

describe("NOUS actions and events", () => {
  it("keeps the chat action name the Python server subscribes to", () => {
    expect(NOUSActions.CHAT_PROCESS_INPUT).toBe("process-chat-input");
  });

  it("keeps the chat response and error event names", () => {
    expect(NOUSEvents.CHAT_RESPONSE).toBe("nous.chat/response");
    expect(NOUSEvents.CHAT_ERROR).toBe("nous.chat/error");
  });
});

// ---------------------------------------------------------------------------
// Wire compatibility — the load-bearing guarantee of this PR
// ---------------------------------------------------------------------------

describe("ProcessChatInputRequestSchema wire compatibility", () => {
  // The NOUS Python handler reads message/userId/context and ignores unknown
  // keys, so PR 1 can add fields. What it must NOT do is make them required —
  // the existing chat round-trip has to keep working until #988/#989 land.
  it("parses a pre-#987 payload with no auth and no requestId", () => {
    const result = ProcessChatInputRequestSchema.safeParse(
      makeLegacyChatRequest(),
    );

    expect(result.success).toBe(true);
  });

  it("parses a minimal payload with neither context nor the new fields", () => {
    const result = ProcessChatInputRequestSchema.safeParse({
      message: "hello",
      userId: "42",
    });

    expect(result.success).toBe(true);
  });

  it("still rejects the pre-existing required fields", () => {
    expect(
      ProcessChatInputRequestSchema.safeParse({ userId: "42" }).success,
    ).toBe(false);
    expect(
      ProcessChatInputRequestSchema.safeParse({ message: "hello" }).success,
    ).toBe(false);
    expect(
      ProcessChatInputRequestSchema.safeParse(
        makeLegacyChatRequest({ message: "" }),
      ).success,
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// On-behalf-of credential
// ---------------------------------------------------------------------------

describe("on-behalf-of credential", () => {
  it("accepts a request carrying the caller JWT and a correlation id", () => {
    const result = ProcessChatInputRequestSchema.safeParse(
      makeLegacyChatRequest({
        auth: { jwt: FAKE_JWT },
        requestId: "req-abc-123",
      }),
    );

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.auth?.jwt).toBe(FAKE_JWT);
      expect(result.data.requestId).toBe("req-abc-123");
    }
  });

  it("rejects an empty JWT rather than forwarding a blank credential", () => {
    expect(NOUSCallerAuthSchema.safeParse({ jwt: "" }).success).toBe(false);
    expect(NOUSCallerAuthSchema.safeParse({}).success).toBe(false);
  });

  it("rejects an empty correlation id", () => {
    const result = ProcessChatInputRequestSchema.safeParse(
      makeLegacyChatRequest({ requestId: "" }),
    );

    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Response correlation
// ---------------------------------------------------------------------------

describe("response correlation", () => {
  it("carries requestId on a chat response", () => {
    const result = ChatResponseSchema.safeParse({
      response: "A physical object is ...",
      requestId: "req-abc-123",
      metadata: { processed_at: 1_700_000_000_000, status: "ok" },
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.requestId).toBe("req-abc-123");
    }
  });

  it("carries requestId on a chat error", () => {
    const result = ChatErrorEventSchema.safeParse({
      error: "agent failed",
      requestId: "req-abc-123",
      timestamp: 1_700_000_000_000,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.requestId).toBe("req-abc-123");
    }
  });

  // Portal falls back to broadcast when it cannot correlate, so an
  // uncorrelated response must remain parseable rather than blowing up.
  it("parses a response with no requestId", () => {
    expect(
      ChatResponseSchema.safeParse({
        response: "hello",
        metadata: { processed_at: 1, status: "ok" },
      }).success,
    ).toBe(true);
    expect(ChatErrorEventSchema.safeParse({ error: "boom" }).success).toBe(
      true,
    );
  });
});

// ---------------------------------------------------------------------------
// Progress events — declared here, emitted by #989
// ---------------------------------------------------------------------------

describe("agent progress events", () => {
  it("declares the action and the Portal forward name", () => {
    expect(NOUSEvents.CHAT_PROGRESS).toBe("nous.chat/progress");
    expect(PortalSystemEvents.NOUS_CHAT_PROGRESS).toBe(
      "system:nousChatProgress",
    );
  });

  it("accepts a tool_call step", () => {
    const result = ChatProgressEventSchema.safeParse({
      requestId: "req-abc-123",
      step: 1,
      kind: "tool_call",
      tool: "get_entity_category",
      toolCallId: "call_0",
      args: { uid: "730044" },
      timestamp: 1_700_000_000_000,
    });

    expect(result.success).toBe(true);
  });

  it("accepts a tool_result step pairing back to its call", () => {
    const result = ChatProgressEventSchema.safeParse({
      requestId: "req-abc-123",
      step: 2,
      kind: "tool_result",
      tool: "get_entity_category",
      toolCallId: "call_0",
      summary: "physical object",
      timestamp: 1_700_000_000_001,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      // toolCallId is what lets a client match a result to its call when the
      // agent issues several in one step.
      expect(result.data.toolCallId).toBe("call_0");
    }
  });

  it("accepts a thought step with no tool attached", () => {
    const result = ChatProgressEventSchema.safeParse({
      requestId: "req-abc-123",
      step: 3,
      kind: "thought",
      summary: "Checking the specialization hierarchy next.",
      timestamp: 1_700_000_000_002,
    });

    expect(result.success).toBe(true);
  });

  it("requires correlation, a positive step number, and a known kind", () => {
    const base = {
      requestId: "req-abc-123",
      step: 1,
      kind: "thought" as const,
      timestamp: 1,
    };

    expect(
      ChatProgressEventSchema.safeParse({ ...base, requestId: undefined })
        .success,
    ).toBe(false);
    expect(
      ChatProgressEventSchema.safeParse({ ...base, step: 0 }).success,
    ).toBe(false);
    expect(
      ChatProgressEventSchema.safeParse({ ...base, step: 1.5 }).success,
    ).toBe(false);
    expect(
      ChatProgressEventSchema.safeParse({ ...base, kind: "sidequest" }).success,
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Embed (#962)
// ---------------------------------------------------------------------------

describe("embed contract", () => {
  it("keeps the action name the Python server subscribes to", () => {
    expect(NOUSActions.EMBED).toBe("nous.ai/embed");
  });

  it("defaults inputType to document", () => {
    const parsed = NOUSEmbedRequestSchema.parse({ texts: ["car"] });
    expect(parsed.inputType).toBe("document");
  });

  it("refuses an empty list, an empty text, and more than the cap", () => {
    expect(NOUSEmbedRequestSchema.safeParse({ texts: [] }).success).toBe(false);
    expect(
      NOUSEmbedRequestSchema.safeParse({ texts: ["car", ""] }).success,
    ).toBe(false);
    const tooMany = Array.from(
      { length: EMBED_MAX_TEXTS_PER_REQUEST + 1 },
      (_, i) => `text ${i}`,
    );
    expect(NOUSEmbedRequestSchema.safeParse({ texts: tooMany }).success).toBe(
      false,
    );
  });

  it("refuses an unknown inputType", () => {
    expect(
      NOUSEmbedRequestSchema.safeParse({ texts: ["car"], inputType: "passage" })
        .success,
    ).toBe(false);
  });

  it("reads a success with vectors, the model id and truncated indices", () => {
    const result = NOUSEmbedResponseSchema.safeParse({
      ok: true,
      vectors: [[0.6, 0.8]],
      model: "openai/text-embedding-3-large@1536",
      dimensions: 2,
      truncated: [],
    });
    expect(result.success).toBe(true);
  });

  it("reads a failure as data with a code", () => {
    const result = NOUSEmbedResponseSchema.safeParse({
      ok: false,
      code: "not_configured",
      message: "OPENAI_API_KEY is not set",
    });
    expect(result.success).toBe(true);
    expect(
      NOUSEmbedResponseSchema.safeParse({
        ok: false,
        code: "timeout",
        message: "x",
      }).success,
    ).toBe(false);
  });

  it("has no top-level `data` field, which the socket client would unwrap", () => {
    for (const option of NOUSEmbedResponseSchema.options) {
      expect(Object.keys(option.shape)).not.toContain("data");
    }
  });
});
