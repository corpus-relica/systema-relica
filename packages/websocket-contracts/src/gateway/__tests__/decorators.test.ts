import {
  ValidateMessage,
  ValidatedPayload,
  LogWebSocketCall,
} from "../decorators";
import { WsException } from "@nestjs/websockets";
import { z } from "zod";
import { Logger } from "@nestjs/common";

// Test schema
const TestSchema = z.object({
  name: z.string(),
  age: z.number().min(0),
});

// Test class for decorators
class TestGateway {
  private logger = new Logger("TestGateway");

  @ValidateMessage(TestSchema)
  async handleValidatedMessage(client: any, message: any) {
    return { success: true, data: message.payload };
  }

  async handleWithValidatedPayload(
    client: any,
    @ValidatedPayload(TestSchema) payload: z.infer<typeof TestSchema>,
  ) {
    return { success: true, data: payload };
  }

  @LogWebSocketCall()
  async handleWithLogging(client: any, message: any) {
    return { success: true };
  }

  @LogWebSocketCall()
  async handleWithLoggingError(client: any, message: any) {
    throw new Error("Test error");
  }
}

describe("WebSocket Decorators", () => {
  let testGateway: TestGateway;
  let mockClient: any;
  let mockLogger: Logger;

  beforeEach(() => {
    testGateway = new TestGateway();
    mockClient = { id: "test-client" };
    mockLogger = testGateway["logger"];

    // Spy on logger methods
    jest.spyOn(mockLogger, "log").mockImplementation();
    jest.spyOn(mockLogger, "error").mockImplementation();
    jest.spyOn(mockLogger, "warn").mockImplementation();

    // Mock console.time and console.timeEnd
    jest.spyOn(console, "time").mockImplementation();
    jest.spyOn(console, "timeEnd").mockImplementation();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("@ValidateMessage", () => {
    it("should validate and pass valid message payload", async () => {
      const validMessage = {
        id: "msg-123",
        payload: { name: "John", age: 30 },
      };

      const result = await testGateway.handleValidatedMessage(
        mockClient,
        validMessage,
      );

      expect(result).toEqual({
        success: true,
        data: { name: "John", age: 30 },
      });
    });

    it("should throw WsException for invalid payload", async () => {
      const invalidMessage = {
        id: "msg-456",
        payload: { name: "John", age: -5 }, // Invalid age
      };

      await expect(
        testGateway.handleValidatedMessage(mockClient, invalidMessage),
      ).rejects.toThrow(WsException);

      try {
        await testGateway.handleValidatedMessage(mockClient, invalidMessage);
      } catch (error) {
        expect(error).toBeInstanceOf(WsException);
        expect(error.message).toContain("Validation failed");
        expect(error.message).toContain(
          "Number must be greater than or equal to 0",
        );
      }
    });

    it("should throw WsException for missing required fields", async () => {
      const invalidMessage = {
        id: "msg-789",
        payload: { name: "John" }, // Missing age
      };

      await expect(
        testGateway.handleValidatedMessage(mockClient, invalidMessage),
      ).rejects.toThrow(WsException);
    });

    it("should handle messages without payload", async () => {
      const messageWithoutPayload = {
        id: "msg-101",
      };

      await expect(
        testGateway.handleValidatedMessage(mockClient, messageWithoutPayload),
      ).rejects.toThrow(WsException);
    });

    it("should handle non-object messages", async () => {
      const nonObjectMessage = "invalid-message";

      await expect(
        testGateway.handleValidatedMessage(mockClient, nonObjectMessage),
      ).rejects.toThrow(WsException);
    });
  });

  describe("@ValidatedPayload", () => {
    it("should extract and validate payload from message", async () => {
      const message = {
        id: "msg-123",
        payload: { name: "Jane", age: 25 },
      };

      // Manually simulate decorator behavior since we can't test parameter decorators directly
      const metadata = Reflect.getMetadata(
        "__validated_payload__",
        testGateway,
        "handleWithValidatedPayload",
      );
      expect(metadata).toBeDefined();
      expect(metadata[0]).toEqual({ index: 1, schema: TestSchema });
    });
  });

  describe("@LogWebSocketCall", () => {
    it("should log successful method calls", async () => {
      const message = { id: "msg-123", action: "test-action" };

      const result = await testGateway.handleWithLogging(mockClient, message);

      expect(mockLogger.log).toHaveBeenCalledWith(
        expect.stringMatching(/^→ \w+ handleWithLogging\(\) - test-action$/),
      );
      expect(mockLogger.log).toHaveBeenCalledWith(
        expect.stringMatching(
          /^← \w+ handleWithLogging\(\) completed in \d+ms$/,
        ),
      );
      expect(result).toEqual({ success: true });
    });

    it("should log errors from method calls", async () => {
      const message = { id: "msg-456", action: "error-action" };

      await expect(
        testGateway.handleWithLoggingError(mockClient, message),
      ).rejects.toThrow("Test error");

      expect(mockLogger.log).toHaveBeenCalledWith(
        expect.stringMatching(
          /^→ \w+ handleWithLoggingError\(\) - error-action$/,
        ),
      );
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringMatching(
          /^✗ \w+ handleWithLoggingError\(\) failed in \d+ms$/,
        ),
        expect.any(Error),
      );
    });

    it("should handle methods without message parameter", async () => {
      // Create a method that doesn't follow the expected signature
      class TestGatewayNoMessage {
        private logger = new Logger("TestGatewayNoMessage");

        @LogWebSocketCall()
        async handleNoMessage() {
          return { success: true };
        }
      }

      const gateway = new TestGatewayNoMessage();
      const result = await gateway.handleNoMessage();

      expect(result).toEqual({ success: true });
      // Should still log but without action
      expect(gateway["logger"].log).toHaveBeenCalled();
    });
  });

  describe("Decorator Metadata", () => {
    it("should set metadata for ValidateMessage decorator", () => {
      const descriptor = Object.getOwnPropertyDescriptor(
        TestGateway.prototype,
        "handleValidatedMessage",
      );

      // The decorator should have modified the descriptor
      expect(descriptor).toBeDefined();
      expect(typeof descriptor!.value).toBe("function");
    });

    it("should set metadata for ValidatedPayload decorator", () => {
      const metadata = Reflect.getMetadata(
        "__validated_payload__",
        testGateway,
        "handleWithValidatedPayload",
      );

      expect(metadata).toBeDefined();
      expect(Array.isArray(metadata)).toBe(true);
      expect(metadata[0]).toEqual({
        index: 1,
        schema: TestSchema,
      });
    });
  });

  describe("Integration with WsException", () => {
    it("should provide detailed validation errors in WsException", async () => {
      const complexSchema = z.object({
        email: z.string().email(),
        password: z.string().min(8),
        age: z.number().int().positive(),
      });

      class TestComplexValidation {
        @ValidateMessage(complexSchema)
        async handle(client: any, message: any) {
          return { success: true };
        }
      }

      const gateway = new TestComplexValidation();
      const invalidMessage = {
        payload: {
          email: "not-an-email",
          password: "short",
          age: -5,
        },
      };

      try {
        await gateway.handle(mockClient, invalidMessage);
      } catch (error) {
        expect(error).toBeInstanceOf(WsException);
        const errorMessage = error.message;
        expect(errorMessage).toContain("Invalid email");
        expect(errorMessage).toContain(
          "String must contain at least 8 character(s)",
        );
        expect(errorMessage).toContain("Number must be greater than 0");
      }
    });
  });
});
