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
import { Socket } from "socket.io";

// Test gateway that simulates connection issues
@WebSocketGateway(BaseGateway.createGatewayConfig())
class TestResilienceGateway extends BaseGateway {
  @WebSocketServer()
  server: Server;

  private connectionCount = 0;
  private shouldRejectConnections = false;

  constructor() {
    super("TestResilience");
  }

  setRejectConnections(reject: boolean) {
    this.shouldRejectConnections = reject;
  }

  getConnectionCount() {
    return this.connectionCount;
  }

  protected onClientConnect(client: Socket): void {
    if (this.shouldRejectConnections) {
      client.disconnect();
      return;
    }
    this.connectionCount++;
    super.onClientConnect(client);
  }

  protected onClientDisconnect(client: Socket): void {
    this.connectionCount--;
    super.onClientDisconnect(client);
  }

  @SubscribeMessage("test-message")
  handleTestMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => {
        if (payload.shouldFail) {
          throw new Error("Simulated failure");
        }
        return { echo: payload.data, timestamp: Date.now() };
      },
      message,
      client,
    );
  }

  @SubscribeMessage("delayed-message")
  handleDelayedMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        await new Promise((resolve) =>
          setTimeout(resolve, payload.delay || 100),
        );
        return { delayed: true, originalData: payload.data };
      },
      message,
      client,
    );
  }

  // Simulate server going down
  simulateServerDown() {
    this.server.disconnectSockets(true);
  }

  // Get all connected clients
  getConnectedClients() {
    return this.server.sockets.sockets.size;
  }
}

describe("WebSocket Connection Resilience", () => {
  let app: INestApplication;
  let gateway: TestResilienceGateway;
  let client: ClientSocket;
  const testPort = 3333;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [TestResilienceGateway],
    }).compile();

    app = module.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));

    await app.init();
    await app.listen(testPort);

    gateway = module.get<TestResilienceGateway>(TestResilienceGateway);
  });

  afterEach(async () => {
    if (client && client.connected) {
      client.disconnect();
    }
    // Reset gateway state
    gateway.setRejectConnections(false);
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  afterAll(async () => {
    await app.close();
  });

  describe("Connection Lifecycle", () => {
    it("should establish connection successfully", (done) => {
      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: false,
      });

      client.on("connect", () => {
        expect(client.connected).toBe(true);
        expect(gateway.getConnectionCount()).toBe(1);
        done();
      });

      client.on("connect_error", (error) => {
        done(error);
      });
    });

    it("should receive connection established event", (done) => {
      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: false,
      });

      client.on("connection.established", (data) => {
        expect(data).toEqual({
          message: "Connected to TestResilience Gateway",
          timestamp: expect.any(String),
        });
        done();
      });
    });

    it("should handle client disconnect", (done) => {
      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: false,
      });

      client.on("connect", () => {
        expect(gateway.getConnectionCount()).toBe(1);

        client.disconnect();

        setTimeout(() => {
          expect(gateway.getConnectionCount()).toBe(0);
          expect(client.connected).toBe(false);
          done();
        }, 100);
      });
    });
  });

  describe("Reconnection Behavior", () => {
    it("should attempt reconnection when connection is lost", (done) => {
      let connectCount = 0;
      let reconnectAttempts = 0;

      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: true,
        reconnectionAttempts: 3,
        reconnectionDelay: 100,
      });

      client.on("connect", () => {
        connectCount++;
        if (connectCount === 1) {
          // Simulate server disconnect
          gateway.simulateServerDown();
        }
      });

      client.on("reconnect_attempt", (attemptNumber) => {
        reconnectAttempts = attemptNumber;
      });

      client.on("reconnect_failed", () => {
        expect(reconnectAttempts).toBeGreaterThan(0);
        expect(client.connected).toBe(false);
        done();
      });
    });

    it("should successfully reconnect after temporary disconnection", (done) => {
      let connectCount = 0;

      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: true,
        reconnectionDelay: 100,
      });

      client.on("connect", () => {
        connectCount++;
        if (connectCount === 1) {
          // Temporarily reject new connections
          gateway.setRejectConnections(true);
          client.disconnect();

          // Allow connections again after delay
          setTimeout(() => {
            gateway.setRejectConnections(false);
            client.connect();
          }, 200);
        } else if (connectCount === 2) {
          expect(client.connected).toBe(true);
          done();
        }
      });
    });

    it("should handle rapid connect/disconnect cycles", async () => {
      const cycles = 5;
      const results: boolean[] = [];

      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: false,
      });

      for (let i = 0; i < cycles; i++) {
        await new Promise<void>((resolve) => {
          client.connect();
          client.once("connect", () => {
            results.push(true);
            client.disconnect();
            setTimeout(resolve, 50);
          });
          client.once("connect_error", () => {
            results.push(false);
            resolve();
          });
        });
      }

      expect(results.filter((r) => r).length).toBeGreaterThan(0);
    });
  });

  describe("Message Handling During Connection Issues", () => {
    it("should handle messages during active connection", (done) => {
      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: false,
      });

      client.on("connect", () => {
        const message = {
          id: "test-123",
          payload: { data: "Hello, server!" },
        };

        client.emit("test-message", message, (response: any) => {
          expect(response).toEqual({
            id: "test-123",
            type: "response",
            success: true,
            data: {
              echo: "Hello, server!",
              timestamp: expect.any(Number),
            },
          });
          done();
        });
      });
    });

    it("should handle request timeout gracefully", (done) => {
      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: false,
        ackTimeout: 500, // 500ms timeout
      });

      client.on("connect", () => {
        const message = {
          id: "timeout-test",
          payload: { data: "Slow request", delay: 1000 }, // 1 second delay
        };

        client
          .timeout(500)
          .emit("delayed-message", message, (err: any, response: any) => {
            expect(err).toBeDefined();
            expect(err.message).toContain("timeout");
            expect(response).toBeUndefined();
            done();
          });
      });
    });

    it("should handle server errors gracefully", (done) => {
      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: false,
      });

      client.on("connect", () => {
        const message = {
          id: "error-test",
          payload: { shouldFail: true, data: "This will fail" },
        };

        client.emit("test-message", message, (response: any) => {
          expect(response).toEqual({
            id: "error-test",
            type: "response",
            success: false,
            error: "Simulated failure",
          });
          done();
        });
      });
    });
  });

  describe("Connection State Management", () => {
    it("should track connection state accurately", async () => {
      const states: string[] = [];

      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: true,
        reconnectionAttempts: 2,
        reconnectionDelay: 100,
      });

      client.on("connect", () => states.push("connected"));
      client.on("disconnect", () => states.push("disconnected"));
      client.on("reconnect_attempt", () => states.push("reconnecting"));
      client.on("reconnect_failed", () => states.push("failed"));

      // Wait for initial connection
      await new Promise((resolve) => client.once("connect", resolve));

      // Force disconnect
      gateway.simulateServerDown();

      // Wait for reconnection attempts to complete
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(states).toContain("connected");
      expect(states).toContain("disconnected");
      expect(states).toContain("reconnecting");
    });

    it("should maintain client count accurately", async () => {
      const clients: ClientSocket[] = [];
      const clientCount = 3;

      // Create multiple clients
      for (let i = 0; i < clientCount; i++) {
        const newClient = ioClient(`http://localhost:${testPort}`, {
          transports: ["websocket"],
          reconnection: false,
        });
        clients.push(newClient);
        await new Promise((resolve) => newClient.once("connect", resolve));
      }

      expect(gateway.getConnectedClients()).toBe(clientCount);

      // Disconnect one client
      clients[0].disconnect();
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(gateway.getConnectedClients()).toBe(clientCount - 1);

      // Clean up remaining clients
      clients.forEach((c) => c.disconnect());
    });
  });

  describe("Performance Under Load", () => {
    it("should handle multiple simultaneous connections", async () => {
      const connectionCount = 10;
      const clients: ClientSocket[] = [];
      const connectionPromises: Promise<void>[] = [];

      for (let i = 0; i < connectionCount; i++) {
        const newClient = ioClient(`http://localhost:${testPort}`, {
          transports: ["websocket"],
          reconnection: false,
        });

        const promise = new Promise<void>((resolve, reject) => {
          newClient.once("connect", () => resolve());
          newClient.once("connect_error", reject);
        });

        clients.push(newClient);
        connectionPromises.push(promise);
      }

      await Promise.all(connectionPromises);

      expect(gateway.getConnectedClients()).toBe(connectionCount);

      // Clean up
      clients.forEach((c) => c.disconnect());
    });

    it("should handle burst of messages", async () => {
      client = ioClient(`http://localhost:${testPort}`, {
        transports: ["websocket"],
        reconnection: false,
      });

      await new Promise((resolve) => client.once("connect", resolve));

      const messageCount = 20;
      const promises: Promise<any>[] = [];

      for (let i = 0; i < messageCount; i++) {
        const message = {
          id: `burst-${i}`,
          payload: { data: `Message ${i}` },
        };

        const promise = new Promise((resolve) => {
          client.emit("test-message", message, resolve);
        });

        promises.push(promise);
      }

      const responses = await Promise.all(promises);

      expect(responses).toHaveLength(messageCount);
      expect(responses.every((r) => r.success === true)).toBe(true);
    });
  });
});
