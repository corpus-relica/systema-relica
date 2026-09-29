import { z } from "zod";

/**
 * Building blocks shared by the Modelling form payloads (#1106).
 *
 * Payload schemas describe SHAPE only: field names, types, and no unknown
 * keys. What a form must fill in (a non-empty name, at least one supertype)
 * is decided by Clarity2's per-kind validators, not here (#1100).
 */

/** A collection the facts are written to, as the Modelling page picks it. */
export const CollectionRefSchema = z.strictObject({
  uid: z.number(),
  name: z.string(),
});

/**
 * What applies to every fact a form writes. Today only the collection;
 * later fact metadata a form needs goes here too.
 */
export const ModellingMetaSchema = z.strictObject({
  collection: CollectionRefSchema,
});

/** Synonyms (1981), abbreviations (1982), codes (1983) and inverses (1986). */
export const ModellingAltNamesSchema = z.strictObject({
  synonyms: z.array(z.string()),
  abbrevs: z.array(z.string()),
  codes: z.array(z.string()),
  inverses: z.array(z.string()),
});

/**
 * A simultaneous cardinality: how many at the same time, as in the Gellish
 * cardinality columns ("min,max"). `max: "n"` is unbounded.
 */
export const CardinalitySchema = z.strictObject({
  min: z.number(),
  max: z.union([z.number(), z.literal("n")]),
});

export type CollectionRef = z.infer<typeof CollectionRefSchema>;
export type ModellingMeta = z.infer<typeof ModellingMetaSchema>;
export type ModellingAltNames = z.infer<typeof ModellingAltNamesSchema>;
export type Cardinality = z.infer<typeof CardinalitySchema>;
