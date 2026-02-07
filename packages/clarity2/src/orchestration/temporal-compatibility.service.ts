import { Injectable, Logger } from "@nestjs/common";
import { PointInTimeWriter } from "../foundation/primitives/instancing/point-in-time/point-in-time.writer";
import { PeriodInTimeWriter } from "../foundation/primitives/instancing/period-in-time/period-in-time.writer";
import {
  ValidationResult,
  FactGenerationOptions,
  ValidationOptions,
  ModelType,
  TemporalType,
} from "../types/fact-generation.types";

/**
 * Temporal Compatibility Service
 * Provides backward compatibility for temporal operations
 * Routes to appropriate temporal primitives (point-in-time or period-in-time)
 */
@Injectable()
export class TemporalCompatibilityService {
  private readonly logger = new Logger(TemporalCompatibilityService.name);

  constructor(
    private readonly pointInTimeWriter: PointInTimeWriter,
    private readonly periodInTimeWriter: PeriodInTimeWriter,
  ) {}

  canHandle(modelType: ModelType): boolean {
    return modelType === ModelType.TEMPORAL_ENTITY;
  }

  getSupportedTypes(): ModelType[] {
    return [ModelType.TEMPORAL_ENTITY];
  }

  /**
   * Generate facts for temporal entity
   * Routes to appropriate primitive based on temporal type
   */
  async generateFacts(
    model: any,
    options: FactGenerationOptions,
  ): Promise<any[]> {
    this.logger.debug("Routing temporal entity to appropriate primitive");

    const temporalType = this.detectTemporalType(model);

    if (temporalType === TemporalType.POINT) {
      return this.pointInTimeWriter.generateFacts(model, options);
    } else if (temporalType === TemporalType.PERIOD) {
      return this.periodInTimeWriter.generateFacts(model, options);
    }

    throw new Error(`Unknown temporal type: ${temporalType}`);
  }

  /**
   * Validate temporal entity model
   * Routes to appropriate primitive for validation
   */
  validateModel(model: any, options: ValidationOptions): ValidationResult {
    const temporalType = this.detectTemporalType(model);

    if (temporalType === TemporalType.POINT) {
      return this.pointInTimeWriter.validateModel(model, options);
    } else if (temporalType === TemporalType.PERIOD) {
      return this.periodInTimeWriter.validateModel(model, options);
    }

    return {
      valid: false,
      errors: [`Unknown temporal type for model`],
      warnings: [],
      missingFields: [],
      suggestions: [],
    };
  }

  /**
   * Detect temporal type from model
   */
  private detectTemporalType(model: any): TemporalType {
    // Check explicit temporal type
    if (model.temporalType) {
      return model.temporalType === "point"
        ? TemporalType.POINT
        : TemporalType.PERIOD;
    }

    // Check for period indicators
    if (model.start_point && model.end_point) {
      return TemporalType.PERIOD;
    }

    if (model.duration || model.interval) {
      return TemporalType.PERIOD;
    }

    // Default to point
    return TemporalType.POINT;
  }
}
