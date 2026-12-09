import { z } from "zod";
import { uidSchema } from "@relica/types";

// Aperture WebSocket Actions - based on Clojure implementation
export const ApertureActions = {
  // Environment Operations
  ENVIRONMENT_GET: "aperture.environment/get",
  ENVIRONMENT_LIST: "aperture.environment/list",
  ENVIRONMENT_CREATE: "aperture.environment/create",
  ENVIRONMENT_DELETE: "aperture.environment/delete",
  ENVIRONMENT_CLEAR: "aperture.environment/clear",
  ENVIRONMENT_CLEAR_ALL: "aperture.environment/clear-all",

  // Search Operations
  SEARCH_LOAD_TEXT: "aperture.search/load-text",
  SEARCH_LOAD_UID: "aperture.search/load-uid",

  // Specialization Operations
  SPECIALIZATION_LOAD_FACT: "aperture.specialization/load-fact",
  SPECIALIZATION_LOAD: "aperture.specialization/load",

  // Entity Operations
  ENTITY_LOAD: "aperture.entity/load",
  ENTITY_UNLOAD: "aperture.entity/unload",

  ENTITY_LOAD_MULTIPLE: "aperture.entity/load-multiple",
  ENTITY_UNLOAD_MULTIPLE: "aperture.entity/unload-multiple",

  SELECT_ENTITY: "aperture.entity/select",
  ENTITY_DESELECT: "aperture.entity/deselect",

  SELECT_FACT: "aperture.fact/select",
  DESELECT_FACT: "aperture.fact/deselect",

  // Subtype Operations
  SUBTYPE_LOAD: "aperture.subtype/load",

  SUBTYPE_LOAD_CONE: "aperture.subtype/load-cone",
  SUBTYPE_UNLOAD_CONE: "aperture.subtype/unload-cone",

  // Classification Operations
  CLASSIFICATION_LOAD: "aperture.classification/load",
  CLASSIFICATION_LOAD_FACT: "aperture.classification/load-fact",

  // Composition Operations
  COMPOSITION_LOAD: "aperture.composition/load",
  COMPOSITION_LOAD_IN: "aperture.composition/load-in",

  // Connection Operations
  CONNECTION_LOAD: "aperture.connection/load",
  CONNECTION_LOAD_IN: "aperture.connection/load-in",

  // Relation Operations
  RELATION_REQUIRED_ROLES_LOAD: "aperture.relation/required-roles-load",
  RELATION_ROLE_PLAYERS_LOAD: "aperture.relation/role-players-load",
  RELATION_INSTANCE_LOAD: "aperture.relation/instance-load",

  // Fact-related Events
  FACTS_LOADED: "aperture.facts/loaded",
  FACTS_UNLOADED: "aperture.facts/unloaded",

  //
  LOAD_ALL_RELATED_FACTS: "aperture.facts/load-all-related",
} as const;

export const ApertureEvents = {
  LOADED_FACTS: "aperture.facts/loaded",
  UNLOADED_FACTS: "aperture.facts/unloaded",
  // Facts an environment holds were rewritten in the graph (#1377)
  UPDATED_FACTS: "aperture.facts/updated",
  ENTITY_SELECTED: "aperture.entity/selected",
  FACT_SELECTED: "aperture.fact/selected",
  FACT_DESELECTED: "aperture.fact/deselected",
  ENTITY_DESELECTED: "aperture.entity/deselected",
  // SELECTED_NONE: 'system:selectedNone',
  // ENTITIES_CLEARED: 'system:entitiesCleared',
  // STATE_INITIALIZED: 'system:stateInitialized',
  // STATE_CHANGED: 'system:stateChanged',
  // LOADED_MODELS: 'system:loadedModels',
  // UNLOADED_MODELS: 'system:unloadedModels',
  // UPDATE_CATEGORY_DESCENDANTS_CACHE: 'system:updateCategoryDescendantsCache',
} as const;

/**
 * Which actor caused an environment change — the user, or the agent acting on
 * their behalf (#995, ADR-027).
 *
 * Optional everywhere for wire compatibility. Absence means the source is
 * unknown or legacy; it is not evidence that a user initiated the change.
 * Consumers that surface agent activity should react only to an explicit
 * `"agent"` value.
 *
 * Portal stamps it, and never takes it from a client's payload: `"agent"` on
 * the agent's REST routes (`EnvironmentManagementService`), `"user"` on the
 * `PortalUserActions` socket handlers Viewfinder uses. What still arrives
 * without one — a deletion eviction, a reconcile repair — has no actor.
 */
export const EnvironmentChangeOriginSchema = z.enum(["user", "agent"]);
export type EnvironmentChangeOrigin = z.infer<
  typeof EnvironmentChangeOriginSchema
>;

// Base schemas
const BaseUserPayloadSchema = z.object({
  userId: z.number(),
});

// Environments are UUID-backed today. Numeric IDs remain accepted on the wire
// for legacy callers while clients migrate to the canonical string form.
const EnvironmentIdSchema = z.union([z.string(), z.number()]);

// `origin` lives on the base rather than on each mutating request because
// there are two dozen of them (entity, subtype, classification, composition,
// connection, ...) and an enumeration would silently miss one — a missed
// schema is an environment change that can never be attributed. It does reach
// a couple of reads, e.g. EnvironmentGetRequestSchema, which is harmless: the
// field is optional and unread there.
const BaseEnvironmentPayloadSchema = BaseUserPayloadSchema.extend({
  environmentId: EnvironmentIdSchema.optional(),
  origin: EnvironmentChangeOriginSchema.optional(),
});

const BaseEntityPayloadSchema = BaseEnvironmentPayloadSchema.extend({
  entityUid: uidSchema,
});

// Environment Operations
export const EnvironmentGetRequestSchema = BaseEnvironmentPayloadSchema;
export const EnvironmentListRequestSchema = BaseUserPayloadSchema;
export const EnvironmentCreateRequestSchema = BaseUserPayloadSchema.extend({
  name: z.string(),
});
export const EnvironmentDeleteRequestSchema = z.object({
  userId: z.string(),
  environmentId: z.string(),
});
export const EnvironmentClearRequestSchema = BaseEnvironmentPayloadSchema;

// Search Operations
export const SearchLoadTextRequestSchema = BaseUserPayloadSchema.extend({
  term: z.string(),
  visibleCollections: z.array(uidSchema),
});

export const SearchLoadUidRequestSchema = BaseUserPayloadSchema.extend({
  uid: uidSchema,
  visibleCollections: z.array(uidSchema),
});

// Specialization Operations
export const SpecializationLoadFactRequestSchema =
  BaseEnvironmentPayloadSchema.extend({
    uid: uidSchema,
    visibleCollections: z.array(uidSchema),
  });

export const SpecializationLoadRequestSchema =
  BaseEnvironmentPayloadSchema.extend({
    uid: uidSchema,
    visibleCollections: z.array(uidSchema),
  });

// Entity Operations
export const EntityLoadRequestSchema = BaseEntityPayloadSchema.extend({
  visibleCollections: z.array(uidSchema),
});
export const EntityUnloadRequestSchema = BaseEntityPayloadSchema;
export const EntitySelectRequestSchema = BaseEntityPayloadSchema;
export const EntityDeselectRequestSchema = BaseEnvironmentPayloadSchema;

export const EntityLoadMultipleRequestSchema =
  BaseEnvironmentPayloadSchema.extend({
    entityUids: z.array(uidSchema),
    visibleCollections: z.array(uidSchema),
  });

export const EntityUnloadMultipleRequestSchema =
  BaseEnvironmentPayloadSchema.extend({
    entityUids: z.array(uidSchema),
  });

// Subtype Operations
export const SubtypeLoadRequestSchema = BaseEntityPayloadSchema.extend({
  visibleCollections: z.array(uidSchema),
});
export const SubtypeLoadConeRequestSchema = BaseEntityPayloadSchema.extend({
  visibleCollections: z.array(uidSchema),
});
export const SubtypeUnloadConeRequestSchema = BaseEntityPayloadSchema.extend({
  visibleCollections: z.array(uidSchema),
});

// Classification Operations
export const ClassificationLoadRequestSchema = BaseEntityPayloadSchema.extend({
  visibleCollections: z.array(uidSchema),
});
export const ClassificationLoadFactRequestSchema =
  BaseEntityPayloadSchema.extend({
    visibleCollections: z.array(uidSchema),
  });

// Composition Operations
export const CompositionLoadRequestSchema = BaseEntityPayloadSchema.extend({
  visibleCollections: z.array(uidSchema),
});
export const CompositionLoadInRequestSchema = BaseEntityPayloadSchema.extend({
  visibleCollections: z.array(uidSchema),
});

// Connection Operations
export const ConnectionLoadRequestSchema = BaseEntityPayloadSchema.extend({
  visibleCollections: z.array(uidSchema),
});
export const ConnectionLoadInRequestSchema = BaseEntityPayloadSchema.extend({
  visibleCollections: z.array(uidSchema),
});

// Relation Operations
export const RelationRequiredRolesLoadRequestSchema =
  BaseEnvironmentPayloadSchema.extend({
    uid: uidSchema,
    visibleCollections: z.array(uidSchema),
  });

export const RelationRolePlayersLoadRequestSchema =
  BaseEnvironmentPayloadSchema.extend({
    uid: uidSchema,
    visibleCollections: z.array(uidSchema),
  });

// #948: load a single fact instance (server re-fetches by factUid, scoped)
export const RelationInstanceLoadRequestSchema =
  BaseEnvironmentPayloadSchema.extend({
    factUid: uidSchema,
    visibleCollections: z.array(uidSchema),
  });

// Response schemas
const FactSchema = z.object({
  fact_uid: uidSchema,
  lh_object_uid: uidSchema,
  lh_object_name: z.string(),
  rel_type_uid: uidSchema,
  rel_type_name: z.string(),
  rh_object_uid: uidSchema,
  rh_object_name: z.string(),
  full_definition: z.string().optional(),
  uom_uid: uidSchema.optional(),
  uom_name: z.string().optional(),
});

const EnvironmentSchema = z.object({
  id: EnvironmentIdSchema,
  user_id: z.number(),
  name: z.string(),
  facts: z.array(FactSchema),
  selected_entity_id: uidSchema.optional(),
});

export const SuccessResponseSchema = z.object({
  success: z.literal(true),
  environment: EnvironmentSchema.optional(),
  facts: z.array(FactSchema).optional(),
  factUidsRemoved: z.array(uidSchema).optional(),
  modelUidsRemoved: z.array(uidSchema).optional(),
});

export const ErrorResponseSchema = z.object({
  success: z.literal(false),
  error: z.string(),
});

export const ApertureResponseSchema = z.union([
  SuccessResponseSchema,
  ErrorResponseSchema,
]);

// Event schemas
export const FactsLoadedEventSchema = z.object({
  type: z.literal("aperture.facts/loaded"),
  facts: z.array(FactSchema),
  userId: z.number(),
  environmentId: EnvironmentIdSchema,
});

export const FactsUnloadedEventSchema = z.object({
  type: z.literal("aperture.facts/unloaded"),
  factUids: z.array(uidSchema),
  modelUids: z.array(uidSchema).optional(),
  userId: z.number(),
  environmentId: EnvironmentIdSchema,
});

/**
 * Facts an environment already held, as they now read after Archivist
 * rewrote them (an edit, a rename, a collection update, #1377). A cascade
 * like an eviction: no actor asked for it, so it carries no `origin` (#995).
 */
export const FactsUpdatedEventSchema = z.object({
  type: z.literal("aperture.facts/updated"),
  facts: z.array(FactSchema),
  userId: z.number(),
  environmentId: EnvironmentIdSchema,
});

export const EntitySelectedEventSchema = z.object({
  type: z.literal("aperture.entity/selected"),
  entityUid: uidSchema,
  userId: z.number(),
  environmentId: EnvironmentIdSchema,
});

export const EntityDeselectedEventSchema = z.object({
  type: z.literal("aperture.entity/deselected"),
  userId: z.number(),
  environmentId: EnvironmentIdSchema,
});

// Type exports
export type EnvironmentGetRequest = z.infer<typeof EnvironmentGetRequestSchema>;
export type EnvironmentListRequest = z.infer<
  typeof EnvironmentListRequestSchema
>;
export type EnvironmentCreateRequest = z.infer<
  typeof EnvironmentCreateRequestSchema
>;
export type EnvironmentClearRequest = z.infer<
  typeof EnvironmentClearRequestSchema
>;

export type SearchLoadTextRequest = z.infer<typeof SearchLoadTextRequestSchema>;
export type SearchLoadUidRequest = z.infer<typeof SearchLoadUidRequestSchema>;

export type SpecializationLoadFactRequest = z.infer<
  typeof SpecializationLoadFactRequestSchema
>;
export type SpecializationLoadRequest = z.infer<
  typeof SpecializationLoadRequestSchema
>;

export type EntityLoadRequest = z.infer<typeof EntityLoadRequestSchema>;
export type EntityUnloadRequest = z.infer<typeof EntityUnloadRequestSchema>;
export type EntitySelectRequest = z.infer<typeof EntitySelectRequestSchema>;
export type EntityDeselectRequest = z.infer<typeof EntityDeselectRequestSchema>;
export type EntityLoadMultipleRequest = z.infer<
  typeof EntityLoadMultipleRequestSchema
>;
export type EntityUnloadMultipleRequest = z.infer<
  typeof EntityUnloadMultipleRequestSchema
>;

export type SubtypeLoadRequest = z.infer<typeof SubtypeLoadRequestSchema>;
export type SubtypeLoadConeRequest = z.infer<
  typeof SubtypeLoadConeRequestSchema
>;
export type SubtypeUnloadConeRequest = z.infer<
  typeof SubtypeUnloadConeRequestSchema
>;

export type ClassificationLoadRequest = z.infer<
  typeof ClassificationLoadRequestSchema
>;
export type ClassificationLoadFactRequest = z.infer<
  typeof ClassificationLoadFactRequestSchema
>;

export type CompositionLoadRequest = z.infer<
  typeof CompositionLoadRequestSchema
>;
export type CompositionLoadInRequest = z.infer<
  typeof CompositionLoadInRequestSchema
>;

export type ConnectionLoadRequest = z.infer<typeof ConnectionLoadRequestSchema>;
export type ConnectionLoadInRequest = z.infer<
  typeof ConnectionLoadInRequestSchema
>;

export type RelationRequiredRolesLoadRequest = z.infer<
  typeof RelationRequiredRolesLoadRequestSchema
>;
export type RelationRolePlayersLoadRequest = z.infer<
  typeof RelationRolePlayersLoadRequestSchema
>;
export type RelationInstanceLoadRequest = z.infer<
  typeof RelationInstanceLoadRequestSchema
>;

export type ApertureResponse = z.infer<typeof ApertureResponseSchema>;
export type SuccessResponse = z.infer<typeof SuccessResponseSchema>;
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export type FactsLoadedEvent = z.infer<typeof FactsLoadedEventSchema>;
export type FactsUnloadedEvent = z.infer<typeof FactsUnloadedEventSchema>;
export type FactsUpdatedEvent = z.infer<typeof FactsUpdatedEventSchema>;
export type EntitySelectedEvent = z.infer<typeof EntitySelectedEventSchema>;
export type EntityDeselectedEvent = z.infer<typeof EntityDeselectedEventSchema>;

export type Fact = z.infer<typeof FactSchema>;
export type Environment = z.infer<typeof EnvironmentSchema>;

export type ApertureActionType =
  (typeof ApertureActions)[keyof typeof ApertureActions];
