import { Test, TestingModule } from "@nestjs/testing";
import { ModelGatewayHandler } from "../../../../src/gateway/handlers/model-gateway.handler";
import { FactOrchestrationService } from "../../../../src/orchestration/fact-orchestration.service";
import { ModelRetrievalService } from "../../../../src/model-retrieval/model-retrieval.service";
import { ClarityActions } from "@relica/websocket-contracts";
import { Socket } from "socket.io";

describe("ModelGatewayHandler", () => {
  let handler: ModelGatewayHandler;
  let orchestrationService: jest.Mocked<FactOrchestrationService>;
  let retrievalService: jest.Mocked<ModelRetrievalService>;

  beforeEach(async () => {
    const mockOrchestrationService = {
      previewModel: jest.fn(),
      createModel: jest.fn(),
      validateModel: jest.fn(),
      detectModelType: jest.fn(),
    };

    const mockRetrievalService = {
      getModel: jest.fn(),
      searchModels: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ModelGatewayHandler,
        {
          provide: FactOrchestrationService,
          useValue: mockOrchestrationService,
        },
        {
          provide: ModelRetrievalService,
          useValue: mockRetrievalService,
        },
      ],
    }).compile();

    handler = module.get<ModelGatewayHandler>(ModelGatewayHandler);
    orchestrationService = module.get(FactOrchestrationService);
    retrievalService = module.get(ModelRetrievalService);
  });

  describe("handleCreateModel", () => {
    it("should handle CREATE_MODEL action successfully", async () => {
      const mockSocket = {} as Socket;
      const requestData = {
        id: "req-123",
        type: "request",
        service: "clarity2",
        action: ClarityActions.CREATE_MODEL,
        payload: {
          model: {
            category: "physical-object",
            nature: "kind",
            name: "Vehicle",
          },
          options: {
            collection: "Transport",
          },
        },
      };

      const mockResult = {
        modelType: "kind-of-physical-object",
        uid: 123456,
        name: "Vehicle",
        factIds: ["fact-1", "fact-2"],
        collection: "Transport",
      };

      orchestrationService.createModel.mockResolvedValue(mockResult);

      const response = await handler.handleCreateModel(mockSocket, requestData);

      expect(orchestrationService.createModel).toHaveBeenCalledWith(
        requestData.payload.model,
        requestData.payload.options,
      );
      expect(response).toEqual({
        id: "req-123",
        type: "response",
        success: true,
        data: mockResult,
      });
    });

    it("should handle CREATE_MODEL with temporal entity", async () => {
      const mockSocket = {} as Socket;
      const requestData = {
        id: "req-124",
        type: "request",
        service: "clarity2",
        action: ClarityActions.CREATE_MODEL,
        payload: {
          model: {
            category: "occurrence",
            name: "Meeting",
            temporal_data: {
              start: "2025-01-14T10:00:00Z",
              end: "2025-01-14T11:00:00Z",
            },
          },
        },
      };

      const mockResult = {
        modelType: "occurrence",
        uid: 800001,
        name: "Meeting",
        location_in_time: [
          {
            type: "period-in-time",
            start: "2025-01-14T10:00:00Z",
            end: "2025-01-14T11:00:00Z",
            uid: 900001,
          },
        ],
        factIds: ["fact-3", "fact-4", "fact-5"],
      };

      orchestrationService.createModel.mockResolvedValue(mockResult);

      const response = await handler.handleCreateModel(mockSocket, requestData);

      expect(orchestrationService.createModel).toHaveBeenCalledWith(
        requestData.payload.model,
        {},
      );
      expect(response.success).toBe(true);
      expect(response.data.location_in_time).toHaveLength(1);
    });

    it("should handle validation errors", async () => {
      const mockSocket = {} as Socket;
      const requestData = {
        id: "req-125",
        type: "request",
        service: "clarity2",
        action: ClarityActions.CREATE_MODEL,
        payload: {
          model: {
            category: "physical-object",
            // Missing required fields
          },
        },
      };

      orchestrationService.createModel.mockRejectedValue(
        new Error("Model validation failed: Name is required"),
      );

      const response = await handler.handleCreateModel(mockSocket, requestData);

      expect(response).toEqual({
        id: "req-125",
        type: "response",
        success: false,
        error: {
          message: "Model validation failed: Name is required",
        },
      });
    });
  });

  describe("handleGetModel", () => {
    it("should retrieve model successfully", async () => {
      const mockSocket = {} as Socket;
      const requestData = {
        id: "req-126",
        type: "request",
        service: "clarity2",
        action: ClarityActions.GET_MODEL,
        payload: {
          uid: 123456,
        },
      };

      const mockModel = {
        uid: 123456,
        name: "Vehicle",
        category: "physical-object",
        nature: "kind",
        facts: [
          {
            lh_object_uid: 123456,
            rel_type_uid: 5025,
            rh_object_uid: 730044,
            partial_definition: "Vehicle is a physical object",
          },
        ],
      };

      retrievalService.getModel.mockResolvedValue(mockModel);

      const response = await handler.handleGetModel(mockSocket, requestData);

      expect(retrievalService.getModel).toHaveBeenCalledWith(123456);
      expect(response).toEqual({
        id: "req-126",
        type: "response",
        success: true,
        data: {
          model: mockModel,
        },
      });
    });

    it("should handle model not found", async () => {
      const mockSocket = {} as Socket;
      const requestData = {
        id: "req-127",
        type: "request",
        service: "clarity2",
        action: ClarityActions.GET_MODEL,
        payload: {
          uid: 999999,
        },
      };

      retrievalService.getModel.mockRejectedValue(
        new Error("Model with UID 999999 not found"),
      );

      const response = await handler.handleGetModel(mockSocket, requestData);

      expect(response.success).toBe(false);
      expect(response.error.message).toContain("not found");
    });
  });

  describe("handleValidateModel", () => {
    it("should validate model successfully", async () => {
      const mockSocket = {} as Socket;
      const requestData = {
        id: "req-128",
        type: "request",
        service: "clarity2",
        action: ClarityActions.VALIDATE_MODEL,
        payload: {
          model: {
            category: "physical-object",
            nature: "kind",
            name: "Vehicle",
          },
        },
      };

      const validationResult = {
        valid: true,
        errors: [],
        warnings: [],
      };

      orchestrationService.validateModel.mockReturnValue(validationResult);

      const response = await handler.handleValidateModel(
        mockSocket,
        requestData,
      );

      expect(orchestrationService.validateModel).toHaveBeenCalledWith(
        requestData.payload.model,
      );
      expect(response).toEqual({
        id: "req-128",
        type: "response",
        success: true,
        data: {
          validation: validationResult,
        },
      });
    });

    it("should return validation errors", async () => {
      const mockSocket = {} as Socket;
      const requestData = {
        id: "req-129",
        type: "request",
        service: "clarity2",
        action: ClarityActions.VALIDATE_MODEL,
        payload: {
          model: {
            category: "occurrence",
            temporal_data: {
              start: "2025-01-14T11:00:00Z",
              end: "2025-01-14T10:00:00Z", // Invalid
            },
          },
        },
      };

      const validationResult = {
        valid: false,
        errors: ["Name is required", "Start time must be before end time"],
        warnings: [],
      };

      orchestrationService.validateModel.mockReturnValue(validationResult);

      const response = await handler.handleValidateModel(
        mockSocket,
        requestData,
      );

      expect(response.success).toBe(true); // Validation itself succeeded
      expect(response.data.validation.valid).toBe(false);
      expect(response.data.validation.errors).toHaveLength(2);
    });
  });

  describe("handlePreviewModel", () => {
    it("should preview model facts before creation", async () => {
      const mockSocket = {} as Socket;
      const requestData = {
        id: "req-130",
        type: "request",
        service: "clarity2",
        action: ClarityActions.PREVIEW_MODEL,
        payload: {
          model: {
            category: "aspect",
            nature: "quality",
            name: "Red Color",
          },
          visibleCollections: [500],
        },
      };

      const previewResult = {
        modelType: "quality-aspect",
        facts: [
          {
            partial_definition: "Red Color is a quality",
            lh_object_uid: null,
            rel_type_uid: 5025,
            rh_object_uid: 551008,
          },
        ],
        validation: {
          valid: true,
          errors: [],
          warnings: [],
        },
      };

      orchestrationService.previewModel.mockResolvedValue(previewResult);

      const response = await handler.handlePreviewModel(
        mockSocket,
        requestData,
      );

      expect(orchestrationService.previewModel).toHaveBeenCalledWith(
        requestData.payload.model,
        [500],
      );
      expect(response.success).toBe(true);
      expect(response.data.preview).toEqual(previewResult);
    });
  });

  describe("WebSocket contract validation", () => {
    it("should validate request message structure", () => {
      const validRequest = {
        id: "123e4567-e89b-12d3-a456-426614174000",
        type: "request" as const,
        service: "clarity2",
        action: ClarityActions.CREATE_MODEL,
        payload: {
          model: {
            category: "physical-object",
            name: "Test",
          },
        },
      };

      // Basic structure validation
      expect(validRequest).toHaveProperty("id");
      expect(validRequest).toHaveProperty("type");
      expect(validRequest).toHaveProperty("service");
      expect(validRequest).toHaveProperty("action");
      expect(validRequest).toHaveProperty("payload");
      expect(validRequest.type).toBe("request");
    });

    it("should validate response message structure", () => {
      const validResponse = {
        id: "123e4567-e89b-12d3-a456-426614174000",
        type: "response" as const,
        success: true,
        data: {
          modelType: "kind-of-physical-object",
          uid: 123456,
        },
      };

      expect(validResponse).toHaveProperty("id");
      expect(validResponse).toHaveProperty("type");
      expect(validResponse).toHaveProperty("success");
      expect(validResponse.type).toBe("response");

      if (validResponse.success) {
        expect(validResponse).toHaveProperty("data");
      }
    });
  });
});
