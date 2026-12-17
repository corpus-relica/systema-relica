import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { DeleteScopeSchema } from "./delete-scope";
import { uidSchema, SPECIALIZATION } from "@relica/types";

/**
 * Things cut off from 730000 "anything" (#1397), and re-attaching them.
 *
 * A thing (kind, value or individual) is cut off when none of its 1146/1726
 * links, nor those of a kind it is classified as, lead to 730000 (#1073's
 * rule). Every cut-off thing hangs below a BREAK:
 * - a dead end: something its subtypes, values or individuals point at that
 *   has no supertype of its own (usually never defined at all);
 * - a loop: kinds that are each other's supertypes with nothing above.
 * Attaching a dead end under a kind that reaches "anything" fixes it and
 * everything below it in one fact, `break > 1146 > target`. A loop is fixed
 * by deleting one of its links.
 *
 * Writes nobody could make otherwise: a never-defined thing can't pass
 * Submit's check (it has no accepted names), so no method or form can give
 * it its first supertype. These are people's actions from the dashboard,
 * never graph methods, so agents can't call them.
 *
 * `callerScope` (and `author` on attach) come from Portal's session, never a
 * client. Whether a thing is cut off is decided over the whole graph; what
 * is NAMED is limited to what the caller can see (a break or thing with a
 * fact in a visible collection, or a global one); the rest is only counted.
 * The link goes in the break's own collection (that of the facts pointing
 * at it); a caller who may not write there is refused (an admin can).
 *
 * Archivist's gateway has no authentication; Portal relays these.
 */
export const ReconcileActions = {
  LIST_CUT_OFF: "reconcile:list-cut-off",
  PREVIEW_ATTACH: "reconcile:preview-attach",
  ATTACH: "reconcile:attach",
} as const;

export type ReconcileActionType =
  (typeof ReconcileActions)[keyof typeof ReconcileActions];

/** Breaks listed at most per answer; `total` counts all the visible ones. */
export const MAX_CUT_OFF_BREAKS = 200;
/** Things below a break named as examples. */
export const CUT_OFF_SAMPLE_SIZE = 5;
/** The longest "that …" clause attach takes. */
export const MAX_ATTACH_DEFINITION = 2000;

// ---------------------------------------------------------------- list

export const ReconcileListPayloadSchema = z.object({
  limit: z.number().int().min(1).max(MAX_CUT_OFF_BREAKS).optional(),
  callerScope: DeleteScopeSchema,
});

export type ReconcileListPayload = z.infer<typeof ReconcileListPayloadSchema>;

/** What a client sends Portal: Portal adds the caller description. */
export const ReconcileListClientPayloadSchema = ReconcileListPayloadSchema.omit(
  { callerScope: true },
);

export type ReconcileListClientPayload = z.infer<
  typeof ReconcileListClientPayloadSchema
>;

export const ReconcileListRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal(ReconcileActions.LIST_CUT_OFF),
  payload: ReconcileListPayloadSchema,
});

/** kind: a 1146 on its left; value: a 1726 and no 1146; else individual. */
export const CutOffClassSchema = z.enum(["kind", "value", "individual"]);
export type CutOffClass = z.infer<typeof CutOffClassSchema>;

export const CutOffThingSchema = z.object({
  uid: uidSchema,
  name: z.string().nullable(),
  class: CutOffClassSchema,
});

export type CutOffThing = z.infer<typeof CutOffThingSchema>;

export const CutOffCountsSchema = z.object({
  kinds: z.number(),
  values: z.number(),
  individuals: z.number(),
});

export type CutOffCounts = z.infer<typeof CutOffCountsSchema>;

export const CutOffBreakSchema = z.object({
  shape: z.enum(["dead-end", "loop"]),
  uid: uidSchema,
  name: z.string().nullable(),
  /** A loop's other kinds the caller can see; empty for a dead end. */
  members: z.array(CutOffThingSchema),
  /** What hangs below the break that the caller can see. */
  below: CutOffCountsSchema,
  /** What hangs below it that the caller can't see. */
  hiddenBelow: z.number(),
  /** Up to CUT_OFF_SAMPLE_SIZE things directly below it. */
  sample: z.array(CutOffThingSchema),
  /** Where an attach writes; null = global (admins only). */
  collection: z
    .object({ uid: uidSchema, name: z.string().nullable() })
    .nullable(),
  /** The caller may attach it now. */
  canAttach: z.boolean(),
  /** Why not, in words, when `canAttach` is false. */
  why: z.string().nullable(),
});

export type CutOffBreak = z.infer<typeof CutOffBreakSchema>;

export const CutOffListSchema = z.object({
  /** At most the asked limit, biggest first. */
  breaks: z.array(CutOffBreakSchema),
  /** Breaks the caller can see. */
  total: z.number(),
  /** Breaks the caller can't see. */
  hidden: z.number(),
  computedAt: z.string(),
  ms: z.number(),
});

export type CutOffList = z.infer<typeof CutOffListSchema>;

export const ReconcileListResponseSchema = BaseResponseSchema.extend({
  data: CutOffListSchema.optional(),
});

// ---------------------------------------------------------------- attach

export const ReconcileAttachPayloadSchema = z.object({
  /** The dead end to attach. */
  breakUid: uidSchema,
  /** The kind it becomes a subtype of; it must reach "anything". */
  targetUid: uidSchema,
  /** Its "that …" clause, written the library way: partial = the clause,
   *  full = "is a(n) <target> " + the clause. Blank = no definition. */
  definition: z.string().max(MAX_ATTACH_DEFINITION).optional(),
  /** The session's username, the new fact's author (Portal sets it). */
  author: z.string().min(1),
  callerScope: DeleteScopeSchema,
});

export type ReconcileAttachPayload = z.infer<
  typeof ReconcileAttachPayloadSchema
>;

/** Preview takes the same and writes nothing. */
export const ReconcilePreviewPayloadSchema = ReconcileAttachPayloadSchema;
export type ReconcilePreviewPayload = ReconcileAttachPayload;

/** What a client sends Portal: Portal adds the author and the caller. */
export const ReconcileAttachClientPayloadSchema =
  ReconcileAttachPayloadSchema.omit({ callerScope: true, author: true });

export type ReconcileAttachClientPayload = z.infer<
  typeof ReconcileAttachClientPayloadSchema
>;

export const ReconcilePreviewRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal(ReconcileActions.PREVIEW_ATTACH),
  payload: ReconcilePreviewPayloadSchema,
});

export const ReconcileAttachRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal(ReconcileActions.ATTACH),
  payload: ReconcileAttachPayloadSchema,
});

/** The fact an attach writes. */
export const AttachFactSchema = z.object({
  lh_object_uid: uidSchema,
  lh_object_name: z.string(),
  rel_type_uid: z.literal(SPECIALIZATION),
  rel_type_name: z.string(),
  rh_object_uid: uidSchema,
  rh_object_name: z.string(),
  collection_uid: uidSchema.nullable(),
  collection_name: z.string().nullable(),
  partial_definition: z.string(),
  full_definition: z.string(),
});

export type AttachFact = z.infer<typeof AttachFactSchema>;

export const AttachPreviewSchema = z.object({
  fact: AttachFactSchema,
  /** What it fixes that the caller can see: the break and everything
   *  below it. */
  fixes: CutOffCountsSchema,
  /** What it fixes that the caller can't see. */
  hiddenFixes: z.number(),
  /** The break's category afterwards (the target's). */
  category: z.string(),
  /** Why it would be refused; empty = it can be attached. */
  reasons: z.array(z.string()),
});

export type AttachPreview = z.infer<typeof AttachPreviewSchema>;

export const AttachResultSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("attached"),
    /** The written fact's UID. */
    factUid: uidSchema,
    fact: AttachFactSchema,
    fixes: CutOffCountsSchema,
    hiddenFixes: z.number(),
  }),
  z.object({
    outcome: z.literal("refused"),
    reasons: z.array(z.string()).min(1),
  }),
]);

export type AttachResult = z.infer<typeof AttachResultSchema>;

export const ReconcilePreviewResponseSchema = BaseResponseSchema.extend({
  data: AttachPreviewSchema.optional(),
});

export const ReconcileAttachResponseSchema = BaseResponseSchema.extend({
  data: AttachResultSchema.optional(),
});
