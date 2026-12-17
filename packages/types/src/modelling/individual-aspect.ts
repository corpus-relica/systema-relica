import { z } from "zod";
import { uidSchema } from "../uid";
import { AspectValueSchema, ModellingMetaSchema, PickSchema } from "./common";

/**
 * Individual Aspect (Viewfinder `IndividualAspectForm`, #1118): one aspect
 * of one individual, e.g. "Marc's phone-mass", 0.21 kg. The aspect is an
 * individual of its own, classified under `kind`, possessed by `possessor`
 * and valued by `value`; see docs/dev/modelling-expressions.md ("Aspects of
 * individuals"). Names come from the DB at preview.
 *
 * `uid` is the aspect's temporary UID; a new quality or a new number takes
 * the next one.
 */
export const IndividualAspectPayloadSchema = z.strictObject({
  modelType: z.literal("individual-aspect"),
  uid: uidSchema,
  name: z.string(),
  nature: z.literal("individual"),
  category: z.literal("aspect"),
  kind: PickSchema,
  possessor: PickSchema,
  value: AspectValueSchema,
  meta: ModellingMetaSchema,
});

export type IndividualAspectPayload = z.infer<
  typeof IndividualAspectPayloadSchema
>;
