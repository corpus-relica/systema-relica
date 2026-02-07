/**
 * Aspect Domain Validator
 * Validation logic for aspect models
 */

import { Injectable } from '@nestjs/common';
import { 
  AspectModelSchema,
  KindOfAspectSchema,
  IndividualAspectSchema,
  PointInTimeIndividualAspectSchema,
  PeriodInTimeIndividualAspectSchema,
  type KindOfAspect,
  type IndividualAspect
} from '@relica/types';
import { ValidationResult } from './aspect.types';
import { ZodError } from 'zod';

@Injectable()
export class AspectValidator {
  /**
   * Validate an aspect model using Zod schemas
   */
  validateModel(model: unknown): ValidationResult {
    const result = AspectModelSchema.safeParse(model);
    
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
   * Validate a kind of aspect
   */
  validateKindOfAspect(model: unknown): ValidationResult {
    const result = KindOfAspectSchema.safeParse(model);
    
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
   * Validate an individual aspect
   */
  validateIndividualAspect(model: unknown): ValidationResult {
    const result = IndividualAspectSchema.safeParse(model);
    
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
        errors.push(`${path || 'Model'} does not match any expected aspect type`);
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
      'Aspect will be created with specialization relation to supertype',
      'Possessor relationships will be established if specified',
      'Qualifications will be added if specified'
    ];
  }
}