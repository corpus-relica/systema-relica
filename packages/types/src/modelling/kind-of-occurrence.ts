import { z } from "zod";
import { uidSchema } from "../uid";
import type { Uid } from "../uid";
import {
  DefiningAspectSchema,
  ModellingMetaSchema,
  OccurrenceAltNamesSchema,
  PickSchema,
} from "./common";

/**
 * Define Kind of Occurrence (Viewfinder `KindOfOccurrenceForm`, #1114): the
 * definition model of a new kind of occurrence. The facts it becomes are in
 * docs/dev/modelling-expressions.md; names come from the DB at preview.
 *
 * - `definitions[i]` is the discriminator clause ("that …") of the
 *   specialization of `supertypes[i]`.
 * - `defining_aspects` are as on Kind of Physical Object (#1110).
 * - Each defining involvement is what every occurrence of the kind involves,
 *   by definition: `relation` is one of the "by definition being involved as
 *   …" relations (Clarity2 checks which), `kind` the kind involved.
 * - A null UID is a row whose pick is still empty.
 */
export const KindOfOccurrencePayloadSchema = z.strictObject({
  modelType: z.literal("kind-of-occurrence"),
  uid: uidSchema,
  name: z.string(),
  nature: z.literal("kind"),
  category: z.literal("occurrence"),
  definitions: z.array(z.string()),
  supertypes: z.array(PickSchema),
  defining_aspects: z.array(DefiningAspectSchema),
  defining_involvements: z.array(
    z.strictObject({
      relation: PickSchema,
      kind: PickSchema,
    }),
  ),
  alt_names: OccurrenceAltNamesSchema,
  meta: ModellingMetaSchema,
});

export type KindOfOccurrencePayload = z.infer<
  typeof KindOfOccurrencePayloadSchema
>;

/**
 * The defining involvements Kind of Occurrence offers (#1114): the "by
 * definition being involved as …" relations under conceptual involvement
 * (4648). Each is written occurrence first (role-1, inherited from 4648),
 * with the phrase that reads that way: "car washing is by definition
 * concerning a car". For these relations the library files that phrase as
 * the inverse (1986); its labels are swapped against the roles (#1146).
 */
export const DEFINING_INVOLVEMENTS = [
  {
    relation: "5530",
    involvedAs: "concerned",
    phrase: "is by definition concerning a",
  },
  {
    relation: "5531",
    involvedAs: "performer",
    phrase: "has by definition as possible performer a",
  },
  {
    relation: "5750",
    involvedAs: "facilitator",
    phrase: "has by definition as possible facilitator a",
  },
  {
    relation: "5758",
    involvedAs: "mechanism",
    phrase: "has by definition as possible mechanism a",
  },
  {
    relation: "5795",
    involvedAs: "output",
    phrase: "has by definition as output a",
  },
] as const;

export type DefiningInvolvement = (typeof DEFINING_INVOLVEMENTS)[number];

/** The offered involvement with this relation UID, if it is one. */
export const definingInvolvement = (
  relation: Uid,
): DefiningInvolvement | undefined =>
  DEFINING_INVOLVEMENTS.find((i) => i.relation === relation);
