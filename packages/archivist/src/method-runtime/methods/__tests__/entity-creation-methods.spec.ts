import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLFactStep } from '../../method-runtime.types';
import { createKindMethods } from '../create-kind.method';
import { createMethod } from '../create.method';

const QUINTESSENTIAL_TYPES = [
  { name: 'Physical Object', uid: 730044 },
  { name: 'Aspect', uid: 790229 },
  { name: 'Occurrence', uid: 193671 },
  { name: 'Role', uid: 160170 },
  { name: 'Relation', uid: 2850 },
];

describe('createKind method definitions', () => {
  it('should export exactly 5 methods (one per quintessential type)', () => {
    expect(createKindMethods).toHaveLength(5);
  });

  describe.each(
    createKindMethods.map((m, i) => ({
      method: m,
      expectedType: QUINTESSENTIAL_TYPES[i],
    })),
  )('createKind on $expectedType.name ($expectedType.uid)', ({ method, expectedType }) => {
    it('should have name "createKind"', () => {
      expect(method.name).toBe('createKind');
    });

    it(`should have kindUid ${expectedType.uid}`, () => {
      expect(method.kindUid).toBe(expectedType.uid);
    });

    it('should have required name and supertypeUid params, optional description', () => {
      expect(method.params).toHaveLength(3);

      const nameParam = method.params.find((p) => p.name === 'name');
      expect(nameParam).toBeDefined();
      expect(nameParam!.type).toBe('string');
      expect(nameParam!.required).toBe(true);

      const supertypeParam = method.params.find((p) => p.name === 'supertypeUid');
      expect(supertypeParam).toBeDefined();
      expect(supertypeParam!.type).toBe('number');
      expect(supertypeParam!.required).toBe(true);

      const descParam = method.params.find((p) => p.name === 'description');
      expect(descParam).toBeDefined();
      expect(descParam!.type).toBe('string');
      expect(descParam!.required).toBe(false);
    });

    it('should have a description', () => {
      expect(method.description).toBeTruthy();
      expect(method.description).toContain(expectedType.name);
    });

    it('should parse without errors', () => {
      const parsed = parseMethodDSL(method.definition);
      expect(parsed.bindings.length).toBeGreaterThanOrEqual(2);
      expect(parsed.steps).toHaveLength(2); // fact + return
    });

    it('should produce a single fact step with rel_type 1146 (specialization)', () => {
      const parsed = parseMethodDSL(method.definition);
      const step = parsed.steps[0] as DSLFactStep;
      expect(step.type).toBe('fact');
      expect(step.relUid).toBe(1146);
    });

    it('should have a return step for the new kind', () => {
      const parsed = parseMethodDSL(method.definition);
      const returnStep = parsed.steps[parsed.steps.length - 1];
      expect(returnStep.type).toBe('return');
      expect((returnStep as any).entries).toEqual([{ key: 'newKind', ref: '$newKind' }]);
    });

    it('should include definition bracket metadata', () => {
      const parsed = parseMethodDSL(method.definition);
      const step = parsed.steps[0] as DSLFactStep;
      expect(step.metadata).toEqual({ definition: '$description' });
    });

    it('should have a new() binding for the new kind', () => {
      const parsed = parseMethodDSL(method.definition);
      const newBinding = parsed.bindings.find((b) => b.type === 'new');
      expect(newBinding).toBeDefined();
      expect(newBinding!.type === 'new' && newBinding!.name).toBe('$newKind');
    });
  });

  it('should all share the same DSL definition string', () => {
    const definitions = createKindMethods.map((m) => m.definition);
    expect(new Set(definitions).size).toBe(1);
  });
});

describe('create method definition', () => {
  it('should have name "create"', () => {
    expect(createMethod.name).toBe('create');
  });

  it('should have kindUid 730044 (Physical Object)', () => {
    expect(createMethod.kindUid).toBe(730044);
  });

  it('should have required name and kindUid params', () => {
    expect(createMethod.params).toHaveLength(2);

    const nameParam = createMethod.params.find((p) => p.name === 'name');
    expect(nameParam).toBeDefined();
    expect(nameParam!.type).toBe('string');
    expect(nameParam!.required).toBe(true);

    const kindParam = createMethod.params.find((p) => p.name === 'kindUid');
    expect(kindParam).toBeDefined();
    expect(kindParam!.type).toBe('number');
    expect(kindParam!.required).toBe(true);
  });

  it('should have a description', () => {
    expect(createMethod.description).toBeTruthy();
  });

  it('should parse without errors', () => {
    const parsed = parseMethodDSL(createMethod.definition);
    expect(parsed.bindings.length).toBeGreaterThanOrEqual(2);
    expect(parsed.steps).toHaveLength(2); // fact + return
  });

  it('should produce a single fact step with rel_type 1225 (classification)', () => {
    const parsed = parseMethodDSL(createMethod.definition);
    const step = parsed.steps[0] as DSLFactStep;
    expect(step.type).toBe('fact');
    expect(step.relUid).toBe(1225);
  });

  it('should have a return step for the new entity', () => {
    const parsed = parseMethodDSL(createMethod.definition);
    const returnStep = parsed.steps[parsed.steps.length - 1];
    expect(returnStep.type).toBe('return');
    expect((returnStep as any).entries).toEqual([{ key: 'newEntity', ref: '$newEntity' }]);
  });

  it('should have no bracket metadata', () => {
    const parsed = parseMethodDSL(createMethod.definition);
    const step = parsed.steps[0] as DSLFactStep;
    expect(step.metadata).toEqual({});
  });

  it('should have a new() binding for the new entity', () => {
    const parsed = parseMethodDSL(createMethod.definition);
    const newBinding = parsed.bindings.find((b) => b.type === 'new');
    expect(newBinding).toBeDefined();
    expect(newBinding!.type === 'new' && newBinding!.name).toBe('$newEntity');
  });
});
