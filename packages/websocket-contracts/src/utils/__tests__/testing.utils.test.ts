import {
  createMockServer,
  createMockSocket,
  createMockMessage,
  createMockRequest,
  createMockResponse,
  WebSocketTestAssertions,
  WebSocketTestHelper,
  TestDataFactory,
} from "../testing.utils";

describe("WebSocket Testing Utilities", () => {
  describe("createMockServer", () => {
    it("should create a mock server with all required methods", () => {
      const mockServer = createMockServer();

      expect(mockServer).toHaveProperty("emit");
      expect(mockServer).toHaveProperty("to");
      expect(mockServer).toHaveProperty("in");
      expect(mockServer).toHaveProperty("sockets");
      expect(mockServer.sockets).toHaveProperty("adapter");
      expect(mockServer.sockets.adapter).toHaveProperty("rooms");
    });

    it("should have chainable to/in methods", () => {
      const mockServer = createMockServer();

      expect(mockServer.to("room")).toBe(mockServer);
      expect(mockServer.in("room")).toBe(mockServer);
    });
  });

  describe("createMockSocket", () => {
    it("should create a mock socket with default id", () => {
      const mockSocket = createMockSocket();

      expect(mockSocket.id).toBe("test-socket-123");
      expect(mockSocket.connected).toBe(true);
      expect(mockSocket.rooms).toBeInstanceOf(Set);
      expect(mockSocket.rooms.size).toBe(0);
    });

    it("should create a mock socket with custom id", () => {
      const customId = "custom-socket-456";
      const mockSocket = createMockSocket(customId);

      expect(mockSocket.id).toBe(customId);
    });

    it("should handle room join/leave operations", async () => {
      const mockSocket = createMockSocket();
      const roomName = "test-room";

      await mockSocket.join(roomName);
      expect(mockSocket.rooms.has(roomName)).toBe(true);

      await mockSocket.leave(roomName);
      expect(mockSocket.rooms.has(roomName)).toBe(false);
    });
  });

  describe("createMockMessage", () => {
    it("should create a mock message with required fields", () => {
      const action = "test/action";
      const data = { key: "value" };
      const message = createMockMessage(action, data);

      expect(message).toMatchObject({
        action,
        data,
        correlationId: expect.any(String),
        timestamp: expect.any(Number),
      });
    });

    it("should use custom correlation id when provided", () => {
      const correlationId = "custom-correlation-123";
      const message = createMockMessage("test/action", {}, correlationId);

      expect(message.correlationId).toBe(correlationId);
    });
  });

  describe("createMockRequest", () => {
    it("should create a mock request with proper structure", () => {
      const action = "test/request";
      const data = { param: "value" };
      const request = createMockRequest(action, data);

      expect(request).toMatchObject({
        action,
        data,
        correlationId: expect.any(String),
        timestamp: expect.any(Number),
      });
    });
  });

  describe("createMockResponse", () => {
    it("should create a successful response by default", () => {
      const action = "test/response";
      const data = { result: "success" };
      const response = createMockResponse(action, data);

      expect(response).toMatchObject({
        action,
        data,
        correlationId: expect.any(String),
        timestamp: expect.any(Number),
        success: true,
      });
      expect(response.error).toBeUndefined();
    });

    it("should create an error response when success is false", () => {
      const action = "test/response";
      const data = { result: "error" };
      const response = createMockResponse(action, data, undefined, false);

      expect(response).toMatchObject({
        action,
        data,
        correlationId: expect.any(String),
        timestamp: expect.any(Number),
        success: false,
        error: "Mock error",
      });
    });
  });

  describe("WebSocketTestAssertions", () => {
    let mockSocket: ReturnType<typeof createMockSocket>;
    let mockServer: ReturnType<typeof createMockServer>;

    beforeEach(() => {
      mockSocket = createMockSocket();
      mockServer = createMockServer();
    });

    describe("expectSocketEmitted", () => {
      it("should assert socket emission correctly", () => {
        const event = "test-event";
        const data = { key: "value" };

        mockSocket.emit(event, data);

        expect(() => {
          WebSocketTestAssertions.expectSocketEmitted(mockSocket, event, data);
        }).not.toThrow();
      });
    });

    describe("expectValidMessage", () => {
      it("should validate message structure", () => {
        const message = createMockMessage("test/action", { data: "test" });

        expect(() => {
          WebSocketTestAssertions.expectValidMessage(message);
        }).not.toThrow();
      });

      it("should throw on invalid message structure", () => {
        const invalidMessage = { action: "test" }; // missing required fields

        expect(() => {
          WebSocketTestAssertions.expectValidMessage(invalidMessage);
        }).toThrow();
      });
    });

    describe("expectValidResponse", () => {
      it("should validate successful response structure", () => {
        const response = createMockResponse("test/response", { result: "ok" });

        expect(() => {
          WebSocketTestAssertions.expectValidResponse(response);
        }).not.toThrow();
      });

      it("should validate error response structure", () => {
        const response = createMockResponse(
          "test/response",
          { result: "error" },
          undefined,
          false,
        );

        expect(() => {
          WebSocketTestAssertions.expectValidResponse(response, false);
        }).not.toThrow();
      });
    });
  });

  describe("WebSocketTestHelper", () => {
    let helper: WebSocketTestHelper;

    beforeEach(() => {
      helper = new WebSocketTestHelper();
    });

    describe("reset", () => {
      it("should reset all mocks and clear rooms", () => {
        helper.socket.rooms.add("test-room");
        helper.server.sockets.adapter.rooms.set(
          "test-room",
          new Set(["socket-1"]),
        );

        helper.reset();

        expect(helper.socket.rooms.size).toBe(0);
        expect(helper.server.sockets.adapter.rooms.size).toBe(0);
      });
    });

    describe("simulateConnection", () => {
      it("should simulate connection with default socket id", () => {
        const socket = helper.simulateConnection();

        expect(socket.connected).toBe(true);
        expect(socket.id).toBe("test-socket-123");
      });

      it("should simulate connection with custom socket id", () => {
        const customId = "custom-socket-789";
        const socket = helper.simulateConnection(customId);

        expect(socket.connected).toBe(true);
        expect(socket.id).toBe(customId);
      });
    });

    describe("simulateDisconnection", () => {
      it("should simulate disconnection and clear rooms", () => {
        helper.socket.rooms.add("test-room");
        helper.simulateDisconnection();

        expect(helper.socket.connected).toBe(false);
        expect(helper.socket.rooms.size).toBe(0);
      });
    });

    describe("simulateJoinRoom", () => {
      it("should simulate joining a room", async () => {
        const roomName = "test-room";

        await helper.simulateJoinRoom(roomName);

        expect(helper.socket.rooms.has(roomName)).toBe(true);
        expect(helper.server.sockets.adapter.rooms.has(roomName)).toBe(true);
      });
    });

    describe("simulateLeaveRoom", () => {
      it("should simulate leaving a room", async () => {
        const roomName = "test-room";

        await helper.simulateJoinRoom(roomName);
        await helper.simulateLeaveRoom(roomName);

        expect(helper.socket.rooms.has(roomName)).toBe(false);
        expect(helper.server.sockets.adapter.rooms.has(roomName)).toBe(false);
      });
    });

    describe("getLastSocketEmission", () => {
      it("should return last socket emission", () => {
        helper.socket.emit("event1", { data: 1 });
        helper.socket.emit("event2", { data: 2 });

        const lastEmission = helper.getLastSocketEmission();
        expect(lastEmission).toEqual(["event2", { data: 2 }]);
      });

      it("should return null when no emissions", () => {
        const lastEmission = helper.getLastSocketEmission();
        expect(lastEmission).toBeNull();
      });
    });
  });

  describe("TestDataFactory", () => {
    describe("createUser", () => {
      it("should create default user data", () => {
        const user = TestDataFactory.createUser();

        expect(user).toMatchObject({
          id: "test-user-123",
          username: "testuser",
          email: "test@example.com",
        });
      });

      it("should override default values", () => {
        const user = TestDataFactory.createUser({ username: "customuser" });

        expect(user.username).toBe("customuser");
        expect(user.id).toBe("test-user-123"); // default preserved
      });
    });

    describe("createFact", () => {
      it("should create default fact data", () => {
        const fact = TestDataFactory.createFact();

        expect(fact).toMatchObject({
          id: "test-fact-123",
          leftHandUID: "lh-uid-123",
          relationTypeUID: "rt-uid-123",
          rightHandUID: "rh-uid-123",
        });
      });
    });

    describe("createSetupStatus", () => {
      it("should create default setup status", () => {
        const status = TestDataFactory.createSetupStatus();

        expect(status).toMatchObject({
          isInitialized: true,
          databaseConnected: true,
          servicesHealthy: true,
        });
      });
    });
  });
});
