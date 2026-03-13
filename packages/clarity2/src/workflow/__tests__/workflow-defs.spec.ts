import { WorkflowRegistry } from '@corpus-relica/reflex';
import {
  registerGellishWorkflows,
  newPhysicalObjectWorkflow,
  newQualitativeAspectWorkflow,
  newConceptualAspectWorkflow,
} from '../definitions/workflow-defs';

describe('Workflow Definitions', () => {
  let registry: WorkflowRegistry;

  beforeEach(() => {
    registry = new WorkflowRegistry();
  });

  it('should register all workflows without validation errors', () => {
    expect(() => registerGellishWorkflows(registry)).not.toThrow();
  });

  it('should register 3 workflows', () => {
    registerGellishWorkflows(registry);
    expect(registry.list()).toHaveLength(4);
    expect(registry.list()).toContain('new-physical-object');
    expect(registry.list()).toContain('new-qualitative-aspect');
    expect(registry.list()).toContain('new-conceptual-aspect');
  });

  describe('new-physical-object', () => {
    it('should have 7 nodes (6 steps + DONE)', () => {
      expect(Object.keys(newPhysicalObjectWorkflow.nodes)).toHaveLength(7);
    });

    it('should have 6 edges', () => {
      expect(newPhysicalObjectWorkflow.edges).toHaveLength(6);
    });

    it('should have a valid entry node', () => {
      expect(newPhysicalObjectWorkflow.entry).toBe(
        'define-supertype-physical-object',
      );
      expect(
        newPhysicalObjectWorkflow.nodes[newPhysicalObjectWorkflow.entry],
      ).toBeDefined();
    });

    it('should have DONE as terminal node', () => {
      expect(newPhysicalObjectWorkflow.nodes['DONE']).toBeDefined();
      const doneHasOutgoing = newPhysicalObjectWorkflow.edges.some(
        (e) => e.from === 'DONE',
      );
      expect(doneHasOutgoing).toBe(false);
    });
  });

  describe('new-qualitative-aspect', () => {
    it('should have 2 nodes (1 step + DONE)', () => {
      expect(Object.keys(newQualitativeAspectWorkflow.nodes)).toHaveLength(2);
    });

    it('should have 1 edge', () => {
      expect(newQualitativeAspectWorkflow.edges).toHaveLength(1);
    });

    it('should have a valid entry node', () => {
      expect(newQualitativeAspectWorkflow.entry).toBe(
        'define-qualitative-aspect',
      );
      expect(
        newQualitativeAspectWorkflow.nodes[
          newQualitativeAspectWorkflow.entry
        ],
      ).toBeDefined();
    });
  });

  describe('new-conceptual-aspect', () => {
    it('should have 2 nodes (1 step + DONE)', () => {
      expect(Object.keys(newConceptualAspectWorkflow.nodes)).toHaveLength(2);
    });

    it('should have 1 edge', () => {
      expect(newConceptualAspectWorkflow.edges).toHaveLength(1);
    });

    it('should have a valid entry node', () => {
      expect(newConceptualAspectWorkflow.entry).toBe(
        'define-conceptual-aspect',
      );
      expect(
        newConceptualAspectWorkflow.nodes[
          newConceptualAspectWorkflow.entry
        ],
      ).toBeDefined();
    });
  });
});
