import { Test, TestingModule } from '@nestjs/testing';
import { GellishToSQLConverter } from './GellishToSQLConverter';
import { CacheService } from '../cache/cache.service';

describe('GellishToSQLConverter', () => {
  let converter: GellishToSQLConverter;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GellishToSQLConverter,
        {
          provide: CacheService,
          useValue: {
            allDescendantsOf: jest.fn(),
            allAncestorsOf: jest.fn(),
          },
        },
      ],
    }).compile();

    converter = module.get<GellishToSQLConverter>(GellishToSQLConverter);
  });

  describe('Skeleton Tests', () => {
    it('should be defined', () => {
      expect(converter).toBeDefined();
    });

    it('should have processGellishQuery method', () => {
      expect(converter.processGellishQuery).toBeDefined();
      expect(typeof converter.processGellishQuery).toBe('function');
    });

    it('should have processParserResult method', () => {
      expect(converter.processParserResult).toBeDefined();
      expect(typeof converter.processParserResult).toBe('function');
    });

    it('should return placeholder query for now', async () => {
      const result = await converter.processGellishQuery([], 1, 10);

      expect(result).toBeDefined();
      expect(result.query).toBeDefined();
      expect(result.params).toBeDefined();
      expect(typeof result.query).toBe('string');
      expect(typeof result.params).toBe('object');
    });
  });

  describe('Parser Result Dispatch', () => {
    it('should process or_statements type', async () => {
      const parserResult = {
        type: 'or_statements' as const,
        content: [],
      };

      const result = await converter.processParserResult(parserResult, 1, 10);
      expect(result).toBeDefined();
      expect(result.query).toBeDefined();
      expect(result.params).toBeDefined();
    });

    it('should process or_blocks type', async () => {
      const parserResult = {
        type: 'or_blocks' as const,
        content: [],
      };

      const result = await converter.processParserResult(parserResult, 1, 10);
      expect(result).toBeDefined();
      expect(result.query).toBeDefined();
      expect(result.params).toBeDefined();
    });

    it('should process facts type without error', async () => {
      const parserResult = {
        type: 'facts' as const,
        content: [],
      };

      const result = await converter.processParserResult(parserResult, 1, 10);
      expect(result).toBeDefined();
      expect(result.query).toBeDefined();
      expect(result.params).toBeDefined();
    });
  });

  describe('Basic Pattern Translation with Type Expansion (Task 1.3)', () => {
    describe('Concrete triple pattern: LH > REL > RH', () => {
      it('should generate SQL with CTEs and IN clauses', async () => {
        const statements = [
          {
            fact_uid: 999,
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 201,
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Check for CTEs
        expect(result.query).toContain('WITH RECURSIVE');
        expect(result.query).toContain('lh0_descendants');
        expect(result.query).toContain('rel0_descendants');
        expect(result.query).toContain('rh0_descendants');

        // Check for IN clauses using CTEs
        expect(result.query).toContain(
          'f.lh_object_uid IN (SELECT uid FROM lh0_descendants)',
        );
        expect(result.query).toContain(
          'f.rel_type_uid IN (SELECT uid FROM rel0_descendants)',
        );
        expect(result.query).toContain(
          'f.rh_object_uid IN (SELECT uid FROM rh0_descendants)',
        );

        // Check CTE includes base UID
        expect(result.query).toContain('SELECT 101::BIGINT as uid');
        expect(result.query).toContain('SELECT 1190::BIGINT as uid');
        expect(result.query).toContain('SELECT 201::BIGINT as uid');
      });
    });

    describe('Unknown RH pattern: LH > REL > ?', () => {
      it('should NOT create CTE or constrain rh_object_uid', async () => {
        const statements = [
          {
            fact_uid: 999,
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 1, // Placeholder
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have CTEs for LH and REL only
        expect(result.query).toContain('lh0_descendants');
        expect(result.query).toContain('rel0_descendants');
        expect(result.query).not.toContain('rh0_descendants');
        // Should not have RH constraint in main WHERE clause
        expect(result.query).not.toMatch(
          /f\.rh_object_uid IN \(SELECT uid FROM rh0_descendants\)/,
        );
      });
    });

    describe('Unknown LH pattern: ? > REL > RH', () => {
      it('should NOT create CTE or constrain lh_object_uid', async () => {
        const statements = [
          {
            fact_uid: 999,
            lh_object_uid: 1, // Placeholder
            rel_type_uid: 1190,
            rh_object_uid: 201,
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have CTEs for REL and RH only
        expect(result.query).not.toContain('lh0_descendants');
        expect(result.query).toContain('rel0_descendants');
        expect(result.query).toContain('rh0_descendants');
        // Should not have LH constraint in main WHERE clause
        expect(result.query).not.toMatch(
          /f\.lh_object_uid IN \(SELECT uid FROM lh0_descendants\)/,
        );
      });
    });

    describe('Unknown REL pattern: LH > ? > RH', () => {
      it('should NOT create CTE or constrain rel_type_uid', async () => {
        const statements = [
          {
            fact_uid: 999,
            lh_object_uid: 101,
            rel_type_uid: 1, // Placeholder
            rh_object_uid: 201,
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have CTEs for LH and RH only
        expect(result.query).toContain('lh0_descendants');
        expect(result.query).not.toContain('rel0_descendants');
        expect(result.query).toContain('rh0_descendants');
        // Should not have REL constraint in main WHERE clause
        expect(result.query).not.toMatch(
          /f\.rel_type_uid IN \(SELECT uid FROM rel0_descendants\)/,
        );
      });
    });

    describe('Multiple statements (AND logic)', () => {
      it('should combine constraints with AND and multiple CTEs', async () => {
        const statements = [
          {
            fact_uid: 998,
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 201,
          },
          {
            fact_uid: 999,
            lh_object_uid: 102,
            rel_type_uid: 1191,
            rh_object_uid: 202,
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have CTEs for both statements
        expect(result.query).toContain('lh0_descendants');
        expect(result.query).toContain('lh1_descendants');
        expect(result.query).toContain('AND');

        // Check both base UIDs are in CTEs
        expect(result.query).toContain('SELECT 101::BIGINT as uid');
        expect(result.query).toContain('SELECT 102::BIGINT as uid');
      });
    });

    describe('Empty statements', () => {
      it('should handle empty array gracefully', async () => {
        const result = await converter.processGellishQuery([], 1, 10);

        expect(result.query).toBeDefined();
        expect(result.params).toBeDefined();
        expect(result.params.pageSize).toBe(10);
        expect(result.params.offset).toBe(0);
      });
    });

    describe('Pagination', () => {
      it('should calculate correct offset for page 1', async () => {
        const result = await converter.processGellishQuery([], 1, 10);
        expect(result.params.offset).toBe(0);
        expect(result.params.pageSize).toBe(10);
      });

      it('should calculate correct offset for page 3', async () => {
        const result = await converter.processGellishQuery([], 3, 20);
        expect(result.params.offset).toBe(40);
        expect(result.params.pageSize).toBe(20);
      });
    });
  });

  describe('Numbered Placeholder Support (Task 2.1)', () => {
    describe('First occurrence creates placeholder CTE', () => {
      it('should create placeholder CTE when numbered placeholder in RH position', async () => {
        // Pattern: 101 > 1190 > 2.?
        const statements = [
          {
            fact_uid: 999,
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 2, // Numbered placeholder
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have placeholder CTE
        expect(result.query).toContain('placeholder_2 AS');
        expect(result.query).toContain(
          'SELECT DISTINCT f.rh_object_uid as uid',
        );
        // Placeholder CTE should use constraints from other positions
        expect(result.query).toContain('lh0_descendants');
        expect(result.query).toContain('rel0_descendants');
      });

      it('should create placeholder CTE when numbered placeholder in LH position', async () => {
        // Pattern: 3.? > 1190 > 201
        const statements = [
          {
            fact_uid: 999,
            lh_object_uid: 3, // Numbered placeholder
            rel_type_uid: 1190,
            rh_object_uid: 201,
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have placeholder CTE capturing LH values
        expect(result.query).toContain('placeholder_3 AS');
        expect(result.query).toContain(
          'SELECT DISTINCT f.lh_object_uid as uid',
        );
        // Constraints from REL and RH should be in placeholder CTE
        expect(result.query).toContain('rel0_descendants');
        expect(result.query).toContain('rh0_descendants');
      });

      it('should create placeholder CTE when numbered placeholder in REL position', async () => {
        // Pattern: 101 > 4.? > 201
        const statements = [
          {
            fact_uid: 999,
            lh_object_uid: 101,
            rel_type_uid: 4, // Numbered placeholder
            rh_object_uid: 201,
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have placeholder CTE capturing REL values
        expect(result.query).toContain('placeholder_4 AS');
        expect(result.query).toContain('SELECT DISTINCT f.rel_type_uid as uid');
      });
    });

    describe('Subsequent reference uses existing CTE', () => {
      it('should reference placeholder CTE in second statement LH', async () => {
        // Pattern: 101 > 1190 > 2.? AND 2.? > 5935 > 40043
        const statements = [
          {
            fact_uid: 998,
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 2, // First occurrence - defines placeholder
          },
          {
            fact_uid: 999,
            lh_object_uid: 2, // Reference to placeholder
            rel_type_uid: 5935,
            rh_object_uid: 40043,
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have one placeholder_2 CTE (from first statement)
        expect(result.query).toContain('placeholder_2 AS');
        // Second statement should reference it
        expect(result.query).toContain(
          'f.lh_object_uid IN (SELECT uid FROM placeholder_2)',
        );
        // Should NOT have lh1_descendants (since LH is placeholder reference)
        expect(result.query).not.toContain('lh1_descendants');
      });

      it('should reference placeholder CTE in second statement RH', async () => {
        // Pattern: 5.? > 1190 > 101 AND 201 > 5935 > 5.?
        const statements = [
          {
            fact_uid: 998,
            lh_object_uid: 5, // First occurrence - defines placeholder
            rel_type_uid: 1190,
            rh_object_uid: 101,
          },
          {
            fact_uid: 999,
            lh_object_uid: 201,
            rel_type_uid: 5935,
            rh_object_uid: 5, // Reference to placeholder
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have one placeholder_5 CTE (from first statement)
        expect(result.query).toContain('placeholder_5 AS');
        // Second statement should reference it in RH
        expect(result.query).toContain(
          'f.rh_object_uid IN (SELECT uid FROM placeholder_5)',
        );
      });
    });

    describe('Multiple different placeholders', () => {
      it('should handle multiple different numbered placeholders', async () => {
        // Pattern: 101 > 1190 > 2.? AND 3.? > 5935 > 40043
        const statements = [
          {
            fact_uid: 998,
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 2, // Placeholder 2
          },
          {
            fact_uid: 999,
            lh_object_uid: 3, // Placeholder 3
            rel_type_uid: 5935,
            rh_object_uid: 40043,
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have both placeholder CTEs
        expect(result.query).toContain('placeholder_2 AS');
        expect(result.query).toContain('placeholder_3 AS');
      });
    });

    describe('Placeholder UID behavior', () => {
      it('should create placeholder CTE for UID 1 (could be ? or 1.?)', async () => {
        // After parsing, both `?` and `1.?` can produce UID=1
        // We treat all placeholder UIDs (1-99) as trackable
        const statements = [
          {
            fact_uid: 999,
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 1, // Placeholder UID 1
          },
        ];

        const result = await converter.processGellishQuery(statements, 1, 10);

        // Should have placeholder_1 CTE since we track all placeholder UIDs
        expect(result.query).toContain('placeholder_1 AS');
        // Should still have LH and REL CTEs
        expect(result.query).toContain('lh0_descendants');
        expect(result.query).toContain('rel0_descendants');
      });
    });
  });

  describe('Filter Options', () => {
    it('should add collection filter when provided', async () => {
      const filterOptions = {
        collections: [500001, 500002],
      };

      const result = await converter.processGellishQuery(
        [],
        1,
        10,
        filterOptions,
      );

      expect(result.query).toContain('f.collection_uid = ANY($collections)');
      expect(result.params.collections).toEqual([500001, 500002]);
    });

    it('should add date range filters when provided', async () => {
      const filterOptions = {
        dateRange: {
          start: '2026-01-01T00:00:00Z',
          end: '2026-12-31T23:59:59Z',
        },
      };

      const result = await converter.processGellishQuery(
        [],
        1,
        10,
        filterOptions,
      );

      expect(result.query).toContain('$startDate');
      expect(result.query).toContain('$endDate');
      expect(result.params.startDate).toBe('2026-01-01');
      expect(result.params.endDate).toBe('2026-12-31');
    });

    describe('Text search filtering', () => {
      it('should generate ILIKE clause for contains mode (default)', async () => {
        const filterOptions = {
          search: {
            field: 'lh_object_name' as const,
            term: 'pump',
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        expect(result.query).toContain('f.lh_object_name ILIKE $searchTerm');
        expect(result.params.searchTerm).toBe('%pump%');
      });

      it('should generate ILIKE clause for contains mode explicitly', async () => {
        const filterOptions = {
          search: {
            field: 'rh_object_name' as const,
            term: 'motor',
            mode: 'contains' as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        expect(result.query).toContain('f.rh_object_name ILIKE $searchTerm');
        expect(result.params.searchTerm).toBe('%motor%');
      });

      it('should generate ILIKE clause for prefix mode', async () => {
        const filterOptions = {
          search: {
            field: 'lh_object_name' as const,
            term: 'centi',
            mode: 'prefix' as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        expect(result.query).toContain('f.lh_object_name ILIKE $searchTerm');
        expect(result.params.searchTerm).toBe('centi%');
      });

      it('should generate ILIKE clause for fuzzy mode', async () => {
        const filterOptions = {
          search: {
            field: 'rel_type_name' as const,
            term: 'spec',
            mode: 'fuzzy' as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        expect(result.query).toContain('f.rel_type_name ILIKE $searchTerm');
        // Fuzzy: %s%p%e%c%
        expect(result.params.searchTerm).toBe('%s%p%e%c%');
      });

      it('should escape special ILIKE characters in search term', async () => {
        const filterOptions = {
          search: {
            field: 'lh_object_name' as const,
            term: '100%_test',
            mode: 'contains' as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        // % and _ should be escaped with backslash
        expect(result.params.searchTerm).toBe('%100\\%\\_test%');
      });

      it('should combine text search with GEL query constraints', async () => {
        const statements = [
          {
            fact_uid: 999,
            lh_object_uid: 101,
            rel_type_uid: 1190,
            rh_object_uid: 1, // Placeholder
          },
        ];
        const filterOptions = {
          search: {
            field: 'rh_object_name' as const,
            term: 'pump',
            mode: 'contains' as const,
          },
        };

        const result = await converter.processGellishQuery(
          statements,
          1,
          10,
          filterOptions,
        );

        // Should have both GEL constraints AND text search
        expect(result.query).toContain('WITH RECURSIVE');
        expect(result.query).toContain('lh0_descendants');
        expect(result.query).toContain('f.rh_object_name ILIKE $searchTerm');
        expect(result.params.searchTerm).toBe('%pump%');
      });

      it('should combine text search with other filters', async () => {
        const filterOptions = {
          collections: [500001],
          search: {
            field: 'lh_object_name' as const,
            term: 'valve',
            mode: 'prefix' as const,
          },
        };

        const result = await converter.processGellishQuery(
          [],
          1,
          10,
          filterOptions,
        );

        // Should have both collection and text search filters
        expect(result.query).toContain('f.collection_uid = ANY($collections)');
        expect(result.query).toContain('f.lh_object_name ILIKE $searchTerm');
        expect(result.params.collections).toEqual([500001]);
        expect(result.params.searchTerm).toBe('valve%');
      });
    });
  });

  describe('Boolean OR Operators (Task 2.3)', () => {
    describe('OR Statements (| operator)', () => {
      it('should generate OR clause for two statement alternatives', async () => {
        // GEL: 101 > 1190 > 201 | 102 > 1191 > 202
        const parserResult = {
          type: 'or_statements' as const,
          content: [
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 998,
                  lh_object_uid: 101,
                  rel_type_uid: 1190,
                  rh_object_uid: 201,
                },
              ],
            },
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 999,
                  lh_object_uid: 102,
                  rel_type_uid: 1191,
                  rh_object_uid: 202,
                },
              ],
            },
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        // Should have OR in the WHERE clause
        expect(result.query).toContain(' OR ');
        // Should have CTEs for both alternatives
        expect(result.query).toContain('lh0_descendants');
        expect(result.query).toContain('lh1000_descendants');
      });

      it('should handle multiple facts per alternative with AND', async () => {
        // GEL: (101 > 1190 > 1.? AND 1.? > 5935 > 40043) | (102 > 1191 > 201)
        const parserResult = {
          type: 'or_statements' as const,
          content: [
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 997,
                  lh_object_uid: 101,
                  rel_type_uid: 1190,
                  rh_object_uid: 2, // Placeholder
                },
                {
                  fact_uid: 998,
                  lh_object_uid: 2, // Reference placeholder
                  rel_type_uid: 5935,
                  rh_object_uid: 40043,
                },
              ],
            },
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 999,
                  lh_object_uid: 102,
                  rel_type_uid: 1191,
                  rh_object_uid: 201,
                },
              ],
            },
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        // Should have OR between the two alternatives
        expect(result.query).toContain(' OR ');
        // First alternative should have AND between its two facts
        expect(result.query).toContain(' AND ');
      });
    });

    describe('OR Blocks (|| operator)', () => {
      it('should generate UNION for two blocks', async () => {
        // GEL: 101 > 1190 > 201 || 102 > 1191 > 202
        const parserResult = {
          type: 'or_blocks' as const,
          content: [
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 998,
                  lh_object_uid: 101,
                  rel_type_uid: 1190,
                  rh_object_uid: 201,
                },
              ],
            },
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 999,
                  lh_object_uid: 102,
                  rel_type_uid: 1191,
                  rh_object_uid: 202,
                },
              ],
            },
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        // Should use UNION
        expect(result.query).toContain('UNION');
        // Each block should be wrapped in parentheses
        expect(result.query).toMatch(/\([\s\S]*SELECT f\.\*[\s\S]*\)/);
      });

      it('should handle blocks with multiple statements', async () => {
        // GEL: (101 > 1190 > 1.? AND 1.? > 5935 > 40043) || (102 > 1191 > 201)
        const parserResult = {
          type: 'or_blocks' as const,
          content: [
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 997,
                  lh_object_uid: 101,
                  rel_type_uid: 1190,
                  rh_object_uid: 2,
                },
                {
                  fact_uid: 998,
                  lh_object_uid: 2,
                  rel_type_uid: 5935,
                  rh_object_uid: 40043,
                },
              ],
            },
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 999,
                  lh_object_uid: 102,
                  rel_type_uid: 1191,
                  rh_object_uid: 201,
                },
              ],
            },
          ],
        };

        const result = await converter.processParserResult(parserResult, 1, 10);

        // Should use UNION
        expect(result.query).toContain('UNION');
        // First block should have placeholder CTE
        expect(result.query).toContain('placeholder_2');
      });

      it('should apply pagination to final UNION result', async () => {
        const parserResult = {
          type: 'or_blocks' as const,
          content: [
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 998,
                  lh_object_uid: 101,
                  rel_type_uid: 1190,
                  rh_object_uid: 201,
                },
              ],
            },
            {
              type: 'facts' as const,
              content: [
                {
                  fact_uid: 999,
                  lh_object_uid: 102,
                  rel_type_uid: 1191,
                  rh_object_uid: 202,
                },
              ],
            },
          ],
        };

        const result = await converter.processParserResult(parserResult, 2, 20);

        // Pagination should be at the end (after UNION)
        expect(result.params.pageSize).toBe(20);
        expect(result.params.offset).toBe(20); // page 2, offset = (2-1) * 20
        // LIMIT/OFFSET should appear after UNION
        expect(result.query).toMatch(/UNION[\s\S]*LIMIT/);
      });
    });
  });
});
