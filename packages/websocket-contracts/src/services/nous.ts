import { z } from "zod";
import {
  EvidenceCardSchema,
  RESOLVE_MAX_CANDIDATES,
  RESOLVE_MAX_MENTIONS,
  ResolveMentionSchema,
  ResolveVerdictSchema,
} from "./archivist/resolve";
import { HybridSearchRetrievalSchema } from "./archivist/search";
import {
  SUGGEST_SUPERTYPE_MAX_CANDIDATES,
  SUGGEST_SUPERTYPE_MAX_CONCEPTS,
  SuggestSupertypeStatusSchema,
} from "./archivist/suggest-supertype";

// NOUS WebSocket Actions - direct event names matching Python server
export const NOUSActions = {
  CHAT_PROCESS_INPUT: "process-chat-input",
  AI_GENERATE_RESPONSE: "generate-response",
  SYSTEM_PING: "ping",
  CHAT_CLEAR_HISTORY: "nous.chat/clear-history",
  CONJURE_DEFINITION: "conjure-definition",
  /** Proposals for a modelling session's current step (#1170). */
  SESSION_SUGGEST: "nous.session/suggest",
  /** Texts → unit-length vectors; stateless, reads no graph data (#962). */
  EMBED: "nous.ai/embed",
  /** Mention + candidates' evidence cards → a verdict; stateless, reads no graph data (#1309). */
  JUDGE: "nous.ai/judge",
  /** New concepts + the caller's 1146 spine → candidate parents; stateless, reads no graph data (#1427). */
  PLACE: "nous.ai/place",
} as const;

// NOUS WebSocket Events - server emission events
export const NOUSEvents = {
  CHAT_RESPONSE: "nous.chat/response",
  CHAT_ERROR: "nous.chat/error",
  /** Declared by #987, emitted by #989. See ChatProgressEventSchema. */
  CHAT_PROGRESS: "nous.chat/progress",
  AI_RESPONSE: "nous.ai/response",
  AI_ERROR: "nous.ai/error",
  CONNECTION_STATUS: "connection",
  /** The answer to SESSION_SUGGEST, routed by requestId (#1170). */
  SESSION_SUGGESTIONS: "nous.session/suggestions",
} as const;

/**
 * The requesting user's credential, forwarded so NOUS can act on-behalf-of them
 * rather than as a shared service identity. See ADR-026.
 *
 * `jwt` is the enriched access token Portal already validated for the socket —
 * claims-carrying, so it populates `visibleCollections` when presented to
 * Portal's REST guard. Portal refuses to forward anything else (guest sessions,
 * `srt_` machine tokens), because those validate to a claim-less principal and
 * would make every downstream read silently return empty.
 */
export const NOUSCallerAuthSchema = z.object({
  jwt: z.string().min(1, "JWT is required"),
});

// Request Schemas
export const ProcessChatInputRequestSchema = z.object({
  message: z.string().min(1, "Message cannot be empty"),
  userId: z.string().min(1, "User ID is required"),
  context: z
    .object({
      environmentId: z.string().optional(),
      timestamp: z.number().optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
  /**
   * Optional in the schema, mandatory in Portal's send path. Optional here so a
   * pre-#987 payload still parses — the existing round-trip must not break
   * before the NOUS side consumes these fields (#988/#989).
   */
  auth: NOUSCallerAuthSchema.optional(),
  /**
   * Portal-minted correlation id, echoed on the response so the reply can be
   * routed to the one client that asked instead of broadcast to every socket.
   *
   * Rides inside `payload`, NOT the message envelope: `BaseMessage.correlationId`
   * is never populated by `BaseWebSocketClient.sendRequestMessage` and would not
   * reach the Python handler.
   */
  requestId: z.string().min(1).optional(),
});

export const GenerateResponseRequestSchema = z.object({
  prompt: z.string().min(1, "Prompt cannot be empty"),
  context: z
    .object({
      environmentId: z.string().optional(),
      userId: z.string().optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
});

export const PingRequestSchema = z.object({
  timestamp: z.number().optional(),
});

export const ConjureDefinitionRequestSchema = z.object({
  supertypeUID: z.number().min(1, "Supertype UID must be a positive number"),
  newKindName: z.string().min(1, "New kind name is required"),
  /**
   * A supertype the caller is still defining, not in the DB yet (#1111): it
   * sits directly under `supertypeUID`, and the suggestion is for
   * `newKindName` under it, e.g. a value of a new aspect kind. Its
   * definition is the "that …" clause, empty when not given yet.
   */
  newSupertype: z
    .object({ name: z.string().min(1), definition: z.string() })
    .optional(),
  /**
   * The caller's own credential (#988). Definition generation reads the
   * supertype's specialization hierarchy, and once that read goes through
   * Portal instead of straight at Archivist it needs an identity to read as.
   *
   * Optional in the schema, mandatory in Portal's send path — same shape as
   * the chat request, so a pre-#988 payload still parses.
   */
  auth: NOUSCallerAuthSchema.optional(),
});

/**
 * Proposals for a modelling session's current step (#1170). Portal reads the
 * view model from Clarity2 as the session's owner and sends it here; NOUS
 * reads the graph as that user (`auth`) and answers asynchronously with
 * SESSION_SUGGESTIONS carrying the same `requestId`. It proposes; it sets
 * nothing.
 */
export const NOUSSessionSuggestRequestSchema = z.object({
  requestId: z.string().min(1),
  userId: z.string().min(1),
  sessionId: z.string().min(1),
  /** The session's StepViewModel (@relica/types), as Clarity2 returned it. */
  viewModel: z.record(z.string(), z.unknown()),
  auth: NOUSCallerAuthSchema,
});

/**
 * The most texts one embed request may carry (#962). A 1536-dimension vector
 * is about 15 KB of JSON at 8 decimals, so 256 keeps a reply near 4 MB; a
 * backfill sends its texts in batches of this size.
 */
export const EMBED_MAX_TEXTS_PER_REQUEST = 256;

/**
 * Turn texts into vectors (#962). Stateless: NOUS knows nothing about what the
 * texts are, reads no graph data and checks no scope, so callers (Archivist)
 * call it directly rather than through Portal (ADR-026 "Scope Clarification").
 * Provider, model and dimension are NOUS's configuration, never the caller's.
 *
 * `inputType` says whether the texts are search queries or the documents being
 * searched; some providers embed the two differently (OpenAI doesn't, and
 * ignores it).
 */
export const NOUSEmbedRequestSchema = z.object({
  texts: z
    .array(z.string().min(1, "An empty text can't be embedded"))
    .min(1, "At least one text is required")
    .max(EMBED_MAX_TEXTS_PER_REQUEST),
  inputType: z.enum(["query", "document"]).default("document"),
});

/**
 * NOUS's answer to EMBED, returned as the ack. A failure is DATA, not a
 * rejection, so the caller can tell a missing key from bad input (a
 * `success:false` ack would reach it as a bare message). No field is named
 * `data`: `BaseWebSocketClient` resolves `response.data || response`.
 */
export const NOUSEmbedResponseSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** One unit-length vector per text, in the order of `texts`. */
    vectors: z.array(z.array(z.number())),
    /** Provider, model and dimension, e.g. `openai/text-embedding-3-large@1536`; store it with each vector. */
    model: z.string().min(1),
    dimensions: z.number().int().positive(),
    /** Indices of texts NOUS cut before embedding because they were too long. */
    truncated: z.array(z.number().int().nonnegative()),
  }),
  z.object({
    ok: z.literal(false),
    /**
     * - `not_configured`: NOUS has no key (or no provider) for embeddings
     * - `invalid`: the request broke the schema; retrying won't help
     * - `provider_error`: the provider failed or timed out; may pass later
     */
    code: z.enum(["not_configured", "invalid", "provider_error"]),
    message: z.string(),
  }),
]);

/**
 * Judge resolve's candidates (#1309). Stateless like EMBED: Archivist sends the
 * mention and the evidence cards it already read under the caller's scope, and
 * NOUS reads no graph data, checks no scope and holds no credential (ADR-026
 * "Scope Clarification"). The judge model, its cut-off and the verdict rules
 * are NOUS's, so #1310 calibrates them in one place.
 *
 * One item per mention; `retrieval` is the mention's search, so the judge never
 * answers `probably-new` when meaning search was unavailable.
 */
export const NOUSJudgeItemSchema = z.object({
  mention: ResolveMentionSchema,
  candidates: z.array(EvidenceCardSchema).max(RESOLVE_MAX_CANDIDATES),
  retrieval: HybridSearchRetrievalSchema,
});

export const NOUSJudgeRequestSchema = z.object({
  items: z
    .array(NOUSJudgeItemSchema)
    .min(1, "At least one mention is required")
    .max(RESOLVE_MAX_MENTIONS),
});

/**
 * One item's judgement. `probabilities` has one entry per candidate (by UID)
 * and one for "a new thing" (`uid: null`). `failed` says the judge couldn't
 * answer this item (the verdict is then `ambiguous`).
 */
export const NOUSJudgementSchema = z.object({
  verdict: ResolveVerdictSchema,
  uid: z.number().optional(),
  probability: z.number().optional(),
  probabilities: z.array(
    z.object({ uid: z.number().nullable(), probability: z.number() }),
  ),
  failed: z.string().optional(),
});

/**
 * NOUS's answer to JUDGE, returned as the ack; a failure is DATA, as for EMBED.
 * `calibrated` is true when the model and cut-off are the ones #1310 measured
 * on held-out cases (jev-1.13.0 at 0.75).
 */
export const NOUSJudgeResponseSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** One judgement per item, in the order of `items`. */
    judgements: z.array(NOUSJudgementSchema),
    model: z.string().min(1),
    cutoff: z.number(),
    calibrated: z.boolean(),
  }),
  z.object({
    ok: z.literal(false),
    /**
     * - `not_configured`: NOUS has no key for the judge
     * - `invalid`: the request broke the schema; retrying won't help
     * - `provider_error`: the judge failed or timed out; may pass later
     */
    code: z.enum(["not_configured", "invalid", "provider_error"]),
    message: z.string(),
  }),
]);

/**
 * Place new concepts under existing kinds (#1427). Stateless like JUDGE:
 * Archivist sends the spine it read under the caller's scope (every 1146 fact
 * as `[kind, kind's name, supertype, supertype's name, definition]`, by fact
 * UID), the kinds to leave out with what they orphan (`excluded`: the "to
 * occur" verb tree), and each concept's nearest kinds (`found`, best first,
 * none of them left out). NOUS builds the whole spine first and leaves the
 * excluded kinds out after, as place-eval measured it: pruning the rows first
 * reorders some kinds' subtypes, which changes the questions. NOUS's placer
 * walks the spine with its judge; it reads no graph data and keeps nothing
 * between calls. The questions, thresholds and status rules are NOUS's (ctx
 * `place-eval/`).
 */
export const PLACE_MAX_SPINE_ROWS = 60000;

/** The most nearest kinds sent per concept (place-eval keeps 24). */
export const PLACE_MAX_FOUND = 40;

export const NOUSPlaceSpineRowSchema = z.tuple([
  z.number(),
  z.string(),
  z.number(),
  z.string(),
  z.string(),
]);

export const NOUSPlaceConceptSchema = z.object({
  term: z.string().min(1),
  definition: z.string().min(1),
  found: z.array(z.number()).max(PLACE_MAX_FOUND),
  /** Whether meaning search took part in `found`; never `confident` without it. */
  retrieval: HybridSearchRetrievalSchema,
});

export const NOUSPlaceRequestSchema = z.object({
  concepts: z
    .array(NOUSPlaceConceptSchema)
    .min(1, "At least one concept is required")
    .max(SUGGEST_SUPERTYPE_MAX_CONCEPTS),
  spine: z.array(NOUSPlaceSpineRowSchema).max(PLACE_MAX_SPINE_ROWS),
  excluded: z.array(z.number()).max(20),
});

/**
 * One concept's placement, by UID (Archivist names them and writes the cards).
 * `candidates` are best first. `failed` says the judge couldn't place it (the
 * status is then `review`, with no candidates).
 */
export const NOUSPlacementSchema = z.object({
  status: SuggestSupertypeStatusSchema,
  candidates: z
    .array(
      z.object({
        uid: z.number(),
        probability: z.number(),
        isA: z.number(),
      }),
    )
    .max(SUGGEST_SUPERTYPE_MAX_CANDIDATES),
  confidence: z.number().optional(),
  noneProbability: z.number().optional(),
  category: z.object({ name: z.string(), probability: z.number() }).optional(),
  existsAs: z.array(z.object({ uid: z.number(), probability: z.number() })),
  senseTraps: z.array(z.object({ uid: z.number(), probability: z.number() })),
  failed: z.string().optional(),
});

/** NOUS's answer to PLACE, returned as the ack; a failure is DATA, as for JUDGE. */
export const NOUSPlaceResponseSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** One placement per concept, in the order of `concepts`. */
    placements: z.array(NOUSPlacementSchema),
    model: z.string().min(1),
    cutoff: z.number(),
    calibrated: z.boolean(),
  }),
  z.object({
    ok: z.literal(false),
    code: z.enum(["not_configured", "invalid", "provider_error"]),
    message: z.string(),
  }),
]);

// Response Schemas
export const ChatResponseSchema = z.object({
  response: z.string(),
  /** Echoed from the request so Portal can resolve which client asked. */
  requestId: z.string().optional(),
  metadata: z.object({
    user_id: z.string().optional(),
    processed_at: z.number(),
    status: z.string(),
    context: z.record(z.string(), z.unknown()).optional(),
  }),
});

/**
 * The chat/error event NOUS emits, as distinct from the generic
 * `ErrorResponseSchema` used for request/ack failures. Carries `requestId` for
 * the same routing reason as `ChatResponseSchema`.
 */
export const ChatErrorEventSchema = z.object({
  error: z.string(),
  requestId: z.string().optional(),
  timestamp: z.number().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});

/**
 * One step of an agent run, emitted as it happens so the user sees progress
 * instead of a spinner. DECLARED HERE, EMITTED BY #989 — there is no producer
 * yet; this exists so NOUS and Viewfinder agree on the shape from the start.
 *
 * Shaped against what `create_react_agent` actually surfaces under
 * `astream(stream_mode="updates")`: an `AIMessage` carrying `tool_calls`
 * (`{name, args, id}`), then a `ToolMessage` (`{content, tool_call_id, name}`),
 * and finally an `AIMessage` with no tool calls. Hence:
 *
 * - `tool_call`   — the agent decided to call `tool` with `args`
 * - `tool_result` — that call returned; `summary` is a rendering of the result,
 *                   NOT the raw payload (a cone read can be thousands of facts)
 * - `thought`     — intermediate reasoning text with no tool call attached
 *
 * `toolCallId` is what pairs a `tool_result` back to its `tool_call`; without it
 * a UI cannot match them when the agent issues parallel calls in one step.
 */
export const ChatProgressEventSchema = z.object({
  /** Correlates to the originating request, as with response and error. */
  requestId: z.string(),
  /** Monotonic per request, starting at 1 — lets a client detect gaps. */
  step: z.number().int().positive(),
  kind: z.enum(["tool_call", "tool_result", "thought"]),
  /** Tool name; absent on `thought`. */
  tool: z.string().optional(),
  /** LangChain tool-call id, pairing a result to its call. */
  toolCallId: z.string().optional(),
  /** Arguments the agent passed; present on `tool_call`. */
  args: z.record(z.string(), z.unknown()).optional(),
  /** Human-readable rendering — summarized, never a raw result dump. */
  summary: z.string().optional(),
  timestamp: z.number(),
});

/** NOUS's answer to SESSION_SUGGEST: `suggestions` (StepSuggestions) or `error`. */
export const NOUSSessionSuggestionsEventSchema = z.object({
  requestId: z.string(),
  sessionId: z.string(),
  suggestions: z.record(z.string(), z.unknown()).optional(),
  error: z.string().optional(),
});

export const AIResponseSchema = z.object({
  response: z.string(),
  metadata: z.object({
    generated_at: z.number(),
    context: z.record(z.string(), z.unknown()).optional(),
  }),
});

export const PongResponseSchema = z.object({
  pong: z.boolean(),
  timestamp: z.number(),
});

export const ConjureDefinitionResponseSchema = z.object({
  definition: z.string(),
  metadata: z.object({
    supertypeUID: z.number(),
    newKindName: z.string(),
    generated_at: z.number(),
    model_used: z.string().optional(),
    hierarchy_context: z.array(z.string()).optional(),
  }),
});

export const ChatReceiptAcknowledgmentSchema = z.object({
  success: z.boolean(),
  message: z.string(),
  timestamp: z.number(),
});

export const ErrorResponseSchema = z.object({
  error: z.string(),
  timestamp: z.number().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});

// Type definitions
export type NOUSCallerAuth = z.infer<typeof NOUSCallerAuthSchema>;
export type ChatErrorEvent = z.infer<typeof ChatErrorEventSchema>;
export type ChatProgressEvent = z.infer<typeof ChatProgressEventSchema>;
export type NOUSSessionSuggestRequest = z.infer<
  typeof NOUSSessionSuggestRequestSchema
>;
export type NOUSSessionSuggestionsEvent = z.infer<
  typeof NOUSSessionSuggestionsEventSchema
>;
export type ProcessChatInputRequest = z.infer<
  typeof ProcessChatInputRequestSchema
>;
export type GenerateResponseRequest = z.infer<
  typeof GenerateResponseRequestSchema
>;
export type PingRequest = z.infer<typeof PingRequestSchema>;
export type ConjureDefinitionRequest = z.infer<
  typeof ConjureDefinitionRequestSchema
>;
export type ChatResponse = z.infer<typeof ChatResponseSchema>;
export type AIResponse = z.infer<typeof AIResponseSchema>;
export type PongResponse = z.infer<typeof PongResponseSchema>;
export type ConjureDefinitionResponse = z.infer<
  typeof ConjureDefinitionResponseSchema
>;
export type ChatReceiptAcknowledgment = z.infer<
  typeof ChatReceiptAcknowledgmentSchema
>;
export type NOUSErrorResponse = z.infer<typeof ErrorResponseSchema>;
export type NOUSEmbedRequest = z.input<typeof NOUSEmbedRequestSchema>;
export type NOUSEmbedResponse = z.infer<typeof NOUSEmbedResponseSchema>;
export type NOUSJudgeItem = z.infer<typeof NOUSJudgeItemSchema>;
export type NOUSJudgeRequest = z.input<typeof NOUSJudgeRequestSchema>;
export type NOUSJudgement = z.infer<typeof NOUSJudgementSchema>;
export type NOUSJudgeResponse = z.infer<typeof NOUSJudgeResponseSchema>;
export type NOUSPlaceSpineRow = z.infer<typeof NOUSPlaceSpineRowSchema>;
export type NOUSPlaceConcept = z.infer<typeof NOUSPlaceConceptSchema>;
export type NOUSPlaceRequest = z.input<typeof NOUSPlaceRequestSchema>;
export type NOUSPlacement = z.infer<typeof NOUSPlacementSchema>;
export type NOUSPlaceResponse = z.infer<typeof NOUSPlaceResponseSchema>;

// Union types for convenience
export type NOUSRequest =
  | ProcessChatInputRequest
  | GenerateResponseRequest
  | PingRequest
  | ConjureDefinitionRequest;
export type NOUSResponse =
  | ChatResponse
  | AIResponse
  | PongResponse
  | ConjureDefinitionResponse
  | ChatReceiptAcknowledgment
  | NOUSErrorResponse;
