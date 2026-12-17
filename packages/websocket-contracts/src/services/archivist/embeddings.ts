import { z } from "zod";
import { BaseResponseSchema } from "../../base";
import { uidSchema } from "@relica/types";

/**
 * Entity embeddings (#963). Archivist keeps one embedding per thing in
 * `entity_embeddings`, built from the thing's names and definition in public
 * and global collections and embedded by NOUS (`nous.ai/embed`, #962). The
 * backfill re-embeds only rows whose text or model changed, so a rerun is
 * cheap; a full run also removes rows for things that are gone.
 *
 * Long job: `backfill-start` returns at once (or reports the job already
 * running) and the caller polls `backfill-status`. Never start a second run
 * because a request timed out.
 *
 * Archivist's gateway has no authentication; these are internal-network
 * operations (Prism, the Archivist CLI), not user-facing ones.
 */
export const EmbeddingActions = {
  BACKFILL_START: "embeddings:backfill-start",
  BACKFILL_STATUS: "embeddings:backfill-status",
} as const;

export type EmbeddingActionType =
  (typeof EmbeddingActions)[keyof typeof EmbeddingActions];

/**
 * What to (re-)embed: the whole corpus (neither field), the things with a
 * fact in one collection, or a list of things. `force` re-embeds even rows
 * whose text and model are unchanged.
 */
export const EmbeddingBackfillPayloadSchema = z
  .object({
    uids: z.array(uidSchema).min(1).optional(),
    collectionUid: uidSchema.optional(),
    force: z.boolean().optional(),
  })
  .refine((p) => p.uids === undefined || p.collectionUid === undefined, {
    message: "Give uids or collectionUid, not both",
  });

export type EmbeddingBackfillPayload = z.infer<
  typeof EmbeddingBackfillPayloadSchema
>;

export const EmbeddingBackfillScopeSchema = z.object({
  kind: z.enum(["all", "collection", "uids"]),
  collectionUid: uidSchema.optional(),
  /** How many UIDs a `uids` run was given. */
  uidCount: z.number().optional(),
  force: z.boolean(),
});

export type EmbeddingBackfillScope = z.infer<
  typeof EmbeddingBackfillScopeSchema
>;

export const EmbeddingBackfillStatusSchema = z.object({
  /**
   * `waiting`: NOUS answered "unavailable"; the job retries the same chunk
   * after Archivist's cooldown and gives up (`error`) after a few minutes,
   * keeping what it wrote.
   */
  status: z.enum(["idle", "running", "waiting", "complete", "error"]),
  scope: EmbeddingBackfillScopeSchema.optional(),
  phase: z.enum(["preflight", "embedding", "pruning"]).optional(),
  /** Things in scope that can be embedded (numbers and time never are). */
  total: z.number(),
  /** Of `total`, how many have been handled so far. */
  done: z.number(),
  progress: z.number(),
  embedded: z.number(),
  /** Unchanged text and model: left as they were. */
  skipped: z.number(),
  /** Asked for by a `uids` run but never embedded (numbers, time, unknown). */
  excluded: z.number(),
  /** NOUS refused their texts as invalid. */
  failed: z.number(),
  /** Their text was cut by NOUS before embedding. */
  truncated: z.number(),
  /** Rows removed after a full run because their thing is gone. */
  pruned: z.number(),
  model: z.string().optional(),
  error: z.string().optional(),
  waitingSince: z.string().optional(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
});

export type EmbeddingBackfillStatus = z.infer<
  typeof EmbeddingBackfillStatusSchema
>;

export const EmbeddingBackfillResponseSchema = BaseResponseSchema.extend({
  data: EmbeddingBackfillStatusSchema.optional(),
});
