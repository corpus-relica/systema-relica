import { Test, TestingModule } from "@nestjs/testing";
import { ModelRetrievalService } from "./model-retrieval.service";
import { ArchivistService } from "../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../foundation/core/entity/entity-base.service";
import { PhysicalObjectReader } from "../domains/physical-object/definition/physical-object.reader";
import { AspectReader } from "../domains/aspect/definition/aspect.reader";
import { RoleReader } from "../domains/role/definition/role.reader";
import { RelationReader } from "../domains/relation/definition/relation.reader";
import { OccurrenceReader } from "../domains/occurrence/definition/occurrence.reader";

describe("ModelRetrievalService", () => {
  let service: ModelRetrievalService;
  let archivistService: ArchivistService;
  let module: TestingModule;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [
        ModelRetrievalService,
        {
          provide: ArchivistService,
          useValue: {
            getEntityType: jest.fn(),
            getEntityCategory: jest.fn(),
          },
        },
        {
          provide: "ARCHIVIST_CLIENT",
          useValue: {
            getEntityType: jest.fn(),
            getEntityCategory: jest.fn(),
          },
        },
        {
          provide: EntityBaseService,
          useValue: {
            retrieveKindOfEntityModel: jest.fn(),
          },
        },
        {
          provide: PhysicalObjectReader,
          useValue: {
            retrieveKindOfPhysicalObjectModel: jest.fn(),
            retrieveIndividualPhysicalObjectModel: jest.fn(),
          },
        },
        {
          provide: AspectReader,
          useValue: {
            retrieveKindOfAspectModel: jest.fn(),
            retrieveIndividualAspectModel: jest.fn(),
          },
        },
        {
          provide: RoleReader,
          useValue: {
            retrieveKindOfRoleModel: jest.fn(),
          },
        },
        {
          provide: RelationReader,
          useValue: {
            retrieveKindOfRelationModel: jest.fn(),
            retrieveIndividualRelationModel: jest.fn(),
          },
        },
        {
          provide: OccurrenceReader,
          useValue: {
            retrieveKindOfOccurrenceModel: jest.fn(),
            retrieveIndividualOccurrenceModel: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<ModelRetrievalService>(ModelRetrievalService);
    archivistService = module.get<ArchivistService>(ArchivistService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("retrieveSemanticModel", () => {
    it("should route to physical object service for kinds", async () => {
      const uid = 12345;

      jest.spyOn(archivistService, "getEntityType").mockResolvedValue("kind");
      jest
        .spyOn(archivistService, "getEntityCategory")
        .mockResolvedValue("physical object");

      const physicalObjectService =
        module.get<PhysicalObjectReader>(PhysicalObjectReader);
      const mockModel = {
        uid,
        name: "Test Physical Object",
        nature: "kind" as const,
      };
      jest
        .spyOn(physicalObjectService, "retrieveKindOfPhysicalObjectModel")
        .mockResolvedValue(mockModel as any);

      const result = await service.retrieveSemanticModel(uid);

      expect(archivistService.getEntityType).toHaveBeenCalledWith(uid);
      expect(archivistService.getEntityCategory).toHaveBeenCalledWith(uid);
      expect(
        physicalObjectService.retrieveKindOfPhysicalObjectModel,
      ).toHaveBeenCalledWith(uid);
      expect(result).toBe(mockModel);
    });
  });

  describe("retrieveSemanticModelBatch", () => {
    it("should retrieve multiple semantic models", async () => {
      const uids = [123, 456];

      jest
        .spyOn(service, "retrieveSemanticModel")
        .mockResolvedValueOnce({
          uid: 123,
          name: "Model 1",
          nature: "kind",
        } as any)
        .mockResolvedValueOnce({
          uid: 456,
          name: "Model 2",
          nature: "individual",
        } as any);

      const result = await service.retrieveSemanticModelBatch(uids);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({ uid: 123, name: "Model 1", nature: "kind" });
      expect(result[1]).toEqual({
        uid: 456,
        name: "Model 2",
        nature: "individual",
      });
    });
  });
});
