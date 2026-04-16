import { parseMethodDSL } from '../method-dsl-parser';
import {
  DSLCallStep,
  DSLFactStep,
  DSLForEachStep,
  DSLGuardStep,
  DSLIfStep,
  DSLQueryBinding,
} from '../../method-runtime.types';

describe('parseMethodDSL', () => {
  describe('let bindings', () => {
    it('should parse a ref binding ($uid.$name)', () => {
      const result = parseMethodDSL(`
        let $entityRef = $entityUid.$entityName
        $entityRef > 1225 > $entityRef
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0];
      expect(binding.type).toBe('ref');
      if (binding.type === 'ref') {
        expect(binding.name).toBe('$entityRef');
        expect(binding.uidVar).toBe('$entityUid');
        expect(binding.nameVar).toBe('$entityName');
      }
    });

    it('should parse a new() binding', () => {
      const result = parseMethodDSL(`
        let $aspect = new($entityName-$kindName)
        $aspect > 1225 > $aspect
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0];
      expect(binding.type).toBe('new');
      if (binding.type === 'new') {
        expect(binding.name).toBe('$aspect');
        expect(binding.nameExpr).toBe('$entityName-$kindName');
        expect(binding.tempUid).toBe(1);
      }
    });

    it('should increment temp UIDs for multiple new() bindings', () => {
      const result = parseMethodDSL(`
        let $aspect = new($name1)
        let $value = new($name2)
        $aspect > 1225 > $value
      `);

      expect(result.bindings).toHaveLength(2);
      expect(
        result.bindings[0].type === 'new' && result.bindings[0].tempUid,
      ).toBe(1);
      expect(
        result.bindings[1].type === 'new' && result.bindings[1].tempUid,
      ).toBe(2);
    });

    it('should not increment temp UIDs for ref bindings', () => {
      const result = parseMethodDSL(`
        let $ref1 = $uid1.$name1
        let $newOne = new($name)
        let $ref2 = $uid2.$name2
        let $newTwo = new($name)
        $ref1 > 1225 > $ref2
      `);

      const newBindings = result.bindings.filter((b) => b.type === 'new');
      expect(newBindings[0].type === 'new' && newBindings[0].tempUid).toBe(1);
      expect(newBindings[1].type === 'new' && newBindings[1].tempUid).toBe(2);
    });

    it('should parse a str() binding with multi-var name expression (#699)', () => {
      const result = parseMethodDSL(`
        let $periodName = str($entityName - period in time)
        $periodName > 1225 > $periodName
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0];
      expect(binding.type).toBe('str');
      if (binding.type === 'str') {
        expect(binding.name).toBe('$periodName');
        expect(binding.nameExpr).toBe('$entityName - period in time');
      }
    });

    it('should parse a str() binding with a single var (#699)', () => {
      const result = parseMethodDSL(`
        let $copy = str($entityName)
        $copy > 1225 > $copy
      `);

      const binding = result.bindings[0];
      expect(binding.type).toBe('str');
      if (binding.type === 'str') {
        expect(binding.nameExpr).toBe('$entityName');
      }
    });

    it('should parse a str() binding with literal-only expression (#699)', () => {
      const result = parseMethodDSL(`
        let $literal = str(hello world)
        $literal > 1225 > $literal
      `);

      const binding = result.bindings[0];
      expect(binding.type).toBe('str');
      if (binding.type === 'str') {
        expect(binding.nameExpr).toBe('hello world');
      }
    });

    it('should not increment temp UIDs for str() bindings (#699)', () => {
      const result = parseMethodDSL(`
        let $first = new($name)
        let $middle = str($name - tag)
        let $last = new($name)
        $first > 1225 > $last
      `);

      const newBindings = result.bindings.filter((b) => b.type === 'new');
      expect(newBindings).toHaveLength(2);
      expect(newBindings[0].type === 'new' && newBindings[0].tempUid).toBe(1);
      // If str() incorrectly incremented tempUid, this would be 3
      expect(newBindings[1].type === 'new' && newBindings[1].tempUid).toBe(2);

      const strBindings = result.bindings.filter((b) => b.type === 'str');
      expect(strBindings).toHaveLength(1);
    });
  });

  describe('fact steps', () => {
    it('should parse a basic fact step with type "fact"', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        $lh > 1225 > $lh
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: 'fact',
        lhRef: '$lh',
        relUid: 1225,
        rhRef: '$lh',
        metadata: {},
      });
    });

    it('should parse bracket metadata', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        $lh > 5025 > $rh [uom=$uomRef]
      `);

      const step = result.steps[0];
      expect(step.type).toBe('fact');
      if (step.type === 'fact') {
        expect(step.metadata).toEqual({ uom: '$uomRef' });
      }
    });

    it('should parse multiple bracket metadata keys', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        $lh > 5025 > $rh [uom=$uomRef, lhRole=$roleRef]
      `);

      const step = result.steps[0];
      expect(step.type).toBe('fact');
      if (step.type === 'fact') {
        expect(step.metadata).toEqual({
          uom: '$uomRef',
          lhRole: '$roleRef',
        });
      }
    });
  });

  describe('full method definitions', () => {
    it('should parse addQualifiedAspect definition', () => {
      const result = parseMethodDSL(`
        let $aspect = new($entityName-$aspectKindName)
        let $entityRef = $entityUid.$entityName
        let $aspectKindRef = $aspectKindUid.$aspectKindName
        let $qualificationRef = $qualificationUid.$qualificationName
        $aspect > 1225 > $aspectKindRef
        $aspect > 5020 > $qualificationRef
        $entityRef > 1727 > $aspect
      `);

      expect(result.bindings).toHaveLength(4);
      expect(result.steps).toHaveLength(3);
      expect(result.steps.every((s) => s.type === 'fact')).toBe(true);
      const factSteps = result.steps.filter(
        (s): s is DSLFactStep => s.type === 'fact',
      );
      expect(factSteps[0].relUid).toBe(1225);
      expect(factSteps[1].relUid).toBe(5020);
      expect(factSteps[2].relUid).toBe(1727);
    });

    it('should parse addQuantitativeAspect definition', () => {
      const result = parseMethodDSL(`
        let $aspect = new($entityName-$aspectKindName)
        let $value = new($valueStr)
        let $entityRef = $entityUid.$entityName
        let $aspectKindRef = $aspectKindUid.$aspectKindName
        let $scalarKindRef = $scalarKind.$scalarKindName
        let $uomRef = $unit.$unitName
        $aspect > 1225 > $aspectKindRef
        $value > 1726 > $scalarKindRef
        $aspect > 5025 > $value [uom=$uomRef]
        $entityRef > 1727 > $aspect
      `);

      expect(result.bindings).toHaveLength(6);
      expect(result.steps).toHaveLength(4);
      const factSteps = result.steps.filter(
        (s): s is DSLFactStep => s.type === 'fact',
      );
      expect(factSteps[2].metadata).toEqual({ uom: '$uomRef' });
    });
  });

  describe('deprecate steps', () => {
    it('should parse a deprecate step', () => {
      const result = parseMethodDSL(`
        deprecate: $factUid
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: 'deprecate',
        factRef: '$factUid',
      });
    });

    it('should parse multiple deprecate steps', () => {
      const result = parseMethodDSL(`
        deprecate: $fact1
        deprecate: $fact2
      `);

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0]).toEqual({ type: 'deprecate', factRef: '$fact1' });
      expect(result.steps[1]).toEqual({ type: 'deprecate', factRef: '$fact2' });
    });

    it('should parse mixed fact and deprecate steps in definition order', () => {
      const result = parseMethodDSL(`
        let $ref = $uid.$name
        $ref > 1225 > $ref
        deprecate: $oldFact
        $ref > 1727 > $ref
      `);

      expect(result.steps).toHaveLength(3);
      expect(result.steps[0].type).toBe('fact');
      expect(result.steps[1].type).toBe('deprecate');
      expect(result.steps[2].type).toBe('fact');
    });

    it('should preserve definition order: fact, deprecate, fact', () => {
      const result = parseMethodDSL(`
        let $ref = $uid.$name
        $ref > 1225 > $ref
        deprecate: $oldFact
        $ref > 5020 > $ref
      `);

      expect(result.steps).toHaveLength(3);
      // Verify exact order and types
      const step0 = result.steps[0];
      expect(step0.type).toBe('fact');
      if (step0.type === 'fact') expect(step0.relUid).toBe(1225);

      expect(result.steps[1]).toEqual({
        type: 'deprecate',
        factRef: '$oldFact',
      });

      const step2 = result.steps[2];
      expect(step2.type).toBe('fact');
      if (step2.type === 'fact') expect(step2.relUid).toBe(5020);
    });

    it('should parse deprecate-only method (no fact steps)', () => {
      const result = parseMethodDSL(`
        deprecate: $factUid
      `);

      expect(result.bindings).toHaveLength(0);
      expect(result.steps).toHaveLength(1);
      expect(result.steps[0].type).toBe('deprecate');
    });

    it('should throw on deprecate without $ref', () => {
      expect(() => parseMethodDSL('deprecate:')).toThrow(
        'requires a $reference',
      );
    });

    it('should throw on deprecate with non-$ref', () => {
      expect(() => parseMethodDSL('deprecate: 12345')).toThrow(
        'must start with $',
      );
    });
  });

  describe('delete steps', () => {
    it('should parse a delete step', () => {
      const result = parseMethodDSL(`
        delete: $entityUid
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: 'delete',
        entityRef: '$entityUid',
      });
    });

    it('should parse multiple delete steps', () => {
      const result = parseMethodDSL(`
        delete: $entity1
        delete: $entity2
      `);

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0]).toEqual({
        type: 'delete',
        entityRef: '$entity1',
      });
      expect(result.steps[1]).toEqual({
        type: 'delete',
        entityRef: '$entity2',
      });
    });

    it('should parse mixed fact, deprecate, and delete steps in definition order', () => {
      const result = parseMethodDSL(`
        let $ref = $uid.$name
        $ref > 1225 > $ref
        deprecate: $oldFact
        delete: $obsoleteEntity
        $ref > 1727 > $ref
      `);

      expect(result.steps).toHaveLength(4);
      expect(result.steps[0].type).toBe('fact');
      expect(result.steps[1].type).toBe('deprecate');
      expect(result.steps[2].type).toBe('delete');
      expect(result.steps[3].type).toBe('fact');
    });

    it('should parse delete-only method (no other steps)', () => {
      const result = parseMethodDSL(`
        delete: $entityUid
      `);

      expect(result.bindings).toHaveLength(0);
      expect(result.steps).toHaveLength(1);
      expect(result.steps[0].type).toBe('delete');
    });

    it('should throw on delete without $ref', () => {
      expect(() => parseMethodDSL('delete:')).toThrow('requires a $reference');
    });

    it('should throw on delete with non-$ref', () => {
      expect(() => parseMethodDSL('delete: 12345')).toThrow(
        'must start with $',
      );
    });
  });

  describe('error handling', () => {
    it('should throw on empty definition (no steps)', () => {
      expect(() => parseMethodDSL('let $x = $y.$z')).toThrow(
        'at least one step',
      );
    });

    it('should throw on invalid let expression', () => {
      expect(() => parseMethodDSL('let $x = invalid\n$x > 1 > $x')).toThrow(
        'Invalid let expression',
      );
    });

    it('should throw on missing = in let', () => {
      expect(() => parseMethodDSL('let $x $y.$z\n$x > 1 > $x')).toThrow(
        'missing =',
      );
    });

    it('should throw on non-numeric relation UID', () => {
      expect(() => parseMethodDSL('let $x = $y.$z\n$x > abc > $x')).toThrow(
        'numeric UID',
      );
    });

    it('should throw on fact step without 3 parts', () => {
      expect(() => parseMethodDSL('let $x = $y.$z\n$x > 1225')).toThrow(
        'exactly 3 parts',
      );
    });

    it('should skip comment lines', () => {
      const result = parseMethodDSL(`
        # This is a comment
        let $ref = $uid.$name
        # Another comment
        $ref > 1225 > $ref
      `);

      expect(result.bindings).toHaveLength(1);
      expect(result.steps).toHaveLength(1);
    });
  });

  describe('query bindings', () => {
    it('should parse a query binding with wildcard on rh', () => {
      const result = parseMethodDSL(`
        let $connections = query: $entity > 1487 > *
        deprecate: $connections
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe('query');
      expect(binding.name).toBe('$connections');
      expect(binding.pattern.lh).toBe('$entity');
      expect(binding.pattern.relUid).toBe(1487);
      expect(binding.pattern.rh).toBe('*');
    });

    it('should parse a query binding with wildcard on lh', () => {
      const result = parseMethodDSL(`
        let $classifiedEntities = query: * > 1225 > $kind
        deprecate: $classifiedEntities
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe('query');
      expect(binding.name).toBe('$classifiedEntities');
      expect(binding.pattern.lh).toBe('*');
      expect(binding.pattern.relUid).toBe(1225);
      expect(binding.pattern.rh).toBe('$kind');
    });

    it('should parse query binding mixed with ref bindings and fact steps', () => {
      const result = parseMethodDSL(`
        let $entityRef = $entityUid.$entityName
        let $parts = query: $entityRef > 1260 > *
        $entityRef > 1225 > $entityRef
      `);

      expect(result.bindings).toHaveLength(2);
      expect(result.bindings[0].type).toBe('ref');
      expect(result.bindings[1].type).toBe('query');
      expect(result.steps).toHaveLength(1);
    });

    it('should error when both sides are wildcards', () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: * > 1225 > *
          deprecate: $x
        `),
      ).toThrow('wildcards on both sides');
    });

    it('should parse query when both sides are refs', () => {
      const result = parseMethodDSL(`
        let $x = query: $a > 1225 > $b
        deprecate: $dummyFact
      `);

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe('query');
      expect(binding.pattern).toEqual({ lh: '$a', relUid: 1225, rh: '$b' });
    });

    it('should error when rel_type is not numeric', () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: $a > foo > *
          deprecate: $x
        `),
      ).toThrow('numeric UID');
    });

    it('should error when non-wildcard lh side is not a $ref', () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: 12345 > 1225 > *
          deprecate: $x
        `),
      ).toThrow('$reference');
    });

    it('should error when non-wildcard rh side is not a $ref', () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: * > 1225 > 12345
          deprecate: $x
        `),
      ).toThrow('$reference');
    });

    it('should error when both fixed sides are not $refs', () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: 12345 > 1225 > 67890
          deprecate: $x
        `),
      ).toThrow('$reference');
    });

    it('should parse query with context variable ($entityUid)', () => {
      const result = parseMethodDSL(`
        let $aspects = query: $entityUid > 1727 > *
        deprecate: $aspects
      `);

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.pattern.lh).toBe('$entityUid');
    });
  });

  describe('guard steps', () => {
    it('should parse guard: $ref exists', () => {
      const result = parseMethodDSL(
        'guard: $oldState exists\ndeprecate: $factUid',
      );
      expect(result.steps).toHaveLength(2);
      const guard = result.steps[0] as DSLGuardStep;
      expect(guard.type).toBe('guard');
      expect(guard.condition.kind).toBe('exists');
      expect(guard.condition.ref).toBe('$oldState');
    });

    it('should parse guard with query result ref', () => {
      const result = parseMethodDSL(
        'let $connections = query: $entity > 1487 > *\nguard: $connections exists\ndeprecate: $factUid',
      );
      const guard = result.steps[0] as DSLGuardStep;
      expect(guard.type).toBe('guard');
      expect(guard.condition.ref).toBe('$connections');
    });

    it('should throw on empty guard condition', () => {
      expect(() => parseMethodDSL('guard:\n$a > 1 > $b')).toThrow(
        'Guard step requires a condition',
      );
    });

    it('should throw on missing exists keyword', () => {
      expect(() => parseMethodDSL('guard: $ref\n$a > 1 > $b')).toThrow(
        "missing 'exists' keyword",
      );
    });

    it('should throw on missing $reference before exists', () => {
      expect(() => parseMethodDSL('guard: exists\n$a > 1 > $b')).toThrow(
        "missing $reference before 'exists'",
      );
    });

    it('should throw when ref does not start with $', () => {
      expect(() => parseMethodDSL('guard: badRef exists\n$a > 1 > $b')).toThrow(
        'Guard reference must start with $',
      );
    });

    it('should parse guard among mixed bindings and steps', () => {
      const result = parseMethodDSL(
        [
          'let $entityRef = $entityUid.$entityName',
          'let $old = query: $entityRef > 1487 > *',
          'guard: $old exists',
          'deprecate: $factUid',
          '$entityRef > 1260 > $partRef',
        ].join('\n'),
      );
      expect(result.bindings).toHaveLength(2);
      expect(result.steps).toHaveLength(3);
      expect(result.steps[0].type).toBe('guard');
      expect(result.steps[1].type).toBe('deprecate');
      expect(result.steps[2].type).toBe('fact');
    });

    it('should allow guard as the only step', () => {
      const result = parseMethodDSL('guard: $ref exists');
      expect(result.steps).toHaveLength(1);
      expect(result.steps[0].type).toBe('guard');
    });
  });

  describe('destructured query bindings', () => {
    it('should parse let [$f, $e] = query: ... form', () => {
      const result = parseMethodDSL(
        [
          'let [$fuid, $entity] = query: $entityUid > 1260 > *',
          'deprecate: $dummy',
        ].join('\n'),
      );

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe('query');
      expect(binding.destructuredNames).toEqual(['$fuid', '$entity']);
      expect(binding.pattern.lh).toBe('$entityUid');
      expect(binding.pattern.relUid).toBe(1260);
      expect(binding.pattern.rh).toBe('*');
    });

    it('should parse destructured query with lh wildcard', () => {
      const result = parseMethodDSL(
        [
          'let [$fuid, $entity] = query: * > 1225 > $kindUid',
          'deprecate: $dummy',
        ].join('\n'),
      );

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.destructuredNames).toEqual(['$fuid', '$entity']);
      expect(binding.pattern.lh).toBe('*');
      expect(binding.pattern.rh).toBe('$kindUid');
    });

    it('should preserve non-destructured query form (backward compat)', () => {
      const result = parseMethodDSL(
        [
          'let $connections = query: $entityUid > 1487 > *',
          'deprecate: $dummy',
        ].join('\n'),
      );

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe('query');
      expect(binding.name).toBe('$connections');
      expect(binding.destructuredNames).toBeUndefined();
    });

    it('should error on destructured let with non-query expression', () => {
      expect(() =>
        parseMethodDSL(
          ['let [$a, $b] = $uid.$name', 'deprecate: $dummy'].join('\n'),
        ),
      ).toThrow('only supports query');
    });

    it('should coexist with non-destructured bindings', () => {
      const result = parseMethodDSL(
        [
          'let $entityRef = $entityUid.$entityName',
          'let [$fuid, $entity] = query: $entityRef > 1260 > *',
          'deprecate: $dummy',
        ].join('\n'),
      );

      expect(result.bindings).toHaveLength(2);
      expect(result.bindings[0].type).toBe('ref');
      expect(result.bindings[1].type).toBe('query');
      expect((result.bindings[1] as DSLQueryBinding).destructuredNames).toEqual(
        ['$fuid', '$entity'],
      );
    });
  });

  describe('for_each steps', () => {
    it('should parse basic for_each with two collections', () => {
      const result = parseMethodDSL(
        [
          'let [$fuid, $entity] = query: $entityUid > 1260 > *',
          'for_each $f, $e in $fuid, $entity:',
          '  deprecate: $f',
        ].join('\n'),
      );

      expect(result.steps).toHaveLength(1);
      const step = result.steps[0] as DSLForEachStep;
      expect(step.type).toBe('for_each');
      expect(step.loopVars).toEqual(['$f', '$e']);
      expect(step.collections).toEqual(['$fuid', '$entity']);
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe('deprecate');
    });

    it('should parse for_each with single collection', () => {
      const result = parseMethodDSL(
        [
          'let [$fuid, $entity] = query: $entityUid > 1260 > *',
          'for_each $f in $fuid:',
          '  deprecate: $f',
        ].join('\n'),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.loopVars).toEqual(['$f']);
      expect(step.collections).toEqual(['$fuid']);
    });

    it('should parse for_each with three collections', () => {
      const result = parseMethodDSL(
        [
          'let [$fuidA, $entityA] = query: $entityUid > 1260 > *',
          'let [$fuidB, $entityB] = query: $entityUid > 1487 > *',
          'for_each $fa, $ea, $fb in $fuidA, $entityA, $fuidB:',
          '  deprecate: $fa',
          '  deprecate: $fb',
        ].join('\n'),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.loopVars).toEqual(['$fa', '$ea', '$fb']);
      expect(step.collections).toEqual(['$fuidA', '$entityA', '$fuidB']);
      expect(step.body).toHaveLength(2);
    });

    it('should parse for_each with multiple body steps', () => {
      const result = parseMethodDSL(
        [
          'let [$fuid, $entity] = query: $entityUid > 1260 > *',
          'let $kindRef = $kindUid.$kindName',
          'for_each $f, $e in $fuid, $entity:',
          '  deprecate: $f',
          '  $e > 1225 > $kindRef',
        ].join('\n'),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.body).toHaveLength(2);
      expect(step.body[0].type).toBe('deprecate');
      expect(step.body[1].type).toBe('fact');
    });

    it('should parse for_each with guard in body', () => {
      const result = parseMethodDSL(
        [
          'let [$fuid, $entity] = query: $entityUid > 1260 > *',
          'for_each $f, $e in $fuid, $entity:',
          '  guard: $e exists',
          '  deprecate: $f',
        ].join('\n'),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.body).toHaveLength(2);
      expect(step.body[0].type).toBe('guard');
      expect(step.body[1].type).toBe('deprecate');
    });

    it('should parse for_each mixed with other top-level steps', () => {
      const result = parseMethodDSL(
        [
          'let $ref = $uid.$name',
          'let [$fuid, $entity] = query: $ref > 1260 > *',
          '$ref > 1225 > $ref',
          'for_each $f, $e in $fuid, $entity:',
          '  deprecate: $f',
          'deprecate: $otherFact',
        ].join('\n'),
      );

      expect(result.steps).toHaveLength(3);
      expect(result.steps[0].type).toBe('fact');
      expect(result.steps[1].type).toBe('for_each');
      expect(result.steps[2].type).toBe('deprecate');
    });

    it('should error when loop var count does not match collection count', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let [$fuid, $entity] = query: $entityUid > 1260 > *',
            'for_each $f in $fuid, $entity:',
            '  deprecate: $f',
          ].join('\n'),
        ),
      ).toThrow('loop variable count (1) must match collection count (2)');
    });

    it('should error on missing in keyword', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let [$fuid, $entity] = query: $entityUid > 1260 > *',
            'for_each $f, $e $fuid, $entity:',
            '  deprecate: $f',
          ].join('\n'),
        ),
      ).toThrow('Invalid for_each syntax');
    });

    it('should error on missing colon', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let [$fuid, $entity] = query: $entityUid > 1260 > *',
            'for_each $f, $e in $fuid, $entity',
            '  deprecate: $f',
          ].join('\n'),
        ),
      ).toThrow('Invalid for_each syntax');
    });

    it('should error on empty body', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let [$fuid, $entity] = query: $entityUid > 1260 > *',
            'for_each $f, $e in $fuid, $entity:',
            'deprecate: $otherFact',
          ].join('\n'),
        ),
      ).toThrow('body must contain at least one step');
    });

    it('should error on non-$ loop variable', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let [$fuid, $entity] = query: $entityUid > 1260 > *',
            'for_each f, $e in $fuid, $entity:',
            '  deprecate: $f',
          ].join('\n'),
        ),
      ).toThrow('loop variable must start with $');
    });

    it('should error on non-$ collection reference', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let [$fuid, $entity] = query: $entityUid > 1260 > *',
            'for_each $f, $e in fuid, $entity:',
            '  deprecate: $f',
          ].join('\n'),
        ),
      ).toThrow('collection reference must start with $');
    });

    it('should error on nested for_each', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let [$fuid, $entity] = query: $entityUid > 1260 > *',
            'for_each $f, $e in $fuid, $entity:',
            '  for_each $x in $fuid:',
            '    deprecate: $x',
          ].join('\n'),
        ),
      ).toThrow('Nested for_each is not supported');
    });

    it('should parse for_each with tab-indented body', () => {
      const result = parseMethodDSL(
        [
          'let [$fuid, $entity] = query: $entityUid > 1260 > *',
          'for_each $f, $e in $fuid, $entity:',
          '\tdeprecate: $f',
        ].join('\n'),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.body).toHaveLength(1);
    });

    it('should parse for_each with delete step in body', () => {
      const result = parseMethodDSL(
        [
          'let [$fuid, $entity] = query: $entityUid > 1260 > *',
          'for_each $f, $e in $fuid, $entity:',
          '  delete: $e',
        ].join('\n'),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe('delete');
    });
  });

  describe('fact-capture step', () => {
    it('should parse let $f = $a > 1487 > $b as factCapture step', () => {
      const dsl = `
let $a = $aUid.$aName
let $b = $bUid.$bName
let $f = $a > 1487 > $b
return $f
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(2); // only ref bindings
      expect(parsed.steps).toHaveLength(2); // factCapture + return
      const step = parsed.steps[0];
      expect(step.type).toBe('factCapture');
      expect((step as any).varName).toBe('$f');
      expect((step as any).lhRef).toBe('$a');
      expect((step as any).relUid).toBe(1487);
      expect((step as any).rhRef).toBe('$b');
      expect((step as any).metadata).toEqual({});
    });

    it('should parse fact-capture with bracket metadata', () => {
      const dsl = `
let $a = $aUid.$aName
let $b = $bUid.$bName
let $uom = $uomUid.$uomName
let $f = $a > 5025 > $b [uom=$uom]
`.trim();
      const parsed = parseMethodDSL(dsl);
      const step = parsed.steps[0];
      expect(step.type).toBe('factCapture');
      expect((step as any).metadata).toEqual({ uom: '$uom' });
    });

    it('should not confuse ref binding with fact-capture', () => {
      const dsl = `
let $ref = $uid.$name
$ref > 1225 > $ref
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(1);
      expect(parsed.bindings[0].type).toBe('ref');
      expect(parsed.steps).toHaveLength(1);
      expect(parsed.steps[0].type).toBe('fact');
    });

    it('should not confuse new() binding with fact-capture', () => {
      const dsl = `
let $e = new(TestEntity)
$e > 1225 > $e
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(1);
      expect(parsed.bindings[0].type).toBe('new');
    });

    it('should not confuse query binding with fact-capture', () => {
      const dsl = `
let $q = query: $a > 1225 > *
$a > 1487 > $a
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(1);
      expect(parsed.bindings[0].type).toBe('query');
    });
  });

  describe('return statement', () => {
    it('should parse single return ref', () => {
      const dsl = `
let $entity = new(test)
$entity > 1225 > $entity
return $entity
`.trim();
      const parsed = parseMethodDSL(dsl);
      const returnStep = parsed.steps[parsed.steps.length - 1];
      expect(returnStep.type).toBe('return');
      expect((returnStep as any).refs).toEqual(['$entity']);
    });

    it('should parse multiple return refs', () => {
      const dsl = `
let $a = new(a)
let $b = new(b)
$a > 1225 > $b
return $a, $b
`.trim();
      const parsed = parseMethodDSL(dsl);
      const returnStep = parsed.steps[parsed.steps.length - 1];
      expect(returnStep.type).toBe('return');
      expect((returnStep as any).refs).toEqual(['$a', '$b']);
    });

    it('should reject return without $ref', () => {
      const dsl = `
let $a = new(a)
$a > 1225 > $a
return notARef
`.trim();
      expect(() => parseMethodDSL(dsl)).toThrow(
        'Return reference must start with $',
      );
    });

    it('should reject empty return', () => {
      const dsl = `
let $a = new(a)
$a > 1225 > $a
return
`.trim();
      // 'return ' with nothing after gets trimmed to 'return' which won't match 'return ' prefix
      // Actually the line 'return' won't start with 'return ' — it'll fall through to fact step
      // The parser sees 'return' as a fact step and fails on '>' split
      expect(() => parseMethodDSL(dsl)).toThrow();
    });
  });

  describe('invoke steps', () => {
    it('should parse a top-level invoke with no extra args', () => {
      const result = parseMethodDSL(`
        invoke: create($kindRef)
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: 'call',
        targetRef: '$kindRef',
        methodName: 'create',
        args: {},
      } as DSLCallStep);
    });

    it('should parse a top-level invoke with one keyword arg', () => {
      const result = parseMethodDSL(`
        invoke: create($kindRef, name=$nameRef)
      `);

      const step = result.steps[0] as DSLCallStep;
      expect(step.type).toBe('call');
      expect(step.methodName).toBe('create');
      expect(step.targetRef).toBe('$kindRef');
      expect(step.args).toEqual({ name: '$nameRef' });
      expect(step.varName).toBeUndefined();
    });

    it('should parse a top-level invoke with multiple keyword args', () => {
      const result = parseMethodDSL(`
        invoke: addAspect($entityRef, aspectKindUid=$kindRef, name=$nameRef)
      `);

      const step = result.steps[0] as DSLCallStep;
      expect(step.args).toEqual({
        aspectKindUid: '$kindRef',
        name: '$nameRef',
      });
    });

    it('should parse a let-capture invoke with no extra args', () => {
      const result = parseMethodDSL(`
        let $period = invoke: create($periodKindRef)
      `);

      expect(result.bindings).toHaveLength(0);
      expect(result.steps).toHaveLength(1);
      const step = result.steps[0] as DSLCallStep;
      expect(step).toEqual({
        type: 'call',
        varName: '$period',
        targetRef: '$periodKindRef',
        methodName: 'create',
        args: {},
      });
    });

    it('should parse a let-capture invoke with args', () => {
      const result = parseMethodDSL(`
        let $period = invoke: create($periodKindRef, name=$periodName)
      `);

      const step = result.steps[0] as DSLCallStep;
      expect(step.varName).toBe('$period');
      expect(step.methodName).toBe('create');
      expect(step.targetRef).toBe('$periodKindRef');
      expect(step.args).toEqual({ name: '$periodName' });
    });

    it('should preserve ordering when invoke is followed by a fact step', () => {
      const result = parseMethodDSL(`
        let $period = invoke: create($kindRef)
        $period > 1225 > $kindRef
      `);

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0].type).toBe('call');
      expect(result.steps[1].type).toBe('fact');
    });

    it('should parse an invoke step inside a for_each body', () => {
      const result = parseMethodDSL(`
        let $entities = query: $root > 1225 > *
        for_each $entity in $entities:
          invoke: finalize($entity)
      `);

      expect(result.steps).toHaveLength(1);
      const forStep = result.steps[0] as DSLForEachStep;
      expect(forStep.type).toBe('for_each');
      expect(forStep.body).toHaveLength(1);
      expect(forStep.body[0]).toEqual({
        type: 'call',
        targetRef: '$entity',
        methodName: 'finalize',
        args: {},
      } as DSLCallStep);
    });

    it('should parse a let-capture invoke inside a for_each body', () => {
      const result = parseMethodDSL(`
        let $kinds = query: $root > 1225 > *
        for_each $kind in $kinds:
          let $instance = invoke: create($kind)
      `);

      const forStep = result.steps[0] as DSLForEachStep;
      const bodyStep = forStep.body[0] as DSLCallStep;
      expect(bodyStep.type).toBe('call');
      expect(bodyStep.varName).toBe('$instance');
      expect(bodyStep.targetRef).toBe('$kind');
      expect(bodyStep.methodName).toBe('create');
    });

    it('should reject a non-$ target ref', () => {
      expect(() =>
        parseMethodDSL(`
          invoke: create(kindRef, name=$nameRef)
        `),
      ).toThrow(/Invalid invoke step/);
    });

    it('should reject a non-$ arg value', () => {
      expect(() =>
        parseMethodDSL(`
          invoke: create($kindRef, name=nameRef)
        `),
      ).toThrow(/Invalid invoke arg/);
    });

    it('should reject malformed invoke missing parentheses', () => {
      expect(() =>
        parseMethodDSL(`
          invoke: create $kindRef
        `),
      ).toThrow(/Invalid invoke step/);
    });

    it('should reject an unknown let-form inside a for_each body', () => {
      // Only invoke-capture lets are allowed in for_each bodies
      expect(() =>
        parseMethodDSL(`
          let $entities = query: $root > 1225 > *
          for_each $entity in $entities:
            let $x = $y.$z
        `),
      ).toThrow(/Only "let \$var = invoke: \.\.\." let-forms/);
    });
  });

  describe('parameterized relation UIDs (DSLv2b)', () => {
    it('parses a fact step with a $paramName relation', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        $lh > $relUid > $rh
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: 'fact',
        lhRef: '$lh',
        relUid: '$relUid',
        rhRef: '$rh',
        metadata: {},
      });
    });

    it('parses a fact-capture step with a $paramName relation', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        let $f = $lh > $relUid > $rh
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: 'factCapture',
        varName: '$f',
        lhRef: '$lh',
        relUid: '$relUid',
        rhRef: '$rh',
        metadata: {},
      });
    });

    it('parses a query binding with a $paramName relation', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $results = query: $lh > $relUid > *
        deprecate: $dummy
      `);

      expect(result.bindings).toHaveLength(2);
      const queryBinding = result.bindings[1];
      expect(queryBinding.type).toBe('query');
      if (queryBinding.type === 'query') {
        expect(queryBinding.pattern).toEqual({
          lh: '$lh',
          relUid: '$relUid',
          rh: '*',
        });
      }
    });

    it('parses a destructured query binding with a $paramName relation', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let [$facts, $entities] = query: $lh > $relUid > *
        deprecate: $dummy
      `);

      const binding = result.bindings.find((b) => b.type === 'query');
      expect(binding).toBeDefined();
      if (binding && binding.type === 'query') {
        expect(binding.pattern.relUid).toBe('$relUid');
        expect(binding.destructuredNames).toEqual(['$facts', '$entities']);
      }
    });

    it('preserves numeric-literal relations unchanged (regression)', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        $lh > 1225 > $rh
      `);

      expect(result.steps[0]).toMatchObject({
        type: 'fact',
        relUid: 1225, // number, not string
      });
      expect(typeof (result.steps[0] as any).relUid).toBe('number');
    });

    it('preserves numeric-literal fact-capture relations (regression)', () => {
      const result = parseMethodDSL(`
        let $a = $aUid.$aName
        let $b = $bUid.$bName
        let $f = $a > 1487 > $b
      `);

      expect(result.steps[0]).toMatchObject({
        type: 'factCapture',
        relUid: 1487,
      });
      expect(typeof (result.steps[0] as any).relUid).toBe('number');
    });

    it('preserves numeric-literal query-binding relations (regression)', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $results = query: $lh > 1225 > *
        deprecate: $dummy
      `);

      const queryBinding = result.bindings[1];
      if (queryBinding.type === 'query') {
        expect(queryBinding.pattern.relUid).toBe(1225);
        expect(typeof queryBinding.pattern.relUid).toBe('number');
      }
    });

    it('rejects a fact step with an invalid $rel slot token', () => {
      expect(() =>
        parseMethodDSL(`
          let $lh = $lhUid.$lhName
          let $rh = $rhUid.$rhName
          $lh > $bad-name > $rh
        `),
      ).toThrow(/Invalid parameter reference in relation slot/);
    });

    it('rejects a query binding with an invalid $rel slot token', () => {
      expect(() =>
        parseMethodDSL(`
          let $lh = $lhUid.$lhName
          let $results = query: $lh > $bad-name > *
        `),
      ).toThrow(/Invalid parameter reference in relation slot/);
    });

    it('rejects a non-numeric non-$ rel slot in a fact step', () => {
      expect(() =>
        parseMethodDSL(`
          let $lh = $lhUid.$lhName
          let $rh = $rhUid.$rhName
          $lh > abcdef > $rh
        `),
      ).toThrow(/Relation must be a numeric UID or \$paramName reference/);
    });

    it('parses a for_each body containing a fact step with a parameterized rel', () => {
      const result = parseMethodDSL(`
        let $root = $rootUid.$rootName
        let [$facts, $targets] = query: $root > 1225 > *
        for_each $f, $t in $facts, $targets:
          $t > $relUid > $root
      `);

      const forEach = result.steps.find((s) => s.type === 'for_each');
      expect(forEach).toBeDefined();
      if (forEach && forEach.type === 'for_each') {
        expect(forEach.body).toHaveLength(1);
        expect(forEach.body[0]).toMatchObject({
          type: 'fact',
          relUid: '$relUid',
        });
      }
    });
  });

  describe('if steps (v2d — block-scoped conditional)', () => {
    it('parses a basic if block with a single-step body', () => {
      const result = parseMethodDSL(
        [
          'let $entityRef = $entityUid.$entityName',
          'if: $atMs exists',
          '  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)',
        ].join('\n'),
      );

      expect(result.steps).toHaveLength(1);
      const step = result.steps[0] as DSLIfStep;
      expect(step.type).toBe('if');
      expect(step.condition).toEqual({ kind: 'exists', ref: '$atMs' });
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe('call');
    });

    it('parses an if block with multiple body steps', () => {
      const result = parseMethodDSL(
        [
          'let $entityRef = $entityUid.$entityName',
          'if: $atMs exists',
          '  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)',
          '  invoke: setOccurrenceBegin($entityRef, atMs=$atMs)',
        ].join('\n'),
      );

      const step = result.steps[0] as DSLIfStep;
      expect(step.body).toHaveLength(2);
      expect(step.body[0].type).toBe('call');
      expect(step.body[1].type).toBe('call');
    });

    it('parses two sequential top-level if blocks independently', () => {
      const result = parseMethodDSL(
        [
          'let $entityRef = $entityUid.$entityName',
          'let $viaRef = $viaOccurrenceUid.$viaOccurrenceName?',
          'if: $atMs exists',
          '  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)',
          'if: $viaOccurrenceUid exists',
          '  $viaRef > 4672 > $entityRef',
        ].join('\n'),
      );

      expect(result.steps).toHaveLength(2);

      const first = result.steps[0] as DSLIfStep;
      expect(first.type).toBe('if');
      expect(first.condition.ref).toBe('$atMs');
      expect(first.body).toHaveLength(1);

      const second = result.steps[1] as DSLIfStep;
      expect(second.type).toBe('if');
      expect(second.condition.ref).toBe('$viaOccurrenceUid');
      expect(second.body).toHaveLength(1);
      expect(second.body[0].type).toBe('fact');
    });

    it('allows an if block to be followed by a top-level fact step after dedent', () => {
      const result = parseMethodDSL(
        [
          'let $entityRef = $entityUid.$entityName',
          'if: $atMs exists',
          '  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)',
          '$entityRef > 1225 > $entityRef',
        ].join('\n'),
      );

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0].type).toBe('if');
      expect(result.steps[1].type).toBe('fact');
    });

    it('allows a return step after an if block', () => {
      const result = parseMethodDSL(
        [
          'let $entityRef = $entityUid.$entityName',
          'if: $atMs exists',
          '  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)',
          'return $entityRef',
        ].join('\n'),
      );

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0].type).toBe('if');
      expect(result.steps[1].type).toBe('return');
    });

    it('allows fact-capture let-forms inside an if body', () => {
      const result = parseMethodDSL(
        [
          'let $entityRef = $entityUid.$entityName',
          'let $otherRef = $otherUid.$otherName',
          'if: $otherUid exists',
          '  let $f = $otherRef > 4672 > $entityRef',
        ].join('\n'),
      );

      const step = result.steps[0] as DSLIfStep;
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe('factCapture');
    });

    it('accepts a guard inside an if body (guard still terminates the whole method)', () => {
      const result = parseMethodDSL(
        [
          'let $entityRef = $entityUid.$entityName',
          'if: $atMs exists',
          '  guard: $atMs exists',
          '  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)',
        ].join('\n'),
      );

      const step = result.steps[0] as DSLIfStep;
      expect(step.body).toHaveLength(2);
      expect(step.body[0].type).toBe('guard');
      expect(step.body[1].type).toBe('call');
    });

    it('rejects a nested if block', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let $entityRef = $entityUid.$entityName',
            'if: $a exists',
            '  if: $b exists',
            '    invoke: foo($entityRef)',
          ].join('\n'),
        ),
      ).toThrow(/Nested if is not supported/);
    });

    it('rejects a for_each inside an if body', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let $entityRef = $entityUid.$entityName',
            'let [$fuid, $e] = query: $entityRef > 1260 > *',
            'if: $a exists',
            '  for_each $f in $fuid:',
            '    deprecate: $f',
          ].join('\n'),
        ),
      ).toThrow(/for_each inside if body is not supported/);
    });

    it('rejects an empty if body', () => {
      expect(() =>
        parseMethodDSL(
          [
            'let $entityRef = $entityUid.$entityName',
            'if: $a exists',
            '$entityRef > 1225 > $entityRef',
          ].join('\n'),
        ),
      ).toThrow(/If body must contain at least one step/);
    });

    it('rejects if: without a condition', () => {
      expect(() => parseMethodDSL(['if:', '  deprecate: $x'].join('\n'))).toThrow(
        /If step requires a condition/,
      );
    });

    it('rejects if with missing $reference before exists', () => {
      expect(() =>
        parseMethodDSL(['if: exists', '  deprecate: $x'].join('\n')),
      ).toThrow(/missing \$reference before 'exists'/);
    });

    it('rejects if with missing exists keyword', () => {
      expect(() =>
        parseMethodDSL(['if: $a', '  deprecate: $a'].join('\n')),
      ).toThrow(/missing 'exists' keyword/);
    });

    it('rejects if where reference does not start with $', () => {
      expect(() =>
        parseMethodDSL(['if: foo exists', '  deprecate: $x'].join('\n')),
      ).toThrow(/If reference must start with \$/);
    });
  });
});
