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
    service = new WorkflowSessionService(
      registryProvider,
      stateMapper,
      undefined as any, // archivistService not needed for unit tests
    );
  });

  it('should list available workflows', () => {
    const workflows = service.listWorkflows();
    expect(Object.keys(workflows)).toHaveLength(4);
    expect(workflows['new-physical-object']).toBeDefined();
    expect(workflows['new-qualitative-aspect']).toBeDefined();
    expect(workflows['new-conceptual-aspect']).toBeDefined();
    expect(workflows['specify-defining-intrinsic-aspect']).toBeDefined();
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

  it('should initialize context with temp UIDs for workflow fields only', async () => {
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
    const state = service.setKGValue(
      'Supertype Concept',
      730044,
      'Physical Object',
    );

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

    // Finalize — facts exist but archivistService is undefined in tests,
    // so persist will fail. Verify the error is handled gracefully.
    const result = await service.finalize();
    expect(result.facts).toBeDefined();
    // Persist fails → stays in PENDING, persisted: false
    expect(result.persisted).toBe(false);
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
    // finalize will try archivistService.createFactBatch which is undefined,
    // but we can still test fact generation via getState
    const state = service.getState();
    const facts = state.facts;

    expect(facts.length).toBeGreaterThan(0);
    const specFact = facts.find((f) => f.rel_type_uid === 1146);
    expect(specFact).toBeDefined();
    expect(specFact!.lh_object_name).toBe('TestWidget');
    expect(specFact!.rh_object_name).toBe('Physical Object');
  });

  // ---------------------------------------------------------------------------
  // Branch / Pop tests
  // ---------------------------------------------------------------------------

  it('should branch into sub-workflow', async () => {
    await service.initWorkflow('new-physical-object');

    // Advance to step 3 (specify-distinguishing-qualitative-aspects)
    // which has a workflow source for "qualitative aspect"
    service.setValue('New Concept', 'TestWidget');
    service.setKGValue('Supertype Concept', 730044, 'Physical Object');
    await service.incrementStep('new-physical-object'); // → step 2
    await service.incrementStep('new-physical-object'); // → step 3

    // Branch into new-qualitative-aspect
    const state = await service.branch(
      'qualitative aspect',
      'new-qualitative-aspect',
    );

    // Should now be in sub-workflow
    expect(state.workflow.id).toBe('new-qualitative-aspect');
    expect(state.workflow.currentStep).not.toBeNull();
    expect(state.workflow.currentStep!.id).toBe('define-qualitative-aspect');

    // Stack should have both workflows
    expect(state.stack).toHaveLength(2);
    expect(state.stack[0]).toBe('new-physical-object');
    expect(state.stack[1]).toBe('new-qualitative-aspect');
  });

  it('should pop sub-workflow and return value to parent', async () => {
    await service.initWorkflow('new-physical-object');

    // Advance to step 3
    service.setValue('New Concept', 'TestWidget');
    service.setKGValue('Supertype Concept', 730044, 'Physical Object');
    await service.incrementStep('new-physical-object');
    await service.incrementStep('new-physical-object');

    // Branch
    await service.branch('qualitative aspect', 'new-qualitative-aspect');

    // Fill sub-workflow fields
    service.setValue('qualitative aspect', 'red');
    service.setKGValue('Conceptual Aspect', 790229, 'aspect');

    // Advance sub-workflow to terminal
    await service.incrementStep('new-qualitative-aspect');

    // Validate sub-workflow
    service.validate();

    // Pop back to parent
    const state = await service.pop();

    // Should be back in parent workflow
    expect(state.workflow.id).toBe('new-physical-object');
    expect(state.stack).toHaveLength(1);
    expect(state.stack[0]).toBe('new-physical-object');

    // Parent's "qualitative aspect" field should have sub-workflow's value
    expect(state.context['qualitative aspect']).toBeDefined();
    expect(state.context['qualitative aspect'].value).toBe('red');
  });

  it('should accumulate facts from sub-workflow on pop', async () => {
    await service.initWorkflow('new-physical-object');

    service.setValue('New Concept', 'TestWidget');
    service.setKGValue('Supertype Concept', 730044, 'Physical Object');
    await service.incrementStep('new-physical-object');
    await service.incrementStep('new-physical-object');

    // Branch into sub-workflow
    await service.branch('qualitative aspect', 'new-qualitative-aspect');

    // Fill sub-workflow to generate a fact
    service.setValue('qualitative aspect', 'red');
    service.setKGValue('Conceptual Aspect', 790229, 'aspect');
    await service.incrementStep('new-qualitative-aspect');

    // Check sub-workflow has facts before pop
    const subState = service.getState();
    expect(subState.facts.length).toBeGreaterThan(0);

    service.validate();
    const parentState = await service.pop();

    // Parent state should include sub-workflow facts
    expect(parentState.facts.length).toBeGreaterThan(0);
  });

  it('should not finalize with active sub-workflow', async () => {
    await service.initWorkflow('new-physical-object');

    service.setValue('New Concept', 'TestWidget');
    service.setKGValue('Supertype Concept', 730044, 'Physical Object');
    await service.incrementStep('new-physical-object');
    await service.incrementStep('new-physical-object');

    // Branch without popping
    await service.branch('qualitative aspect', 'new-qualitative-aspect');

    // Try to finalize — should throw
    await expect(service.finalize()).rejects.toThrow(
      'pop all sub-workflows first',
    );
  });

  it('should throw on pop with empty stack', async () => {
    await service.initWorkflow('new-physical-object');
    await expect(service.pop()).rejects.toThrow('stack is empty');
  });

  it('should seed sub-workflow context from parent', async () => {
    await service.initWorkflow('new-physical-object');

    service.setValue('New Concept', 'TestWidget');
    service.setKGValue('Supertype Concept', 730044, 'Physical Object');
    await service.incrementStep('new-physical-object');
    await service.incrementStep('new-physical-object');

    // Branch — sub-workflow should inherit overlapping parent context
    const state = await service.branch(
      'qualitative aspect',
      'new-qualitative-aspect',
    );

    // "qualitative aspect" is a field in both parent and sub-workflow context
    // but has no value in parent, so it should stay empty in sub-workflow
    expect(state.context['qualitative aspect'].value).toBe('');
  });
});
