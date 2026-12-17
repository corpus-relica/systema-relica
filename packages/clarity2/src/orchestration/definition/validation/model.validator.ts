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
        case ModelType.KIND_OF_ASPECT:
        case ModelType.KIND_OF_ROLE:
        case ModelType.KIND_OF_RELATION:
        case ModelType.KIND_OF_OCCURRENCE:
        case ModelType.QUALIFY_ASPECT:
        case ModelType.QUALIFY_INFORMATION:
        case ModelType.PIECE_OF_INFORMATION:
        case ModelType.TEMPORAL_ENTITY:
        case ModelType.DATE:
        case ModelType.BINARY_FACT:
        case ModelType.NAME:
          // Their writers' checkModel answers for them (#1110–#1114, #1122,
          // #1123, #1121, #1126, #1125, #1124, #1194, #1247).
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
}
