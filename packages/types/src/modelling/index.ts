/**
 * Modelling form payloads (#1106): one shape per form, shared by the form's
 * mapper (Viewfinder), the preview contract (websocket-contracts) and the
 * Clarity2 writer, so a field-name mismatch is a compile error.
 *
 * A form adopts the pattern by adding its schema to MODELLING_PAYLOAD_SCHEMAS
 * (see "Adding a form payload" in packages/clarity2/AODF.md).
 */
import { BinaryFactPayloadSchema } from "./binary-fact";
import { DatePayloadSchema } from "./date";
import { IndividualAspectPayloadSchema } from "./individual-aspect";
import { IndividualOccurrencePayloadSchema } from "./individual-occurrence";
import { IndividualPhysicalObjectPayloadSchema } from "./individual-physical-object";
import { IndividualStatePayloadSchema } from "./individual-state";
import { KindOfAspectPayloadSchema } from "./kind-of-aspect";
import { KindOfInformationPayloadSchema } from "./kind-of-information";
import { KindOfOccurrencePayloadSchema } from "./kind-of-occurrence";
import { KindOfPhysicalObjectPayloadSchema } from "./kind-of-physical-object";
import { KindOfRelationPayloadSchema } from "./kind-of-relation";
import { KindOfRolePayloadSchema } from "./kind-of-role";
import { KindOfStatePayloadSchema } from "./kind-of-state";
import { NamePayloadSchema } from "./name";
import { PieceOfInformationPayloadSchema } from "./piece-of-information";
import { QualifyAspectPayloadSchema } from "./qualify-aspect";
import { QualifyInformationPayloadSchema } from "./qualify-information";
import { TemporalEntityPayloadSchema } from "./temporal-entity";
import type { z } from "zod";

export * from "./binary-fact";
export * from "./common";
export * from "./date";
export * from "./individual-aspect";
export * from "./individual-occurrence";
export * from "./individual-physical-object";
export * from "./individual-state";
export * from "./kind-of-aspect";
export * from "./kind-of-information";
export * from "./kind-of-occurrence";
export * from "./kind-of-physical-object";
export * from "./kind-of-relation";
export * from "./kind-of-role";
export * from "./kind-of-state";
export * from "./name";
export * from "./piece-of-information";
export * from "./qualify-aspect";
export * from "./qualify-information";
export * from "./temporal-entity";

/** Every adopted payload schema, keyed by its `modelType` tag. */
export const MODELLING_PAYLOAD_SCHEMAS = {
  "binary-fact": BinaryFactPayloadSchema,
  date: DatePayloadSchema,
  "individual-aspect": IndividualAspectPayloadSchema,
  "individual-occurrence": IndividualOccurrencePayloadSchema,
  "individual-physical-object": IndividualPhysicalObjectPayloadSchema,
  "individual-state": IndividualStatePayloadSchema,
  "kind-of-aspect": KindOfAspectPayloadSchema,
  "kind-of-information": KindOfInformationPayloadSchema,
  "kind-of-occurrence": KindOfOccurrencePayloadSchema,
  "kind-of-physical-object": KindOfPhysicalObjectPayloadSchema,
  "kind-of-relation": KindOfRelationPayloadSchema,
  "kind-of-role": KindOfRolePayloadSchema,
  "kind-of-state": KindOfStatePayloadSchema,
  name: NamePayloadSchema,
  "piece-of-information": PieceOfInformationPayloadSchema,
  "qualify-aspect": QualifyAspectPayloadSchema,
  "qualify-information": QualifyInformationPayloadSchema,
  "temporal-entity": TemporalEntityPayloadSchema,
} as const;

export type ModellingModelType = keyof typeof MODELLING_PAYLOAD_SCHEMAS;

export type PayloadOf<K extends ModellingModelType> = z.infer<
  (typeof MODELLING_PAYLOAD_SCHEMAS)[K]
>;

/** The adopted payloads, as a union discriminated by `modelType`. */
export type ModellingPayload = {
  [K in ModellingModelType]: PayloadOf<K>;
}[ModellingModelType];

export const isModellingModelType = (
  modelType: unknown,
): modelType is ModellingModelType =>
  typeof modelType === "string" &&
  Object.prototype.hasOwnProperty.call(MODELLING_PAYLOAD_SCHEMAS, modelType);

/**
 * `unchecked`: no schema for this `modelType` (yet).
 * `invalid`: one line per problem, each naming the field it is about.
 */
export type ModellingPayloadCheck =
  | { status: "unchecked" }
  | { status: "valid" }
  | { status: "invalid"; problems: string[] };

/**
 * Checks a model against the schema its `modelType` tag names. Keyed on the
 * tag, never on what the model looks like: a model the tag doesn't name is
 * left alone.
 */
export function checkModellingPayload(model: unknown): ModellingPayloadCheck {
  const modelType =
    typeof model === "object" && model !== null
      ? (model as { modelType?: unknown }).modelType
      : undefined;
  if (!isModellingModelType(modelType)) return { status: "unchecked" };

  const result = MODELLING_PAYLOAD_SCHEMAS[modelType].safeParse(model);
  if (result.success) return { status: "valid" };

  return {
    status: "invalid",
    problems: result.error.issues.map((issue) => {
      const path = issue.path.map(String).join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    }),
  };
}
