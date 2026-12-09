import { z } from "zod";
import { uidSchema } from "../uid";
import { ModellingMetaSchema, NewValueSchema, PickSchema } from "./common";

/**
 * Qualify Aspect (Viewfinder `QualifyAspect`, #1122): new values of an
 * existing aspect kind, e.g. "teal" for colour. Each becomes a new
 * qualification of the kind (`value > 1726 > aspect`) with an optional
 * definition clause; see docs/dev/modelling-expressions.md ("Qualitative
 * subtype"). Names come from the DB at preview.
 *
 * `uid` is the first value's temporary UID; the others follow in order.
 */
export const QualifyAspectPayloadSchema = z.strictObject({
  modelType: z.literal("qualify-aspect"),
  uid: uidSchema,
  aspect: PickSchema,
  values: z.array(NewValueSchema),
  meta: ModellingMetaSchema,
});

export type QualifyAspectPayload = z.infer<typeof QualifyAspectPayloadSchema>;
