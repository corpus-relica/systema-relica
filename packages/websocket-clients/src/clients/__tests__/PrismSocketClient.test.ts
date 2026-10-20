import { ConfigService } from "@nestjs/config";
import { PrismSocketClient } from "../PrismSocketClient";
import { PrismActions, PrismEvents } from "@relica/websocket-contracts";

// Mock socket.io-client
jest.mock("socket.io-client", () => ({
  io: jest.fn(),
}));

describe("PrismSocketClient", () => {
  let client: PrismSocketClient;
  let mockConfigService: jest.Mocked<ConfigService>;
  let mockSocket: any;

  beforeEach(() => {
    mockSocket = {
      connect: jest.fn(),
      disconnect: jest.fn(),
      emit: jest.fn(),
      on: jest.fn(),
      connected: false,
      active: false,
    };

    mockConfigService = {
      get: jest.fn(),
    } as any;

    // Mock io function to return our mock socket
    const { io } = require("socket.io-client");
    io.mockReturnValue(mockSocket);

    client = new PrismSocketClient(mockConfigService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("constructor", () => {
    it("should initialize with correct service name and port", () => {
      expect(client["serviceName"]).toBe("prism");
      expect(client["defaultPort"]).toBe(3005);
    });
  });

  describe("setup operations", () => {
    beforeEach(() => {
      client["socket"] = mockSocket;
      mockSocket.connected = true;
    });

    describe("getSetupStatus", () => {
      it("should send correct request message", async () => {
        const mockResponse = { success: true, data: { status: "completed" } };

        mockSocket.emit.mockImplementation(
          (event: string, message: any, callback: Function) => {
            callback(mockResponse);
          },
        );

        const result = await client.getSetupStatus();

        expect(mockSocket.emit).toHaveBeenCalledWith(
          PrismActions.GET_SETUP_STATUS,
          expect.objectContaining({
            type: "request",
            service: "prism",
            action: PrismActions.GET_SETUP_STATUS,
            payload: {},
          }),
          expect.any(Function),
        );
        expect(result).toEqual(mockResponse.data);
      });

      it("should handle error response", async () => {
        const mockResponse = { success: false, error: "Setup not initialized" };

        mockSocket.emit.mockImplementation(
          (event: string, message: any, callback: Function) => {
            callback(mockResponse);
          },
        );

        await expect(client.getSetupStatus()).rejects.toThrow(
          "Setup not initialized",
        );
      });
    });

    describe("startSetup", () => {
      it("should send correct request message", async () => {
        const mockResponse = { success: true, data: { status: "started" } };

        mockSocket.emit.mockImplementation(
          (event: string, message: any, callback: Function) => {
            callback(mockResponse);
          },
        );

        const result = await client.startSetup();

        expect(mockSocket.emit).toHaveBeenCalledWith(
          PrismActions.START_SETUP,
          expect.objectContaining({
            type: "request",
            service: "prism",
            action: PrismActions.START_SETUP,
            payload: {},
          }),
          expect.any(Function),
        );
        expect(result).toEqual(mockResponse.data);
      });
    });

    describe("createUser", () => {
      it("should send correct request message with user data", async () => {
        const userData = {
          username: "testuser",
          email: "test@example.com",
          password: "password123",
          confirmPassword: "password123",
        };
        const mockResponse = { success: true, data: { userId: "user-123" } };

        mockSocket.emit.mockImplementation(
          (event: string, message: any, callback: Function) => {
            callback(mockResponse);
          },
        );

        const result = await client.createUser(userData);

        expect(mockSocket.emit).toHaveBeenCalledWith(
          PrismActions.CREATE_USER,
          expect.objectContaining({
            type: "request",
            service: "prism",
            action: PrismActions.CREATE_USER,
            payload: userData,
          }),
          expect.any(Function),
        );
        expect(result).toEqual(mockResponse.data);
      });

      it("should handle minimal user data", async () => {
        const userData = {
          username: "testuser",
          password: "password123",
        };
        const mockResponse = { success: true, data: { userId: "user-123" } };

        mockSocket.emit.mockImplementation(
          (event: string, message: any, callback: Function) => {
            callback(mockResponse);
          },
        );

        const result = await client.createUser(userData);

        expect(mockSocket.emit).toHaveBeenCalledWith(
          PrismActions.CREATE_USER,
          expect.objectContaining({
            payload: userData,
          }),
          expect.any(Function),
        );
        expect(result).toEqual(mockResponse.data);
      });
    });

    describe("importData", () => {
      it("should send correct request message with import data", async () => {
        const importData = {
          dataSource: "csv",
          options: { delimiter: "," },
        };
        const mockResponse = {
          success: true,
          data: { importId: "import-123" },
        };

        mockSocket.emit.mockImplementation(
          (event: string, message: any, callback: Function) => {
            callback(mockResponse);
          },
        );

        const result = await client.importData(importData);

        expect(mockSocket.emit).toHaveBeenCalledWith(
          PrismActions.IMPORT_DATA,
          expect.objectContaining({
            type: "request",
            service: "prism",
            action: PrismActions.IMPORT_DATA,
            payload: importData,
          }),
          expect.any(Function),
        );
        expect(result).toEqual(mockResponse.data);
      });

      it("should handle import data without options", async () => {
        const importData = {
          dataSource: "json",
        };
        const mockResponse = {
          success: true,
          data: { importId: "import-456" },
        };

        mockSocket.emit.mockImplementation(
          (event: string, message: any, callback: Function) => {
            callback(mockResponse);
          },
        );

        const result = await client.importData(importData);

        expect(mockSocket.emit).toHaveBeenCalledWith(
          PrismActions.IMPORT_DATA,
          expect.objectContaining({
            payload: importData,
          }),
          expect.any(Function),
        );
        expect(result).toEqual(mockResponse.data);
      });
    });

    describe("resetSystem", () => {
      it("should send correct request message", async () => {
        const mockResponse = { success: true, data: { status: "reset" } };

        mockSocket.emit.mockImplementation(
          (event: string, message: any, callback: Function) => {
            callback(mockResponse);
          },
        );

        const result = await client.resetSystem();

        expect(mockSocket.emit).toHaveBeenCalledWith(
          PrismActions.RESET_SYSTEM,
          expect.objectContaining({
            type: "request",
            service: "prism",
            action: PrismActions.RESET_SYSTEM,
            payload: {},
          }),
          expect.any(Function),
        );
        expect(result).toEqual(mockResponse.data);
      });
    });
  });

  describe("event handling", () => {
    beforeEach(() => {
      client["socket"] = mockSocket;
    });

    it("should setup service-specific event handlers", () => {
      client["setupServiceSpecificEventHandlers"]();

      expect(mockSocket.on).toHaveBeenCalledWith(
        PrismEvents.SETUP_STATUS_UPDATE,
        expect.any(Function),
      );
    });

    it("should handle setup status update events", () => {
      const eventHandler = jest.fn();
      client.on(PrismEvents.SETUP_STATUS_UPDATE, eventHandler);

      client["setupServiceSpecificEventHandlers"]();

      // Get the event handler that was registered
      const registeredHandler = mockSocket.on.mock.calls.find(
        (call: any) => call[0] === PrismEvents.SETUP_STATUS_UPDATE,
      )[1];

      // Simulate receiving a broadcast event
      const broadcastEvent = {
        type: PrismEvents.SETUP_STATUS_UPDATE,
        data: { status: "in-progress", step: "database-setup" },
        timestamp: Date.now(),
        source: "backend",
      };

      registeredHandler(broadcastEvent);

      expect(eventHandler).toHaveBeenCalledWith(broadcastEvent);
    });

    it("should handle null socket in setupServiceSpecificEventHandlers", () => {
      client["socket"] = null;

      expect(() => {
        client["setupServiceSpecificEventHandlers"]();
      }).not.toThrow();
    });
  });

  describe("connection handling", () => {
    it("should queue messages when disconnected", async () => {
      mockSocket.connected = false;
      client["socket"] = mockSocket;

      const promise = client.startSetup();

      // The message should be queued
      expect(client["messageQueue"]).toHaveLength(1);
      expect(client["messageQueue"][0]).toMatchObject({
        action: PrismActions.START_SETUP,
        payload: {},
      });

      // Don't await the promise as it will be resolved when connection is established
    });

    it("refuses a status request at once when disconnected (#1367)", async () => {
      mockSocket.connected = false;
      client["socket"] = mockSocket;

      await expect(client.getSetupStatus()).rejects.toThrow(
        "Prism is not connected",
      );
      expect(client["messageQueue"]).toHaveLength(0);
      expect(mockSocket.emit).not.toHaveBeenCalled();
    });

    it("should work with inherited connection utilities", () => {
      mockSocket.connected = true;
      client["socket"] = mockSocket;

      expect(client.isConnected()).toBe(true);
    });
  });
});
