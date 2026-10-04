import { z } from "zod";
import {
  AspectRowSchema,
  ModellingMetaSchema,
  NonRelationAltNamesSchema,
} from "./common";

/**
 * Individual Physical Object (Viewfinder `IndividualPhysicalObjectForm`,
 * #1117): one physical object, e.g. "Zephyr's phone". The facts it becomes
 * are in docs/dev/modelling-expressions.md; names come from the DB at
 * preview.
 *
 * - `kinds`: what it is classified as, each a kind of physical object; one
 *   classification each, with `description` in both definition columns when
 *   given.
 * - `aspects`: new aspect individuals it possesses, written as Individual
 *   Aspect (#1118) writes them, with this object as the owner.
 * - `involvements`: occurrences it takes part in, written occurrence first,
 *   `occurrence > relation > object`; `relation` is under 4767 "involvement
 *   in an occurrence".
 * - `wholes`: the individual physical objects it is a part of, written
 *   `object > 1190 > whole`.
 * - A UID of 0 is a row whose pick is still empty. `uid` is the object's
 *   temporary UID; its aspects, and their new qualities or numbers, take the
 *   next ones.
 */
export const IndividualPhysicalObjectPayloadSchema = z.strictObject({
  modelType: z.literal("individual-physical-object"),
  uid: z.number(),
  name: z.string(),
  nature: z.literal("individual"),
  category: z.literal("physical-object"),
  kinds: z.array(z.number()),
  description: z.string(),
  alt_names: NonRelationAltNamesSchema,
  aspects: z.array(AspectRowSchema),
  involvements: z.array(
    z.strictObject({ occurrence: z.number(), relation: z.number() }),
  ),
  wholes: z.array(z.number()),
  meta: ModellingMetaSchema,
});

export type IndividualPhysicalObjectPayload = z.infer<
  typeof IndividualPhysicalObjectPayloadSchema
>;
