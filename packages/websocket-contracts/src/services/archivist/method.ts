import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { DeleteScopeSchema } from "./delete-scope";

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

/**
 * Full method definition record for the workspace listing.
 * Extends MethodInfo with entity UID, kind context, and system flag.
 */
export const MethodDefinitionRecordSchema = z.object({
  entityUid: z.number(),
  name: z.string(),
  kindUid: z.number(),
  kindName: z.string(),
  wiringType: z.enum(["instance", "static"]),
  params: z.array(ParamDefSchema),
  returns: z.array(MethodReturnEntrySchema).optional(),
  description: z.string().optional(),
  dsl: z.string(),
  isSystem: z.boolean(),
});

export type MethodDefinitionRecord = z.infer<
  typeof MethodDefinitionRecordSchema
>;

/**
 * Dry-run result — facts that would be created/deleted without committing.
 */
export const DryRunResultSchema = z.object({
  wouldCreate: z.array(z.record(z.string(), z.unknown())),
  wouldDelete: z.array(z.record(z.string(), z.unknown())),
  returnMap: z.record(z.string(), z.unknown()).optional(),
});

export type DryRunResult = z.infer<typeof DryRunResultSchema>;

// =====================================================
// METHOD INVOKE CONTRACT
// =====================================================

export const MethodInvokeRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:invoke"),
  payload: z.object({
    entityUid: z.number(),
    methodName: z.string(),
    params: z.record(z.string(), z.unknown()).optional(),
    visibleCollections: z.array(z.number()).optional(),
    defaultCollectionId: z.number().nullable().optional(),
    collectionUid: z.number().nullable().optional(),
    // Session admin flag, set by Portal (#1045). With visibleCollections and
    // defaultCollectionId it scopes the method's delete:/deprecate: steps.
    isAdmin: z.boolean().optional(),
  }),
});

export type MethodInvokeRequest = z.infer<typeof MethodInvokeRequestSchema>;

export const MethodInvokeResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      createdFacts: z.array(z.number()).optional(),
      deletedFacts: z.array(z.number()).optional(),
      entityUid: z.number().optional(),
      returnMap: z
        .record(z.string(), z.union([z.number(), z.array(z.number())]))
        .optional(),
    })
    .passthrough()
    .optional(),
});

export type MethodInvokeResponse = z.infer<typeof MethodInvokeResponseSchema>;

// =====================================================
// METHOD LIST CONTRACT
// =====================================================

export const MethodListRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:list"),
  payload: z.object({
    entityUid: z.number(),
  }),
});

export type MethodListRequest = z.infer<typeof MethodListRequestSchema>;

export const MethodListResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      entityUid: z.number(),
      methods: z.array(MethodInfoSchema),
    })
    .optional(),
});

export type MethodListResponse = z.infer<typeof MethodListResponseSchema>;

// =====================================================
// METHOD RESOLVE CONTRACT
// =====================================================

export const MethodResolveRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:resolve"),
  payload: z.object({
    entityUid: z.number(),
    methodName: z.string(),
  }),
});

export type MethodResolveRequest = z.infer<typeof MethodResolveRequestSchema>;

export const MethodResolveResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      entityUid: z.number(),
      methodName: z.string(),
      resolvedFrom: z.number(),
      chain: z.array(z.number()),
      params: z.array(ParamDefSchema),
    })
    .optional(),
});

export type MethodResolveResponse = z.infer<typeof MethodResolveResponseSchema>;

// =====================================================
// METHOD DEFINE CONTRACT
// =====================================================

export const DefineMethodRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:define"),
  payload: z.object({
    name: z.string(),
    kindUid: z.number(),
    params: z.array(ParamDefSchema),
    dsl: z.string(),
    returns: z.array(MethodReturnEntrySchema).optional(),
    description: z.string().optional(),
    isStatic: z.boolean().optional(),
  }),
});

export type DefineMethodRequest = z.infer<typeof DefineMethodRequestSchema>;

export const DefineMethodResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      methodEntityUid: z.number(),
      name: z.string(),
      kindUid: z.number(),
    })
    .optional(),
});

export type DefineMethodResponse = z.infer<typeof DefineMethodResponseSchema>;

// =====================================================
// METHOD UPDATE DEFINITION CONTRACT
// =====================================================

export const UpdateMethodDefinitionRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:update-definition"),
  payload: z.object({
    methodEntityUid: z.number(),
    dsl: z.string().optional(),
    params: z.array(ParamDefSchema).optional(),
    returns: z.array(MethodReturnEntrySchema).optional(),
    description: z.string().optional(),
  }),
});

export type UpdateMethodDefinitionRequest = z.infer<
  typeof UpdateMethodDefinitionRequestSchema
>;

export const UpdateMethodDefinitionResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      methodEntityUid: z.number(),
      name: z.string(),
    })
    .optional(),
});

export type UpdateMethodDefinitionResponse = z.infer<
  typeof UpdateMethodDefinitionResponseSchema
>;

// =====================================================
// METHOD REMOVE DEFINITION CONTRACT
// =====================================================

export const RemoveMethodDefinitionRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:remove-definition"),
  payload: z.object({
    methodEntityUid: z.number(),
    deleteScope: DeleteScopeSchema,
  }),
});

export type RemoveMethodDefinitionRequest = z.infer<
  typeof RemoveMethodDefinitionRequestSchema
>;

export const RemoveMethodDefinitionResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      methodEntityUid: z.number(),
      removed: z.boolean(),
    })
    .optional(),
});

export type RemoveMethodDefinitionResponse = z.infer<
  typeof RemoveMethodDefinitionResponseSchema
>;

// =====================================================
// METHOD RUNTIME ACTIONS
// =====================================================

export const MethodActions = {
  INVOKE: "method:invoke",
  LIST: "method:list",
  LIST_ALL: "method:list-all",
  RESOLVE: "method:resolve",
  DEFINE: "method:define",
  UPDATE_DEFINITION: "method:update-definition",
  REMOVE_DEFINITION: "method:remove-definition",
  GET_DEF_KIND_UID: "method:get-def-kind-uid",
  DRY_RUN: "method:dry-run",
} as const;

export type MethodActionType =
  (typeof MethodActions)[keyof typeof MethodActions];

// =====================================================
// METHOD RUNTIME EVENTS
// =====================================================

export const MethodEvents = {
  INVOKED: "method:invoked",
  LISTED: "method:listed",
  LISTED_ALL: "method:listed-all",
  RESOLVED: "method:resolved",
  DEFINED: "method:defined",
  UPDATED: "method:updated",
  REMOVED: "method:removed",
  DRY_RUN_COMPLETE: "method:dry-run-complete",
  ERROR: "method:error",
} as const;

export type MethodEventType = (typeof MethodEvents)[keyof typeof MethodEvents];
