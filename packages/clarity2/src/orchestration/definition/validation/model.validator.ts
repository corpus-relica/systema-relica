import { Injectable, Logger } from "@nestjs/common";
import {
  ValidationResult,
  ValidationOptions,
  ModelType,
  MODEL_TYPES_NAMED_BY_ROWS,
  TemporalType,
} from "../../../types/fact-generation.types";
import { TypeDetector } from "./type.detector";

/**
 * ModelValidator - Orchestrates model validation across domains
 *
 * This service validates model data according to business rules and domain-specific
 * requirements. It provides centralized validation logic for the orchestration layer.
 */
@Injectable()
export class ModelValidator {
  private readonly logger = new Logger(ModelValidator.name);

  constructor(private readonly typeDetector: TypeDetector) {}

  /**
   * Validate model data structure
   * Extracted from ModellingService.validateModel()
   */
  validateModel(
    model: any,
    options: ValidationOptions = { allowPartial: false },
  ): ValidationResult {
    this.logger.debug("Validating model structure");

    const errors: string[] = [];
    const warnings: string[] = [];

    // Basic structure validation
    if (!model || typeof model !== "object") {
      errors.push("Model must be a valid object");
      return { valid: false, errors, warnings };
    }

    // Required field validation based on detected type
    try {
      const modelType = this.typeDetector.detectModelType(model);

      switch (modelType) {
        case ModelType.TEMPORAL_ENTITY:
          const temporalValidation = this.validateTemporalEntity(
            model,
            options,
          );
          errors.push(...temporalValidation.errors);
          warnings.push(...temporalValidation.warnings);
          break;
        case ModelType.KIND_OF_PHYSICAL_OBJECT:
          this.validateKindOfPhysicalObject(model, errors, warnings);
          break;
        case ModelType.KIND_OF_ASPECT:
          this.validateKindOfAspect(model, errors, warnings);
          break;
        case ModelType.KIND_OF_ROLE:
          this.validateKindOfRole(model, errors, warnings);
          break;
        case ModelType.KIND_OF_RELATION:
          this.validateKindOfRelation(model, errors, warnings);
          break;
        case ModelType.KIND_OF_OCCURRENCE:
          this.validateKindOfOccurrence(model, errors, warnings);
          break;
        case ModelType.QUALIFY_ASPECT:
        case ModelType.QUALIFY_INFORMATION:
        case ModelType.PIECE_OF_INFORMATION:
          // Their writers' checkModel answers for them (#1122, #1123, #1121).
          break;
        default:
          warnings.push(
            `Model type '${modelType}' has no specific validation rules`,
          );
      }
    } catch (error) {
      errors.push(`Model type detection failed: ${error.message}`);
    }

    // Common validation rules. A model whose rows carry the names, like
    // Qualify Aspect's and Qualify Information's values (#1122, #1123),
    // names no entity of its own; its writer checks the rows.
    if (
      !MODEL_TYPES_NAMED_BY_ROWS.includes(model.modelType) &&
      !model.name &&
      !model.title &&
      !model.label
    ) {
      errors.push("Model must have a name, title, or label for identification");
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  /**
   * Validate temporal entity with soft/strict validation modes
   * Extracted from ModellingService.validateIndividualTemporalEntity()
   */
  validateTemporalEntity(
    model: any,
    options: ValidationOptions,
  ): ValidationResult {
    const result: ValidationResult = {
      valid: true,
      errors: [],
      warnings: [],
      missingFields: [],
      suggestions: [],
    };

    // Temporal type validation
    const temporalType = this.typeDetector.detectTemporalType(model);
    if (!temporalType) {
      if (options.allowPartial) {
        result.warnings.push("Temporal type not specified");
        result.suggestions.push("Select point-in-time or period-in-time");
        result.missingFields = [
          ...(result.missingFields || []),
          "temporalType",
        ];
      } else {
        result.valid = false;
        result.errors.push("Temporal type is required");
      }
    }

    // Entity name validation
    const entityName = model.name || model.entityName;
    if (!entityName || !entityName.trim()) {
      if (options.allowPartial) {
        result.warnings.push("Entity name not specified");
        result.suggestions.push("Provide a name for the temporal entity");
        result.missingFields = [...(result.missingFields || []), "entityName"];
      } else {
        result.valid = false;
        result.errors.push("Entity name is required");
      }
    }

    // Point-in-time specific validation
    if (temporalType === TemporalType.POINT) {
      const hasTimestamp = model.timestamp || model.pointDateTime || model.date;
      if (!hasTimestamp) {
        if (options.allowPartial) {
          result.warnings.push(
            "Point-in-time entities should specify timestamp or date",
          );
          result.suggestions.push(
            "Add timestamp for precise temporal reference",
          );
          result.missingFields = [...(result.missingFields || []), "timestamp"];
        } else {
          result.valid = false;
          result.errors.push(
            "Point-in-time entities require timestamp or date",
          );
        }
      }
    }

    // Period-in-time specific validation
    if (temporalType === TemporalType.PERIOD) {
      const hasStartDate = model.start_point;
      const hasEndDate = model.end_point;

      if (!hasStartDate || !hasEndDate) {
        if (options.allowPartial) {
          result.warnings.push(
            "Period-in-time entities should specify start and end dates",
          );
          result.suggestions.push(
            "Add both start and end dates for the time period",
          );
          if (!hasStartDate)
            result.missingFields = [
              ...(result.missingFields || []),
              "startDate",
            ];
          if (!hasEndDate)
            result.missingFields = [...(result.missingFields || []), "endDate"];
        } else {
          result.valid = false;
          if (!hasStartDate && !hasEndDate) {
            result.errors.push(
              "Period-in-time entities require start and end dates",
            );
          } else if (!hasStartDate) {
            result.errors.push("Period-in-time entities require start date");
          } else {
            result.errors.push("Period-in-time entities require end date");
          }
        }
      }
    }

    // Collection validation
    // if (!model.collection || !model.collection.uid) {
    //   if (options.allowPartial) {
    //     result.warnings.push("No collection specified");
    //     result.suggestions.push(
    //       "Assign to a collection for better organization",
    //     );
    //     result.missingFields = [...(result.missingFields || []), "collection"];
    //   } else {
    //     result.valid = false;
    //     result.errors.push("Collection assignment is required");
    //   }
    // }

    return result;
  }

  /**
   * Validate physical object model
   * Placeholder for future implementation
   */
  validatePhysicalObject(
    model: any,
    options: ValidationOptions,
  ): ValidationResult {
    // Future implementation for physical object validation
    return {
      valid: true,
      errors: [],
      warnings: ["Physical object validation not yet implemented"],
    };
  }

  /**
   * Validate aspect model
   * Placeholder for future implementation
   */
  validateAspect(model: any, options: ValidationOptions): ValidationResult {
    // Future implementation for aspect validation
    return {
      valid: true,
      errors: [],
      warnings: ["Aspect validation not yet implemented"],
    };
  }

  /**
   * Private validation methods (stub implementations from original service)
   */

  private validateKindOfPhysicalObject(
    model: any,
    errors: string[],
    warnings: string[],
  ): void {
    // Future implementation for kind of physical object validation
    // Currently empty as in original implementation
  }

  private validateKindOfAspect(
    model: any,
    errors: string[],
    warnings: string[],
  ): void {
    // Future implementation for kind of aspect validation
    // Currently empty as in original implementation
  }

  private validateKindOfRole(
    model: any,
    errors: string[],
    warnings: string[],
  ): void {
    // Future implementation for kind of role validation
    // Currently empty as in original implementation
  }

  private validateKindOfRelation(
    model: any,
    errors: string[],
    warnings: string[],
  ): void {
    // Future implementation for kind of relation validation
    // Currently empty as in original implementation
  }

  private validateKindOfOccurrence(
    model: any,
    errors: string[],
    warnings: string[],
  ): void {
    // Future implementation for kind of occurrence validation
    // Currently empty as in original implementation
  }
}
