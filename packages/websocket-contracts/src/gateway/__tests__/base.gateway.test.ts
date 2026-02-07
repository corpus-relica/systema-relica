import { Test, TestingModule } from "@nestjs/testing";
import { Server, Socket } from "socket.io";
import { BaseGateway } from "../base.gateway";
import { WebSocketServer } from "@nestjs/websockets";
import { Logger } from "@nestjs/common";

// Test implementation of BaseGateway
class TestGateway extends BaseGateway {
  server!: Server;

  constructor() {
    super("TestService");
  }

  // Override to test protected methods
  public testHandleMessage<T = any, R = any>(
    handler: (payload: T, client: Socket) => Promise<R> | R,
    message: any,
    client: Socket
  ) {
    return this.handleMessage(handler, message, client);
  }

  // Expose protected methods for testing
  public testOnGatewayInit(server: Server) {
    this.afterInit(server);
  }

  public testOnClientConnect(client: Socket) {
    this.handleConnection(client);
  }

  public testOnClientDisconnect(client: Socket) {
    this.handleDisconnect(client);
  }

  // Expose broadcasting methods for testing
  public broadcast(event: string, data: any) {
    super.broadcast(event, data);
  }

  public broadcastFrom(client: Socket, event: string, data: any) {
    super.broadcastFrom(client, event, data);
  }

  public emitTo(clientId: string, event: string, data: any) {
    super.emitTo(clientId, event, data);
  }

  public broadcastToRoom(room: string, event: string, data: any) {
    super.broadcastToRoom(room, event, data);
  }

  // Expose room management methods for testing
  public async joinRoom(client: Socket, room: string) {
    return super.joinRoom(client, room);
  }

  public async leaveRoom(client: Socket, room: string) {
    return super.leaveRoom(client, room);
  }

  public async joinClientsToRoom(clientIds: string[], room: string) {
    return super.joinClientsToRoom(clientIds, room);
  }

  public async removeClientsFromRoom(clientIds: string[], room: string) {
    return super.removeClientsFromRoom(clientIds, room);
  }
}

describe("BaseGateway", () => {
  let gateway: TestGateway;
  let mockServer: Server;
  let mockClient: Socket;
  let mockLogger: Logger;

  beforeEach(async () => {
    // Create mocks
    const mockToResult = {
      emit: jest.fn(),
    };
    
    const mockInResult = {
      socketsJoin: jest.fn(),
      socketsLeave: jest.fn(),
    };
    
    mockServer = {
      emit: jest.fn(),
      to: jest.fn().mockReturnValue(mockToResult),
      in: jest.fn().mockReturnValue(mockInResult),
      except: jest.fn().mockReturnValue({ emit: jest.fn() }),
      socketsJoin: jest.fn(),
      socketsLeave: jest.fn(),
    } as any;

    mockClient = {
      id: "test-client-id",
      emit: jest.fn(),
      join: jest.fn(),
      leave: jest.fn(),
      broadcast: {
        emit: jest.fn(),
      },
      rooms: new Set(["test-client-id"]),
      handshake: {
        headers: {},
        address: "127.0.0.1",
      },
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [TestGateway],
    }).compile();

    gateway = module.get<TestGateway>(TestGateway);
    gateway.server = mockServer;

    // Spy on logger
    mockLogger = gateway["logger"];
    jest.spyOn(mockLogger, "log").mockImplementation();
    jest.spyOn(mockLogger, "debug").mockImplementation();
    jest.spyOn(mockLogger, "error").mockImplementation();
    jest.spyOn(mockLogger, "warn").mockImplementation();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("createGatewayConfig", () => {
    it("should return default configuration when no options provided", () => {
      const config = BaseGateway.createGatewayConfig();

      expect(config).toEqual({
        cors: {
          origin: "*",
          credentials: true,
        },
        transports: ["websocket"],
        pingInterval: 25000,
        pingTimeout: 20000,
        connectionStateRecovery: {
          maxDisconnectionDuration: 2 * 60 * 1000,
          skipMiddlewares: true,
        },
      });
    });

    it("should merge custom options with defaults", () => {
      const customOptions = {
        namespace: "/custom",
        cors: {
          origin: "http://localhost:3000",
        },
      };

      const config = BaseGateway.createGatewayConfig(customOptions);

      expect(config).toEqual({
        namespace: "/custom",
        cors: {
          origin: "http://localhost:3000",
          credentials: true,
        },
        transports: ["websocket"],
        pingInterval: 25000,
        pingTimeout: 20000,
        connectionStateRecovery: {
          maxDisconnectionDuration: 2 * 60 * 1000,
          skipMiddlewares: true,
        },
      });
    });
  });

  describe("lifecycle handlers", () => {
    it("should log server initialization", () => {
      gateway.testOnGatewayInit(mockServer);

      expect(mockLogger.log).toHaveBeenCalledWith(
        "TestService Gateway initialized"
      );
    });

    it("should handle client connection", () => {
      gateway.testOnClientConnect(mockClient);

      expect(mockLogger.log).toHaveBeenCalledWith(
        "Client connected: test-client-id"
      );
      expect(mockClient.emit).toHaveBeenCalledWith("connection:established", {
        clientId: "test-client-id",
        server: "testservice",
        timestamp: expect.any(Number),
      });
    });

    it("should handle client disconnection", () => {
      gateway.testOnClientDisconnect(mockClient);

      expect(mockLogger.log).toHaveBeenCalledWith(
        "Client disconnected: test-client-id"
      );
    });
  });

  describe("handleMessage", () => {
    it("should handle successful message processing", async () => {
      const handler = jest.fn().mockResolvedValue({ result: "success" });
      const message = { id: "msg-123", payload: { test: true } };

      const result = await gateway.testHandleMessage(
        handler,
        message,
        mockClient
      );

      expect(handler).toHaveBeenCalledWith({ test: true }, mockClient);
      expect(result).toMatchObject({
        type: "response",
        success: true,
        data: { result: "success" },
        correlationId: "msg-123",
      });
      expect(result.id).toBeDefined();
      expect(result.timestamp).toBeDefined();
      expect(mockLogger.debug).toHaveBeenCalledWith(
        "[msg-123] Handling message type: undefined",
        { payload: { test: true } }
      );
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.stringMatching(
          /\[msg-123\] Request completed in \d+ms/
        )
      );
    });

    it("should handle message processing errors", async () => {
      const error = new Error("Handler failed");
      const handler = jest.fn().mockRejectedValue(error);
      const message = { id: "msg-456", payload: { test: true } };

      const result = await gateway.testHandleMessage(
        handler,
        message,
        mockClient
      );

      expect(handler).toHaveBeenCalledWith({ test: true }, mockClient);
      expect(result).toMatchObject({
        type: "response",
        success: false,
        error: "Handler failed",
        correlationId: "msg-456",
      });
      expect(result.id).toBeDefined();
      expect(result.timestamp).toBeDefined();
      expect(mockLogger.error).toHaveBeenCalledWith(
        "[msg-456] Request failed after 0ms",
        expect.stringContaining("Handler failed")
      );
    });

    it("should handle synchronous handlers", async () => {
      const handler = jest.fn().mockReturnValue({ result: "sync" });
      const message = { id: "msg-789", payload: { sync: true } };

      const result = await gateway.testHandleMessage(
        handler,
        message,
        mockClient
      );

      expect(result).toMatchObject({
        type: "response",
        success: true,
        data: { result: "sync" },
        correlationId: "msg-789",
      });
      expect(result.id).toBeDefined();
      expect(result.timestamp).toBeDefined();
    });

    it("should handle messages without id", async () => {
      const handler = jest.fn().mockResolvedValue({ result: "no-id" });
      const message = { payload: { test: true } };

      const result = await gateway.testHandleMessage(
        handler,
        message,
        mockClient
      );

      expect(result).toMatchObject({
        type: "response",
        success: true,
        data: { result: "no-id" },
        correlationId: undefined,
      });
      expect(result.id).toBeDefined();
      expect(result.timestamp).toBeDefined();
    });
  });

  describe("utility methods", () => {
    it("should handle ping", () => {
      const result = gateway.handlePing(mockClient);

      expect(result).toMatchObject({
        event: "pong",
        data: {
          timestamp: expect.any(Number),
        },
      });
    });

    it("should handle health check", () => {
      const result = gateway.handleHealthCheck(mockClient);

      expect(result).toMatchObject({
        event: "health:status",
        data: {
          status: "healthy",
          service: "testservice",
          timestamp: expect.any(Number),
        },
      });
    });
  });

  describe("broadcasting methods", () => {
    it("should broadcast to all clients", () => {
      gateway.broadcast("test-event", { data: "test" });

      expect(mockServer.emit).toHaveBeenCalledWith("test-event", {
        data: "test",
      });
    });

    it("should broadcast to all except sender", () => {
      gateway.broadcastFrom(mockClient, "test-event", { data: "test" });

      expect(mockClient.broadcast.emit).toHaveBeenCalledWith(
        "test-event",
        { data: "test" }
      );
    });

    it("should emit to specific client", () => {
      gateway.emitTo("target-client-id", "test-event", { data: "test" });

      expect(mockServer.to).toHaveBeenCalledWith("target-client-id");
      const toResult = mockServer.to("target-client-id");
      expect(toResult.emit).toHaveBeenCalledWith(
        "test-event",
        { data: "test" }
      );
    });

    it("should broadcast to room", () => {
      gateway.broadcastToRoom("test-room", "test-event", { data: "test" });

      expect(mockServer.to).toHaveBeenCalledWith("test-room");
      const toResult = mockServer.to("test-room");
      expect(toResult.emit).toHaveBeenCalledWith(
        "test-event",
        { data: "test" }
      );
    });
  });

  describe("room management", () => {
    it("should join client to room", async () => {
      await gateway.joinRoom(mockClient, "test-room");

      expect(mockClient.join).toHaveBeenCalledWith("test-room");
      expect(mockLogger.log).toHaveBeenCalledWith(
        "Client test-client-id joined room: test-room"
      );
    });

    it("should leave room", async () => {
      await gateway.leaveRoom(mockClient, "test-room");

      expect(mockClient.leave).toHaveBeenCalledWith("test-room");
      expect(mockLogger.log).toHaveBeenCalledWith(
        "Client test-client-id left room: test-room"
      );
    });

    it("should join multiple clients to room", async () => {
      const clientIds = ["client1", "client2", "client3"];

      await gateway.joinClientsToRoom(clientIds, "test-room");

      expect(mockServer.in).toHaveBeenCalledWith(clientIds);
      const inResult = mockServer.in(clientIds);
      expect(inResult.socketsJoin).toHaveBeenCalledWith("test-room");
      expect(mockLogger.log).toHaveBeenCalledWith(
        "Joined 3 clients to room: test-room"
      );
    });

    it("should remove multiple clients from room", async () => {
      const clientIds = ["client1", "client2"];

      await gateway.removeClientsFromRoom(clientIds, "test-room");

      expect(mockServer.in).toHaveBeenCalledWith(clientIds);
      const inResult = mockServer.in(clientIds);
      expect(inResult.socketsLeave).toHaveBeenCalledWith("test-room");
      expect(mockLogger.log).toHaveBeenCalledWith(
        "Removed 2 clients from room: test-room"
      );
    });
  });
});
