/**
 * Relation Domain Validator
 * Validation logic for relation models
 */

import { Injectable } from '@nestjs/common';
import { ValidationResult } from './relation.types';

import { 
  RelationModelSchema,
  KindOfRelationSchema,
  IndividualRelationSchema,
  type KindOfRelation,
  type IndividualRelation
} from '@relica/types';
import { ZodError } from 'zod';

@Injectable()
export class RelationValidator {
  /**
   * Validate a relation model using Zod schemas
   */
  validateModel(model: unknown): ValidationResult {
    const result = RelationModelSchema.safeParse(model);
    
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
   * Validate a kind of relation
   */
  validateKindOfRelation(model: unknown): ValidationResult {
    const result = KindOfRelationSchema.safeParse(model);
    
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
   * Validate an individual relation
   */
  validateIndividualRelation(model: unknown): ValidationResult {
    const result = IndividualRelationSchema.safeParse(model);
    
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
        errors.push(`${path || 'Model'} does not match any expected relation type`);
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
      'Relation will be created with specialization relation to supertype',
      'Role requirement facts will be generated for both roles'
    ];
  }
}