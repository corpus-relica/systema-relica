import { Test, TestingModule } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import { IoAdapter } from "@nestjs/platform-socket.io";
import { io as ioClient, Socket as ClientSocket } from "socket.io-client";
import { Server } from "socket.io";
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from "@nestjs/websockets";
import { BaseGateway } from "../../base.gateway";
import {
  ValidateMessage,
  ValidatedPayload,
  LogWebSocketCall,
} from "../../decorators";
import { WebSocketErrors } from "../../errors";
import { Socket } from "socket.io";
import { z } from "zod";

// Test schemas
const CreateUserSchema = z.object({
  username: z.string().min(3),
  email: z.string().email(),
  age: z.number().int().positive(),
});

const UpdateUserSchema = z.object({
  id: z.string().uuid(),
  updates: z.object({
    username: z.string().min(3).optional(),
    email: z.string().email().optional(),
    age: z.number().int().positive().optional(),
  }),
});

// Test gateway with various message handling patterns
@WebSocketGateway(BaseGateway.createGatewayConfig())
class TestMessageFlowGateway extends BaseGateway {
  @WebSocketServer()
  server: Server;

  private users = new Map<string, any>();
  private messageLog: Array<{
    action: string;
    timestamp: number;
    success: boolean;
  }> = [];

  constructor() {
    super("TestMessageFlow");
  }

  getMessageLog() {
    return this.messageLog;
  }

  clearMessageLog() {
    this.messageLog = [];
  }

  // Simple echo handler
  @SubscribeMessage("echo")
  @LogWebSocketCall()
  handleEcho(@ConnectedSocket() client: Socket, @MessageBody() message: any) {
    this.messageLog.push({
      action: "echo",
      timestamp: Date.now(),
      success: true,
    });
    return this.handleMessage(
      (payload) => ({ echo: payload }),
      message,
      client,
    );
  }

  // Handler with validation
  @SubscribeMessage("create-user")
  @ValidateMessage(CreateUserSchema)
  @LogWebSocketCall()
  handleCreateUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => {
        const id = crypto.randomUUID();
        const user = { id, ...payload };
        this.users.set(id, user);
        this.messageLog.push({
          action: "create-user",
          timestamp: Date.now(),
          success: true,
        });

        // Broadcast user created event
        this.broadcast("user-created", { user });

        return { user };
      },
      message,
      client,
    );
  }

  // Handler with validated payload parameter
  @SubscribeMessage("update-user")
  @LogWebSocketCall()
  handleUpdateUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
    @ValidatedPayload(UpdateUserSchema)
    payload: z.infer<typeof UpdateUserSchema>,
  ) {
    return this.handleMessage(
      () => {
        const user = this.users.get(payload.id);
        if (!user) {
          throw WebSocketErrors.notFound(`User ${payload.id} not found`);
        }

        Object.assign(user, payload.updates);
        this.messageLog.push({
          action: "update-user",
          timestamp: Date.now(),
          success: true,
        });

        // Emit to specific room
        this.broadcastToRoom(`user:${payload.id}`, "user-updated", { user });

        return { user };
      },
      message,
      client,
    );
  }

  // Async handler with delay
  @SubscribeMessage("async-operation")
  @LogWebSocketCall()
  handleAsyncOperation(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { delay = 100 } = payload;
        await new Promise((resolve) => setTimeout(resolve, delay));

        this.messageLog.push({
          action: "async-operation",
          timestamp: Date.now(),
          success: true,
        });

        return {
          result: "Operation completed",
          duration: delay,
        };
      },
      message,
      client,
    );
  }

  // Handler that throws various errors
  @SubscribeMessage("error-test")
  handleErrorTest(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => {
        const { errorType } = payload;

        this.messageLog.push({
          action: "error-test",
          timestamp: Date.now(),
          success: false,
        });

        switch (errorType) {
          case "badRequest":
            throw WebSocketErrors.badRequest("Invalid request data");
          case "unauthorized":
            throw WebSocketErrors.unauthorized("Authentication required");
          case "forbidden":
            throw WebSocketErrors.forbidden("Access denied");
          case "notFound":
            throw WebSocketErrors.notFound("Resource not found");
          case "conflict":
            throw WebSocketErrors.conflict("Resource already exists");
          case "validation":
            throw WebSocketErrors.validationError("Validation failed", {
              errors: [{ field: "email", message: "Invalid email format" }],
            });
          case "rateLimit":
            throw WebSocketErrors.rateLimitExceeded("Too many requests", {
              retryAfter: 60,
            });
          case "internal":
            throw WebSocketErrors.internalError("Something went wrong");
          case "timeout":
            throw WebSocketErrors.timeout("Operation timed out");
          case "generic":
            throw new Error("Generic error");
          default:
            return { success: true };
        }
      },
      message,
      client,
    );
  }

  // Handler for room operations
  @SubscribeMessage("join-room")
  @LogWebSocketCall()
  handleJoinRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { room } = payload;
        await this.joinRoom(client, room);
        this.messageLog.push({
          action: "join-room",
          timestamp: Date.now(),
          success: true,
        });
        return { joined: room };
      },
      message,
      client,
    );
  }

  @SubscribeMessage("leave-room")
  @LogWebSocketCall()
  handleLeaveRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { room } = payload;
        await this.leaveRoom(client, room);
        this.messageLog.push({
          action: "leave-room",
          timestamp: Date.now(),
          success: true,
        });
        return { left: room };
      },
      message,
      client,
    );
  }

  @SubscribeMessage("broadcast-to-room")
  @LogWebSocketCall()
  handleBroadcastToRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => {
        const { room, event, data } = payload;
        this.emitToRoom(room, event, data);
        this.messageLog.push({
          action: "broadcast-to-room",
          timestamp: Date.now(),
          success: true,
        });
        return { broadcasted: true };
      },
      message,
      client,
    );
  }

  // Handler that doesn't use handleMessage wrapper (for testing)
  @SubscribeMessage("raw-handler")
  handleRawMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    this.messageLog.push({
      action: "raw-handler",
      timestamp: Date.now(),
      success: true,
    });
    return { raw: true, received: message };
  }
}

describe("WebSocket Message Flow", () => {
  let app: INestApplication;
  let gateway: TestMessageFlowGateway;
  let client1: ClientSocket;
  let client2: ClientSocket;
  const testPort = 3334;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [TestMessageFlowGateway],
    }).compile();

    app = module.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));

    await app.init();
    await app.listen(testPort);

    gateway = module.get<TestMessageFlowGateway>(TestMessageFlowGateway);
  });

  beforeEach(async () => {
    // Setup clients
    client1 = ioClient(`http://localhost:${testPort}`, {
      transports: ["websocket"],
      reconnection: false,
    });

    client2 = ioClient(`http://localhost:${testPort}`, {
      transports: ["websocket"],
      reconnection: false,
    });

    // Wait for both clients to connect
    await Promise.all([
      new Promise((resolve) => client1.once("connect", resolve)),
      new Promise((resolve) => client2.once("connect", resolve)),
    ]);

    gateway.clearMessageLog();
  });

  afterEach(() => {
    if (client1) client1.disconnect();
    if (client2) client2.disconnect();
  });

  afterAll(async () => {
    await app.close();
  });

  describe("Basic Message Handling", () => {
    it("should handle simple echo messages", (done) => {
      const message = {
        id: "echo-123",
        payload: { text: "Hello, WebSocket!" },
      };

      client1.emit("echo", message, (response: any) => {
        expect(response).toEqual({
          id: "echo-123",
          type: "response",
          success: true,
          data: { echo: { text: "Hello, WebSocket!" } },
        });

        const log = gateway.getMessageLog();
        expect(log).toHaveLength(1);
        expect(log[0]).toMatchObject({
          action: "echo",
          success: true,
        });

        done();
      });
    });

    it("should handle messages without callbacks", (done) => {
      const message = {
        id: "no-callback",
        payload: { text: "Fire and forget" },
      };

      client1.emit("echo", message);

      // Give it time to process
      setTimeout(() => {
        const log = gateway.getMessageLog();
        expect(log).toHaveLength(1);
        expect(log[0].action).toBe("echo");
        done();
      }, 100);
    });

    it("should handle raw messages without wrapper", (done) => {
      const message = {
        id: "raw-123",
        data: "Raw data",
      };

      client1.emit("raw-handler", message, (response: any) => {
        expect(response).toEqual({
          raw: true,
          received: message,
        });
        done();
      });
    });
  });

  describe("Message Validation", () => {
    it("should accept valid create user payload", (done) => {
      const message = {
        id: "create-user-1",
        payload: {
          username: "testuser",
          email: "test@example.com",
          age: 25,
        },
      };

      client1.emit("create-user", message, (response: any) => {
        expect(response.success).toBe(true);
        expect(response.data.user).toMatchObject({
          id: expect.any(String),
          username: "testuser",
          email: "test@example.com",
          age: 25,
        });
        done();
      });
    });

    it("should reject invalid create user payload", (done) => {
      const message = {
        id: "create-user-2",
        payload: {
          username: "ab", // Too short
          email: "invalid-email", // Invalid format
          age: -5, // Negative age
        },
      };

      client1.emit("create-user", message, (response: any) => {
        expect(response.success).toBe(false);
        expect(response.error).toContain("Validation failed");
        expect(response.error).toContain("at least 3 character");
        expect(response.error).toContain("Invalid email");
        expect(response.error).toContain("greater than 0");
        done();
      });
    });

    it("should handle missing payload gracefully", (done) => {
      const message = {
        id: "create-user-3",
        // No payload
      };

      client1.emit("create-user", message, (response: any) => {
        expect(response.success).toBe(false);
        expect(response.error).toContain("Validation failed");
        done();
      });
    });
  });

  describe("Error Handling", () => {
    const errorTestCases = [
      { type: "badRequest", expectedError: "Invalid request data" },
      { type: "unauthorized", expectedError: "Authentication required" },
      { type: "forbidden", expectedError: "Access denied" },
      { type: "notFound", expectedError: "Resource not found" },
      { type: "conflict", expectedError: "Resource already exists" },
      { type: "validation", expectedError: "Validation failed" },
      { type: "rateLimit", expectedError: "Too many requests" },
      { type: "internal", expectedError: "Something went wrong" },
      { type: "timeout", expectedError: "Operation timed out" },
      { type: "generic", expectedError: "Generic error" },
    ];

    errorTestCases.forEach(({ type, expectedError }) => {
      it(`should handle ${type} error correctly`, (done) => {
        const message = {
          id: `error-${type}`,
          payload: { errorType: type },
        };

        client1.emit("error-test", message, (response: any) => {
          expect(response.success).toBe(false);
          expect(response.error).toContain(expectedError);

          const log = gateway.getMessageLog();
          expect(log[log.length - 1]).toMatchObject({
            action: "error-test",
            success: false,
          });

          done();
        });
      });
    });
  });

  describe("Async Operations", () => {
    it("should handle async operations with delay", (done) => {
      const message = {
        id: "async-1",
        payload: { delay: 200 },
      };

      const start = Date.now();

      client1.emit("async-operation", message, (response: any) => {
        const duration = Date.now() - start;

        expect(response.success).toBe(true);
        expect(response.data.duration).toBe(200);
        expect(duration).toBeGreaterThanOrEqual(200);
        done();
      });
    });

    it("should handle multiple async operations concurrently", async () => {
      const operations = [
        { id: "async-2", delay: 100 },
        { id: "async-3", delay: 150 },
        { id: "async-4", delay: 50 },
      ];

      const start = Date.now();
      const promises = operations.map(
        (op) =>
          new Promise((resolve) => {
            client1.emit(
              "async-operation",
              {
                id: op.id,
                payload: { delay: op.delay },
              },
              resolve,
            );
          }),
      );

      const results = await Promise.all(promises);
      const totalDuration = Date.now() - start;

      // Should run concurrently, not sequentially
      expect(totalDuration).toBeLessThan(300); // Less than sum of all delays
      expect(results).toHaveLength(3);
      expect(results.every((r: any) => r.success === true)).toBe(true);
    });
  });

  describe("Broadcasting and Rooms", () => {
    it("should broadcast to all connected clients", (done) => {
      let receivedCount = 0;
      const expectedUser = {
        username: "broadcaster",
        email: "broadcast@example.com",
        age: 30,
      };

      // Setup listeners on both clients
      client1.on("user-created", (data) => {
        expect(data.user).toMatchObject(expectedUser);
        receivedCount++;
        checkDone();
      });

      client2.on("user-created", (data) => {
        expect(data.user).toMatchObject(expectedUser);
        receivedCount++;
        checkDone();
      });

      function checkDone() {
        if (receivedCount === 2) {
          done();
        }
      }

      // Create user (will trigger broadcast)
      client1.emit("create-user", {
        id: "broadcast-test",
        payload: expectedUser,
      });
    });

    it("should handle room operations", async () => {
      const room = "test-room";

      // Join room
      await new Promise((resolve) => {
        client1.emit(
          "join-room",
          {
            id: "join-1",
            payload: { room },
          },
          resolve,
        );
      });

      // Setup listener on client1 (in room)
      const receivedPromise = new Promise((resolve) => {
        client1.once("room-message", resolve);
      });

      // Setup listener on client2 (not in room)
      let client2Received = false;
      client2.on("room-message", () => {
        client2Received = true;
      });

      // Broadcast to room
      await new Promise((resolve) => {
        client1.emit(
          "broadcast-to-room",
          {
            id: "broadcast-1",
            payload: {
              room,
              event: "room-message",
              data: { message: "Hello, room!" },
            },
          },
          resolve,
        );
      });

      // Check client1 received the message
      const received = await receivedPromise;
      expect(received).toEqual({ message: "Hello, room!" });

      // Give some time for client2 to potentially receive
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(client2Received).toBe(false);
    });

    it("should handle leave room operations", async () => {
      const room = "leave-test-room";

      // Join room first
      await new Promise((resolve) => {
        client1.emit(
          "join-room",
          {
            id: "join-2",
            payload: { room },
          },
          resolve,
        );
      });

      // Leave room
      const leaveResponse: any = await new Promise((resolve) => {
        client1.emit(
          "leave-room",
          {
            id: "leave-1",
            payload: { room },
          },
          resolve,
        );
      });

      expect(leaveResponse.success).toBe(true);
      expect(leaveResponse.data.left).toBe(room);
    });
  });

  describe("Message Logging", () => {
    it("should log all message actions", async () => {
      // Execute various actions
      await new Promise((resolve) =>
        client1.emit("echo", { id: "1", payload: {} }, resolve),
      );
      await new Promise((resolve) =>
        client1.emit("async-operation", { id: "2", payload: {} }, resolve),
      );
      await new Promise((resolve) =>
        client1.emit(
          "error-test",
          { id: "3", payload: { errorType: "notFound" } },
          resolve,
        ),
      );

      const log = gateway.getMessageLog();

      expect(log).toHaveLength(3);
      expect(log.map((l) => l.action)).toEqual([
        "echo",
        "async-operation",
        "error-test",
      ]);
      expect(log.map((l) => l.success)).toEqual([true, true, false]);
      expect(log.every((l) => typeof l.timestamp === "number")).toBe(true);
    });
  });

  describe("Concurrent Client Operations", () => {
    it("should handle messages from multiple clients simultaneously", async () => {
      const messageCount = 5;
      const client1Messages: Promise<any>[] = [];
      const client2Messages: Promise<any>[] = [];

      // Send messages from both clients
      for (let i = 0; i < messageCount; i++) {
        client1Messages.push(
          new Promise((resolve) => {
            client1.emit(
              "echo",
              {
                id: `c1-${i}`,
                payload: { from: "client1", index: i },
              },
              resolve,
            );
          }),
        );

        client2Messages.push(
          new Promise((resolve) => {
            client2.emit(
              "echo",
              {
                id: `c2-${i}`,
                payload: { from: "client2", index: i },
              },
              resolve,
            );
          }),
        );
      }

      const [client1Results, client2Results] = await Promise.all([
        Promise.all(client1Messages),
        Promise.all(client2Messages),
      ]);

      expect(client1Results).toHaveLength(messageCount);
      expect(client2Results).toHaveLength(messageCount);

      // Verify all messages were processed
      const log = gateway.getMessageLog();
      expect(log).toHaveLength(messageCount * 2);
      expect(log.every((l) => l.action === "echo" && l.success === true)).toBe(
        true,
      );
    });
  });
});
