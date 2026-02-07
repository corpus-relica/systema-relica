import { Test, TestingModule } from "@nestjs/testing";
import { Logger } from "@nestjs/common";
import { FactOrchestrationService } from "./fact-orchestration.service";
import { ArchivistService } from "../foundation/core/archivist/archivist.service";
import { ModelRetrievalService } from "../model-retrieval/model-retrieval.service";
import { ModelTypeDetectorService } from "../validation/model-type-detector.service";
import { ModelValidationService } from "../validation/model-validation.service";
import { TemporalGenerationService } from "../temporal/temporal-generation.service";

describe("FactOrchestrationService", () => {
  let service: FactOrchestrationService;
  let archivistService: jest.Mocked<ArchivistService>;
  let modelRetrievalService: jest.Mocked<ModelRetrievalService>;
  let typeDetector: jest.Mocked<ModelTypeDetectorService>;
  let validator: jest.Mocked<ModelValidationService>;
  // let temporalGenerator: jest.Mocked<TemporalGenerationService>;

  beforeEach(async () => {
    const mockArchivistService = {
      // Add mock methods as needed
    };

    const mockModelRetrievalService = {
      // Add mock methods as needed
    };

    const mockTypeDetector = {
      detectModelType: jest.fn(),
      detectTemporalType: jest.fn(),
    };

    const mockValidator = {
      validateModel: jest.fn(),
      validateTemporalEntity: jest.fn(),
    };

    const mockTemporalGenerator = {
      canHandle: jest.fn(),
      generateFacts: jest.fn(),
      validateModel: jest.fn(),
      getSupportedTypes: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactOrchestrationService,
        {
          provide: ArchivistService,
          useValue: mockArchivistService,
        },
        {
          provide: ModelRetrievalService,
          useValue: mockModelRetrievalService,
        },
        {
          provide: ModelTypeDetectorService,
          useValue: mockTypeDetector,
        },
        {
          provide: ModelValidationService,
          useValue: mockValidator,
        },
        {
          provide: TemporalGenerationService,
          useValue: mockTemporalGenerator,
        },
      ],
    }).compile();

    service = module.get<FactOrchestrationService>(FactOrchestrationService);
    archivistService = module.get(ArchivistService);
    modelRetrievalService = module.get(ModelRetrievalService);
    typeDetector = module.get(ModelTypeDetectorService);
    validator = module.get(ModelValidationService);
    temporalGenerator = module.get(TemporalGenerationService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("backward compatibility methods", () => {
    it("should delegate detectModelType to type detector", () => {
      const model = { type: "point-in-time" };
      typeDetector.detectModelType.mockReturnValue("temporal-entity" as any);

      const result = service.detectModelType(model);

      expect(typeDetector.detectModelType).toHaveBeenCalledWith(model);
      expect(result).toBe("temporal-entity");
    });

    it("should delegate validateModel to validator", () => {
      const model = { name: "test" };
      const validationResult = { valid: true, errors: [], warnings: [] };
      validator.validateModel.mockReturnValue(validationResult);

      const result = service.validateModel(model);

      expect(validator.validateModel).toHaveBeenCalledWith(model, {
        allowPartial: false,
      });
      expect(result).toBe(validationResult);
    });

    it("should delegate validateIndividualTemporalEntity to temporal generator", () => {
      const model = { temporalType: "point" };
      const options = { allowPartial: true };
      const validationResult = { valid: true, errors: [], warnings: [] };
      temporalGenerator.validateModel.mockReturnValue(validationResult);

      const result = service.validateIndividualTemporalEntity(model, options);

      expect(temporalGenerator.validateModel).toHaveBeenCalledWith(
        model,
        options,
      );
      expect(result).toBe(validationResult);
    });

    it("should delegate generateTemporalEntityFacts to temporal generator", async () => {
      const model = { temporalType: "point" };
      const options = { preview: true, allowPartial: true };
      const facts = [{ partial_definition: "test fact" }];
      temporalGenerator.generateFacts.mockResolvedValue(facts as any);

      const result = await service.generateTemporalEntityFacts(model, options);

      expect(temporalGenerator.generateFacts).toHaveBeenCalledWith(
        model,
        options,
      );
      expect(result).toBe(facts);
    });
  });

  describe("previewModel", () => {
    it("should use temporal generator for temporal entities", async () => {
      const model = { temporalType: "point", name: "Test" };
      typeDetector.detectModelType.mockReturnValue("temporal-entity" as any);
      temporalGenerator.canHandle.mockReturnValue(true);
      temporalGenerator.validateModel.mockReturnValue({
        valid: true,
        errors: [],
        warnings: [],
      });
      temporalGenerator.generateFacts.mockResolvedValue([
        { partial_definition: "test fact" },
      ] as any);

      const result = await service.previewModel(model);

      expect(temporalGenerator.validateModel).toHaveBeenCalledWith(model, {
        allowPartial: true,
      });
      expect(temporalGenerator.generateFacts).toHaveBeenCalledWith(model, {
        preview: true,
        allowPartial: true,
        collection: undefined,
      });
      expect(result.modelType).toBe("temporal-entity");
      expect(result.facts).toHaveLength(1);
    });

    it("should fallback to stubs for unsupported types", async () => {
      const model = {
        nature: "kind",
        category: "physical-object",
        name: "Test Object",
      };
      typeDetector.detectModelType.mockReturnValue(
        "kind-of-physical-object" as any,
      );
      // No generator handles this type
      validator.validateModel.mockReturnValue({
        valid: true,
        errors: [],
        warnings: [],
      });

      const result = await service.previewModel(model);

      expect(result.modelType).toBe("kind-of-physical-object");
      expect(result.facts).toHaveLength(2); // Stub facts
      expect(result.facts[0].partial_definition).toContain("Physical object");
    });
  });

  describe("createModel", () => {
    it("should create temporal entity with specialized validation", async () => {
      const model = { temporalType: "point", name: "Test Event" };
      const options = { collection: "Test Collection" };

      typeDetector.detectModelType.mockReturnValue("temporal-entity" as any);
      temporalGenerator.canHandle.mockReturnValue(true);
      temporalGenerator.validateModel.mockReturnValue({
        valid: true,
        errors: [],
        warnings: [],
      });

      const result = await service.createModel(model, options);

      expect(temporalGenerator.validateModel).toHaveBeenCalledWith(model, {
        allowPartial: false,
      });
      expect(result.modelType).toBe("temporal-entity");
      expect(result.factIds).toHaveLength(2);
      expect(result.collection).toBe("Test Collection");
    });

    it("should skip validation when requested", async () => {
      const model = { temporalType: "point" }; // Invalid - missing name
      const options = { skipValidation: true };

      typeDetector.detectModelType.mockReturnValue("temporal-entity" as any);

      const result = await service.createModel(model, options);

      expect(temporalGenerator.validateModel).not.toHaveBeenCalled();
      expect(validator.validateModel).not.toHaveBeenCalled();
      expect(result.modelType).toBe("temporal-entity");
    });

    it("should throw error on validation failure", async () => {
      const model = { temporalType: "point" }; // Invalid - missing name

      typeDetector.detectModelType.mockReturnValue("temporal-entity" as any);
      temporalGenerator.canHandle.mockReturnValue(true);
      temporalGenerator.validateModel.mockReturnValue({
        valid: false,
        errors: ["Entity name is required"],
        warnings: [],
      });

      await expect(service.createModel(model)).rejects.toThrow(
        "Model validation failed: Entity name is required",
      );
    });
  });
});
