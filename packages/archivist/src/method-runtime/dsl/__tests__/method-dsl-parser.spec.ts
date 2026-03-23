import { parseMethodDSL } from '../method-dsl-parser';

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
      expect(result.bindings[0].type === 'new' && result.bindings[0].tempUid).toBe(1);
      expect(result.bindings[1].type === 'new' && result.bindings[1].tempUid).toBe(2);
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
  });

  describe('fact steps', () => {
    it('should parse a basic fact step', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        $lh > 1225 > $lh
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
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

      expect(result.steps[0].metadata).toEqual({ uom: '$uomRef' });
    });

    it('should parse multiple bracket metadata keys', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        $lh > 5025 > $rh [uom=$uomRef, lhRole=$roleRef]
      `);

      expect(result.steps[0].metadata).toEqual({
        uom: '$uomRef',
        lhRole: '$roleRef',
      });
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
      expect(result.steps[0].relUid).toBe(1225);
      expect(result.steps[1].relUid).toBe(5020);
      expect(result.steps[2].relUid).toBe(1727);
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
      expect(result.steps[2].metadata).toEqual({ uom: '$uomRef' });
    });
  });

  describe('error handling', () => {
    it('should throw on empty definition (no steps)', () => {
      expect(() => parseMethodDSL('let $x = $y.$z')).toThrow(
        'at least one fact step',
      );
    });

    it('should throw on invalid let expression', () => {
      expect(() =>
        parseMethodDSL('let $x = invalid\n$x > 1 > $x'),
      ).toThrow('Invalid let expression');
    });

    it('should throw on missing = in let', () => {
      expect(() =>
        parseMethodDSL('let $x $y.$z\n$x > 1 > $x'),
      ).toThrow('missing =');
    });

    it('should throw on non-numeric relation UID', () => {
      expect(() =>
        parseMethodDSL('let $x = $y.$z\n$x > abc > $x'),
      ).toThrow('numeric UID');
    });

    it('should throw on fact step without 3 parts', () => {
      expect(() =>
        parseMethodDSL('let $x = $y.$z\n$x > 1225'),
      ).toThrow('exactly 3 parts');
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
});
