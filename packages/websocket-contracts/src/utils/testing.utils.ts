/**
 * @fileoverview WebSocket Testing Utilities
 *
 * This module provides utilities for testing WebSocket functionality across the Relica system.
 * It includes mock factories, test helpers, and assertion utilities for WebSocket communication.
 */

import { Server, Socket } from "socket.io";
import { BaseMessage, BaseRequest, BaseResponse } from "../base";

/**
 * Mock Socket.IO server for testing
 */
export interface MockServer {
  emit: jest.Mock;
  to: jest.Mock;
  in: jest.Mock;
  sockets: {
    adapter: {
      rooms: Map<string, Set<string>>;
    };
  };
}

/**
 * Mock Socket.IO client for testing
 */
export interface MockSocket {
  id: string;
  emit: jest.Mock;
  join: jest.Mock;
  leave: jest.Mock;
  disconnect: jest.Mock;
  connected: boolean;
  rooms: Set<string>;
  handshake: {
    auth: any;
    headers: any;
  };
}

/**
 * Creates a mock Socket.IO server for testing
 */
export function createMockServer(): MockServer {
  const toMock = jest.fn().mockReturnThis();
  const inMock = jest.fn().mockReturnThis();

  return {
    emit: jest.fn(),
    to: toMock,
    in: inMock,
    sockets: {
      adapter: {
        rooms: new Map(),
      },
    },
  };
}

/**
 * Creates a mock Socket.IO client for testing
 */
export function createMockSocket(id: string = "test-socket-123"): MockSocket {
  const mockSocket: MockSocket = {
    id,
    emit: jest.fn(),
    join: jest.fn().mockImplementation((room: string) => {
      mockSocket.rooms.add(room);
      return Promise.resolve();
    }),
    leave: jest.fn().mockImplementation((room: string) => {
      mockSocket.rooms.delete(room);
      return Promise.resolve();
    }),
    disconnect: jest.fn(),
    connected: true,
    rooms: new Set<string>(),
    handshake: {
      auth: {},
      headers: {},
    },
  };

  return mockSocket;
}

/**
 * Creates a mock WebSocket message with proper structure
 */
export function createMockMessage<T extends BaseMessage>(
  action: string,
  data?: any,
  correlationId?: string,
): T {
  return {
    action,
    data: data || {},
    correlationId: correlationId || `test-correlation-${Date.now()}`,
    timestamp: Date.now(),
  } as unknown as T;
}

/**
 * Creates a mock WebSocket request with proper structure
 */
export function createMockRequest<T extends BaseRequest>(
  action: string,
  data?: any,
  correlationId?: string,
): T {
  return {
    action,
    data: data || {},
    correlationId: correlationId || `test-correlation-${Date.now()}`,
    timestamp: Date.now(),
  } as unknown as T;
}

/**
 * Creates a mock WebSocket response with proper structure
 */
export function createMockResponse<T extends BaseResponse>(
  action: string,
  data?: any,
  correlationId?: string,
  success: boolean = true,
): T {
  return {
    action,
    data: data || {},
    correlationId: correlationId || `test-correlation-${Date.now()}`,
    timestamp: Date.now(),
    success,
    error: success ? undefined : "Mock error",
  } as unknown as T;
}

/**
 * WebSocket test assertions
 */
export class WebSocketTestAssertions {
  /**
   * Asserts that a socket emitted a specific event
   */
  static expectSocketEmitted(
    socket: MockSocket,
    event: string,
    data?: any,
  ): void {
    expect(socket.emit).toHaveBeenCalledWith(
      event,
      data ? expect.objectContaining(data) : expect.any(Object),
    );
  }

  /**
   * Asserts that a server emitted a specific event
   */
  static expectServerEmitted(
    server: MockServer,
    event: string,
    data?: any,
  ): void {
    expect(server.emit).toHaveBeenCalledWith(
      event,
      data ? expect.objectContaining(data) : expect.any(Object),
    );
  }

  /**
   * Asserts that a socket joined a specific room
   */
  static expectSocketJoinedRoom(socket: MockSocket, room: string): void {
    expect(socket.join).toHaveBeenCalledWith(room);
    expect(socket.rooms.has(room)).toBe(true);
  }

  /**
   * Asserts that a socket left a specific room
   */
  static expectSocketLeftRoom(socket: MockSocket, room: string): void {
    expect(socket.leave).toHaveBeenCalledWith(room);
    expect(socket.rooms.has(room)).toBe(false);
  }

  /**
   * Asserts that a message has the correct structure
   */
  static expectValidMessage(message: any): void {
    expect(message).toMatchObject({
      action: expect.any(String),
      data: expect.any(Object),
      correlationId: expect.any(String),
      timestamp: expect.any(Number),
    });
  }

  /**
   * Asserts that a response has the correct structure
   */
  static expectValidResponse(response: any, success: boolean = true): void {
    expect(response).toMatchObject({
      action: expect.any(String),
      data: expect.any(Object),
      correlationId: expect.any(String),
      timestamp: expect.any(Number),
      success,
    });

    if (!success) {
      expect(response.error).toBeDefined();
    }
  }

  /**
   * Asserts that a broadcast event has the correct structure
   */
  static expectValidBroadcastEvent(event: any): void {
    expect(event).toMatchObject({
      type: expect.any(String),
      data: expect.any(Object),
      timestamp: expect.any(Number),
      source: expect.any(String),
    });
  }
}

/**
 * Test helper class for WebSocket testing
 */
export class WebSocketTestHelper {
  public server: MockServer;
  public socket: MockSocket;

  constructor() {
    this.server = createMockServer();
    this.socket = createMockSocket();
  }

  /**
   * Resets all mocks
   */
  reset(): void {
    jest.clearAllMocks();
    this.socket.rooms.clear();
    this.server.sockets.adapter.rooms.clear();
  }

  /**
   * Simulates a client connection
   */
  simulateConnection(socketId?: string): MockSocket {
    if (socketId) {
      this.socket.id = socketId;
    }
    this.socket.connected = true;
    return this.socket;
  }

  /**
   * Simulates a client disconnection
   */
  simulateDisconnection(): void {
    this.socket.connected = false;
    this.socket.rooms.clear();
  }

  /**
   * Simulates a client joining a room
   */
  async simulateJoinRoom(room: string): Promise<void> {
    await this.socket.join(room);
    this.server.sockets.adapter.rooms.set(room, new Set([this.socket.id]));
  }

  /**
   * Simulates a client leaving a room
   */
  async simulateLeaveRoom(room: string): Promise<void> {
    await this.socket.leave(room);
    const roomSockets = this.server.sockets.adapter.rooms.get(room);
    if (roomSockets) {
      roomSockets.delete(this.socket.id);
      if (roomSockets.size === 0) {
        this.server.sockets.adapter.rooms.delete(room);
      }
    }
  }

  /**
   * Simulates receiving a message
   */
  simulateMessage<T extends BaseMessage>(
    action: string,
    data?: any,
    correlationId?: string,
  ): T {
    return createMockMessage<T>(action, data, correlationId);
  }

  /**
   * Gets the last emitted event from the socket
   */
  getLastSocketEmission(): any {
    const calls = this.socket.emit.mock.calls;
    return calls.length > 0 ? calls[calls.length - 1] : null;
  }

  /**
   * Gets the last emitted event from the server
   */
  getLastServerEmission(): any {
    const calls = this.server.emit.mock.calls;
    return calls.length > 0 ? calls[calls.length - 1] : null;
  }

  /**
   * Waits for a specific number of emissions
   */
  async waitForEmissions(
    mock: jest.Mock,
    count: number,
    timeout: number = 1000,
  ): Promise<void> {
    const startTime = Date.now();

    while (mock.mock.calls.length < count) {
      if (Date.now() - startTime > timeout) {
        throw new Error(`Timeout waiting for ${count} emissions`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

/**
 * Common test data factories
 */
export const TestDataFactory = {
  /**
   * Creates test user data
   */
  createUser: (overrides?: any) => ({
    id: "test-user-123",
    username: "testuser",
    email: "test@example.com",
    ...overrides,
  }),

  /**
   * Creates test fact data
   */
  createFact: (overrides?: any) => ({
    id: "test-fact-123",
    leftHandUID: "lh-uid-123",
    relationTypeUID: "rt-uid-123",
    rightHandUID: "rh-uid-123",
    ...overrides,
  }),

  /**
   * Creates test environment data
   */
  createEnvironment: (overrides?: any) => ({
    id: "test-env-123",
    name: "Test Environment",
    description: "Test environment for testing",
    ...overrides,
  }),

  /**
   * Creates test setup status data
   */
  createSetupStatus: (overrides?: any) => ({
    isInitialized: true,
    databaseConnected: true,
    servicesHealthy: true,
    ...overrides,
  }),
};
