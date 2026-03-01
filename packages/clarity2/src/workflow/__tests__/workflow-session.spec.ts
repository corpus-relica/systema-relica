import { WorkflowRegistryProvider } from '../services/workflow-registry.provider';
import { WorkflowSessionService } from '../services/workflow-session.service';
import { WorkflowStateMapper } from '../services/workflow-state-mapper';
import { WorkflowStatus } from '../types/workflow.types';

describe('WorkflowSessionService', () => {
  let service: WorkflowSessionService;

  beforeEach(() => {
    const registryProvider = new WorkflowRegistryProvider();
    registryProvider.onModuleInit();
    const stateMapper = new WorkflowStateMapper();
    service = new WorkflowSessionService(registryProvider, stateMapper);
  });

  it('should list available workflows', () => {
    const workflows = service.listWorkflows();
    expect(Object.keys(workflows)).toHaveLength(3);
    expect(workflows['new-physical-object']).toBeDefined();
    expect(workflows['new-qualitative-aspect']).toBeDefined();
    expect(workflows['new-conceptual-aspect']).toBeDefined();
  });

  it('should return empty state before init', () => {
    const state = service.getState();
    expect(state.workflow.id).toBe('');
    expect(state.workflow.status).toBe(WorkflowStatus.NOT_STARTED);
    expect(state.isComplete).toBe(false);
  });

  it('should init workflow and return first step', async () => {
    const state = await service.initWorkflow('new-physical-object');

    expect(state.workflow.id).toBe('new-physical-object');
    expect(state.workflow.status).toBe(WorkflowStatus.IN_PROGRESS);
    expect(state.workflow.currentStep).not.toBeNull();
    expect(state.workflow.currentStep!.id).toBe(
      'define-supertype-physical-object',
    );
    expect(state.workflow.isFinalStep).toBe(false);
    expect(state.isComplete).toBe(false);
  });

  it('should initialize context with temp UIDs for all fields', async () => {
    const state = await service.initWorkflow('new-physical-object');

    expect(state.context['New Concept']).toBeDefined();
    expect(state.context['New Concept'].uid).toBeGreaterThan(0);
    expect(state.context['New Concept'].value).toBe('');
    expect(state.context['Supertype Concept']).toBeDefined();
  });

  it('should update context on setValue', async () => {
    await service.initWorkflow('new-physical-object');
    const state = service.setValue('New Concept', 'TestWidget');

    expect(state.context['New Concept'].value).toBe('TestWidget');
  });

  it('should update context on setKGValue with real UID', async () => {
    await service.initWorkflow('new-physical-object');
    const state = service.setKGValue('Supertype Concept', 730044, 'Physical Object');

    expect(state.context['Supertype Concept'].uid).toBe(730044);
    expect(state.context['Supertype Concept'].value).toBe('Physical Object');
  });

  it('should advance to next step on increment', async () => {
    await service.initWorkflow('new-physical-object');
    service.setValue('New Concept', 'TestWidget');
    service.setKGValue('Supertype Concept', 730044, 'Physical Object');

    const state = await service.incrementStep('new-physical-object');

    expect(state.workflow.currentStep).not.toBeNull();
    expect(state.workflow.currentStep!.id).toBe(
      'define-synonyms-codes-and-abbreviations',
    );
  });

  it('should complete a full session lifecycle', async () => {
    await service.initWorkflow('new-physical-object');

    // Step 1: fill required fields
    service.setValue('New Concept', 'TestWidget');
    service.setKGValue('Supertype Concept', 730044, 'Physical Object');
    await service.incrementStep('new-physical-object');

    // Steps 2-6: skip optional fields
    for (let i = 0; i < 5; i++) {
      await service.incrementStep('new-physical-object');
    }

    // Validate
    const pendingState = service.validate();
    expect(pendingState.workflow.status).toBe(WorkflowStatus.PENDING);

    // Finalize
    const { state: finalState, facts } = service.finalize();
    expect(finalState.workflow.status).toBe(WorkflowStatus.COMPLETED);
    expect(finalState.isComplete).toBe(true);
    expect(facts).toBeDefined();
  });

  it('should preserve context on decrement', async () => {
    await service.initWorkflow('new-physical-object');

    // Step 1: fill fields
    service.setValue('New Concept', 'TestWidget');
    service.setKGValue('Supertype Concept', 730044, 'Physical Object');
    await service.incrementStep('new-physical-object');

    // Step 2: fill synonym
    service.setValue('Syn', 'Widget');
    await service.incrementStep('new-physical-object');

    // Go back to step 2
    const state = await service.decrementStep('new-physical-object');

    // Context should still have all values
    expect(state.context['New Concept'].value).toBe('TestWidget');
    expect(state.context['Supertype Concept'].uid).toBe(730044);
    expect(state.context['Syn'].value).toBe('Widget');

    // Should be back at step 2
    expect(state.workflow.currentStep!.id).toBe(
      'define-synonyms-codes-and-abbreviations',
    );
  });

  it('should generate facts at finalize', async () => {
    await service.initWorkflow('new-physical-object');

    service.setValue('New Concept', 'TestWidget');
    service.setKGValue('Supertype Concept', 730044, 'Physical Object');

    // Advance through all 6 steps
    for (let i = 0; i < 6; i++) {
      await service.incrementStep('new-physical-object');
    }

    service.validate();
    const { facts } = service.finalize();

    // Should have at least the required specialization fact
    expect(facts.length).toBeGreaterThan(0);
    const specFact = facts.find((f) => f.rel_type_uid === 1146);
    expect(specFact).toBeDefined();
    expect(specFact!.lh_object_name).toBe('TestWidget');
    expect(specFact!.rh_object_name).toBe('Physical Object');
  });

  it('should throw on branch (deferred)', async () => {
    await service.initWorkflow('new-physical-object');
    expect(() => service.branch('field', 'wf')).toThrow('not yet implemented');
  });

  it('should throw on pop (deferred)', async () => {
    await service.initWorkflow('new-physical-object');
    expect(() => service.pop()).toThrow('not yet implemented');
  });
});
