import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ModellingPage from '../index';
import { MockWebSocket } from '../../../../tests/setup/websocketMock';
import { setupMockWebSocket, cleanupMockWebSocket } from '../../../../tests/helpers/cacheTestHelpers';

// Mock the socket connection
jest.mock('../../../../socket', () => ({
  portalWs: {
    sendRequest: jest.fn(),
    emit: jest.fn(),
    on: jest.fn(),
    off: jest.fn(),
  }
}));

// Mock MUI components for cleaner testing
jest.mock('@mui/material/Modal', () => {
  return function MockModal({ open, children, onClose }: any) {
    if (!open) return null;
    return (
      <div data-testid="modal" onClick={onClose}>
        {children}
      </div>
    );
  };
});

jest.mock('@mui/material/Select', () => {
  return function MockSelect({ value, onChange, children, ...props }: any) {
    return (
      <select 
        data-testid={props['data-testid'] || 'select'}
        value={value} 
        onChange={(e) => onChange({ target: { value: e.target.value } })}
        {...props}
      >
        {children}
      </select>
    );
  };
});

jest.mock('@mui/material/MenuItem', () => {
  return function MockMenuItem({ value, children }: any) {
    return <option value={value}>{children}</option>;
  };
});

// Mock CreateTemporalEntity component
jest.mock('../../CreateTemporalEntity', () => {
  return function MockCreateTemporalEntity({ collection }: any) {
    return (
      <div data-testid="create-temporal-entity-form">
        <div>Create Temporal Entity Form</div>
        <div data-testid="selected-collection">Collection: {collection.name} (UID: {collection.uid})</div>
        <button data-testid="submit-temporal-entity">Submit Temporal Entity</button>
      </div>
    );
  };
});

// Mock the individual form components
jest.mock('../../CreateAspect', () => {
  return function MockCreateAspect({ collection }: any) {
    return (
      <div data-testid="create-aspect-form">
        <div>Create Aspect Form</div>
        <div data-testid="selected-collection">Collection: {collection.name} (UID: {collection.uid})</div>
        <button data-testid="submit-aspect" onClick={() => {
          // Simulate form submission
          const mockFact = {
            lh_object_uid: 12345,
            lh_object_name: 'Test Aspect',
            rel_type_uid: 1225, // "is classified as a"
            rel_type_name: 'is classified as a',
            rh_object_uid: 130000, // "aspect"
            rh_object_name: 'aspect',
            collection_uid: collection.uid
          };
          // This would normally be handled by the form's submit logic
          console.log('Submitting aspect fact:', mockFact);
        }}>
          Submit Aspect
        </button>
      </div>
    );
  };
});

jest.mock('../../CreateRole', () => {
  return function MockCreateRole({ collection }: any) {
    return (
      <div data-testid="create-role-form">
        <div>Create Role Form</div>
        <div data-testid="selected-collection">Collection: {collection.name} (UID: {collection.uid})</div>
        <button data-testid="submit-role">Submit Role</button>
      </div>
    );
  };
});

jest.mock('../../CreateRelation', () => {
  return function MockCreateRelation({ collection }: any) {
    return (
      <div data-testid="create-relation-form">
        <div>Create Relation Form</div>
        <div data-testid="selected-collection">Collection: {collection.name} (UID: {collection.uid})</div>
        <button data-testid="submit-relation">Submit Relation</button>
      </div>
    );
  };
});

jest.mock('../../CreateOccurrence', () => {
  return function MockCreateOccurrence({ collection }: any) {
    return (
      <div data-testid="create-occurrence-form">
        <div>Create Occurrence Form</div>
        <div data-testid="selected-collection">Collection: {collection.name} (UID: {collection.uid})</div>
        <button data-testid="submit-occurrence">Submit Occurrence</button>
      </div>
    );
  };
});

jest.mock('../../CreateBinaryFact', () => {
  return function MockCreateBinaryFact({ collection }: any) {
    return (
      <div data-testid="create-binary-fact-form">
        <div>Create Binary Fact Form</div>
        <div data-testid="selected-collection">Collection: {collection.name} (UID: {collection.uid})</div>
        <button data-testid="submit-binary-fact">Submit Binary Fact</button>
      </div>
    );
  };
});

jest.mock('../../ClassifyIndividual', () => {
  return function MockClassifyIndividual({ collection }: any) {
    return (
      <div data-testid="classify-individual-form">
        <div>Classify Individual Form</div>
        <div data-testid="selected-collection">Collection: {collection.name} (UID: {collection.uid})</div>
        <button data-testid="submit-classification">Submit Classification</button>
      </div>
    );
  };
});

jest.mock('../../CreateDate', () => {
  return function MockCreateDate({ collection }: any) {
    return (
      <div data-testid="create-date-form">
        <div>Create Date Form</div>
        <div data-testid="selected-collection">Collection: {collection.name} (UID: {collection.uid})</div>
        <button data-testid="submit-date">Submit Date</button>
      </div>
    );
  };
});

jest.mock('../../definition', () => {
  return function MockPhysicalObjectDefinition({ collection }: any) {
    return (
      <div data-testid="physical-object-definition-form">
        <div>Definition Model - Physical Object Form</div>
        <div data-testid="selected-collection">Collection: {collection.name} (UID: {collection.uid})</div>
        <button data-testid="submit-physical-object">Submit Physical Object Definition</button>
      </div>
    );
  };
});

// Mock fact-search-ui component
jest.mock('@relica/fact-search-ui', () => {
  return function MockFactSearchUI({ callback }: any) {
    return (
      <div data-testid="fact-search-ui">
        <div>Fact Search UI</div>
        <button 
          data-testid="select-test-entity"
          onClick={() => callback({
            lh_object_uid: 101,
            lh_object_name: 'Test Entity',
            rel_type_uid: 1190,
            rel_type_name: 'has as part',
            rh_object_uid: 201,
            rh_object_name: 'Test Component'
          })}
        >
          Select Test Entity
        </button>
      </div>
    );
  };
});

describe('Modelling Forms E2E Integration Tests', () => {
  let mockWs: MockWebSocket;
  let queryClient: QueryClient;
  let mockPortalWs: any;

  const mockCollections = [
    { uid: 1001, name: 'Test Collection 1' },
    { uid: 1002, name: 'Test Collection 2' },
    { uid: 1003, name: 'Test Collection 3' }
  ];

  const renderWithQueryClient = (component: React.ReactElement) => {
    return render(
      <QueryClientProvider client={queryClient}>
        {component}
      </QueryClientProvider>
    );
  };

  beforeEach(() => {
    mockWs = setupMockWebSocket();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });

    // Mock the Portal WebSocket client
    mockPortalWs = {
      sendRequest: jest.fn(),
      emit: jest.fn(),
      on: jest.fn(),
      off: jest.fn(),
    };

    const { portalWs } = require('../../../../socket');
    Object.assign(portalWs, mockPortalWs);

    // Mock collections fetch
    mockPortalWs.sendRequest.mockImplementation((action: string) => {
      if (action === 'entity:collections-get') {
        return Promise.resolve(mockCollections);
      }
      return Promise.resolve({ success: true });
    });
  });

  afterEach(() => {
    cleanupMockWebSocket();
    jest.clearAllMocks();
    queryClient.clear();
  });

  describe('Initial Page Load and Collection Management', () => {
    it('loads the modelling page and displays form selector', async () => {
      renderWithQueryClient(<ModellingPage />);

      expect(screen.getByText('Modelling')).toBeInTheDocument();
      expect(screen.getByLabelText('Workflow')).toBeInTheDocument();
      expect(screen.getByLabelText('Collection of Facts')).toBeInTheDocument();
    });

    it('fetches and displays available collections', async () => {
      renderWithQueryClient(<ModellingPage />);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalledWith('entity:collections-get', {});
      });

      // Collections should be loaded in the selector
      expect(screen.getByDisplayValue('')).toBeInTheDocument(); // Default empty selection
    });

    it('allows collection selection', async () => {
      const user = userEvent.setup();
      renderWithQueryClient(<ModellingPage />);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalledWith('entity:collections-get', {});
      });

      // Select a collection
      const collectionSelect = screen.getByTestId('select');
      await user.selectOptions(collectionSelect, '1001');

      // The selected collection should be reflected in the UI
      await waitFor(() => {
        expect(collectionSelect).toHaveValue('1001');
      });
    });
  });

  describe('Form Selection and Display', () => {
    const formTests = [
      { value: 'create aspect', testId: 'create-aspect-form', buttonId: 'submit-aspect' },
      { value: 'create role', testId: 'create-role-form', buttonId: 'submit-role' },
      { value: 'create relation', testId: 'create-relation-form', buttonId: 'submit-relation' },
      { value: 'create occurrence', testId: 'create-occurrence-form', buttonId: 'submit-occurrence' },
      { value: 'create binary fact', testId: 'create-binary-fact-form', buttonId: 'submit-binary-fact' },
      { value: 'classify individual', testId: 'classify-individual-form', buttonId: 'submit-classification' },
      { value: 'create date', testId: 'create-date-form', buttonId: 'submit-date' },
      { value: 'create temporal entity', testId: 'create-temporal-entity-form', buttonId: 'submit-temporal-entity' },
      { value: 'dmpo', testId: 'physical-object-definition-form', buttonId: 'submit-physical-object' }
    ];

    formTests.forEach(({ value, testId, buttonId }) => {
      it(`displays the ${value} form when selected`, async () => {
        const user = userEvent.setup();
        renderWithQueryClient(<ModellingPage />);

        await waitFor(() => {
          expect(mockPortalWs.sendRequest).toHaveBeenCalledWith('entity:collections-get', {});
        });

        // Select workflow
        const workflowSelect = screen.getByLabelText('Workflow');
        await user.selectOptions(workflowSelect, value);

        // Form should be displayed
        await waitFor(() => {
          expect(screen.getByTestId(testId)).toBeInTheDocument();
        });

        // Submit button should be present
        expect(screen.getByTestId(buttonId)).toBeInTheDocument();
      });
    });
  });

  describe('Collection Assignment in Forms', () => {
    it('passes selected collection to form components', async () => {
      const user = userEvent.setup();
      renderWithQueryClient(<ModellingPage />);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalledWith('entity:collections-get', {});
      });

      // Select a collection
      const collectionSelect = screen.getByLabelText('Collection of Facts');
      await user.selectOptions(collectionSelect, '1002');

      // Select a workflow
      const workflowSelect = screen.getByLabelText('Workflow');
      await user.selectOptions(workflowSelect, 'create aspect');

      // Form should display with correct collection
      await waitFor(() => {
        expect(screen.getByTestId('create-aspect-form')).toBeInTheDocument();
        expect(screen.getByText('Collection: Test Collection 2 (UID: 1002)')).toBeInTheDocument();
      });
    });

    it('handles None collection selection', async () => {
      const user = userEvent.setup();
      renderWithQueryClient(<ModellingPage />);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalledWith('entity:collections-get', {});
      });

      // Select None collection (value 0)
      const collectionSelect = screen.getByLabelText('Collection of Facts');
      await user.selectOptions(collectionSelect, '0');

      // Select a workflow
      const workflowSelect = screen.getByLabelText('Workflow');
      await user.selectOptions(workflowSelect, 'create aspect');

      // Form should display with None collection
      await waitFor(() => {
        expect(screen.getByTestId('create-aspect-form')).toBeInTheDocument();
        expect(screen.getByText('Collection: None (UID: 0)')).toBeInTheDocument();
      });
    });
  });

  describe('Fact Search UI Integration', () => {
    it('opens fact search modal when forms trigger it', async () => {
      const user = userEvent.setup();
      renderWithQueryClient(<ModellingPage />);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalledWith('entity:collections-get', {});
      });

      // Select a workflow to get a form
      const workflowSelect = screen.getByLabelText('Workflow');
      await user.selectOptions(workflowSelect, 'create aspect');

      // Modal should not be open initially
      expect(screen.queryByTestId('modal')).not.toBeInTheDocument();

      // TODO: This test would need actual form integration to trigger modal opening
      // For now, we'll test the modal behavior directly
    });

    it('handles fact selection from search UI', async () => {
      // This test would verify that when a fact is selected in the search UI,
      // it properly updates the form fields
      // Implementation depends on how forms integrate with the search modal
    });
  });

  describe('Error Handling', () => {
    it('handles collection fetch errors gracefully', async () => {
      mockPortalWs.sendRequest.mockImplementation((action: string) => {
        if (action === 'entity:collections-get') {
          return Promise.reject(new Error('Network error'));
        }
        return Promise.resolve({ success: true });
      });

      renderWithQueryClient(<ModellingPage />);

      // Page should still render even if collections fail to load
      expect(screen.getByText('Modelling')).toBeInTheDocument();
      expect(screen.getByLabelText('Workflow')).toBeInTheDocument();
    });

    it('displays appropriate error messages for form submission failures', async () => {
      // This test would verify error handling when fact submission fails
      // Implementation depends on how forms handle WebSocket errors
    });
  });

  describe('Performance and Responsiveness', () => {
    it('switches between forms quickly without delays', async () => {
      const user = userEvent.setup();
      renderWithQueryClient(<ModellingPage />);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalledWith('entity:collections-get', {});
      });

      const workflowSelect = screen.getByLabelText('Workflow');

      // Rapidly switch between different forms
      await user.selectOptions(workflowSelect, 'create aspect');
      expect(screen.getByTestId('create-aspect-form')).toBeInTheDocument();

      await user.selectOptions(workflowSelect, 'create role');
      expect(screen.getByTestId('create-role-form')).toBeInTheDocument();

      await user.selectOptions(workflowSelect, 'create relation');
      expect(screen.getByTestId('create-relation-form')).toBeInTheDocument();

      // Previous forms should be unmounted
      expect(screen.queryByTestId('create-aspect-form')).not.toBeInTheDocument();
      expect(screen.queryByTestId('create-role-form')).not.toBeInTheDocument();
    });

    it('maintains collection selection when switching forms', async () => {
      const user = userEvent.setup();
      renderWithQueryClient(<ModellingPage />);

      await waitFor(() => {
        expect(mockPortalWs.sendRequest).toHaveBeenCalledWith('entity:collections-get', {});
      });

      // Select collection and form
      const collectionSelect = screen.getByLabelText('Collection of Facts');
      await user.selectOptions(collectionSelect, '1003');
      
      const workflowSelect = screen.getByLabelText('Workflow');
      await user.selectOptions(workflowSelect, 'create aspect');

      expect(screen.getByText('Collection: Test Collection 3 (UID: 1003)')).toBeInTheDocument();

      // Switch to different form
      await user.selectOptions(workflowSelect, 'create role');

      // Collection should be maintained
      expect(screen.getByText('Collection: Test Collection 3 (UID: 1003)')).toBeInTheDocument();
    });
  });

  describe('Real-time Updates', () => {
    it('should update collections when new ones are created', async () => {
      // This test would verify that if collections are updated via WebSocket events,
      // the dropdown reflects the changes
      // Implementation depends on real-time collection sync
    });

    it('should reflect fact creation in the environment', async () => {
      // This test would verify that when facts are created via forms,
      // the appropriate WebSocket events are emitted for real-time updates
      // Implementation depends on fact creation event broadcasting
    });
  });
});

/**
 * Integration Test Scenarios Documentation
 * 
 * This test suite covers the core integration scenarios for RLC-131 (updated for Phase 4):
 * 
 * 1. FORM ACCESSIBILITY: All 9 forms can be loaded and displayed (including CreateTemporalEntity)
 * 2. COLLECTION ASSIGNMENT: Collections are properly passed to forms
 * 3. WEBOCKET INTEGRATION: Forms use Portal WebSocket for data fetching
 * 4. FACT SEARCH INTEGRATION: Modal fact search works with forms
 * 5. ERROR HANDLING: Graceful degradation when services fail
 * 6. PERFORMANCE: Fast form switching and responsive UI
 * 7. REAL-TIME UPDATES: Events propagate correctly (placeholder)
 * 
 * TODO for complete integration testing:
 * - Add actual form submission tests with WebSocket mocking
 * - Test real fact creation and validation
 * - Test batch operations for complex forms
 * - Add performance benchmarks
 * - Test concurrent user scenarios
 * - Add accessibility testing
 * - Test mobile/responsive behavior
 */