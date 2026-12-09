import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { uidSchema } from "@relica/types";

// =====================================================
// LINEAGE MESSAGE TYPES
// =====================================================

/**
 * Lineage query data structure
 */
export const LineageQueryMessageSchema = z.object({
  uid: uidSchema,
});

export type LineageQueryMessage = z.infer<typeof LineageQueryMessageSchema>;

// =====================================================
// LINEAGE GET CONTRACT
// =====================================================

export const LineageGetRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("lineage:get"),
  payload: LineageQueryMessageSchema,
});

export type LineageGetRequest = z.infer<typeof LineageGetRequestSchema>;

export const LineageGetResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    data: z.array(uidSchema), // Array of entity UIDs in lineage order
  }),
});

export type LineageGetResponse = z.infer<typeof LineageGetResponseSchema>;

// =====================================================
// CORE-SAMPLE GET CONTRACT
// =====================================================

/**
 * The facts of one relation type with a kind or one of its supertypes on
 * either end (#1251), each once, read in the caller's collections (#1173):
 * an empty list sees nothing. Which end plays which role is the caller's to
 * read from the fact's phrase (#1248).
 */
export const CoreSampleQueryMessageSchema = z.object({
  uid: uidSchema,
  relTypeUid: uidSchema,
  visibleCollections: z.array(uidSchema),
});

export const CoreSampleGetRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("lineage:get-core-sample"),
  payload: CoreSampleQueryMessageSchema,
});

export type CoreSampleGetRequest = z.infer<typeof CoreSampleGetRequestSchema>;

export const CoreSampleGetResponseSchema = BaseResponseSchema.extend({
  data: z.array(z.object({})), // Array of facts in the core sample
});

export type CoreSampleGetResponse = z.infer<typeof CoreSampleGetResponseSchema>;

// =====================================================
// LINEAGE SERVICE ACTIONS
// =====================================================

export const LineageActions = {
  GET: "lineage:get",
  GET_CORE_SAMPLE: "lineage:get-core-sample",
} as const;

export type LineageActionType =
  (typeof LineageActions)[keyof typeof LineageActions];

// =====================================================
// LINEAGE EVENTS
// =====================================================

export const LineageEvents = {
  RETRIEVED: "lineage:retrieved",
  ERROR: "lineage:error",
} as const;

export type LineageEventType =
  (typeof LineageEvents)[keyof typeof LineageEvents];
