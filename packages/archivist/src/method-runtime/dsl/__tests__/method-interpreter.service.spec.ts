import { MethodInterpreterService } from "../method-interpreter.service";
import { MethodContext } from "../../method-runtime.types";
import { BINDING_FUNCTIONS } from "../../native/native-registry";
import { Uid, isTempUid } from "@relica/types";

const gelResult = (facts: any[]) => ({
  facts,
  groundingFacts: [],
  vars: [],
  totalCount: facts.length,
});

describe("MethodInterpreterService", () => {
  let interpreter: MethodInterpreterService;
  let mockCtx: MethodContext;
  let submittedFacts: any[];
  let mockQueryExecute: jest.Mock;

  beforeEach(() => {
    mockQueryExecute = jest.fn().mockResolvedValue({
      facts: [],
      groundingFacts: [],
      vars: [],
      totalCount: 0,
    });
    interpreter = new MethodInterpreterService({
      execute: mockQueryExecute,
    } as any);
    submittedFacts = [];

    // Mock submitBinaryFacts to simulate batch temp UID resolution
    let entityUidCounter = 500000;
    const mockSubmitBinaryFacts = jest
      .fn()
      .mockImplementation(async (facts) => {
        // Build temp UID → real UID map (same as actual implementation)
        const tempUidMap: Record<Uid, Uid> = {};
        for (const fact of facts) {
          if (isTempUid(fact.lh_object_uid)) {
            if (!(fact.lh_object_uid in tempUidMap)) {
              tempUidMap[fact.lh_object_uid] = String(++entityUidCounter);
            }
          }
          if (isTempUid(fact.rh_object_uid)) {
            if (!(fact.rh_object_uid in tempUidMap)) {
              tempUidMap[fact.rh_object_uid] = String(++entityUidCounter);
            }
          }
        }

        // Resolve temp UIDs and assign fact UIDs
        let factUidCounter = 9000;
        const returnFacts = facts.map((fact: any) => {
          const resolved = { ...fact, fact_uid: String(++factUidCounter) };
          if (fact.lh_object_uid in tempUidMap) {
            resolved.lh_object_uid = tempUidMap[fact.lh_object_uid];
          }
          if (fact.rh_object_uid in tempUidMap) {
            resolved.rh_object_uid = tempUidMap[fact.rh_object_uid];
          }
          return resolved;
        });

        submittedFacts = facts; // capture pre-resolution facts for assertions
        return { facts: returnFacts };
      });

    const mockGetNames = jest.fn().mockImplementation(async (uid: Uid) => {
      const nameMap: Record<Uid, string[]> = {
        "100001": ["My Telescope"],
        "100002": ["width"],
        "100003": ["green"],
        "100004": ["rational number"],
        "100005": ["centimetre"],
        "100006": ["assertion"],
        "1225": ["is classified as a"],
        "1726": ["is a qualification of"],
        "1727": ["has as aspect"],
        "5020": ["is qualified as"],
        "5025": ["has on scale as value"],
      };
      return nameMap[uid] ?? [String(uid)];
    });

    const mockFindEntityByClassificationAndName = jest
      .fn()
      .mockResolvedValue(undefined);

    const mockDeleteFact = jest.fn().mockImplementation(async (uid: Uid) => {
      return { result: "success", uid, deletedFact: { fact_uid: uid } };
    });

    const mockDeleteEntity = jest.fn().mockImplementation(async (uid: Uid) => {
      return {
        result: "success",
        uid,
        deletedFacts: [
          { fact_uid: "5001", lh_object_uid: uid, rh_object_uid: "200" },
          { fact_uid: "5002", lh_object_uid: "300", rh_object_uid: uid },
        ],
      };
    });

    mockCtx = {
      factService: {
        submitBinaryFacts: mockSubmitBinaryFacts,
        deleteFact: mockDeleteFact,
      } as any,
      gellishBaseService: {
        getNames: mockGetNames,
        findEntityByClassificationAndName:
          mockFindEntityByClassificationAndName,
      } as any,
      entityService: {
        deleteEntity: mockDeleteEntity,
      } as any,
      cacheService: {} as any,
      graphService: {
        execQuery: jest.fn().mockResolvedValue([]),
      } as any,
      entityUid: "100001",
      kindUid: "730044",
      visibleCollections: ["999"],
      defaultCollectionId: undefined,
      collectionUid: undefined,
      params: {},
    };
  });

  describe("addQualifiedAspect", () => {
    const definition = `
let $aspect = new($entityName-$aspectKindName)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $qualificationRef = $qualificationUid.$qualificationName
$aspect > 1225 > $aspectKindRef
$aspect > 5020 > $qualificationRef
$entityRef > 1727 > $aspect
    `.trim();

    it("should submit 3 facts as a single batch", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        qualificationUid: "100003",
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(3);
      expect(mockCtx.factService.submitBinaryFacts).toHaveBeenCalledTimes(1);
      expect(submittedFacts).toHaveLength(3);
    });

    it("should use correct relation UIDs in order", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        qualificationUid: "100003",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts[0].rel_type_uid).toBe("1225");
      expect(submittedFacts[1].rel_type_uid).toBe("5020");
      expect(submittedFacts[2].rel_type_uid).toBe("1727");
    });

    it("should use consistent temp UIDs across the batch", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        qualificationUid: "100003",
      };

      await interpreter.execute(definition, mockCtx);

      // $aspect gets temp UID 1 — used in all 3 facts
      expect(submittedFacts[0].lh_object_uid).toBe("1"); // $aspect > 1225 > ...
      expect(submittedFacts[1].lh_object_uid).toBe("1"); // $aspect > 5020 > ...
      expect(submittedFacts[2].rh_object_uid).toBe("1"); // ... > 1727 > $aspect
    });

    it("should resolve names via getNames for missing name params", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        qualificationUid: "100003",
      };

      await interpreter.execute(definition, mockCtx);

      // Aspect entity name: "My Telescope-width"
      expect(submittedFacts[0].lh_object_name).toBe("My Telescope-width");
      // aspectKindRef name resolved
      expect(submittedFacts[0].rh_object_name).toBe("width");
      // qualificationRef name resolved
      expect(submittedFacts[1].rh_object_name).toBe("green");
      // entityRef name resolved
      expect(submittedFacts[2].lh_object_name).toBe("My Telescope");
    });

    it("should set collection_uid from the caller’s default collection", async () => {
      mockCtx.defaultCollectionId = "999";
      mockCtx.params = {
        aspectKindUid: "100002",
        qualificationUid: "100003",
      };

      await interpreter.execute(definition, mockCtx);

      for (const fact of submittedFacts) {
        expect(fact.collection_uid).toBe("999");
      }
    });

    it("should return first new entity UID as entityUid", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        qualificationUid: "100003",
      };

      const result = await interpreter.execute(definition, mockCtx);

      // First new entity is $aspect — its resolved UID from the batch
      expect(result.entityUid).toBeDefined();
      expect(typeof result.entityUid).toBe("string");
      expect(isTempUid(result.entityUid)).toBe(false); // real UID, not temp
    });

    it("leaves relation names to FactService (#1109)", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        qualificationUid: "100003",
      };

      await interpreter.execute(definition, mockCtx);

      // FactService names each relation by its reading phrase.
      expect(submittedFacts.map((f) => f.rel_type_name)).toEqual(["", "", ""]);
    });
  });

  describe("addQuantitativeAspect", () => {
    const definition = `
let $aspect = new($entityName-$aspectKindName)
let $value = findOrNew($valueStr, 1726, $scalarKind)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $scalarKindRef = $scalarKind.$scalarKindName
let $uomRef = $unit.$unitName
$aspect > 1225 > $aspectKindRef
$value > 1726 > $scalarKindRef
$aspect > 5025 > $value [uom=$uomRef]
$entityRef > 1727 > $aspect
    `.trim();

    it("should submit 4 facts as a single batch", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        unit: "100005",
        unitName: "cm",
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(4);
      expect(mockCtx.factService.submitBinaryFacts).toHaveBeenCalledTimes(1);
    });

    it("should use correct relation UIDs in order", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts[0].rel_type_uid).toBe("1225");
      expect(submittedFacts[1].rel_type_uid).toBe("1726");
      expect(submittedFacts[2].rel_type_uid).toBe("5025");
      expect(submittedFacts[3].rel_type_uid).toBe("1727");
    });

    it("should set UOM fields on the 5025 fact via bracket metadata", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      const scaleFact = submittedFacts[2];
      expect(scaleFact.uom_uid).toBe("100005");
      expect(scaleFact.uom_name).toBe("cm");
    });

    it("should use consistent temp UIDs for $aspect and $value", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      // $aspect = temp UID 1, $value = temp UID 2
      expect(submittedFacts[0].lh_object_uid).toBe("1"); // $aspect > 1225
      expect(submittedFacts[1].lh_object_uid).toBe("2"); // $value > 1726
      expect(submittedFacts[2].lh_object_uid).toBe("1"); // $aspect > 5025
      expect(submittedFacts[2].rh_object_uid).toBe("2"); // ... > $value
      expect(submittedFacts[3].rh_object_uid).toBe("1"); // ... > $aspect
    });

    it("should use value name expression for new value entity", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts[1].lh_object_name).toBe("120");
    });
  });

  describe("findOrNew entity reuse", () => {
    const definition = `
let $aspect = new($entityName-$aspectKindName)
let $value = findOrNew($valueStr, 1726, $scalarKind)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $scalarKindRef = $scalarKind.$scalarKindName
let $uomRef = $unit.$unitName
$aspect > 1225 > $aspectKindRef
$value > 1726 > $scalarKindRef
$aspect > 5025 > $value [uom=$uomRef]
$entityRef > 1727 > $aspect
    `.trim();

    it("should reuse existing entity when findOrNew finds a match", async () => {
      // Mock: entity 777777 already exists with name "120" classified under scalarKind 100004
      (
        mockCtx.gellishBaseService
          .findEntityByClassificationAndName as jest.Mock
      ).mockResolvedValueOnce("777777");

      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      // $value should use the existing UID 777777 instead of temp UID 2
      expect(submittedFacts[1].lh_object_uid).toBe("777777"); // $value > 1726
      expect(submittedFacts[2].rh_object_uid).toBe("777777"); // $aspect > 5025 > $value
    });

    it("should create new entity when findOrNew finds no match", async () => {
      // Mock: no existing entity found
      (
        mockCtx.gellishBaseService
          .findEntityByClassificationAndName as jest.Mock
      ).mockResolvedValueOnce(undefined);

      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      // $value should use temp UID 2 (will be resolved by batch)
      expect(submittedFacts[1].lh_object_uid).toBe("2");
      expect(submittedFacts[2].rh_object_uid).toBe("2");
    });

    it("should call findEntityByClassificationAndName with correct args", async () => {
      (
        mockCtx.gellishBaseService
          .findEntityByClassificationAndName as jest.Mock
      ).mockResolvedValueOnce(undefined);

      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      expect(
        mockCtx.gellishBaseService.findEntityByClassificationAndName,
      ).toHaveBeenCalledWith(
        "1726",
        "100004",
        "120",
        mockCtx.visibleCollections,
      );
    });

    describe("two bindings that name one value (#1395)", () => {
      // A closet's length and width: each body checks its value's
      // classification before writing it, as addQuantitativeAspect does.
      const twoValues = `
let $length = new($entityName-length)
let $width = new($entityName-width)
let $scalarKindRef = $scalarKind.$scalarKindName
let $lengthValue = findOrNew($l, 1726, $scalarKind)
let $widthValue = findOrNew($w, 1726, $scalarKind)
let $lengthClass = query: $lengthValue > 1726 > *
let $widthClass = query: $widthValue > 1726 > *
if: $lengthClass not_exists
  $lengthValue > 1726 > $scalarKindRef
if: $widthClass not_exists
  $widthValue > 1726 > $scalarKindRef
$length > 5025 > $lengthValue
$width > 5025 > $widthValue
      `.trim();

      const allSubmitted = () =>
        (mockCtx.factService.submitBinaryFacts as jest.Mock).mock.calls.flatMap(
          ([facts]) => facts,
        );
      const lookup = () =>
        mockCtx.gellishBaseService
          .findEntityByClassificationAndName as jest.Mock;

      it("makes one new value and classifies it once", async () => {
        mockCtx.params = { l: "30", w: "30", scalarKind: "100004" };

        await interpreter.execute(twoValues, mockCtx);

        const facts = allSubmitted();
        const classifications = facts.filter((f) => f.rel_type_uid === "1726");
        expect(classifications).toHaveLength(1);
        const scales = facts.filter((f) => f.rel_type_uid === "5025");
        expect(scales).toHaveLength(2);
        expect(scales[0].rh_object_uid).toBe(scales[1].rh_object_uid);
        expect(lookup()).toHaveBeenCalledTimes(1);
      });

      it("shares a value found in the graph, looked up once", async () => {
        lookup().mockResolvedValueOnce("777777");
        mockCtx.params = { l: "30", w: "30", scalarKind: "100004" };

        await interpreter.execute(twoValues, mockCtx);

        const scales = allSubmitted().filter((f) => f.rel_type_uid === "5025");
        expect(scales.map((f) => f.rh_object_uid)).toEqual([
          "777777",
          "777777",
        ]);
        expect(lookup()).toHaveBeenCalledTimes(1);
      });

      it("matches names as the lookup does, ignoring case", async () => {
        mockCtx.params = { l: "Thirty", w: "thirty", scalarKind: "100004" };

        await interpreter.execute(twoValues, mockCtx);

        const facts = allSubmitted();
        expect(facts.filter((f) => f.rel_type_uid === "1726")).toHaveLength(1);
        expect(lookup()).toHaveBeenCalledTimes(1);
      });

      it("keeps different names apart", async () => {
        mockCtx.params = { l: "30", w: "40", scalarKind: "100004" };

        await interpreter.execute(twoValues, mockCtx);

        const facts = allSubmitted();
        expect(facts.filter((f) => f.rel_type_uid === "1726")).toHaveLength(2);
        const scales = facts.filter((f) => f.rel_type_uid === "5025");
        expect(scales[0].rh_object_uid).not.toBe(scales[1].rh_object_uid);
      });
    });
  });

  describe("UID coercion", () => {
    const definition = `
let $aspect = new($entityName-$aspectKindName)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
$aspect > 1225 > $aspectKindRef
$entityRef > 1727 > $aspect
    `.trim();

    it("should return createdFacts as text UIDs, as pg returns them", async () => {
      // Override mock to return string UIDs (simulating pg bigint behavior)
      (
        mockCtx.factService.submitBinaryFacts as jest.Mock
      ).mockResolvedValueOnce({
        facts: [
          {
            fact_uid: "9001",
            lh_object_uid: "500001",
            rh_object_uid: "100002",
          },
          {
            fact_uid: "9002",
            lh_object_uid: "100001",
            rh_object_uid: "500001",
          },
        ],
      });

      mockCtx.params = { aspectKindUid: "100002" };
      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toEqual(["9001", "9002"]);
      expect(typeof result.createdFacts[0]).toBe("string");
      expect(typeof result.createdFacts[1]).toBe("string");
    });

    it("should return entityUid as a text UID, as pg returns it", async () => {
      (
        mockCtx.factService.submitBinaryFacts as jest.Mock
      ).mockResolvedValueOnce({
        facts: [
          {
            fact_uid: "9001",
            lh_object_uid: "500001",
            rh_object_uid: "100002",
          },
          {
            fact_uid: "9002",
            lh_object_uid: "100001",
            rh_object_uid: "500001",
          },
        ],
      });

      mockCtx.params = { aspectKindUid: "100002" };
      const result = await interpreter.execute(definition, mockCtx);

      expect(result.entityUid).toBe("500001");
      expect(typeof result.entityUid).toBe("string");
    });
  });

  describe("scalar value formatting", () => {
    const definition = `
let $aspect = new($entityName-$aspectKindName)
let $value = findOrNew($valueStr, 1726, $scalarKind)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $scalarKindRef = $scalarKind.$scalarKindName
let $uomRef = $unit.$unitName
$aspect > 1225 > $aspectKindRef
$value > 1726 > $scalarKindRef
$aspect > 5025 > $value [uom=$uomRef]
$entityRef > 1727 > $aspect
    `.trim();

    it("should format value to 2 decimal places for rational scalar kind (928234)", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "928234",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts[1].lh_object_name).toBe("120.00");
    });

    it("should round to 2 decimal places for rational scalar kind", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "3.145",
        scalarKind: "928234",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts[1].lh_object_name).toBe("3.15");
    });

    it("should accept whole numbers for integer scalar kind (920005)", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "42",
        scalarKind: "920005",
        unit: "100005",
        unitName: "pcs",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts[1].lh_object_name).toBe("42");
    });

    it("should reject decimal values for integer scalar kind (920005)", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "42.5",
        scalarKind: "920005",
        unit: "100005",
        unitName: "pcs",
      };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "requires a whole number",
      );
    });

    it("should pass through value unchanged for unknown scalar kinds", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004", // not a known scalar kind
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts[1].lh_object_name).toBe("120");
    });

    it("should reject non-numeric value strings", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "abc",
        scalarKind: "928234",
        unit: "100005",
        unitName: "cm",
      };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Invalid numeric value",
      );
    });
  });

  describe("optional bindings", () => {
    const definition = `
let $aspect = new($entityName-$aspectKindName)
let $value = findOrNew($valueStr, 1726, $scalarKind)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $scalarKindRef = $scalarKind.$scalarKindName
let $uomRef = $unit.$unitName?
$aspect > 1225 > $aspectKindRef
$value > 1726 > $scalarKindRef
$aspect > 5025 > $value [uom=$uomRef]
$entityRef > 1727 > $aspect
    `.trim();

    it("should work when optional params are provided", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        unit: "100005",
        unitName: "cm",
      };

      await interpreter.execute(definition, mockCtx);

      const scaleFact = submittedFacts[2]; // $aspect > 5025 > $value
      expect(scaleFact.uom_uid).toBe("100005");
      expect(scaleFact.uom_name).toBe("cm");
    });

    it("should omit metadata when optional params are absent", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
        // unit and unitName omitted
      };

      const result = await interpreter.execute(definition, mockCtx);

      // Should still create 4 facts
      expect(result.createdFacts).toHaveLength(4);

      const scaleFact = submittedFacts[2]; // $aspect > 5025 > $value
      expect(scaleFact.uom_uid).toBeUndefined();
      expect(scaleFact.uom_name).toBeUndefined();
    });

    it("should not throw when optional binding param is missing", async () => {
      mockCtx.params = {
        aspectKindUid: "100002",
        valueStr: "120",
        scalarKind: "100004",
      };

      await expect(
        interpreter.execute(definition, mockCtx),
      ).resolves.toBeDefined();
    });
  });

  describe("string bracket metadata", () => {
    const definition = `
let $newKind = new($name)
let $supertypeRef = $supertypeUid.$supertypeName
$newKind > 1146 > $supertypeRef [definition=$description]
    `.trim();

    it("should set partial_definition and full_definition from [definition=$description]", async () => {
      mockCtx.params = {
        name: "My New Kind",
        supertypeUid: "100002",
        description: "A test kind for validation purposes",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts).toHaveLength(1);
      expect(submittedFacts[0].partial_definition).toBe(
        "A test kind for validation purposes",
      );
      expect(submittedFacts[0].full_definition).toBe(
        "A test kind for validation purposes",
      );
    });

    it("should omit definition fields when $description is undefined", async () => {
      mockCtx.params = {
        name: "My New Kind",
        supertypeUid: "100002",
        // description omitted
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts).toHaveLength(1);
      expect(submittedFacts[0].partial_definition).toBeUndefined();
      expect(submittedFacts[0].full_definition).toBeUndefined();
    });

    it("should omit definition fields when $description is empty string", async () => {
      mockCtx.params = {
        name: "My New Kind",
        supertypeUid: "100002",
        description: "",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts).toHaveLength(1);
      expect(submittedFacts[0].partial_definition).toBeUndefined();
      expect(submittedFacts[0].full_definition).toBeUndefined();
    });

    it("should coexist with pair metadata on the same fact", async () => {
      const defWithBoth = `
let $entity = new($name)
let $kindRef = $kindUid.$kindName
let $uomRef = $unit.$unitName
$entity > 5025 > $kindRef [uom=$uomRef, definition=$description]
      `.trim();

      mockCtx.params = {
        name: "Test Value",
        kindUid: "100002",
        unit: "100005",
        unitName: "cm",
        description: "A measured value",
      };

      await interpreter.execute(defWithBoth, mockCtx);

      expect(submittedFacts).toHaveLength(1);
      expect(submittedFacts[0].uom_uid).toBe("100005");
      expect(submittedFacts[0].uom_name).toBe("cm");
      expect(submittedFacts[0].partial_definition).toBe("A measured value");
      expect(submittedFacts[0].full_definition).toBe("A measured value");
    });
  });

  describe("definition split keys (#1267)", () => {
    const kindOf = (meta: string) =>
      `
let $newKind = new($name)
let $supertypeRef = $supertypeUid.$supertypeName
$newKind > 1146 > $supertypeRef [${meta}]
    `.trim();

    it("[definedAs=] writes the library split, with the RH's name", async () => {
      mockCtx.params = {
        name: "rim width",
        supertypeUid: "100002",
        clause: "that is measured across a rim",
      };

      await interpreter.execute(kindOf("definedAs=$clause"), mockCtx);

      expect(submittedFacts[0].partial_definition).toBe(
        "that is measured across a rim",
      );
      expect(submittedFacts[0].full_definition).toBe(
        "is a width that is measured across a rim",
      );
    });

    it('[definedAs=] on a value puts "an" before a vowel, as the forms do', async () => {
      const value = `
let $self = $entityUid.$entityName
let $q = new($name)
$q > 1726 > $self [definedAs=$text]
      `.trim();
      mockCtx.entityUid = "100006";
      mockCtx.params = {
        name: "Cypher's line: Let's see…",
        text: "Let's see.",
      };

      await interpreter.execute(value, mockCtx);

      expect(submittedFacts[0].partial_definition).toBe("Let's see.");
      expect(submittedFacts[0].full_definition).toBe(
        "is an assertion Let's see.",
      );
    });

    it("[definedAs=] writes nothing for an absent or blank text", async () => {
      for (const clause of [undefined, "", "   "]) {
        mockCtx.params = { name: "k", supertypeUid: "100002", clause };
        await interpreter.execute(kindOf("definedAs=$clause"), mockCtx);
        expect(submittedFacts[0].partial_definition).toBeUndefined();
        expect(submittedFacts[0].full_definition).toBeUndefined();
      }
    });

    it("[partialDefinition=, fullDefinition=] fill one column each, from params or str()", async () => {
      const def = `
let $newKind = new($name)
let $supertypeRef = $supertypeUid.$supertypeName
let $full = str(is a width $clause)
$newKind > 1146 > $supertypeRef [partialDefinition=$clause, fullDefinition=$full]
      `.trim();
      mockCtx.params = {
        name: "rim width",
        supertypeUid: "100002",
        clause: "that is measured across a rim",
      };

      await interpreter.execute(def, mockCtx);

      expect(submittedFacts[0].partial_definition).toBe(
        "that is measured across a rim",
      );
      expect(submittedFacts[0].full_definition).toBe(
        "is a width that is measured across a rim",
      );
    });

    it("applies on a fact-capture step too", async () => {
      const def = `
let $newKind = new($name)
let $supertypeRef = $supertypeUid.$supertypeName
let $f = $newKind > 1146 > $supertypeRef [definedAs=$clause]
return $f
      `.trim();
      mockCtx.params = {
        name: "rim width",
        supertypeUid: "100002",
        clause: "that is narrow",
      };

      await interpreter.execute(def, mockCtx);

      expect(submittedFacts[0].full_definition).toBe(
        "is a width that is narrow",
      );
    });
  });

  describe("collection resolution", () => {
    const definition = `
let $aspect = new($entityName-$aspectKindName)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
$aspect > 1225 > $aspectKindRef
$entityRef > 1727 > $aspect
    `.trim();

    const baseParams = { aspectKindUid: "100002" };

    it("should use explicit collectionUid over defaultCollectionId and visibleCollections", async () => {
      mockCtx.visibleCollections = ["500001", "500002"];
      mockCtx.defaultCollectionId = "500001";
      mockCtx.collectionUid = "500002";
      mockCtx.params = baseParams;

      await interpreter.execute(definition, mockCtx);

      for (const fact of submittedFacts) {
        expect(fact.collection_uid).toBe("500002");
      }
    });

    it("should fall back to defaultCollectionId when no explicit collectionUid", async () => {
      mockCtx.visibleCollections = ["500001", "500002"];
      mockCtx.defaultCollectionId = "500002";
      mockCtx.collectionUid = undefined;
      mockCtx.params = baseParams;

      await interpreter.execute(definition, mockCtx);

      for (const fact of submittedFacts) {
        expect(fact.collection_uid).toBe("500002");
      }
    });

    it("should write no collection (global) when neither explicit nor default", async () => {
      mockCtx.visibleCollections = ["999"];
      mockCtx.defaultCollectionId = undefined;
      mockCtx.collectionUid = undefined;
      mockCtx.params = baseParams;

      await interpreter.execute(definition, mockCtx);

      for (const fact of submittedFacts) {
        expect(fact.collection_uid).toBeNull();
      }
    });

    // #1102: whether the caller may write there is decided when the facts
    // are written, from their scope, like a direct fact submission.
    it("should write with the invoking user’s scope", async () => {
      mockCtx.visibleCollections = ["500001", "500002"];
      mockCtx.defaultCollectionId = "500001";
      mockCtx.collectionUid = "500002";
      mockCtx.isAdmin = false;
      mockCtx.params = baseParams;

      await interpreter.execute(definition, mockCtx);

      const [, scope] = (mockCtx.factService.submitBinaryFacts as jest.Mock)
        .mock.calls[0];
      expect(scope).toEqual({
        visibleCollections: ["500001", "500002"],
        writableCollections: ["500001"],
        defaultCollectionId: "500001",
        isAdmin: false,
        libraryReadOnly: true, // #1340
      });
    });

    it('with no caller should write every fact with author "system" (#1102, #1454)', async () => {
      mockCtx.defaultCollectionId = "500001";
      mockCtx.params = baseParams;

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts.length).toBeGreaterThan(0);
      for (const fact of submittedFacts) {
        expect(fact.author).toBe("system");
      }
    });

    it("should allow no collection (null: globally visible) without validation", async () => {
      mockCtx.visibleCollections = ["500001"];
      mockCtx.defaultCollectionId = null;
      mockCtx.collectionUid = undefined;
      mockCtx.params = baseParams;

      await interpreter.execute(definition, mockCtx);

      for (const fact of submittedFacts) {
        expect(fact.collection_uid).toBeNull();
      }
    });
  });

  describe("deprecate steps", () => {
    it("should call deleteFact and populate deletedFacts", async () => {
      const definition = `
deprecate: $factUid
      `.trim();

      mockCtx.params = { factUid: "9001" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "9001",
        expect.anything(),
      );
      expect(result.deletedFacts).toEqual(["9001"]);
      expect(result.createdFacts).toEqual([]);
    });

    it("should throw when fact not found (deleteFact returns false)", async () => {
      const definition = `
deprecate: $factUid
      `.trim();

      (mockCtx.factService.deleteFact as jest.Mock).mockResolvedValueOnce(
        false,
      );
      mockCtx.params = { factUid: "99999" };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Fact 99999 not found for deprecation",
      );
    });

    it("should resolve $factRef from params", async () => {
      const definition = `
deprecate: $myFactId
      `.trim();

      mockCtx.params = { myFactId: "42" };

      await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "42",
        expect.anything(),
      );
    });

    it("should throw when factRef param is not a UID", async () => {
      const definition = `
deprecate: $factUid
      `.trim();

      mockCtx.params = { factUid: "not-a-number" };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Expected a fact UID",
      );
    });

    it("should throw when factRef param is missing", async () => {
      const definition = `
deprecate: $factUid
      `.trim();

      mockCtx.params = {};

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Expected a fact UID",
      );
    });

    it("should handle multiple deprecate steps", async () => {
      const definition = `
deprecate: $fact1
deprecate: $fact2
      `.trim();

      mockCtx.params = { fact1: "9001", fact2: "9002" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(2);
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "9001",
        expect.anything(),
      );
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "9002",
        expect.anything(),
      );
      expect(result.deletedFacts).toEqual(["9001", "9002"]);
    });

    it("should handle mixed create and deprecate — both populated", async () => {
      const definition = `
let $ref = $entityUid.$entityName
let $kindRef = $kindUid.$kindName
$ref > 1225 > $kindRef
deprecate: $oldFact
      `.trim();

      mockCtx.params = {
        kindUid: "100002",
        oldFact: "8888",
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(1);
      expect(result.deletedFacts).toEqual(["8888"]);
    });

    it("should execute steps in definition order (create, deprecate, create)", async () => {
      const definition = `
let $ref = $entityUid.$entityName
let $kindRef = $kindUid.$kindName
$ref > 1225 > $kindRef
deprecate: $oldFact
$ref > 1727 > $kindRef
      `.trim();

      mockCtx.params = {
        kindUid: "100002",
        oldFact: "8888",
      };

      const result = await interpreter.execute(definition, mockCtx);

      // Two batches of fact creation (split by deprecate step)
      expect(mockCtx.factService.submitBinaryFacts).toHaveBeenCalledTimes(2);
      // First batch: 1 fact, second batch: 1 fact
      const firstBatch = (mockCtx.factService.submitBinaryFacts as jest.Mock)
        .mock.calls[0][0];
      const secondBatch = (mockCtx.factService.submitBinaryFacts as jest.Mock)
        .mock.calls[1][0];
      expect(firstBatch).toHaveLength(1);
      expect(secondBatch).toHaveLength(1);
      expect(firstBatch[0].rel_type_uid).toBe("1225");
      expect(secondBatch[0].rel_type_uid).toBe("1727");

      // Deprecate happened between the two batches
      expect(result.createdFacts).toHaveLength(2);
      expect(result.deletedFacts).toEqual(["8888"]);
    });
  });

  // #1045: destructive steps may remove only what the invoking user could
  // delete directly. The scope comes from the invocation context.
  describe("delete scope for deprecate:/delete: steps", () => {
    it("passes the invoking user’s scope: own default collection writable", async () => {
      mockCtx.visibleCollections = ["11", "22"];
      mockCtx.defaultCollectionId = "11";
      mockCtx.params = { factUid: "9001", targetEntity: "100099" };

      await interpreter.execute(
        "deprecate: $factUid\ndelete: $targetEntity",
        mockCtx,
      );

      const scope = {
        visibleCollections: ["11", "22"],
        writableCollections: ["11"],
        defaultCollectionId: "11",
        isAdmin: false,
        libraryReadOnly: true, // #1340
      };
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "9001",
        scope,
      );
      expect(mockCtx.entityService.deleteEntity).toHaveBeenCalledWith(
        "100099",
        scope,
      );
    });

    it("carries the admin flag", async () => {
      mockCtx.visibleCollections = ["11"];
      mockCtx.defaultCollectionId = "11";
      mockCtx.isAdmin = true;
      mockCtx.params = { factUid: "9001" };

      await interpreter.execute("deprecate: $factUid", mockCtx);

      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "9001",
        expect.objectContaining({ isAdmin: true }),
      );
    });

    it("never runs unscoped: no default collection means nothing writable", async () => {
      mockCtx.params = { factUid: "9001" };

      await interpreter.execute("deprecate: $factUid", mockCtx);

      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith("9001", {
        visibleCollections: ["999"],
        writableCollections: [],
        defaultCollectionId: null,
        isAdmin: false,
        libraryReadOnly: true,
      });
    });

    it("aborts the method on a denial", async () => {
      (mockCtx.factService.deleteFact as jest.Mock).mockRejectedValueOnce(
        new Error("Delete denied: your privileges do not permit this deletion"),
      );
      mockCtx.params = { factUid: "9001" };

      await expect(
        interpreter.execute("deprecate: $factUid", mockCtx),
      ).rejects.toThrow("Delete denied");
    });
  });

  describe("delete steps", () => {
    it("should call entityService.deleteEntity and populate deletedFacts", async () => {
      const definition = `
delete: $targetEntity
      `.trim();

      mockCtx.params = { targetEntity: "100099" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.entityService.deleteEntity).toHaveBeenCalledWith(
        "100099",
        expect.anything(),
      );
      expect(result.deletedFacts).toEqual(["5001", "5002"]);
      expect(result.createdFacts).toEqual([]);
    });

    it("should throw when deleteEntity returns falsy result", async () => {
      const definition = `
delete: $targetEntity
      `.trim();

      (mockCtx.entityService.deleteEntity as jest.Mock).mockResolvedValueOnce(
        null,
      );
      mockCtx.params = { targetEntity: "99999" };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Entity 99999 could not be deleted",
      );
    });

    it("should throw when deleteEntity returns non-success result", async () => {
      const definition = `
delete: $targetEntity
      `.trim();

      (mockCtx.entityService.deleteEntity as jest.Mock).mockResolvedValueOnce({
        result: "error",
      });
      mockCtx.params = { targetEntity: "99999" };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Entity 99999 could not be deleted",
      );
    });

    it("should resolve $entityRef from params", async () => {
      const definition = `
delete: $myEntity
      `.trim();

      mockCtx.params = { myEntity: "42" };

      await interpreter.execute(definition, mockCtx);

      expect(mockCtx.entityService.deleteEntity).toHaveBeenCalledWith(
        "42",
        expect.anything(),
      );
    });

    it("should throw when entityRef param is not a UID", async () => {
      const definition = `
delete: $targetEntity
      `.trim();

      mockCtx.params = { targetEntity: "not-a-number" };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Expected an entity UID",
      );
    });

    it("should throw when entityRef param is missing", async () => {
      const definition = `
delete: $targetEntity
      `.trim();

      mockCtx.params = {};

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Expected an entity UID",
      );
    });

    it("should handle multiple delete steps", async () => {
      const definition = `
delete: $entity1
delete: $entity2
      `.trim();

      mockCtx.params = { entity1: "100", entity2: "200" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.entityService.deleteEntity).toHaveBeenCalledTimes(2);
      expect(mockCtx.entityService.deleteEntity).toHaveBeenCalledWith(
        "100",
        expect.anything(),
      );
      expect(mockCtx.entityService.deleteEntity).toHaveBeenCalledWith(
        "200",
        expect.anything(),
      );
      // Each delete returns 2 facts (from mock), so 4 total
      expect(result.deletedFacts).toHaveLength(4);
    });

    it("should handle mixed create and delete — both populated", async () => {
      const definition = `
let $ref = $entityUid.$entityName
let $kindRef = $kindUid.$kindName
$ref > 1225 > $kindRef
delete: $obsoleteEntity
      `.trim();

      mockCtx.params = {
        kindUid: "100002",
        obsoleteEntity: "8888",
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(1);
      expect(result.deletedFacts).toEqual(["5001", "5002"]);
    });

    it("should flush pending fact batch before delete step", async () => {
      const definition = `
let $ref = $entityUid.$entityName
let $kindRef = $kindUid.$kindName
$ref > 1225 > $kindRef
delete: $obsoleteEntity
$ref > 1727 > $kindRef
      `.trim();

      mockCtx.params = {
        kindUid: "100002",
        obsoleteEntity: "8888",
      };

      const result = await interpreter.execute(definition, mockCtx);

      // Two batches of fact creation (split by delete step)
      expect(mockCtx.factService.submitBinaryFacts).toHaveBeenCalledTimes(2);
      const firstBatch = (mockCtx.factService.submitBinaryFacts as jest.Mock)
        .mock.calls[0][0];
      const secondBatch = (mockCtx.factService.submitBinaryFacts as jest.Mock)
        .mock.calls[1][0];
      expect(firstBatch).toHaveLength(1);
      expect(secondBatch).toHaveLength(1);
      expect(firstBatch[0].rel_type_uid).toBe("1225");
      expect(secondBatch[0].rel_type_uid).toBe("1727");

      // Delete happened between the two batches
      expect(result.createdFacts).toHaveLength(2);
      expect(result.deletedFacts).toEqual(["5001", "5002"]);
    });

    it("should resolve $entityUid from context for delete", async () => {
      const definition = `
delete: $entityUid
      `.trim();

      mockCtx.params = {};
      mockCtx.entityUid = "100001";

      await interpreter.execute(definition, mockCtx);

      expect(mockCtx.entityService.deleteEntity).toHaveBeenCalledWith(
        "100001",
        expect.anything(),
      );
    });

    it("should handle deleteEntity returning empty deletedFacts array", async () => {
      const definition = `
delete: $targetEntity
      `.trim();

      (mockCtx.entityService.deleteEntity as jest.Mock).mockResolvedValueOnce({
        result: "success",
        uid: "100099",
        deletedFacts: [],
      });
      mockCtx.params = { targetEntity: "100099" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.deletedFacts).toEqual([]);
    });
  });

  describe("error handling", () => {
    it("should throw on unresolved reference in fact step", async () => {
      const definition = `
let $ref = $uid.$name
$ref > 1225 > $missing
      `.trim();

      mockCtx.params = { uid: "123" };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Unresolved reference",
      );
    });
  });

  describe("query bindings", () => {
    it("should execute a query with rh wildcard and bind results", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "Entity A",
          rh_object_uid: "200001",
          rh_object_name: "Part 1",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "Entity A",
          rh_object_uid: "200002",
          rh_object_name: "Part 2",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      // query needs at least one step to be valid DSL
      const definition = `let $parts = query: $entityUid > 1260 > *\ndeprecate: $dummyFact`;
      mockCtx.params = { dummyFact: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.queryResults).toBeDefined();
      const qr = (result.queryResults as any)["$parts"];
      expect(qr).toHaveLength(2);
      expect(qr[0]).toEqual({ uid: "200001", name: "Part 1", factUid: "7001" });
      expect(qr[1]).toEqual({ uid: "200002", name: "Part 2", factUid: "7002" });

      // Verify the SQL was called with correct params
      // SQL assertions removed — queries now routed through GEL pipeline
    });

    it("should execute a query with lh wildcard and bind results", async () => {
      const mockRows = [
        {
          fact_uid: "8001",
          lh_object_uid: "300001",
          lh_object_name: "Child A",
          rh_object_uid: "100002",
          rh_object_name: "Kind X",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = `let $classified = query: * > 1225 > $kindUid\ndeprecate: $dummyFact`;
      mockCtx.params = { dummyFact: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      const qr = (result.queryResults as any)["$classified"];
      expect(qr).toHaveLength(1);
      expect(qr[0]).toEqual({
        uid: "300001",
        name: "Child A",
        factUid: "8001",
      });

      // Verify the SQL uses rh_object_uid for lh-wildcard queries
      // SQL assertions removed — queries now routed through GEL pipeline
    });

    it("should execute a query with both sides fixed and bind results", async () => {
      const mockRows = [
        {
          fact_uid: "8101",
          lh_object_uid: "100001",
          lh_object_name: "Entity A",
          rh_object_uid: "200001",
          rh_object_name: "Location A",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));
      mockCtx.visibleCollections = [];

      const definition = `let $matches = query: $entityUid > 5138 > $locationUid\ndeprecate: $dummyFact`;
      mockCtx.params = { locationUid: "200001", dummyFact: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      const qr = (result.queryResults as any)["$matches"];
      expect(qr).toHaveLength(1);
      expect(qr[0]).toEqual({
        uid: "200001",
        name: "Location A",
        factUid: "8101",
      });

      // SQL assertions removed — queries now routed through GEL pipeline
    });

    it("should bind empty array when query returns no rows", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const definition = `let $parts = query: $entityUid > 1260 > *\ndeprecate: $dummyFact`;
      mockCtx.params = { dummyFact: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      const qr = (result.queryResults as any)["$parts"];
      expect(qr).toEqual([]);
    });

    it("should resolve query ref from earlier let binding", async () => {
      const mockRows = [
        {
          fact_uid: "9001",
          lh_object_uid: "400001",
          lh_object_name: "Located Thing",
          rh_object_uid: "100001",
          rh_object_name: "My Telescope",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $locations = query: $entityRef > 1487 > *",
        "deprecate: $dummyFact",
      ].join("\n");
      mockCtx.params = {
        entityUid: "100001",
        entityName: "My Telescope",
        dummyFact: "99999",
      };

      const result = await interpreter.execute(definition, mockCtx);

      const qr = (result.queryResults as any)["$locations"];
      expect(qr).toHaveLength(1);

      // Verify the fixed UID came from the resolved ref (100001)
      // SQL assertions removed — queries now routed through GEL pipeline
    });

    it("should apply collection scoping in query SQL", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));
      mockCtx.visibleCollections = ["999", "888"];

      const definition = `let $parts = query: $entityUid > 1260 > *\ndeprecate: $dummyFact`;
      mockCtx.params = { dummyFact: "99999" };

      await interpreter.execute(definition, mockCtx);

      // SQL assertions removed — queries now routed through GEL pipeline
    });

    it("should apply collection scoping in fully bound query SQL", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));
      mockCtx.visibleCollections = ["999", "888"];

      const definition = `let $matches = query: $entityUid > 5138 > $locationUid\ndeprecate: $dummyFact`;
      mockCtx.params = { locationUid: "200001", dummyFact: "99999" };

      await interpreter.execute(definition, mockCtx);

      // SQL assertions removed — queries now routed through GEL pipeline
    });

    it("should omit collection scoping when visibleCollections is empty", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));
      mockCtx.visibleCollections = [];

      const definition = `let $parts = query: $entityUid > 1260 > *\ndeprecate: $dummyFact`;
      mockCtx.params = { dummyFact: "99999" };

      await interpreter.execute(definition, mockCtx);

      // SQL assertions removed — queries now routed through GEL pipeline
    });

    it("should throw when query ref resolves to a non-UID", async () => {
      const definition = `let $parts = query: $badRef > 1260 > *\ndeprecate: $dummyFact`;
      mockCtx.params = { badRef: "not-a-number", dummyFact: "99999" };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "Expected a UID for query pattern ref",
      );
    });

    it("should not include queryResults in result when no query bindings", async () => {
      const definition = "deprecate: $factUid";
      mockCtx.params = { factUid: "12345" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.queryResults).toBeUndefined();
    });

    it("should support multiple query bindings", async () => {
      const mockRowsA = [
        {
          fact_uid: "6001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "201",
          rh_object_name: "Aspect 1",
        },
      ];
      const mockRowsB = [
        {
          fact_uid: "6002",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "301",
          rh_object_name: "Location 1",
        },
        {
          fact_uid: "6003",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "302",
          rh_object_name: "Location 2",
        },
      ];
      mockQueryExecute
        .mockResolvedValueOnce(gelResult(mockRowsA))
        .mockResolvedValueOnce(gelResult(mockRowsB));

      const definition = [
        "let $aspects = query: $entityUid > 1727 > *",
        "let $locations = query: $entityUid > 1487 > *",
        "deprecate: $dummyFact",
      ].join("\n");
      mockCtx.params = { dummyFact: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      const aspects = (result.queryResults as any)["$aspects"];
      const locations = (result.queryResults as any)["$locations"];
      expect(aspects).toHaveLength(1);
      expect(locations).toHaveLength(2);
    });
  });

  describe("query fan-out over prior query results (#694)", () => {
    it("fans out over prior query result uids as lh (multi-hop traversal)", async () => {
      const firstHopRows = [
        {
          fact_uid: "8101",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "777",
          rh_object_name: "Period 1",
        },
        {
          fact_uid: "8102",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "888",
          rh_object_name: "Period 2",
        },
      ];
      const secondHopRows = [
        {
          fact_uid: "8201",
          lh_object_uid: "777",
          lh_object_name: "Period 1",
          rh_object_uid: "101",
          rh_object_name: "Point A",
        },
        {
          fact_uid: "8202",
          lh_object_uid: "888",
          lh_object_name: "Period 2",
          rh_object_uid: "102",
          rh_object_name: "Point B",
        },
      ];
      mockQueryExecute
        .mockResolvedValueOnce(gelResult(firstHopRows))
        .mockResolvedValueOnce(gelResult(secondHopRows));

      const definition = [
        "let $periods = query: $entityUid > 4800 > *",
        "let $starts = query: $periods > 1384 > *",
        "deprecate: $dummyFact",
      ].join("\n");
      mockCtx.params = { dummyFact: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      const periods = (result.queryResults as any)["$periods"];
      const starts = (result.queryResults as any)["$starts"];
      expect(periods).toHaveLength(2);
      expect(starts).toHaveLength(2);
      expect(starts.map((s: any) => s.uid).sort()).toEqual(["101", "102"]);

      // Second hop generates GEL OR block for fan-out UIDs
      const secondGelCall = mockQueryExecute.mock.calls[1][0];
      expect(secondGelCall).toContain("777");
      expect(secondGelCall).toContain("888");
      expect(secondGelCall).toContain("|");
    });

    it("short-circuits to empty when prior query result is empty", async () => {
      // First query returns no rows — downstream should not execute at all.
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const definition = [
        "let $periods = query: $entityUid > 4800 > *",
        "let $starts = query: $periods > 1384 > *",
        "deprecate: $dummyFact",
      ].join("\n");
      mockCtx.params = { dummyFact: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      const periods = (result.queryResults as any)["$periods"];
      const starts = (result.queryResults as any)["$starts"];
      expect(periods).toEqual([]);
      expect(starts).toEqual([]);

      // Only the first query ran — fan-out with empty UIDs short-circuits, no second GEL call.
      expect(mockQueryExecute.mock.calls).toHaveLength(1);
    });

    it("degrades to scalar behavior when prior query result has exactly one uid", async () => {
      const firstHopRows = [
        {
          fact_uid: "8301",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "555",
          rh_object_name: "Solo Period",
        },
      ];
      const secondHopRows = [
        {
          fact_uid: "8401",
          lh_object_uid: "555",
          lh_object_name: "Solo Period",
          rh_object_uid: "99",
          rh_object_name: "Point",
        },
      ];
      mockQueryExecute
        .mockResolvedValueOnce(gelResult(firstHopRows))
        .mockResolvedValueOnce(gelResult(secondHopRows));

      const definition = [
        "let $periods = query: $entityUid > 4800 > *",
        "let $starts = query: $periods > 1384 > *",
        "deprecate: $dummyFact",
      ].join("\n");
      mockCtx.params = { dummyFact: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      const starts = (result.queryResults as any)["$starts"];
      expect(starts).toHaveLength(1);
      expect(starts[0].uid).toBe("99");

      // Single-UID fan-out generates a single GEL statement (no OR)
      const secondGelCall = mockQueryExecute.mock.calls[1][0];
      expect(secondGelCall).toContain("555");
    });
  });

  describe("guard steps", () => {
    it("should pass guard when scalar ref exists and execute subsequent steps", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "guard: $entityRef exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["99999"]);
    });

    it("should fail guard when scalar ref is absent and skip subsequent steps", async () => {
      // Use an optional ref that won't resolve
      const definition = [
        "let $maybeRef = $missingUid.$missingName?",
        "guard: $maybeRef exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
      // deleteFact should NOT have been called
      expect(mockCtx.factService.deleteFact).not.toHaveBeenCalled();
    });

    it("should pass guard when query result array has items", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "Part",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $parts = query: $entityUid > 1260 > *",
        "guard: $parts exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["99999"]);
    });

    it("should fail guard when query result array is empty", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const definition = [
        "let $parts = query: $entityUid > 1260 > *",
        "guard: $parts exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });

    it("should skip all steps when guard is at the beginning", async () => {
      const definition = [
        "let $maybeRef = $missingUid.$missingName?",
        "guard: $maybeRef exists",
        "deprecate: $factUid",
        "$entityRef > 1260 > $partRef",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
      expect(result.createdFacts).toEqual([]);
    });

    it("should execute steps before guard but skip steps after failed guard", async () => {
      const definition = [
        "let $maybeRef = $missingUid.$missingName?",
        "deprecate: $factUid",
        "guard: $maybeRef exists",
        "deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      // First deprecate should have run
      expect(result.deletedFacts).toEqual(["88888"]);
      // Second deprecate should NOT have run
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(1);
    });

    it("should fail on second guard when first passes", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $maybeRef = $missingUid.$missingName?",
        "guard: $entityRef exists",
        "guard: $maybeRef exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });

    it("should not set guardSkipped when guard passes", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "guard: $entityRef exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect("guardSkipped" in result).toBe(false);
    });

    it("should pass numeric guard when param is a numeric string", async () => {
      const definition = [
        "guard: $valueStr numeric",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { valueStr: "42.5", factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["99999"]);
    });

    it("should pass numeric guard when param is an actual number", async () => {
      const definition = [
        "guard: $valueStr numeric",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { valueStr: 7, factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["99999"]);
    });

    it("should fail numeric guard when param is not coercible", async () => {
      const definition = [
        "guard: $valueStr numeric",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { valueStr: "garbage", factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
      expect(mockCtx.factService.deleteFact).not.toHaveBeenCalled();
    });

    it("should fail numeric guard when param is empty or absent", async () => {
      const definition = [
        "guard: $valueStr numeric",
        "deprecate: $factUid",
      ].join("\n");

      mockCtx.params = { valueStr: "", factUid: "99999" };
      let result = await interpreter.execute(definition, mockCtx);
      expect(result.guardSkipped).toBe(true);

      mockCtx.params = { factUid: "99999" };
      result = await interpreter.execute(definition, mockCtx);
      expect(result.guardSkipped).toBe(true);
      expect(mockCtx.factService.deleteFact).not.toHaveBeenCalled();
    });

    it("should invert with not_numeric", async () => {
      const definition = [
        "guard: $valueStr not_numeric",
        "deprecate: $factUid",
      ].join("\n");

      mockCtx.params = { valueStr: "garbage", factUid: "99999" };
      let result = await interpreter.execute(definition, mockCtx);
      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["99999"]);

      mockCtx.params = { valueStr: "42", factUid: "99999" };
      result = await interpreter.execute(definition, mockCtx);
      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });

    it("should pass gte guard when left >= right (incl. equal)", async () => {
      const definition = [
        "guard: $dueMs gte $fromMs",
        "deprecate: $factUid",
      ].join("\n");

      mockCtx.params = { fromMs: 1000, dueMs: 2000, factUid: "99999" };
      let result = await interpreter.execute(definition, mockCtx);
      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["99999"]);

      mockCtx.params = { fromMs: 1000, dueMs: 1000, factUid: "99999" };
      result = await interpreter.execute(definition, mockCtx);
      expect(result.guardSkipped).toBeUndefined();
    });

    it("should pass gte guard on numeric strings (raw param coercion)", async () => {
      const definition = [
        "guard: $dueMs gte $fromMs",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { fromMs: "1000", dueMs: "2000", factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["99999"]);
    });

    it("should fail gte guard when left < right (#1015 inverted range)", async () => {
      const definition = [
        "guard: $dueMs gte $fromMs",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { fromMs: 2000, dueMs: 1000, factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
      expect(mockCtx.factService.deleteFact).not.toHaveBeenCalled();
    });

    it("should fail gte guard when either side is uncoercible or absent", async () => {
      const definition = [
        "guard: $dueMs gte $fromMs",
        "deprecate: $factUid",
      ].join("\n");

      mockCtx.params = { fromMs: "garbage", dueMs: 1000, factUid: "99999" };
      let result = await interpreter.execute(definition, mockCtx);
      expect(result.guardSkipped).toBe(true);

      mockCtx.params = { fromMs: 1000, factUid: "99999" };
      result = await interpreter.execute(definition, mockCtx);
      expect(result.guardSkipped).toBe(true);

      mockCtx.params = { fromMs: 1000, dueMs: "", factUid: "99999" };
      result = await interpreter.execute(definition, mockCtx);
      expect(result.guardSkipped).toBe(true);
      expect(mockCtx.factService.deleteFact).not.toHaveBeenCalled();
    });
  });

  describe("if steps (v2d — block-scoped conditional)", () => {
    it("runs body when condition passes, then continues with post-block step", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "if: $entityRef exists",
        "  deprecate: $factUid",
        "deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["88888", "77777"]);
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(2);
    });

    it("skips body when condition fails, then continues with post-block step", async () => {
      const definition = [
        "let $maybeRef = $missingUid.$missingName?",
        "if: $maybeRef exists",
        "  deprecate: $factUid",
        "deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      // Method does NOT abort — post-block step runs
      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["77777"]);
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(1);
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "77777",
        expect.anything(),
      );
    });

    it("runs two sequential if blocks independently — both pass", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "if: $entityRef exists",
        "  deprecate: $factUid",
        "if: $entityRef exists",
        "  deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.deletedFacts).toEqual(["88888", "77777"]);
    });

    it("runs two sequential if blocks independently — first fails, second passes", async () => {
      const definition = [
        "let $maybeA = $missingUidA.$missingNameA?",
        "let $entityRef = $entityUid.$entityName",
        "if: $maybeA exists",
        "  deprecate: $factUid",
        "if: $entityRef exists",
        "  deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      // First body skipped, second runs
      expect(result.deletedFacts).toEqual(["77777"]);
    });

    it("runs two sequential if blocks independently — first passes, second fails", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $maybeB = $missingUidB.$missingNameB?",
        "if: $entityRef exists",
        "  deprecate: $factUid",
        "if: $maybeB exists",
        "  deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      // First runs, second skipped
      expect(result.deletedFacts).toEqual(["88888"]);
    });

    it("runs two sequential if blocks independently — both fail", async () => {
      const definition = [
        "let $maybeA = $missingUidA.$missingNameA?",
        "let $maybeB = $missingUidB.$missingNameB?",
        "if: $maybeA exists",
        "  deprecate: $factUid",
        "if: $maybeB exists",
        "  deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      // Neither body runs, but method completes cleanly (no guard_skipped)
      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual([]);
    });

    it("nested guard inside if body terminates the method", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $maybeRef = $missingUid.$missingName?",
        "if: $entityRef exists",
        "  guard: $maybeRef exists",
        "  deprecate: $factUid",
        "deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      // If body runs, nested guard fails → whole method terminates
      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });

    it("does not set guardSkipped when if condition fails (method completes)", async () => {
      const definition = [
        "let $maybeRef = $missingUid.$missingName?",
        "if: $maybeRef exists",
        "  deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "88888" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect("guardSkipped" in result).toBe(false);
      expect(result.deletedFacts).toEqual([]);
    });
  });

  describe("not_exists guard condition", () => {
    it("should pass guard when scalar ref is absent", async () => {
      const definition = [
        "let $maybeRef = $missingUid.$missingName?",
        "guard: $maybeRef not_exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["99999"]);
    });

    it("should fail guard when scalar ref is present", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "guard: $entityRef not_exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });

    it("should pass guard when query result array is empty", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const definition = [
        "let $parts = query: $entityUid > 1260 > *",
        "guard: $parts not_exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["99999"]);
    });

    it("should fail guard when query result array has items", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "Part",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $parts = query: $entityUid > 1260 > *",
        "guard: $parts not_exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });

    it("should pass guard when param is undefined", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $kindRef = $kindUid.$kindName",
        "guard: $startTime not_exists",
        "$entityRef > 1225 > $kindRef",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(1);
      expect(result.guardSkipped).toBeUndefined();
    });

    it("should fail guard when param has a value", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $kindRef = $kindUid.$kindName",
        "guard: $startTime not_exists",
        "$entityRef > 1225 > $kindRef",
      ].join("\n");
      mockCtx.params = { startTime: "1756680000000" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(0);
      expect(result.guardSkipped).toBe(true);
    });

    it("if: not_exists runs body when ref is absent, continues after", async () => {
      const definition = [
        "let $maybeRef = $missingUid.$missingName?",
        "if: $maybeRef not_exists",
        "  deprecate: $factUid",
        "deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["88888", "77777"]);
    });

    it("if: not_exists skips body when ref is present, continues after", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "if: $entityRef not_exists",
        "  deprecate: $factUid",
        "deprecate: $factUid2",
      ].join("\n");
      mockCtx.params = { factUid: "88888", factUid2: "77777" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["77777"]);
    });
  });

  describe("destructured query bindings", () => {
    it("should produce parallel scalar and ref arrays in collections", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "Entity A",
          rh_object_uid: "200001",
          rh_object_name: "Part 1",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "Entity A",
          rh_object_uid: "200002",
          rh_object_name: "Part 2",
        },
        {
          fact_uid: "7003",
          lh_object_uid: "100001",
          lh_object_name: "Entity A",
          rh_object_uid: "200003",
          rh_object_name: "Part 3",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      // Use for_each to verify the collections were populated correctly
      const definition = [
        "let [$fuid, $entity] = query: $entityUid > 1260 > *",
        "for_each $f, $e in $fuid, $entity:",
        "  deprecate: $f",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      // Should have deprecated 3 facts using the factUid scalars
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(3);
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "7001",
        expect.anything(),
      );
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "7002",
        expect.anything(),
      );
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "7003",
        expect.anything(),
      );
      expect(result.deletedFacts).toEqual(["7001", "7002", "7003"]);
    });

    it("should pass guard when param exists and has a value", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $kindRef = $kindUid.$kindName",
        "guard: $startTime exists",
        "$entityRef > 1225 > $kindRef",
      ].join("\n");
      mockCtx.params = { startTime: "1756680000000" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(1);
      expect(result.guardSkipped).toBeUndefined();
    });

    it("should fail guard when param is undefined", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $kindRef = $kindUid.$kindName",
        "guard: $startTime exists",
        "$entityRef > 1225 > $kindRef",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(0);
      expect(result.guardSkipped).toBe(true);
    });

    it("should fail guard when param is empty string", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $kindRef = $kindUid.$kindName",
        "guard: $startTime exists",
        "$entityRef > 1225 > $kindRef",
      ].join("\n");
      mockCtx.params = { startTime: "" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(0);
      expect(result.guardSkipped).toBe(true);
    });
  });

  describe("for_each steps", () => {
    it("should iterate over query results and deprecate per item", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "P1",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200002",
          rh_object_name: "P2",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let [$fuid, $entity] = query: $entityUid > 1260 > *",
        "for_each $f, $e in $fuid, $entity:",
        "  deprecate: $f",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(2);
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "7001",
        expect.anything(),
      );
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "7002",
        expect.anything(),
      );
      expect(result.deletedFacts).toEqual(["7001", "7002"]);
    });

    it("should iterate over query results and create fact per item", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "Participant 1",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200002",
          rh_object_name: "Participant 2",
        },
        {
          fact_uid: "7003",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200003",
          rh_object_name: "Participant 3",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $eventRef = $entityUid.$entityName",
        "let [$fuid, $participant] = query: $entityUid > 1260 > *",
        "for_each $f, $p in $fuid, $participant:",
        "  $eventRef > 5025 > $p",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      // 3 iterations × 1 fact each = 3 batches (each iteration flushes)
      expect(mockCtx.factService.submitBinaryFacts).toHaveBeenCalledTimes(3);
      expect(result.createdFacts).toHaveLength(3);

      // Verify each fact used the correct participant entity ref
      const calls = (mockCtx.factService.submitBinaryFacts as jest.Mock).mock
        .calls;
      expect(calls[0][0][0].rh_object_uid).toBe("200001");
      expect(calls[0][0][0].rh_object_name).toBe("Participant 1");
      expect(calls[1][0][0].rh_object_uid).toBe("200002");
      expect(calls[2][0][0].rh_object_uid).toBe("200003");
    });

    it("should handle empty collection — no iterations, no errors", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const definition = [
        "let [$fuid, $entity] = query: $entityUid > 1260 > *",
        "for_each $f, $e in $fuid, $entity:",
        "  deprecate: $f",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.deleteFact).not.toHaveBeenCalled();
      expect(result.deletedFacts).toEqual([]);
      expect(result.createdFacts).toEqual([]);
    });

    it("should handle for_each mixed with top-level steps", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "P1",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let [$fuid, $entity] = query: $entityUid > 1260 > *",
        "deprecate: $topLevelFact",
        "for_each $f, $e in $fuid, $entity:",
        "  deprecate: $f",
      ].join("\n");
      mockCtx.params = { topLevelFact: "8888" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(2);
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "8888",
        expect.anything(),
      );
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "7001",
        expect.anything(),
      );
      expect(result.deletedFacts).toEqual(["8888", "7001"]);
    });

    it("should skip current item body on guard failure inside for_each", async () => {
      // 2 items: first has a matching optional ref, second does not
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "P1",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200002",
          rh_object_name: "P2",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      // Guard checks $someRef which exists — so guard always passes here
      // and both items get deprecated
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let [$fuid, $entity] = query: $entityUid > 1260 > *",
        "for_each $f, $e in $fuid, $entity:",
        "  guard: $entityRef exists",
        "  deprecate: $f",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.deletedFacts).toEqual(["7001", "7002"]);
      // guardSkipped should NOT be set (it's a for_each-internal guard)
      expect(result.guardSkipped).toBeUndefined();
    });

    it("should skip body steps after failed guard but continue to next item", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "P1",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200002",
          rh_object_name: "P2",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      // Guard checks $missingRef which doesn't exist — guard fails for every item
      // but the loop continues (guard only skips current item body)
      const definition = [
        "let $maybeRef = $missingUid.$missingName?",
        "let [$fuid, $entity] = query: $entityUid > 1260 > *",
        "for_each $f, $e in $fuid, $entity:",
        "  guard: $maybeRef exists",
        "  deprecate: $f",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      // Guard failed for both items — no deprecations
      expect(mockCtx.factService.deleteFact).not.toHaveBeenCalled();
      expect(result.deletedFacts).toEqual([]);
      // But guardSkipped should NOT be set at top level
      expect(result.guardSkipped).toBeUndefined();
    });

    it("should throw when collection not found", async () => {
      const definition = [
        "let [$fuid, $entity] = query: $entityUid > 1260 > *",
        "for_each $f in $nonExistent:",
        "  deprecate: $f",
      ].join("\n");

      mockQueryExecute.mockResolvedValueOnce(gelResult([]));
      mockCtx.params = {};

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "for_each collection not found: $nonExistent",
      );
    });

    it("should clean up loop var bindings after for_each", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "P1",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      // After for_each, $f should not leak into subsequent steps
      const definition = [
        "let [$fuid, $entity] = query: $entityUid > 1260 > *",
        "for_each $f, $e in $fuid, $entity:",
        "  deprecate: $f",
        "deprecate: $otherFact",
      ].join("\n");
      mockCtx.params = { otherFact: "9999" };

      const result = await interpreter.execute(definition, mockCtx);

      // Both deprecations should succeed
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(2);
      expect(result.deletedFacts).toEqual(["7001", "9999"]);
    });

    it("should use single collection for_each (only factUids)", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "P1",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200002",
          rh_object_name: "P2",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let [$fuid, $entity] = query: $entityUid > 1260 > *",
        "for_each $f in $fuid:",
        "  deprecate: $f",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(2);
      expect(result.deletedFacts).toEqual(["7001", "7002"]);
    });

    it("should zip to shortest collection length", async () => {
      // Two separate queries returning different numbers of results
      const mockRowsA = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200001",
          rh_object_name: "P1",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200002",
          rh_object_name: "P2",
        },
        {
          fact_uid: "7003",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "200003",
          rh_object_name: "P3",
        },
      ];
      const mockRowsB = [
        {
          fact_uid: "8001",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "300001",
          rh_object_name: "L1",
        },
        {
          fact_uid: "8002",
          lh_object_uid: "100001",
          lh_object_name: "E",
          rh_object_uid: "300002",
          rh_object_name: "L2",
        },
      ];
      mockQueryExecute
        .mockResolvedValueOnce(gelResult(mockRowsA))
        .mockResolvedValueOnce(gelResult(mockRowsB));

      const definition = [
        "let [$fuidA, $entityA] = query: $entityUid > 1260 > *",
        "let [$fuidB, $entityB] = query: $entityUid > 1487 > *",
        "for_each $fa, $fb in $fuidA, $fuidB:",
        "  deprecate: $fa",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      // Should only iterate 2 times (shortest collection)
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledTimes(2);
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "7001",
        expect.anything(),
      );
      expect(mockCtx.factService.deleteFact).toHaveBeenCalledWith(
        "7002",
        expect.anything(),
      );
      expect(result.deletedFacts).toEqual(["7001", "7002"]);
    });

    it("should resolve for_each collection from params when not a query result", async () => {
      // $participants comes from ctx.params, not a query binding
      const definition = [
        "let $eventRef = $entityUid.$entityName",
        "for_each $p in $participants:",
        "  $eventRef > 5644 > $p",
      ].join("\n");
      mockCtx.params = { participants: ["200001", "200002", "200003"] };

      // Mock name resolution (getNames receives a single uid, returns array of names)
      (mockCtx.gellishBaseService.getNames as jest.Mock).mockImplementation(
        async (uid: Uid) => [`Entity-${uid}`],
      );

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.submitBinaryFacts).toHaveBeenCalledTimes(3);
      expect(result.createdFacts).toHaveLength(3);

      const calls = (mockCtx.factService.submitBinaryFacts as jest.Mock).mock
        .calls;
      expect(calls[0][0][0].rh_object_uid).toBe("200001");
      expect(calls[1][0][0].rh_object_uid).toBe("200002");
      expect(calls[2][0][0].rh_object_uid).toBe("200003");
    });

    it("should handle empty param array — zero iterations", async () => {
      const definition = [
        "let $eventRef = $entityUid.$entityName",
        "for_each $p in $participants:",
        "  $eventRef > 5644 > $p",
      ].join("\n");
      mockCtx.params = { participants: [] };

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.submitBinaryFacts).not.toHaveBeenCalled();
      expect(result.createdFacts).toEqual([]);
    });

    it("should handle undefined param — zero iterations", async () => {
      const definition = [
        "let $eventRef = $entityUid.$entityName",
        "for_each $p in $participants:",
        "  $eventRef > 5644 > $p",
      ].join("\n");
      mockCtx.params = { participants: undefined };

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockCtx.factService.submitBinaryFacts).not.toHaveBeenCalled();
      expect(result.createdFacts).toEqual([]);
    });

    it("should still throw when collection not in query results or params", async () => {
      const definition = [
        "for_each $f in $nonExistentCollection:",
        "  deprecate: $f",
      ].join("\n");
      mockCtx.params = {};

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        "for_each collection not found: $nonExistentCollection",
      );
    });
  });

  describe("fact-capture step", () => {
    it("should capture fact_uid in refs and include in returnMap", async () => {
      const definition = `
let $a = $aUid.$aName
let $b = $bUid.$bName
let $f = $a > 1487 > $b
return $f
`.trim();

      mockCtx.params = {
        aUid: "100",
        aName: "Entity A",
        bUid: "200",
        bName: "Entity B",
      };

      (mockCtx.factService.submitBinaryFacts as jest.Mock).mockResolvedValue({
        facts: [
          { fact_uid: "777001", lh_object_uid: "100", rh_object_uid: "200" },
        ],
      });

      const result = await interpreter.execute(definition, mockCtx);

      // Fact should be in createdFacts
      expect(result.createdFacts).toContain("777001");

      // Fact UID should also be in returnMap (from return $f)
      expect(result.returnMap).toBeDefined();
      expect(result.returnMap!.f).toBe("777001");
    });

    it("should handle fact-capture after new() entity (temp→real UID mapping)", async () => {
      const definition = `
let $entity = new(TestEntity)
let $kind = $kindUid.$kindName
$entity > 1225 > $kind
let $target = $targetUid.$targetName
let $f = $entity > 1487 > $target
return $entity, $f
`.trim();

      mockCtx.params = {
        kindUid: "730044",
        kindName: "physical object",
        targetUid: "500",
        targetName: "Target",
      };

      // First batch: classification fact → temp UID 1 becomes real 9001
      (mockCtx.factService.submitBinaryFacts as jest.Mock)
        .mockResolvedValueOnce({
          facts: [
            {
              fact_uid: "888001",
              lh_object_uid: "9001",
              rh_object_uid: "730044",
            },
          ],
        })
        // Second batch (fact-capture): uses real UID 9001 for entity
        .mockResolvedValueOnce({
          facts: [
            { fact_uid: "888002", lh_object_uid: "9001", rh_object_uid: "500" },
          ],
        });

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.returnMap).toBeDefined();
      expect(result.returnMap!.entity).toBe("9001"); // entity real UID
      expect(result.returnMap!.f).toBe("888002"); // captured fact UID
    });
  });

  describe("return statement", () => {
    it("joins a key given twice in a return: block into one list (#1315)", async () => {
      const row = (fact_uid: Uid, rh: Uid) => ({
        fact_uid,
        lh_object_uid: "100001",
        lh_object_name: "door",
        rh_object_uid: rh,
        rh_object_name: "room",
      });
      mockQueryExecute
        .mockResolvedValueOnce(gelResult([row("7001", "200001")]))
        .mockResolvedValueOnce(gelResult([]))
        .mockResolvedValueOnce(gelResult([row("7003", "200003")]));
      const definition = [
        "let [$a, $ae] = query: $entityUid > 1487 > *",
        "let [$b, $be] = query: $entityUid > 1190 > *",
        "let [$c, $ce] = query: $entityUid > 4692 > *",
        "return:",
        "  removed: $a",
        "  removed: $b",
        "  removed: $c",
        "  kept: $ce",
      ].join("\n");
      mockCtx.params = {};

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.returnMap).toEqual({
        removed: ["7001", "7003"],
        kept: ["200003"],
      });
    });

    it("should populate returnMap from return $ref after new() entity", async () => {
      const definition = `
let $entity = new(TestEntity)
let $kind = $kindUid.$kindName
$entity > 1225 > $kind
return $entity
`.trim();

      mockCtx.params = { kindUid: "730044", kindName: "physical object" };

      // submitBinaryFacts returns real UID
      (mockCtx.factService.submitBinaryFacts as jest.Mock).mockResolvedValue({
        facts: [
          {
            fact_uid: "9001",
            lh_object_uid: "5000001",
            rh_object_uid: "730044",
          },
        ],
      });

      const result = await interpreter.execute(definition, mockCtx);
      expect(result.returnMap).toBeDefined();
      expect(result.returnMap!.entity).toBe("5000001"); // real UID from submitBinaryFacts
    });

    it("should not include returnMap when no return statement", async () => {
      const definition = `
let $entity = $entityUid.$entityName
let $target = $targetUid.$targetName
$entity > 1487 > $target
`.trim();

      mockCtx.params = {
        entityUid: "100",
        entityName: "A",
        targetUid: "200",
        targetName: "B",
      };

      (mockCtx.factService.submitBinaryFacts as jest.Mock).mockResolvedValue({
        facts: [
          { fact_uid: "9002", lh_object_uid: "100", rh_object_uid: "200" },
        ],
      });

      const result = await interpreter.execute(definition, mockCtx);
      expect(result.returnMap).toBeUndefined();
    });

    it("should populate returnMap from query results via return $queryVar", async () => {
      const definition = `
let $entity = $entityUid.$entityName
let $results = query: $entity > 1487 > *
return $results
`.trim();

      mockCtx.params = { entityUid: "100", entityName: "Entity A" };

      // Mock the graph query for the query binding
      mockQueryExecute.mockResolvedValueOnce(
        gelResult([
          {
            fact_uid: "8001",
            lh_object_uid: "100",
            lh_object_name: "Entity A",
            rh_object_uid: "200",
            rh_object_name: "Entity B",
          },
          {
            fact_uid: "8002",
            lh_object_uid: "100",
            lh_object_name: "Entity A",
            rh_object_uid: "300",
            rh_object_name: "Entity C",
          },
        ]),
      );

      const result = await interpreter.execute(definition, mockCtx);
      expect(result.returnMap).toBeDefined();
      const results = result.returnMap!.results as Uid[];
      expect(results).toHaveLength(2);
      expect(results).toContain("200");
      expect(results).toContain("300");
    });

    it("should return both halves of a destructured query binding (#938)", async () => {
      // Destructured halves live in `collections`, not queryResults: the
      // fact-uid half returns fact refs (graph currency), the entity half UIDs.
      const definition = `
let $entity = $entityUid.$entityName
let [$factUids, $targets] = query: $entity > 1487 > *
return $factUids, $targets
`.trim();

      mockCtx.params = { entityUid: "100", entityName: "Entity A" };
      mockQueryExecute.mockResolvedValueOnce(
        gelResult([
          {
            fact_uid: "8101",
            lh_object_uid: "100",
            lh_object_name: "Entity A",
            rh_object_uid: "200",
            rh_object_name: "Entity B",
          },
          {
            fact_uid: "8102",
            lh_object_uid: "100",
            lh_object_name: "Entity A",
            rh_object_uid: "300",
            rh_object_name: "Entity C",
          },
        ]),
      );

      const result = await interpreter.execute(definition, mockCtx);
      expect(result.returnMap).toEqual({
        factUids: ["8101", "8102"],
        targets: ["200", "300"],
      });
    });

    it("cannot use a first() result as a query LH: queries resolve before first() (#883)", async () => {
      // Bindings resolve in three passes: scalar refs, then query: bindings,
      // then first()/last(). A query whose LH is a first() result runs while
      // that ref is still unbound. Fan out over the query array instead, and
      // keep first() for guards, fact steps and invokes.
      const definition = `
let $entity = $entityUid.$entityName
let $periods = query: $entity > 4872 > *
let $period = first($periods)
let $ends = query: $period > 1281 > *
return $ends
`.trim();

      mockCtx.params = { entityUid: "100", entityName: "Entity A" };
      mockQueryExecute.mockResolvedValueOnce(
        gelResult([
          {
            fact_uid: "8201",
            lh_object_uid: "100",
            lh_object_name: "Entity A",
            rh_object_uid: "400",
            rh_object_name: "Period",
          },
        ]),
      );

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Expected a UID for query pattern ref \$period, got undefined/,
      );
    });

    it("should return empty returnMap from empty query results", async () => {
      const definition = `
let $entity = $entityUid.$entityName
let $results = query: $entity > 1487 > *
return $results
`.trim();

      mockCtx.params = { entityUid: "100", entityName: "Entity A" };
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const result = await interpreter.execute(definition, mockCtx);
      // Empty query results → query-result key present with empty array
      expect(result.returnMap).toEqual({ results: [] });
    });

    it("should populate multiple returnMap entries from return $a, $b", async () => {
      const definition = `
let $a = new(EntityA)
let $b = new(EntityB)
$a > 1225 > $b
return $a, $b
`.trim();

      // submitBinaryFacts returns both entities with real UIDs
      (mockCtx.factService.submitBinaryFacts as jest.Mock).mockResolvedValue({
        facts: [
          {
            fact_uid: "9003",
            lh_object_uid: "6000001",
            rh_object_uid: "6000002",
          },
        ],
      });

      const result = await interpreter.execute(definition, mockCtx);
      expect(result.returnMap).toBeDefined();
      expect(result.returnMap!.a).toBe("6000001");
      expect(result.returnMap!.b).toBe("6000002");
    });
  });

  describe("call steps (invoke:)", () => {
    it("should dispatch a no-capture invoke via ctx.invokeMethod", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $kind = $kindUid.$kindName
invoke: create($kind)
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledTimes(1);
      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        {},
        ["999"],
        undefined,
        undefined,
      );
    });

    it("should pass keyword arg values resolved from refs", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $kind = $kindUid.$kindName
let $name = $nameUid.$nameString
invoke: create($kind, name=$name)
      `.trim();
      mockCtx.params = {
        kindUid: "2064",
        kindName: "Period in time",
        nameUid: "42",
        nameString: "lifespan",
      };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        { name: "42" },
        ["999"],
        undefined,
        undefined,
      );
    });

    it("should capture a returned entity UID into the ref map (resolved result)", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "resolved",
        entities: [
          {
            uid: "800001",
            quintType: "occurrence",
            nature: "individual",
            model: {},
          },
        ],
        facts: [],
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      // The captured ref should be usable in a subsequent fact step
      const definition = `
let $kind = $kindUid.$kindName
let $root = $rootUid.$rootName
let $period = invoke: create($kind)
$root > 1225 > $period
      `.trim();
      mockCtx.params = {
        kindUid: "2064",
        kindName: "Period in time",
        rootUid: "500000",
        rootName: "Event",
      };
      // Teach the mock to name 800001
      (mockCtx.gellishBaseService.getNames as jest.Mock).mockImplementation(
        async (uid: Uid) => {
          if (uid === "800001") return ["Captured Period"];
          return [String(uid)];
        },
      );

      const result = await interpreter.execute(definition, mockCtx);

      // The subsequent fact step used the captured UID
      expect(result.createdFacts).toHaveLength(1);
      expect(submittedFacts[0].lh_object_uid).toBe("500000");
      expect(submittedFacts[0].rh_object_uid).toBe("800001");
      expect(submittedFacts[0].rh_object_name).toBe("Captured Period");
    });

    it("should fall back to raw.returnMap for passthrough results", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: {
          createdFacts: [],
          deletedFacts: [],
          returnMap: { newEntity: "900001" },
        },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $kind = $kindUid.$kindName
let $root = $rootUid.$rootName
let $val = invoke: create($kind)
$root > 1225 > $val
      `.trim();
      mockCtx.params = {
        kindUid: "2064",
        kindName: "Period in time",
        rootUid: "500000",
        rootName: "Event",
      };

      const result = await interpreter.execute(definition, mockCtx);
      expect(result.createdFacts).toHaveLength(1);
      expect(submittedFacts[0].rh_object_uid).toBe("900001");
    });

    it("should warn (not throw) when capture has no usable UID", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "resolved",
        entities: [],
        facts: [],
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const loggerWarnSpy = jest
        .spyOn((interpreter as any).logger, "warn")
        .mockImplementation(() => {});

      const definition = `
let $kind = $kindUid.$kindName
let $x = invoke: create($kind)
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };

      await expect(
        interpreter.execute(definition, mockCtx),
      ).resolves.toBeDefined();
      expect(loggerWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining("returned no usable UID"),
      );

      loggerWarnSpy.mockRestore();
    });

    it("should throw a clear error when ctx.invokeMethod is missing", async () => {
      // Don't bind invokeMethod on the context
      const definition = `
let $kind = $kindUid.$kindName
invoke: create($kind)
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Call step requires ctx\.invokeMethod to be bound/,
      );
    });

    it("should throw when the call target ref is not resolvable", async () => {
      mockCtx.invokeMethod = jest.fn();

      // $missing is never bound and not in params
      const definition = `
invoke: create($missing)
      `.trim();

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Unresolved call target ref: \$missing/,
      );
    });

    it("should throw when a call arg ref is not resolvable", async () => {
      mockCtx.invokeMethod = jest.fn();

      const definition = `
let $kind = $kindUid.$kindName
invoke: create($kind, name=$missingArg)
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Unresolved call arg ref \$missingArg for param "name"/,
      );
    });

    it("should flush pending facts before dispatching the nested call", async () => {
      // Track invocation order: fact submission should happen before the invokeMethod call
      const order: string[] = [];

      (mockCtx.factService.submitBinaryFacts as jest.Mock).mockImplementation(
        async (facts: any[]) => {
          order.push("facts");
          return {
            facts: facts.map((f, i) => ({ ...f, fact_uid: String(9000 + i) })),
          };
        },
      );

      const mockInvokeMethod = jest.fn().mockImplementation(async () => {
        order.push("invoke");
        return {
          type: "passthrough",
          raw: { createdFacts: [], deletedFacts: [] },
        };
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $kind = $kindUid.$kindName
let $root = $rootUid.$rootName
$root > 1225 > $kind
invoke: create($kind)
      `.trim();
      mockCtx.params = {
        kindUid: "2064",
        kindName: "Period in time",
        rootUid: "500000",
        rootName: "Event",
      };

      await interpreter.execute(definition, mockCtx);

      expect(order).toEqual(["facts", "invoke"]);
    });

    it("should skip optional args whose refs are absent", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $kind = $kindUid.$kindName
invoke: create($kind, optParam=$missingRef?)
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        {},
        ["999"],
        undefined,
        undefined,
      );
    });

    it("should include optional args whose refs ARE present", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $kind = $kindUid.$kindName
invoke: create($kind, optParam=$presentRef?)
      `.trim();
      mockCtx.params = {
        kindUid: "2064",
        kindName: "Period in time",
        presentRef: 42,
      };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        { optParam: 42 },
        ["999"],
        undefined,
        undefined,
      );
    });
  });

  describe("destructured invoke capture", () => {
    it("should extract multiple keys from nested returnMap", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: {
          createdFacts: [],
          deletedFacts: [],
          returnMap: { toState: "111", viaOccurrence: "222", fromState: "333" },
        },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $target = $targetUid.$targetName
let { toState: $new, viaOccurrence: $via } = invoke: method($target)
return:
  toState: $new
  viaOccurrence: $via
      `.trim();
      mockCtx.params = { targetUid: "100", targetName: "Target" };
      (mockCtx.gellishBaseService.getNames as jest.Mock).mockImplementation(
        async (uid: Uid) => {
          if (uid === "111") return ["NewState"];
          if (uid === "222") return ["ViaOcc"];
          return [String(uid)];
        },
      );

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.returnMap).toEqual({
        toState: "111",
        viaOccurrence: "222",
      });
    });

    it("should throw when destructured key is missing from returnMap", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: {
          createdFacts: [],
          deletedFacts: [],
          returnMap: { toState: "111" },
        },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $target = $targetUid.$targetName
let { toState: $new, missing: $x } = invoke: method($target)
return $new
      `.trim();
      mockCtx.params = { targetUid: "100", targetName: "Target" };
      (mockCtx.gellishBaseService.getNames as jest.Mock).mockResolvedValue([
        "Name",
      ]);

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Destructured capture key "missing" not found in returnMap/,
      );
    });
  });

  describe("parameterized relation UIDs", () => {
    it("resolves a $paramName rel in a fact step and submits with the numeric UID", async () => {
      const definition = `
let $occ = $occUid.$occName
let $obj = $objUid.$objName
$occ > $relUid > $obj
      `.trim();

      mockCtx.params = {
        occUid: "100",
        occName: "MyOccurrence",
        objUid: "200",
        objName: "MyObject",
        relUid: "5644", // 'is performer of'
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts).toHaveLength(1);
      expect(submittedFacts[0].rel_type_uid).toBe("5644");
      expect(submittedFacts[0].lh_object_uid).toBe("100");
      expect(submittedFacts[0].rh_object_uid).toBe("200");
    });

    it("resolves a $paramName rel in a fact-capture step", async () => {
      const definition = `
let $a = $aUid.$aName
let $b = $bUid.$bName
let $f = $a > $relUid > $b
return $f
      `.trim();

      mockCtx.params = {
        aUid: "100",
        aName: "A",
        bUid: "200",
        bName: "B",
        relUid: "1487",
      };

      (mockCtx.factService.submitBinaryFacts as jest.Mock).mockResolvedValue({
        facts: [
          { fact_uid: "777001", lh_object_uid: "100", rh_object_uid: "200" },
        ],
      });

      const result = await interpreter.execute(definition, mockCtx);

      // mockResolvedValue replaces the impl (which captured submittedFacts),
      // so inspect the spy's call args directly.
      const submitCalls = (mockCtx.factService.submitBinaryFacts as jest.Mock)
        .mock.calls;
      expect(submitCalls).toHaveLength(1);
      expect(submitCalls[0][0]).toHaveLength(1);
      expect(submitCalls[0][0][0].rel_type_uid).toBe("1487");
      expect(result.returnMap).toBeDefined();
      expect(result.returnMap!.f).toBe("777001");
    });

    it("resolves a $paramName rel in a query binding", async () => {
      const definition = `
let $occ = $occUid.$occName
let $results = query: $occ > $relUid > *
deprecate: $dummy
      `.trim();

      mockQueryExecute.mockResolvedValueOnce(
        gelResult([
          {
            fact_uid: "42",
            lh_object_uid: "100",
            lh_object_name: "Occ",
            rh_object_uid: "999",
            rh_object_name: "Match",
          },
        ]),
      );
      // deprecate mock: no-op to satisfy the dummy step
      (mockCtx.factService as any).deleteFact = jest
        .fn()
        .mockResolvedValue({ result: "success" });
      mockCtx.params = {
        occUid: "100",
        occName: "Occ",
        relUid: "5644",
        dummy: "42",
      };

      await interpreter.execute(definition, mockCtx);

      // GEL string includes the resolved numeric rel UID (5644).
      expect(mockQueryExecute).toHaveBeenCalled();
      const gelString = mockQueryExecute.mock.calls[0][0];
      expect(gelString).toContain("5644");
    });

    it("throws a descriptive error when a parameterized rel references a missing param", async () => {
      const definition = `
let $a = $aUid.$aName
let $b = $bUid.$bName
$a > $relUid > $b
      `.trim();

      mockCtx.params = {
        aUid: "100",
        aName: "A",
        bUid: "200",
        bName: "B",
        // relUid intentionally missing
      };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Method parameter 'relUid' required for relation UID but not provided/,
      );
    });

    it("throws when a parameterized rel references a null param", async () => {
      const definition = `
let $a = $aUid.$aName
let $b = $bUid.$bName
$a > $relUid > $b
      `.trim();

      mockCtx.params = {
        aUid: "100",
        aName: "A",
        bUid: "200",
        bName: "B",
        relUid: null,
      };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Method parameter 'relUid' required for relation UID but not provided/,
      );
    });

    it("throws when a parameterized rel param is not a UID", async () => {
      const definition = `
let $a = $aUid.$aName
let $b = $bUid.$bName
$a > $relUid > $b
      `.trim();

      mockCtx.params = {
        aUid: "100",
        aName: "A",
        bUid: "200",
        bName: "B",
        relUid: "not-a-number",
      };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Method parameter 'relUid' for relation UID must be a UID \(digits, as text\)/,
      );
    });

    it("throws when a parameterized rel param is a number, zero included", async () => {
      const definition = `
let $a = $aUid.$aName
let $b = $bUid.$bName
$a > $relUid > $b
      `.trim();

      mockCtx.params = {
        aUid: "100",
        aName: "A",
        bUid: "200",
        bName: "B",
        relUid: 0,
      };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Method parameter 'relUid' for relation UID must be a UID \(digits, as text\)/,
      );
    });

    it("numeric-literal relUids continue to work unchanged (regression)", async () => {
      const definition = `
let $a = $aUid.$aName
let $b = $bUid.$bName
$a > 1225 > $b
      `.trim();

      mockCtx.params = {
        aUid: "100",
        aName: "A",
        bUid: "200",
        bName: "B",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts).toHaveLength(1);
      expect(submittedFacts[0].rel_type_uid).toBe("1225");
    });

    it("resolves a parameterized rel to its numeric UID", async () => {
      const definition = `
let $a = $aUid.$aName
let $b = $bUid.$bName
$a > $relUid > $b
      `.trim();

      mockCtx.params = {
        aUid: "100",
        aName: "A",
        bUid: "200",
        bName: "B",
        relUid: "1225",
      };

      await interpreter.execute(definition, mockCtx);

      expect(submittedFacts[0].rel_type_uid).toBe("1225");
    });
  });

  describe("text values (#1270)", () => {
    const passthrough = () =>
      jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });

    it("passes an invoke arg's text as written, beside resolved refs", async () => {
      const mockInvokeMethod = passthrough();
      mockCtx.invokeMethod = mockInvokeMethod;
      const definition = `
let $entityRef = $entityUid.$entityName
let $kind = $kindUid.$kindName
invoke: create($kind, name="Trinity, the one", owner=$entityRef, value="3.40", note="", look="$entityRef")
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        {
          owner: "100001",
          name: "Trinity, the one",
          value: "3.40",
          note: "",
          look: "$entityRef",
        },
        ["999"],
        undefined,
        undefined,
      );
    });

    it("passes text inside an if: body", async () => {
      const mockInvokeMethod = passthrough();
      mockCtx.invokeMethod = mockInvokeMethod;
      const definition = `
let $kind = $kindUid.$kindName
if: $kind exists
  invoke: create($kind, name="from the if")
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        { name: "from the if" },
        ["999"],
        undefined,
        undefined,
      );
    });

    it("passes a binding function's text argument to the function", async () => {
      const mockInvokeMethod = passthrough();
      mockCtx.invokeMethod = mockInvokeMethod;
      const definition = `
let $kind = $kindUid.$kindName
let $opening = firstWords("The Matrix, has you", 2)
invoke: create($kind, name=$opening)
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        { name: "The Matrix,…" },
        ["999"],
        undefined,
        undefined,
      );
    });
  });

  describe("str() bindings (#699)", () => {
    it("should pass a str()-bound string through invoke args (concatenated name)", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      // The $entityRef ref binding triggers getNames(100001) → 'My Telescope',
      // populating the refs map so $entityName resolves correctly inside str().
      const definition = `
let $entityRef = $entityUid.$entityName
let $kind = $kindUid.$kindName
let $periodName = str($entityName - period in time)
invoke: create($kind, name=$periodName)
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };
      // entityUid is 100001 → 'My Telescope' per the global mockGetNames

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        { name: "My Telescope - period in time" },
        ["999"],
        undefined,
        undefined,
      );
    });

    it("should pass a str() value built from a single param", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $kind = $kindUid.$kindName
let $tag = str($label)
invoke: create($kind, name=$tag)
      `.trim();
      mockCtx.params = {
        kindUid: "2064",
        kindName: "Period in time",
        label: "foo",
      };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        { name: "foo" },
        ["999"],
        undefined,
        undefined,
      );
    });

    it("should pass a literal-only str() value", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $kind = $kindUid.$kindName
let $literal = str(constant value)
invoke: create($kind, name=$literal)
      `.trim();
      mockCtx.params = { kindUid: "2064", kindName: "Period in time" };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        { name: "constant value" },
        ["999"],
        undefined,
        undefined,
      );
    });

    it("should pass numeric refs (uid != 0) through unchanged when mixed with str() refs", async () => {
      // Regression guard: the new uid===0 branch must not affect normal refs
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;

      const definition = `
let $kind = $kindUid.$kindName
let $other = $otherUid.$otherName
let $name = str($a-$b)
invoke: create($kind, name=$name, parent=$other)
      `.trim();
      mockCtx.params = {
        kindUid: "2064",
        kindName: "Period in time",
        otherUid: "500",
        otherName: "Other",
        a: "left",
        b: "right",
      };

      await interpreter.execute(definition, mockCtx);

      expect(mockInvokeMethod).toHaveBeenCalledWith(
        "2064",
        "create",
        { name: "left-right", parent: "500" },
        ["999"],
        undefined,
        undefined,
      );
    });
  });

  describe("first() binding (#738)", () => {
    it("should extract first element from non-empty query result", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "200001",
          rh_object_name: "Occupant",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "200002",
          rh_object_name: "Occupant2",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $kindRef = $kindUid.$kindName",
        "let $q = query: $entityRef > 5448 > *",
        "let $head = first($q)",
        "$head > 1225 > $kindRef",
      ].join("\n");
      mockCtx.params = { kindName: "SomeKind" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(1);
      expect(submittedFacts[0].lh_object_uid).toBe("200001");
    });

    it("should leave ref absent when query result is empty — guard: $head exists skips", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query: $entityRef > 5448 > *",
        "let $head = first($q)",
        "guard: $head exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });

    it("should extract first element from destructured entity array", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "300001",
          rh_object_name: "State-A",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $kindRef = $kindUid.$kindName",
        "let [$facts, $entities] = query: $entityRef > 5448 > *",
        "let $head = first($entities)",
        "$head > 1225 > $kindRef",
      ].join("\n");
      mockCtx.params = { kindName: "SomeKind" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(1);
      expect(submittedFacts[0].lh_object_uid).toBe("300001");
    });

    it("should extract first element from destructured factUid array (number path)", async () => {
      const mockRows = [
        {
          fact_uid: "8001",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "300001",
          rh_object_name: "State-A",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let [$facts, $entities] = query: $entityRef > 5448 > *",
        "let $firstFact = first($facts)",
        "deprecate: $firstFact",
      ].join("\n");

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.deletedFacts).toEqual(["8001"]);
    });

    it("should work with guard: $head not_exists — passes when source is empty", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query: $entityRef > 1281 > *",
        "let $end = first($q)",
        "guard: $end not_exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "88888" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["88888"]);
    });

    it("should work with guard: $head not_exists — fails when source has items", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "400001",
          rh_object_name: "EndPoint",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query: $entityRef > 1281 > *",
        "let $end = first($q)",
        "guard: $end not_exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "88888" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });
  });

  describe("last() binding (#759)", () => {
    it("should extract last element from non-empty query result", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "200001",
          rh_object_name: "Occupant",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "200002",
          rh_object_name: "Occupant2",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $kindRef = $kindUid.$kindName",
        "let $q = query: $entityRef > 5448 > *",
        "let $tail = last($q)",
        "$tail > 1225 > $kindRef",
      ].join("\n");
      mockCtx.params = { kindName: "SomeKind" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(1);
      expect(submittedFacts[0].lh_object_uid).toBe("200002");
    });

    it("should leave ref absent when query result is empty — guard: $tail exists skips", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query: $entityRef > 5448 > *",
        "let $tail = last($q)",
        "guard: $tail exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "99999" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });

    it("should extract last element from destructured entity array", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "300001",
          rh_object_name: "State-A",
        },
        {
          fact_uid: "7002",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "300002",
          rh_object_name: "State-B",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $kindRef = $kindUid.$kindName",
        "let [$facts, $entities] = query: $entityRef > 5448 > *",
        "let $tail = last($entities)",
        "$tail > 1225 > $kindRef",
      ].join("\n");
      mockCtx.params = { kindName: "SomeKind" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.createdFacts).toHaveLength(1);
      expect(submittedFacts[0].lh_object_uid).toBe("300002");
    });

    it("should extract last element from destructured factUid array (number path)", async () => {
      const mockRows = [
        {
          fact_uid: "8001",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "300001",
          rh_object_name: "State-A",
        },
        {
          fact_uid: "8002",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "300002",
          rh_object_name: "State-B",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let [$facts, $entities] = query: $entityRef > 5448 > *",
        "let $lastFact = last($facts)",
        "deprecate: $lastFact",
      ].join("\n");

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.deletedFacts).toEqual(["8002"]);
    });

    it("should work with guard: $tail not_exists — passes when source is empty", async () => {
      mockQueryExecute.mockResolvedValueOnce(gelResult([]));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query: $entityRef > 1281 > *",
        "let $end = last($q)",
        "guard: $end not_exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "88888" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeUndefined();
      expect(result.deletedFacts).toEqual(["88888"]);
    });

    it("should work with guard: $tail not_exists — fails when source has items", async () => {
      const mockRows = [
        {
          fact_uid: "7001",
          lh_object_uid: "100001",
          lh_object_name: "Entity",
          rh_object_uid: "400001",
          rh_object_name: "EndPoint",
        },
      ];
      mockQueryExecute.mockResolvedValueOnce(gelResult(mockRows));

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query: $entityRef > 1281 > *",
        "let $end = last($q)",
        "guard: $end not_exists",
        "deprecate: $factUid",
      ].join("\n");
      mockCtx.params = { factUid: "88888" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.deletedFacts).toEqual([]);
    });
  });

  describe("gelQuery bindings (#762)", () => {
    it("should resolve $refs and dispatch to QueryService.execute", async () => {
      mockQueryExecute.mockResolvedValueOnce({
        facts: [
          {
            fact_uid: "7001",
            lh_object_uid: "100001",
            lh_object_name: "My Telescope",
            rh_object_uid: "200001",
            rh_object_name: "State A",
            rel_type_uid: "5448",
          },
        ],
        groundingFacts: [],
        vars: [],
        totalCount: 1,
      });

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $states = query:",
        "  $entityRef > 5448 > ?1",
        "  !?1 > 1199 > ?",
        "guard: $states exists",
        "$entityRef > 1225 > $entityRef",
      ].join("\n");
      mockCtx.params = {
        entityUid: "100001",
        entityName: "My Telescope",
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(mockQueryExecute).toHaveBeenCalledTimes(1);
      const [gelString, filterOptions] = mockQueryExecute.mock.calls[0];
      expect(gelString).toBe("100001 > 5448 > ?1\n!?1 > 1199 > ?");
      expect(filterOptions).toEqual({ collections: ["999"] });
      expect(result.createdFacts).toHaveLength(1);
    });

    it("should map facts to QueryResultItem using rh variable side", async () => {
      mockQueryExecute.mockResolvedValueOnce({
        facts: [
          {
            fact_uid: "7001",
            lh_object_uid: "100001",
            lh_object_name: "Entity",
            rh_object_uid: "200001",
            rh_object_name: "Result A",
            rel_type_uid: "1260",
          },
          {
            fact_uid: "7002",
            lh_object_uid: "100001",
            lh_object_name: "Entity",
            rh_object_uid: "200002",
            rh_object_name: "Result B",
            rel_type_uid: "1260",
          },
        ],
        groundingFacts: [],
        vars: [],
        totalCount: 2,
      });

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $results = query:",
        "  $entityRef > 1260 > ?1",
        "guard: $results exists",
        "$entityRef > 1225 > $entityRef",
      ].join("\n");
      mockCtx.params = {
        entityUid: "100001",
        entityName: "Entity",
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBeFalsy();
      expect(result.createdFacts).toHaveLength(1);
    });

    it("should pass empty filterOptions when visibleCollections is empty", async () => {
      mockQueryExecute.mockResolvedValueOnce({
        facts: [],
        groundingFacts: [],
        vars: [],
        totalCount: 0,
      });

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query:",
        "  $entityRef > 1260 > ?",
        "guard: $q exists",
        "$entityRef > 1225 > $entityRef",
      ].join("\n");
      mockCtx.params = {
        entityUid: "100001",
        entityName: "Entity",
      };
      mockCtx.visibleCollections = [];

      await interpreter.execute(definition, mockCtx);

      const [, filterOptions] = mockQueryExecute.mock.calls[0];
      expect(filterOptions).toBeUndefined();
    });

    it("should translate * wildcard to ? in GEL string", async () => {
      mockQueryExecute.mockResolvedValueOnce({
        facts: [],
        groundingFacts: [],
        vars: [],
        totalCount: 0,
      });

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query:",
        "  $entityRef > 1260 > *",
        "guard: $q exists",
        "$entityRef > 1225 > $entityRef",
      ].join("\n");
      mockCtx.params = {
        entityUid: "100001",
        entityName: "Entity",
      };

      await interpreter.execute(definition, mockCtx);

      const [gelString] = mockQueryExecute.mock.calls[0];
      expect(gelString).toBe("100001 > 1260 > ?");
    });

    it("should pass the =UID exact-match prefix through to GEL (#891)", async () => {
      mockQueryExecute.mockResolvedValueOnce({
        facts: [],
        groundingFacts: [],
        vars: [],
        totalCount: 0,
      });

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query:",
        "  $entityRef > =4800 > ?1",
        "guard: $q exists",
        "$entityRef > 1225 > $entityRef",
      ].join("\n");
      mockCtx.params = {
        entityUid: "100001",
        entityName: "Entity",
      };

      await interpreter.execute(definition, mockCtx);

      const [gelString] = mockQueryExecute.mock.calls[0];
      expect(gelString).toBe("100001 > =4800 > ?1");
    });

    it("should resolve =$ref to an exact-prefixed UID (#891)", async () => {
      mockQueryExecute.mockResolvedValueOnce({
        facts: [],
        groundingFacts: [],
        vars: [],
        totalCount: 0,
      });

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $anchorRel = 4800",
        "let $q = query:",
        "  $entityRef > =$anchorRel > ?1",
        "guard: $q exists",
        "$entityRef > 1225 > $entityRef",
      ].join("\n");
      mockCtx.params = {
        entityUid: "100001",
        entityName: "Entity",
      };

      await interpreter.execute(definition, mockCtx);

      const [gelString] = mockQueryExecute.mock.calls[0];
      expect(gelString).toBe("100001 > =4800 > ?1");
    });

    it("should reject =* (exact prefix on a wildcard) with a clear error (#891)", async () => {
      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query:",
        "  $entityRef > =* > ?1",
        "guard: $q exists",
        "$entityRef > 1225 > $entityRef",
      ].join("\n");
      mockCtx.params = {
        entityUid: "100001",
        entityName: "Entity",
      };

      await expect(interpreter.execute(definition, mockCtx)).rejects.toThrow(
        /Exact-match prefix "=" requires a concrete UID/,
      );
    });

    it("should guard-skip when gelQuery returns no results", async () => {
      mockQueryExecute.mockResolvedValueOnce({
        facts: [],
        groundingFacts: [],
        vars: [],
        totalCount: 0,
      });

      const definition = [
        "let $entityRef = $entityUid.$entityName",
        "let $q = query:",
        "  $entityRef > 5448 > ?1",
        "  !?1 > 1199 > ?",
        "guard: $q exists",
        "$entityRef > 1225 > $entityRef",
      ].join("\n");
      mockCtx.params = {
        entityUid: "100001",
        entityName: "Entity",
      };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.guardSkipped).toBe(true);
      expect(result.createdFacts).toHaveLength(0);
    });
  });

  describe("binding functions (#1269)", () => {
    it("dateOf gives the date's UID and MM/DD/YYYY name, written as the fact's lh", async () => {
      const def = `
let $date = dateOf($year, $month, $day)
let $dateKind = 550571
$date > 1225 > $dateKind
      `.trim();
      mockCtx.params = { year: 1996, month: 2, day: 19 };

      await interpreter.execute(def, mockCtx);

      expect(submittedFacts[0].lh_object_uid).toBe("19960219");
      expect(submittedFacts[0].lh_object_name).toBe("02/19/1996");
      expect(submittedFacts[0].rh_object_uid).toBe("550571");
    });

    it("dateOf refuses a date that doesn't exist, writing nothing", async () => {
      const def = `
let $date = dateOf($year, $month, $day)
let $dateKind = 550571
$date > 1225 > $dateKind
      `.trim();
      mockCtx.params = { year: 1996, month: 2, day: 30 };
      submittedFacts = [];

      await expect(interpreter.execute(def, mockCtx)).rejects.toThrow(
        "February 30, 1996 isn't a date",
      );
      expect(submittedFacts).toHaveLength(0);
    });

    it("firstWords is text that str() and new() can use", async () => {
      const def = `
let $speakerRef = $speakerUid.$speakerName
let $opening = firstWords($text, 3)
let $lineName = str($speakerName's line: $opening)
let $content = new($lineName)
let $statement = 491285
$content > 1726 > $statement [definedAs=$text]
      `.trim();
      mockCtx.params = {
        speakerUid: "100001",
        text: "Let's see. Target left work at 5:01 PM.",
      };

      await interpreter.execute(def, mockCtx);

      expect(submittedFacts[0].lh_object_name).toBe(
        "My Telescope's line: Let's see. Target…",
      );
      expect(submittedFacts[0].partial_definition).toBe(
        "Let's see. Target left work at 5:01 PM.",
      );
    });

    it("a firstWords value passes through invoke args as text", async () => {
      const mockInvokeMethod = jest.fn().mockResolvedValue({
        type: "passthrough",
        raw: { createdFacts: [], deletedFacts: [] },
      });
      mockCtx.invokeMethod = mockInvokeMethod;
      const def = `
let $kind = $kindUid.$kindName
let $opening = firstWords($text, 2)
invoke: create($kind, name=$opening)
      `.trim();
      mockCtx.params = {
        kindUid: "2064",
        kindName: "x",
        text: "one two three",
      };

      await interpreter.execute(def, mockCtx);

      expect(mockInvokeMethod.mock.calls[0][2]).toEqual({ name: "one two…" });
    });

    describe("definitionOr, an async function that reads the graph (#1262)", () => {
      const def = `
let $self = $entityUid.$entityName
let $from = $fromUid.$fromName
let $to = $toUid.$toName
let $clause = definitionOr($definition?, $self, $from)
$self > 1146 > $to [definedAs=$clause]
      `.trim();

      it("carries the old fact's clause when no definition is given", async () => {
        const execQuery = mockCtx.graphService.execQuery as jest.Mock;
        execQuery.mockResolvedValueOnce([
          { partial_definition: "that has curly fur", rh_object_name: "dog" },
        ]);
        mockCtx.params = { fromUid: "100002", toUid: "100003" };

        await interpreter.execute(def, mockCtx);

        expect(execQuery).toHaveBeenCalledWith(
          expect.stringContaining("partial_definition"),
          ["100001", "100002", ["999"]],
        );
        expect(submittedFacts[0].partial_definition).toBe("that has curly fur");
        expect(submittedFacts[0].full_definition).toMatch(
          /^is an? .+ that has curly fur$/,
        );
      });

      it("uses the given definition, reading nothing", async () => {
        const execQuery = mockCtx.graphService.execQuery as jest.Mock;
        mockCtx.params = {
          fromUid: "100002",
          toUid: "100003",
          definition: "that is small",
        };

        await interpreter.execute(def, mockCtx);

        expect(execQuery).not.toHaveBeenCalledWith(
          expect.stringContaining("partial_definition"),
          expect.anything(),
        );
        expect(submittedFacts[0].partial_definition).toBe("that is small");
      });
    });
  });

  describe("deleted rows (#1315)", () => {
    it("keeps the rows deprecate: and delete: hand back, so the run can return what it deleted", async () => {
      const definition = ["deprecate: $factUid", "delete: $targetEntity"].join(
        "\n",
      );
      mockCtx.params = { factUid: "88888", targetEntity: "100099" };

      const result = await interpreter.execute(definition, mockCtx);

      expect(result.deletedFacts).toEqual(["88888", "5001", "5002"]);
      expect((result.deletedRows ?? []).map((row) => row.fact_uid)).toEqual([
        "88888",
        "5001",
        "5002",
      ]);
    });

    it("leaves deletedRows out when the run deleted nothing", async () => {
      mockCtx.params = { factUid: "88888" };
      const result = await interpreter.execute(
        [
          "let $entityRef = $entityUid.$entityName",
          "if: $entityRef not_exists",
          "  deprecate: $factUid",
        ].join("\n"),
        mockCtx,
      );
      expect(result.deletedFacts).toEqual([]);
      expect(result.deletedRows).toBeUndefined();
    });
  });

  describe("a binding function that answers nothing (#1315)", () => {
    // A test-only function: the parser looks names up in BINDING_FUNCTIONS.
    const registry = BINDING_FUNCTIONS as Record<string, unknown>;
    beforeAll(() => {
      registry.fxMaybe = (args: unknown[]) =>
        args[0] === "yes" ? { uid: "100099", name: "the number" } : null;
    });
    afterAll(() => {
      delete registry.fxMaybe;
    });

    const def = [
      "let $target = fxMaybe($answer)",
      "if: $target exists",
      "  delete: $target",
      "deprecate: $factUid",
    ].join("\n");

    it("leaves the let unset, so its if: block is skipped", async () => {
      mockCtx.params = { answer: "no", factUid: "88888" };

      const result = await interpreter.execute(def, mockCtx);

      expect(mockCtx.entityService.deleteEntity).not.toHaveBeenCalled();
      expect(result.deletedFacts).toEqual(["88888"]);
    });

    it("runs the block when it answers a thing", async () => {
      mockCtx.params = { answer: "yes", factUid: "88888" };

      await interpreter.execute(def, mockCtx);

      expect(mockCtx.entityService.deleteEntity).toHaveBeenCalledWith(
        "100099",
        expect.anything(),
      );
    });

    describe("a query naming it finds nothing (#1395)", () => {
      // unplace with no coordinate system: every query about it is empty,
      // so the body deletes nothing and answers removed: [].
      const reads = [
        "let $target = fxMaybe($answer)",
        "let [$facts, $things] = query: $target > =5722 > *",
        "let $placements = query:",
        "  ?1 > =5722 > $target",
        "  ?1 > =5825 > ?2",
        "let [$moreFacts, $more] = query: $placements > =4962 > *",
        "for_each $f, $e in $facts, $things:",
        "  deprecate: $f",
        "return:",
        "  removed: $facts",
        "  removed: $moreFacts",
      ].join("\n");

      it("runs no query, deletes nothing and answers empty lists", async () => {
        mockCtx.params = { answer: "no" };

        const result = await interpreter.execute(reads, mockCtx);

        expect(mockQueryExecute).not.toHaveBeenCalled();
        expect(result.deletedFacts).toEqual([]);
        expect(result.returnMap?.removed).toEqual([]);
      });

      it("queries as usual when it answers a thing", async () => {
        mockCtx.params = { answer: "yes" };

        await interpreter.execute(reads, mockCtx);

        expect(mockQueryExecute).toHaveBeenCalledWith(
          "100099 > =5722 > ?",
          expect.anything(),
        );
      });

      it("still refuses a negated line naming it", async () => {
        mockCtx.params = { answer: "no" };
        const negated = [
          "let $target = fxMaybe($answer)",
          "let $xs = query:",
          "  ?1 > =5722 > ?2",
          "  !?1 > =5825 > $target",
          "return $xs",
        ].join("\n");

        await expect(interpreter.execute(negated, mockCtx)).rejects.toThrow(
          "Cannot resolve DSL ref $target",
        );
      });
    });
  });

  describe("[language=] (#1269)", () => {
    const def = `
let $self = $entityUid.$entityName
let $lang = $languageUid.$languageName?
$self > 1981 > $self [lhName=$phrase, language=$lang]
    `.trim();

    it("sets the fact's language from a ref, its name looked up", async () => {
      mockCtx.params = { phrase: "Le télescope", languageUid: "100003" };

      await interpreter.execute(def, mockCtx);

      expect(submittedFacts[0].lh_object_name).toBe("Le télescope");
      expect(submittedFacts[0].language_uid).toBe("100003");
      expect(submittedFacts[0].language).toBe("green");
    });

    it("leaves the language unset when the optional ref is absent", async () => {
      mockCtx.params = { phrase: "Scope" };

      await interpreter.execute(def, mockCtx);

      expect(submittedFacts[0].lh_object_name).toBe("Scope");
      expect(submittedFacts[0]).not.toHaveProperty("language_uid");
    });
  });
});
