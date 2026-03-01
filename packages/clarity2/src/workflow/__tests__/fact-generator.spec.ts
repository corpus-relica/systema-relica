import {
  generateFacts,
  isCompleteFact,
  dedupFacts,
  generateAllFacts,
  ContextLookup,
} from '../facts/fact-generator';

describe('FactGenerator', () => {
  const mockLookup: ContextLookup = (name: string) => {
    const ctx: Record<string, { uid: number; value: string }> = {
      'New Concept': { uid: 100, value: 'TestWidget' },
      'Supertype Concept': { uid: 730044, value: 'Physical Object' },
      Syn: { uid: 200, value: 'Widget' },
      Function: { uid: 300, value: 'Holding' },
    };
    return ctx[name] || null;
  };

  describe('generateFacts', () => {
    it('should generate a fact from a simple GNS pattern', () => {
      const patterns = [
        '?2.New Concept > 1146.is a specialization of > ?1.Supertype Concept',
      ];
      const facts = generateFacts(patterns, mockLookup);
      expect(facts).toHaveLength(1);
      expect(facts[0].lh_object_uid).toBe(100);
      expect(facts[0].lh_object_name).toBe('TestWidget');
      expect(facts[0].rel_type_uid).toBe(1146);
      expect(facts[0].rel_type_name).toBe('is a specialization of');
      expect(facts[0].rh_object_uid).toBe(730044);
      expect(facts[0].rh_object_name).toBe('Physical Object');
    });

    it('should substitute ? variables from context lookup', () => {
      const patterns = [
        '?2.Syn > 1981.is a synonym of > ?1.New Concept',
      ];
      const facts = generateFacts(patterns, mockLookup);
      expect(facts[0].lh_object_uid).toBe(200);
      expect(facts[0].lh_object_name).toBe('Widget');
      expect(facts[0].rh_object_uid).toBe(100);
      expect(facts[0].rh_object_name).toBe('TestWidget');
    });

    it('should skip @ directives', () => {
      const patterns = [
        '@full_definition:?definition',
        '?2.New Concept > 1146.is a specialization of > ?1.Supertype Concept',
      ];
      const facts = generateFacts(patterns, mockLookup);
      expect(facts).toHaveLength(1);
    });

    it('should handle missing context gracefully', () => {
      const patterns = [
        '?2.MissingField > 1146.is a specialization of > ?1.AlsoMissing',
      ];
      const facts = generateFacts(patterns, mockLookup);
      expect(facts).toHaveLength(1);
      expect(facts[0].lh_object_uid).toBeUndefined();
      expect(facts[0].lh_object_name).toBe('');
    });

    it('should strip trailing cardinality markers (* and +)', () => {
      const patterns = [
        '?2.New Concept* > 1146.is a specialization of > ?1.Supertype Concept+',
      ];
      // The lookup uses the stripped name
      const facts = generateFacts(patterns, mockLookup);
      expect(facts).toHaveLength(1);
      expect(facts[0].lh_object_name).toBe('TestWidget');
    });
  });

  describe('isCompleteFact', () => {
    it('should return true for complete facts', () => {
      expect(
        isCompleteFact({
          fact_uid: 1,
          lh_object_uid: 100,
          lh_object_name: 'A',
          rel_type_uid: 1146,
          rh_object_uid: 200,
          rh_object_name: 'B',
        }),
      ).toBe(true);
    });

    it('should return false for facts with empty names', () => {
      expect(
        isCompleteFact({
          fact_uid: 1,
          lh_object_uid: 100,
          lh_object_name: '',
          rel_type_uid: 1146,
          rh_object_uid: 200,
          rh_object_name: 'B',
        }),
      ).toBe(false);
    });
  });

  describe('dedupFacts', () => {
    it('should remove duplicate facts by quintuple key', () => {
      const facts = [
        {
          fact_uid: 1,
          lh_object_uid: 100,
          lh_object_name: 'A',
          rel_type_uid: 1146,
          rh_object_uid: 200,
          rh_object_name: 'B',
        },
        {
          fact_uid: 2,
          lh_object_uid: 100,
          lh_object_name: 'A',
          rel_type_uid: 1146,
          rh_object_uid: 200,
          rh_object_name: 'B',
        },
      ];
      const deduped = dedupFacts(facts);
      expect(deduped).toHaveLength(1);
    });

    it('should keep facts with different keys', () => {
      const facts = [
        {
          fact_uid: 1,
          lh_object_uid: 100,
          lh_object_name: 'A',
          rel_type_uid: 1146,
          rh_object_uid: 200,
          rh_object_name: 'B',
        },
        {
          fact_uid: 2,
          lh_object_uid: 100,
          lh_object_name: 'A',
          rel_type_uid: 1981,
          rh_object_uid: 200,
          rh_object_name: 'B',
        },
      ];
      const deduped = dedupFacts(facts);
      expect(deduped).toHaveLength(2);
    });
  });

  describe('generateAllFacts', () => {
    it('should filter partial facts from optional steps', () => {
      const steps = [
        {
          stepId: 'required-step',
          required: true,
          createPatterns: [
            '?2.New Concept > 1146.is a specialization of > ?1.Supertype Concept',
          ],
        },
        {
          stepId: 'optional-step',
          required: false,
          createPatterns: [
            '?2.MissingField > 1981.is a synonym of > ?1.New Concept',
          ],
        },
      ];

      const facts = generateAllFacts(steps, mockLookup);
      // Required step fact should always be included
      // Optional step: MissingField has no context → lh_object_name is '' → incomplete
      // Since no facts in optional step are complete, none are included
      expect(facts).toHaveLength(1);
      expect(facts[0].rel_type_uid).toBe(1146);
    });

    it('should include complete facts from optional steps', () => {
      const steps = [
        {
          stepId: 'optional-step',
          required: false,
          createPatterns: [
            '?2.Syn > 1981.is a synonym of > ?1.New Concept',
          ],
        },
      ];

      const facts = generateAllFacts(steps, mockLookup);
      expect(facts).toHaveLength(1);
      expect(facts[0].lh_object_name).toBe('Widget');
    });
  });
});
