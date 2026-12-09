import { z } from "zod";
import { BaseRequestSchema } from "../../base";
import { TaxonomyReconcileSummarySchema } from "./taxonomy";
import { uidSchema } from "@relica/types";

/**
 * After direct SQL (#951). A migration or a hand patch changes `facts`
 * without going through Archivist's services, so nothing follows it: not the
 * taxonomy caches, not the embeddings, not the copies Aperture's environments
 * hold. `facts:touched` names what changed, and Archivist announces it the
 * way its own writes are announced:
 * - `factUids`: each is read again. A fact that exists reconciles the
 *   taxonomy caches when it is a 1146/1726 fact, is re-embedded where its
 *   text reads it, and is sent to the environments holding it
 *   (`FactEvents.RESYNCED`); one that no longer exists is dropped from them.
 * - `entityUids`: each is reconciled in the taxonomy caches (with everything
 *   below it) and re-embedded. Use it for a thing whose facts were deleted,
 *   or one moved off a 1146/1726 fact, which the fact rows can't name.
 *
 * Internal-network only, like `taxonomy:reconcile` (the Archivist CLI);
 * Archivist's gateway has no authentication.
 */
export const TouchedActions = {
  FACTS_TOUCHED: "facts:touched",
} as const;

export type TouchedActionType =
  (typeof TouchedActions)[keyof typeof TouchedActions];

const uids = z.array(uidSchema);

export const FactsTouchedPayloadSchema = z
  .object({
    factUids: uids.optional(),
    entityUids: uids.optional(),
  })
  .refine(
    ({ factUids, entityUids }) =>
      (factUids?.length ?? 0) + (entityUids?.length ?? 0) > 0,
    { message: "Name at least one fact or entity UID" },
  );

export type FactsTouchedPayload = z.infer<typeof FactsTouchedPayloadSchema>;

export const FactsTouchedRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal(TouchedActions.FACTS_TOUCHED),
  payload: FactsTouchedPayloadSchema,
});

export const FactsTouchedSummarySchema = z.object({
  /** Fact UIDs found and announced as they now read. */
  facts: z.number(),
  /** Fact UIDs that no longer exist, dropped from environments. */
  missing: z.array(uidSchema),
  /** Entities re-embedded because they were named. */
  entities: z.number(),
  /** The taxonomy reconcile, when anything needed one. */
  taxonomy: TaxonomyReconcileSummarySchema.nullable(),
});

export type FactsTouchedSummary = z.infer<typeof FactsTouchedSummarySchema>;
