import { Test, TestingModule } from '@nestjs/testing';
import { GellishBaseService } from '../gellish-base.service';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { CacheService } from '../../cache/cache.service';
import { KindsService } from '../../kinds/kinds.service';
import { LinearizationService } from '../../linearization/linearization.service';

/**
 * Tests for collection-scoping on previously unguarded WS read handlers (issue #629).
 *
 * Verifies that:
 * 1. Empty visibleCollections returns early (default-deny)
 * 2. Populated visibleCollections passes the array to SQL queries
 * 3. null visibleCollections bypasses filtering (internal callers)
 */
describe('Collection scoping — unguarded WS handler methods (#629)', () => {
  let gellishBaseService: GellishBaseService;
  let kindsService: KindsService;
  let linearizationService: LinearizationService;
  let graphService: GraphServicePg;

  const mockEntities = [
    { uid: 1001, name: 'Entity A' },
    { uid: 1002, name: 'Entity B' },
  ];

  const mockFacts = [
    {
      fact_uid: 1,
      lh_object_uid: 1001,
      rel_type_uid: 1146,
      rh_object_uid: 730044,
      collection_uid: 500001,
    },
  ];

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GellishBaseService,
        KindsService,
        {
          provide: LinearizationService,
          useFactory: (graphSvc: GraphServicePg, gellishBase: GellishBaseService) => {
            return new LinearizationService(graphSvc, gellishBase);
          },
          inject: [GraphServicePg, GellishBaseService],
        },
        {
          provide: GraphServicePg,
          useValue: {
            execQuery: jest.fn().mockResolvedValue(mockFacts),
            transformResults: jest.fn((results) => results),
          },
        },
        {
          provide: CacheService,
          useValue: {
            allDescendantsOf: jest.fn().mockResolvedValue([]),
          },
        },
      ],
    }).compile();

    gellishBaseService = module.get<GellishBaseService>(GellishBaseService);
    kindsService = module.get<KindsService>(KindsService);
    linearizationService = module.get<LinearizationService>(LinearizationService);
    graphService = module.get<GraphServicePg>(GraphServicePg);
  });

  describe('getEntities', () => {
    beforeEach(() => {
      (graphService.execQuery as jest.Mock).mockResolvedValue(mockEntities);
    });

    it('should return empty array when visibleCollections is empty (default-deny)', async () => {
      const result = await gellishBaseService.getEntities([1001, 1002], []);

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it('should pass visibleCollections to SQL query when populated', async () => {
      await gellishBaseService.getEntities([1001], [500001, 500002]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[0]).toContain('collection_uid');
      expect(callArgs[1]).toEqual([[1001], [500001, 500002]]);
    });

    it('should bypass filtering when visibleCollections is null (internal)', async () => {
      await gellishBaseService.getEntities([1001], null);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[1]).toEqual([[1001], null]);
    });
  });

  describe('getSpecializationFacts', () => {
    it('should return empty array when visibleCollections is empty (default-deny)', async () => {
      const result = await gellishBaseService.getSpecializationFacts([1001], []);

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it('should pass visibleCollections to SQL query when populated', async () => {
      await gellishBaseService.getSpecializationFacts([1001], [500001]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[1]).toEqual(expect.arrayContaining([[500001]]));
    });

    it('should bypass filtering when visibleCollections is null (internal)', async () => {
      await gellishBaseService.getSpecializationFacts([1001], null);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[1]).toEqual(expect.arrayContaining([null]));
    });
  });

  describe('getCategory', () => {
    it('should return "anything" when visibleCollections is empty (default-deny)', async () => {
      const result = await gellishBaseService.getCategory(1001, []);

      expect(result).toBe('anything');
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it('should execute classification lookup when visibleCollections populated', async () => {
      (graphService.execQuery as jest.Mock).mockResolvedValue([]);
      const result = await gellishBaseService.getCategory(1001, [500001]);

      expect(graphService.execQuery).toHaveBeenCalled();
      // With no classification fact found, returns 'anything'
      expect(result).toBe('anything');
    });
  });

  describe('KindsService.getList', () => {
    it('should return empty when visibleCollections is empty (default-deny)', async () => {
      const result = await kindsService.getList('lh_object_name', 'ASC', 0, 10, []);

      expect(result).toEqual({ data: [], total: 0 });
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it('should pass visibleCollections to SQL queries when populated', async () => {
      (graphService.execQuery as jest.Mock)
        .mockResolvedValueOnce(mockFacts) // main query
        .mockResolvedValueOnce([{ total: 1 }]); // count query

      await kindsService.getList('lh_object_name', 'ASC', 0, 10, [500001]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(2);
      // Main query params: [pageSize, skip, visibleCollections]
      const mainCallArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(mainCallArgs[0]).toContain('collection_uid');
      expect(mainCallArgs[1]).toEqual([10, 0, [500001]]);
      // Count query params: [visibleCollections]
      const countCallArgs = (graphService.execQuery as jest.Mock).mock.calls[1];
      expect(countCallArgs[1]).toEqual([[500001]]);
    });
  });

  describe('LinearizationService.calculateLineage', () => {
    it('should return empty array when visibleCollections is empty (default-deny)', async () => {
      const result = await linearizationService.calculateLineage(1001, []);

      expect(result).toEqual([]);
      expect(graphService.execQuery).not.toHaveBeenCalled();
    });

    it('should pass visibleCollections as $3 to SQL query when populated', async () => {
      (graphService.execQuery as jest.Mock).mockResolvedValue([]);
      await linearizationService.calculateLineage(1001, [500001]);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      // Params: [uid, relTypes, visibleCollections]
      expect(callArgs[1]).toEqual([1001, [1146, 1726], [500001]]);
    });

    it('should bypass filtering when visibleCollections is null (internal)', async () => {
      (graphService.execQuery as jest.Mock).mockResolvedValue([]);
      await linearizationService.calculateLineage(1001, null);

      expect(graphService.execQuery).toHaveBeenCalledTimes(1);
      const callArgs = (graphService.execQuery as jest.Mock).mock.calls[0];
      expect(callArgs[1]).toEqual([1001, [1146, 1726], null]);
    });
  });
});
