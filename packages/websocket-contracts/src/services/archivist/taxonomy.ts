import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { uidSchema } from "@relica/types";

/**
 * Taxonomy cache administration (#1047). The lineage and subtypes caches are
 * maintained by every write path; these actions are for what bypasses them:
 * - reconcile: after a surgical psql patch, bring the caches in line for the
 *   entities it touched (and everything below them);
 * - rebuild: bootstrap after a seed or snapshot restore, and one-time
 *   cleanup. It recomputes everything and removes keys nothing implies.
 *
 * Archivist's gateway has no authentication; these are internal-network
 * operations (Prism, the Archivist CLI), not user-facing ones.
 */
export const TaxonomyActions = {
  RECONCILE: "taxonomy:reconcile",
  REBUILD_START: "taxonomy:rebuild-start",
  REBUILD_STATUS: "taxonomy:rebuild-status",
} as const;

export type TaxonomyActionType =
  (typeof TaxonomyActions)[keyof typeof TaxonomyActions];

export const TaxonomyReconcilePayloadSchema = z.object({
  uids: z.array(uidSchema).min(1),
});

export type TaxonomyReconcilePayload = z.infer<
  typeof TaxonomyReconcilePayloadSchema
>;

export const TaxonomyReconcileRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal(TaxonomyActions.RECONCILE),
  payload: TaxonomyReconcilePayloadSchema,
});

export const TaxonomyReconcileSummarySchema = z.object({
  entities: z.number(),
  /** Entities with no lineage (their hierarchy has a cycle); their key was dropped. */
  c3Errors: z.array(uidSchema),
  /** Entities C3 couldn't order, given the fallback lineage instead (#46). */
  c3Fallbacks: z.array(uidSchema),
  failed: z.array(uidSchema),
});

export type TaxonomyReconcileSummary = z.infer<
  typeof TaxonomyReconcileSummarySchema
>;

export const TaxonomyRebuildStatusSchema = z.object({
  status: z.enum(["idle", "running", "complete", "error"]),
  phase: z.enum(["computing", "writing", "pruning"]).optional(),
  /** Taxonomy entities whose lineage has been computed so far. */
  processed: z.number(),
  total: z.number(),
  progress: z.number(),
  /** Entities with no lineage (their hierarchy has a cycle): no lineage key. */
  c3Errors: z.array(uidSchema),
  /** Entities C3 couldn't order, given the fallback lineage instead (#46). */
  c3Fallbacks: z.array(uidSchema),
  lineageKeys: z.number().optional(),
  subtypesKeys: z.number().optional(),
  staleKeysRemoved: z.number().optional(),
  error: z.string().optional(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
});

export type TaxonomyRebuildStatus = z.infer<typeof TaxonomyRebuildStatusSchema>;

export const TaxonomyRebuildResponseSchema = BaseResponseSchema.extend({
  data: TaxonomyRebuildStatusSchema.optional(),
});
