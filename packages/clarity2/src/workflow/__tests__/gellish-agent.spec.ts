import {
  createRegistry,
  createEngine,
  ReflexEngine,
  WorkflowRegistry,
} from '@corpus-relica/reflex';
import { GellishWorkflowAgent } from '../agent/gellish-workflow-agent';
import { registerGellishWorkflows } from '../definitions/workflow-defs';

describe('GellishWorkflowAgent', () => {
  let registry: WorkflowRegistry;
  let agent: GellishWorkflowAgent;
  let engine: ReflexEngine;

  beforeEach(async () => {
    registry = createRegistry();
    registerGellishWorkflows(registry);
    agent = new GellishWorkflowAgent();
    engine = createEngine(registry, agent);
  });

  it('should suspend on first step (no advance requested)', async () => {
    await engine.init('new-physical-object');
    const result = await engine.step();
    expect(result.status).toBe('suspended');
  });

  it('should advance after requestAdvance() with pending inputs', async () => {
    await engine.init('new-physical-object');

    // First step: suspend
    const r1 = await engine.step();
    expect(r1.status).toBe('suspended');

    // Set inputs and request advance
    agent.setInput('New Concept', { uid: 100, value: 'TestWidget' });
    agent.setInput('Supertype Concept', { uid: 730044, value: 'Physical Object' });
    agent.requestAdvance();

    // Should advance to next node
    const r2 = await engine.step();
    expect(r2.status).toBe('advanced');
  });

  it('should clear pending inputs after advance', async () => {
    await engine.init('new-physical-object');
    await engine.step(); // suspend

    agent.setInput('New Concept', { uid: 100, value: 'TestWidget' });
    agent.requestAdvance();
    await engine.step(); // advance

    expect(agent.pendingInputs.size).toBe(0);
    expect(agent.advanceRequested).toBe(false);
  });

  it('should write inputs to blackboard on advance', async () => {
    await engine.init('new-physical-object');
    await engine.step(); // suspend

    agent.setInput('New Concept', { uid: 100, value: 'TestWidget' });
    agent.setInput('Supertype Concept', { uid: 730044, value: 'Physical Object' });
    agent.requestAdvance();
    await engine.step(); // advance

    const bb = engine.blackboard();
    const newConcept = bb.get('New Concept') as { uid: number; value: string };
    expect(newConcept.uid).toBe(100);
    expect(newConcept.value).toBe('TestWidget');
  });

  it('should complete at terminal node', async () => {
    await engine.init('new-qualitative-aspect');
    await engine.step(); // suspend at first step

    agent.setInput('qualitative aspect', { uid: 200, value: 'Red' });
    agent.requestAdvance();
    await engine.step(); // advance to DONE

    // Step at DONE should complete
    const result = await engine.step();
    expect(result.status).toBe('completed');
  });

  it('should complete a full linear run of new-physical-object', async () => {
    await engine.init('new-physical-object');

    // 6 steps: suspend → set inputs → advance for each
    for (let i = 0; i < 6; i++) {
      const suspended = await engine.step();
      expect(suspended.status).toBe('suspended');

      // Set minimal inputs for this step
      agent.setInput(`field-${i}`, { uid: i + 1, value: `value-${i}` });
      agent.requestAdvance();

      const advanced = await engine.step();
      expect(advanced.status).toBe('advanced');
    }

    // Now at DONE terminal
    const result = await engine.step();
    expect(result.status).toBe('completed');
  });

  it('should allow advancing with no inputs (optional step skip)', async () => {
    await engine.init('new-physical-object');
    await engine.step(); // suspend at step 1

    // Advance with required first step inputs
    agent.setInput('New Concept', { uid: 100, value: 'TestWidget' });
    agent.requestAdvance();
    await engine.step(); // advance to step 2

    // Step 2 (synonyms) — skip it with no inputs
    await engine.step(); // suspend
    agent.requestAdvance(); // no inputs set
    const result = await engine.step();
    expect(result.status).toBe('advanced');
  });
});
