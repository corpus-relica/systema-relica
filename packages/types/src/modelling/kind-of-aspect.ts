import { z } from "zod";
import { ModellingAltNamesSchema, ModellingMetaSchema } from "./common";

/**
 * Define Kind of Aspect (Viewfinder `KindOfAspectForm`).
 *
 * `type: "qualitative"` writes each supertype as 1726 (is a qualification of)
 * instead of 1146. `supertypeNames[i]` names `supertypes[i]`.
 */
export const KindOfAspectPayloadSchema = z.strictObject({
  modelType: z.literal("kind-of-aspect"),
  uid: z.number(),
  name: z.string(),
  nature: z.literal("kind"),
  category: z.literal("aspect"),
  type: z.enum(["standard", "qualitative"]),
  definitions: z.array(z.string()),
  supertypes: z.array(z.number()),
  supertypeNames: z.array(z.string()),
  alt_names: ModellingAltNamesSchema,
  meta: ModellingMetaSchema,
});

export type KindOfAspectPayload = z.infer<typeof KindOfAspectPayloadSchema>;
