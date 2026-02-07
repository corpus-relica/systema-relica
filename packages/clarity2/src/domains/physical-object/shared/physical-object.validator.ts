/**
 * Physical Object Domain Validator
 * Validation logic for physical object models
 */

import { Injectable } from '@nestjs/common';
import { 
  PhysicalObjectModelSchema,
  KindOfPhysicalObjectSchema,
  IndividualPhysicalObjectSchema,
  type KindOfPhysicalObject,
  type IndividualPhysicalObject
} from '@relica/types';
import { ValidationResult } from './physical-object.types';
import { ZodError } from 'zod';

@Injectable()
export class PhysicalObjectValidator {
  /**
   * Validate a physical object model using Zod schemas
   */
  validateModel(model: unknown): ValidationResult {
    const result = PhysicalObjectModelSchema.safeParse(model);
    
    if (result.success) {
      return {
        valid: true,
        errors: [],
        warnings: [],
        missingFields: [],
        suggestions: this.generateSuggestions()
      };
    }
    
    return this.processZodResult(result.error);
  }

  /**
   * Validate a kind of physical object
   */
  validateKindOfPhysicalObject(model: unknown): ValidationResult {
    const result = KindOfPhysicalObjectSchema.safeParse(model);
    
    if (result.success) {
      return {
        valid: true,
        errors: [],
        warnings: [],
        missingFields: [],
        suggestions: this.generateSuggestions()
      };
    }
    
    return this.processZodResult(result.error);
  }

  /**
   * Validate an individual physical object
   */
  validateIndividualPhysicalObject(model: unknown): ValidationResult {
    const result = IndividualPhysicalObjectSchema.safeParse(model);
    
    if (result.success) {
      return {
        valid: true,
        errors: [],
        warnings: [],
        missingFields: [],
        suggestions: this.generateSuggestions()
      };
    }
    
    return this.processZodResult(result.error);
  }

  /**
   * Process Zod validation errors into our ValidationResult format
   */
  private processZodResult(error: ZodError): ValidationResult {
    const errors: string[] = [];
    const missingFields: string[] = [];
    const warnings: string[] = [];
    
    error.issues.forEach(issue => {
      const path = issue.path.join('.');
      
      if (issue.code === 'invalid_type') {
        const received = typeof (issue as any).received !== 'undefined' 
          ? (issue as any).received 
          : 'undefined';
          
        if (received === 'undefined') {
          missingFields.push(path || 'unknown field');
          errors.push(`${path || 'Field'} is required`);
        } else {
          errors.push(`${path || 'Field'}: ${issue.message}`);
        }
      } else if (issue.code === 'invalid_union') {
        errors.push(`${path || 'Model'} does not match any expected physical object type`);
      } else {
        errors.push(`${path || 'Field'}: ${issue.message}`);
      }
    });
    
    return {
      valid: false,
      errors,
      warnings,
      missingFields,
      suggestions: []
    };
  }

  private generateSuggestions(): string[] {
    return [
      'Physical object will be created with specialization relation to supertype',
      'Alternative names (synonyms, abbreviations, codes) will be added if specified',
      'Intrinsic aspects will be generated with nested relationships if specified',
      'Composition relationships will be established if parts are specified'
    ];
  }
}