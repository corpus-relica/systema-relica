import { z } from "zod";
import { uidSchema } from "../uid";

/**
 * Building blocks shared by the Modelling form payloads (#1106).
 *
 * Payload schemas describe SHAPE only: field names, types, and no unknown
 * keys. What a form must fill in (a non-empty name, at least one supertype)
 * is decided by Clarity2's per-kind validators, not here (#1100).
 */

/**
 * A UID the person picks on a form, or null while the pick is still empty
 * (#26: it was 0, which isn't a UID). The payload's own `uid`, the new
 * thing's temporary UID, is always set and is a plain uidSchema.
 */
export const PickSchema = uidSchema.nullable();

/**
 * A collection the facts are written to, as the Modelling page picks it
 * (null until the page has loaded the person's collections).
 */
export const CollectionRefSchema = z.strictObject({
  uid: PickSchema,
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
 * Synonyms, abbreviations and codes: the alternative names of anything that
 * isn't a relation. Inverse phrases (1986) belong to relations (#1111).
 */
export const NonRelationAltNamesSchema = ModellingAltNamesSchema.omit({
  inverses: true,
});

/**
 * The alternative names of a kind of occurrence (#1114): synonyms,
 * abbreviations and codes, plus the library's name forms for occurrences:
 * noun forms (1984, "turn" for "turning") and active forms (1985,
 * "acceptance testing" for "acceptance test").
 */
export const OccurrenceAltNamesSchema = NonRelationAltNamesSchema.extend({
  noun_forms: z.array(z.string()),
  active_forms: z.array(z.string()),
});

/**
 * How a fact with a relation reads (#1113): forward phrases (1981, "has as
 * inspector") and inverse phrases (1986, "is inspector in"). They are a
 * relation's alternative names.
 */
export const RelationPhrasesSchema = z.strictObject({
  forward: z.array(z.string()),
  inverse: z.array(z.string()),
});

/**
 * A value a form adds to a kind (`value > 1726 > kind`): its name and its
 * definition clause ("that …"), empty for none. Kinds of aspect (#1111,
 * #1122) and of information (#1123) take values.
 */
export const NewValueSchema = z.strictObject({
  name: z.string(),
  definition: z.string(),
});

/**
 * A defining aspect of a kind (#1110): a new possessed aspect called `name`,
 * whose nature is the `aspect` kind and whose value is `value`, or a value
 * the form adds: `newValue`, a new qualification of the aspect kind. Used by
 * Kind of Physical Object, Kind of Occurrence (#1114), Kind of State (#1115)
 * and Kind of Information (#1116).
 */
export const DefiningAspectSchema = z.strictObject({
  name: z.string(),
  aspect: PickSchema,
  value: PickSchema,
  newValue: NewValueSchema.nullable(),
});

/**
 * The value of an individual aspect (#1118), one of three:
 * - `none`: no value yet.
 * - `quality`: a named quality (`aspect > 5020 > quality`), either an
 *   existing value of the aspect kind (`quality`, null for none) or a new one
 *   the form adds (`newQuality`, which also becomes `new > 1726 > kind`).
 * - `number`: a number as typed (`aspect > 5025 > value`), with the unit of
 *   measure on that fact (`unit`, null for none).
 */
export const AspectValueSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("none") }),
  z.strictObject({
    mode: z.literal("quality"),
    quality: PickSchema,
    newQuality: NewValueSchema.nullable(),
  }),
  z.strictObject({
    mode: z.literal("number"),
    number: z.string(),
    unit: PickSchema,
  }),
]);

/**
 * An aspect an individual form creates for the individual it defines
 * (Individual Physical Object #1117, Individual State #1120): a new aspect
 * individual called `name`, classified under the aspect `kind`, possessed
 * by the form's individual and valued by `value`, as Individual Aspect
 * (#1118) writes it.
 * A null `kind` is a row whose pick is still empty.
 */
export const AspectRowSchema = z.strictObject({
  name: z.string(),
  kind: PickSchema,
  value: AspectValueSchema,
});

/**
 * The period an individual form puts an individual in (Individual
 * Occurrence, #1119; Individual State reuses it, #1120):
 * - `none`;
 * - `existing`: a period in time already in the graph (`period`, null for none
 *   picked yet);
 * - `new`: a new period from a start and an optional end, each a time in
 *   milliseconds since 1970 (`null` while not filled in). It is written as
 *   `openPeriod`/`closePeriod` write one: `period > 1225 > 2064` named
 *   "period·<start>", `period > 1384 > start point`, `period > 1281 > end
 *   point`, with the points interned by name.
 */
export const PeriodChoiceSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("none") }),
  z.strictObject({ mode: z.literal("existing"), period: PickSchema }),
  z.strictObject({
    mode: z.literal("new"),
    start: z.number().nullable(),
    end: z.number().nullable(),
  }),
]);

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
export type NonRelationAltNames = z.infer<typeof NonRelationAltNamesSchema>;
export type OccurrenceAltNames = z.infer<typeof OccurrenceAltNamesSchema>;
export type RelationPhrases = z.infer<typeof RelationPhrasesSchema>;
export type NewValue = z.infer<typeof NewValueSchema>;
export type DefiningAspect = z.infer<typeof DefiningAspectSchema>;
export type AspectValue = z.infer<typeof AspectValueSchema>;
export type AspectRow = z.infer<typeof AspectRowSchema>;
export type PeriodChoice = z.infer<typeof PeriodChoiceSchema>;
export type Cardinality = z.infer<typeof CardinalitySchema>;
