import { z } from 'zod';
import { BaseRequestSchema, BaseResponseSchema } from '../../base';

// =====================================================
// METHOD RUNTIME TYPES
// =====================================================

/**
 * Parameter definition for a method
 */
export const ParamDefSchema = z.object({
  name: z.string(),
  type: z.string(),
  required: z.boolean(),
  description: z.string().optional(),
});

export type ParamDef = z.infer<typeof ParamDefSchema>;

/**
 * A single declared return entry for a method definition.
 */
export const MethodReturnEntrySchema = z.object({
  key: z.string(),
  description: z.string().optional(),
});

export type MethodReturnEntry = z.infer<typeof MethodReturnEntrySchema>;

/**
 * Method info returned by list/resolve operations
 */
export const MethodInfoSchema = z.object({
  name: z.string(),
  definedOn: z.number(),
  params: z.array(ParamDefSchema),
  inherited: z.boolean(),
  description: z.string().optional(),
  returns: z.array(MethodReturnEntrySchema).optional(),
});

export type MethodInfo = z.infer<typeof MethodInfoSchema>;

// =====================================================
// METHOD INVOKE CONTRACT
// =====================================================

export const MethodInvokeRequestSchema = BaseRequestSchema.extend({
  service: z.literal('archivist'),
  action: z.literal('method:invoke'),
  payload: z.object({
    entityUid: z.number(),
    methodName: z.string(),
    params: z.record(z.string(), z.unknown()).optional(),
    visibleCollections: z.array(z.number()).optional(),
    defaultCollectionId: z.number().nullable().optional(),
    collectionUid: z.number().nullable().optional(),
  }),
});

export type MethodInvokeRequest = z.infer<typeof MethodInvokeRequestSchema>;

export const MethodInvokeResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    createdFacts: z.array(z.number()).optional(),
    deletedFacts: z.array(z.number()).optional(),
    entityUid: z.number().optional(),
    returnMap: z.record(
      z.string(),
      z.union([z.number(), z.array(z.number())]),
    ).optional(),
  }).passthrough().optional(),
});

export type MethodInvokeResponse = z.infer<typeof MethodInvokeResponseSchema>;

// =====================================================
// METHOD LIST CONTRACT
// =====================================================

export const MethodListRequestSchema = BaseRequestSchema.extend({
  service: z.literal('archivist'),
  action: z.literal('method:list'),
  payload: z.object({
    entityUid: z.number(),
  }),
});

export type MethodListRequest = z.infer<typeof MethodListRequestSchema>;

export const MethodListResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    entityUid: z.number(),
    methods: z.array(MethodInfoSchema),
  }).optional(),
});

export type MethodListResponse = z.infer<typeof MethodListResponseSchema>;

// =====================================================
// METHOD RESOLVE CONTRACT
// =====================================================

export const MethodResolveRequestSchema = BaseRequestSchema.extend({
  service: z.literal('archivist'),
  action: z.literal('method:resolve'),
  payload: z.object({
    entityUid: z.number(),
    methodName: z.string(),
  }),
});

export type MethodResolveRequest = z.infer<typeof MethodResolveRequestSchema>;

export const MethodResolveResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    entityUid: z.number(),
    methodName: z.string(),
    resolvedFrom: z.number(),
    chain: z.array(z.number()),
    params: z.array(ParamDefSchema),
  }).optional(),
});

export type MethodResolveResponse = z.infer<typeof MethodResolveResponseSchema>;

// =====================================================
// METHOD RUNTIME ACTIONS
// =====================================================

export const MethodActions = {
  INVOKE: 'method:invoke',
  LIST: 'method:list',
  RESOLVE: 'method:resolve',
} as const;

export type MethodActionType = typeof MethodActions[keyof typeof MethodActions];

// =====================================================
// METHOD RUNTIME EVENTS
// =====================================================

export const MethodEvents = {
  INVOKED: 'method:invoked',
  LISTED: 'method:listed',
  RESOLVED: 'method:resolved',
  ERROR: 'method:error',
} as const;

export type MethodEventType = typeof MethodEvents[keyof typeof MethodEvents];
