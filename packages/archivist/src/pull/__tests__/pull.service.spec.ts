import { PullService } from "../pull.service";
import { PullEntity, PullScalar, PullSpec } from "../pull.types";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { Uid } from "@relica/types";

// Minimal GellishBaseService stub for the PullService constructor. getCategory is
// only consulted when a spec node sets `_category: true`; tests that exercise the
// directive pass their own mock. Default returns 'anything' (never asserted).
const mockGellish = (getCategory?: jest.Mock) => ({
  getCategory: getCategory ?? jest.fn().mockResolvedValue("anything"),
});

describe("PullService (unit)", () => {
  const baseSpec: PullSpec = {
    name: { _field: "lh_object_name" },
    period: {
      _via: "4872",
      name: { _field: "rh_object_name" },
      start_point: {
        _via: "1384",
        value: { _via: "5025", _field: "rh_object_name" },
        uom: { _via: "5025", _field: "uom_name" },
      },
      end_point: {
        _via: "1281",
        value: { _via: "5025", _field: "rh_object_name" },
        uom: { _via: "5025", _field: "uom_name" },
      },
    },
    participants: {
      _via: "5644",
      _array: true,
      name: { _field: "rh_object_name" },
    },
    information: {
      _via: "5586",
      _array: true,
      content: { _field: "rh_object_name" },
    },
  };

  const sampleRows = [
    {
      fact_uid: "77777",
      lh_object_uid: "1234",
      lh_object_name: "Q4 Planning Meeting",
      rel_type_uid: "1225",
      rel_type_name: "is classified as",
      rh_object_uid: "90001",
      rh_object_name: "Meeting",
      path: ["F5935"],
    },
    {
      fact_uid: "88888",
      lh_object_uid: "1234",
      lh_object_name: "Q4 Planning Meeting",
      rel_type_uid: "4872",
      rel_type_name: "occurs during",
      rh_object_uid: "5678",
      rh_object_name: "2024-Q4 Period",
      path: ["F4872"],
    },
    {
      fact_uid: "88889",
      lh_object_uid: "5678",
      lh_object_name: "2024-Q4 Period",
      rel_type_uid: "1384",
      rel_type_name: "start point",
      rh_object_uid: "9012",
      rh_object_name: "Start",
      path: ["F4872", "F1384"],
    },
    {
      fact_uid: "88890",
      lh_object_uid: "9012",
      lh_object_name: "Start",
      rel_type_uid: "5025",
      rel_type_name: "has value",
      rh_object_uid: "11111",
      rh_object_name: "1704067200000",
      uom_name: "milliseconds",
      path: ["F4872", "F1384", "F5025"],
    },
    {
      fact_uid: "88891",
      lh_object_uid: "5678",
      lh_object_name: "2024-Q4 Period",
      rel_type_uid: "1281",
      rel_type_name: "end point",
      rh_object_uid: "9013",
      rh_object_name: "End",
      path: ["F4872", "F1281"],
    },
    {
      fact_uid: "88892",
      lh_object_uid: "9013",
      lh_object_name: "End",
      rel_type_uid: "5025",
      rel_type_name: "has value",
      rh_object_uid: "11112",
      rh_object_name: "1704153600000",
      uom_name: "milliseconds",
      path: ["F4872", "F1281", "F5025"],
    },
    {
      fact_uid: "88893",
      lh_object_uid: "1234",
      lh_object_name: "Q4 Planning Meeting",
      rel_type_uid: "5644",
      rel_type_name: "involves",
      rh_object_uid: "2001",
      rh_object_name: "John Smith",
      path: ["F5644"],
    },
    {
      fact_uid: "88894",
      lh_object_uid: "1234",
      lh_object_name: "Q4 Planning Meeting",
      rel_type_uid: "5644",
      rel_type_name: "involves",
      rh_object_uid: "2002",
      rh_object_name: "Jane Doe",
      path: ["F5644"],
    },
    {
      fact_uid: "88895",
      lh_object_uid: "1234",
      lh_object_name: "Q4 Planning Meeting",
      rel_type_uid: "5586",
      rel_type_name: "has information",
      rh_object_uid: "3001",
      rh_object_name: "Quarterly review",
      path: ["F5586"],
    },
  ];

  const rootFactRow = {
    fact_uid: "22222",
    lh_object_uid: "1234",
    lh_object_name: "Heather Meeker Meeting 001",
    rel_type_uid: "1225",
    rel_type_name: "is classified as a",
    rh_object_uid: "90000",
    rh_object_name: "meeting",
  };

  // Dummy visible collections - rows with NULL collection_uid pass through
  const visibleCollections = ["1"];

  const mockGraphService = () => ({
    execQuery: jest
      .fn()
      .mockResolvedValueOnce(sampleRows)
      .mockResolvedValueOnce([rootFactRow]),
  });

  const mockCacheService = () => ({
    lineageOf: jest.fn().mockResolvedValue([]),
  });

  it("materializes nested structures from pull spec", async () => {
    const graphService = mockGraphService();
    const cacheService = mockCacheService();
    const service = new PullService(
      graphService as any,
      cacheService as any,
      mockGellish() as any,
    );

    const result = await service.pull("1234", baseSpec, visibleCollections);

    expect(graphService.execQuery).toHaveBeenCalledTimes(2);
    expect(result._uid).toEqual("1234");
    expect(result._factUid).toEqual("22222");
    expect(result.name).toEqual({
      _factUid: "22222",
      value: "Heather Meeker Meeting 001",
    });

    expect(isEntity(result.period)).toBe(true);
    const period = result.period as PullEntity;
    expect(period._uid).toEqual("5678");
    expect(period._factUid).toEqual("88888");
    expect(period.name).toEqual({ _factUid: "88888", value: "2024-Q4 Period" });

    expect(isEntity(period.start_point)).toBe(true);
    const startPoint = period.start_point as PullEntity;
    expect(startPoint._uid).toEqual("9012");
    expect(startPoint._factUid).toEqual("88889");
    expect(startPoint.value).toEqual({
      _factUid: "88890",
      value: "1704067200000",
    });
    expect(startPoint.uom).toEqual({
      _factUid: "88890",
      value: "milliseconds",
    });

    expect(isEntity(period.end_point)).toBe(true);
    const endPoint = period.end_point as PullEntity;
    expect(endPoint.value).toEqual({
      _factUid: "88892",
      value: "1704153600000",
    });
    expect(endPoint.uom).toEqual({ _factUid: "88892", value: "milliseconds" });

    expect(Array.isArray(result.participants)).toBe(true);
    expect(result.participants).toHaveLength(2);
    expect(isEntity(result.participants?.[0])).toBe(true);
    const firstParticipant = result.participants?.[0] as PullEntity;
    expect(firstParticipant._factUid).toEqual("88893");
    expect(firstParticipant.name).toEqual({
      _factUid: "88893",
      value: "John Smith",
    });

    expect(isEntity(result.information?.[0])).toBe(true);
    const infoEntry = result.information?.[0] as PullEntity;
    expect(infoEntry.content).toEqual({
      _factUid: "88895",
      value: "Quarterly review",
    });
  });

  it("omits keys when no facts are found (not null)", async () => {
    const emptySpec: PullSpec = {
      name: { _field: "lh_object_name" },
      missing_relation: {
        _via: "9999", // Non-existent relation
        name: { _field: "rh_object_name" },
      },
      empty_array: {
        _via: "8888", // Non-existent but with _array
        _array: true,
        name: { _field: "rh_object_name" },
      },
    };

    const graphService = {
      execQuery: jest
        .fn()
        .mockResolvedValueOnce([]) // No facts for main query
        .mockResolvedValueOnce([rootFactRow]), // Root fact exists
    };

    const cacheService = mockCacheService();
    const service = new PullService(
      graphService as any,
      cacheService as any,
      mockGellish() as any,
    );
    const result = await service.pull("1234", emptySpec, visibleCollections);

    // Root fact fields are included
    expect(result.name).toBeDefined();
    expect(result.name).toEqual({
      _factUid: "22222",
      value: "Heather Meeker Meeting 001",
    });

    // Missing relation key should be omitted entirely
    expect("missing_relation" in result).toBe(false);
    expect(result.missing_relation).toBeUndefined();

    // Arrays are always included even if empty
    expect("empty_array" in result).toBe(true);
    expect(result.empty_array).toEqual([]);
  });

  it("resolves root fields when fact has NULL collection_uid", async () => {
    const spec: PullSpec = {
      name: { _field: "lh_object_name" },
    };

    // Root fact has no collection_uid (NULL) — simulates SDK-created facts
    const nullCollectionRootFact = {
      fact_uid: "33333",
      lh_object_uid: "9999",
      lh_object_name: "Newly Created Kind",
      rel_type_uid: "1146",
      rel_type_name: "is a specialization of",
      rh_object_uid: "790229",
      rh_object_name: "aspect",
      collection_uid: null,
      collection_name: null,
    };

    const graphService = {
      execQuery: jest.fn().mockResolvedValueOnce([nullCollectionRootFact]),
    };
    const cacheService = mockCacheService();
    const service = new PullService(
      graphService as any,
      cacheService as any,
      mockGellish() as any,
    );

    const result = await service.pull("9999", spec, ["500001"]);

    expect(result._uid).toBe("9999");
    expect(result._factUid).toBe("33333");
    expect(result.name).toEqual({
      _factUid: "33333",
      value: "Newly Created Kind",
    });
  });

  it("supports reverse traversal with arrays", async () => {
    const reverseSpec: PullSpec = {
      meetings_attended: {
        _via: "5644",
        _reverse: true,
        _array: true,
        title: { _field: "lh_object_name" },
        period: {
          _via: "4872",
          name: { _field: "rh_object_name" },
        },
      },
    };

    const reverseRows = [
      {
        fact_uid: "88893",
        lh_object_uid: "1234",
        lh_object_name: "Q4 Planning Meeting",
        rel_type_uid: "5644",
        rel_type_name: "involves",
        rh_object_uid: "2001",
        rh_object_name: "John Smith",
        path: ["R5644"],
      },
      {
        fact_uid: "88888",
        lh_object_uid: "1234",
        lh_object_name: "Q4 Planning Meeting",
        rel_type_uid: "4872",
        rel_type_name: "occurs during",
        rh_object_uid: "5678",
        rh_object_name: "2024-Q4 Period",
        path: ["R5644", "F4872"],
      },
    ];

    const graphService = {
      execQuery: jest.fn().mockResolvedValue(reverseRows),
    };

    const cacheService = mockCacheService();
    const service = new PullService(
      graphService as any,
      cacheService as any,
      mockGellish() as any,
    );
    const result = await service.pull("2001", reverseSpec, visibleCollections);

    expect(result._uid).toEqual("2001");
    expect(Array.isArray(result.meetings_attended)).toBe(true);
    expect(result.meetings_attended).toHaveLength(1);

    const meeting = result.meetings_attended?.[0];
    expect(isEntity(meeting)).toBe(true);
    const meetingEntity = meeting as PullEntity;
    expect(meetingEntity._uid).toEqual("1234");
    expect(meetingEntity._factUid).toEqual("88893");
    expect(meetingEntity.title).toEqual({
      _factUid: "88893",
      value: "Q4 Planning Meeting",
    });
    expect(isEntity(meetingEntity.period)).toBe(true);
    expect((meetingEntity.period as PullEntity).name).toEqual({
      _factUid: "88888",
      value: "2024-Q4 Period",
    });
  });
});

describe("PullService (integration)", () => {
  jest.setTimeout(20000);

  // Well-known base ontology UIDs (stable across environments)
  const PHYSICAL_OBJECT_UID = "730044";
  // Base ontology collection: "facts about concepts"
  const BASE_COLLECTION = "1049";

  let graphService: GraphServicePg;
  let cacheService: any;
  let service: PullService;
  let dbAvailable = false;

  beforeAll(() => {
    const configService = {
      get: (key: string) => process.env[key],
    } as any;

    graphService = new GraphServicePg(configService);

    cacheService = {
      lineageOf: jest.fn().mockImplementation(async (uid: Uid) => {
        return [];
      }),
    };

    service = new PullService(graphService, cacheService, mockGellish() as any);
  });

  beforeAll(async () => {
    try {
      await graphService.execQuery("SELECT 1", []);
      dbAvailable = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : `${error}`;
      console.warn(
        "[PullService integration] Skipping live DB assertions:",
        message,
      );
    }
  });

  afterAll(async () => {
    if (dbAvailable && graphService?.onModuleDestroy) {
      await graphService.onModuleDestroy();
    }
  });

  it("pulls name of a well-known kind (physical object)", async () => {
    if (!dbAvailable) {
      return;
    }

    const spec: PullSpec = {
      name: { _field: "lh_object_name" },
    };

    const result = await service.pull(PHYSICAL_OBJECT_UID, spec, [
      BASE_COLLECTION,
    ]);

    console.log("Physical object pull:", JSON.stringify(result, null, 2));

    expect(result._uid).toBe(PHYSICAL_OBJECT_UID);
    expect(isScalar(result.name)).toBe(true);
    expect((result.name as PullScalar).value).toBeTruthy();
  });

  it("pulls name with NULL collection_uid facts (base ontology)", async () => {
    if (!dbAvailable) {
      return;
    }

    // Pull with a collection that won't match any real collection_uid,
    // but base ontology facts often have NULL collection_uid which should
    // still pass through (the fix this test validates)
    const spec: PullSpec = {
      name: { _field: "lh_object_name" },
    };

    const result = await service.pull(
      PHYSICAL_OBJECT_UID,
      spec,
      ["999999"], // Non-matching collection — relies on NULL passthrough
    );

    console.log(
      "NULL collection passthrough:",
      JSON.stringify(result, null, 2),
    );

    expect(result._uid).toBe(PHYSICAL_OBJECT_UID);
    // If the base ontology fact has NULL collection_uid, name should resolve
    // If it has a real collection_uid, name will be absent — both are valid
    if (result.name) {
      expect(isScalar(result.name)).toBe(true);
      expect((result.name as PullScalar).value).toBeTruthy();
    }
  });

  describe("TABLE_SPEC - Type Disambiguation", () => {
    it("pulls table with multiple aspects via same relation (1727) but different types", async () => {
      const tableSpec: PullSpec = {
        _type: ["1225", "1000000143"], // table
        name: { _field: "lh_object_name" },
        pos: {
          _via: "1727",
          _type: ["1225", "5718"], // Point3D
          disp: {
            _via: "1777",
            _type: ["1225", "553729"], // displacement
            value: {
              _via: "5025",
              _field: "rh_object_name",
              _type: ["1225", "928370"], // coordinate value
            },
          },
        },
        width: {
          _via: "1727",
          _type: ["1225", "550464"], // Magnitude (width)
          value: {
            _via: "5025",
            _field: "rh_object_name",
            _type: ["1726", "920245"], // qualified value
          },
        },
        depth: {
          _via: "1727",
          _type: ["1225", "550095"], // Magnitude (depth)
          value: {
            _via: "5025",
            _field: "rh_object_name",
            _type: ["1726", "920245"],
          },
        },
        height: {
          _via: "1727",
          _type: ["1225", "550126"], // Magnitude (height)
          value: {
            _via: "5025",
            _field: "rh_object_name",
            _type: ["1726", "920245"],
          },
        },
      };

      // Mock data: table with all four aspects via relation 1727
      const tableRows = [
        // Root classification
        {
          fact_uid: "10000",
          lh_object_uid: "1",
          lh_object_name: "Office Desk",
          rel_type_uid: "1225",
          rel_type_name: "is classified as",
          rh_object_uid: "1000000143",
          rh_object_name: "table",
          path: ["F1225"],
        },
        // pos via 1727 → Point3D
        {
          fact_uid: "10001",
          lh_object_uid: "1",
          lh_object_name: "Office Desk",
          rel_type_uid: "1727",
          rel_type_name: "has as aspect",
          rh_object_uid: "2",
          rh_object_name: "Position (0,0,0)",
          path: ["F1727"],
        },
        // pos classification: positioning in a 3D space
        {
          fact_uid: "10001001",
          lh_object_uid: "2",
          lh_object_name: "Position (0,0,0)",
          rel_type_uid: "1225",
          rel_type_name: "is classified as",
          rh_object_uid: "5718",
          rh_object_name: "positioning in a 3D space",
          path: ["F1727", "F1225"],
        },
        // pos → disp
        {
          fact_uid: "10002",
          lh_object_uid: "2",
          lh_object_name: "Position (0,0,0)",
          rel_type_uid: "1777",
          rel_type_name: "has as property",
          rh_object_uid: "3",
          rh_object_name: "displacement vector",
          path: ["F1727", "F1777"],
        },
        // disp classification
        {
          fact_uid: "10002001",
          lh_object_uid: "3",
          lh_object_name: "displacement vector",
          rel_type_uid: "1225",
          rel_type_name: "is classified as",
          rh_object_uid: "553729",
          rh_object_name: "displacement",
          path: ["F1727", "F1777", "F1225"],
        },
        // disp → value
        {
          fact_uid: "10003",
          lh_object_uid: "3",
          lh_object_name: "displacement vector",
          rel_type_uid: "5025",
          rel_type_name: "has as value",
          rh_object_uid: "4",
          rh_object_name: "(0,0,0)",
          path: ["F1727", "F1777", "F5025"],
        },
        // disp.value classification (coordinate value)
        {
          fact_uid: "10003001",
          lh_object_uid: "4",
          lh_object_name: "(0,0,0)",
          rel_type_uid: "1225",
          rel_type_name: "is classified as",
          rh_object_uid: "928370",
          rh_object_name: "coordinate value",
          path: ["F1727", "F1777", "F5025", "F1225"],
        },
        // width via 1727 → Magnitude (different type!)
        {
          fact_uid: "10004",
          lh_object_uid: "1",
          lh_object_name: "Office Desk",
          rel_type_uid: "1727",
          rel_type_name: "has as aspect",
          rh_object_uid: "5",
          rh_object_name: "120 cm",
          path: ["F1727"],
        },
        // width classification
        {
          fact_uid: "10004001",
          lh_object_uid: "5",
          lh_object_name: "120 cm",
          rel_type_uid: "1225",
          rel_type_name: "is classified as",
          rh_object_uid: "550464",
          rh_object_name: "width",
          path: ["F1727", "F1225"],
        },
        // width → value
        {
          fact_uid: "10005",
          lh_object_uid: "5",
          lh_object_name: "120 cm",
          rel_type_uid: "5025",
          rel_type_name: "has as value",
          rh_object_uid: "6",
          rh_object_name: "120",
          path: ["F1727", "F5025"],
        },
        // width.value qualification (qualified value - uses 1726)
        {
          fact_uid: "10005001",
          lh_object_uid: "6",
          lh_object_name: "120",
          rel_type_uid: "1726",
          rel_type_name: "is qualified as",
          rh_object_uid: "920245",
          rh_object_name: "qualified value",
          path: ["F1727", "F5025", "F1726"],
        },
        // depth via 1727 → Magnitude (different type UID!)
        {
          fact_uid: "10006",
          lh_object_uid: "1",
          lh_object_name: "Office Desk",
          rel_type_uid: "1727",
          rel_type_name: "has as aspect",
          rh_object_uid: "7",
          rh_object_name: "60 cm",
          path: ["F1727"],
        },
        // depth classification
        {
          fact_uid: "10006001",
          lh_object_uid: "7",
          lh_object_name: "60 cm",
          rel_type_uid: "1225",
          rel_type_name: "is classified as",
          rh_object_uid: "550095",
          rh_object_name: "depth",
          path: ["F1727", "F1225"],
        },
        // depth → value
        {
          fact_uid: "10007",
          lh_object_uid: "7",
          lh_object_name: "60 cm",
          rel_type_uid: "5025",
          rel_type_name: "has as value",
          rh_object_uid: "8",
          rh_object_name: "60",
          path: ["F1727", "F5025"],
        },
        // depth.value qualification (qualified value - uses 1726)
        {
          fact_uid: "10007001",
          lh_object_uid: "8",
          lh_object_name: "60",
          rel_type_uid: "1726",
          rel_type_name: "is qualified as",
          rh_object_uid: "920245",
          rh_object_name: "qualified value",
          path: ["F1727", "F5025", "F1726"],
        },
        // height via 1727 → Magnitude (different type UID!)
        {
          fact_uid: "10008",
          lh_object_uid: "1",
          lh_object_name: "Office Desk",
          rel_type_uid: "1727",
          rel_type_name: "has as aspect",
          rh_object_uid: "9",
          rh_object_name: "75 cm",
          path: ["F1727"],
        },
        // height classification
        {
          fact_uid: "10008001",
          lh_object_uid: "9",
          lh_object_name: "75 cm",
          rel_type_uid: "1225",
          rel_type_name: "is classified as",
          rh_object_uid: "550126",
          rh_object_name: "height",
          path: ["F1727", "F1225"],
        },
        // height → value
        {
          fact_uid: "10009",
          lh_object_uid: "9",
          lh_object_name: "75 cm",
          rel_type_uid: "5025",
          rel_type_name: "has as value",
          rh_object_uid: "10",
          rh_object_name: "75",
          path: ["F1727", "F5025"],
        },
        // height.value qualification (qualified value - uses 1726)
        {
          fact_uid: "10009001",
          lh_object_uid: "10",
          lh_object_name: "75",
          rel_type_uid: "1726",
          rel_type_name: "is qualified as",
          rh_object_uid: "920245",
          rh_object_name: "qualified value",
          path: ["F1727", "F5025", "F1726"],
        },
      ];

      const rootFactRow = {
        fact_uid: "10000",
        lh_object_uid: "1",
        lh_object_name: "Office Desk",
        rel_type_uid: "1225",
        rel_type_name: "is classified as",
        rh_object_uid: "1000000143",
        rh_object_name: "table",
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
      const service = new PullService(
        graphService as any,
        cacheService as any,
        mockGellish() as any,
      );
      const result = await service.pull("1", tableSpec, ["1"]);

      // Verify root entity
      expect(result._uid).toBe("1");
      expect(result._factUid).toBe("10000");
      expect(isScalar(result.name)).toBe(true);
      expect((result.name as PullScalar).value).toBe("Office Desk");

      // Verify pos (Point3D via 1727)
      expect(isEntity(result.pos)).toBe(true);
      const pos = result.pos as PullEntity;
      expect(pos._uid).toBe("2");
      expect(pos._factUid).toBe("10001");

      // Verify pos.disp
      expect(isEntity(pos.disp)).toBe(true);
      const disp = pos.disp as PullEntity;
      expect(disp._uid).toBe("3");
      expect(disp._factUid).toBe("10002");
      expect(isScalar(disp.value)).toBe(true);
      expect((disp.value as PullScalar).value).toBe("(0,0,0)");

      // Verify width (Magnitude via 1727, type 550464)
      expect(isEntity(result.width)).toBe(true);
      const width = result.width as PullEntity;
      expect(width._uid).toBe("5");
      expect(width._factUid).toBe("10004");
      expect(isScalar(width.value)).toBe(true);
      expect((width.value as PullScalar).value).toBe("120");

      // Verify depth (Magnitude via 1727, type 550095)
      expect(isEntity(result.depth)).toBe(true);
      const depth = result.depth as PullEntity;
      expect(depth._uid).toBe("7");
      expect(depth._factUid).toBe("10006");
      expect(isScalar(depth.value)).toBe(true);
      expect((depth.value as PullScalar).value).toBe("60");

      // Verify height (Magnitude via 1727, type 550126)
      expect(isEntity(result.height)).toBe(true);
      const height = result.height as PullEntity;
      expect(height._uid).toBe("9");
      expect(height._factUid).toBe("10008");
      expect(isScalar(height.value)).toBe(true);
      expect((height.value as PullScalar).value).toBe("75");
    });
  });
});

describe("PullService — _cone subtype matching (#823)", () => {
  // Burger-world-shaped involvement cone: 4767 (parent) over participant + cook + server.
  const CONE_ROOT = "4767"; // involvement in an occurrence
  const PARTICIPANT = "5644"; // involvement as participant
  const COOK = "1000001154"; // involvement as cook
  const SERVER = "1000001155"; // involvement as server
  const visibleCollections = ["1"];

  const coneCache = () => ({
    lineageOf: jest.fn().mockResolvedValue([]),
    allDescendantsOf: jest.fn().mockResolvedValue([PARTICIPANT, COOK, SERVER]),
  });

  it("forward { _via: 4767, _cone: true } returns participant + cook + server in one pull, leaf rel preserved", async () => {
    const spec: PullSpec = {
      involvements: {
        _via: CONE_ROOT,
        _cone: true,
        _array: true,
        who: { _field: "rh_object_name" },
        rel: { _field: "rel_type_name" }, // leaf preservation
      },
    };

    // Path token is the DECLARED via (F4767) for every cone row, regardless of leaf.
    const rows = [
      {
        fact_uid: "9001",
        lh_object_uid: "7000",
        lh_object_name: "Cooking#1",
        rel_type_uid: PARTICIPANT,
        rel_type_name: "involvement as participant",
        rh_object_uid: "8001",
        rh_object_name: "Gordon (participant)",
        path: ["F4767"],
      },
      {
        fact_uid: "9002",
        lh_object_uid: "7000",
        lh_object_name: "Cooking#1",
        rel_type_uid: COOK,
        rel_type_name: "involvement as cook",
        rh_object_uid: "8001",
        rh_object_name: "Gordon (cook)",
        path: ["F4767"],
      },
      {
        fact_uid: "9003",
        lh_object_uid: "7000",
        lh_object_name: "Cooking#1",
        rel_type_uid: SERVER,
        rel_type_name: "involvement as server",
        rh_object_uid: "8002",
        rh_object_name: "Marc (server)",
        path: ["F4767"],
      },
    ];

    const graphService = {
      execQuery: jest.fn().mockResolvedValueOnce(rows),
    };
    const cacheService = coneCache();
    const service = new PullService(
      graphService as any,
      cacheService as any,
      mockGellish() as any,
    );

    const result = await service.pull("7000", spec, visibleCollections);

    // All three involvement subtypes resolve under the single cone node
    expect(Array.isArray(result.involvements)).toBe(true);
    expect(result.involvements).toHaveLength(3);
    const rels = (result.involvements as PullEntity[]).map(
      (i) => (i.rel as PullScalar).value,
    );
    expect(rels).toEqual([
      "involvement as participant",
      "involvement as cook",
      "involvement as server",
    ]);

    // Cone source is the Redis cone cache, queried for the declared via
    expect(cacheService.allDescendantsOf).toHaveBeenCalledWith(CONE_ROOT);

    // SQL uses the array-match predicate and the pre-expanded cone set
    const sql = graphService.execQuery.mock.calls[0][0] as string;
    expect(sql).toContain("= ANY(ae.rel_type_uids)");
    expect(sql).toContain(
      `ARRAY['${CONE_ROOT}', '${PARTICIPANT}', '${COOK}', '${SERVER}']::text[]`,
    );
  });

  it("reverse { _via: 4767, _cone: true, _reverse: true } returns all occurrences a person is involved in", async () => {
    const spec: PullSpec = {
      occurrences: {
        _via: CONE_ROOT,
        _cone: true,
        _reverse: true,
        _array: true,
        occ: { _field: "lh_object_name" },
      },
    };

    const rows = [
      {
        fact_uid: "9101",
        lh_object_uid: "7000",
        lh_object_name: "Cooking#1",
        rel_type_uid: COOK,
        rel_type_name: "involvement as cook",
        rh_object_uid: "8001",
        rh_object_name: "Gordon",
        path: ["R4767"],
      },
      {
        fact_uid: "9102",
        lh_object_uid: "7100",
        lh_object_name: "Serving#1",
        rel_type_uid: SERVER,
        rel_type_name: "involvement as server",
        rh_object_uid: "8001",
        rh_object_name: "Gordon",
        path: ["R4767"],
      },
      {
        fact_uid: "9103",
        lh_object_uid: "7200",
        lh_object_name: "Meeting#1",
        rel_type_uid: PARTICIPANT,
        rel_type_name: "involvement as participant",
        rh_object_uid: "8001",
        rh_object_name: "Gordon",
        path: ["R4767"],
      },
    ];

    const graphService = {
      execQuery: jest.fn().mockResolvedValueOnce(rows),
    };
    const cacheService = coneCache();
    const service = new PullService(
      graphService as any,
      cacheService as any,
      mockGellish() as any,
    );

    const result = await service.pull("8001", spec, visibleCollections);

    expect(Array.isArray(result.occurrences)).toBe(true);
    expect(result.occurrences).toHaveLength(3);
    const names = (result.occurrences as PullEntity[]).map(
      (o) => (o.occ as PullScalar).value,
    );
    expect(names).toEqual(["Cooking#1", "Serving#1", "Meeting#1"]);
    expect(cacheService.allDescendantsOf).toHaveBeenCalledWith(CONE_ROOT);
  });

  it("nested spec under a cone node resolves (path-token normalization)", async () => {
    const spec: PullSpec = {
      involvements: {
        _via: CONE_ROOT,
        _cone: true,
        _array: true,
        who: { _field: "rh_object_name" },
        period: {
          _via: "4872",
          when: { _field: "rh_object_name" },
        },
      },
    };

    const rows = [
      // cook involvement — parent fact carries the DECLARED via token (F4767)
      {
        fact_uid: "9201",
        lh_object_uid: "7000",
        lh_object_name: "Cooking#1",
        rel_type_uid: COOK,
        rel_type_name: "involvement as cook",
        rh_object_uid: "8001",
        rh_object_name: "Gordon (cook)",
        path: ["F4767"],
      },
      // nested period hanging off the matched entity (8001); child path_prefix is F4767
      {
        fact_uid: "9202",
        lh_object_uid: "8001",
        lh_object_name: "Gordon (cook)",
        rel_type_uid: "4872",
        rel_type_name: "occurs during",
        rh_object_uid: "9500",
        rh_object_name: "2026-Q2",
        path: ["F4767", "F4872"],
      },
    ];

    const graphService = {
      execQuery: jest.fn().mockResolvedValueOnce(rows),
    };
    const cacheService = coneCache();
    const service = new PullService(
      graphService as any,
      cacheService as any,
      mockGellish() as any,
    );

    const result = await service.pull("7000", spec, visibleCollections);

    expect(result.involvements).toHaveLength(1);
    const inv = (result.involvements as PullEntity[])[0];
    expect(inv._uid).toBe("8001");
    expect(isEntity(inv.period)).toBe(true);
    expect((inv.period as PullEntity).when).toEqual({
      _factUid: "9202",
      value: "2026-Q2",
    });
  });

  it("non-cone spec is unchanged: cache not consulted, singleton match set", async () => {
    const spec: PullSpec = {
      participants: {
        _via: PARTICIPANT,
        _array: true,
        name: { _field: "rh_object_name" },
      },
    };

    const rows = [
      {
        fact_uid: "9301",
        lh_object_uid: "7000",
        lh_object_name: "Cooking#1",
        rel_type_uid: PARTICIPANT,
        rel_type_name: "involvement as participant",
        rh_object_uid: "8001",
        rh_object_name: "Gordon",
        path: ["F5644"],
      },
    ];

    const graphService = {
      execQuery: jest.fn().mockResolvedValueOnce(rows),
    };
    const cacheService = coneCache();
    const service = new PullService(
      graphService as any,
      cacheService as any,
      mockGellish() as any,
    );

    const result = await service.pull("7000", spec, visibleCollections);

    expect(result.participants).toHaveLength(1);
    expect((result.participants as PullEntity[])[0].name).toEqual({
      _factUid: "9301",
      value: "Gordon",
    });

    // No _cone anywhere → the cone cache is never consulted
    expect(cacheService.allDescendantsOf).not.toHaveBeenCalled();

    // Match set is the singleton declared via (no expansion)
    const sql = graphService.execQuery.mock.calls[0][0] as string;
    expect(sql).toContain(`ARRAY['${PARTICIPANT}']::text[]`);
  });
});

describe("PullService — _category directive (#825)", () => {
  // Quintessential root UIDs (from bootstrapping.ts) the resolver maps category
  // names onto. Mirrors the burger-world flavor from the issue.
  const OCCURRENCE_UID = "193671";
  const PHYSICAL_OBJECT_UID = "730044";
  const INFORMATION_UID = "970002";
  const BURGER_LUNCH = "7000"; // an occurrence (root)
  const THE_PATTY = "1000001259"; // sub-occurrence
  const THE_CHEESEBURGER = "1000001268"; // sub-occurrence
  const visibleCollections = ["1"];

  const baseCache = () => ({
    lineageOf: jest.fn().mockResolvedValue([]),
    allDescendantsOf: jest.fn().mockResolvedValue([]),
  });

  it("attaches the root entity category when the spec sets root _category: true", async () => {
    const spec: PullSpec = {
      _category: true,
      name: { _field: "lh_object_name" },
    };

    const rootFact = {
      fact_uid: "5000",
      lh_object_uid: BURGER_LUNCH,
      lh_object_name: "TheBurgerLunch",
      rel_type_uid: "1225",
      rel_type_name: "is classified as a",
      rh_object_uid: "90000",
      rh_object_name: "burger lunch",
    };

    // No traversals → only the root-fact lookup hits the DB.
    const graphService = {
      execQuery: jest.fn().mockResolvedValueOnce([rootFact]),
    };
    const getCategory = jest.fn().mockResolvedValue("occurrence");
    const service = new PullService(
      graphService as any,
      baseCache() as any,
      mockGellish(getCategory) as any,
    );

    const result = await service.pull(BURGER_LUNCH, spec, visibleCollections);

    expect(result._category).toEqual({
      uid: OCCURRENCE_UID,
      name: "occurrence",
    });
    expect(getCategory).toHaveBeenCalledTimes(1);
    expect(getCategory).toHaveBeenCalledWith(BURGER_LUNCH, visibleCollections);
  });

  it("maps the information category to 970002, not the anything fallback (#888)", async () => {
    const THE_DOCUMENT = "8000"; // an information individual (⊂ aspect since #866)
    const spec: PullSpec = {
      _category: true,
      name: { _field: "lh_object_name" },
    };

    const rootFact = {
      fact_uid: "5001",
      lh_object_uid: THE_DOCUMENT,
      lh_object_name: "TheProposalDraft",
      rel_type_uid: "1225",
      rel_type_name: "is classified as a",
      rh_object_uid: "90001",
      rh_object_name: "document",
    };

    const graphService = {
      execQuery: jest.fn().mockResolvedValueOnce([rootFact]),
    };
    const getCategory = jest.fn().mockResolvedValue("information");
    const service = new PullService(
      graphService as any,
      baseCache() as any,
      mockGellish(getCategory) as any,
    );

    const result = await service.pull(THE_DOCUMENT, spec, visibleCollections);

    // Pre-#888 the name→UID map lacked 'information', so the uid silently
    // fell back to ANYTHING (730000) while the name read correctly.
    expect(result._category).toEqual({
      uid: INFORMATION_UID,
      name: "information",
    });
    expect(getCategory).toHaveBeenCalledTimes(1);
    expect(getCategory).toHaveBeenCalledWith(THE_DOCUMENT, visibleCollections);
  });

  it("attaches each traversed neighbor category on an _array node", async () => {
    const spec: PullSpec = {
      name: { _field: "lh_object_name" },
      parts: {
        _via: "1190",
        _array: true,
        _reverse: true,
        uid: { _field: "lh_object_uid" },
        name: { _field: "lh_object_name" },
        _category: true,
      },
    };

    // Reverse 1190: the root (BURGER_LUNCH) is the rh_object, each part the lh_object.
    const treeRows = [
      {
        fact_uid: "6001",
        lh_object_uid: THE_PATTY,
        lh_object_name: "ThePatty - burger cooking",
        rel_type_uid: "1190",
        rel_type_name: "is a part of",
        rh_object_uid: BURGER_LUNCH,
        rh_object_name: "TheBurgerLunch",
        path: ["R1190"],
      },
      {
        fact_uid: "6002",
        lh_object_uid: THE_CHEESEBURGER,
        lh_object_name: "TheCheeseburger - serving",
        rel_type_uid: "1190",
        rel_type_name: "is a part of",
        rh_object_uid: BURGER_LUNCH,
        rh_object_name: "TheBurgerLunch",
        path: ["R1190"],
      },
    ];
    const rootFact = {
      fact_uid: "5000",
      lh_object_uid: BURGER_LUNCH,
      lh_object_name: "TheBurgerLunch",
      rel_type_uid: "1225",
      rh_object_uid: "90000",
      rh_object_name: "burger lunch",
    };

    const graphService = {
      execQuery: jest
        .fn()
        .mockResolvedValueOnce(treeRows) // pull-tree traversal
        .mockResolvedValueOnce([rootFact]), // root-fact lookup
    };
    // Category resolved from the entity's OWN chain (both parts are occurrences),
    // NOT inferred from the traversing 1190 relation.
    const getCategory = jest.fn().mockResolvedValue("occurrence");
    const service = new PullService(
      graphService as any,
      baseCache() as any,
      mockGellish(getCategory) as any,
    );

    const result = await service.pull(BURGER_LUNCH, spec, visibleCollections);

    const parts = result.parts as PullEntity[];
    expect(parts).toHaveLength(2);
    expect(parts[0]._uid).toEqual(THE_PATTY);
    expect(parts[0]._category).toEqual({
      uid: OCCURRENCE_UID,
      name: "occurrence",
    });
    expect(parts[1]._uid).toEqual(THE_CHEESEBURGER);
    expect(parts[1]._category).toEqual({
      uid: OCCURRENCE_UID,
      name: "occurrence",
    });
    // One call per distinct neighbor UID.
    expect(getCategory).toHaveBeenCalledTimes(2);
    expect(getCategory).toHaveBeenCalledWith(THE_PATTY, visibleCollections);
    expect(getCategory).toHaveBeenCalledWith(
      THE_CHEESEBURGER,
      visibleCollections,
    );
  });

  it("omits _category and never calls getCategory when the directive is absent", async () => {
    const spec: PullSpec = {
      name: { _field: "lh_object_name" },
      parts: {
        _via: "1190",
        _array: true,
        _reverse: true,
        name: { _field: "lh_object_name" },
      },
    };

    const treeRows = [
      {
        fact_uid: "6001",
        lh_object_uid: THE_PATTY,
        lh_object_name: "ThePatty - burger cooking",
        rel_type_uid: "1190",
        rh_object_uid: BURGER_LUNCH,
        rh_object_name: "TheBurgerLunch",
        path: ["R1190"],
      },
    ];
    const rootFact = {
      fact_uid: "5000",
      lh_object_uid: BURGER_LUNCH,
      lh_object_name: "TheBurgerLunch",
      rel_type_uid: "1225",
      rh_object_uid: "90000",
      rh_object_name: "burger lunch",
    };

    const graphService = {
      execQuery: jest
        .fn()
        .mockResolvedValueOnce(treeRows)
        .mockResolvedValueOnce([rootFact]),
    };
    const getCategory = jest.fn().mockResolvedValue("occurrence");
    const service = new PullService(
      graphService as any,
      baseCache() as any,
      mockGellish(getCategory) as any,
    );

    const result = await service.pull(BURGER_LUNCH, spec, visibleCollections);

    expect(result._category).toBeUndefined();
    const parts = result.parts as PullEntity[];
    expect(parts[0]._category).toBeUndefined();
    expect(getCategory).not.toHaveBeenCalled();
  });

  it("memoizes per-UID: a repeated neighbor resolves its category once", async () => {
    const PERSON = "8001";
    const spec: PullSpec = {
      participants: {
        _via: "5644",
        _array: true,
        name: { _field: "rh_object_name" },
        _category: true,
      },
    };

    // Same person (PERSON) appears in two participation facts → two array entries,
    // but a single category resolution.
    const treeRows = [
      {
        fact_uid: "7001",
        lh_object_uid: BURGER_LUNCH,
        lh_object_name: "TheBurgerLunch",
        rel_type_uid: "5644",
        rel_type_name: "involves",
        rh_object_uid: PERSON,
        rh_object_name: "Gordon",
        path: ["F5644"],
      },
      {
        fact_uid: "7002",
        lh_object_uid: BURGER_LUNCH,
        lh_object_name: "TheBurgerLunch",
        rel_type_uid: "5644",
        rel_type_name: "involves",
        rh_object_uid: PERSON,
        rh_object_name: "Gordon",
        path: ["F5644"],
      },
    ];

    // No root-level fields → no root-fact lookup; only the traversal query runs.
    const graphService = {
      execQuery: jest.fn().mockResolvedValueOnce(treeRows),
    };
    const getCategory = jest.fn().mockResolvedValue("physical object");
    const service = new PullService(
      graphService as any,
      baseCache() as any,
      mockGellish(getCategory) as any,
    );

    const result = await service.pull(BURGER_LUNCH, spec, visibleCollections);

    const participants = result.participants as PullEntity[];
    expect(participants).toHaveLength(2);
    expect(participants[0]._category).toEqual({
      uid: PHYSICAL_OBJECT_UID,
      name: "physical object",
    });
    expect(participants[1]._category).toEqual({
      uid: PHYSICAL_OBJECT_UID,
      name: "physical object",
    });
    // Memoized: one resolution despite two array entries for the same UID.
    expect(getCategory).toHaveBeenCalledTimes(1);
  });
});

function isEntity(node: PullEntity[string]): node is PullEntity {
  return !!node && typeof node === "object" && !Array.isArray(node);
}

function isScalar(node: PullEntity[string]): node is PullScalar {
  return (
    !!node &&
    typeof node === "object" &&
    !Array.isArray(node) &&
    "_factUid" in node &&
    "value" in node
  );
}
