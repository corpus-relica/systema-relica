import { describe, it, expect } from '@jest/globals';
import { 
  ClarityActions, 
  PreviewModelRequest,
  PreviewModelResponse,
  CreateModelRequest,
  CreateModelResponse
} from '../clarity';
import type { PayloadOf } from '@relica/types';

describe('Clarity Modelling Contracts', () => {
  describe('Action Constants', () => {
    it('should define PREVIEW_MODEL action', () => {
      expect(ClarityActions.PREVIEW_MODEL).toBe('modelling/preview');
    });

    it('should define CREATE_MODEL action', () => {
      expect(ClarityActions.CREATE_MODEL).toBe('modelling/create');
    });
  });

  describe('PreviewModelRequest Interface', () => {
    it('should accept valid preview model request', () => {
      const request: PreviewModelRequest = {
        model: {
          type: 'point-in-time',
          timestamp: '2023-01-01T00:00:00Z',
          name: 'Test Event'
        }
      };

      expect(request.model).toBeDefined();
      expect(request.model.type).toBe('point-in-time');
    });

    it('carries an adopted form\'s shared payload (#1106)', () => {
      const model: PayloadOf<'kind-of-aspect'> = {
        modelType: 'kind-of-aspect',
        uid: 1,
        name: 'hue',
        nature: 'kind',
        category: 'aspect',
        type: 'standard',
        definitions: ['a colour attribute'],
        supertypes: [790229],
        supertypeNames: ['aspect'],
        alt_names: { synonyms: [], abbrevs: [], codes: [], inverses: [] },
        meta: { collection: { uid: 1000000000, name: "Marc's Facts" } }
      };
      const request: PreviewModelRequest = { model };

      expect(request.model.modelType).toBe('kind-of-aspect');
    });

    it('should accept generic model data', () => {
      const request: PreviewModelRequest = {
        model: {
          nature: 'physical',
          category: 'object',
          properties: { material: 'wood' }
        }
      };

      expect(request.model).toBeDefined();
      expect(request.model.nature).toBe('physical');
    });
  });

  describe('PreviewModelResponse Interface', () => {
    it('should structure successful preview response', () => {
      const response: PreviewModelResponse = {
        success: true,
        data: {
          preview: {
            modelType: 'temporal-entity',
            facts: [
              {
                lh_object_uid: null,
                rel_type_uid: 1225,
                rh_object_uid: 12345,
                partial_definition: 'Classification fact'
              }
            ],
            validation: {
              valid: true,
              errors: [],
              warnings: []
            }
          },
          validation: { valid: true }
        }
      };

      expect(response.success).toBe(true);
      expect(response.data?.preview.modelType).toBe('temporal-entity');
      expect(response.data?.preview.facts).toHaveLength(1);
      expect(response.data?.preview.validation?.valid).toBe(true);
    });

    it('should structure error preview response', () => {
      const response: PreviewModelResponse = {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Model validation failed'
        }
      };

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe('VALIDATION_ERROR');
    });

    it('should handle response with validation errors', () => {
      const response: PreviewModelResponse = {
        success: true,
        data: {
          preview: {
            modelType: 'temporal-entity',
            facts: [],
            validation: {
              valid: false,
              errors: ['Point-in-time entities require timestamp or date'],
              warnings: ['Model should have a name for identification']
            }
          }
        }
      };

      expect(response.data?.preview.validation?.valid).toBe(false);
      expect(response.data?.preview.validation?.errors).toHaveLength(1);
      expect(response.data?.preview.validation?.warnings).toHaveLength(1);
    });

    it('carries Archivist\'s verdict on the facts (#1105)', () => {
      const response: PreviewModelResponse = {
        success: true,
        data: {
          preview: {
            modelType: 'kind-of-aspect',
            facts: [{ lh_object_uid: 1, rel_type_uid: 1146, rh_object_uid: 790229 }],
            factCheck: {
              status: 'checked',
              valid: false,
              message: 'Batch validation failed: 1 of 1 facts invalid',
              validationErrors: [{ index: 0, field: 'rh', message: 'name mismatch' }]
            }
          }
        }
      };

      expect(response.data?.preview.factCheck?.validationErrors[0].index).toBe(0);
    });
  });

  describe('CreateModelRequest Interface', () => {
    it('should accept create model request with model data', () => {
      const request: CreateModelRequest = {
        model: {
          type: 'point-in-time',
          timestamp: '2023-01-01T00:00:00Z',
          name: 'Test Event'
        }
      };

      expect(request.model).toBeDefined();
      expect(request.options).toBeUndefined();
    });

    it('should accept create model request with options', () => {
      const request: CreateModelRequest = {
        model: {
          type: 'point-in-time',
          timestamp: '2023-01-01T00:00:00Z',
          name: 'Test Event'
        },
        options: {
          skipValidation: true,
          collection: 'Test Collection'
        }
      };

      expect(request.model).toBeDefined();
      expect(request.options?.skipValidation).toBe(true);
      expect(request.options?.collection).toBe('Test Collection');
    });
  });

  describe('CreateModelResponse Interface', () => {
    it('should structure successful create response', () => {
      const response: CreateModelResponse = {
        success: true,
        data: {
          modelType: 'temporal-entity',
          factIds: [500001, 500002],
          modelId: 100001,
          collection: 'Generated Models'
        }
      };

      expect(response.success).toBe(true);
      expect(response.data?.modelType).toBe('temporal-entity');
      expect(response.data?.factIds).toHaveLength(2);
      expect(response.data?.modelId).toBeDefined();
      expect(response.data?.collection).toBe('Generated Models');
    });

    it('should structure error create response', () => {
      const response: CreateModelResponse = {
        success: false,
        error: {
          code: 'MODEL_TYPE_DETECTION_FAILED',
          message: 'Unable to detect model type from provided data'
        }
      };

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe('MODEL_TYPE_DETECTION_FAILED');
    });

    it('should handle create response with minimal data', () => {
      const response: CreateModelResponse = {
        success: true,
        data: {
          modelType: 'physical-object',
          factIds: [500003]
        }
      };

      expect(response.success).toBe(true);
      expect(response.data?.modelType).toBe('physical-object');
      expect(response.data?.factIds).toHaveLength(1);
      expect(response.data?.modelId).toBeUndefined();
      expect(response.data?.collection).toBeUndefined();
    });
  });

  describe('Type Compatibility', () => {
    it('should maintain type compatibility with base response interface', () => {
      const previewResponse: PreviewModelResponse = {
        success: true,
        data: {
          preview: {
            modelType: 'test',
            facts: [],
            validation: { valid: true, errors: [], warnings: [] }
          }
        }
      };

      const createResponse: CreateModelResponse = {
        success: true,
        data: {
          modelType: 'test',
          factIds: [123]
        }
      };

      // Both should have success property from BaseResponse
      expect(previewResponse.success).toBeDefined();
      expect(createResponse.success).toBeDefined();

      // Both should be able to have error property from BaseResponse
      const errorPreview: PreviewModelResponse = {
        success: false,
        error: { code: 'TEST', message: 'Test error' }
      };

      const errorCreate: CreateModelResponse = {
        success: false,
        error: { code: 'TEST', message: 'Test error' }
      };

      expect(errorPreview.error).toBeDefined();
      expect(errorCreate.error).toBeDefined();
    });
  });

  describe('Model Data Flexibility', () => {
    it('should accept various model types in requests', () => {
      // Temporal entity
      const temporalRequest: PreviewModelRequest = {
        model: {
          type: 'point-in-time',
          timestamp: '2023-01-01T00:00:00Z'
        }
      };

      // Kind of physical object
      const physicalRequest: PreviewModelRequest = {
        model: {
          nature: 'kind',
          category: 'physical-object',
          dimensions: { length: 10, width: 5 }
        }
      };

      // Kind of occurrence
      const occurrenceRequest: PreviewModelRequest = {
        model: {
          nature: 'kind',
          category: 'occurrence',
          occurrenceType: 'meeting'
        }
      };

      // Kind of relation
      const relationRequest: PreviewModelRequest = {
        model: {
          nature: 'kind',
          category: 'relation',
          relationshipType: 'contains'
        }
      };

      // Individual aspect
      const aspectRequest: PreviewModelRequest = {
        model: {
          nature: 'individual',
          category: 'aspect',
          aspectType: 'color'
        }
      };

      expect(temporalRequest.model.type).toBe('point-in-time');
      expect(physicalRequest.model.nature).toBe('kind');
      expect(physicalRequest.model.category).toBe('physical-object');
      expect(occurrenceRequest.model.nature).toBe('kind');
      expect(occurrenceRequest.model.category).toBe('occurrence');
      expect(relationRequest.model.nature).toBe('kind');
      expect(aspectRequest.model.nature).toBe('individual');
    });
  });
});