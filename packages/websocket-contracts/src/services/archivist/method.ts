import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { DeleteScopeSchema } from "./delete-scope";
import { FactValidateBatchResultSchema } from "./facts";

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
 * What Submit (`fact:submitBatch`) would say about a dry run's `wouldCreate`
 * (#1265), checked inside the rolled-back scope, so new things have their
 * real UIDs and classifications and every role is checked. Same shape as
 * `fact:validateBatch`: `validationErrors[].index` points into `wouldCreate`
 * and carries the fact's `fact_uid`. `checked` is how many facts were
 * checked (all of `wouldCreate`). Report only: a failing verdict refuses
 * nothing.
 */
export const DryRunValidationSchema = FactValidateBatchResultSchema.extend({
  checked: z.number(),
});

export type DryRunValidation = z.infer<typeof DryRunValidationSchema>;

/**
 * Dry-run result — facts that would be created/deleted without committing.
 */
export const DryRunResultSchema = z.object({
  wouldCreate: z.array(z.record(z.string(), z.unknown())),
  wouldDelete: z.array(z.record(z.string(), z.unknown())),
  returnMap: z.record(z.string(), z.unknown()).optional(),
  validation: DryRunValidationSchema.optional(),
});

export type DryRunResult = z.infer<typeof DryRunResultSchema>;

// =====================================================
// METHOD SCRIPT DRY RUN CONTRACT (#1264)
// =====================================================

/**
 * The most steps one script may have. Archivist checks it again. A guard,
 * not a capacity: what bounds a run is the 90 s script budget (a 249-step
 * script dry-runs in ~30 s on dev). 100 in #1264, 250 in #1274, 500 in #1273.
 */
export const MAX_SCRIPT_STEPS = 500;

/** A step's `let` name: what later steps write after `$`. */
export const SCRIPT_STEP_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * A reference to an earlier step's result: `$name` (the step's first return
 * value) or `$name.key` (a named return value). Only a whole string is a
 * reference; `$$` at the start stands for a literal `$`.
 */
export const SCRIPT_REF =
  /^\$([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_]*))?$/;

/**
 * One method call in a script. `target` is the entity the method is called
 * on (a kind or an individual, as for `method:invoke`), or a reference.
 * `args` are the method's params; any value in them may be a reference.
 */
export const MethodScriptStepSchema = z.strictObject({
  let: z.string().regex(SCRIPT_STEP_NAME).optional(),
  target: z.union([z.number().int().positive(), z.string().regex(SCRIPT_REF)]),
  method: z.string().min(1),
  args: z.record(z.string(), z.unknown()).optional(),
});

export type MethodScriptStep = z.infer<typeof MethodScriptStepSchema>;

export const MethodScriptSchema = z
  .array(MethodScriptStepSchema)
  .min(1)
  .max(MAX_SCRIPT_STEPS);

export type MethodScript = z.infer<typeof MethodScriptSchema>;

/**
 * Who calls a method (#1454): the session's username, written as the
 * `author` of every fact the method writes, and its person UID, written as
 * `author_uid` (Gellish column 6, #1453). Portal sets both from the session
 * on what it sends Archivist; a client's own claim is never read. Optional
 * here, required by Archivist's wire handlers (as `callerScope` is).
 */
export const MethodCallerFields = {
  author: z.string().min(1).optional(),
  authorUid: z.number().nullable().optional(),
};

/** What a client sends to Portal. Portal adds the caller description. */
export const MethodDryRunScriptInputSchema = z.object({
  steps: MethodScriptSchema,
  collectionUid: z.number().nullable().optional(),
});

export type MethodDryRunScriptInput = z.infer<
  typeof MethodDryRunScriptInputSchema
>;

/** What Portal sends to Archivist (`method:dry-run-script`). */
export const MethodDryRunScriptPayloadSchema =
  MethodDryRunScriptInputSchema.extend({
    visibleCollections: z.array(z.number()),
    defaultCollectionId: z.number().nullable().optional(),
    // Collections the caller owns besides the default (#1288): the run may
    // write into any of them through `collectionUid`.
    ownedCollections: z.array(z.number()).optional(),
    isAdmin: z.boolean().optional(),
    ...MethodCallerFields,
  });

export type MethodDryRunScriptPayload = z.infer<
  typeof MethodDryRunScriptPayloadSchema
>;

const FactRowSchema = z.record(z.string(), z.unknown());

/** What one step did. */
export const MethodScriptStepResultSchema = z.object({
  index: z.number(),
  let: z.string().optional(),
  /** The entity the method ran on, after references were filled in. */
  target: z.number(),
  method: z.string(),
  wouldCreate: z.array(FactRowSchema),
  wouldDelete: z.array(FactRowSchema),
  /** Return values as UIDs: what `$name` and `$name.key` stand for. */
  values: z
    .record(z.string(), z.union([z.number(), z.array(z.number())]))
    .optional(),
  /** Return values hydrated, as the single dry run gives them. */
  returnMap: z.record(z.string(), z.unknown()).optional(),
});

export type MethodScriptStepResult = z.infer<
  typeof MethodScriptStepResultSchema
>;

/**
 * The answer. A step that fails stops the run: `ok` is false, `failedStep`
 * says which and why, and `steps` holds the steps that ran before it. The
 * totals are netted like the single dry run: a fact made by one step and
 * deleted by a later one is in neither. Nothing is ever written.
 *
 * `validation` is Submit's verdict on the totals' `wouldCreate` (#1265),
 * present whenever the run reached its end, failed step or not.
 */
export const MethodDryRunScriptResultSchema = z.object({
  ok: z.boolean(),
  steps: z.array(MethodScriptStepResultSchema),
  failedStep: z
    .object({
      index: z.number(),
      let: z.string().optional(),
      target: z.union([z.number(), z.string()]),
      method: z.string(),
      message: z.string(),
    })
    .optional(),
  wouldCreate: z.array(FactRowSchema),
  wouldDelete: z.array(FactRowSchema),
  validation: DryRunValidationSchema.optional(),
  /**
   * What committing this script must write (#1276), present when every step
   * ran (`ok`). The commit sends it back and is refused if the script, or
   * the facts it would now write, differ from this run's.
   */
  key: z.string().optional(),
});

export type MethodDryRunScriptResult = z.infer<
  typeof MethodDryRunScriptResultSchema
>;

// =====================================================
// METHOD SCRIPT COMMIT (#1276)
// =====================================================

/**
 * What a client sends to Portal to commit a script: the script it dry-ran,
 * and the `key` that dry run answered. Portal adds the caller description.
 */
export const MethodCommitScriptInputSchema =
  MethodDryRunScriptInputSchema.extend({
    key: z.string().min(1),
  });

export type MethodCommitScriptInput = z.infer<
  typeof MethodCommitScriptInputSchema
>;

/** What Portal sends to Archivist (`method:commit-script`). */
export const MethodCommitScriptPayloadSchema =
  MethodDryRunScriptPayloadSchema.extend({
    key: z.string().min(1),
  });

export type MethodCommitScriptPayload = z.infer<
  typeof MethodCommitScriptPayloadSchema
>;

/** What one committed step wrote. */
export const MethodCommittedStepSchema = z.object({
  index: z.number(),
  let: z.string().optional(),
  target: z.number(),
  method: z.string(),
  /** The facts the step made, as written (real UIDs). */
  created: z.array(FactRowSchema),
  /** The UIDs of the facts the step deleted. */
  deleted: z.array(z.number()),
  values: z
    .record(z.string(), z.union([z.number(), z.array(z.number())]))
    .optional(),
  returnMap: z.record(z.string(), z.unknown()).optional(),
});

export type MethodCommittedStep = z.infer<typeof MethodCommittedStepSchema>;

/**
 * Why a commit wrote nothing:
 * - `failed-step`: a step failed (`failedStep` says which);
 * - `changed`: the script, or the facts it would write, differ from the dry
 *   run whose key was sent; dry-run it again and review;
 * - `invalid`: Submit's check refuses the facts it would write (`validation`);
 * - `timeout`: it ran past its time limit and was rolled back;
 * - `busy`: another script was being committed (one at a time, so long
 *   commits can't take all of Archivist's database connections); try again.
 */
export const ScriptCommitRefusalSchema = z.enum([
  "failed-step",
  "changed",
  "invalid",
  "timeout",
  "busy",
]);

export type ScriptCommitRefusal = z.infer<typeof ScriptCommitRefusalSchema>;

/**
 * The answer to a commit, by `outcome`:
 * - `committed`: everything was written, in one transaction;
 * - `refused`: nothing was written (`reason`, `message`);
 * - `uncertain`: it may or may not have been written (the commit itself
 *   didn't report back). Check the graph before committing again: a second
 *   commit would make every new thing twice.
 */
export const MethodCommitScriptResultSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("committed"),
    steps: z.array(MethodCommittedStepSchema),
    created: z.array(FactRowSchema),
    deleted: z.array(z.number()),
    validation: DryRunValidationSchema,
  }),
  z.object({
    outcome: z.literal("refused"),
    reason: ScriptCommitRefusalSchema,
    message: z.string(),
    failedStep: MethodDryRunScriptResultSchema.shape.failedStep,
    validation: DryRunValidationSchema.optional(),
  }),
  z.object({
    outcome: z.literal("uncertain"),
    message: z.string(),
  }),
]);

export type MethodCommitScriptResult = z.infer<
  typeof MethodCommitScriptResultSchema
>;

/** What an uncertain commit tells the person. */
export const SCRIPT_COMMIT_UNCERTAIN_MESSAGE =
  "The commit may or may not have been written: check the graph before committing again, or every new thing would be made twice.";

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
    // Collections the caller owns besides the default (#1288): writes may
    // target any of them through `collectionUid`.
    ownedCollections: z.array(z.number()).optional(),
    // Session admin flag, set by Portal (#1045). With visibleCollections and
    // defaultCollectionId it scopes the method's delete:/deprecate: steps.
    isAdmin: z.boolean().optional(),
    // Who called (#1454): the author of the facts the method writes
    ...MethodCallerFields,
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
    /**
     * For a kind: list the methods its individuals have (2069 wirings on its
     * lineage) instead of the kind's own (1727) (#1304). Refused for an
     * individual.
     */
    forIndividuals: z.boolean().optional(),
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
// METHOD AUTHORING (#1326 admins only, #1327 preview then commit with its key)
// =====================================================

/**
 * A new method as a client describes it. `isStatic` puts it on the kind
 * itself (1727) instead of the kind's individuals (2069, the default).
 */
export const MethodDefineInputSchema = z.object({
  name: z.string().min(1),
  kindUid: z.number(),
  params: z.array(ParamDefSchema),
  dsl: z.string(),
  returns: z.array(MethodReturnEntrySchema).optional(),
  description: z.string().optional(),
  isStatic: z.boolean().optional(),
});

export type MethodDefineInput = z.infer<typeof MethodDefineInputSchema>;

/**
 * What an update may change. Name, kind and side stay: remove the method and
 * define it again to change those.
 */
export const MethodUpdateInputSchema = z.object({
  dsl: z.string().optional(),
  params: z.array(ParamDefSchema).optional(),
  returns: z.array(MethodReturnEntrySchema).optional(),
  description: z.string().optional(),
});

export type MethodUpdateInput = z.infer<typeof MethodUpdateInputSchema>;

/** A preview's key, sent back with the write it previewed. */
const AuthorKeySchema = z.string().min(1);

// What a client sends Portal (WS); Portal adds who asks from the session.

/** `method:preview-define`: the method. `method:define`: it and the key. */
export const MethodDefineWithKeyInputSchema = MethodDefineInputSchema.extend({
  key: AuthorKeySchema,
});

/** `method:preview-update`: the method and what changes. */
export const MethodUpdateTargetInputSchema = MethodUpdateInputSchema.extend({
  methodEntityUid: z.number(),
});

/** `method:update-definition`: that, and the key. */
export const MethodUpdateWithKeyInputSchema =
  MethodUpdateTargetInputSchema.extend({ key: AuthorKeySchema });

/** `method:preview-remove`: the method. */
export const MethodRemoveInputSchema = z.object({
  methodEntityUid: z.number(),
});

/** `method:remove-definition`: the method and the key. */
export const MethodRemoveWithKeyInputSchema = MethodRemoveInputSchema.extend({
  key: AuthorKeySchema,
});

/** Where a method is mounted: the kind, and which side of it (#1304). */
export const MethodMountSchema = z.object({
  kindUid: z.number(),
  kindName: z.string().optional(),
  side: z.enum(["kind", "individual"]),
});

export type MethodMount = z.infer<typeof MethodMountSchema>;

/** The stored body of a method (its 1225 fact's `full_definition`). */
export const MethodBodySchema = z.object({
  params: z.array(ParamDefSchema),
  returns: z.array(MethodReturnEntrySchema).optional(),
  dsl: z.string(),
  description: z.string().optional(),
});

export type MethodBody = z.infer<typeof MethodBodySchema>;

/**
 * A preview of a define, update or remove (#1327). It runs every check the
 * write runs and writes nothing:
 * - `definition`: the body that would be stored (define, update), or the one
 *   that would go (remove);
 * - `mounts`: where the method would be (define) or is mounted;
 * - `reasons`: why the write would be refused; empty when it wouldn't;
 * - `warnings`: worth reading, never refused (e.g. a relation that declares
 *   no role of its own, so any kind passes the mount check);
 * - `key`: present only when nothing refuses; the write sends it back and is
 *   refused if the method or its mounts changed since.
 */
export const MethodAuthorPreviewSchema = z.object({
  op: z.enum(["define", "update", "remove"]),
  methodEntityUid: z.number().optional(),
  name: z.string(),
  definition: MethodBodySchema.optional(),
  mounts: z.array(MethodMountSchema),
  reasons: z.array(z.string()),
  warnings: z.array(z.string()),
  key: z.string().optional(),
});

export type MethodAuthorPreview = z.infer<typeof MethodAuthorPreviewSchema>;

/**
 * Why a write wrote nothing:
 * - `invalid`: a check refuses it (`reasons`);
 * - `changed`: the method or its mounts changed since the preview whose key
 *   was sent; preview it again.
 */
export const MethodAuthorRefusalSchema = z.enum(["invalid", "changed"]);

export type MethodAuthorRefusal = z.infer<typeof MethodAuthorRefusalSchema>;

/**
 * The answer to a define, update or remove, by `outcome`:
 * - `written`: done;
 * - `refused`: nothing was written (`reason`, `message`, `reasons`);
 * - `uncertain`: it may or may not have been written (Archivist didn't answer
 *   in time). Look at the method list before trying again.
 */
export const MethodAuthorResultSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("written"),
    op: z.enum(["define", "update", "remove"]),
    methodEntityUid: z.number(),
    name: z.string(),
    warnings: z.array(z.string()),
  }),
  z.object({
    outcome: z.literal("refused"),
    reason: MethodAuthorRefusalSchema,
    message: z.string(),
    reasons: z.array(z.string()),
  }),
  z.object({
    outcome: z.literal("uncertain"),
    message: z.string(),
  }),
]);

export type MethodAuthorResult = z.infer<typeof MethodAuthorResultSchema>;

/** What a stale key is refused with. */
export const METHOD_AUTHOR_CHANGED_MESSAGE =
  "The method or its mounts changed since you previewed it: preview it again.";

/** What a write that a check refuses says before its reasons. */
export const METHOD_AUTHOR_INVALID_MESSAGE =
  "The checks refuse this, so nothing was written.";

/** What an uncertain write tells the person. */
export const METHOD_AUTHOR_UNCERTAIN_MESSAGE =
  "The change may or may not have been written: look at the method list before trying again.";

// --- Define ---

/** Portal → Archivist: preview a define. */
export const PreviewDefineMethodRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:preview-define"),
  payload: MethodDefineInputSchema.extend({
    /** Who is asking, from the session; only an admin may (#1326). */
    callerScope: DeleteScopeSchema,
  }),
});

export type PreviewDefineMethodRequest = z.infer<
  typeof PreviewDefineMethodRequestSchema
>;

export const DefineMethodRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:define"),
  payload: MethodDefineInputSchema.extend({
    /** Who is defining it, from the session; only an admin may (#1326). */
    callerScope: DeleteScopeSchema,
    /** The preview's key (#1327). */
    key: AuthorKeySchema,
  }),
});

export type DefineMethodRequest = z.infer<typeof DefineMethodRequestSchema>;

// --- Update ---

/** Portal → Archivist: preview an update. */
export const PreviewUpdateMethodRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:preview-update"),
  payload: MethodUpdateInputSchema.extend({
    methodEntityUid: z.number(),
    /** Who is asking, from the session; only an admin may (#1326). */
    callerScope: DeleteScopeSchema,
  }),
});

export type PreviewUpdateMethodRequest = z.infer<
  typeof PreviewUpdateMethodRequestSchema
>;

export const UpdateMethodDefinitionRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:update-definition"),
  payload: MethodUpdateInputSchema.extend({
    methodEntityUid: z.number(),
    /** Who is updating it, from the session; only an admin may (#1326). */
    callerScope: DeleteScopeSchema,
    /** The preview's key (#1327). */
    key: AuthorKeySchema,
  }),
});

export type UpdateMethodDefinitionRequest = z.infer<
  typeof UpdateMethodDefinitionRequestSchema
>;

// --- Remove ---

/** Portal → Archivist: preview a remove. */
export const PreviewRemoveMethodRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:preview-remove"),
  payload: z.object({
    methodEntityUid: z.number(),
    /** Who is asking, from the session; only an admin may (#1326). */
    deleteScope: DeleteScopeSchema,
  }),
});

export type PreviewRemoveMethodRequest = z.infer<
  typeof PreviewRemoveMethodRequestSchema
>;

export const RemoveMethodDefinitionRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("method:remove-definition"),
  payload: z.object({
    methodEntityUid: z.number(),
    /**
     * Who is removing it, from the session: only an admin may (#1326), and
     * the delete rules still apply to the facts that go (#1045).
     */
    deleteScope: DeleteScopeSchema,
    /** The preview's key (#1327). */
    key: AuthorKeySchema,
  }),
});

export type RemoveMethodDefinitionRequest = z.infer<
  typeof RemoveMethodDefinitionRequestSchema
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
  PREVIEW_DEFINE: "method:preview-define",
  PREVIEW_UPDATE: "method:preview-update",
  PREVIEW_REMOVE: "method:preview-remove",
  GET_DEF_KIND_UID: "method:get-def-kind-uid",
  DRY_RUN: "method:dry-run",
  DRY_RUN_SCRIPT: "method:dry-run-script",
  COMMIT_SCRIPT: "method:commit-script",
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
