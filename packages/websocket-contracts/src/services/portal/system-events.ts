import { z } from "zod";
import { EnvironmentChangeOriginSchema } from "../aperture";

// System event constants - events sent FROM portal TO viewfinder
export const PortalSystemEvents = {
  LOADED_FACTS: "system:loadedFacts",
  UNLOADED_FACTS: "system:unloadedFacts",
  /** Facts the environment holds, rewritten in the graph (#1377). */
  UPDATED_FACTS: "system:updatedFacts",

  SELECTED_ENTITY: "system:selectedEntity",
  SELECTED_NONE: "system:selectedNone",
  SELECTED_FACT: "system:selectedFact",
  DESELECTED_FACT: "system:deselectedFact",

  ENTITIES_CLEARED: "system:entitiesCleared",
  STATE_INITIALIZED: "system:stateInitialized",
  STATE_CHANGED: "system:stateChanged",
  LOADED_MODELS: "system:loadedModels",
  UNLOADED_MODELS: "system:unloadedModels",
  UPDATE_CATEGORY_DESCENDANTS_CACHE: "system:updateCategoryDescendantsCache",
  CHAT_FINAL_ANSER: "portal:finalAnswer",
  // NOUS Events
  NOUS_CHAT_RESPONSE: "system:nousChatResponse",
  NOUS_CHAT_ERROR: "system:nousChatError",
  /** Declared by #987, forwarded by #989. See NOUSChatProgressEventSchema. */
  NOUS_CHAT_PROGRESS: "system:nousChatProgress",
  NOUS_AI_RESPONSE: "system:nousAiResponse",
  NOUS_AI_ERROR: "system:nousAiError",
  NOUS_CONNECTION_STATUS: "system:nousConnectionStatus",
} as const;

// Event payload schemas
//
// ⚠ These are documentation, not enforcement: nothing validates a forwarded
// system event against them at runtime, and several have drifted from the wire
// (Aperture emits `factUids`/`modelUids` and `entityUid`, plus `userId` and
// `environmentId` on every one). Reconciling that drift is not #995's business,
// but do not read the shapes below as authoritative — check the emitter in
// `aperture.gateway.ts`. The one field #995 adds, `origin`, is carried on the
// wire for real.

/**
 * Present on the environment-change events so a client can attribute the
 * change. Absence is unknown/legacy, not an implicit user attribution — see
 * EnvironmentChangeOriginSchema.
 */
export const LoadedFactsEventSchema = z.object({
  facts: z.array(z.any()), // Facts will be typed more specifically later
  origin: EnvironmentChangeOriginSchema.optional(),
});

export const UnloadedFactsEventSchema = z.object({
  fact_uids: z.array(z.union([z.string(), z.number()])),
  origin: EnvironmentChangeOriginSchema.optional(),
});

/**
 * Facts the environment already held, as they now read after the graph
 * rewrote them (an edit, a rename, a collection update, #1377), whoever made
 * the change: replace them by `fact_uid`. A cascade, so no `origin`.
 */
export const UpdatedFactsEventSchema = z.object({
  facts: z.array(z.any()),
});

export const SelectedEntityEventSchema = z.object({
  uid: z.union([z.string(), z.number()]),
  userId: z.string().optional(),
  origin: EnvironmentChangeOriginSchema.optional(),
});

export const SelectedFactEventSchema = z.object({
  uid: z.union([z.string(), z.number()]),
  userId: z.string().optional(),
  origin: EnvironmentChangeOriginSchema.optional(),
});

export const SelectedNoneEventSchema = z.object({
  userId: z.string().optional(),
  origin: EnvironmentChangeOriginSchema.optional(),
});

export const EntitiesClearedEventSchema = z.object({
  userId: z.string().optional(),
  origin: EnvironmentChangeOriginSchema.optional(),
});

export const StateInitializedEventSchema = z.object({
  mainstate: z.string(),
  state: z.any(),
});

export const StateChangedEventSchema = z.object({
  mainstate: z.string(),
  state: z.any(),
});

export const LoadedModelsEventSchema = z.object({
  models: z.array(
    z.object({
      uid: z.union([z.string(), z.number()]),
      // Additional model properties as needed
    }),
  ),
});

export const UnloadedModelsEventSchema = z.object({
  model_uids: z.array(z.union([z.string(), z.number()])),
});

export const UpdateCategoryDescendantsCacheEventSchema = z.object({
  // Category cache update event payload
});

// NOUS Event Schemas
export const NOUSChatResponseEventSchema = z.object({
  response: z.string(),
  requestId: z.string().optional(),
  metadata: z.object({
    user_id: z.string().optional(),
    processed_at: z.number(),
    status: z.string(),
    context: z.record(z.string(), z.unknown()).optional(),
  }),
});

export const NOUSChatErrorEventSchema = z.object({
  error: z.string(),
  requestId: z.string().optional(),
  timestamp: z.number().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Portal's forward of a NOUS agent progress step. Declared by #987, forwarded
 * by #989 — mirrors `ChatProgressEventSchema` in `services/nous.ts`.
 */
export const NOUSChatProgressEventSchema = z.object({
  requestId: z.string(),
  step: z.number().int().positive(),
  kind: z.enum(["tool_call", "tool_result", "thought"]),
  tool: z.string().optional(),
  toolCallId: z.string().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
  summary: z.string().optional(),
  timestamp: z.number(),
});

export const NOUSAIResponseEventSchema = z.object({
  response: z.string(),
  metadata: z.object({
    generated_at: z.number(),
    context: z.record(z.string(), z.unknown()).optional(),
  }),
});

export const NOUSAIErrorEventSchema = z.object({
  error: z.string(),
  timestamp: z.number().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export const NOUSConnectionStatusEventSchema = z.object({
  message: z.string(),
  timestamp: z.number(),
  connected: z.boolean().optional(),
});

// Type exports
export type LoadedFactsEvent = z.infer<typeof LoadedFactsEventSchema>;
export type UnloadedFactsEvent = z.infer<typeof UnloadedFactsEventSchema>;
export type UpdatedFactsEvent = z.infer<typeof UpdatedFactsEventSchema>;
export type SelectedEntityEvent = z.infer<typeof SelectedEntityEventSchema>;
export type SelectedFactEvent = z.infer<typeof SelectedFactEventSchema>;
export type SelectedNoneEvent = z.infer<typeof SelectedNoneEventSchema>;
export type EntitiesClearedEvent = z.infer<typeof EntitiesClearedEventSchema>;
export type StateInitializedEvent = z.infer<typeof StateInitializedEventSchema>;
export type StateChangedEvent = z.infer<typeof StateChangedEventSchema>;
export type LoadedModelsEvent = z.infer<typeof LoadedModelsEventSchema>;
export type UnloadedModelsEvent = z.infer<typeof UnloadedModelsEventSchema>;
export type UpdateCategoryDescendantsCacheEvent = z.infer<
  typeof UpdateCategoryDescendantsCacheEventSchema
>;
export type NOUSChatResponseEvent = z.infer<typeof NOUSChatResponseEventSchema>;
export type NOUSChatErrorEvent = z.infer<typeof NOUSChatErrorEventSchema>;
export type NOUSChatProgressEvent = z.infer<typeof NOUSChatProgressEventSchema>;
export type NOUSAIResponseEvent = z.infer<typeof NOUSAIResponseEventSchema>;
export type NOUSAIErrorEvent = z.infer<typeof NOUSAIErrorEventSchema>;
export type NOUSConnectionStatusEvent = z.infer<
  typeof NOUSConnectionStatusEventSchema
>;

// Event type union
export type PortalSystemEventType =
  (typeof PortalSystemEvents)[keyof typeof PortalSystemEvents];
