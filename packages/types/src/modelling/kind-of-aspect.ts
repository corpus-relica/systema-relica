import { z } from "zod";
import {
  ModellingMetaSchema,
  NewValueSchema,
  NonRelationAltNamesSchema,
} from "./common";

/**
 * Define Kind of Aspect (Viewfinder `KindOfAspectForm`, #1111): a new
 * subtype of an aspect kind. The facts it becomes are in
 * docs/dev/modelling-expressions.md; names come from the DB at preview.
 *
 * - `definitions[i]` is the discriminator clause ("that …") of the
 *   specialization of `supertypes[i]`.
 * - Each of `values` becomes a new qualification of the new aspect kind,
 *   with an optional definition clause.
 */
export const KindOfAspectPayloadSchema = z.strictObject({
  modelType: z.literal("kind-of-aspect"),
  uid: z.number(),
  name: z.string(),
  nature: z.literal("kind"),
  category: z.literal("aspect"),
  definitions: z.array(z.string()),
  supertypes: z.array(z.number()),
  values: z.array(NewValueSchema),
  alt_names: NonRelationAltNamesSchema,
  meta: ModellingMetaSchema,
});

export type KindOfAspectPayload = z.infer<typeof KindOfAspectPayloadSchema>;
