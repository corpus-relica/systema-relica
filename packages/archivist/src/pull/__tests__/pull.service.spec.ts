import { PullService } from '../pull.service';
import { PullEntity, PullNode, PullScalar, PullSpec } from '../pull.types';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { CacheService } from '../../cache/cache.service';

describe('PullService (unit)', () => {
  const baseSpec: PullSpec = {
    name: { _field: 'lh_object_name' },
    period: {
      _via: 4872,
      name: { _field: 'rh_object_name' },
      start_point: {
        _via: 1384,
        value: { _via: 5025, _field: 'rh_object_name' },
        uom: { _via: 5025, _field: 'uom_name' },
      },
      end_point: {
        _via: 1281,
        value: { _via: 5025, _field: 'rh_object_name' },
        uom: { _via: 5025, _field: 'uom_name' },
      },
    },
    participants: {
      _via: 5644,
      _array: true,
      name: { _field: 'rh_object_name' },
    },
    information: {
      _via: 5586,
      _array: true,
      content: { _field: 'rh_object_name' },
    },
  };

  const sampleRows = [
    {
      fact_uid: 77777,
      lh_object_uid: 1234,
      lh_object_name: 'Q4 Planning Meeting',
      rel_type_uid: 1225,
      rel_type_name: 'is classified as',
      rh_object_uid: 90001,
      rh_object_name: 'Meeting',
      path: ['F5935'],
    },
    {
      fact_uid: 88888,
      lh_object_uid: 1234,
      lh_object_name: 'Q4 Planning Meeting',
      rel_type_uid: 4872,
      rel_type_name: 'occurs during',
      rh_object_uid: 5678,
      rh_object_name: '2024-Q4 Period',
      path: ['F4872'],
    },
    {
      fact_uid: 88889,
      lh_object_uid: 5678,
      lh_object_name: '2024-Q4 Period',
      rel_type_uid: 1384,
      rel_type_name: 'start point',
      rh_object_uid: 9012,
      rh_object_name: 'Start',
      path: ['F4872', 'F1384'],
    },
    {
      fact_uid: 88890,
      lh_object_uid: 9012,
      lh_object_name: 'Start',
      rel_type_uid: 5025,
      rel_type_name: 'has value',
      rh_object_uid: 11111,
      rh_object_name: '1704067200000',
      uom_name: 'milliseconds',
      path: ['F4872', 'F1384', 'F5025'],
    },
    {
      fact_uid: 88891,
      lh_object_uid: 5678,
      lh_object_name: '2024-Q4 Period',
      rel_type_uid: 1281,
      rel_type_name: 'end point',
      rh_object_uid: 9013,
      rh_object_name: 'End',
      path: ['F4872', 'F1281'],
    },
    {
      fact_uid: 88892,
      lh_object_uid: 9013,
      lh_object_name: 'End',
      rel_type_uid: 5025,
      rel_type_name: 'has value',
      rh_object_uid: 11112,
      rh_object_name: '1704153600000',
      uom_name: 'milliseconds',
      path: ['F4872', 'F1281', 'F5025'],
    },
    {
      fact_uid: 88893,
      lh_object_uid: 1234,
      lh_object_name: 'Q4 Planning Meeting',
      rel_type_uid: 5644,
      rel_type_name: 'involves',
      rh_object_uid: 2001,
      rh_object_name: 'John Smith',
      path: ['F5644'],
    },
    {
      fact_uid: 88894,
      lh_object_uid: 1234,
      lh_object_name: 'Q4 Planning Meeting',
      rel_type_uid: 5644,
      rel_type_name: 'involves',
      rh_object_uid: 2002,
      rh_object_name: 'Jane Doe',
      path: ['F5644'],
    },
    {
      fact_uid: 88895,
      lh_object_uid: 1234,
      lh_object_name: 'Q4 Planning Meeting',
      rel_type_uid: 5586,
      rel_type_name: 'has information',
      rh_object_uid: 3001,
      rh_object_name: 'Quarterly review',
      path: ['F5586'],
    },
  ];

  const rootFactRow = {
    fact_uid: 22222,
    lh_object_uid: 1234,
    lh_object_name: 'Heather Meeker Meeting 001',
    rel_type_uid: 1225,
    rel_type_name: 'is classified as a',
    rh_object_uid: 90000,
    rh_object_name: 'meeting',
  };

  const mockGraphService = () => ({
    execQuery: jest
      .fn()
      .mockResolvedValueOnce(sampleRows)
      .mockResolvedValueOnce([rootFactRow]),
  });

  const mockCacheService = () => ({
    lineageOf: jest.fn().mockResolvedValue([]),
  });

  it('materializes nested structures from pull spec', async () => {
    const graphService = mockGraphService();
    const cacheService = mockCacheService();
    const service = new PullService(graphService as any, cacheService as any);

    const result = await service.pull(1234, baseSpec);

    expect(graphService.execQuery).toHaveBeenCalledTimes(2);
    expect(result._uid).toEqual(1234);
    expect(result._factUid).toEqual(22222);
    expect(result.name).toEqual({
      _factUid: 22222,
      value: 'Heather Meeker Meeting 001',
    });

    expect(isEntity(result.period)).toBe(true);
    const period = result.period as PullEntity;
    expect(period._uid).toEqual(5678);
    expect(period._factUid).toEqual(88888);
    expect(period.name).toEqual({ _factUid: 88888, value: '2024-Q4 Period' });

    expect(isEntity(period.start_point)).toBe(true);
    const startPoint = period.start_point as PullEntity;
    expect(startPoint._uid).toEqual(9012);
    expect(startPoint._factUid).toEqual(88889);
    expect(startPoint.value).toEqual({
      _factUid: 88890,
      value: '1704067200000',
    });
    expect(startPoint.uom).toEqual({ _factUid: 88890, value: 'milliseconds' });

    expect(isEntity(period.end_point)).toBe(true);
    const endPoint = period.end_point as PullEntity;
    expect(endPoint.value).toEqual({ _factUid: 88892, value: '1704153600000' });
    expect(endPoint.uom).toEqual({ _factUid: 88892, value: 'milliseconds' });

    expect(Array.isArray(result.participants)).toBe(true);
    expect(result.participants).toHaveLength(2);
    expect(isEntity(result.participants?.[0])).toBe(true);
    const firstParticipant = result.participants?.[0] as PullEntity;
    expect(firstParticipant._factUid).toEqual(88893);
    expect(firstParticipant.name).toEqual({
      _factUid: 88893,
      value: 'John Smith',
    });

    expect(isEntity(result.information?.[0])).toBe(true);
    const infoEntry = result.information?.[0] as PullEntity;
    expect(infoEntry.content).toEqual({
      _factUid: 88895,
      value: 'Quarterly review',
    });
  });

  it('omits keys when no facts are found (not null)', async () => {
    const emptySpec: PullSpec = {
      name: { _field: 'lh_object_name' },
      missing_relation: {
        _via: 9999, // Non-existent relation
        name: { _field: 'rh_object_name' },
      },
      empty_array: {
        _via: 8888, // Non-existent but with _array
        _array: true,
        name: { _field: 'rh_object_name' },
      },
    };

    const graphService = {
      execQuery: jest
        .fn()
        .mockResolvedValueOnce([]) // No facts for main query
        .mockResolvedValueOnce([rootFactRow]), // Root fact exists
    };

    const cacheService = mockCacheService();
    const service = new PullService(graphService as any, cacheService as any);
    const result = await service.pull(1234, emptySpec);

    // Root fact fields are included
    expect(result.name).toBeDefined();
    expect(result.name).toEqual({
      _factUid: 22222,
      value: 'Heather Meeker Meeting 001',
    });

    // Missing relation key should be omitted entirely
    expect('missing_relation' in result).toBe(false);
    expect(result.missing_relation).toBeUndefined();

    // Arrays are always included even if empty
    expect('empty_array' in result).toBe(true);
    expect(result.empty_array).toEqual([]);
  });

  it('supports reverse traversal with arrays', async () => {
    const reverseSpec: PullSpec = {
      meetings_attended: {
        _via: 5644,
        _reverse: true,
        _array: true,
        title: { _field: 'lh_object_name' },
        period: {
          _via: 4872,
          name: { _field: 'rh_object_name' },
        },
      },
    };

    const reverseRows = [
      {
        fact_uid: 88893,
        lh_object_uid: 1234,
        lh_object_name: 'Q4 Planning Meeting',
        rel_type_uid: 5644,
        rel_type_name: 'involves',
        rh_object_uid: 2001,
        rh_object_name: 'John Smith',
        path: ['R5644'],
      },
      {
        fact_uid: 88888,
        lh_object_uid: 1234,
        lh_object_name: 'Q4 Planning Meeting',
        rel_type_uid: 4872,
        rel_type_name: 'occurs during',
        rh_object_uid: 5678,
        rh_object_name: '2024-Q4 Period',
        path: ['R5644', 'F4872'],
      },
    ];

    const graphService = {
      execQuery: jest.fn().mockResolvedValue(reverseRows),
    };

    const cacheService = mockCacheService();
    const service = new PullService(graphService as any, cacheService as any);
    const result = await service.pull(2001, reverseSpec);

    expect(result._uid).toEqual(2001);
    expect(Array.isArray(result.meetings_attended)).toBe(true);
    expect(result.meetings_attended).toHaveLength(1);

    const meeting = result.meetings_attended?.[0];
    expect(isEntity(meeting)).toBe(true);
    const meetingEntity = meeting as PullEntity;
    expect(meetingEntity._uid).toEqual(1234);
    expect(meetingEntity._factUid).toEqual(88893);
    expect(meetingEntity.title).toEqual({
      _factUid: 88893,
      value: 'Q4 Planning Meeting',
    });
    expect(isEntity(meetingEntity.period)).toBe(true);
    expect((meetingEntity.period as PullEntity).name).toEqual({
      _factUid: 88888,
      value: '2024-Q4 Period',
    });
  });
});

describe('PullService (integration)', () => {
  jest.setTimeout(20000);

  const meetingSpec: PullSpec = {
    name: { _field: 'lh_object_name' },
    period: {
      _via: 4872,
      name: { _field: 'rh_object_name' },
      start_point: {
        _via: 1384,
        value: { _via: 5025, _field: 'rh_object_name' },
        uom: { _via: 5025, _field: 'uom_name' },
      },
      end_point: {
        _via: 1281,
        value: { _via: 5025, _field: 'rh_object_name' },
        uom: { _via: 5025, _field: 'uom_name' },
      },
    },
    participants: {
      _via: 5644,
      _array: true,
      name: { _field: 'rh_object_name' },
    },
    information: {
      _via: 5586,
      _array: true,
      name: { _field: 'rh_object_name' },
      content: { _field: 'full_definition' },
    },
  };

  let graphService: GraphServicePg;
  let cacheService: any;
  let service: PullService;
  let dbAvailable = false;

  beforeAll(() => {
    const configService = {
      get: (key: string) => process.env[key],
    } as any;

    graphService = new GraphServicePg(configService);

    // Mock CacheService for integration tests with realistic lineage data
    // Gellish hierarchy: man(990007) and woman(990013) are subtypes of person(990010)
    cacheService = {
      lineageOf: jest.fn().mockImplementation(async (uid: number) => {
        const lineageMap: Record<number, number[]> = {
          990007: [990010, 990001], // man -> person -> individual thing
          990013: [990010, 990001], // woman -> person -> individual thing
          990010: [990001], // person -> individual thing
        };
        return lineageMap[uid] || [];
      }),
    };

    service = new PullService(graphService, cacheService);
  });

  beforeAll(async () => {
    try {
      await graphService.execQuery('SELECT 1', []);
      dbAvailable = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : `${error}`;
      console.warn(
        '[PullService integration] Skipping live DB assertions:',
        message,
      );
    }
  });

  afterAll(async () => {
    if (dbAvailable && graphService?.onModuleDestroy) {
      await graphService.onModuleDestroy();
    }
  });

  it('retrieves meeting 1000000080 from live system', async () => {
    if (!dbAvailable) {
      return;
    }

    const targetUid = 1000000080;

    const result = await service.pull(targetUid, meetingSpec);

    console.log(result);

    expect(result._uid).toBe(targetUid);
    expect(result.name === null || isScalar(result.name)).toBe(true);
    expect(isEntity(result.period)).toBe(true);
    expect(Array.isArray(result.participants)).toBe(true);
  });

  it('retrieves meeting WITH _type constraints (real production spec)', async () => {
    if (!dbAvailable) {
      return;
    }

    const targetUid = 1000000080;

    // Real EVENT_SPEC from lightcone demo app with _type constraints
    const realEventSpec: PullSpec = {
      _type: [1225, 1000000022], // meeting
      name: { _field: 'lh_object_name' },
      period: {
        _via: 4872,
        _type: [1225, 2064], // period
        name: { _field: 'rh_object_name' },
        start_point: {
          _via: 1384,
          _type: [1225, 550023], // point in time
          name: { _field: 'rh_object_name' },
          value: {
            _via: 5025,
            _field: 'rh_object_name',
            _type: [1225, 1000000023],
          },
          precision: { _via: 5025, _field: 'uom_name' },
        },
        end_point: {
          _via: 1281,
          _type: [1225, 550023],
          name: { _field: 'rh_object_name' },
          value: {
            _via: 5025,
            _field: 'rh_object_name',
            _type: [1225, 1000000023],
          },
          precision: { _via: 5025, _field: 'uom_name' },
        },
      },
      participants: {
        _via: 5644,
        _type: [1225, 990010],
        _array: true,
        name: { _field: 'rh_object_name' },
      },
      information: {
        _via: 5586,
        _array: true,
        content: { _field: 'rh_object_name' },
        definition: {
          _via: 1726,
          value: { _field: 'full_definition' },
        },
      },
    };

    const result = await service.pull(targetUid, realEventSpec);

    console.log('EVENT WITH TYPE CONSTRAINTS:', JSON.stringify(result, null, 2));

    // These assertions will likely FAIL, reproducing the bug
    expect(result._uid).toBe(targetUid);
    expect(isScalar(result.name)).toBe(true);
    expect(isEntity(result.period)).toBe(true);

    // Bug: period should have start_point but my fix breaks it
    expect(result.period).toHaveProperty('start_point');
    expect(result.period).toHaveProperty('end_point');

    // Bug: participants array should not be empty
    expect(Array.isArray(result.participants)).toBe(true);
    if (Array.isArray(result.participants)) {
      expect(result.participants.length).toBeGreaterThan(0);
    }
  });

  describe('TABLE_SPEC - Type Disambiguation', () => {
    it('pulls table with multiple aspects via same relation (1727) but different types', async () => {
      const tableSpec: PullSpec = {
        _type: [1225, 1000000143], // table
        name: { _field: 'lh_object_name' },
        pos: {
          _via: 1727,
          _type: [1225, 5718], // Point3D
          disp: {
            _via: 1777,
            _type: [1225, 553729], // displacement
            value: {
              _via: 5025,
              _field: 'rh_object_name',
              _type: [1225, 928370], // coordinate value
            },
          },
        },
        width: {
          _via: 1727,
          _type: [1225, 550464], // Magnitude (width)
          value: {
            _via: 5025,
            _field: 'rh_object_name',
            _type: [1726, 920245], // qualified value
          },
        },
        depth: {
          _via: 1727,
          _type: [1225, 550095], // Magnitude (depth)
          value: {
            _via: 5025,
            _field: 'rh_object_name',
            _type: [1726, 920245],
          },
        },
        height: {
          _via: 1727,
          _type: [1225, 550126], // Magnitude (height)
          value: {
            _via: 5025,
            _field: 'rh_object_name',
            _type: [1726, 920245],
          },
        },
      };

      // Mock data: table with all four aspects via relation 1727
      const tableRows = [
        // Root classification
        {
          fact_uid: 10000,
          lh_object_uid: 1,
          lh_object_name: 'Office Desk',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as',
          rh_object_uid: 1000000143,
          rh_object_name: 'table',
          path: ['F1225'],
        },
        // pos via 1727 → Point3D
        {
          fact_uid: 10001,
          lh_object_uid: 1,
          lh_object_name: 'Office Desk',
          rel_type_uid: 1727,
          rel_type_name: 'has as aspect',
          rh_object_uid: 2,
          rh_object_name: 'Position (0,0,0)',
          path: ['F1727'],
        },
        // pos classification: positioning in a 3D space
        {
          fact_uid: 10001001,
          lh_object_uid: 2,
          lh_object_name: 'Position (0,0,0)',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as',
          rh_object_uid: 5718,
          rh_object_name: 'positioning in a 3D space',
          path: ['F1727', 'F1225'],
        },
        // pos → disp
        {
          fact_uid: 10002,
          lh_object_uid: 2,
          lh_object_name: 'Position (0,0,0)',
          rel_type_uid: 1777,
          rel_type_name: 'has as property',
          rh_object_uid: 3,
          rh_object_name: 'displacement vector',
          path: ['F1727', 'F1777'],
        },
        // disp classification
        {
          fact_uid: 10002001,
          lh_object_uid: 3,
          lh_object_name: 'displacement vector',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as',
          rh_object_uid: 553729,
          rh_object_name: 'displacement',
          path: ['F1727', 'F1777', 'F1225'],
        },
        // disp → value
        {
          fact_uid: 10003,
          lh_object_uid: 3,
          lh_object_name: 'displacement vector',
          rel_type_uid: 5025,
          rel_type_name: 'has as value',
          rh_object_uid: 4,
          rh_object_name: '(0,0,0)',
          path: ['F1727', 'F1777', 'F5025'],
        },
        // disp.value classification (coordinate value)
        {
          fact_uid: 10003001,
          lh_object_uid: 4,
          lh_object_name: '(0,0,0)',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as',
          rh_object_uid: 928370,
          rh_object_name: 'coordinate value',
          path: ['F1727', 'F1777', 'F5025', 'F1225'],
        },
        // width via 1727 → Magnitude (different type!)
        {
          fact_uid: 10004,
          lh_object_uid: 1,
          lh_object_name: 'Office Desk',
          rel_type_uid: 1727,
          rel_type_name: 'has as aspect',
          rh_object_uid: 5,
          rh_object_name: '120 cm',
          path: ['F1727'],
        },
        // width classification
        {
          fact_uid: 10004001,
          lh_object_uid: 5,
          lh_object_name: '120 cm',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as',
          rh_object_uid: 550464,
          rh_object_name: 'width',
          path: ['F1727', 'F1225'],
        },
        // width → value
        {
          fact_uid: 10005,
          lh_object_uid: 5,
          lh_object_name: '120 cm',
          rel_type_uid: 5025,
          rel_type_name: 'has as value',
          rh_object_uid: 6,
          rh_object_name: '120',
          path: ['F1727', 'F5025'],
        },
        // width.value qualification (qualified value - uses 1726)
        {
          fact_uid: 10005001,
          lh_object_uid: 6,
          lh_object_name: '120',
          rel_type_uid: 1726,
          rel_type_name: 'is qualified as',
          rh_object_uid: 920245,
          rh_object_name: 'qualified value',
          path: ['F1727', 'F5025', 'F1726'],
        },
        // depth via 1727 → Magnitude (different type UID!)
        {
          fact_uid: 10006,
          lh_object_uid: 1,
          lh_object_name: 'Office Desk',
          rel_type_uid: 1727,
          rel_type_name: 'has as aspect',
          rh_object_uid: 7,
          rh_object_name: '60 cm',
          path: ['F1727'],
        },
        // depth classification
        {
          fact_uid: 10006001,
          lh_object_uid: 7,
          lh_object_name: '60 cm',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as',
          rh_object_uid: 550095,
          rh_object_name: 'depth',
          path: ['F1727', 'F1225'],
        },
        // depth → value
        {
          fact_uid: 10007,
          lh_object_uid: 7,
          lh_object_name: '60 cm',
          rel_type_uid: 5025,
          rel_type_name: 'has as value',
          rh_object_uid: 8,
          rh_object_name: '60',
          path: ['F1727', 'F5025'],
        },
        // depth.value qualification (qualified value - uses 1726)
        {
          fact_uid: 10007001,
          lh_object_uid: 8,
          lh_object_name: '60',
          rel_type_uid: 1726,
          rel_type_name: 'is qualified as',
          rh_object_uid: 920245,
          rh_object_name: 'qualified value',
          path: ['F1727', 'F5025', 'F1726'],
        },
        // height via 1727 → Magnitude (different type UID!)
        {
          fact_uid: 10008,
          lh_object_uid: 1,
          lh_object_name: 'Office Desk',
          rel_type_uid: 1727,
          rel_type_name: 'has as aspect',
          rh_object_uid: 9,
          rh_object_name: '75 cm',
          path: ['F1727'],
        },
        // height classification
        {
          fact_uid: 10008001,
          lh_object_uid: 9,
          lh_object_name: '75 cm',
          rel_type_uid: 1225,
          rel_type_name: 'is classified as',
          rh_object_uid: 550126,
          rh_object_name: 'height',
          path: ['F1727', 'F1225'],
        },
        // height → value
        {
          fact_uid: 10009,
          lh_object_uid: 9,
          lh_object_name: '75 cm',
          rel_type_uid: 5025,
          rel_type_name: 'has as value',
          rh_object_uid: 10,
          rh_object_name: '75',
          path: ['F1727', 'F5025'],
        },
        // height.value qualification (qualified value - uses 1726)
        {
          fact_uid: 10009001,
          lh_object_uid: 10,
          lh_object_name: '75',
          rel_type_uid: 1726,
          rel_type_name: 'is qualified as',
          rh_object_uid: 920245,
          rh_object_name: 'qualified value',
          path: ['F1727', 'F5025', 'F1726'],
        },
      ];

      const rootFactRow = {
        fact_uid: 10000,
        lh_object_uid: 1,
        lh_object_name: 'Office Desk',
        rel_type_uid: 1225,
        rel_type_name: 'is classified as',
        rh_object_uid: 1000000143,
        rh_object_name: 'table',
      };

      const graphService = {
        execQuery: jest
          .fn()
          .mockResolvedValueOnce(tableRows)
          .mockResolvedValueOnce([rootFactRow]),
      };

      const cacheService = {
        lineageOf: jest.fn().mockResolvedValue([]),
      };
      const service = new PullService(graphService as any, cacheService as any);
      const result = await service.pull(1, tableSpec);

      // Verify root entity
      expect(result._uid).toBe(1);
      expect(result._factUid).toBe(10000);
      expect(isScalar(result.name)).toBe(true);
      expect((result.name as PullScalar).value).toBe('Office Desk');

      // Verify pos (Point3D via 1727)
      expect(isEntity(result.pos)).toBe(true);
      const pos = result.pos as PullEntity;
      expect(pos._uid).toBe(2);
      expect(pos._factUid).toBe(10001);

      // Verify pos.disp
      expect(isEntity(pos.disp)).toBe(true);
      const disp = pos.disp as PullEntity;
      expect(disp._uid).toBe(3);
      expect(disp._factUid).toBe(10002);
      expect(isScalar(disp.value)).toBe(true);
      expect((disp.value as PullScalar).value).toBe('(0,0,0)');

      // Verify width (Magnitude via 1727, type 550464)
      expect(isEntity(result.width)).toBe(true);
      const width = result.width as PullEntity;
      expect(width._uid).toBe(5);
      expect(width._factUid).toBe(10004);
      expect(isScalar(width.value)).toBe(true);
      expect((width.value as PullScalar).value).toBe('120');

      // Verify depth (Magnitude via 1727, type 550095)
      expect(isEntity(result.depth)).toBe(true);
      const depth = result.depth as PullEntity;
      expect(depth._uid).toBe(7);
      expect(depth._factUid).toBe(10006);
      expect(isScalar(depth.value)).toBe(true);
      expect((depth.value as PullScalar).value).toBe('60');

      // Verify height (Magnitude via 1727, type 550126)
      expect(isEntity(result.height)).toBe(true);
      const height = result.height as PullEntity;
      expect(height._uid).toBe(9);
      expect(height._factUid).toBe(10008);
      expect(isScalar(height.value)).toBe(true);
      expect((height.value as PullScalar).value).toBe('75');
    });
  });
});

function isEntity(node: PullNode | number | undefined): node is PullEntity {
  return !!node && typeof node === 'object' && !Array.isArray(node);
}

function isScalar(node: PullNode | number | undefined): node is PullScalar {
  return (
    !!node &&
    typeof node === 'object' &&
    !Array.isArray(node) &&
    '_factUid' in node &&
    'value' in node
  );
}
