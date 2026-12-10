/**
 * Static catalog of all Portal-routed WebSocket actions.
 * Each entry maps to a @SubscribeMessage handler in portal.gateway.ts.
 */

export interface ActionField {
  name: string;
  /** A UID is text (#33): digits, or a `#` number such as "#34E-1". */
  type: "string" | "number" | "uid" | "boolean" | "object" | "array";
  required: boolean;
  description?: string;
  default?: unknown;
}

export interface ActionDef {
  id: string;
  topic: string;
  service: string;
  group: string;
  description: string;
  payloadExample: Record<string, unknown>;
  payloadFields: ActionField[];
  dangerous?: boolean;
}

export interface ActionGroup {
  name: string;
  service: string;
  actions: ActionDef[];
}

// ─── Portal / Environment ────────────────────────────────────────────────────

const portalEnvironmentActions: ActionDef[] = [
  {
    id: "SELECT_ENTITY",
    topic: "user:selectEntity",
    service: "Aperture",
    group: "Environment",
    description: "Select an entity in the current environment",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID to select",
      },
    ],
  },
  {
    id: "SELECT_FACT",
    topic: "user:selectFact",
    service: "Aperture",
    group: "Environment",
    description: "Select a fact in the current environment",
    payloadExample: { uid: "100001" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Fact UID to select",
      },
    ],
  },
  {
    id: "SELECT_NONE",
    topic: "user:selectNone",
    service: "Aperture",
    group: "Environment",
    description: "Deselect the currently selected entity",
    payloadExample: {},
    payloadFields: [],
  },
  {
    id: "LOAD_ENTITY",
    topic: "user:loadEntity",
    service: "Aperture",
    group: "Environment",
    description: "Load an entity into the working environment",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID to load",
      },
    ],
  },
  {
    id: "LOAD_ENTITIES",
    topic: "user:loadEntities",
    service: "Aperture",
    group: "Environment",
    description: "Load multiple entities into the working environment",
    payloadExample: { uids: ["730044", "730000"] },
    payloadFields: [
      {
        name: "uids",
        type: "array",
        required: true,
        description: "Array of entity UIDs",
      },
    ],
  },
  {
    id: "UNLOAD_ENTITY",
    topic: "user:unloadEntity",
    service: "Aperture",
    group: "Environment",
    description: "Unload an entity from the working environment",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID to unload",
      },
    ],
  },
  {
    id: "UNLOAD_ENTITIES",
    topic: "user:unloadEntities",
    service: "Aperture",
    group: "Environment",
    description: "Unload multiple entities from the working environment",
    payloadExample: { uids: ["730044", "730000"] },
    payloadFields: [
      {
        name: "uids",
        type: "array",
        required: true,
        description: "Array of entity UIDs",
      },
    ],
  },
  {
    id: "LOAD_SPECIALIZATION_HIERARCHY",
    topic: "user:loadSpecializationHierarchy",
    service: "Aperture",
    group: "Environment",
    description: "Load specialization hierarchy for an entity",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Root entity UID",
      },
    ],
  },
  {
    id: "LOAD_SUBTYPES_CONE",
    topic: "user:loadSubtypesCone",
    service: "Aperture",
    group: "Environment",
    description: "Load the full subtypes cone for an entity",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Root entity UID",
      },
    ],
  },
  {
    id: "UNLOAD_SUBTYPES_CONE",
    topic: "user:unloadSubtypesCone",
    service: "Aperture",
    group: "Environment",
    description: "Unload the subtypes cone for an entity",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Root entity UID",
      },
    ],
  },
  {
    id: "LOAD_ALL_RELATED_FACTS",
    topic: "user:loadAllRelatedFacts",
    service: "Aperture",
    group: "Environment",
    description: "Load all facts related to an entity",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID",
      },
    ],
  },
  {
    id: "CLEAR_ENTITIES",
    topic: "user:clearEntities",
    service: "Aperture",
    group: "Environment",
    description: "Clear all entities from the working environment",
    payloadExample: {},
    payloadFields: [],
    dangerous: true,
  },
];

// ─── Portal / Query & Search ─────────────────────────────────────────────────

const portalQueryActions: ActionDef[] = [
  {
    id: "EXECUTE_QUERY",
    topic: "user:executeQuery",
    service: "Archivist",
    group: "Query",
    description: "Execute a GEL query against the knowledge graph",
    payloadExample: {
      query: "< physical object > is a specialization of < ? >",
      page: 1,
      pageSize: 50,
    },
    payloadFields: [
      {
        name: "query",
        type: "string",
        required: true,
        description: "GEL query string",
      },
      {
        name: "page",
        type: "number",
        required: false,
        description: "Page number",
        default: 1,
      },
      {
        name: "pageSize",
        type: "number",
        required: false,
        description: "Results per page",
        default: 50,
      },
    ],
  },
  {
    id: "VALIDATE_QUERY",
    topic: "user:validateQuery",
    service: "Archivist",
    group: "Query",
    description: "Validate a GEL query without executing it",
    payloadExample: {
      query: "< physical object > is a specialization of < ? >",
    },
    payloadFields: [
      {
        name: "query",
        type: "string",
        required: true,
        description: "GEL query string",
      },
    ],
  },
  {
    id: "EXECUTE_SEARCH",
    topic: "user:executeSearch",
    service: "Archivist",
    group: "Search",
    description: "Full-text search across the knowledge graph",
    payloadExample: { searchTerm: "physical object", page: 1, pageSize: 50 },
    payloadFields: [
      {
        name: "searchTerm",
        type: "string",
        required: true,
        description: "Search term",
      },
      { name: "page", type: "number", required: false, default: 1 },
      { name: "pageSize", type: "number", required: false, default: 50 },
      {
        name: "filter",
        type: "object",
        required: false,
        description: "Optional filter criteria",
      },
    ],
  },
  {
    id: "EXECUTE_UID_SEARCH",
    topic: "user:executeUidSearch",
    service: "Archivist",
    group: "Search",
    description: "Search by UID",
    payloadExample: { uid: "730044", page: 1, pageSize: 50 },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "UID to search for",
      },
      { name: "page", type: "number", required: false, default: 1 },
      { name: "pageSize", type: "number", required: false, default: 50 },
    ],
  },
  {
    id: "GET_COLLECTIONS",
    topic: "user:getCollections",
    service: "Archivist",
    group: "Search",
    description: "List all visible collections",
    payloadExample: { includeCounts: true },
    payloadFields: [
      {
        name: "includeCounts",
        type: "boolean",
        required: false,
        default: true,
      },
    ],
  },
  {
    id: "GET_SPECIALIZATION_HIERARCHY",
    topic: "user:getSpecializationHierarchy",
    service: "Archivist",
    group: "Query",
    description: "Get full specialization hierarchy for an entity",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID",
      },
    ],
  },
];

// ─── Portal / Delete ─────────────────────────────────────────────────────────

const portalDeleteActions: ActionDef[] = [
  {
    id: "DELETE_ENTITY",
    topic: "user:deleteEntity",
    service: "Archivist",
    group: "Delete",
    description: "Permanently delete an entity and all its facts",
    payloadExample: { uid: "" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID to delete",
      },
    ],
    dangerous: true,
  },
  {
    id: "DELETE_FACT",
    topic: "user:deleteFact",
    service: "Archivist",
    group: "Delete",
    description: "Permanently delete a fact",
    payloadExample: { uid: "" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Fact UID to delete",
      },
    ],
    dangerous: true,
  },
];

// ─── Portal / Export ─────────────────────────────────────────────────────────

const portalExportActions: ActionDef[] = [
  {
    id: "START_BULK_EXPORT",
    topic: "user:startBulkExport",
    service: "Prism",
    group: "Export",
    description: "Start a bulk export of facts",
    payloadExample: {
      criteria: { collections: [], factTypes: [] },
      options: { format: "csv", includeMetadata: true, maxRecords: 10000 },
    },
    payloadFields: [
      {
        name: "criteria",
        type: "object",
        required: true,
        description: "Export filter criteria",
      },
      {
        name: "options",
        type: "object",
        required: true,
        description: "Export options (format, maxRecords, etc.)",
      },
    ],
  },
  {
    id: "GET_EXPORT_CREATORS",
    topic: "user:getExportCreators",
    service: "Prism",
    group: "Export",
    description: "List available fact creators for export filtering",
    payloadExample: {},
    payloadFields: [],
  },
  {
    id: "GET_EXPORT_FACT_TYPES",
    topic: "user:getExportFactTypes",
    service: "Prism",
    group: "Export",
    description: "List available fact types for export filtering",
    payloadExample: {},
    payloadFields: [],
  },
  {
    id: "GET_EXPORT_PREVIEW",
    topic: "user:getExportPreview",
    service: "Prism",
    group: "Export",
    description: "Preview export record count before executing",
    payloadExample: { criteria: { collections: [] } },
    payloadFields: [
      {
        name: "criteria",
        type: "object",
        required: true,
        description: "Export filter criteria",
      },
    ],
  },
  {
    id: "VALIDATE_GEL_QUERY",
    topic: "user:validateGelQuery",
    service: "Prism",
    group: "Export",
    description: "Validate a GEL query for export with performance estimation",
    payloadExample: {
      query: "< physical object > is a specialization of < ? >",
      estimatePerformance: true,
    },
    payloadFields: [
      {
        name: "query",
        type: "string",
        required: true,
        description: "GEL query to validate",
      },
      {
        name: "estimatePerformance",
        type: "boolean",
        required: false,
        default: true,
      },
    ],
  },
];

// ─── Portal / Chat ───────────────────────────────────────────────────────────

const portalChatActions: ActionDef[] = [
  {
    id: "CHAT_USER_INPUT",
    topic: "user:chatUserInput",
    service: "NOUS",
    group: "Chat",
    description:
      "Send a chat message to the AI agent (response comes via event)",
    payloadExample: { message: "What is a physical object?" },
    payloadFields: [
      {
        name: "message",
        type: "string",
        required: true,
        description: "Chat message text",
      },
    ],
  },
];

// ─── Fact Actions ────────────────────────────────────────────────────────────

const factActions: ActionDef[] = [
  {
    id: "FACT_CREATE",
    topic: "fact:create",
    service: "Archivist",
    group: "Facts",
    description: "Create a new fact",
    payloadExample: {
      fact: {
        lh_object_uid: "730044",
        rel_type_uid: "1146",
        rh_object_uid: "730000",
        lh_object_name: "car",
        rel_type_name: "is a specialization of",
        rh_object_name: "physical object",
      },
    },
    payloadFields: [
      {
        name: "fact",
        type: "object",
        required: true,
        description: "Fact object with lh/rel/rh UIDs and names",
      },
    ],
  },
  {
    id: "FACT_SUBMIT",
    topic: "fact:submitFact",
    service: "Archivist",
    group: "Facts",
    description: "Submit a single fact (with validation)",
    payloadExample: {
      fact: {
        lh_object_uid: "730044",
        rel_type_uid: "1146",
        rh_object_uid: "730000",
        lh_object_name: "car",
        rel_type_name: "is a specialization of",
        rh_object_name: "physical object",
        collection_uid: null,
      },
    },
    payloadFields: [
      {
        name: "fact",
        type: "object",
        required: true,
        description: "Fact to submit",
      },
    ],
  },
  {
    id: "FACT_SUBMIT_BATCH",
    topic: "fact:submitBatch",
    service: "Archivist",
    group: "Facts",
    description: "Submit multiple facts in batch (with validation)",
    payloadExample: { facts: [] },
    payloadFields: [
      {
        name: "facts",
        type: "array",
        required: true,
        description: "Array of fact objects",
      },
    ],
  },
  {
    id: "FACT_VALIDATE",
    topic: "fact:validate",
    service: "Archivist",
    group: "Facts",
    description: "Validate a fact without persisting",
    payloadExample: {
      fact: {
        lh_object_uid: "730044",
        rel_type_uid: "1146",
        rh_object_uid: "730000",
        lh_object_name: "car",
        rel_type_name: "is a specialization of",
        rh_object_name: "physical object",
      },
    },
    payloadFields: [
      {
        name: "fact",
        type: "object",
        required: true,
        description: "Fact to validate",
      },
    ],
  },
  {
    id: "FACT_UPDATE",
    topic: "fact:update",
    service: "Archivist",
    group: "Facts",
    description:
      "Update an existing fact: its UID and the columns to change, side by side. Portal adds your scope; a fact you may not change is refused (#1051).",
    payloadExample: { fact_uid: "", full_definition: "" },
    payloadFields: [
      {
        name: "fact_uid",
        type: "uid",
        required: true,
        description: "Fact UID to update",
      },
      {
        name: "full_definition",
        type: "string",
        required: false,
        description:
          "Any fact column to change (e.g. full_definition, rel_type_name); collection_uid moves the fact",
      },
    ],
  },
  {
    id: "FACT_GET",
    topic: "fact:get",
    service: "Archivist",
    group: "Facts",
    description: "Get a single fact by UID",
    payloadExample: { uid: "100001" },
    payloadFields: [
      { name: "uid", type: "uid", required: true, description: "Fact UID" },
    ],
  },
  {
    id: "FACT_DELETE",
    topic: "fact:delete",
    service: "Archivist",
    group: "Facts",
    description: "Delete a fact by UID",
    payloadExample: { uid: "" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Fact UID to delete",
      },
    ],
    dangerous: true,
  },
  {
    id: "FACT_GET_DEFINITIVE",
    topic: "fact:getDefinitive",
    service: "Archivist",
    group: "Facts",
    description: "Get definitive facts for an entity",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID",
      },
    ],
  },
  {
    id: "FACT_GET_QUALIFICATIONS",
    topic: "fact:getQualifications",
    service: "Archivist",
    group: "Facts",
    description: "Get qualification facts for a fact UID",
    payloadExample: { uid: "100001" },
    payloadFields: [
      { name: "uid", type: "uid", required: true, description: "Fact UID" },
    ],
  },
  {
    id: "FACT_GET_RELATED_SUBTYPES_CONE",
    topic: "fact:getRelatedSubtypesCone",
    service: "Archivist",
    group: "Facts",
    description: "Get related subtypes cone for entity + relation type",
    payloadExample: { uid: "730044", rel_type_uid: "1146" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID",
      },
      {
        name: "rel_type_uid",
        type: "uid",
        required: true,
        description: "Relation type UID",
      },
    ],
  },
  {
    id: "FACT_RELATE_BY_TRIPLE",
    topic: "fact:relateByTriple",
    service: "Archivist",
    group: "Facts",
    description: "Create a relation between two entities by triple",
    payloadExample: {
      lh_uid: "730044",
      rel_type_uid: "1146",
      rh_uid: "730000",
    },
    payloadFields: [
      {
        name: "lh_uid",
        type: "uid",
        required: true,
        description: "Left-hand entity UID",
      },
      {
        name: "rel_type_uid",
        type: "uid",
        required: true,
        description: "Relation type UID",
      },
      {
        name: "rh_uid",
        type: "uid",
        required: true,
        description: "Right-hand entity UID",
      },
      {
        name: "collection_uid",
        type: "uid",
        required: false,
        description: "Collection UID",
      },
    ],
  },
  {
    id: "FACT_UNRELATE_BY_TRIPLE",
    topic: "fact:unrelateByTriple",
    service: "Archivist",
    group: "Facts",
    description: "Remove a relation between two entities by triple",
    payloadExample: {
      lh_uid: "730044",
      rel_type_uid: "1146",
      rh_uid: "730000",
    },
    payloadFields: [
      {
        name: "lh_uid",
        type: "uid",
        required: true,
        description: "Left-hand entity UID",
      },
      {
        name: "rel_type_uid",
        type: "uid",
        required: true,
        description: "Relation type UID",
      },
      {
        name: "rh_uid",
        type: "uid",
        required: true,
        description: "Right-hand entity UID",
      },
    ],
    dangerous: true,
  },
];

// ─── Clarity Actions ─────────────────────────────────────────────────────────

const clarityActions: ActionDef[] = [
  {
    id: "NAME_GET",
    topic: "clarity/name-get",
    service: "Clarity2",
    group: "Clarity",
    description: "Get the name for a UID",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID",
      },
    ],
  },
  {
    id: "NAME_GET_BATCH",
    topic: "clarity/name-get-batch",
    service: "Clarity2",
    group: "Clarity",
    description: "Get names for multiple UIDs",
    payloadExample: { uids: ["730044", "730000", "160170"] },
    payloadFields: [
      {
        name: "uids",
        type: "array",
        required: true,
        description: "Array of UIDs",
      },
    ],
  },
  {
    id: "DEFINITION_GET",
    topic: "clarity/definition-get",
    service: "Clarity2",
    group: "Clarity",
    description: "Get the definition for a UID",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID",
      },
    ],
  },
  {
    id: "DEFINITION_GET_BATCH",
    topic: "clarity/definition-get-batch",
    service: "Clarity2",
    group: "Clarity",
    description: "Get definitions for multiple UIDs",
    payloadExample: { uids: ["730044", "730000"] },
    payloadFields: [
      {
        name: "uids",
        type: "array",
        required: true,
        description: "Array of UIDs",
      },
    ],
  },
  {
    id: "INDIVIDUAL_GET",
    topic: "clarity/individual-get",
    service: "Clarity2",
    group: "Clarity",
    description: "Get full individual model for a UID",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Individual UID",
      },
    ],
  },
  {
    id: "KIND_GET",
    topic: "clarity/kind-get",
    service: "Clarity2",
    group: "Clarity",
    description: "Get full kind model for a UID",
    payloadExample: { uid: "730044" },
    payloadFields: [
      { name: "uid", type: "uid", required: true, description: "Kind UID" },
    ],
  },
  {
    id: "MODEL_GET",
    topic: "clarity/model-get",
    service: "Clarity2",
    group: "Clarity",
    description: "Get model (auto-detects kind vs individual) for a UID",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID",
      },
    ],
  },
  {
    id: "MODEL_GET_BATCH",
    topic: "clarity/model-get-batch",
    service: "Clarity2",
    group: "Clarity",
    description: "Get models for multiple UIDs",
    payloadExample: { uids: ["730044", "730000"] },
    payloadFields: [
      {
        name: "uids",
        type: "array",
        required: true,
        description: "Array of UIDs",
      },
    ],
  },
  {
    id: "LOCATION_IN_TIME_GET",
    topic: "clarity/location-in-time-get",
    service: "Clarity2",
    group: "Clarity",
    description: "Get location-in-time model for a UID",
    payloadExample: { uid: "730044" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Entity UID",
      },
    ],
  },
  {
    id: "PULL_FETCH",
    topic: "clarity/pull-fetch",
    service: "Clarity2",
    group: "Clarity",
    description: "Pull/fetch entity data using a pull spec",
    payloadExample: { rootUid: "730044", spec: {} },
    payloadFields: [
      {
        name: "rootUid",
        type: "uid",
        required: true,
        description: "Root entity UID",
      },
      {
        name: "spec",
        type: "object",
        required: true,
        description: "Pull specification",
      },
    ],
  },
];

// ─── Clarity / Modelling ─────────────────────────────────────────────────────

const clarityModellingActions: ActionDef[] = [
  {
    id: "PREVIEW_MODEL",
    topic: "modelling/preview",
    service: "Clarity2",
    group: "Modelling",
    description: "Preview facts that would be generated for a model",
    payloadExample: { modelType: "kind-of-physical-object", model: {} },
    payloadFields: [
      {
        name: "modelType",
        type: "string",
        required: true,
        description: "Model type identifier",
      },
      {
        name: "model",
        type: "object",
        required: true,
        description: "Model data",
      },
    ],
  },
  {
    id: "PERSIST_FACTS",
    topic: "modelling/persist-facts",
    service: "Clarity2",
    group: "Modelling",
    description: "Persist an array of facts to the knowledge graph",
    payloadExample: { facts: [], collectionUid: "", collectionName: "" },
    payloadFields: [
      {
        name: "facts",
        type: "array",
        required: true,
        description: "Array of fact objects",
      },
      {
        name: "collectionUid",
        type: "uid",
        required: true,
        description: "Target collection UID",
      },
      {
        name: "collectionName",
        type: "string",
        required: true,
        description: "Target collection name",
      },
    ],
  },
  {
    id: "SESSION_LIST_PROCEDURES",
    topic: "modelling/session-list-procedures",
    service: "Clarity2",
    group: "Modelling",
    description: "The procedures a modelling session can start with (#1157)",
    payloadExample: {},
    payloadFields: [],
  },
  {
    id: "SESSION_INIT",
    topic: "modelling/session-init",
    service: "Clarity2",
    group: "Modelling",
    description:
      "Start a modelling session; Portal adds who is asking and what they may read",
    payloadExample: {
      procedureId: "DNKPO",
      prefill: { "dnkpo-what": { name: "e-bike" } },
    },
    payloadFields: [
      {
        name: "procedureId",
        type: "string",
        required: true,
        description: "Procedure id (DNKPO, DNKA, DNKR, DNKRel, DNKO)",
      },
      {
        name: "prefill",
        type: "object",
        required: false,
        description: "Values to start from: { stepId: { fieldId: value } }",
      },
    ],
  },
  {
    id: "SESSION_EVENT",
    topic: "modelling/session-event",
    service: "Clarity2",
    group: "Modelling",
    description:
      "Drive a modelling session: SET_FIELD, NEXT, SKIP, PUSH_CHILD, BACK",
    payloadExample: {
      sessionId: "",
      event: { type: "SET_FIELD", fieldId: "name", value: "e-bike" },
    },
    payloadFields: [
      {
        name: "sessionId",
        type: "string",
        required: true,
        description: "Session ID",
      },
      {
        name: "event",
        type: "object",
        required: true,
        description: "Session event",
      },
    ],
  },
  {
    id: "SESSION_GET",
    topic: "modelling/session-get",
    service: "Clarity2",
    group: "Modelling",
    description: "A session's current view model (yours only)",
    payloadExample: { sessionId: "" },
    payloadFields: [
      {
        name: "sessionId",
        type: "string",
        required: true,
        description: "Session ID",
      },
    ],
  },
  {
    id: "SESSION_LIST",
    topic: "modelling/session-list",
    service: "Clarity2",
    group: "Modelling",
    description: "Your open modelling sessions",
    payloadExample: {},
    payloadFields: [],
  },
  {
    id: "SESSION_COMMIT",
    topic: "modelling/session-commit",
    service: "Clarity2",
    group: "Modelling",
    description: "Write the reviewed preview (its key) to a collection",
    payloadExample: { sessionId: "", previewKey: "", collectionUid: "" },
    payloadFields: [
      {
        name: "sessionId",
        type: "string",
        required: true,
        description: "Session ID",
      },
      {
        name: "previewKey",
        type: "string",
        required: true,
        description: "The key of the preview you reviewed",
      },
      {
        name: "collectionUid",
        type: "uid",
        required: false,
        description: "Collection to write to (default: yours)",
      },
    ],
  },
  {
    id: "SESSION_ABORT",
    topic: "modelling/session-abort",
    service: "Clarity2",
    group: "Modelling",
    description: "Discard a modelling session",
    payloadExample: { sessionId: "" },
    payloadFields: [
      {
        name: "sessionId",
        type: "string",
        required: true,
        description: "Session ID",
      },
    ],
  },
  {
    id: "SESSION_SUGGEST",
    topic: "modelling/session-suggest",
    service: "NOUS",
    group: "Modelling",
    description:
      "Ask NOUS for proposals for the session's current step; they arrive as modelling/session-suggestions",
    payloadExample: { sessionId: "" },
    payloadFields: [
      {
        name: "sessionId",
        type: "string",
        required: true,
        description: "Session ID",
      },
    ],
  },
];

// ─── Entity / Collection Actions ─────────────────────────────────────────────

const entityCollectionActions: ActionDef[] = [
  {
    id: "COLLECTIONS_GET",
    topic: "entity:collections-get",
    service: "Archivist",
    group: "Collections",
    description: "List all collections (internal Archivist action)",
    payloadExample: {},
    payloadFields: [],
  },
  {
    id: "COLLECTION_CREATE",
    topic: "entity:collection-create",
    service: "Archivist",
    group: "Collections",
    description: "Create a new collection",
    payloadExample: {
      name: "Test Collection",
      description: "A test collection",
      visibility: "private",
    },
    payloadFields: [
      {
        name: "name",
        type: "string",
        required: true,
        description: "Collection name",
      },
      { name: "description", type: "string", required: false },
      {
        name: "visibility",
        type: "string",
        required: false,
        description: "'public' or 'private'",
      },
    ],
  },
  {
    id: "COLLECTION_UPDATE",
    topic: "entity:collection-update",
    service: "Archivist",
    group: "Collections",
    description:
      "Rename / redescribe a collection (your own default, or any visible one if admin; never a system collection)",
    payloadExample: { uid: "", name: "Updated Name" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Collection UID",
      },
      { name: "name", type: "string", required: true, description: "New name" },
      { name: "description", type: "string", required: false },
    ],
  },
  {
    id: "COLLECTION_DELETE",
    topic: "entity:collection-delete",
    service: "Archivist",
    group: "Collections",
    description:
      "Delete a collection and all its facts (admins only, never your own default)",
    payloadExample: { uid: "" },
    payloadFields: [
      {
        name: "uid",
        type: "uid",
        required: true,
        description: "Collection UID",
      },
    ],
    dangerous: true,
  },
];

// ─── Prism Actions ───────────────────────────────────────────────────────────

const prismActions: ActionDef[] = [
  {
    id: "GET_SETUP_STATUS",
    topic: "setup/get-status",
    service: "Prism",
    group: "System",
    description: "Get current system setup status",
    payloadExample: {},
    payloadFields: [],
  },
  {
    id: "START_SETUP",
    topic: "setup/start",
    service: "Prism",
    group: "System",
    description: "Start system setup process",
    payloadExample: {},
    payloadFields: [],
  },
  {
    id: "CREATE_USER",
    topic: "setup/create-user",
    service: "Prism",
    group: "System",
    description: "Create a new user during setup",
    payloadExample: {
      username: "testuser",
      email: "test@example.com",
      password: "password123",
    },
    payloadFields: [
      { name: "username", type: "string", required: true },
      { name: "email", type: "string", required: true },
      { name: "password", type: "string", required: true },
    ],
  },
  {
    id: "REBUILD_CACHE",
    topic: "cache/rebuild",
    service: "Prism",
    group: "System",
    description: "Trigger cache rebuild",
    payloadExample: {},
    payloadFields: [],
  },
  {
    id: "GET_CACHE_STATUS",
    topic: "cache/get-status",
    service: "Prism",
    group: "System",
    description: "Get current cache status",
    payloadExample: {},
    payloadFields: [],
  },
];

// ─── NOUS Actions ────────────────────────────────────────────────────────────

const nousActions: ActionDef[] = [
  {
    id: "CONJURE_DEFINITION",
    topic: "conjure-definition",
    service: "NOUS",
    group: "AI",
    description: "Ask AI to generate a definition for a new kind",
    payloadExample: { supertypeUID: "730044", newKindName: "electric car" },
    payloadFields: [
      {
        name: "supertypeUID",
        type: "uid",
        required: true,
        description: "Supertype UID",
      },
      {
        name: "newKindName",
        type: "string",
        required: true,
        description: "Name of the new kind",
      },
    ],
  },
];

// ─── Grouped Export ──────────────────────────────────────────────────────────

export const ACTION_GROUPS: ActionGroup[] = [
  {
    name: "Environment",
    service: "Aperture",
    actions: portalEnvironmentActions,
  },
  { name: "Query & Search", service: "Archivist", actions: portalQueryActions },
  { name: "Delete", service: "Archivist", actions: portalDeleteActions },
  { name: "Export", service: "Prism", actions: portalExportActions },
  { name: "Chat", service: "NOUS", actions: portalChatActions },
  { name: "Facts", service: "Archivist", actions: factActions },
  { name: "Clarity", service: "Clarity2", actions: clarityActions },
  { name: "Modelling", service: "Clarity2", actions: clarityModellingActions },
  {
    name: "Collections",
    service: "Archivist",
    actions: entityCollectionActions,
  },
  { name: "System", service: "Prism", actions: prismActions },
  { name: "AI", service: "NOUS", actions: nousActions },
];

// Flat list of all actions
export const ALL_ACTIONS: ActionDef[] = ACTION_GROUPS.flatMap((g) => g.actions);

// Lookup by topic string
export const ACTION_BY_TOPIC = new Map<string, ActionDef>(
  ALL_ACTIONS.map((a) => [a.topic, a]),
);

// Infrastructure events to filter from event log
export const INFRASTRUCTURE_EVENTS = new Set([
  "ping",
  "pong",
  "connection:established",
]);
