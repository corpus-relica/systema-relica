import { Test, TestingModule } from "@nestjs/testing";
import { FactOrchestrationService } from "./fact-orchestration.service";
import { ArchivistService } from "../foundation/core/archivist/archivist.service";
import { ModelTypeDetectorService } from "../validation/model-type-detector.service";
import { ModelValidationService } from "../validation/model-validation.service";

describe("FactOrchestrationService", () => {
  let service: FactOrchestrationService;
  let typeDetector: jest.Mocked<ModelTypeDetectorService>;
  let validator: jest.Mocked<ModelValidationService>;

  beforeEach(async () => {
    const mockArchivistService = {
      // The preview asks Archivist's dry run about its facts (#1105).
      checkFacts: jest.fn().mockResolvedValue({ status: "unavailable" }),
    };

    const mockTypeDetector = {
      detectModelType: jest.fn(),
    };

    const mockValidator = {
      validateModel: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactOrchestrationService,
        {
          provide: ArchivistService,
          useValue: mockArchivistService,
        },
        {
          provide: ModelTypeDetectorService,
          useValue: mockTypeDetector,
        },
        {
          provide: ModelValidationService,
          useValue: mockValidator,
        },
      ],
    }).compile();

    service = module.get<FactOrchestrationService>(FactOrchestrationService);
    typeDetector = module.get(ModelTypeDetectorService);
    validator = module.get(ModelValidationService);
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
  });

  describe("previewModel", () => {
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

      const result = await service.previewModel(model, ["500"]);

      expect(result.modelType).toBe("kind-of-physical-object");
      expect(result.facts).toHaveLength(2); // Stub facts
      expect(result.facts[0].partial_definition).toContain("Physical object");
    });
  });
});
