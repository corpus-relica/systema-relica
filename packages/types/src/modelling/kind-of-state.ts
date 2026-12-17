import { z } from "zod";
import { uidSchema } from "../uid";
import {
  DefiningAspectSchema,
  ModellingMetaSchema,
  NonRelationAltNamesSchema,
  PickSchema,
} from "./common";

/**
 * Define Kind of State (Viewfinder `KindOfStateForm`, #1115): the definition
 * model of a new kind of state. The facts it becomes are in
 * docs/dev/modelling-expressions.md; names come from the DB at preview.
 *
 * - `definitions[i]` is the discriminator clause ("that …") of the
 *   specialization of `supertypes[i]`.
 * - `defining_aspects` are as on Kind of Physical Object (#1110): "every
 *   overheated state's temperature is hot".
 * - A null UID is a row whose pick is still empty.
 */
export const KindOfStatePayloadSchema = z.strictObject({
  modelType: z.literal("kind-of-state"),
  uid: uidSchema,
  name: z.string(),
  nature: z.literal("kind"),
  category: z.literal("state"),
  definitions: z.array(z.string()),
  supertypes: z.array(PickSchema),
  defining_aspects: z.array(DefiningAspectSchema),
  alt_names: NonRelationAltNamesSchema,
  meta: ModellingMetaSchema,
});

export type KindOfStatePayload = z.infer<typeof KindOfStatePayloadSchema>;
