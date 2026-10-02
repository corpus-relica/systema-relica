import { Injectable, Logger } from "@nestjs/common";
import {
  ValidationResult,
  ValidationOptions,
  ModelType,
  MODEL_TYPES_NAMED_BY_ROWS,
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
        case ModelType.TEMPORAL_ENTITY:
        case ModelType.DATE:
        case ModelType.BINARY_FACT:
        case ModelType.NAME:
          // Their writers' checkModel answers for them (#1122, #1123, #1121,
          // #1126, #1125, #1124, #1194).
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
    // Qualify Aspect's and Qualify Information's values (#1122, #1123), or
    // that is named from its times (#1126), names no entity of its own; its
    // writer checks the rest.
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
