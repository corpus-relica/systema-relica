import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { DeleteScopeSchema } from "./delete-scope";

/** Maximum raw UID count, before deduplication; callers may chunk larger sets. */
export const ENTITY_METADATA_BATCH_LIMIT = 500;
const MetadataUidSchema = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

export const EntityNatureSchema = z.enum([
  "kind",
  "individual",
  "qualification",
  "anything",
]);
export const EntityCategorySchema = z.enum([
  "physical-object",
  "role",
  "information",
  "aspect",
  "occurrence",
  "state",
  "relation",
  "anything",
]);
export const EntityMetadataSchema = z.object({
  uid: MetadataUidSchema,
  nature: EntityNatureSchema,
  category: EntityCategorySchema,
  /**
   * Steps below the thing's category root along the longest route through
   * the caller's 1146/1726 facts (#1401): the roots and 730000 are 0, a value
   * is one below its kind, an individual stands at its deepest kind's depth.
   * Absent when not asked for or unknown (no visible route to the root).
   */
  depth: z.number().int().nonnegative().optional(),
});
export const EntitiesMetadataInputSchema = z.object({
  uids: z.array(MetadataUidSchema).max(ENTITY_METADATA_BATCH_LIMIT),
});
export const EntitiesMetadataMessageSchema = EntitiesMetadataInputSchema.extend(
  {
    visibleCollections: z.array(MetadataUidSchema),
    /** Also answer each thing's `depth` (#1401). */
    withDepth: z.boolean().optional(),
  },
);
export const EntitiesMetadataResultSchema = z.object({
  entities: z.array(EntityMetadataSchema),
});
export const EntitiesMetadataRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("entity:metadata-get"),
  payload: EntitiesMetadataMessageSchema,
});
export const EntitiesMetadataResponseSchema = BaseResponseSchema.extend({
  data: EntitiesMetadataResultSchema,
});
export type EntityMetadata = z.infer<typeof EntityMetadataSchema>;
export type EntitiesMetadataResult = z.infer<
  typeof EntitiesMetadataResultSchema
>;
export type EntitiesMetadataMessage = z.infer<
  typeof EntitiesMetadataMessageSchema
>;

// =====================================================
// ENTITY MESSAGE TYPES (from archivist websocket.types.ts)
// =====================================================

/**
 * Resolved entity data structure
 */
export const ResolvedEntitySchema = z
  .object({
    uid: z.number(),
    name: z.string(),
    descendants: z.array(z.number()).optional(),
    definition: z.string().optional(),
    category: z.string().optional(),
  })
  .catchall(z.any()); // Allow additional properties

export type ResolvedEntity = z.infer<typeof ResolvedEntitySchema>;

/**
 * Entity batch resolve message data structure
 */
export const EntityBatchResolveMessageSchema = z.object({
  uids: z.array(z.number()),
  visibleCollections: z.array(z.number()).optional(),
});

export type EntityBatchResolveMessage = z.infer<
  typeof EntityBatchResolveMessageSchema
>;

/**
 * Entity category message data structure
 */
export const EntityCategoryMessageSchema = z.object({
  uid: z.number(),
  visibleCollections: z.array(z.number()).optional(),
});

export type EntityCategoryMessage = z.infer<typeof EntityCategoryMessageSchema>;

/**
 * Entity type message data structure
 */
export const EntityTypeMessageSchema = z.object({
  uid: z.number(),
});

export type EntityTypeMessage = z.infer<typeof EntityTypeMessageSchema>;

// =====================================================
// ENTITY BATCH RESOLVE CONTRACT
// =====================================================

export const EntityBatchResolveRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("entity:batch-resolve"),
  payload: EntityBatchResolveMessageSchema,
});

export type EntityBatchResolveRequest = z.infer<
  typeof EntityBatchResolveRequestSchema
>;

export const EntityBatchResolveResponseSchema = BaseResponseSchema.extend({
  data: z.array(ResolvedEntitySchema),
});

export type EntityBatchResolveResponse = z.infer<
  typeof EntityBatchResolveResponseSchema
>;

// =====================================================
// ENTITY CATEGORY GET CONTRACT
// =====================================================

export const EntityCategoryGetRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("entity:category-get"),
  payload: EntityCategoryMessageSchema,
});

export type EntityCategoryGetRequest = z.infer<
  typeof EntityCategoryGetRequestSchema
>;

export const EntityCategoryGetResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    category: z.string(),
  }),
});

export type EntityCategoryGetResponse = z.infer<
  typeof EntityCategoryGetResponseSchema
>;

// =====================================================
// ENTITY TYPE GET CONTRACT
// =====================================================

export const EntityTypeGetRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("entity:type-get"),
  payload: EntityTypeMessageSchema,
});

export type EntityTypeGetRequest = z.infer<typeof EntityTypeGetRequestSchema>;

export const EntityTypeGetResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    type: z.string(),
  }),
});

export type EntityTypeGetResponse = z.infer<typeof EntityTypeGetResponseSchema>;

// =====================================================
// ENTITY COLLECTIONS GET CONTRACT
// =====================================================

export const EntityCollectionsGetMessageSchema = z.object({
  includeCounts: z.boolean().optional(),
  visibleCollections: z.array(z.number()).optional(),
  // With a caller description, each collection says whether that caller may
  // write facts to it, by Archivist's create rule (#1102).
  callerScope: DeleteScopeSchema.optional(),
});

export type EntityCollectionsGetMessage = z.infer<
  typeof EntityCollectionsGetMessageSchema
>;

export const EntityCollectionsGetRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("entity:collections-get"),
  payload: EntityCollectionsGetMessageSchema,
});

export type EntityCollectionsGetRequest = z.infer<
  typeof EntityCollectionsGetRequestSchema
>;

export const EntityCollectionsGetResponseSchema = BaseResponseSchema.extend({
  data: z
    .array(
      z.object({
        name: z.string(),
        uid: z.number(),
        writable: z.boolean().optional(),
        // Marked by Portal from the session: the caller's default (#1102)
        isDefault: z.boolean().optional(),
        // Marked by Portal from the session: a collection the caller owns
        // (#1288; their default included)
        isOwned: z.boolean().optional(),
      }),
    )
    .optional(),
});

export type EntityCollectionsGetResponse = z.infer<
  typeof EntityCollectionsGetResponseSchema
>;

// =====================================================
// ENTITY COLLECTION CREATE CONTRACT
// =====================================================

/**
 * Create a collection (#1288). It is private: its classification lives in
 * the collection itself, so only those who can see the collection see it.
 * Portal records the caller as its owner (in Shutter) once it exists, and
 * stamps `author` from the session.
 */
export const EntityCollectionCreateMessageSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  author: z.string().optional(),
});

export type EntityCollectionCreateMessage = z.infer<
  typeof EntityCollectionCreateMessageSchema
>;

export const EntityCollectionCreateRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("entity:collection-create"),
  payload: EntityCollectionCreateMessageSchema,
});

export type EntityCollectionCreateRequest = z.infer<
  typeof EntityCollectionCreateRequestSchema
>;

export const EntityCollectionCreateResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    uid: z.number(),
    name: z.string(),
    description: z.string().optional(),
  }),
});

export type EntityCollectionCreateResponse = z.infer<
  typeof EntityCollectionCreateResponseSchema
>;

// =====================================================
// ENTITY COLLECTION UPDATE CONTRACT
// =====================================================

/**
 * Rename / redescribe a collection (#1072). `callerScope` describes the
 * caller (Portal builds it from the session, never from the client) and
 * Archivist applies the rules: a caller may rename their own default
 * collection, an admin any collection they can see.
 */
export const EntityCollectionUpdateMessageSchema = z.object({
  uid: z.number(),
  name: z.string().min(1),
  description: z.string().optional(),
  callerScope: DeleteScopeSchema,
});

export type EntityCollectionUpdateMessage = z.infer<
  typeof EntityCollectionUpdateMessageSchema
>;

export const EntityCollectionUpdateRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("entity:collection-update"),
  payload: EntityCollectionUpdateMessageSchema,
});

export type EntityCollectionUpdateRequest = z.infer<
  typeof EntityCollectionUpdateRequestSchema
>;

export const EntityCollectionUpdateResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    uid: z.number(),
    name: z.string(),
    description: z.string().optional(),
    updatedFactCount: z.number(),
    settingsUpdated: z.boolean().optional(),
  }),
});

export type EntityCollectionUpdateResponse = z.infer<
  typeof EntityCollectionUpdateResponseSchema
>;

// =====================================================
// ENTITY COLLECTION DELETE CONTRACT
// =====================================================

/**
 * Delete a collection and every fact in it (#1061). Facts are always deleted:
 * clearing them to NULL made them global (readable by every user), and moving
 * them into 1049 made them public, so both published private facts.
 *
 * `deleteScope` describes the caller (Portal builds it from the session,
 * Shutter describes itself for account teardown); Archivist applies the rules.
 * Since #1288 an owner may delete a collection they own, except their default
 * and except while it is public. It is refused when facts in other
 * collections point at things defined only in this one, or when it would cut
 * anything off from 730000 "anything" (#1073, which removed the confirmation
 * that let such references dangle); `entity:collection-references` says so
 * beforehand.
 */
export const EntityCollectionDeleteMessageSchema = z.object({
  uid: z.number(),
  deleteScope: DeleteScopeSchema,
});

export type EntityCollectionDeleteMessage = z.infer<
  typeof EntityCollectionDeleteMessageSchema
>;

export const EntityCollectionDeleteRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("entity:collection-delete"),
  payload: EntityCollectionDeleteMessageSchema,
});

export type EntityCollectionDeleteRequest = z.infer<
  typeof EntityCollectionDeleteRequestSchema
>;

export const EntityCollectionDeleteResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    deletedCollection: z.object({
      uid: z.number(),
      name: z.string(),
    }),
    affectedFacts: z.object({
      count: z.number(),
      action: z.literal("deleted"),
    }),
    defaultCollectionCleared: z.boolean().optional(),
  }),
});

export type EntityCollectionDeleteResponse = z.infer<
  typeof EntityCollectionDeleteResponseSchema
>;

// =====================================================
// ENTITY COLLECTION REFERENCES CONTRACT (#1288)
// =====================================================

/**
 * What would dangle if the collection were deleted: facts in OTHER
 * collections, among those the caller can see, that use a thing defined only
 * in this collection (every defining 1146/1225/1726 fact of it sits there).
 * Same access rule as the delete.
 */
export const EntityCollectionReferencesMessageSchema = z.object({
  uid: z.number(),
  callerScope: DeleteScopeSchema,
});

export type EntityCollectionReferencesMessage = z.infer<
  typeof EntityCollectionReferencesMessageSchema
>;

export const CollectionReferencesSchema = z.object({
  uid: z.number(),
  /** Facts elsewhere that point at things defined only here. */
  count: z.number(),
  /** Up to 10 of them, lowest fact UID first. */
  examples: z.array(
    z.object({
      fact_uid: z.number(),
      collection_uid: z.number().nullable(),
      lh_object_name: z.string().nullable(),
      rel_type_name: z.string().nullable(),
      rh_object_name: z.string().nullable(),
    }),
  ),
  /**
   * Set when the delete would be refused whatever is confirmed, because it
   * would cut things off from 730000 "anything" (#1073): the refusal it would
   * answer, naming what the caller can see, or the opaque denial when one of
   * them is hidden.
   */
  refusal: z.string().optional(),
});

export type CollectionReferences = z.infer<typeof CollectionReferencesSchema>;

/**
 * The refusal when a delete or an empty (#1314) would leave facts elsewhere
 * pointing at things that no longer exist. Nothing confirms past it (#1073).
 */
export const COLLECTION_REFERENCED_MESSAGE =
  "Collection is still referenced: facts in other collections use things defined in it; remove or move them first";

// =====================================================
// ENTITY COLLECTION EMPTY CONTRACT (#1288)
// =====================================================

/**
 * Delete every fact in a collection the caller owns, but keep the collection
 * (its classification and memberships). Not the caller's default, and not
 * while it is public. Like a drop, it is refused with
 * COLLECTION_REFERENCED_MESSAGE when facts in other collections use things
 * defined only in this one (#1314), and when it would cut anything off from
 * 730000 "anything" (#1073).
 */
export const EntityCollectionEmptyMessageSchema = z.object({
  uid: z.number(),
  callerScope: DeleteScopeSchema,
});

export type EntityCollectionEmptyMessage = z.infer<
  typeof EntityCollectionEmptyMessageSchema
>;

export const CollectionEmptiedSchema = z.object({
  uid: z.number(),
  name: z.string(),
  deletedFactCount: z.number(),
});

export type CollectionEmptied = z.infer<typeof CollectionEmptiedSchema>;

// =====================================================
// ENTITY RENAME CONTRACT
// =====================================================

/**
 * Rename an entity by UID. Replaces the entity's denormalized name string
 * across every UID-paired name column in the facts table (object / rel_type /
 * role / uom / context slots), strictly filtered to rows whose paired UID
 * equals entity_uid (so homonymous entities are untouched).
 *
 * `callerScope` describes the caller (#1074; Portal builds it from the
 * session, never from the client) and Archivist applies the rules: every
 * fact defining the entity must sit in a collection the caller may write.
 */
export const EntityRenameMessageSchema = z.object({
  entity_uid: z.number().int().positive(),
  new_name: z.string().min(1),
  callerScope: DeleteScopeSchema,
});

export type EntityRenameMessage = z.infer<typeof EntityRenameMessageSchema>;

// =====================================================
// ENTITY DELETE CONTRACT
// =====================================================

export const EntityDeleteMessageSchema = z.object({
  uid: z.number(),
  deleteScope: DeleteScopeSchema,
});

export type EntityDeleteMessage = z.infer<typeof EntityDeleteMessageSchema>;

export const EntityBatchDeleteMessageSchema = z.object({
  uids: z.array(z.number()),
  deleteScope: DeleteScopeSchema,
});

export type EntityBatchDeleteMessage = z.infer<
  typeof EntityBatchDeleteMessageSchema
>;

export const EntityDeleteRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("entity:delete"),
  payload: EntityDeleteMessageSchema,
});

export type EntityDeleteRequest = z.infer<typeof EntityDeleteRequestSchema>;

export const EntityDeleteResponseSchema = BaseResponseSchema.extend({
  data: z
    .object({
      uid: z.number(),
      success: z.boolean(),
    })
    .optional(),
});

export type EntityDeleteResponse = z.infer<typeof EntityDeleteResponseSchema>;

// =====================================================
// ACTION CONSTANTS
// =====================================================

export const EntityActions = {
  METADATA_GET: "entity:metadata-get",
  BATCH_RESOLVE: "entity:batch-resolve",
  CATEGORY_GET: "entity:category-get",
  TYPE_GET: "entity:type-get",
  COLLECTIONS_GET: "entity:collections-get",
  PUBLIC_COLLECTIONS_GET: "entity:public-collections-get",
  PERSONAL_COLLECTION_CREATE: "entity:personal-collection-create",
  COLLECTION_CREATE: "entity:collection-create",
  COLLECTION_UPDATE: "entity:collection-update",
  COLLECTION_DELETE: "entity:collection-delete",
  COLLECTION_REFERENCES: "entity:collection-references",
  COLLECTION_EMPTY: "entity:collection-empty",
  RENAME: "entity:rename",
  DELETE: "entity:delete",
  DELETE_BATCH: "entity:delete-batch",
} as const;

export type EntityActionType =
  (typeof EntityActions)[keyof typeof EntityActions];

// =====================================================
// EVENT CONSTANTS (for real-time updates)
// =====================================================

// Payloads on Archivist's socket: `deletion-events.ts` (#1050) and
// `change-events.ts` (#1377).
export const EntityEvents = {
  DELETED: "entity:deleted",
  RENAMED: "entity:renamed",
  COLLECTION_UPDATED: "entity:collection-updated",
} as const;

export type EntityEventType = (typeof EntityEvents)[keyof typeof EntityEvents];

export type EntitiesMetadataInput = z.infer<typeof EntitiesMetadataInputSchema>;
export type EntitiesMetadataRequest = z.infer<
  typeof EntitiesMetadataRequestSchema
>;
export type EntitiesMetadataResponse = z.infer<
  typeof EntitiesMetadataResponseSchema
>;
