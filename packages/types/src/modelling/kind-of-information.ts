import { z } from "zod";
import { uidSchema } from "../uid";
import {
  DefiningAspectSchema,
  ModellingMetaSchema,
  NonRelationAltNamesSchema,
  PickSchema,
} from "./common";

/**
 * Define Kind of Information (Viewfinder `KindOfInformationForm`, #1116): the
 * definition model of a new kind of information. The facts it becomes are in
 * docs/dev/modelling-expressions.md; names come from the DB at preview.
 *
 * - `definitions[i]` is the discriminator clause ("that …") of the
 *   specialization of `supertypes[i]`.
 * - `about` are the kinds every piece of information of the new kind is
 *   about, by definition (5620): "an incident report is by definition
 *   information about an incident".
 * - `defining_aspects` are as on Kind of Physical Object (#1110): "every
 *   confidential report's confidentiality is confidential".
 * - A null UID is a row whose pick is still empty.
 */
export const KindOfInformationPayloadSchema = z.strictObject({
  modelType: z.literal("kind-of-information"),
  uid: uidSchema,
  name: z.string(),
  nature: z.literal("kind"),
  category: z.literal("information"),
  definitions: z.array(z.string()),
  supertypes: z.array(PickSchema),
  about: z.array(PickSchema),
  defining_aspects: z.array(DefiningAspectSchema),
  alt_names: NonRelationAltNamesSchema,
  meta: ModellingMetaSchema,
});

export type KindOfInformationPayload = z.infer<
  typeof KindOfInformationPayloadSchema
>;
