import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLForEachStep, DSLGuardStep } from '../../method-runtime.types';
import { createEventMethod } from '../create-event.method';

const OCCURRENCE_UID = 193671;

describe('createEvent method definition', () => {
  it('should have the correct name', () => {
    expect(createEventMethod.name).toBe('createEvent');
  });

  it('should have the correct kindUid', () => {
    expect(createEventMethod.kindUid).toBe(OCCURRENCE_UID);
  });

  it('should have 5 params: name, kindUid, participants, startTime, endTime', () => {
    expect(createEventMethod.params).toHaveLength(5);

    const nameParam = createEventMethod.params.find(p => p.name === 'name');
    expect(nameParam).toBeDefined();
    expect(nameParam!.type).toBe('string');
    expect(nameParam!.required).toBe(true);

    const kindUidParam = createEventMethod.params.find(p => p.name === 'kindUid');
    expect(kindUidParam).toBeDefined();
    expect(kindUidParam!.type).toBe('number');
    expect(kindUidParam!.required).toBe(true);

    const participantsParam = createEventMethod.params.find(p => p.name === 'participants');
    expect(participantsParam).toBeDefined();
    expect(participantsParam!.required).toBe(false);

    const startTimeParam = createEventMethod.params.find(p => p.name === 'startTime');
    expect(startTimeParam).toBeDefined();
    expect(startTimeParam!.required).toBe(false);

    const endTimeParam = createEventMethod.params.find(p => p.name === 'endTime');
    expect(endTimeParam).toBeDefined();
    expect(endTimeParam!.required).toBe(false);
  });

  it('should have a description', () => {
    expect(createEventMethod.description).toBeTruthy();
  });

  describe('DSL parsing', () => {
    let dsl: ReturnType<typeof parseMethodDSL>;

    beforeAll(() => {
      dsl = parseMethodDSL(createEventMethod.definition);
    });

    it('should have 4 ref bindings (1 param-based + 3 numeric literal) and 6 new-entity bindings', () => {
      const refBindings = dsl.bindings.filter(b => b.type === 'ref');
      // $kind (param), $periodInTime (2064), $pointInTime (550023), $timeUnit (1000000023)
      expect(refBindings).toHaveLength(4);

      const newBindings = dsl.bindings.filter(b => b.type === 'new');
      // $event, $period, $startPoint, $startValue, $endPoint, $endValue
      expect(newBindings).toHaveLength(6);
    });

    it('should create $event via new()', () => {
      const eventBinding = dsl.bindings.find(b => b.type === 'new' && b.name === '$event');
      expect(eventBinding).toBeDefined();
    });

    it('should have classification fact as first step', () => {
      expect(dsl.steps[0].type).toBe('fact');
      const factStep = dsl.steps[0] as any;
      expect(factStep.lhRef).toBe('$event');
      expect(factStep.relUid).toBe(1225);
      expect(factStep.rhRef).toBe('$kind');
    });

    it('should have for_each for participants as second step', () => {
      const forEachStep = dsl.steps[1] as DSLForEachStep;
      expect(forEachStep.type).toBe('for_each');
      expect(forEachStep.loopVars).toEqual(['$p']);
      expect(forEachStep.collections).toEqual(['$participants']);
      expect(forEachStep.body).toHaveLength(1);
      expect(forEachStep.body[0].type).toBe('fact');
      const bodyFact = forEachStep.body[0] as any;
      expect(bodyFact.lhRef).toBe('$event');
      expect(bodyFact.relUid).toBe(5644);
      expect(bodyFact.rhRef).toBe('$p');
    });

    it('should have guard: $startTime exists as third step', () => {
      const guardStep = dsl.steps[2] as DSLGuardStep;
      expect(guardStep.type).toBe('guard');
      expect(guardStep.condition.kind).toBe('exists');
      expect(guardStep.condition.ref).toBe('$startTime');
    });

    it('should have 10 period-chain fact steps after the guard (plus return)', () => {
      // Steps 3-12: period chain facts, step 13: return
      const afterGuard = dsl.steps.slice(3);
      expect(afterGuard).toHaveLength(11); // 10 facts + 1 return
      const periodSteps = afterGuard.filter(s => s.type === 'fact');
      expect(periodSteps).toHaveLength(10);
    });

    it('should classify period as period in time (2064)', () => {
      const step = dsl.steps[3] as any;
      expect(step.lhRef).toBe('$period');
      expect(step.relUid).toBe(1225);
    });

    it('should link event to period via 4872 (occurrence during period) as penultimate step', () => {
      // Last step is return, second-to-last is the 4872 fact
      const factSteps = dsl.steps.filter((s: any) => s.type === 'fact');
      const lastFactStep = factSteps[factSteps.length - 1] as any;
      expect(lastFactStep.lhRef).toBe('$event');
      expect(lastFactStep.relUid).toBe(4872);
      expect(lastFactStep.rhRef).toBe('$period');
    });

    it('should have a return step for $event as the final step', () => {
      const lastStep = dsl.steps[dsl.steps.length - 1] as any;
      expect(lastStep.type).toBe('return');
      expect(lastStep.refs).toEqual(['$event']);
    });

    it('should link period to start point via 1384', () => {
      const step1384 = dsl.steps.find((s: any) => s.relUid === 1384) as any;
      expect(step1384).toBeDefined();
      expect(step1384.lhRef).toBe('$period');
      expect(step1384.rhRef).toBe('$startPoint');
    });

    it('should link period to end point via 1281', () => {
      const step1281 = dsl.steps.find((s: any) => s.relUid === 1281) as any;
      expect(step1281).toBeDefined();
      expect(step1281.lhRef).toBe('$period');
      expect(step1281.rhRef).toBe('$endPoint');
    });

    it('should create timestamp qualifications via 1726 (time in ms)', () => {
      const steps1726 = dsl.steps.filter((s: any) => s.relUid === 1726);
      expect(steps1726).toHaveLength(2); // start + end value
    });

    it('should create scale-value links via 5025', () => {
      const steps5025 = dsl.steps.filter((s: any) => s.relUid === 5025);
      expect(steps5025).toHaveLength(2); // startPoint->startValue, endPoint->endValue
    });
  });
});
