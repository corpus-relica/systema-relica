import { z } from "zod";
import { uidSchema } from "../uid";
import {
  CardinalitySchema,
  DefiningAspectSchema,
  ModellingMetaSchema,
  NonRelationAltNamesSchema,
  PickSchema,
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
 * - A null UID is a row whose pick is still empty.
 * - No inverses: inverse phrases name relations (#1147).
 */
export const KindOfPhysicalObjectPayloadSchema = z.strictObject({
  modelType: z.literal("kind-of-physical-object"),
  uid: uidSchema,
  name: z.string(),
  nature: z.literal("kind"),
  category: z.literal("physical-object"),
  definitions: z.array(z.string()),
  supertypes: z.array(PickSchema),
  defining_aspects: z.array(DefiningAspectSchema),
  defining_components: z.array(
    z.strictObject({
      part: PickSchema,
      perWhole: CardinalitySchema.nullable(),
      perPart: CardinalitySchema.nullable(),
    }),
  ),
  intended_functions: z.array(PickSchema),
  defining_roles: z.array(PickSchema),
  alt_names: NonRelationAltNamesSchema,
  meta: ModellingMetaSchema,
});

export type KindOfPhysicalObjectPayload = z.infer<
  typeof KindOfPhysicalObjectPayloadSchema
>;
