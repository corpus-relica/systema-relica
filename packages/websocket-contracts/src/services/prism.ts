import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../base";

// =====================================================
// PRISM SETUP STATUS CONTRACT
// =====================================================

/**
 * Setup status data structure
 */
export const SetupStatusSchema = z.object({
  status: z.string(),
  stage: z.string().nullable(),
  message: z.string(),
  progress: z.number().min(0).max(100),
  error: z.string().optional(),
  timestamp: z.string(),
});

export type SetupStatus = z.infer<typeof SetupStatusSchema>;

/**
 * Get Setup Status Request
 */
export const GetSetupStatusRequestSchema = BaseRequestSchema.extend({
  service: z.literal("prism"),
  action: z.literal("setup/get-status"),
  payload: z.undefined().optional(), // No payload needed
});

export type GetSetupStatusRequest = z.infer<typeof GetSetupStatusRequestSchema>;

/**
 * Get Setup Status Response
 */
export const GetSetupStatusResponseSchema = BaseResponseSchema.extend({
  data: SetupStatusSchema.optional(),
});

export type GetSetupStatusResponse = z.infer<
  typeof GetSetupStatusResponseSchema
>;

// =====================================================
// PRISM RESET SYSTEM CONTRACT
// =====================================================

/**
 * Reset System Request
 */
export const ResetSystemRequestSchema = BaseRequestSchema.extend({
  service: z.literal("prism"),
  action: z.literal("setup/reset-system"),
  payload: z.undefined().optional(),
});

export type ResetSystemRequest = z.infer<typeof ResetSystemRequestSchema>;

/**
 * Reset System Response
 */
export const ResetSystemResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      message: z.string(),
      errors: z.array(z.string()).optional(),
      timestamp: z.string(),
    })
    .optional(),
});

export type ResetSystemResponse = z.infer<typeof ResetSystemResponseSchema>;

// =====================================================
// PRISM CACHE REBUILD CONTRACT
// =====================================================

/**
 * Cache rebuild status data structure
 */
export const CacheRebuildStatusSchema = z.object({
  status: z.enum(["idle", "rebuilding", "complete", "error"]),
  progress: z.number().min(0).max(100),
  message: z.string().optional(),
  error: z.string().optional(),
});

export type CacheRebuildStatus = z.infer<typeof CacheRebuildStatusSchema>;

/**
 * Rebuild Cache Request
 */
export const RebuildCacheRequestSchema = BaseRequestSchema.extend({
  service: z.literal("prism"),
  action: z.literal("cache/rebuild"),
  payload: z.undefined().optional(), // No payload needed
});

export type RebuildCacheRequest = z.infer<typeof RebuildCacheRequestSchema>;

/**
 * Rebuild Cache Response
 */
export const RebuildCacheResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      message: z.string(),
      status: CacheRebuildStatusSchema,
    })
    .optional(),
});

export type RebuildCacheResponse = z.infer<typeof RebuildCacheResponseSchema>;

/**
 * Get Cache Status Request
 */
export const GetCacheStatusRequestSchema = BaseRequestSchema.extend({
  service: z.literal("prism"),
  action: z.literal("cache/get-status"),
  payload: z.undefined().optional(),
});

export type GetCacheStatusRequest = z.infer<typeof GetCacheStatusRequestSchema>;

/**
 * Get Cache Status Response
 */
export const GetCacheStatusResponseSchema = BaseResponseSchema.extend({
  data: CacheRebuildStatusSchema.optional(),
});

export type GetCacheStatusResponse = z.infer<
  typeof GetCacheStatusResponseSchema
>;

// =====================================================
// PRISM SETUP STATUS BROADCAST EVENT
// =====================================================

/**
 * Setup Status Broadcast Event - sent to all connected clients when setup state changes
 */
export const SetupStatusBroadcastEventSchema = z.object({
  type: z.literal("setup-status-update"),
  data: SetupStatusSchema,
});

export type SetupStatusBroadcastEvent = z.infer<
  typeof SetupStatusBroadcastEventSchema
>;

/**
 * Cache Status Broadcast Event - sent to all connected clients when cache rebuild state changes
 */
export const CacheStatusBroadcastEventSchema = z.object({
  type: z.literal("cache-status-update"),
  data: CacheRebuildStatusSchema,
});

export type CacheStatusBroadcastEvent = z.infer<
  typeof CacheStatusBroadcastEventSchema
>;

// =====================================================
// PRISM SERVICE ACTIONS
// =====================================================

/**
 * All supported Prism WebSocket topics/actions
 * These are the actual topic strings used by both Portal and Prism
 */
export const PrismActions = {
  GET_SETUP_STATUS: "setup/get-status",
  START_SETUP: "setup/start",
  CREATE_USER: "setup/create-user",
  RESET_SYSTEM: "setup/reset-system",
  IMPORT_DATA: "setup/import-data",
  REBUILD_CACHE: "cache/rebuild",
  GET_CACHE_STATUS: "cache/get-status",
} as const;

/**
 * Prism broadcast events
 */
export const PrismEvents = {
  SETUP_STATUS_UPDATE: "setup-status-update",
  CACHE_STATUS_UPDATE: "cache-status-update",
} as const;

export type PrismActionType = (typeof PrismActions)[keyof typeof PrismActions];

/**
 * Prism request message discriminated union
 */
export const PrismRequestSchema = z.discriminatedUnion("action", [
  GetSetupStatusRequestSchema,
  ResetSystemRequestSchema,
  RebuildCacheRequestSchema,
  GetCacheStatusRequestSchema,
  // Add other Prism requests here as we implement them
]);

export type PrismRequest = z.infer<typeof PrismRequestSchema>;

/**
 * Prism response message discriminated union
 */
export const PrismResponseSchema = z.union([
  GetSetupStatusResponseSchema,
  ResetSystemResponseSchema,
  RebuildCacheResponseSchema,
  GetCacheStatusResponseSchema,
  // Add other Prism responses here as we implement them
]);

export type PrismResponse = z.infer<typeof PrismResponseSchema>;

// =====================================================
// PRISM EVENT EXPORTS
// =====================================================

export type PrismEventType = (typeof PrismEvents)[keyof typeof PrismEvents];
