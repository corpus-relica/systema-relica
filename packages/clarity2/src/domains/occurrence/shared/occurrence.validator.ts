/**
 * Occurrence Domain Validator
 * Validation logic for occurrence models using Zod schemas
 *
 * BREAKING CHANGE: Now validates against quintessential schemas from @relica/types
 */

import { Injectable } from "@nestjs/common";
import { z } from "zod";
import {
  ValidationResult,
  KindOfOccurrenceSchema,
  IndividualOccurrenceSchema,
  OccurrenceModelSchema,
  KindOfOccurrence,
  IndividualOccurrence,
  OccurrenceModel,
} from "./occurrence.types";

@Injectable()
export class OccurrenceValidator {
  /**
   * Validate an occurrence model using Zod schemas
   * Determines which schema to use based on the nature field
   */
  validateModel(model: unknown): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const missingFields: string[] = [];
    const suggestions: string[] = [];

    // First check if model is an object
    if (!model || typeof model !== "object") {
      errors.push("Model must be an object");
      return {
        valid: false,
        errors,
        warnings,
        missingFields,
        suggestions,
      };
    }

    // Check nature field to determine which schema to use
    const nature = (model as any).nature;

    if (nature === "individual") {
    } else if (nature === "kind" || !nature) {
      // Default to KindOfOccurrence if nature is 'kind' or missing
    } else {
      errors.push(`Invalid nature: ${nature}. Must be 'kind' or 'individual'`);
      return {
        valid: false,
        errors,
        warnings,
        missingFields,
        suggestions,
      };
    }

    // Try the general OccurrenceModel schema first if it's a union type
    const result = OccurrenceModelSchema.safeParse(model);

    if (!result.success) {
      // Parse Zod errors
      result.error.issues.forEach((issue) => {
        const path = issue.path.join(".");

        if (issue.code === "invalid_type") {
          // For Zod v4, use issue.input instead of issue.received
          const received =
            typeof (issue as any).input !== "undefined"
              ? (issue as any).input
              : "undefined";
          if (received === "undefined") {
            missingFields.push(path || "unknown field");
            errors.push(`${path || "Field"} is required`);
          } else {
            errors.push(
              `${path || "Field"}: Expected ${issue.expected}, received ${typeof received}`,
            );
          }
        } else if (issue.code === "invalid_union") {
          errors.push(`${path || "Field"}: Does not match any expected type`);
        } else {
          errors.push(`${path || "Field"}: ${issue.message}`);
        }
      });
    } else {
      // Validation successful, generate suggestions based on model type
      const validModel = result.data as OccurrenceModel;

      if (validModel.nature === "kind") {
        suggestions.push(
          "Kind of Occurrence will be created with specialization relation to supertypes",
        );
        if (validModel.definitions && validModel.definitions.length > 0) {
          suggestions.push(
            `${validModel.definitions.length} definition(s) will be associated with this occurrence`,
          );
        }
      } else if (validModel.nature === "individual") {
        const individualModel = validModel as IndividualOccurrence;
        suggestions.push(
          "Individual Occurrence will be created with classification relations",
        );

        if (individualModel.location_in_time) {
          suggestions.push("Temporal context will be linked to the occurrence");
        }

        if (
          individualModel.involvements &&
          individualModel.involvements.length > 0
        ) {
          suggestions.push(
            `${individualModel.involvements.length} involvements (entity-relation pairs) will be created for this occurrence`,
          );
        }
      }

      // Add warnings for potentially missing optional fields
      if (validModel.nature === "kind") {
        const kindModel = validModel as KindOfOccurrence;
        if (!kindModel.definitions || kindModel.definitions.length === 0) {
          warnings.push(
            "No definitions provided - consider adding at least one definition",
          );
        }
        if (!kindModel.supertypes || kindModel.supertypes.length === 0) {
          warnings.push(
            "No supertypes specified - occurrence will be created as a top-level kind",
          );
        }
      }
    }

    return {
      valid: result.success,
      errors,
      warnings,
      missingFields,
      suggestions,
    };
  }

  /**
   * Validate specifically as KindOfOccurrence
   */
  validateKindOfOccurrence(model: unknown): ValidationResult {
    const result = KindOfOccurrenceSchema.safeParse(model);
    return this.processZodResult(result, "KindOfOccurrence");
  }

  /**
   * Validate specifically as IndividualOccurrence
   */
  validateIndividualOccurrence(model: unknown): ValidationResult {
    const result = IndividualOccurrenceSchema.safeParse(model);
    return this.processZodResult(result, "IndividualOccurrence");
  }

  /**
   * Process Zod validation result into our ValidationResult format
   */
  private processZodResult(
    result: z.ZodSafeParseSuccess<any> | z.ZodSafeParseError<any>,
    modelType: string,
  ): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const missingFields: string[] = [];
    const suggestions: string[] = [];

    if (!result.success) {
      result.error.issues.forEach((issue) => {
        const path = issue.path.join(".");

        if (issue.code === "invalid_type") {
          // For Zod v4, check the input to determine if it's undefined
          const received =
            typeof (issue as any).input !== "undefined"
              ? (issue as any).input
              : "undefined";
          if (received === "undefined") {
            missingFields.push(path || "unknown field");
            errors.push(`${path || "Field"} is required`);
          } else {
            errors.push(`${path || "Field"}: ${issue.message}`);
          }
        } else {
          errors.push(`${path || "Field"}: ${issue.message}`);
        }
      });
    } else {
      suggestions.push(`Valid ${modelType} model`);
    }

    return {
      valid: result.success,
      errors,
      warnings,
      missingFields,
      suggestions,
    };
  }
}
