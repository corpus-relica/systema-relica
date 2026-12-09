import { PushService, PushFactDraft } from "../push.service";
import { PullEntity, PullScalar, PullSpec } from "../pull.types";
import { isStoredUid, isTempUid } from "@relica/types";

const buildSpec = (): PullSpec => ({
  name: { _field: "lh_object_name" },
  period: {
    _via: "4872",
    name: { _field: "rh_object_name" },
    start_point: {
      _via: "1384",
      value: { _via: "5025", _field: "rh_object_name" },
      precision: { _via: "5025", _field: "uom_name" },
    },
  },
});

const buildSpecWithTypes = (): PullSpec => ({
  _type: ["1225", "520116"], // Meeting
  name: { _field: "lh_object_name" },
  period: {
    _via: "4872",
    _type: ["1225", "550226"], // Period
    name: { _field: "rh_object_name" },
    start_point: {
      _via: "1384",
      _type: ["1225", "550250"], // Point in Time
      name: { _field: "rh_object_name" },
      value: {
        _via: "5025",
        _type: ["1225", "1000000021"], // Unix time in milliseconds
        _field: "rh_object_name",
      },
      precision: {
        _via: "5025",
        _field: "uom_name",
      },
      precision_uid: {
        _via: "5025",
        _field: "uom_uid",
      },
    },
  },
});

describe("PushService", () => {
  const batchUids = (start: number) => {
    let counter = start;
    // UIDService hands out UIDs as text
    return (n = 1) => Array.from({ length: n }, () => String(counter++));
  };

  const mockUidService = {
    reserveUID: jest.fn().mockImplementation(batchUids(1000000000)),
    reserveEntityUID: jest.fn().mockImplementation(batchUids(1000000000)),
  } as any;

  beforeEach(() => {
    mockUidService.reserveUID.mockReset();
    mockUidService.reserveUID.mockImplementation(batchUids(1000000000));
    mockUidService.reserveEntityUID.mockReset();
    mockUidService.reserveEntityUID.mockImplementation(batchUids(1000000000));
  });

  it("refuses a spec with _recurse: a push writes the tree it is given (#1344)", async () => {
    const service = new PushService(mockUidService);

    await expect(
      service.scaffold(
        {
          name: { _field: "lh_object_name" },
          next: { _via: "1388", _recurse: true },
        },
        { _uid: "200", name: "beat" },
      ),
    ).rejects.toThrow(/_recurse is for pull only/);
  });

  it("generates scaffolded object with inline fact UIDs and draft facts", async () => {
    const service = new PushService(mockUidService);

    const payload = {
      _uid: "200",
      _factUid: "1200",
      name: "Q4 Planning Meeting",
      period: {
        _uid: "201",
        _factUid: "1201",
        name: "2024-Q4 Period",
        start_point: {
          _uid: "202",
          value: { _factUid: "1300", value: "1704067200000" },
          precision: { _factUid: "1300", value: "milliseconds" },
        },
      },
    };

    const result = await service.scaffold(buildSpec(), payload);

    expect(result.object._uid).toBe("200");
    expect(isScalar(result.object.name)).toBe(true);
    expect((result.object.name as PullScalar).value).toBe(
      "Q4 Planning Meeting",
    );

    expect(isEntity(result.object.period)).toBe(true);
    const period = result.object.period as PullEntity;
    expect(period._uid).toBe("201");
    expect((period.name as PullScalar).value).toBe("2024-Q4 Period");

    const start = period.start_point as PullEntity;
    expect(start._uid).toBe("202");
    expect((start.value as PullScalar).value).toBe("1704067200000");
    expect((start.precision as PullScalar).value).toBe("milliseconds");
    expect((start.value as PullScalar)._factUid).toEqual(
      (start.precision as PullScalar)._factUid,
    );

    // Facts include root field, relation, and scalar fact
    expect(result.facts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fact_uid: "1200",
          lh_object_uid: "200",
          lh_object_name: "Q4 Planning Meeting",
        }),
        expect.objectContaining({
          fact_uid: "1201",
          lh_object_uid: "200",
          rel_type_uid: "4872",
          rh_object_uid: "201",
        }),
        expect.objectContaining({
          fact_uid: "1300",
          lh_object_uid: "202",
          rel_type_uid: "5025",
          rh_object_name: "1704067200000",
          uom_name: "milliseconds",
        }),
      ]),
    );
  });

  it("generates classification facts for new entities with _type field (including scalars)", async () => {
    // Mock GraphService to return type names
    const mockGraphService = {
      execQuery: jest.fn().mockImplementation((query, params) => {
        const uid = params[0];
        const nameMap = {
          520116: "Meeting",
          550226: "Period",
          550250: "Point in Time",
          1000000021: "Unix timestamp in milliseconds",
        };
        if (nameMap[uid]) {
          return Promise.resolve([{ name: nameMap[uid] }]);
        }
        return Promise.resolve([]);
      }),
    };

    const service = new PushService(
      mockUidService,
      undefined,
      mockGraphService as any,
    );

    // Reset mock to return predictable UIDs
    let uidCounter = 1;
    mockUidService.reserveUID.mockImplementation(() => [String(uidCounter++)]);

    const payload = {
      _uid: "1",
      _factUid: "10",
      name: "Q4 Planning Meeting",
      period: {
        _uid: "2",
        _factUid: "11",
        name: "2024-Q4 Period",
        start_point: {
          _uid: "3",
          _factUid: "12",
          name: "2024-Q4 Period start point",
          value: "1704067205000",
          precision: "milliseconds",
          precision_uid: "1847",
        },
      },
    };

    const result = await service.scaffold(buildSpecWithTypes(), payload);

    console.log("RES");
    console.log(result);

    // Check that classification facts were generated
    const classificationFacts = result.facts.filter(
      (f) => f.rel_type_uid === "1225", // "is classified as" relation
    );

    // Root, period, start_point entity, and scalar value classifications
    expect(classificationFacts).toHaveLength(4);

    // Check root entity classification
    const rootClassification = classificationFacts.find(
      (f) => f.lh_object_uid === "1",
    );
    expect(rootClassification).toBeDefined();
    expect(rootClassification?.rh_object_uid).toBe("520116"); // Meeting kind
    expect(rootClassification?.rh_object_name).toBe("Meeting"); // Fetched from DB

    // Check period entity classification
    const periodClassification = classificationFacts.find(
      (f) => f.lh_object_uid === "2",
    );
    expect(periodClassification).toBeDefined();
    expect(periodClassification?.rh_object_uid).toBe("550226"); // Period kind
    expect(periodClassification?.rh_object_name).toBe("Period"); // Fetched from DB
    expect(periodClassification?.lh_object_name).toBe("2024-Q4 Period");

    // Check start_point entity classification
    const startClassification = classificationFacts.find(
      (f) => f.lh_object_uid === "3",
    );
    expect(startClassification).toBeDefined();
    expect(startClassification?.rh_object_uid).toBe("550250"); // Point in Time kind
    expect(startClassification?.rh_object_name).toBe("Point in Time"); // Fetched from DB
    expect(startClassification?.lh_object_name).toBe(
      "2024-Q4 Period start point",
    );

    // Check scalar value classification (placeholder UID resolved later)
    const scalarFact = result.facts.find(
      (f) => f.rel_type_uid === "5025" && f.rh_object_name === "1704067205000",
    );
    expect(scalarFact).toBeDefined();
    expect(isTempUid(scalarFact?.rh_object_uid)).toBe(true);
    const scalarClassification = classificationFacts.find(
      (f) => f.lh_object_uid === scalarFact?.rh_object_uid,
    );
    expect(scalarClassification).toBeDefined();
    expect(scalarClassification?.rh_object_uid).toBe("1000000021"); // Unix time in milliseconds kind
    expect(scalarClassification?.lh_object_name).toBe("1704067205000");

    const rootRelation = result.facts.find(
      (f) => f.rel_type_uid === "4872" && f.lh_object_uid === "1",
    );
    expect(rootRelation?.lh_object_name).toBe("Q4 Planning Meeting");
    expect(rootRelation?.rh_object_name).toBe("2024-Q4 Period");

    const periodRelation = result.facts.find(
      (f) => f.rel_type_uid === "1384" && f.lh_object_uid === "2",
    );
    expect(periodRelation?.lh_object_name).toBe("2024-Q4 Period");
    expect(periodRelation?.rh_object_name).toBe("2024-Q4 Period start point");
  });

  it("copies scalar name when value is sourced from rh_object_name", async () => {
    const service = new PushService(mockUidService);

    let uidCounter = 1;
    mockUidService.reserveUID.mockImplementation(() => [String(uidCounter++)]);

    const spec: PullSpec = {
      root: {
        _via: "1234",
        _type: ["1225", "999000"],
        measurement: {
          _via: "5025",
          _type: ["1225", "888000"],
          _field: "rh_object_name",
        },
      },
    } as unknown as PullSpec; // simplified spec for test

    const payload = {
      _uid: "1",
      root: {
        _uid: "2",
        measurement: "example-value",
      },
    };

    const result = await service.scaffold(spec, payload);

    const scalarFact = result.facts.find((f) => f.rel_type_uid === "5025");
    expect(scalarFact?.rh_object_name).toBe("example-value");

    const scalarClassification = result.facts.find(
      (f) =>
        f.rel_type_uid === "1225" &&
        f.lh_object_uid === scalarFact?.rh_object_uid,
    );
    expect(scalarClassification?.lh_object_name).toBe("example-value");
  });

  it("copies scalar name when value is sourced from lh_object_name", async () => {
    const service = new PushService(mockUidService);

    let uidCounter = 1;
    mockUidService.reserveUID.mockImplementation(() => [String(uidCounter++)]);

    const spec: PullSpec = {
      root: {
        _via: "2000",
        measurement: {
          _via: "3000",
          _type: ["1225", "777000"],
          _field: "lh_object_name",
        },
      },
    } as unknown as PullSpec;

    const payload = {
      _uid: "1",
      root: {
        _uid: "2",
        measurement: "left-side-name",
      },
    };

    const result = await service.scaffold(spec, payload);

    const scalarFact = result.facts.find((f) => f.rel_type_uid === "3000");
    expect(scalarFact?.lh_object_name).toBe("left-side-name");

    const classification = result.facts.find(
      (f) =>
        f.rel_type_uid === "1225" &&
        f.lh_object_uid === scalarFact?.rh_object_uid,
    );
    expect(classification?.lh_object_name).toBe("left-side-name");
  });

  it("does not generate classification facts for existing entities", async () => {
    const service = new PushService(mockUidService);

    const payload = {
      _uid: "1000",
      _factUid: "2000",
      name: "Existing Meeting",
      period: {
        _uid: "2000",
        _factUid: "2001",
        name: "Existing Period",
        start_point: {
          _uid: "3000",
          value: { _factUid: "2002", value: "1704067200000" },
          precision: { _factUid: "2002", value: "milliseconds" },
        },
      },
    };

    const result = await service.scaffold(buildSpecWithTypes(), payload);

    // Check that NO classification facts were generated for existing entities
    const classificationFacts = result.facts.filter(
      (f) => f.rel_type_uid === "1225", // "is classified as" relation
    );

    expect(classificationFacts).toHaveLength(0);
  });

  it("correctly handles isNew flag snapshot before UID resolution", async () => {
    const service = new PushService(mockUidService);

    const drafts: PushFactDraft[] = [
      {
        fact_uid: "1",
        lh_object_uid: "100",
        rel_type_uid: "1146",
        rh_object_uid: "200",
      }, // New
      {
        fact_uid: "99",
        lh_object_uid: "100",
        rel_type_uid: "1225",
        rh_object_uid: "300",
      }, // New
      {
        fact_uid: "100",
        lh_object_uid: "100",
        rel_type_uid: "5025",
        rh_object_uid: "400",
      }, // Existing
      {
        fact_uid: "500",
        lh_object_uid: "100",
        rel_type_uid: "5644",
        rh_object_uid: "600",
      }, // Existing
    ];

    // Mock UID resolution
    let realUidCounter = 1000000;
    mockUidService.reserveUID.mockImplementation((n = 1) =>
      Array.from({ length: n }, () => String(realUidCounter++)),
    );
    mockUidService.reserveEntityUID.mockImplementation((n = 1) =>
      Array.from({ length: n }, () => String(realUidCounter++)),
    );

    const prepared = await service.prepareDraftsForPersist(drafts);

    // Check that isNew flag was correctly captured BEFORE resolution
    expect(prepared[0].isNew).toBe(true); // Was 1
    expect(prepared[1].isNew).toBe(true); // Was 99
    expect(prepared[2].isNew).toBe(false); // Was 100
    expect(prepared[3].isNew).toBe(false); // Was 500

    // Check that UIDs were resolved but isNew flag preserved
    expect(isStoredUid(prepared[0].fact_uid)).toBe(true); // Resolved: no longer a temp UID
    expect(isStoredUid(prepared[1].fact_uid)).toBe(true); // Resolved
    expect(prepared[2].fact_uid).toBe("100"); // Unchanged
    expect(prepared[3].fact_uid).toBe("500"); // Unchanged
  });

  describe("TABLE_SPEC - Type Disambiguation", () => {
    it("handles multiple aspects via same relation (1727) with different target types", async () => {
      const service = new PushService(mockUidService);

      // TABLE_SPEC scenario: pos, width, depth, height all use relation 1727
      // but point to different types (5718, 550464, 550095, 550126)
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
          _type: ["1225", "550464"], // Magnitude
          value: {
            _via: "5025",
            _field: "rh_object_name",
            _type: ["1726", "920245"], // qualified value
          },
        },
        depth: {
          _via: "1727",
          _type: ["1225", "550095"], // Magnitude (different UID!)
          value: {
            _via: "5025",
            _field: "rh_object_name",
            _type: ["1726", "920245"],
          },
        },
        height: {
          _via: "1727",
          _type: ["1225", "550126"], // Magnitude (different UID!)
          value: {
            _via: "5025",
            _field: "rh_object_name",
            _type: ["1726", "920245"],
          },
        },
      };

      const payload = {
        _uid: "1",
        _factUid: "10",
        name: "Office Desk",
        pos: {
          _uid: "2",
          _factUid: "11",
          disp: {
            _uid: "3",
            _factUid: "12",
            value: "(0,0,0)",
          },
        },
        width: {
          _uid: "4",
          _factUid: "13",
          value: "120",
        },
        depth: {
          _uid: "5",
          _factUid: "14",
          value: "60",
        },
        height: {
          _uid: "6",
          _factUid: "15",
          value: "75",
        },
      };

      const result = await service.scaffold(tableSpec, payload);

      // Verify all four aspects are correctly scaffolded
      expect(result.object._uid).toBe("1");
      expect((result.object.name as PullScalar).value).toBe("Office Desk");

      // Check pos (Point3D via 1727)
      const pos = result.object.pos as PullEntity;
      expect(pos._uid).toBe("2");
      expect(pos.disp).toBeDefined();

      // Check width (Magnitude via 1727)
      const width = result.object.width as PullEntity;
      expect(width._uid).toBe("4");
      expect((width.value as PullScalar).value).toBe("120");

      // Check depth (Magnitude via 1727, different type UID)
      const depth = result.object.depth as PullEntity;
      expect(depth._uid).toBe("5");
      expect((depth.value as PullScalar).value).toBe("60");

      // Check height (Magnitude via 1727, different type UID)
      const height = result.object.height as PullEntity;
      expect(height._uid).toBe("6");
      expect((height.value as PullScalar).value).toBe("75");

      // Verify facts include all relationships
      const aspectFacts = result.facts.filter((f) => f.rel_type_uid === "1727");
      expect(aspectFacts).toHaveLength(4); // pos, width, depth, height

      // Verify each aspect fact points to correct entity
      const posFact = aspectFacts.find((f) => f.rh_object_uid === "2");
      expect(posFact).toBeDefined();
      expect(posFact?.lh_object_uid).toBe("1");

      const widthFact = aspectFacts.find((f) => f.rh_object_uid === "4");
      expect(widthFact).toBeDefined();

      const depthFact = aspectFacts.find((f) => f.rh_object_uid === "5");
      expect(depthFact).toBeDefined();

      const heightFact = aspectFacts.find((f) => f.rh_object_uid === "6");
      expect(heightFact).toBeDefined();
    });

    it("populates rh_object_name for existing entity references (UIDs >= 100)", async () => {
      // Mock GraphService to return entity names for existing entities
      const mockGraphService = {
        execQuery: jest.fn().mockImplementation((query, params) => {
          const uid = params[0];
          const nameMap = {
            1000000085: "Bedtime!", // Root event entity
            1000000073: "Bedtime! - period in time",
            1000000064: "Bedtime! - start point",
            1000000065: "Bedtime! - end point",
          };
          if (nameMap[uid]) {
            return Promise.resolve([{ name: nameMap[uid] }]);
          }
          return Promise.resolve([]);
        }),
        // Return a classification fact for the root entity so it can be updated
        findClassificationFact: jest.fn().mockImplementation((uid) => {
          if (uid === "1000000085") {
            return Promise.resolve({
              fact_uid: "2000000100",
              lh_object_uid: "1000000085",
              lh_object_name: "Bedtime!",
              rel_type_uid: "1225",
              rh_object_uid: "1000000022",
            });
          }
          return Promise.resolve(undefined);
        }),
        findFactByRelationship: jest.fn().mockResolvedValue(undefined),
        findFactByTripletAndField: jest.fn().mockResolvedValue(undefined),
        findFactByTriplet: jest.fn().mockResolvedValue(undefined),
      };

      const service = new PushService(
        mockUidService,
        undefined,
        mockGraphService as any,
      );

      // Scenario: Update an existing event (UID 1000000085) with existing nested entities
      // This simulates SDK updating an event's period with existing period/point entities
      const spec: PullSpec = {
        _type: ["1225", "1000000022"], // Event type
        name: { _field: "lh_object_name" },
        period: {
          _via: "4872",
          _type: ["1225", "2064"], // Period in time
          name: { _field: "rh_object_name" },
          start_point: {
            _via: "1384",
            _type: ["1225", "550023"], // Point in time
            name: { _field: "rh_object_name" },
            value: {
              _via: "5025",
              _field: "rh_object_name",
              _type: ["1726", "1000000023"], // Unix timestamp
            },
          },
          end_point: {
            _via: "1281",
            _type: ["1225", "550023"], // Point in time
            name: { _field: "rh_object_name" },
            value: {
              _via: "5025",
              _field: "rh_object_name",
              _type: ["1726", "1000000023"], // Unix timestamp
            },
          },
        },
      };

      const payload = {
        _uid: "1000000085", // Existing event entity
        name: "Bedtime!",
        period: {
          _uid: "1000000073", // Existing period entity (should have name resolved)
          start_point: {
            _uid: "1000000064", // Existing point entity (should have name resolved)
            value: 1756700000000,
          },
          end_point: {
            _uid: "1000000065", // Existing point entity (should have name resolved)
            value: 1756730000000,
          },
        },
      };

      const result = await service.scaffold(spec, payload);

      // Find the fact that relates event to period
      const eventToPeriodFact = result.facts.find(
        (f) => f.rel_type_uid === "4872" && f.rh_object_uid === "1000000073",
      );
      expect(eventToPeriodFact).toBeDefined();

      // ❌ THIS IS THE BUG: rh_object_name should be populated for existing entities
      // The fact references an existing entity (1000000073) but rh_object_name is empty
      expect(eventToPeriodFact?.rh_object_name).toBe(
        "Bedtime! - period in time",
      );

      // Find the fact that relates period to start_point
      const periodToStartFact = result.facts.find(
        (f) => f.rel_type_uid === "1384" && f.rh_object_uid === "1000000064",
      );
      expect(periodToStartFact).toBeDefined();
      expect(periodToStartFact?.rh_object_name).toBe("Bedtime! - start point");

      // Find the fact that relates period to end_point
      const periodToEndFact = result.facts.find(
        (f) => f.rel_type_uid === "1281" && f.rh_object_uid === "1000000065",
      );
      expect(periodToEndFact).toBeDefined();
      expect(periodToEndFact?.rh_object_name).toBe("Bedtime! - end point");

      // Also verify lh_object_name is set from the entityNames cache
      expect(eventToPeriodFact?.lh_object_name).toBe("Bedtime!");
      expect(periodToStartFact?.lh_object_name).toBe(
        "Bedtime! - period in time",
      );
      expect(periodToEndFact?.lh_object_name).toBe("Bedtime! - period in time");
    });

    it("generates classification facts when updating scalar values to new entities", async () => {
      // This test covers the scenario where an existing scalar value is changed
      // The fact exists but points to a new entity with a different value

      const mockGraphService = {
        execQuery: jest.fn().mockResolvedValue([{ name: "Test Entity" }]),
        findClassificationFact: jest
          .fn()
          .mockResolvedValue({ fact_uid: "1000", rh_object_uid: "1000000022" }),
        // Simulate existing fact with old value entity
        findFactByRelationship: jest
          .fn()
          .mockImplementation((lhUid, relUid) => {
            if (lhUid === "1000000064" && relUid === "5025") {
              return Promise.resolve({
                fact_uid: "2000000092",
                lh_object_uid: "1000000064",
                rel_type_uid: "5025",
                rh_object_uid: "1000000048", // OLD value entity
              });
            }
            return Promise.resolve(undefined);
          }),
        findFactByTripletAndField: jest.fn().mockResolvedValue(undefined), // New value doesn't exist
        findFactByTriplet: jest.fn().mockResolvedValue(undefined),
      };

      const service = new PushService(mockGraphService as any);

      const POINT_SPEC: PullSpec = {
        _type: ["1225", "550023"],
        name: { _field: "lh_object_name" },
        value: {
          _via: "5025",
          _field: "rh_object_name",
          _type: ["1726", "1000000023"], // Classification spec for time values
        },
      };

      const payload = {
        _uid: "1000000064", // Existing point entity
        value: "1756700000000", // NEW value (different from old)
      };

      const result = await service.scaffold(POINT_SPEC, payload);

      // Find the value fact
      const valueFact = result.facts.find(
        (f) => f.rel_type_uid === "5025" && f.lh_object_uid === "1000000064",
      );
      expect(valueFact).toBeDefined();
      expect(isTempUid(valueFact?.rh_object_uid)).toBe(true); // New entity (draft UID)

      // ✅ THE FIX: Classification fact should be generated for the NEW value entity
      // even though the VALUE FACT itself was existing (being updated)
      const classificationFact = result.facts.find(
        (f) =>
          f.lh_object_uid === valueFact?.rh_object_uid &&
          f.rel_type_uid === "1726",
      );
      expect(classificationFact).toBeDefined();
      expect(classificationFact?.rel_type_uid).toBe("1726"); // is a qualification of
      expect(classificationFact?.rh_object_uid).toBe("1000000023"); // time in milliseconds
    });
  });

  describe("Scalar value entity deduplication", () => {
    it("should reuse existing entity when scalar value matches classified entity", async () => {
      // Mock GraphService to return type names and simulate existing fact
      const mockGraphService = {
        execQuery: jest.fn().mockImplementation((query, params) => {
          const uid = params[0];
          const nameMap = {
            550003: "colour",
            1000000021: "Unix timestamp in milliseconds",
            1000000100: "Some Object Type",
          };
          if (nameMap[uid]) {
            return Promise.resolve([{ name: nameMap[uid] }]);
          }
          return Promise.resolve([]);
        }),
        // Return classification fact for root entity
        findClassificationFact: jest.fn().mockImplementation(async (uid) => {
          if (uid === "100") {
            return {
              fact_uid: "9000",
              lh_object_uid: "100",
              rel_type_uid: "1225",
              rh_object_uid: "1000000100",
            };
          }
          return undefined;
        }),
        // Simulate existing fact with OLD color value (red)
        findFactByRelationship: jest
          .fn()
          .mockImplementation(async (lhUid, relTypeUid) => {
            if (lhUid === "100" && relTypeUid === "5712") {
              return {
                fact_uid: "5000",
                lh_object_uid: "100",
                rel_type_uid: "5712",
                rh_object_uid: "551598", // Old "red" entity
                rh_object_name: "red",
              };
            }
            return undefined;
          }),
        // No fact with new value exists yet
        findFactByTripletAndField: jest.fn().mockResolvedValue(undefined),
      };

      // Mock GellishBaseService to return existing entity for "blue"
      const mockGellishBaseService = {
        findEntityByClassificationAndName: jest
          .fn()
          .mockImplementation((relationUid, typeUid, name) => {
            // Simulate existing "blue" entity with UID 551599
            if (typeUid === "550003" && name.toLowerCase() === "blue") {
              return Promise.resolve("551599");
            }
            return Promise.resolve(undefined);
          }),
      };

      const service = new PushService(
        mockUidService,
        undefined,
        mockGraphService as any,
        mockGellishBaseService as any,
      );

      // Reset mock to return predictable UIDs
      let uidCounter = 1;
      mockUidService.reserveUID.mockImplementation(() => [
        String(uidCounter++),
      ]);

      const spec: PullSpec = {
        _type: ["1225", "1000000100"], // Some object type
        name: { _field: "lh_object_name" },
        color: {
          _via: "5712", // has as aspect
          _type: ["1726", "550003"], // is a qualification of colour
          _field: "rh_object_name",
        },
      };

      const payload = {
        _uid: "100", // EXISTING object (UID > 99)
        _factUid: "10",
        name: "Object B",
        color: "blue", // Changing from "red" to "blue" - should reuse existing entity 551599
      };

      const result = await service.scaffold(spec, payload);

      // Verify findEntityByClassificationAndName was called with correct params
      expect(
        mockGellishBaseService.findEntityByClassificationAndName,
      ).toHaveBeenCalledWith(
        "1726", // is a qualification of
        "550003", // colour
        "blue",
      );

      // Find the color fact
      const colorFact = result.facts.find((f) => f.rel_type_uid === "5712");
      expect(colorFact).toBeDefined();

      // ✅ CORE ASSERTION: Should reuse existing entity UID 551599, not allocate new
      expect(colorFact?.rh_object_uid).toBe("551599");

      // ✅ CORE ASSERTION: Should NOT create classification fact for reused entity
      // Classification facts have lh_object_uid matching the entity being classified
      const classificationFact = result.facts.find(
        (f) => f.lh_object_uid === "551599" && f.rel_type_uid === "1726",
      );
      expect(classificationFact).toBeUndefined(); // No classification fact for reused entity

      // Verify the entity name is set correctly
      expect(colorFact?.rh_object_name).toBe("blue");
    });

    it("should allocate new UID when no matching classified entity exists", async () => {
      const mockGraphService = {
        execQuery: jest.fn().mockResolvedValue([{ name: "colour" }]),
        findFactByRelationship: jest.fn().mockResolvedValue(undefined),
      };

      // Mock GellishBaseService to return undefined (no existing entity)
      const mockGellishBaseService = {
        findEntityByClassificationAndName: jest
          .fn()
          .mockResolvedValue(undefined),
      };

      const service = new PushService(
        mockUidService,
        undefined,
        mockGraphService as any,
        mockGellishBaseService as any,
      );

      let uidCounter = 1;
      mockUidService.reserveUID.mockImplementation(() => [
        String(uidCounter++),
      ]);

      const spec: PullSpec = {
        _type: ["1225", "1000000100"],
        name: { _field: "lh_object_name" },
        color: {
          _via: "5712",
          _type: ["1726", "550003"],
          _field: "rh_object_name",
        },
      };

      const payload = {
        _uid: "1",
        _factUid: "10",
        name: "Object C",
        color: "purple", // No existing entity for "purple"
      };

      const result = await service.scaffold(spec, payload);

      // Find the color fact
      const colorFact = result.facts.find((f) => f.rel_type_uid === "5712");
      expect(colorFact).toBeDefined();

      // ✅ Should allocate NEW UID (a temp UID, "1" to "99")
      expect(isTempUid(colorFact?.rh_object_uid)).toBe(true);

      // ✅ SHOULD create classification fact for new entity
      const classificationFact = result.facts.find(
        (f) =>
          f.lh_object_uid === colorFact?.rh_object_uid &&
          f.rel_type_uid === "1726",
      );
      expect(classificationFact).toBeDefined();
      expect(classificationFact?.rh_object_uid).toBe("550003"); // colour
    });
  });

  describe("UIDs are text (#30)", () => {
    const spec: PullSpec = {
      name: { _field: "lh_object_name" },
      parts: { _via: "1190", _array: true, name: { _field: "rh_object_name" } },
    };

    it("keeps an existing thing's text _uid: it never becomes a new thing", async () => {
      const service = new PushService(mockUidService);
      const result = await service.scaffold(spec, {
        _uid: "1000000081",
        _factUid: "2000000001",
        parts: [{ _uid: "1000000090", _factUid: "2000000002", name: "wheel" }],
      });

      const part = (result.object.parts as PullEntity[])[0];
      expect(part._uid).toBe("1000000090");
      expect(part._factUid).toBe("2000000002");
      const link = result.facts.find((f) => f.rel_type_uid === "1190");
      expect(link).toMatchObject({
        fact_uid: "2000000002",
        lh_object_uid: "1000000081",
        rh_object_uid: "1000000090",
      });
    });

    it("hands out temp UIDs as text, past the ones the payload uses", async () => {
      const service = new PushService(mockUidService);
      const result = await service.scaffold(spec, {
        _uid: "5",
        parts: [{ name: "wheel" }, { name: "frame" }],
      });

      const parts = result.object.parts as PullEntity[];
      // "5" is taken by the root, so the allocator goes on from "6"
      expect(parts.map((p) => p._uid)).toEqual(["6", "8"]);
      expect(parts.map((p) => p._factUid)).toEqual(["7", "9"]);
      expect(result.facts.every((f) => isTempUid(f.fact_uid))).toBe(true);
    });

    it("carries a # number UID through as it is", async () => {
      const service = new PushService(mockUidService);
      const result = await service.scaffold(
        { value: { _via: "5025" } },
        {
          _uid: "1000000081",
          value: { _uid: "#34E-1", _factUid: "2000000007" },
        },
      );
      expect(result.facts[0]).toMatchObject({
        fact_uid: "2000000007",
        rel_type_uid: "5025",
        rh_object_uid: "#34E-1",
      });
    });

    it("refuses a _uid or _factUid sent as a number instead of making a new thing", async () => {
      const service = new PushService(mockUidService);
      await expect(
        service.scaffold(spec, { _uid: 1000000081 as any }),
      ).rejects.toThrow(/The root's _uid must be a UID as text/);
      await expect(
        service.scaffold(spec, {
          _uid: "1000000081",
          parts: [{ _uid: 1000000090, name: "wheel" }],
        }),
      ).rejects.toThrow(/Node 'parts': _uid must be a UID as text/);
      await expect(
        service.scaffold(spec, {
          _uid: "1000000081",
          parts: [{ _uid: "1000000090", _factUid: 2000000002, name: "wheel" }],
        }),
      ).rejects.toThrow(/Node 'parts': _factUid must be a UID as text/);
    });

    it("resolves temp UIDs to the text UIDs the UID service hands out", async () => {
      const service = new PushService(mockUidService);
      const resolved = await service.resolveTempUids([
        {
          fact_uid: "1",
          lh_object_uid: "2",
          rel_type_uid: "1225",
          rh_object_uid: "730044",
        },
      ]);
      expect(resolved[0]).toMatchObject({
        fact_uid: "1000000000",
        lh_object_uid: "1000000001",
        rh_object_uid: "730044",
      });
    });
  });
});

function isEntity(node: unknown): node is PullEntity {
  return !!node && typeof node === "object" && !Array.isArray(node);
}

function isScalar(node: unknown): node is PullScalar {
  return (
    !!node &&
    typeof node === "object" &&
    !Array.isArray(node) &&
    "_factUid" in node &&
    "value" in node
  );
}
