import { z } from "zod";
import { uidSchema } from "../uid";
import { AspectRowSchema, ModellingMetaSchema, PickSchema } from "./common";

/**
 * Individual State (Viewfinder `IndividualStateForm`, #1120): one physical
 * object is in a state of one kind, e.g. demoKettle is in a Hot State. It
 * writes what `enterState` writes, `state > 1225 > kind` and `object > 5448
 * > state`; see docs/dev/modelling-expressions.md ("States"). There is no
 * time and no order: how states are timed and ordered is #1191.
 *
 * - `aspects`: new aspect individuals the state has, written as Individual
 *   Physical Object's are (#1117), e.g. "demoKettle - Hot State-temperature",
 *   100 degC: the aspects of a state hold while the object is in it.
 *
 * `uid` is the new state's temporary UID; its aspects, and their new
 * qualities or numbers, take the next ones. `object` is the physical object
 * in it, `kind` its state kind. Names come from the DB at preview.
 */
export const IndividualStatePayloadSchema = z.strictObject({
  modelType: z.literal("individual-state"),
  uid: uidSchema,
  name: z.string(),
  nature: z.literal("individual"),
  category: z.literal("state"),
  object: PickSchema,
  kind: PickSchema,
  description: z.string(),
  aspects: z.array(AspectRowSchema),
  meta: ModellingMetaSchema,
});

export type IndividualStatePayload = z.infer<
  typeof IndividualStatePayloadSchema
>;
