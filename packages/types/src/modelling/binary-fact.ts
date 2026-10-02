import { z } from "zod";
import { ModellingMetaSchema } from "./common";

/**
 * Create Binary Fact (Viewfinder `CreateBinaryFact`, #1124): one fact
 * relating two things, kinds or individuals, with a relation the author
 * picks, e.g. postal area 94610 is a part of California. The facts it
 * becomes are in docs/dev/modelling-expressions.md ("Binary fact").
 *
 * - `left`, `right`: the two things as the author placed them (0 while not
 *   picked).
 * - `relation`: the relation (0 while not picked).
 * - `expression`: how the author reads it, "" while not chosen: the
 *   relation's name, one of its synonyms (1981) or one of its inverse terms
 *   (1986). Clarity2 stores the fact oriented, role 1 on the left, so an
 *   inverse reading swaps the sides.
 *
 * Nothing new is made, so there is no `uid` and no name. Names come from
 * the DB at preview.
 */
export const BinaryFactPayloadSchema = z.strictObject({
  modelType: z.literal("binary-fact"),
  left: z.number(),
  relation: z.number(),
  expression: z.string(),
  right: z.number(),
  meta: ModellingMetaSchema,
});

export type BinaryFactPayload = z.infer<typeof BinaryFactPayloadSchema>;
