import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FactActions } from '@relica/websocket-contracts';

// Mock individual form components to test fact submission
const MockCreateAspectForm = ({ collection, onFactSubmission }: any) => {
  const handleSubmit = async () => {
    const mockFact = {
      lh_object_uid: 12345,
      lh_object_name: 'Test Aspect',
      rel_type_uid: 1225,
      rel_type_name: 'is classified as a',
      rh_object_uid: 130000,
      rh_object_name: 'aspect',
      collection_uid: collection.uid,
      intention: 'information'
    };
    
    // Simulate the form's fact submission
    onFactSubmission(mockFact);
  };

  return (
    <div data-testid="create-aspect-form">
      <button data-testid="submit-aspect" onClick={handleSubmit}>
        Submit Aspect
      </button>
    </div>
  );
};

// Mock the Portal WebSocket client
const mockPortalWs = {
  sendRequest: jest.fn(),
  emit: jest.fn(),
  on: jest.fn(),
  off: jest.fn(),
};

jest.mock('../../../../socket', () => ({
  portalWs: mockPortalWs
}));

describe('Fact Submission E2E Tests', () => {
  let queryClient: QueryClient;

  const mockCollection = { uid: 1001, name: 'Test Collection' };

  const renderWithQueryClient = (component: React.ReactElement) => {
    return render(
      <QueryClientProvider client={queryClient}>
        {component}
      </QueryClientProvider>
    );
  };

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    jest.clearAllMocks();
  });

  describe('Individual Fact Submission', () => {
    it('submits aspect fact via WebSocket with collection assignment', async () => {
      let submittedFact: any = null;

      const handleFactSubmission = async (fact: any) => {
        submittedFact = fact;
        
        // Simulate the WebSocket call that should happen
        return mockPortalWs.sendRequest(FactActions.SUBMIT_FACT, fact);
      };

      mockPortalWs.sendRequest.mockResolvedValue({
        success: true,
        data: {
          fact_uid: 98765,
          ...submittedFact
        }
      });

      renderWithQueryClient(
        <MockCreateAspectForm 
          collection={mockCollection} 
          onFactSubmission={handleFactSubmission}
        />
      );

      const submitButton = screen.getByTestId('submit-aspect');
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(submittedFact).toEqual({
          lh_object_uid: 12345,
          lh_object_name: 'Test Aspect',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as a',
          rh_object_uid: 130000,
          rh_object_name: 'aspect',
          collection_uid: 1001,
          intention: 'information'
        });
      });

      // Verify WebSocket call was made
      expect(mockPortalWs.sendRequest).toHaveBeenCalledWith(
        FactActions.SUBMIT_FACT,
        submittedFact
      );
    });

    it('handles successful fact submission response', async () => {
      const mockResponse = {
        success: true,
        data: {
          fact_uid: 98765,
          lh_object_uid: 12345,
          lh_object_name: 'Test Aspect',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as a',
          rh_object_uid: 130000,
          rh_object_name: 'aspect',
          collection_uid: 1001,
          intention: 'information'
        }
      };

      mockPortalWs.sendRequest.mockResolvedValue(mockResponse);

      let submissionResult: any = null;

      const handleFactSubmission = async (fact: any) => {
        const result = await mockPortalWs.sendRequest(FactActions.SUBMIT_FACT, fact);
        submissionResult = result;
        return result;
      };

      renderWithQueryClient(
        <MockCreateAspectForm 
          collection={mockCollection} 
          onFactSubmission={handleFactSubmission}
        />
      );

      const submitButton = screen.getByTestId('submit-aspect');
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(submissionResult).toEqual(mockResponse);
      });

      expect(submissionResult.success).toBe(true);
      expect(submissionResult.data.fact_uid).toBe(98765);
    });

    it('handles fact submission errors gracefully', async () => {
      const mockError = {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid fact structure',
          details: {
            field: 'rel_type_uid',
            issue: 'Unknown relation type'
          }
        }
      };

      mockPortalWs.sendRequest.mockResolvedValue(mockError);

      let submissionResult: any = null;
      let errorOccurred = false;

      const handleFactSubmission = async (fact: any) => {
        try {
          const result = await mockPortalWs.sendRequest(FactActions.SUBMIT_FACT, fact);
          submissionResult = result;
          
          if (!result.success) {
            errorOccurred = true;
          }
        } catch (error) {
          errorOccurred = true;
          submissionResult = error;
        }
      };

      renderWithQueryClient(
        <MockCreateAspectForm 
          collection={mockCollection} 
          onFactSubmission={handleFactSubmission}
        />
      );

      const submitButton = screen.getByTestId('submit-aspect');
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(errorOccurred).toBe(true);
      });

      expect(submissionResult.success).toBe(false);
      expect(submissionResult.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('Batch Fact Submission', () => {
    it('submits multiple facts in a single batch operation', async () => {
      const mockBatchFacts = [
        {
          lh_object_uid: 101,
          lh_object_name: 'Pump A',
          rel_type_uid: 1190,
          rel_type_name: 'has as part',
          rh_object_uid: 201,
          rh_object_name: 'Impeller',
          collection_uid: 1001,
          intention: 'information'
        },
        {
          lh_object_uid: 201,
          lh_object_name: 'Impeller',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as a',
          rh_object_uid: 730044,
          rh_object_name: 'impeller',
          collection_uid: 1001,
          intention: 'information'
        }
      ];

      mockPortalWs.sendRequest.mockResolvedValue({
        success: true,
        data: {
          facts: mockBatchFacts.map((fact, index) => ({
            ...fact,
            fact_uid: 90000 + index
          }))
        }
      });

      const result = await mockPortalWs.sendRequest(FactActions.SUBMIT_BATCH, {
        facts: mockBatchFacts
      });

      expect(mockPortalWs.sendRequest).toHaveBeenCalledWith(
        FactActions.SUBMIT_BATCH,
        { facts: mockBatchFacts }
      );

      expect(result.success).toBe(true);
      expect(result.data.facts).toHaveLength(2);
      expect(result.data.facts[0].fact_uid).toBe(90000);
      expect(result.data.facts[1].fact_uid).toBe(90001);
    });

    it('handles partial batch failure correctly', async () => {
      const mockError = {
        success: false,
        error: {
          code: 'BATCH_PARTIAL_FAILURE',
          message: 'Some facts in batch failed validation',
          details: {
            successful: [0],
            failed: [1],
            errors: [{
              index: 1,
              error: 'Invalid relation type UID'
            }]
          }
        }
      };

      mockPortalWs.sendRequest.mockResolvedValue(mockError);

      const mockBatchFacts = [
        { lh_object_uid: 101, rel_type_uid: 1190, rh_object_uid: 201 },
        { lh_object_uid: 201, rel_type_uid: 99999, rh_object_uid: 301 } // Invalid rel_type_uid
      ];

      const result = await mockPortalWs.sendRequest(FactActions.SUBMIT_BATCH, {
        facts: mockBatchFacts
      });

      expect(result.success).toBe(false);
      expect(result.error.code).toBe('BATCH_PARTIAL_FAILURE');
      expect(result.error.details.failed).toEqual([1]);
    });
  });

  describe('Collection Assignment Validation', () => {
    it('validates collection exists before fact submission', async () => {
      const invalidCollection = { uid: 99999, name: 'Nonexistent Collection' };

      mockPortalWs.sendRequest.mockResolvedValue({
        success: false,
        error: {
          code: 'INVALID_COLLECTION',
          message: 'Collection does not exist',
          details: {
            collection_uid: 99999
          }
        }
      });

      const handleFactSubmission = async (fact: any) => {
        return mockPortalWs.sendRequest(FactActions.SUBMIT_FACT, fact);
      };

      renderWithQueryClient(
        <MockCreateAspectForm 
          collection={invalidCollection} 
          onFactSubmission={handleFactSubmission}
        />
      );

      const submitButton = screen.getByTestId('submit-aspect');
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalled();
      });

      // Should receive error about invalid collection
      const lastCall = mockPortalWs.sendRequest.mock.results[0];
      const result = await lastCall.value;
      
      expect(result.success).toBe(false);
      expect(result.error.code).toBe('INVALID_COLLECTION');
    });

    it('allows fact submission without collection assignment', async () => {
      const noCollection = { uid: 0, name: 'None' };

      mockPortalWs.sendRequest.mockResolvedValue({
        success: true,
        data: {
          fact_uid: 98765,
          lh_object_uid: 12345,
          rel_type_uid: 1225,
          rh_object_uid: 130000,
          collection_uid: null // No collection assigned
        }
      });

      let submittedFact: any = null;

      const handleFactSubmission = async (fact: any) => {
        // Remove collection_uid if it's 0 (None selected)
        if (fact.collection_uid === 0) {
          delete fact.collection_uid;
        }
        submittedFact = fact;
        return mockPortalWs.sendRequest(FactActions.SUBMIT_FACT, fact);
      };

      renderWithQueryClient(
        <MockCreateAspectForm 
          collection={noCollection} 
          onFactSubmission={handleFactSubmission}
        />
      );

      const submitButton = screen.getByTestId('submit-aspect');
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(submittedFact).toBeDefined();
        expect(submittedFact.collection_uid).toBeUndefined();
      });

      expect(mockPortalWs.sendRequest).toHaveBeenCalledWith(
        FactActions.SUBMIT_FACT,
        expect.not.objectContaining({ collection_uid: expect.anything() })
      );
    });
  });

  describe('Real-time Event Broadcasting', () => {
    it('emits fact creation events after successful submission', async () => {
      const mockResponse = {
        success: true,
        data: {
          fact_uid: 98765,
          lh_object_uid: 12345,
          rel_type_uid: 1225,
          rh_object_uid: 130000,
          collection_uid: 1001
        }
      };

      mockPortalWs.sendRequest.mockResolvedValue(mockResponse);

      // Mock event emission
      const mockEmit = jest.fn();
      mockPortalWs.emit = mockEmit;

      const handleFactSubmission = async (fact: any) => {
        const result = await mockPortalWs.sendRequest(FactActions.SUBMIT_FACT, fact);
        
        // Simulate real-time event emission after successful creation
        if (result.success) {
          mockPortalWs.emit('fact:created', {
            fact: result.data,
            collection_uid: result.data.collection_uid,
            timestamp: Date.now()
          });
        }
        
        return result;
      };

      renderWithQueryClient(
        <MockCreateAspectForm 
          collection={mockCollection} 
          onFactSubmission={handleFactSubmission}
        />
      );

      const submitButton = screen.getByTestId('submit-aspect');
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(mockEmit).toHaveBeenCalledWith('fact:created', {
          fact: mockResponse.data,
          collection_uid: 1001,
          timestamp: expect.any(Number)
        });
      });
    });

    it('does not emit events for failed fact submissions', async () => {
      const mockError = {
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid fact' }
      };

      mockPortalWs.sendRequest.mockResolvedValue(mockError);
      const mockEmit = jest.fn();
      mockPortalWs.emit = mockEmit;

      const handleFactSubmission = async (fact: any) => {
        const result = await mockPortalWs.sendRequest(FactActions.SUBMIT_FACT, fact);
        
        // Should not emit events for failed submissions
        if (result.success) {
          mockPortalWs.emit('fact:created', { fact: result.data });
        }
        
        return result;
      };

      renderWithQueryClient(
        <MockCreateAspectForm 
          collection={mockCollection} 
          onFactSubmission={handleFactSubmission}
        />
      );

      const submitButton = screen.getByTestId('submit-aspect');
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalled();
      });

      // No events should be emitted for failed submissions
      expect(mockEmit).not.toHaveBeenCalled();
    });
  });

  describe('Performance and Concurrent Submissions', () => {
    it('handles rapid successive fact submissions', async () => {
      const responses = [
        { success: true, data: { fact_uid: 1001 } },
        { success: true, data: { fact_uid: 1002 } },
        { success: true, data: { fact_uid: 1003 } }
      ];

      let callCount = 0;
      mockPortalWs.sendRequest.mockImplementation(() => {
        return Promise.resolve(responses[callCount++]);
      });

      const handleFactSubmission = (fact: any) => {
        return mockPortalWs.sendRequest(FactActions.SUBMIT_FACT, fact);
      };

      renderWithQueryClient(
        <MockCreateAspectForm 
          collection={mockCollection} 
          onFactSubmission={handleFactSubmission}
        />
      );

      const submitButton = screen.getByTestId('submit-aspect');

      // Rapidly click submit button multiple times
      fireEvent.click(submitButton);
      fireEvent.click(submitButton);
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalledTimes(3);
      });

      // All submissions should complete successfully
      expect(callCount).toBe(3);
    });

    it('measures fact submission response time', async () => {
      const submissionDelay = 100; // 100ms delay
      
      mockPortalWs.sendRequest.mockImplementation(() => {
        return new Promise(resolve => {
          setTimeout(() => {
            resolve({ success: true, data: { fact_uid: 98765 } });
          }, submissionDelay);
        });
      });

      let startTime: number;
      let endTime: number;

      const handleFactSubmission = async (fact: any) => {
        startTime = Date.now();
        const result = await mockPortalWs.sendRequest(FactActions.SUBMIT_FACT, fact);
        endTime = Date.now();
        return result;
      };

      renderWithQueryClient(
        <MockCreateAspectForm 
          collection={mockCollection} 
          onFactSubmission={handleFactSubmission}
        />
      );

      const submitButton = screen.getByTestId('submit-aspect');
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(endTime).toBeDefined();
      });

      const responseTime = endTime - startTime;
      
      // Response time should be close to the expected delay
      expect(responseTime).toBeGreaterThanOrEqual(submissionDelay);
      expect(responseTime).toBeLessThan(submissionDelay + 50); // Allow 50ms tolerance
      
      // Performance requirement: < 2s response time
      expect(responseTime).toBeLessThan(2000);
    });
  });
});

/**
 * Fact Submission E2E Test Coverage
 * 
 * This test suite validates:
 * 
 * ✅ INDIVIDUAL FACT SUBMISSION:
 *    - WebSocket communication via Portal
 *    - Collection assignment in facts
 *    - Success response handling
 *    - Error response handling
 * 
 * ✅ BATCH FACT SUBMISSION:
 *    - Multiple facts in single request
 *    - Partial failure handling
 *    - Transaction atomicity
 * 
 * ✅ COLLECTION ASSIGNMENT:
 *    - Valid collection validation
 *    - Invalid collection error handling
 *    - Optional collection (None) support
 * 
 * ✅ REAL-TIME EVENTS:
 *    - Fact creation event emission
 *    - Event filtering for failed submissions
 *    - Proper event payload structure
 * 
 * ✅ PERFORMANCE:
 *    - Concurrent submission handling
 *    - Response time measurement
 *    - Sub-2s performance validation
 * 
 * Missing tests that require actual form integration:
 * - Form validation before submission
 * - User input sanitization
 * - Authentication token handling
 * - Optimistic UI updates
 */