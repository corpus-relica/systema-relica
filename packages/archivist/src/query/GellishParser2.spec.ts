import { GellishParser, QueryResult } from './GellishParser2';
import { Fact } from '@relica/types';

describe('GEL Parser', () => {
  let parser: GellishParser;

  beforeEach(() => {
    parser = new GellishParser();
  });

  describe('Phase 1: Basic Facts', () => {
    describe('UID-only facts', () => {
      it('should parse simple UID-only fact', () => {
        const input = '101 > 1190 > 201';
        const expected: QueryResult = {
          type: 'facts',
          content: [
            {
              lh_object_uid: 101,
              rel_type_uid: 1190,
              rh_object_uid: 201,
              fact_uid: expect.any(Number),
              intention: 'assertion',
            },
          ],
        };

        const result = parser.parse(input);
        expect(result).toEqual(expected);
      });
    });

    describe('Facts with names', () => {
      it('should parse fact with entity names', () => {
        const input = '101.Pump A > 1190.has as part > 201.Impeller';
        const expected: QueryResult = {
          type: 'facts',
          content: [
            {
              lh_object_uid: 101,
              lh_object_name: 'Pump A',
              rel_type_uid: 1190,
              rel_type_name: 'has as part',
              rh_object_uid: 201,
              rh_object_name: 'Impeller',
              fact_uid: expect.any(Number),
              intention: 'assertion',
            },
          ],
        };

        const result = parser.parse(input);
        expect(result).toEqual(expected);
      });
    });

    describe('Mixed notation', () => {
      it('should parse mixed UID and name notation', () => {
        const input = '101.Pump A > 1190 > 201';
        const expected: QueryResult = {
          type: 'facts',
          content: [
            {
              lh_object_uid: 101,
              lh_object_name: 'Pump A',
              rel_type_uid: 1190,
              rh_object_uid: 201,
              fact_uid: expect.any(Number),
              intention: 'assertion',
            },
          ],
        };

        const result = parser.parse(input);
        expect(result).toEqual(expected);
      });
    });
  });

  describe('Phase 2: Anonymous Queries', () => {
    it('should parse left-hand query', () => {
      const input = '? > 1190 > 201';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].lh_object_uid).toBe(101); // anonymous placeholder (≥100)
      expect(facts[0].rel_type_uid).toBe(1190);
      expect(facts[0].rh_object_uid).toBe(201);
      expect(facts[0].intention).toBe('question');
    });

    it('should parse right-hand query', () => {
      const input = '101 > 1190 > ?';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].lh_object_uid).toBe(101);
      expect(facts[0].rel_type_uid).toBe(1190);
      expect(facts[0].rh_object_uid).toBe(101); // anonymous placeholder (≥100)
      expect(facts[0].intention).toBe('question');
    });

    it('should parse relation query', () => {
      const input = '101 > ? > 201';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].lh_object_uid).toBe(101);
      expect(facts[0].rel_type_uid).toBe(101); // anonymous placeholder (≥100)
      expect(facts[0].rh_object_uid).toBe(201);
      expect(facts[0].intention).toBe('question');
    });

    it('should assign distinct IDs to multiple anonymous placeholders', () => {
      const input = '? > 1190 > ?';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].lh_object_uid).toBe(101);
      expect(facts[0].rh_object_uid).toBe(102);
      expect(facts[0].intention).toBe('question');
    });
  });

  describe('Phase 3: Metadata', () => {
    it('should apply metadata to fact', () => {
      const input = '@INTENTION="statement"\n101 > 1190 > 201';
      const expected: QueryResult = {
        type: 'facts',
        content: [
          {
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 201,
            fact_uid: expect.any(Number),
            intention: 'statement',
          },
        ],
      };

      const result = parser.parse(input);
      expect(result).toEqual(expected);
    });

    it('should handle multiple metadata keys', () => {
      const input =
        '@INTENTION="statement"\n@AUTHOR="John Doe"\n101 > 1190 > 201';
      const expected: QueryResult = {
        type: 'facts',
        content: [
          {
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 201,
            fact_uid: expect.any(Number),
            intention: 'statement',
            author: 'John Doe',
          },
        ],
      };

      const result = parser.parse(input);
      expect(result).toEqual(expected);
    });

    it('should persist metadata across multiple facts', () => {
      const input =
        '@INTENTION="statement"\n101 > 1190 > 201\n102 > 1190 > 202';
      const expected: QueryResult = {
        type: 'facts',
        content: [
          {
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 201,
            fact_uid: expect.any(Number),
            intention: 'statement',
          },
          {
            lh_object_uid: 102,
            rel_type_uid: 1190,
            rh_object_uid: 202,
            fact_uid: expect.any(Number),
            intention: 'statement',
          },
        ],
      };

      const result = parser.parse(input);
      expect(result).toEqual(expected);
    });
  });

  describe('Phase 4: Numbered Placeholders (?N syntax)', () => {
    it('should parse basic numbered placeholder', () => {
      const input = '101 > 1190 > ?1';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].lh_object_uid).toBe(101);
      expect(facts[0].rel_type_uid).toBe(1190);
      expect(facts[0].rh_object_uid).toBe(1);
      expect(facts[0].intention).toBe('question');
    });

    it('should parse chained numbered placeholders', () => {
      const input = '101 > 1190 > ?1\n?1 > 1190 > ?2';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts).toHaveLength(2);
      expect(facts[0].rh_object_uid).toBe(1);
      expect(facts[1].lh_object_uid).toBe(1);
      expect(facts[1].rh_object_uid).toBe(2);
      expect(facts[0].intention).toBe('question');
      expect(facts[1].intention).toBe('question');
    });

    it('should parse high-numbered placeholder', () => {
      const input = '101 > 1190 > ?99';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].rh_object_uid).toBe(99);
      expect(facts[0].intention).toBe('question');
    });

    it('should parse placeholder in relation position', () => {
      const input = '101 > ?1 > 201';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].rel_type_uid).toBe(1);
      expect(facts[0].intention).toBe('question');
    });
  });

  describe('Phase 4b: Named Placeholders (?N.Label syntax)', () => {
    it('should parse named placeholder in LH position', () => {
      const input =
        '?1.Supertype Concept > 1146.is a specialization of > 730044.Physical Object';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].lh_object_uid).toBe(1);
      expect(facts[0].lh_object_name).toBe('Supertype Concept');
      expect(facts[0].rel_type_uid).toBe(1146);
      expect(facts[0].rel_type_name).toBe('is a specialization of');
      expect(facts[0].rh_object_uid).toBe(730044);
      expect(facts[0].rh_object_name).toBe('Physical Object');
      expect(facts[0].intention).toBe('question');
    });

    it('should parse named placeholder in RH position', () => {
      const input = '101.Pump A > 1190.has as part > ?1.Part';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].lh_object_uid).toBe(101);
      expect(facts[0].lh_object_name).toBe('Pump A');
      expect(facts[0].rh_object_uid).toBe(1);
      expect(facts[0].rh_object_name).toBe('Part');
      expect(facts[0].intention).toBe('question');
    });

    it('should parse named placeholder with quoted label', () => {
      const input = '101 > 1190 > ?1."High-efficiency Part"';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].rh_object_uid).toBe(1);
      expect(facts[0].rh_object_name).toBe('High-efficiency Part');
      expect(facts[0].intention).toBe('question');
    });

    it('should parse multi-statement query with named placeholders', () => {
      const input =
        '?1.Supertype Concept > 1146.is a specialization of > 730044.Physical Object\n?2.New Concept > 1146.is a specialization of > ?1.Supertype Concept';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts).toHaveLength(2);

      // First statement
      expect(facts[0].lh_object_uid).toBe(1);
      expect(facts[0].lh_object_name).toBe('Supertype Concept');
      expect(facts[0].rh_object_uid).toBe(730044);

      // Second statement
      expect(facts[1].lh_object_uid).toBe(2);
      expect(facts[1].lh_object_name).toBe('New Concept');
      expect(facts[1].rh_object_uid).toBe(1);
      expect(facts[1].rh_object_name).toBe('Supertype Concept');
    });

    it('should parse named placeholder in relation position', () => {
      const input = '101.Pump A > ?1.Relation > 201.Impeller';
      const result = parser.parse(input);
      const facts = result.content as Fact[];

      expect(facts[0].rel_type_uid).toBe(1);
      expect(facts[0].rel_type_name).toBe('Relation');
      expect(facts[0].intention).toBe('question');
    });
  });

  describe('Phase 4c: Old N.? syntax rejected', () => {
    it('should fail to parse old N.? syntax', () => {
      expect(() => parser.parse('101 > 1190 > 1.?')).toThrow();
    });

    it('should fail to parse old chained N.? syntax', () => {
      expect(() => parser.parse('1.? > 1190 > 2.?')).toThrow();
    });
  });

  describe('Phase 5: Roles', () => {
    it('should parse roles on entities', () => {
      const input = '101:whole > 1190 > 201:part';
      const expected: QueryResult = {
        type: 'facts',
        content: [
          {
            lh_object_uid: 101,
            lh_role_name: 'whole',
            rel_type_uid: 1190,
            rh_object_uid: 201,
            rh_role_name: 'part',
            fact_uid: expect.any(Number),
            intention: 'assertion',
          },
        ],
      };

      const result = parser.parse(input);
      expect(result).toEqual(expected);
    });

    it('should parse single role on left entity', () => {
      const input = '101:container > 1190 > 201';
      const expected: QueryResult = {
        type: 'facts',
        content: [
          {
            lh_object_uid: 101,
            lh_role_name: 'container',
            rel_type_uid: 1190,
            rh_object_uid: 201,
            fact_uid: expect.any(Number),
            intention: 'assertion',
          },
        ],
      };

      const result = parser.parse(input);
      expect(result).toEqual(expected);
    });

    it('should parse verbose syntax with names and roles', () => {
      const input = '101.Pump:whole > 1190.has as part > 201.Impeller:part';
      const expected: QueryResult = {
        type: 'facts',
        content: [
          {
            lh_object_uid: 101,
            lh_object_name: 'Pump',
            lh_role_name: 'whole',
            rel_type_uid: 1190,
            rel_type_name: 'has as part',
            rh_object_uid: 201,
            rh_object_name: 'Impeller',
            rh_role_name: 'part',
            fact_uid: expect.any(Number),
            intention: 'assertion',
          },
        ],
      };

      const result = parser.parse(input);
      expect(result).toEqual(expected);
    });

    it('should parse complex verbose syntax with role UIDs', () => {
      const input = '101.Pump:1234.whole > 1190 > 201.Impeller:5678.part';
      const expected: QueryResult = {
        type: 'facts',
        content: [
          {
            lh_object_uid: 101,
            lh_object_name: 'Pump',
            lh_role_uid: 1234,
            lh_role_name: 'whole',
            rel_type_uid: 1190,
            rh_object_uid: 201,
            rh_object_name: 'Impeller',
            rh_role_uid: 5678,
            rh_role_name: 'part',
            fact_uid: expect.any(Number),
            intention: 'assertion',
          },
        ],
      };

      const result = parser.parse(input);
      expect(result).toEqual(expected);
    });
  });

  describe('Phase 6: OR Operations', () => {
    describe('Single pipe OR (|)', () => {
      it('should parse simple statement-level OR', () => {
        const input = '101 > 1190 > 201 | 102 > 1190 > 202';
        const expected: QueryResult = {
          type: 'or_statements',
          content: [
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 101,
                  rel_type_uid: 1190,
                  rh_object_uid: 201,
                  fact_uid: expect.any(Number),
                  intention: 'assertion',
                },
              ],
            },
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 102,
                  rel_type_uid: 1190,
                  rh_object_uid: 202,
                  fact_uid: expect.any(Number),
                  intention: 'assertion',
                },
              ],
            },
          ],
        };

        const result = parser.parse(input);
        expect(result).toEqual(expected);
      });

      it('should parse multiple statement OR with names', () => {
        const input =
          '101.Pump A > 1731.color > "red" | 101.Pump A > 1731.color > "blue" | 101.Pump A > 1731.color > "green"';
        const expected: QueryResult = {
          type: 'or_statements',
          content: [
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 101,
                  lh_object_name: 'Pump A',
                  rel_type_uid: 1731,
                  rel_type_name: 'color',
                  rh_object_uid: 1,
                  rh_object_name: 'red',
                  fact_uid: expect.any(Number),
                  intention: 'assertion',
                },
              ],
            },
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 101,
                  lh_object_name: 'Pump A',
                  rel_type_uid: 1731,
                  rel_type_name: 'color',
                  rh_object_uid: 1,
                  rh_object_name: 'blue',
                  fact_uid: expect.any(Number),
                  intention: 'assertion',
                },
              ],
            },
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 101,
                  lh_object_name: 'Pump A',
                  rel_type_uid: 1731,
                  rel_type_name: 'color',
                  rh_object_uid: 1,
                  rh_object_name: 'green',
                  fact_uid: expect.any(Number),
                  intention: 'assertion',
                },
              ],
            },
          ],
        };

        const result = parser.parse(input);
        expect(result).toEqual(expected);
      });

      it('should parse single pipe OR with anonymous queries', () => {
        const input =
          '101.Pump A > ? > 201.Impeller | 201.Impeller > ? > 101.Pump A';
        const result = parser.parse(input);

        expect(result.type).toBe('or_statements');
        const groups = result.content as QueryResult[];
        expect(groups).toHaveLength(2);

        const facts1 = groups[0].content as Fact[];
        expect(facts1[0].rel_type_uid).toBe(101); // first anonymous placeholder
        expect(facts1[0].intention).toBe('question');

        const facts2 = groups[1].content as Fact[];
        expect(facts2[0].rel_type_uid).toBe(102); // second anonymous placeholder
        expect(facts2[0].intention).toBe('question');
      });
    });

    describe('Double pipe OR (||)', () => {
      it('should parse simple block-level OR', () => {
        const input = `101 > 1190 > 201
||
102 > 1190 > 202`;
        const expected: QueryResult = {
          type: 'or_blocks',
          content: [
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 101,
                  rel_type_uid: 1190,
                  rh_object_uid: 201,
                  fact_uid: expect.any(Number),
                  intention: 'assertion',
                },
              ],
            },
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 102,
                  rel_type_uid: 1190,
                  rh_object_uid: 202,
                  fact_uid: expect.any(Number),
                  intention: 'assertion',
                },
              ],
            },
          ],
        };

        const result = parser.parse(input);
        expect(result).toEqual(expected);
      });

      it('should parse block OR with numbered placeholders', () => {
        const input = `101.Pump A > 1190.has as part > ?1
?1 > 5935.is classified as > 40043.bearing
||
101.Pump A > 1191.uses > ?1
?1 > 5935.is classified as > 40043.bearing`;
        const expected: QueryResult = {
          type: 'or_blocks',
          content: [
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 101,
                  lh_object_name: 'Pump A',
                  rel_type_uid: 1190,
                  rel_type_name: 'has as part',
                  rh_object_uid: 1,
                  fact_uid: expect.any(Number),
                  intention: 'question',
                },
                {
                  lh_object_uid: 1,
                  rel_type_uid: 5935,
                  rel_type_name: 'is classified as',
                  rh_object_uid: 40043,
                  rh_object_name: 'bearing',
                  fact_uid: expect.any(Number),
                  intention: 'question',
                },
              ],
            },
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 101,
                  lh_object_name: 'Pump A',
                  rel_type_uid: 1191,
                  rel_type_name: 'uses',
                  rh_object_uid: 1,
                  fact_uid: expect.any(Number),
                  intention: 'question',
                },
                {
                  lh_object_uid: 1,
                  rel_type_uid: 5935,
                  rel_type_name: 'is classified as',
                  rh_object_uid: 40043,
                  rh_object_name: 'bearing',
                  fact_uid: expect.any(Number),
                  intention: 'question',
                },
              ],
            },
          ],
        };

        const result = parser.parse(input);
        expect(result).toEqual(expected);
      });
    });

    describe('Metadata with OR operations', () => {
      it('should handle metadata with single pipe OR', () => {
        const input = `@INTENTION="question"
101 > 1190 > ? | 102 > 1190 > ?`;
        const result = parser.parse(input);

        expect(result.type).toBe('or_statements');
        const groups = result.content as QueryResult[];

        const facts1 = groups[0].content as Fact[];
        expect(facts1[0].rh_object_uid).toBe(101); // first anonymous
        expect(facts1[0].intention).toBe('question');

        const facts2 = groups[1].content as Fact[];
        expect(facts2[0].rh_object_uid).toBe(102); // second anonymous
        expect(facts2[0].intention).toBe('question');
      });

      it('should handle different metadata per block with double pipe OR', () => {
        const input = `@INTENTION="question"
101 > 1190 > ?
||
@INTENTION="assertion"
102 > 1190 > 202`;
        const expected: QueryResult = {
          type: 'or_blocks',
          content: [
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 101,
                  rel_type_uid: 1190,
                  rh_object_uid: 101, // anonymous placeholder
                  fact_uid: expect.any(Number),
                  intention: 'question',
                },
              ],
            },
            {
              type: 'facts',
              content: [
                {
                  lh_object_uid: 102,
                  rel_type_uid: 1190,
                  rh_object_uid: 202,
                  fact_uid: expect.any(Number),
                  intention: 'assertion',
                },
              ],
            },
          ],
        };

        const result = parser.parse(input);
        expect(result).toEqual(expected);
      });
    });

    describe('Complex nested OR operations', () => {
      it('should parse mixed single and double pipe OR with proper precedence', () => {
        const input = `101.Pump A > ? > 201.Impeller |
201.Impeller > ? > 101.Pump A
||
102.Pump B > ? > 201.Impeller |
201.Impeller > ? > 102.Pump B`;
        const result = parser.parse(input);

        expect(result.type).toBe('or_blocks');
        const blocks = result.content as QueryResult[];
        expect(blocks).toHaveLength(2);

        // First block has two OR'd statement groups
        expect(blocks[0].type).toBe('or_statements');
        const block1Groups = blocks[0].content as QueryResult[];
        const b1g1Facts = block1Groups[0].content as Fact[];
        const b1g2Facts = block1Groups[1].content as Fact[];

        expect(b1g1Facts[0].lh_object_uid).toBe(101);
        expect(b1g1Facts[0].rel_type_uid).toBe(101); // anonymous #1
        expect(b1g1Facts[0].intention).toBe('question');

        expect(b1g2Facts[0].lh_object_uid).toBe(201);
        expect(b1g2Facts[0].rel_type_uid).toBe(102); // anonymous #2
        expect(b1g2Facts[0].intention).toBe('question');

        // Second block
        expect(blocks[1].type).toBe('or_statements');
        const block2Groups = blocks[1].content as QueryResult[];
        const b2g1Facts = block2Groups[0].content as Fact[];
        const b2g2Facts = block2Groups[1].content as Fact[];

        expect(b2g1Facts[0].lh_object_uid).toBe(102);
        expect(b2g1Facts[0].rel_type_uid).toBe(103); // anonymous #3
        expect(b2g1Facts[0].intention).toBe('question');

        expect(b2g2Facts[0].lh_object_uid).toBe(201);
        expect(b2g2Facts[0].rel_type_uid).toBe(104); // anonymous #4
        expect(b2g2Facts[0].intention).toBe('question');
      });
    });
  });
});
