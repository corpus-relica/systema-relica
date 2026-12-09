import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { DeleteScopeSchema } from "./delete-scope";
import { MethodCallerFields } from "./method";
import { uidSchema } from "@relica/types";

/**
 * Changing the library on purpose (#1340).
 *
 * Inside a method call the library (collections below 1,000,000,000, and
 * global facts) is read-only for everyone, admins included, so an app or an
 * agent using an admin's account can't change it by accident. These are the
 * deliberate way: admin-only actions that rename a library thing, move a
 * library kind under another supertype, or reclassify a library individual.
 *
 * Each runs the same method as the everyday edit (`rename`,
 * `changeSupertype`, `reclassify`) with all of its checks, the library
 * writable for that one call, and the new fact written in the collection of
 * the fact it replaces, so the library's definition stays in the library.
 * Preview first; commit with the preview's `key`, which is refused if
 * anything it would change has changed since.
 *
 * `callerScope` comes from Portal's session, never a client. A caller who
 * isn't an admin is refused (ADMIN_REQUIRED_MESSAGE); a thing the caller
 * can't see gets the opaque denial. Archivist's gateway has no
 * authentication; Portal relays these.
 */
export const LibraryEditActions = {
  PREVIEW_EDIT: "library:preview-edit",
  COMMIT_EDIT: "library:commit-edit",
} as const;

export type LibraryEditActionType =
  (typeof LibraryEditActions)[keyof typeof LibraryEditActions];

/** The longest name a rename takes. */
export const MAX_LIBRARY_NAME = 500;
/** The longest "that …" clause a move takes. */
export const MAX_LIBRARY_DEFINITION = 2000;

/**
 * What to change:
 * - `rename`: the thing's name, on every fact that names it;
 * - `move`: a kind from one supertype to another; `definition` is the new
 *   "that …" clause, else the old one carries over;
 * - `reclassify`: an individual from one kind to another, its description
 *   carried.
 */
export const LibraryEditSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("rename"),
    uid: uidSchema,
    name: z.string().trim().min(1).max(MAX_LIBRARY_NAME),
  }),
  z.strictObject({
    kind: z.literal("move"),
    uid: uidSchema,
    fromUid: uidSchema,
    toUid: uidSchema,
    definition: z.string().max(MAX_LIBRARY_DEFINITION).optional(),
  }),
  z.strictObject({
    kind: z.literal("reclassify"),
    uid: uidSchema,
    fromKindUid: uidSchema,
    newKindUid: uidSchema,
  }),
]);

export type LibraryEdit = z.infer<typeof LibraryEditSchema>;

export const LibraryEditPreviewPayloadSchema = z.object({
  edit: LibraryEditSchema,
  callerScope: DeleteScopeSchema,
  // The admin who asked (#1454): the author of what the edit writes
  ...MethodCallerFields,
});

export type LibraryEditPreviewPayload = z.infer<
  typeof LibraryEditPreviewPayloadSchema
>;

/** What a client sends Portal: Portal adds the caller description. */
export const LibraryEditPreviewClientPayloadSchema =
  LibraryEditPreviewPayloadSchema.omit({
    callerScope: true,
    author: true,
    authorUid: true,
  });

export type LibraryEditPreviewClientPayload = z.infer<
  typeof LibraryEditPreviewClientPayloadSchema
>;

export const LibraryEditCommitPayloadSchema =
  LibraryEditPreviewPayloadSchema.extend({ key: z.string().min(1) });

export type LibraryEditCommitPayload = z.infer<
  typeof LibraryEditCommitPayloadSchema
>;

export const LibraryEditCommitClientPayloadSchema =
  LibraryEditCommitPayloadSchema.omit({
    callerScope: true,
    author: true,
    authorUid: true,
  });

export type LibraryEditCommitClientPayload = z.infer<
  typeof LibraryEditCommitClientPayloadSchema
>;

export const LibraryEditPreviewRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal(LibraryEditActions.PREVIEW_EDIT),
  payload: LibraryEditPreviewPayloadSchema,
});

export const LibraryEditCommitRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal(LibraryEditActions.COMMIT_EDIT),
  payload: LibraryEditCommitPayloadSchema,
});

const FactRowSchema = z.record(z.string(), z.unknown());

export const LibraryEditPreviewSchema = z.object({
  edit: LibraryEditSchema,
  /** Where a move or reclassify writes: the replaced fact's collection
   *  (uid null = global). Null for a rename, which writes no fact. */
  collection: z
    .object({ uid: uidSchema.nullable(), name: z.string().nullable() })
    .nullable(),
  /** The facts it would write and remove. */
  wouldCreate: z.array(FactRowSchema),
  wouldDelete: z.array(FactRowSchema),
  /** A rename: the name now, the new one, and how many facts carry it. */
  renamed: z
    .object({ from: z.string(), to: z.string(), facts: z.number() })
    .optional(),
  /** Why it would be refused; empty = it can be committed. */
  reasons: z.array(z.string()),
  /** What the commit sends back, present when nothing refuses. */
  key: z.string().optional(),
});

export type LibraryEditPreview = z.infer<typeof LibraryEditPreviewSchema>;

/**
 * Why a commit wrote nothing:
 * - `invalid`: a check refuses it now (`message` says which);
 * - `changed`: what it would change differs from the preview; preview again;
 * - `timeout`: it ran past its time limit and was rolled back;
 * - `busy`: another library edit or script commit was running; try again.
 */
export const LibraryEditRefusalSchema = z.enum([
  "invalid",
  "changed",
  "timeout",
  "busy",
]);

/**
 * The answer, by `outcome`: `written` (in one transaction), `refused`
 * (nothing written) or `uncertain` (the commit didn't report back: look at
 * the thing before trying again).
 */
export const LibraryEditResultSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("written"),
    created: z.array(FactRowSchema),
    deleted: z.array(uidSchema),
    renamed: z
      .object({ from: z.string(), to: z.string(), facts: z.number() })
      .optional(),
  }),
  z.object({
    outcome: z.literal("refused"),
    reason: LibraryEditRefusalSchema,
    message: z.string(),
  }),
  z.object({
    outcome: z.literal("uncertain"),
    message: z.string(),
  }),
]);

export type LibraryEditResult = z.infer<typeof LibraryEditResultSchema>;

export const LibraryEditPreviewResponseSchema = BaseResponseSchema.extend({
  data: LibraryEditPreviewSchema.optional(),
});

export const LibraryEditCommitResponseSchema = BaseResponseSchema.extend({
  data: LibraryEditResultSchema.optional(),
});
