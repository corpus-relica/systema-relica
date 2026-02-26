import { Test, TestingModule } from "@nestjs/testing";
import { PhysicalObjectReader } from "../../../../src/domains/physical-object/definition/physical-object.reader";
import { ArchivistService } from "../../../../src/foundation/core/archivist/archivist.service";

describe("PhysicalObjectReader", () => {
  let service: PhysicalObjectReader;
  let archivistService: jest.Mocked<ArchivistService>;

  beforeEach(async () => {
    const mockArchivistService = {
      searchFacts: jest.fn(),
      getFactById: jest.fn(),
      getRelatedFacts: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PhysicalObjectReaderService,
        {
          provide: ArchivistService,
          useValue: mockArchivistService,
        },
      ],
    }).compile();

    service = module.get<PhysicalObjectReaderService>(
      PhysicalObjectReaderService,
    );
    archivistService = module.get(ArchivistService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("getPhysicalObject", () => {
    it("should retrieve a physical object by UID", async () => {
      const mockFacts = [
        {
          lh_object_uid: 123456,
          rel_type_uid: 5025, // is classified as
          rh_object_uid: 730044, // physical object
          partial_definition: "Car is a physical object",
        },
        {
          lh_object_uid: 123456,
          rel_type_uid: 5520, // has as aspect
          rh_object_uid: 789012,
          partial_definition: "Car has color red",
        },
      ];

      archivistService.getRelatedFacts.mockResolvedValue(mockFacts);

      const result = await service.getPhysicalObject(123456);

      expect(archivistService.getRelatedFacts).toHaveBeenCalledWith(123456);
      expect(result).toBeDefined();
      expect(result.uid).toBe(123456);
      expect(result.type).toBe("physical-object");
      expect(result.aspects).toHaveLength(1);
    });

    it("should handle physical object not found", async () => {
      archivistService.getRelatedFacts.mockResolvedValue([]);

      await expect(service.getPhysicalObject(999999)).rejects.toThrow(
        "Physical object with UID 999999 not found",
      );
    });
  });

  describe("searchPhysicalObjects", () => {
    it("should search for physical objects by criteria", async () => {
      const mockSearchResults = [
        {
          lh_object_uid: 123456,
          lh_object_name: "Car",
          rel_type_uid: 5025,
          rh_object_uid: 730044,
          partial_definition: "Car is a physical object",
        },
        {
          lh_object_uid: 234567,
          lh_object_name: "Truck",
          rel_type_uid: 5025,
          rh_object_uid: 730044,
          partial_definition: "Truck is a physical object",
        },
      ];

      archivistService.searchFacts.mockResolvedValue(mockSearchResults);

      const result = await service.searchPhysicalObjects({
        name: "vehicle",
        category: "transport",
      });

      expect(archivistService.searchFacts).toHaveBeenCalledWith({
        rh_object_uid: 730044, // physical object
        partial_definition_contains: "vehicle",
      });
      expect(result).toHaveLength(2);
      expect(result[0].name).toBe("Car");
      expect(result[1].name).toBe("Truck");
    });
  });

  describe("getPhysicalObjectHierarchy", () => {
    it("should retrieve object hierarchy", async () => {
      const mockHierarchyFacts = [
        {
          lh_object_uid: 123456,
          rel_type_uid: 1146, // is a specialization of
          rh_object_uid: 730044, // physical object
        },
        {
          lh_object_uid: 234567,
          rel_type_uid: 1146,
          rh_object_uid: 123456, // parent object
        },
      ];

      archivistService.searchFacts.mockResolvedValue(mockHierarchyFacts);

      const result = await service.getPhysicalObjectHierarchy(234567);

      expect(result).toBeDefined();
      expect(result.parents).toContain(123456);
      expect(result.root).toBe(730044);
    });
  });

  describe("validatePhysicalObjectRelations", () => {
    it("should validate object relationships", async () => {
      const mockRelations = [
        {
          lh_object_uid: 123456,
          rel_type_uid: 5520, // has as aspect
          rh_object_uid: 789012,
        },
        {
          lh_object_uid: 123456,
          rel_type_uid: 1826, // has as part
          rh_object_uid: 345678,
        },
      ];

      archivistService.getRelatedFacts.mockResolvedValue(mockRelations);

      const result = await service.validatePhysicalObjectRelations(123456);

      expect(result.valid).toBe(true);
      expect(result.aspectCount).toBe(1);
      expect(result.partCount).toBe(1);
      expect(result.warnings).toHaveLength(0);
    });
  });
});
