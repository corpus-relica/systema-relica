import { z } from "zod";

/**
 * Deletion events (#1050). Archivist's services emit these after COMMIT, never
 * inside a rolled-back scope (a method dry run), for every committed deletion
 * of facts, whoever made it: a user, a method (`deprecate:` / `delete:`), an
 * admin, or a collection teardown. The gateway broadcasts them on
 * `FactEvents.DELETED` and `ConceptEvents.DELETED`.
 *
 * Both carry arrays. A deleted row always has its triple; the other columns
 * come through as Postgres returned them (nullable), so they are passed
 * through rather than validated.
 *
 * Per #995 they carry no `origin`: nobody asked for the environment eviction
 * they cause; a fact left the graph.
 */
export const DeletedFactRowSchema = z
  .object({
    fact_uid: z.coerce.number(),
    lh_object_uid: z.coerce.number(),
    rel_type_uid: z.coerce.number(),
    rh_object_uid: z.coerce.number(),
  })
  .passthrough();

export type DeletedFactRow = z.infer<typeof DeletedFactRowSchema>;

/** `FactEvents.DELETED`: facts deleted on their own. */
export const FactsDeletedEventSchema = z.object({
  fact_uids: z.array(z.coerce.number()),
  deletedFacts: z.array(DeletedFactRowSchema),
});

export type FactsDeletedEvent = z.infer<typeof FactsDeletedEventSchema>;

/**
 * `ConceptEvents.DELETED`: entities deleted, with every fact that touched
 * them. These facts get no `FactEvents.DELETED` of their own.
 */
export const EntitiesDeletedEventSchema = z.object({
  uids: z.array(z.coerce.number()),
  deletedFacts: z.array(DeletedFactRowSchema),
});

export type EntitiesDeletedEvent = z.infer<typeof EntitiesDeletedEventSchema>;
