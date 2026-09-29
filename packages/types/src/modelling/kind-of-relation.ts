import { z } from "zod";
import { ModellingMetaSchema, RelationPhrasesSchema } from "./common";

/**
 * Define Kind of Relation (Viewfinder `KindOfRelationForm`, #1113): a new
 * subtype of a relation kind. The facts it becomes are in
 * docs/dev/modelling-expressions.md; names come from the DB at preview.
 *
 * - `definitions[i]` is the discriminator clause ("that …") of the
 *   specialization of `supertypes[i]`.
 * - `role1` / `role2` narrow the role the new relation inherits on that side
 *   (4731/4733). 0 keeps the inherited role.
 * - `phrases` are how a fact with the relation reads: forward (1981) and
 *   inverse (1986). A relation has no other alternative names on the form:
 *   a synonym is a forward phrase, the same 1981 fact.
 */
export const KindOfRelationPayloadSchema = z.strictObject({
  modelType: z.literal("kind-of-relation"),
  uid: z.number(),
  name: z.string(),
  nature: z.literal("kind"),
  category: z.literal("relation"),
  definitions: z.array(z.string()),
  supertypes: z.array(z.number()),
  role1: z.number(),
  role2: z.number(),
  phrases: RelationPhrasesSchema,
  meta: ModellingMetaSchema,
});

export type KindOfRelationPayload = z.infer<typeof KindOfRelationPayloadSchema>;
