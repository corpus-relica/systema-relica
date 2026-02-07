/**
 * Role Domain Validator
 * Validation logic for role models
 */

import { Injectable } from '@nestjs/common';
import { ValidationResult } from './role.types';

import { 
  RoleModelSchema,
  KindOfRoleSchema,
  type KindOfRole
} from '@relica/types';
import { ZodError } from 'zod';

@Injectable()
export class RoleValidator {
  /**
   * Validate a role model using Zod schemas
   */
  validateModel(model: unknown): ValidationResult {
    const result = RoleModelSchema.safeParse(model);
    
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
   * Validate a kind of role
   */
  validateKindOfRole(model: unknown): ValidationResult {
    const result = KindOfRoleSchema.safeParse(model);
    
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
        errors.push(`${path || 'Model'} does not match any expected role type`);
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
      'Role will be created with specialization relation to supertype',
      'Role player relationships will be established if specified',
      'Requiring relations will be defined if specified'
    ];
  }
}