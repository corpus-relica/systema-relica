import { z } from "zod";
import { DeletedFactRowSchema } from "./deletion-events";
import { uidSchema } from "@relica/types";

/**
 * Change events (#1377), the counterpart of the deletion events (#1050).
 * Archivist's services announce them after COMMIT, never inside a rolled-back
 * scope (a method dry run), for every committed rewrite of existing facts,
 * whoever made it: a user, a method (`rename`), an admin, or another service.
 * The gateway broadcasts them on `FactEvents.UPDATED`, `EntityEvents.RENAMED`
 * and `EntityEvents.COLLECTION_UPDATED`. Aperture applies them to the fact
 * copies its environments hold.
 *
 * Every UID column comes through as a number, as Archivist's read paths
 * answer it. Like deletions, they carry no `origin` (#995).
 */

/** A fact row as rewritten: the triple is checked, the rest passed through. */
export const ChangedFactRowSchema = DeletedFactRowSchema;

export type ChangedFactRow = z.infer<typeof ChangedFactRowSchema>;

/** `FactEvents.UPDATED`: one fact edited in place, as it now reads. */
export const FactUpdatedEventSchema = z.object({
  fact: ChangedFactRowSchema,
});

export type FactUpdatedEvent = z.infer<typeof FactUpdatedEventSchema>;

/** One fact a rename rewrote, and the name columns that now hold the name. */
export const RenamedFactSchema = z.object({
  fact_uid: uidSchema,
  set: z.record(z.string(), z.string()),
});

export type RenamedFact = z.infer<typeof RenamedFactSchema>;

/**
 * `EntityEvents.RENAMED`: an entity renamed. `changes` is Archivist's rename
 * rule already applied (which name columns, and phrase rows left alone), so a
 * copy of the facts is patched with it, never by matching names.
 */
export const EntityRenamedEventSchema = z.object({
  entity_uid: uidSchema,
  new_name: z.string(),
  changes: z.array(RenamedFactSchema),
});

export type EntityRenamedEvent = z.infer<typeof EntityRenamedEventSchema>;

/**
 * `EntityEvents.COLLECTION_UPDATED`: a collection renamed or redescribed.
 * `facts` are its own classification facts as rewritten; every fact with this
 * `collection_uid` now carries `collection_name` (too many to list).
 */
export const CollectionUpdatedEventSchema = z.object({
  collection_uid: uidSchema,
  collection_name: z.string(),
  facts: z.array(ChangedFactRowSchema),
});

export type CollectionUpdatedEvent = z.infer<
  typeof CollectionUpdatedEventSchema
>;

/**
 * `FactEvents.RESYNCED`: facts changed outside Archivist's write paths (a
 * migration, a hand patch) and announced afterwards with `facts:touched`
 * (#951). `facts` are the rows as they now read; `missing` are fact UIDs that
 * no longer exist. A copy updates the facts it holds and drops the missing
 * ones, never adds one. Sent in chunks, each applied as one change.
 */
export const FactsResyncedEventSchema = z.object({
  facts: z.array(ChangedFactRowSchema),
  missing: z.array(uidSchema),
});

export type FactsResyncedEvent = z.infer<typeof FactsResyncedEventSchema>;
