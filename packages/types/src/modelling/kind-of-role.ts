import { z } from "zod";
import { uidSchema } from "../uid";
import {
  ModellingMetaSchema,
  NonRelationAltNamesSchema,
  PickSchema,
} from "./common";

/**
 * Define Kind of Role (Viewfinder `KindOfRoleForm`, #1112): a new subtype of
 * a role kind. The facts it becomes are in docs/dev/modelling-expressions.md;
 * names come from the DB at preview.
 *
 * - `definitions[i]` is the discriminator clause ("that …") of the
 *   specialization of `supertypes[i]`.
 * - `player` is the kind that by definition plays the role (5343), and
 *   `possessor` the kind it is by definition an intrinsic aspect of (5738),
 *   for a role of an aspect such as "pipe diameter". null is none.
 * - Each of `requiring_relations` is a relation kind that requires the new
 *   role on its first or second side (5944/5945). A null UID is a row whose
 *   pick is still empty.
 */
export const KindOfRolePayloadSchema = z.strictObject({
  modelType: z.literal("kind-of-role"),
  uid: uidSchema,
  name: z.string(),
  nature: z.literal("kind"),
  category: z.literal("role"),
  definitions: z.array(z.string()),
  supertypes: z.array(PickSchema),
  player: PickSchema,
  possessor: PickSchema,
  requiring_relations: z.array(
    z.strictObject({
      relation: PickSchema,
      position: z.enum(["role-1", "role-2"]),
    }),
  ),
  alt_names: NonRelationAltNamesSchema,
  meta: ModellingMetaSchema,
});

export type KindOfRolePayload = z.infer<typeof KindOfRolePayloadSchema>;
