import { z } from "zod";
import { TextSearchSchema } from "../archivist/query";
import { ResolveInputSchema } from "../archivist/resolve";
import { SuggestSupertypeInputSchema } from "../archivist/suggest-supertype";
import {
  HybridSearchInputSchema,
  HybridSearchResultSchema,
  SearchFilterSchema,
} from "../archivist/search";

// User action constants - actions sent FROM viewfinder TO portal
export const PortalUserActions = {
  SELECT_ENTITY: "user:selectEntity",
  SELECT_FACT: "user:selectFact",
  SELECT_NONE: "user:selectNone",
  LOAD_SPECIALIZATION_HIERARCHY: "user:loadSpecializationHierarchy",
  CLEAR_ENTITIES: "user:clearEntities",
  LOAD_ALL_RELATED_FACTS: "user:loadAllRelatedFacts",
  LOAD_FACT_INSTANCE: "user:loadFactInstance",
  LOAD_SUBTYPES_CONE: "user:loadSubtypesCone",
  UNLOAD_SUBTYPES_CONE: "user:unloadSubtypesCone",
  DELETE_ENTITY: "user:deleteEntity",
  DELETE_FACT: "user:deleteFact",
  LOAD_ENTITY: "user:loadEntity",
  LOAD_ENTITIES: "user:loadEntities",
  UNLOAD_ENTITY: "user:unloadEntity",
  UNLOAD_ENTITIES: "user:unloadEntities",
  GET_SPECIALIZATION_HIERARCHY: "user:getSpecializationHierarchy",
  CHAT_USER_INPUT: "user:chatUserInput",
  EXECUTE_QUERY: "user:executeQuery",
  VALIDATE_QUERY: "user:validateQuery",
  EXECUTE_SEARCH: "user:executeSearch",
  HYBRID_SEARCH: "user:hybridSearch",
  /** `search:resolve` for the caller (#1309). */
  RESOLVE: "user:resolve",
  /** `search:suggest-supertype` for the caller (#1427). */
  SUGGEST_SUPERTYPE: "user:suggestSupertype",
  EXECUTE_UID_SEARCH: "user:executeUidSearch",
  GET_COLLECTIONS: "user:getCollections",
  START_BULK_EXPORT: "user:startBulkExport",
  GET_EXPORT_CREATORS: "user:getExportCreators",
  GET_EXPORT_FACT_TYPES: "user:getExportFactTypes",
  GET_EXPORT_PREVIEW: "user:getExportPreview",
  VALIDATE_GEL_QUERY: "user:validateGelQuery",
} as const;

// Request schemas for user actions
export const SelectEntityRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string(),
  uid: z.number(),
});

export const SelectFactRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string(),
  uid: z.number(),
});

export const SelectNoneRequestSchema = z.object({
  userId: z.string().optional(),
});

export const LoadSpecializationHierarchyRequestSchema = z.object({
  uid: z.number(),
  userId: z.number(),
  environmentId: z.string().optional(),
});

export const LoadEntityRequestSchema = z.object({
  uid: z.union([z.string(), z.number()]),
  userId: z.string().optional(),
});

export const ClearEntitiesRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string(), // Optional for environments
});

export const LoadAllRelatedFactsRequestSchema = z.object({
  uid: z.union([z.string(), z.number()]),
  userId: z.string().optional(),
});

// #948: load a single fact instance into the environment by fact UID
export const LoadFactInstanceRequestSchema = z.object({
  factUid: z.number(),
  userId: z.string().optional(),
});

export const LoadSubtypesConeRequestSchema = z.object({
  uid: z.number(),
  userId: z.number(),
  environmentId: z.string(),
});

export const UnloadEntityRequestSchema = z.object({
  uid: z.number(),
  userId: z.number(),
  environmentId: z.string().optional(),
});

export const UnloadSubtypesConeRequestSchema = z.object({
  uid: z.number(),
  userId: z.number(),
  environmentId: z.string().optional(),
});

export const DeleteEntityRequestSchema = z.object({
  uid: z.number(),
  userId: z.number(),
});

export const DeleteFactRequestSchema = z.object({
  uid: z.number(),
  userId: z.number(),
});

export const LoadEntitiesRequestSchema = z.object({
  uids: z.array(z.number()),
  userId: z.number(),
  environmentId: z.string().optional(),
});

export const UnloadEntitiesRequestSchema = z.object({
  uids: z.array(z.union([z.string(), z.number()])),
  userId: z.number(),
  environmentId: z.string(),
});

export const GetSpecializationHierarchyRequestSchema = z.object({
  uid: z.union([z.string(), z.number()]),
  userId: z.string().optional(),
});

export const ExecuteQueryRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string().optional(),
  query: z.string(),
  page: z.number().optional().default(1),
  pageSize: z.number().optional().default(50),
  filterOptions: z
    .object({
      search: TextSearchSchema.optional(),
    })
    .optional(),
});

export const ValidateQueryRequestSchema = z.object({
  userId: z.number(),
  query: z.string(),
});

export const ExecuteSearchRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string().optional(),
  searchTerm: z.string(),
  page: z.number().optional().default(1),
  pageSize: z.number().optional().default(50),
  filter: SearchFilterSchema.optional(),
});

/** `search:hybrid` for the caller; their collections come from the session (#959). */
export const HybridSearchRequestSchema = HybridSearchInputSchema.extend({
  userId: z.number(),
  environmentId: z.string().optional(),
});

/** `search:resolve` for the caller; their collections come from the session (#1309). */
export const ResolveRequestSchema = ResolveInputSchema.extend({
  userId: z.number(),
  environmentId: z.string().optional(),
});

/** `search:suggest-supertype` for the caller; their collections come from the session (#1427). */
export const SuggestSupertypeRequestSchema = SuggestSupertypeInputSchema.extend(
  {
    userId: z.number(),
    environmentId: z.string().optional(),
  },
);

export const ExecuteUidSearchRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string().optional(),
  uid: z.number(),
  page: z.number().optional().default(1),
  pageSize: z.number().optional().default(50),
});

export const GetCollectionsRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string().optional(),
  includeCounts: z.boolean().optional().default(true),
});

export const StartBulkExportRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string().optional(),
  criteria: z.object({
    collections: z.array(z.number()).optional(),
    dateRange: z
      .object({
        start: z.string().optional(), // ISO date string
        end: z.string().optional(), // ISO date string
      })
      .optional(),
    creators: z.array(z.string()).optional(), // User IDs/names
    factTypes: z.array(z.number()).optional(), // Relationship type UIDs
    customGelQuery: z.string().optional(), // Custom GEL query for advanced filtering
  }),
  options: z.object({
    format: z.enum(["csv", "excel"]),
    includeMetadata: z.boolean().default(true),
    maxRecords: z.number().optional().default(10000),
    excelOptions: z
      .object({
        includeCharts: z.boolean().default(true),
        includeConditionalFormatting: z.boolean().default(true),
        includeHyperlinks: z.boolean().default(true),
      })
      .optional(),
  }),
});

export const GetExportCreatorsRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string().optional(),
});

export const GetExportFactTypesRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string().optional(),
});

export const GetExportPreviewRequestSchema = z.object({
  userId: z.number(),
  environmentId: z.string().optional(),
  criteria: z.object({
    collections: z.array(z.number()).optional(),
    dateRange: z
      .object({
        start: z.string().optional(),
        end: z.string().optional(),
      })
      .optional(),
    creators: z.array(z.string()).optional(),
    factTypes: z.array(z.number()).optional(),
  }),
});

export const ValidateGelQueryRequestSchema = z.object({
  userId: z.number(),
  query: z.string(),
  estimatePerformance: z.boolean().default(true),
});

// Response schemas for user actions
export const StandardResponseSchema = z.object({
  success: z.boolean(),
  message: z.string().optional(),
  error: z
    .object({
      code: z.string(),
      type: z.string(),
      message: z.string(),
      details: z.any().optional(),
    })
    .optional(),
  data: z.any().optional(),
});

export const ExecuteQueryResponseSchema = StandardResponseSchema.extend({
  data: z
    .object({
      facts: z.array(z.any()),
      groundingFacts: z.array(z.any()).optional(),
      vars: z.array(z.any()).optional(),
      totalCount: z.number(),
    })
    .optional(),
});

export const ValidateQueryResponseSchema = StandardResponseSchema.extend({
  data: z
    .object({
      valid: z.boolean(),
      message: z.string().optional(),
      error: z.string().optional(),
      line: z.number().optional(),
      column: z.number().optional(),
      query: z.string(),
    })
    .optional(),
});

export const ExecuteSearchResponseSchema = StandardResponseSchema.extend({
  data: z
    .object({
      facts: z.array(z.any()),
      totalCount: z.number(),
    })
    .optional(),
});

export const HybridSearchResponseSchema = StandardResponseSchema.extend({
  data: HybridSearchResultSchema.optional(),
});

export const GetCollectionsResponseSchema = StandardResponseSchema.extend({
  data: z
    .array(
      z.object({
        uid: z.string(),
        name: z.string(),
        description: z.string().optional(),
        factCount: z.number().optional(),
        createdAt: z.string().optional(),
      }),
    )
    .optional(),
});

export const StartBulkExportResponseSchema = StandardResponseSchema.extend({
  data: z
    .object({
      recordCount: z.number(),
      csvData: z.string().optional(),
      excelData: z.any().optional(), // Buffer in Node.js, Uint8Array in browser
      filename: z.string(),
      contentType: z.string(),
      message: z.string().optional(),
    })
    .optional(),
});

export const GetExportCreatorsResponseSchema = StandardResponseSchema.extend({
  data: z
    .array(
      z.object({
        creator: z.string(),
      }),
    )
    .optional(),
});

export const GetExportFactTypesResponseSchema = StandardResponseSchema.extend({
  data: z
    .array(
      z.object({
        uid: z.number(),
        name: z.string(),
      }),
    )
    .optional(),
});

export const GetExportPreviewResponseSchema = StandardResponseSchema.extend({
  data: z
    .object({
      recordCount: z.number(),
      message: z.string().optional(),
    })
    .optional(),
});

export const ValidateGelQueryResponseSchema = StandardResponseSchema.extend({
  data: z
    .object({
      isValid: z.boolean(),
      errors: z.array(z.string()).optional(),
      warnings: z.array(z.string()).optional(),
      estimatedResultCount: z.number().optional(),
      estimatedExecutionTime: z.string().optional(),
    })
    .optional(),
});

// Type exports
export type SelectEntityRequest = z.infer<typeof SelectEntityRequestSchema>;
export type SelectFactRequest = z.infer<typeof SelectFactRequestSchema>;
export type SelectNoneRequest = z.infer<typeof SelectNoneRequestSchema>;
export type LoadSpecializationHierarchyRequest = z.infer<
  typeof LoadSpecializationHierarchyRequestSchema
>;
export type LoadEntityRequest = z.infer<typeof LoadEntityRequestSchema>;
export type ClearEntitiesRequest = z.infer<typeof ClearEntitiesRequestSchema>;
export type LoadAllRelatedFactsRequest = z.infer<
  typeof LoadAllRelatedFactsRequestSchema
>;
export type LoadFactInstanceRequest = z.infer<
  typeof LoadFactInstanceRequestSchema
>;
export type LoadSubtypesConeRequest = z.infer<
  typeof LoadSubtypesConeRequestSchema
>;
export type UnloadEntityRequest = z.infer<typeof UnloadEntityRequestSchema>;
export type UnloadSubtypesConeRequest = z.infer<
  typeof UnloadSubtypesConeRequestSchema
>;
export type DeleteEntityRequest = z.infer<typeof DeleteEntityRequestSchema>;
export type DeleteFactRequest = z.infer<typeof DeleteFactRequestSchema>;
export type LoadEntitiesRequest = z.infer<typeof LoadEntitiesRequestSchema>;
export type UnloadEntitiesRequest = z.infer<typeof UnloadEntitiesRequestSchema>;
export type GetSpecializationHierarchyRequest = z.infer<
  typeof GetSpecializationHierarchyRequestSchema
>;
export type ExecuteQueryRequest = z.infer<typeof ExecuteQueryRequestSchema>;
export type ExecuteQueryResponse = z.infer<typeof ExecuteQueryResponseSchema>;
export type ValidateQueryRequest = z.infer<typeof ValidateQueryRequestSchema>;
export type ValidateQueryResponse = z.infer<typeof ValidateQueryResponseSchema>;
export type ExecuteSearchRequest = z.infer<typeof ExecuteSearchRequestSchema>;
export type ExecuteSearchResponse = z.infer<typeof ExecuteSearchResponseSchema>;
export type HybridSearchRequest = z.infer<typeof HybridSearchRequestSchema>;
export type ResolveRequest = z.infer<typeof ResolveRequestSchema>;
export type HybridSearchResponse = z.infer<typeof HybridSearchResponseSchema>;
export type ExecuteUidSearchRequest = z.infer<
  typeof ExecuteUidSearchRequestSchema
>;
export type GetCollectionsRequest = z.infer<typeof GetCollectionsRequestSchema>;
export type GetCollectionsResponse = z.infer<
  typeof GetCollectionsResponseSchema
>;
export type StartBulkExportRequest = z.infer<
  typeof StartBulkExportRequestSchema
>;
export type StartBulkExportResponse = z.infer<
  typeof StartBulkExportResponseSchema
>;
export type GetExportCreatorsRequest = z.infer<
  typeof GetExportCreatorsRequestSchema
>;
export type GetExportCreatorsResponse = z.infer<
  typeof GetExportCreatorsResponseSchema
>;
export type GetExportFactTypesRequest = z.infer<
  typeof GetExportFactTypesRequestSchema
>;
export type GetExportFactTypesResponse = z.infer<
  typeof GetExportFactTypesResponseSchema
>;
export type GetExportPreviewRequest = z.infer<
  typeof GetExportPreviewRequestSchema
>;
export type GetExportPreviewResponse = z.infer<
  typeof GetExportPreviewResponseSchema
>;
export type ValidateGelQueryRequest = z.infer<
  typeof ValidateGelQueryRequestSchema
>;
export type ValidateGelQueryResponse = z.infer<
  typeof ValidateGelQueryResponseSchema
>;
export type StandardResponse = z.infer<typeof StandardResponseSchema>;

// Action type union
export type PortalUserActionType =
  (typeof PortalUserActions)[keyof typeof PortalUserActions];
