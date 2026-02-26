import { useCallback, useState, useRef, useEffect } from 'react';
import { z } from 'zod';
import { FormikErrors } from 'formik';

interface UseZodValidationOptions<T> {
  schema: z.ZodSchema<T>;
  debounceMs?: number;
  mode?: 'onChange' | 'onBlur' | 'onSubmit';
}

interface UseZodValidationReturn<T> {
  validate: (values: unknown) => Promise<T | null>;
  validateField: (fieldName: string, value: unknown) => Promise<string | undefined>;
  errors: z.ZodFormattedError<T> | null;
  isValidating: boolean;
  clearErrors: () => void;
  // Formik-compatible error transformer
  getFormikErrors: () => FormikErrors<T>;
}

/**
 * Custom hook for Zod validation with Formik integration
 * Provides debounced validation on change with simple inline error display
 * 
 * @param options Configuration for validation behavior
 * @returns Validation utilities and error state
 */
export function useZodValidation<T>({
  schema,
  debounceMs = 300,
  mode = 'onChange',
}: UseZodValidationOptions<T>): UseZodValidationReturn<T> {
  const [errors, setErrors] = useState<z.ZodFormattedError<T> | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Clear any pending debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  /**
   * Validate entire form data
   */
  const validate = useCallback(
    async (values: unknown): Promise<T | null> => {
      // Clear previous timer if exists
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      return new Promise((resolve) => {
        const performValidation = () => {
          setIsValidating(true);
          
          try {
            // Attempt to parse with Zod schema
            const result = schema.safeParse(values);
            
            if (result.success) {
              setErrors(null);
              resolve(result.data);
            } else {
              // Format errors for display
              const formatted = result.error.format();
              setErrors(formatted);
              resolve(null);
            }
          } catch (error) {
            console.error('Validation error:', error);
            setErrors({
              _errors: ['An unexpected validation error occurred'],
            } as z.ZodFormattedError<T>);
            resolve(null);
          } finally {
            setIsValidating(false);
          }
        };

        if (mode === 'onChange' && debounceMs > 0) {
          // Debounce validation for onChange mode
          debounceTimerRef.current = setTimeout(performValidation, debounceMs);
        } else {
          // Immediate validation for other modes
          performValidation();
        }
      });
    },
    [schema, mode, debounceMs]
  );

  /**
   * Validate a single field
   */
  const validateField = useCallback(
    async (fieldName: string, value: unknown): Promise<string | undefined> => {
      try {
        // Create a partial object with just this field
        const partialData = { [fieldName]: value };
        
        // Use partial validation if the schema supports it
        const result = schema.partial().safeParse(partialData);
        
        if (!result.success) {
          const fieldErrors = result.error.format();
          const fieldError = (fieldErrors as any)[fieldName];
          
          if (fieldError && fieldError._errors && fieldError._errors.length > 0) {
            return fieldError._errors[0];
          }
        }
        
        return undefined;
      } catch (error) {
        console.error(`Field validation error for ${fieldName}:`, error);
        return 'Validation error';
      }
    },
    [schema]
  );

  /**
   * Clear all validation errors
   */
  const clearErrors = useCallback(() => {
    setErrors(null);
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
  }, []);

  /**
   * Transform Zod errors to Formik-compatible format
   */
  const getFormikErrors = useCallback((): FormikErrors<T> => {
    if (!errors) return {};

    const formikErrors: FormikErrors<T> = {};

    // Helper function to recursively build error object
    const buildErrors = (obj: any, path: string[] = []): void => {
      if (obj._errors && obj._errors.length > 0) {
        // Set error at current path
        const key = path.join('.');
        if (key) {
          (formikErrors as any)[key] = obj._errors[0];
        }
      }

      // Recurse for nested objects
      Object.keys(obj).forEach((key) => {
        if (key !== '_errors' && typeof obj[key] === 'object') {
          buildErrors(obj[key], [...path, key]);
        }
      });
    };

    buildErrors(errors);
    return formikErrors;
  }, [errors]);

  return {
    validate,
    validateField,
    errors,
    isValidating,
    clearErrors,
    getFormikErrors,
  };
}

/**
 * Helper function to extract first error message from formatted errors
 */
export function getFirstErrorMessage<T>(
  errors: z.ZodFormattedError<T> | null,
  fieldPath?: string
): string | undefined {
  if (!errors) return undefined;

  if (fieldPath) {
    // Navigate to specific field error
    const pathParts = fieldPath.split('.');
    let current: any = errors;
    
    for (const part of pathParts) {
      if (current[part]) {
        current = current[part];
      } else {
        return undefined;
      }
    }
    
    if (current._errors && current._errors.length > 0) {
      return current._errors[0];
    }
  } else {
    // Return first root error
    if (errors._errors && errors._errors.length > 0) {
      return errors._errors[0];
    }
  }

  return undefined;
}