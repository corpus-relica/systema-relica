import { Injectable, Logger } from '@nestjs/common';
import { 
  Fact, 
  ValidationResult, 
  FactGenerationOptions, 
  ValidationOptions, 
  ModelType 
} from '../../../../types/fact-generation.types';
import { FactGenerator } from '../../../../types/interfaces/fact-generator.interface';

/**
 * Date Generation Service
 * Handles generation of date entities (simpler than full temporal entities)
 * Part of Phase 3 simple model migrations
 */
@Injectable()
export class DateWriter implements FactGenerator {
  private readonly logger = new Logger(DateWriter.name);
  
  // Gellish UIDs
  private readonly IS_CLASSIFIED_AS = 1225;
  private readonly DATE_UID = 550571; // 'date' kind

  canHandle(modelType: string): boolean {
    return modelType === ModelType.DATE || modelType === 'date';
  }

  getSupportedTypes(): string[] {
    return [ModelType.DATE];
  }

  /**
   * Validate date model
   */
  validateModel(model: any, options?: ValidationOptions): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Required fields validation
    if (!model.dateValue || model.dateValue.trim() === '') {
      errors.push('Date value is required');
    } else {
      // Validate date format (YYYY-MM-DD)
      const datePattern = /^\d{4}-\d{2}-\d{2}$/;
      if (!datePattern.test(model.dateValue)) {
        errors.push('Date must be in YYYY-MM-DD format');
      } else {
        // Validate it's a real date
        const date = new Date(model.dateValue);
        if (isNaN(date.getTime())) {
          errors.push('Invalid date value');
        }
      }
    }

    // Collection validation (optional but recommended)
    if (!model.collection || !model.collection.uid) {
      warnings.push('Collection is recommended for fact organization');
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  /**
   * Generate date fact
   */
  async generateFacts(model: any, options?: FactGenerationOptions): Promise<Fact[]> {
    this.logger.debug('Generating date fact', {
      preview: options?.preview,
      allowPartial: options?.allowPartial,
      dateValue: model.dateValue,
    });

    const facts: Fact[] = [];
    
    // Parse date - Expected format: YYYY-MM-DD
    const dateParts = model.dateValue.split('-');
    if (dateParts.length !== 3) {
      throw new Error('Invalid date format');
    }

    const year = dateParts[0];
    const month = dateParts[1];
    const day = dateParts[2];

    // Create readable date name in MM/DD/YYYY format (matching frontend)
    const readableDateName = `${month}/${day}/${year}`;
    
    // Create UID as YYYYMMDD number (matching frontend pattern)
    const dateUid = parseInt(year + month + day);

    // Generate base fact template
    const date = new Date();
    const formattedDate = date.toISOString().slice(0, 10);

    const baseFact: Partial<Fact> = {
      language_uid: '910036',
      language: 'English',
      fact_uid: null,
      approval_status: 'proposed',
      effective_from: formattedDate,
      latest_update: formattedDate,
      author: 'anonymous',
      reference: 'Corpus Relica Generalis',
      collection_uid: options?.collection?.uid || model.collection?.uid,
      collection_name: options?.collection?.name || model.collection?.name,
    };

    // Create the date classification fact
    const dateFact: Fact = {
      ...baseFact,
      lh_object_uid: dateUid,
      lh_object_name: readableDateName,
      rel_type_uid: this.IS_CLASSIFIED_AS,
      rel_type_name: 'is classified as',
      rh_object_uid: this.DATE_UID,
      rh_object_name: 'date',
      partial_definition: `${readableDateName} is a date`,
    };

    facts.push(dateFact);

    this.logger.debug('Generated 1 date fact');
    return facts;
  }
}