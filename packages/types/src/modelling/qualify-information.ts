import { z } from "zod";
import { uidSchema } from "../uid";
import { ModellingMetaSchema, NewValueSchema, PickSchema } from "./common";

/**
 * Qualify Information (Viewfinder `QualifyInformation`, #1123): new values
 * of an existing kind of information, e.g. "API 9999" for API standard, or
 * "secret information" for information itself. Each becomes a new
 * qualification of the kind (`value > 1726 > information kind`) with an
 * optional definition clause; see docs/dev/modelling-expressions.md
 * ("Qualification of an information kind"). Names come from the DB at
 * preview.
 *
 * `uid` is the first value's temporary UID; the others follow in order.
 */
export const QualifyInformationPayloadSchema = z.strictObject({
  modelType: z.literal("qualify-information"),
  uid: uidSchema,
  information: PickSchema,
  values: z.array(NewValueSchema),
  meta: ModellingMetaSchema,
});

export type QualifyInformationPayload = z.infer<
  typeof QualifyInformationPayloadSchema
>;
