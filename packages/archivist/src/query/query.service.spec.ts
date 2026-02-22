import { Test, TestingModule } from '@nestjs/testing';
import { QueryService } from './query.service';
import { GraphServicePg } from '../graph/graph.service.pg';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { GellishToSQLConverter } from './GellishToSQLConverter';
import { QueryResultProcessor } from './query-result-processor.service';

describe('QueryService', () => {
  let queryService: QueryService;
  let gellishToSQLConverter: GellishToSQLConverter;
  let graphServicePg: GraphServicePg;

  describe('PostgreSQL Query Execution', () => {
    beforeEach(async () => {
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          QueryService,
          {
            provide: GraphServicePg,
            useValue: {
              execQuery: jest.fn().mockResolvedValue([]),
            },
          },
          {
            provide: GellishBaseService,
            useValue: {
              getSpecializationFacts: jest.fn().mockResolvedValue([]),
              getClassificationFacts: jest.fn().mockResolvedValue([]),
            },
          },
          {
            provide: GellishToSQLConverter,
            useValue: {
              processParserResult: jest.fn().mockResolvedValue({
                query: 'SELECT * FROM facts LIMIT $pageSize OFFSET $offset',
                params: { pageSize: 10, offset: 0 },
              }),
              buildFilterOnlyQuery: jest.fn().mockReturnValue({
                query:
                  'SELECT * FROM facts ORDER BY created_at DESC LIMIT $pageSize OFFSET $offset',
                params: { pageSize: 20, offset: 0 },
              }),
            },
          },
          {
            provide: QueryResultProcessor,
            useValue: {
              processSQLResults: jest.fn().mockReturnValue({
                facts: [],
                variables: new Map(),
              }),
              resolveVariables: jest.fn().mockReturnValue([]),
            },
          },
        ],
      }).compile();

      queryService = module.get<QueryService>(QueryService);
      gellishToSQLConverter = module.get<GellishToSQLConverter>(
        GellishToSQLConverter,
      );
      graphServicePg = module.get<GraphServicePg>(GraphServicePg);
    });

    it('should be defined', () => {
      expect(queryService).toBeDefined();
    });

    it('should use SQL converter for queries', async () => {
      const parserResult = {
        type: 'facts' as const,
        content: [],
      };

      // Mock PostgreSQL to return empty results and count
      graphServicePg.execQuery = jest
        .fn()
        .mockResolvedValueOnce([]) // Query results
        .mockResolvedValueOnce([{ total: 0 }]); // Count results

      await queryService.interpretQuery(parserResult, 1, 10);

      // Should call SQL converter
      expect(gellishToSQLConverter.processParserResult).toHaveBeenCalled();
    });

    it('should execute PostgreSQL query via GraphServicePg', async () => {
      const parserResult = {
        type: 'facts' as const,
        content: [],
      };

      const mockFacts = [
        {
          fact_uid: 1001,
          lh_object_uid: 100,
          lh_object_name: 'Test Entity',
          rel_type_uid: 1146,
          rel_type_name: 'is a specialization of',
          rh_object_uid: 200,
          rh_object_name: 'Parent Entity',
        },
      ];

      // Mock PostgreSQL to return facts and count
      graphServicePg.execQuery = jest
        .fn()
        .mockResolvedValueOnce(mockFacts) // Query results
        .mockResolvedValueOnce([{ total: 1 }]); // Count results

      // Mock result processor to return the facts
      const queryResultProcessor = queryService['queryResultProcessor'];
      queryResultProcessor.processSQLResults = jest.fn().mockReturnValue({
        facts: mockFacts,
        variables: new Map(),
      });

      const result = await queryService.interpretQuery(parserResult, 1, 10);

      // Verify GraphServicePg was called
      expect(graphServicePg.execQuery).toHaveBeenCalled();
      expect(result.facts).toEqual(mockFacts);
      expect(result.totalCount).toBe(1);
    });

    it('should handle filter-only queries via PostgreSQL', async () => {
      // Mock PostgreSQL to return empty results and count
      graphServicePg.execQuery = jest
        .fn()
        .mockResolvedValueOnce([]) // Query results
        .mockResolvedValueOnce([{ total: 0 }]); // Count results

      const result = await queryService.executeWithFiltersOnly({});

      // Should call buildFilterOnlyQuery on SQL converter
      expect(gellishToSQLConverter.buildFilterOnlyQuery).toHaveBeenCalled();
      expect(graphServicePg.execQuery).toHaveBeenCalled();
      expect(result.facts).toEqual([]);
      expect(result.totalCount).toBe(0);
    });

    it('should convert named parameters to positional parameters', async () => {
      const parserResult = {
        type: 'facts' as const,
        content: [],
      };

      // Set up the mock to return a query with named params
      gellishToSQLConverter.processParserResult = jest.fn().mockResolvedValue({
        query:
          'SELECT * FROM facts WHERE lh_object_uid = $lhUid LIMIT $pageSize OFFSET $offset',
        params: { lhUid: 123, pageSize: 10, offset: 0 },
      });

      // Mock PostgreSQL responses
      graphServicePg.execQuery = jest
        .fn()
        .mockResolvedValueOnce([]) // Query results
        .mockResolvedValueOnce([{ total: 0 }]); // Count results

      await queryService.interpretQuery(parserResult, 1, 10);

      // Verify the query was converted to positional params
      const calls = (graphServicePg.execQuery as jest.Mock).mock.calls;
      expect(calls.length).toBeGreaterThan(0);

      // The first call should be the main query
      const [query, values] = calls[0];
      // Check that positional parameters are used ($1, $2, $3)
      expect(query).toMatch(/\$\d+/);
      expect(Array.isArray(values)).toBe(true);
    });

    it('should properly handle count query', async () => {
      const parserResult = {
        type: 'facts' as const,
        content: [],
      };

      graphServicePg.execQuery = jest
        .fn()
        .mockResolvedValueOnce([{ fact_uid: 1 }, { fact_uid: 2 }]) // Query results
        .mockResolvedValueOnce([{ total: 42 }]); // Count results

      const result = await queryService.interpretQuery(parserResult, 1, 10);

      expect(result.totalCount).toBe(42);
    });
  });
});
