import { z } from "zod";
import { ModellingMetaSchema } from "./common";

/**
 * Information (Viewfinder `InformationForm`, #1121): one piece of
 * information, e.g. the note "Kitchen leak note". Gellish treats it as a
 * kind of information, not an individual (Semantic Modeling in Formal
 * English §8.3), so it is written as Qualify Information writes a value:
 * see docs/dev/modelling-expressions.md. Names come from the DB at preview.
 *
 * - `kinds`: the kinds of information it is a value of, one
 *   `info > 1726 > kind` each, with `text` split over the definition
 *   columns as the library does.
 * - `about`: what it is about, written subject first,
 *   `subject > relation > info`; `relation` is under 1273 "information
 *   about an individual thing" (5046 "is described in" by default).
 * - `carriers`: individual physical objects it is presented on, written
 *   carrier first, `carrier > 4996 > info`.
 * - A UID of 0 is a pick that is still empty. `uid` is the information's
 *   temporary UID.
 */
export const PieceOfInformationPayloadSchema = z.strictObject({
  modelType: z.literal("piece-of-information"),
  uid: z.number(),
  name: z.string(),
  kinds: z.array(z.number()),
  text: z.string(),
  about: z.array(z.strictObject({ subject: z.number(), relation: z.number() })),
  carriers: z.array(z.number()),
  meta: ModellingMetaSchema,
});

export type PieceOfInformationPayload = z.infer<
  typeof PieceOfInformationPayloadSchema
>;
