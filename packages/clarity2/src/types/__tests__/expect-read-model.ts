import { z } from "zod";
import {
  IndividualAspectSchema,
  IndividualEntitySchema,
  IndividualInformationSchema,
  IndividualOccurrenceSchema,
  IndividualPhysicalObjectSchema,
  IndividualRelationSchema,
  IndividualStateSchema,
  KindOfAspectSchema,
  KindOfEntitySchema,
  KindOfInformationSchema,
  KindOfOccurrenceSchema,
  KindOfPhysicalObjectSchema,
  KindOfRelationSchema,
  KindOfRoleSchema,
  KindOfStateSchema,
  PeriodInTimeIndividualAspectSchema,
  PointInTimeIndividualAspectSchema,
  ValueModelSchema,
} from "@relica/types";

// The read schema of each model (#1247). Categories with no model of their
// own (a role or "anything" individual) get the common one.
const KIND: Record<string, z.ZodObject> = {
  "physical-object": KindOfPhysicalObjectSchema,
  aspect: KindOfAspectSchema,
  role: KindOfRoleSchema,
  information: KindOfInformationSchema,
  relation: KindOfRelationSchema,
  state: KindOfStateSchema,
  occurrence: KindOfOccurrenceSchema,
};
const INDIVIDUAL: Record<string, z.ZodObject> = {
  "physical-object": IndividualPhysicalObjectSchema,
  aspect: IndividualAspectSchema,
  information: IndividualInformationSchema,
  relation: IndividualRelationSchema,
  state: IndividualStateSchema,
  occurrence: IndividualOccurrenceSchema,
};
const TIME: Record<string, z.ZodObject> = {
  point_in_time: PointInTimeIndividualAspectSchema,
  period_in_time: PeriodInTimeIndividualAspectSchema,
};

function schemaOf(model: any): z.ZodObject {
  if (model?.nature === "qualification") return ValueModelSchema;
  if (model?.nature === "kind") {
    return KIND[model.category] ?? KindOfEntitySchema;
  }
  if (model?.type in TIME) return TIME[model.type];
  return INDIVIDUAL[model?.category] ?? IndividualEntitySchema;
}

/**
 * Throws unless `model` is exactly what its read schema says (#1247): every
 * field declared and of the declared shape, and no field the schema doesn't
 * know at the top level, so a reader can't grow a field the schema misses.
 */
export function expectReadModel(model: unknown): void {
  const result = schemaOf(model).strict().safeParse(model);
  if (!result.success) {
    throw new Error(
      `Not a valid read model:\n${z.prettifyError(result.error)}`,
    );
  }
}
