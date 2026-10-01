import { SearchService } from '../search.service';
import {
  countIndividualsOfKindsQuery,
  individualsOfKindsQuery,
  textSearchQuery,
} from '../../graph/queries.pg';

// #1104: a picker restricted to a kind lists either the kind and its
// subtypes, or the individuals classified under them.
describe('SearchService pickers restricted to a kind', () => {
  let graph: { execQuery: jest.Mock; transformResult: jest.Mock };
  let cache: { allDescendantsOf: jest.Mock };
  let service: SearchService;

  const VISIBLE = [1049, 1000006985];

  beforeEach(() => {
    graph = {
      execQuery: jest.fn().mockResolvedValue([]),
      transformResult: jest.fn((row) => row),
    };
    cache = { allDescendantsOf: jest.fn().mockResolvedValue([]) };
    service = new SearchService(graph as any, cache as any);
  });

  const queryCalls = (query: string) =>
    graph.execQuery.mock.calls.filter(([sql]) => sql === query);

  describe('individuals-of', () => {
    it('queries the individuals of the kind and all its subtypes', async () => {
      cache.allDescendantsOf.mockResolvedValue([200, 300]);
      graph.execQuery.mockImplementation(async (sql) =>
        sql === countIndividualsOfKindsQuery
          ? [{ total: 1 }]
          : [{ fact_uid: 9, lh_object_uid: 7, rh_object_uid: 200 }],
      );

      const result = await service.searchGeneral(
        'bob',
        0,
        2,
        10,
        { type: 'individuals-of', uid: 100 },
        false,
        VISIBLE,
      );

      expect(cache.allDescendantsOf).toHaveBeenCalledWith(100);
      expect(queryCalls(individualsOfKindsQuery)[0][1]).toEqual([
        [100, 200, 300],
        'bob',
        '',
        VISIBLE,
        10,
        10,
      ]);
      expect(queryCalls(countIndividualsOfKindsQuery)[0][1]).toEqual([
        [100, 200, 300],
        'bob',
        '',
        VISIBLE,
      ]);
      expect(result).toEqual({
        facts: [{ fact_uid: 9, lh_object_uid: 7, rh_object_uid: 200 }],
        totalCount: 1,
      });
      expect(queryCalls(textSearchQuery)).toHaveLength(0);
    });

    it('includes the kind itself when it has no subtypes', async () => {
      await service.searchGeneral(
        '',
        0,
        1,
        10,
        { type: 'individuals-of', uid: 100 },
        false,
        VISIBLE,
      );

      expect(queryCalls(individualsOfKindsQuery)[0][1][0]).toEqual([100]);
    });

    it('lists every individual for 730000 "anything", without a cone', async () => {
      await service.searchGeneral(
        '',
        0,
        1,
        10,
        { type: 'individuals-of', uid: 730000 },
        false,
        VISIBLE,
      );

      expect(cache.allDescendantsOf).not.toHaveBeenCalled();
      expect(queryCalls(individualsOfKindsQuery)[0][1][0]).toBeNull();
    });

    it('leaves out the individuals of excluded kinds (#1122)', async () => {
      cache.allDescendantsOf.mockImplementation(async (uid: number) =>
        uid === 100 ? [200, 300] : [],
      );

      await service.searchGeneral(
        '',
        0,
        1,
        10,
        { type: 'individuals-of', uid: 100, exclude: [300] },
        false,
        VISIBLE,
      );

      expect(queryCalls(individualsOfKindsQuery)[0][1][0]).toEqual([100, 200]);
    });

    it('builds a cone for "anything" once kinds are excluded', async () => {
      cache.allDescendantsOf.mockImplementation(async (uid: number) =>
        uid === 730000 ? [100, 200] : [],
      );

      await service.searchGeneral(
        '',
        0,
        1,
        10,
        { type: 'individuals-of', uid: 730000, exclude: [200] },
        false,
        VISIBLE,
      );

      expect(queryCalls(individualsOfKindsQuery)[0][1][0]).toEqual([
        730000, 100,
      ]);
    });

    it('lists nothing when exclude leaves no kind', async () => {
      const result = await service.searchGeneral(
        '',
        0,
        1,
        10,
        { type: 'individuals-of', uid: 100, exclude: [100] },
        false,
        VISIBLE,
      );

      expect(result).toEqual({ facts: [], totalCount: 0 });
      expect(graph.execQuery).not.toHaveBeenCalled();
    });

    it('passes an empty term through, so the picker can browse', async () => {
      await service.searchGeneral(
        '',
        0,
        1,
        10,
        { type: 'individuals-of', uid: 100 },
        false,
        VISIBLE,
      );

      expect(queryCalls(individualsOfKindsQuery)[0][1][1]).toBe('');
    });

    it.each([
      ['empty', []],
      ['absent', undefined],
    ])(
      'lists nothing and queries nothing with an %s scope',
      async (_label, scope) => {
        const result = await service.searchGeneral(
          'bob',
          0,
          1,
          10,
          { type: 'individuals-of', uid: 100 },
          false,
          scope,
        );

        expect(result).toEqual({ facts: [], totalCount: 0 });
        expect(graph.execQuery).not.toHaveBeenCalled();
      },
    );
  });

  describe('constraint (kinds)', () => {
    it('lists the kind itself and its subtypes', async () => {
      cache.allDescendantsOf.mockResolvedValue([200, 300]);

      await service.searchGeneral(
        'car',
        0,
        1,
        10,
        { type: 'constraint', uid: 100 },
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][0]).toBe(textSearchQuery);
      expect(graph.execQuery.mock.calls[0][1].filterUIDs).toEqual([
        100, 200, 300,
      ]);
    });

    it('restricts a kind without subtypes to itself, not to nothing', async () => {
      await service.searchGeneral(
        'car',
        0,
        1,
        10,
        { type: 'constraint', uid: 100 },
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][1].filterUIDs).toEqual([100]);
    });

    it('leaves out each excluded kind and its subtypes (#1122)', async () => {
      const cones: Record<number, number[]> = {
        100: [200, 300, 400, 500],
        300: [400],
        500: [],
      };
      cache.allDescendantsOf.mockImplementation(
        async (uid: number) => cones[uid] ?? [],
      );

      await service.searchGeneral(
        'car',
        0,
        1,
        10,
        { type: 'constraint', uid: 100, exclude: [300, 500] },
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][1].filterUIDs).toEqual([100, 200]);
    });

    it('leaves out values on request (#1123)', async () => {
      cache.allDescendantsOf.mockResolvedValue([200]);

      await service.searchGeneral(
        'iso',
        0,
        1,
        10,
        { type: 'constraint', uid: 100, withoutValues: true },
        false,
        VISIBLE,
      );

      const [, params] = graph.execQuery.mock.calls[0];
      expect(params.relTypeUIDs).toEqual([1146, 1981, 1225]);
      expect(params.filterUIDs).toEqual([100, 200]);
    });

    it('lists values without the request', async () => {
      await service.searchGeneral(
        'iso',
        0,
        1,
        10,
        { type: 'constraint', uid: 100 },
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][1].relTypeUIDs).toEqual([
        1146, 1726, 1981, 1225,
      ]);
    });

    it('lists nothing when exclude leaves no kind, never everything', async () => {
      const result = await service.searchGeneral(
        'car',
        0,
        1,
        10,
        { type: 'constraint', uid: 100, exclude: [100] },
        false,
        VISIBLE,
      );

      expect(result).toEqual({ facts: [], totalCount: 0 });
      expect(graph.execQuery).not.toHaveBeenCalled();
    });

    it('stays unrestricted without a filter', async () => {
      await service.searchGeneral('car', 0, 1, 10, null, false, VISIBLE);

      expect(cache.allDescendantsOf).not.toHaveBeenCalled();
      expect(graph.execQuery.mock.calls[0][1].filterUIDs).toEqual([]);
    });
  });

  it.each([
    ['an unknown type', { type: 'subtypes', uid: 100 }],
    ['a string uid', { type: 'constraint', uid: '100' }],
    ['a missing uid', { type: 'individuals-of' }],
    ['a bare string', 'constraint'],
    ['a string in exclude', { type: 'constraint', uid: 100, exclude: ['200'] }],
    [
      'a string withoutValues',
      { type: 'constraint', uid: 100, withoutValues: 'yes' },
    ],
  ])('refuses %s before any lookup', async (_label, filter) => {
    await expect(
      service.searchGeneral('car', 0, 1, 10, filter, false, VISIBLE),
    ).rejects.toThrow('Invalid search filter');
    expect(cache.allDescendantsOf).not.toHaveBeenCalled();
    expect(graph.execQuery).not.toHaveBeenCalled();
  });
});
