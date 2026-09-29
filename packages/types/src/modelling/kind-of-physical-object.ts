import { z } from "zod";
import {
  CardinalitySchema,
  ModellingAltNamesSchema,
  ModellingMetaSchema,
} from "./common";

/**
 * Define Kind of Physical Object (Viewfinder `KindOfPhysicalObjectForm`,
 * #1110): the definition model of a new kind. The facts it becomes are in
 * docs/dev/modelling-expressions.md; names come from the DB at preview.
 *
 * - `definitions[i]` is the discriminator clause ("that …") of the
 *   specialization of `supertypes[i]`.
 * - Each defining aspect becomes a new possessed aspect called `name`, whose
 *   nature is the `aspect` kind and whose value is `value`, or a value the
 *   form adds: `newValue`, a new qualification of the aspect kind, with an
 *   optional definition clause ("that …").
 * - A part's `perWhole` is how many such parts one whole has; `perPart` how
 *   many wholes one part belongs to (both at the same time).
 * - A UID of 0 is a row whose pick is still empty.
 */
export const KindOfPhysicalObjectPayloadSchema = z.strictObject({
  modelType: z.literal("kind-of-physical-object"),
  uid: z.number(),
  name: z.string(),
  nature: z.literal("kind"),
  category: z.literal("physical-object"),
  definitions: z.array(z.string()),
  supertypes: z.array(z.number()),
  defining_aspects: z.array(
    z.strictObject({
      name: z.string(),
      aspect: z.number(),
      value: z.number(),
      newValue: z
        .strictObject({ name: z.string(), definition: z.string() })
        .nullable(),
    })
  ),
  defining_components: z.array(
    z.strictObject({
      part: z.number(),
      perWhole: CardinalitySchema.nullable(),
      perPart: CardinalitySchema.nullable(),
    })
  ),
  intended_functions: z.array(z.number()),
  defining_roles: z.array(z.number()),
  alt_names: ModellingAltNamesSchema,
  meta: ModellingMetaSchema,
});

export type KindOfPhysicalObjectPayload = z.infer<
  typeof KindOfPhysicalObjectPayloadSchema
>;
