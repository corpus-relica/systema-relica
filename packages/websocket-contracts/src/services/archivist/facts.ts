import { z } from "zod";
import { DeleteScopeSchema } from "./delete-scope";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { Fact, uidSchema } from "@relica/types";

/**
 * Fact creation data structure
 */
export const FactCreateMessageSchema = z
  .object({
    lh_object_uid: uidSchema,
    rh_object_uid: uidSchema,
    rel_type_uid: uidSchema,
  })
  .catchall(z.any());

export type FactCreateMessage = z.infer<typeof FactCreateMessageSchema>;

/**
 * Fact update (`fact:update`): a FLAT payload, the fact's UID and the columns
 * to change, with the caller description Portal builds from the session
 * (#1051). Archivist decides on the fact's STORED collection with the delete
 * rule, and on the target too when `collection_uid` moves the fact (only
 * admins make a fact global); a denial is UPDATE_DENIED_MESSAGE, and a fact
 * in a collection the caller can't see answers as not found. An absent
 * `collection_uid` leaves the fact where it is; `collection_name` follows it.
 */
export const FactUpdateMessageSchema = FactCreateMessageSchema.partial().extend(
  {
    fact_uid: uidSchema,
    callerScope: DeleteScopeSchema,
  },
);

export type FactUpdateMessage = z.infer<typeof FactUpdateMessageSchema>;

/**
 * Re-expression payload for a single fact (#832): sent as a FLAT object over
 * FactActions.UPDATE (Portal + Archivist both accept `any` at runtime, so this
 * schema is for documentation / optional client-side validation only).
 *
 * Forward form (canonical or synonym): only `rel_type_name` changes.
 * Inverse phrase: `rel_type_name` changes AND all eight lh/rh object+role swap
 * fields are present together (the fact stays semantically canonical, the edge
 * re-renders reversed as a consequence of the lh/rh swap).
 */
export const FactReExpressMessageSchema = z.object({
  fact_uid: uidSchema,
  /**
   * Absent leaves the fact in its collection; a UID moves it there, and null
   * makes it global (admins only, #1051).
   */
  collection_uid: uidSchema.nullable().optional(),
  rel_type_name: z.string().min(1),
  lh_object_uid: uidSchema.optional(),
  lh_object_name: z.string().optional(),
  rh_object_uid: uidSchema.optional(),
  rh_object_name: z.string().optional(),
  lh_role_uid: uidSchema.nullable().optional(),
  lh_role_name: z.string().nullable().optional(),
  rh_role_uid: uidSchema.nullable().optional(),
  rh_role_name: z.string().nullable().optional(),
});

export type FactReExpressMessage = z.infer<typeof FactReExpressMessageSchema>;

/**
 * Request for the combined relation-names read (#832): the alternative surface
 * forms (synonyms 1981 + inverse phrases 1986) of a relation KIND.
 */
export const FactRelationNamesMessageSchema = z.object({
  uid: uidSchema,
});

export type FactRelationNamesMessage = z.infer<
  typeof FactRelationNamesMessageSchema
>;

/**
 * Response for GET_RELATION_NAMES: the relation kind's surface forms as a
 * stable, de-duplicated ordered list — canonical + synonyms (forward) then
 * inverse phrases. `isInverse` drives the lh/rh-swap / edge-direction behavior.
 */
export const FactRelationFormSchema = z.object({
  label: z.string(),
  isInverse: z.boolean(),
});

export type FactRelationForm = z.infer<typeof FactRelationFormSchema>;

export const FactRelationNamesResponseSchema = z.object({
  forms: z.array(FactRelationFormSchema),
});

export type FactRelationNamesResponse = z.infer<
  typeof FactRelationNamesResponseSchema
>;

/**
 * The columns one fact upsert changes (update-only, fails if the fact
 * doesn't exist).
 */
export const FactUpsertFieldsSchema = z.object({
  fact_uid: uidSchema,
  lh_object_uid: uidSchema.optional(),
  lh_object_name: z.string().optional(),
  rel_type_uid: uidSchema.optional(),
  rel_type_name: z.string().optional(),
  rh_object_uid: uidSchema.optional(),
  rh_object_name: z.string().optional(),
  rh_role_uid: uidSchema.optional(),
  rh_role_name: z.string().optional(),
  partial_definition: z.string().optional(),
  full_definition: z.string().optional(),
  collection_uid: uidSchema.nullable().optional(),
  collection_name: z.string().optional(),
  uom_uid: uidSchema.optional(),
  uom_name: z.string().optional(),
});

export type FactUpsertFields = z.infer<typeof FactUpsertFieldsSchema>;

/**
 * Fact upsert (`fact:upsert`), decided like `fact:update` from the caller
 * description (#1051).
 */
export const FactUpsertMessageSchema = FactUpsertFieldsSchema.extend({
  callerScope: DeleteScopeSchema,
});

export type FactUpsertMessage = z.infer<typeof FactUpsertMessageSchema>;

/**
 * Batch fact upsert (`fact:upsertBatch`): one caller description for every
 * update (#1051), all checked before any is written.
 */
export const FactUpsertBatchMessageSchema = z.object({
  updates: z.array(FactUpsertFieldsSchema),
  callerScope: DeleteScopeSchema,
});

export type FactUpsertBatchMessage = z.infer<
  typeof FactUpsertBatchMessageSchema
>;

/**
 * Fact delete data structure
 */
export const FactDeleteMessageSchema = z.object({
  fact_uid: uidSchema,
  deleteScope: DeleteScopeSchema,
});

export type FactDeleteMessage = z.infer<typeof FactDeleteMessageSchema>;

/**
 * Fact query data structure
 */
export const FactQueryMessageSchema = z.object({
  uid: uidSchema,
  includeSubtypes: z.boolean().optional(),
  maxDepth: z.number().optional(),
  visibleCollections: z.array(uidSchema),
});

export type FactQueryMessage = z.infer<typeof FactQueryMessageSchema>;

export const FactCreateRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:create"),
  /**
   * `callerScope` is Portal's description of the caller (#1102); Archivist
   * decides which collections they may write to.
   */
  payload: FactCreateMessageSchema.extend({ callerScope: DeleteScopeSchema }),
});

export type FactCreateRequest = z.infer<typeof FactCreateRequestSchema>;

export const FactCreateResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type FactCreateResponse = z.infer<typeof FactCreateResponseSchema>;

export const FactUpdateRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:update"),
  payload: FactUpdateMessageSchema,
});

export type FactUpdateRequest = z.infer<typeof FactUpdateRequestSchema>;

export const FactUpdateResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type FactUpdateResponse = z.infer<typeof FactUpdateResponseSchema>;

export const FactDeleteRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:delete"),
  payload: FactDeleteMessageSchema,
});

export type FactDeleteRequest = z.infer<typeof FactDeleteRequestSchema>;

export const FactDeleteResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      fact_uid: uidSchema,
      success: z.boolean(),
    })
    .optional(),
});

export type FactDeleteResponse = z.infer<typeof FactDeleteResponseSchema>;

export const FactGetRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:get"),
  payload: FactQueryMessageSchema,
});

export type FactGetRequest = z.infer<typeof FactGetRequestSchema>;

export const FactGetResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type FactGetResponse = z.infer<typeof FactGetResponseSchema>;

export const FactGetSubtypesRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:getSubtypes"),
  payload: FactQueryMessageSchema,
});

export type FactGetSubtypesRequest = z.infer<
  typeof FactGetSubtypesRequestSchema
>;

export const FactGetSubtypesResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type FactGetSubtypesResponse = z.infer<
  typeof FactGetSubtypesResponseSchema
>;

export const FactGetSupertypesRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:getSupertypes"),
  payload: FactQueryMessageSchema,
});

export type FactGetSupertypesRequest = z.infer<
  typeof FactGetSupertypesRequestSchema
>;

export const FactGetSupertypesResponseSchema = BaseResponseSchema.extend({
  data: z.array(z.any()),
});

export type FactGetSupertypesResponse = z.infer<
  typeof FactGetSupertypesResponseSchema
>;

export const FactGetClassifiedRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:getClassified"),
  payload: FactQueryMessageSchema,
});

export type FactGetClassifiedRequest = z.infer<
  typeof FactGetClassifiedRequestSchema
>;

export const FactGetClassifiedResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type FactGetClassifiedResponse = z.infer<
  typeof FactGetClassifiedResponseSchema
>;

export const FactValidateRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:validate"),
  /** `visibleCollections` is the caller's, from their session. */
  payload: FactCreateMessageSchema.extend({
    visibleCollections: z.array(uidSchema),
  }),
});

export type FactValidateRequest = z.infer<typeof FactValidateRequestSchema>;

export const FactValidateResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      valid: z.boolean(),
      message: z.string(),
    })
    .optional(),
});

export type FactValidateResponse = z.infer<typeof FactValidateResponseSchema>;

/**
 * Fact batch get data structure
 */
export const FactBatchGetMessageSchema = z.object({
  skip: z.number(),
  range: z.number(),
  relTypeUids: z.array(uidSchema).optional(),
});

export type FactBatchGetMessage = z.infer<typeof FactBatchGetMessageSchema>;

export const FactBatchGetRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:batch-get"),
  payload: FactBatchGetMessageSchema,
});

export type FactBatchGetRequest = z.infer<typeof FactBatchGetRequestSchema>;

export const FactBatchGetResponseSchema = BaseResponseSchema.extend({
  data: z.array(z.any()),
});

export type FactBatchGetResponse = z.infer<typeof FactBatchGetResponseSchema>;

export const FactCountRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:count"),
  payload: z.object({}),
});

export type FactCountRequest = z.infer<typeof FactCountRequestSchema>;

export const FactCountResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    count: z.number(),
  }),
});

export type FactCountResponse = z.infer<typeof FactCountResponseSchema>;

/**
 * Zod schema for the Fact type from @relica/types
 */
export const FactSchema = z.object({
  sequence: z.number().optional(),
  language_uid: uidSchema.optional(),
  language: z.string().optional(),
  lh_context_uid: uidSchema.optional(),
  lh_context_name: z.string().optional(),
  lh_object_uid: uidSchema,
  lh_cardinalities: z.string().optional(),
  lh_object_name: z.string().optional(),
  lh_role_uid: uidSchema.optional(),
  lh_role_name: z.string().optional(),
  fact_uid: uidSchema,
  rel_type_uid: uidSchema,
  rel_type_name: z.string().optional(),
  rh_object_uid: uidSchema,
  rh_cardinalities: z.string().optional(),
  rh_object_name: z.string().optional(),
  rh_role_uid: uidSchema.optional(),
  rh_role_name: z.string().optional(),
  partial_definition: z.string().optional(),
  full_definition: z.string().optional(),
  uom_uid: uidSchema.optional(),
  uom_name: z.string().optional(),
  remarks: z.string().optional(),
  approval_status: z.string().optional(),
  successor_uid: uidSchema.optional(),
  /**
   * Start of validity (Gellish column 9); with `latest_update`, column 10.
   * A fact may have neither, so both may be null (#1451, #147).
   */
  effective_from: z.string().nullable().optional(),
  latest_update: z.string().nullable().optional(),
  author: z.string().optional(),
  reference: z.string().optional(),
  collection_uid: uidSchema.nullable().optional(),
  collection_name: z.string().optional(),
  validity_context_uid: uidSchema.optional(),
  validity_context_name: z.string().optional(),
  intention: z.string().optional(),
  /**
   * When Relica recorded the row (Gellish column 22, "date-time of creation
   * of copy"); `updated_at` is when it last touched it.
   */
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
  /** Why the status became what it is (Gellish column 24, #1453). */
  reason: z.string().nullable().optional(),
  /** Who first proposed the fact (Gellish column 13, #1453). */
  creator_uid: uidSchema.nullable().optional(),
  /** The UID half of `author` (Gellish column 6, #1453). */
  author_uid: uidSchema.nullable().optional(),
});

export const FactSubmitFactRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:submitFact"),
  payload: FactSchema.extend({ callerScope: DeleteScopeSchema }),
});

export type FactSubmitFactRequest = z.infer<typeof FactSubmitFactRequestSchema>;

export const FactSubmitFactResponseSchema = BaseResponseSchema.extend({
  data: FactSchema,
});

export type FactSubmitFactResponse = z.infer<
  typeof FactSubmitFactResponseSchema
>;

/**
 * Structured per-fact validation error for batch submissions.
 * Identifies which fact failed, which field mismatched, and what was expected vs actual.
 */
export const FactValidationErrorSchema = z.object({
  index: z.number(),
  /** The checked fact's UID, when it has one (a method dry run's facts do, #1265). */
  fact_uid: uidSchema.optional(),
  lh_object_uid: uidSchema.optional(),
  lh_object_name: z.string().optional(),
  rel_type_uid: uidSchema.optional(),
  rel_type_name: z.string().optional(),
  rh_object_uid: uidSchema.optional(),
  rh_object_name: z.string().optional(),
  field: z
    .enum(["lh", "rel", "rh", "valid_ctx", "role1", "role2", "general"])
    .optional(),
  expected: z.string().optional(),
  actual: z.string().optional(),
  message: z.string(),
});

export type FactValidationError = z.infer<typeof FactValidationErrorSchema>;

/**
 * Fact submit batch data structure - array of facts
 */
export const FactSubmitBatchMessageSchema = z.object({
  facts: z.array(FactSchema),
  /** Portal's description of the caller (#1102); one scope covers the batch. */
  callerScope: DeleteScopeSchema,
});

export type FactSubmitBatchMessage = z.infer<
  typeof FactSubmitBatchMessageSchema
>;

export const FactSubmitBatchRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:submitBatch"),
  payload: FactSubmitBatchMessageSchema,
});

export type FactSubmitBatchRequest = z.infer<
  typeof FactSubmitBatchRequestSchema
>;

export const FactSubmitBatchResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      facts: z.array(FactSchema),
    })
    .optional(),
  validationErrors: z.array(FactValidationErrorSchema).optional(),
});

export type FactSubmitBatchResponse = z.infer<
  typeof FactSubmitBatchResponseSchema
>;

/**
 * A dry run of fact:submitBatch's check: the same name fill-in and the same
 * validation, with nothing written and no UID reserved. Facts may carry
 * temporary UIDs (new entities) and need no fact_uid yet. Who may write
 * where is decided at submit. `visibleCollections` is the caller's: things
 * they can't see are answered as unavailable, names come only from facts they
 * see, and a fact that already exists there is reported as a duplicate.
 */
export const FactValidateBatchMessageSchema = z.object({
  facts: z.array(FactSchema.partial({ fact_uid: true })),
  visibleCollections: z.array(uidSchema),
});

export type FactValidateBatchMessage = z.infer<
  typeof FactValidateBatchMessageSchema
>;

export const FactValidateBatchRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:validateBatch"),
  payload: FactValidateBatchMessageSchema,
});

export type FactValidateBatchRequest = z.infer<
  typeof FactValidateBatchRequestSchema
>;

/**
 * What fact:submitBatch would say about the same facts. `validationErrors`
 * index into the facts sent; an empty list with `valid: false` means the
 * validator itself failed, and `message` says why.
 */
export const FactValidateBatchResultSchema = z.object({
  valid: z.boolean(),
  message: z.string().optional(),
  validationErrors: z.array(FactValidationErrorSchema),
});

export type FactValidateBatchResult = z.infer<
  typeof FactValidateBatchResultSchema
>;

export const FactValidateBatchResponseSchema = BaseResponseSchema.extend({
  data: FactValidateBatchResultSchema.optional(),
});

export type FactValidateBatchResponse = z.infer<
  typeof FactValidateBatchResponseSchema
>;

/**
 * Batch definitive facts request data structure
 */
export const FactGetDefinitiveBatchMessageSchema = z.object({
  uids: z.array(uidSchema),
  visibleCollections: z.array(uidSchema),
});

export type FactGetDefinitiveBatchMessage = z.infer<
  typeof FactGetDefinitiveBatchMessageSchema
>;

export const FactGetDefinitiveBatchRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:getDefinitiveBatch"),
  payload: FactGetDefinitiveBatchMessageSchema,
});

export type FactGetDefinitiveBatchRequest = z.infer<
  typeof FactGetDefinitiveBatchRequestSchema
>;

export const FactGetDefinitiveBatchResponseSchema = BaseResponseSchema.extend({
  data: z.array(
    z.object({
      uid: uidSchema,
      facts: z.array(FactSchema),
    }),
  ),
});

export type FactGetDefinitiveBatchResponse = z.infer<
  typeof FactGetDefinitiveBatchResponseSchema
>;

export const FactUidQueryMessageSchema = z.object({
  uid: uidSchema,
  recursive: z.boolean().optional(),
});

export type FactUidQueryMessage = z.infer<typeof FactUidQueryMessageSchema>;

export const FactMultiUidQueryMessageSchema = z.object({
  uids: z.array(uidSchema),
});

export type FactMultiUidQueryMessage = z.infer<
  typeof FactMultiUidQueryMessageSchema
>;

export const FactEntityRelationQueryMessageSchema = z.object({
  uid1: uidSchema,
  uid2: uidSchema,
});

export type FactEntityRelationQueryMessage = z.infer<
  typeof FactEntityRelationQueryMessageSchema
>;

export const FactRelatedSubtypesConeQueryMessageSchema = z.object({
  lh_object_uid: uidSchema,
  rel_type_uid: uidSchema,
});

export type FactRelatedSubtypesConeQueryMessage = z.infer<
  typeof FactRelatedSubtypesConeQueryMessageSchema
>;

export const FactGenericResponseSchema = BaseResponseSchema.extend({
  data: z.any().optional(),
});

export type FactGenericResponse = z.infer<typeof FactGenericResponseSchema>;

export const FactBatchDeleteMessageSchema = z.object({
  uids: z.array(uidSchema),
  deleteScope: DeleteScopeSchema,
});

export type FactBatchDeleteMessage = z.infer<
  typeof FactBatchDeleteMessageSchema
>;

export const FactTripleMessageSchema = z.object({
  lh_object_uid: uidSchema,
  rel_type_uid: uidSchema,
  rh_object_uid: uidSchema,

  lh_object_name: z.string().optional(),
  rel_type_name: z.string().optional(),
  rh_object_name: z.string().optional(),

  partial_definition: z.string().optional(),
  full_definition: z.string().optional(),
  collection_uid: uidSchema.nullable().optional(),
  collection_name: z.string().optional(),

  language_uid: uidSchema.optional(),
  language: z.string().optional(),

  approval_status: z.string().optional(),
  author: z.string().optional(),
  reference: z.string().optional(),
  sequence: z.number().optional(),

  lh_context_uid: uidSchema.optional(),
  lh_context_name: z.string().optional(),
  validity_context_uid: uidSchema.optional(),
  validity_context_name: z.string().optional(),

  lh_role_uid: uidSchema.optional(),
  lh_role_name: z.string().optional(),
  rh_role_uid: uidSchema.optional(),
  rh_role_name: z.string().optional(),

  lh_cardinalities: z.string().optional(),
  rh_cardinalities: z.string().optional(),

  uom_uid: uidSchema.optional(),
  uom_name: z.string().optional(),

  remarks: z.string().optional(),
  successor_uid: uidSchema.optional(),
  intention: z.string().optional(),

  effective_from: z.string().nullable().optional(),
  latest_update: z.string().nullable().optional(),
});

export type FactTripleMessage = z.infer<typeof FactTripleMessageSchema>;

export const FactRelateByTripleRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:relateByTriple"),
  payload: FactTripleMessageSchema.extend({ callerScope: DeleteScopeSchema }),
});

export type FactRelateByTripleRequest = z.infer<
  typeof FactRelateByTripleRequestSchema
>;

export const FactRelateByTripleResponseSchema = BaseResponseSchema.extend({
  data: FactSchema.optional(),
});

export type FactRelateByTripleResponse = z.infer<
  typeof FactRelateByTripleResponseSchema
>;

export const FactUnrelateByTripleRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:unrelateByTriple"),
  payload: FactTripleMessageSchema.pick({
    lh_object_uid: true,
    rel_type_uid: true,
    rh_object_uid: true,
  }).extend({
    deleteScope: DeleteScopeSchema,
  }),
});

export type FactUnrelateByTripleRequest = z.infer<
  typeof FactUnrelateByTripleRequestSchema
>;

/**
 * A triple several facts share (duplicates, or a thing's names) is refused,
 * listing them as `matches`; delete the one meant by its fact UID (#810).
 */
export const FactUnrelateByTripleResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    success: z.boolean(),
    fact_uid: uidSchema.optional(),
    message: z.string(),
    matches: z
      .array(
        z.object({
          fact_uid: uidSchema,
          lh_object_name: z.string(),
          rel_type_name: z.string(),
          rh_object_name: z.string(),
        }),
      )
      .optional(),
  }),
});

export type FactUnrelateByTripleResponse = z.infer<
  typeof FactUnrelateByTripleResponseSchema
>;

export const FactGetRequiredRolesMessageSchema = z.object({
  uid: uidSchema,
});

export type FactGetRequiredRolesMessage = z.infer<
  typeof FactGetRequiredRolesMessageSchema
>;

const RequiredRoleSchema = z.object({
  uid: uidSchema,
  name: z.string(),
  definedOn: uidSchema,
});

export const FactGetRequiredRolesResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      role1: RequiredRoleSchema.nullable(),
      role2: RequiredRoleSchema.nullable(),
    })
    .optional(),
});

export type FactGetRequiredRolesResponse = z.infer<
  typeof FactGetRequiredRolesResponseSchema
>;

export const FactGetPossibleRolePlayersMessageSchema = z.object({
  uid: uidSchema,
  visibleCollections: z.array(uidSchema),
});

export type FactGetPossibleRolePlayersMessage = z.infer<
  typeof FactGetPossibleRolePlayersMessageSchema
>;

export const FactGetRelationTreeMessageSchema = z.object({
  uid: uidSchema,
  relationUid: uidSchema,
  visibleCollections: z.array(uidSchema),
});

export type FactGetRelationTreeMessage = z.infer<
  typeof FactGetRelationTreeMessageSchema
>;

const RelationTreeEndSchema = z.object({ uid: uidSchema, name: z.string() });

export const RelationTreeLinkSchema = z.object({
  factUid: uidSchema,
  role1: RelationTreeEndSchema,
  role2: RelationTreeEndSchema,
});

export type RelationTreeLink = z.infer<typeof RelationTreeLinkSchema>;

export const RelationTreeSchema = z.object({
  members: z.array(uidSchema),
  links: z.array(RelationTreeLinkSchema),
  ends: z.array(uidSchema),
  truncated: z.boolean(),
});

export type RelationTree = z.infer<typeof RelationTreeSchema>;

export const FactGetFactInstancesMessageSchema = z.object({
  uid: uidSchema,
  includeCone: z.boolean().optional(),
  page: z.number().optional(),
  pageSize: z.number().optional(),
});

export type FactGetFactInstancesMessage = z.infer<
  typeof FactGetFactInstancesMessageSchema
>;

export const FactGetFactInstancesResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      facts: z.array(FactSchema),
      totalCount: z.number(),
    })
    .optional(),
});

export type FactGetFactInstancesResponse = z.infer<
  typeof FactGetFactInstancesResponseSchema
>;

export const FactActions = {
  CREATE: "fact:create",
  UPDATE: "fact:update",
  UPSERT: "fact:upsert",
  UPSERT_BATCH: "fact:upsertBatch",
  DELETE: "fact:delete",
  GET: "fact:get",
  GET_SUBTYPES: "fact:getSubtypes",
  GET_SUBTYPES_CONE: "fact:getSubtypesCone",
  GET_SUPERTYPES: "fact:getSupertypes",
  GET_CLASSIFIED: "fact:getClassified",
  GET_DEFINITIVE: "fact:getDefinitive",
  GET_DEFINITIVE_BATCH: "fact:getDefinitiveBatch",
  GET_ALL_RELATED: "fact:getAllRelated",
  VALIDATE: "fact:validate",
  BATCH_GET: "fact:batch-get",
  COUNT: "fact:count",
  SUBMIT_FACT: "fact:submitFact",
  SUBMIT_BATCH: "fact:submitBatch",
  VALIDATE_BATCH: "fact:validateBatch",
  GET_CLASSIFICATION_FACT: "fact:getClassificationFact",
  GET_CLASSIFICATION_FACTS: "fact:getClassificationFacts",
  GET_SPECIALIZATION_HIERARCHY: "fact:getSpecializationHierarchy",
  GET_SH: "fact:getSH",
  GET_SPECIALIZATION_FACT: "fact:getSpecializationFact",
  GET_SPECIALIZATION_FACTS: "fact:getSpecializationFacts",
  GET_QUALIFICATION_FACT: "fact:getQualificationFact",
  GET_QUALIFICATIONS: "fact:getQualifications",
  GET_SYNONYMS: "fact:getSynonyms",
  GET_INVERSES: "fact:getInverses",
  GET_RELATION_NAMES: "fact:getRelationNames",
  GET_FACTS_ABOUT_KIND: "fact:getFactsAboutKind",
  GET_FACTS_ABOUT_INDIVIDUAL: "fact:getFactsAboutIndividual",
  GET_FACTS_ABOUT_RELATION: "fact:getFactsAboutRelation",
  GET_REQUIRED_ROLES: "fact:getRequiredRoles",
  GET_POSSIBLE_ROLE_PLAYERS: "fact:getPossibleRolePlayers",
  GET_RELATION_TREE: "fact:getRelationTree",
  GET_FACT_INSTANCES: "fact:getFactInstances",
  GET_FACTS_RELATING_ENTITIES: "fact:getFactsRelatingEntities",
  DELETE_BATCH: "fact:deleteBatch",
  GET_RELATED_SUBTYPES_CONE: "fact:getRelatedSubtypesCone",
  RELATE_BY_TRIPLE: "fact:relateByTriple",
  UNRELATE_BY_TRIPLE: "fact:unrelateByTriple",
} as const;

export type FactActionType = (typeof FactActions)[keyof typeof FactActions];

export const FactEvents = {
  CREATED: "fact:created",
  UPDATED: "fact:updated",
  DELETED: "fact:deleted",
  RESYNCED: "fact:resynced",
  RETRIEVED: "fact:retrieved",
  SUBTYPES: "fact:subtypes",
  SUPERTYPES: "fact:supertypes",
  CLASSIFIED: "fact:classified",
  VALIDATED: "fact:validated",
  BATCH_RETRIEVED: "fact:batch-retrieved",
  DEFINITIVE_BATCH_RETRIEVED: "fact:definitive-batch-retrieved",
  COUNT_RETRIEVED: "fact:count-retrieved",
  ERROR: "fact:error",
} as const;

export type FactEventType = (typeof FactEvents)[keyof typeof FactEvents];
