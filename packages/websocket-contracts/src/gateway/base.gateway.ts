import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from "@nestjs/websockets";
import { Logger } from "@nestjs/common";
import { Server, Socket } from "socket.io";
import { toResponse, toErrorResponse } from "../utils/response.utils";
import { BaseMessage } from "../base";

export interface GatewayConfig {
  namespace?: string;
  cors?: {
    origin: string | string[] | boolean;
    credentials?: boolean;
  };
  transports?: string[];
  pingInterval?: number;
  pingTimeout?: number;
  connectionStateRecovery?: {
    maxDisconnectionDuration?: number;
    skipMiddlewares?: boolean;
  };
}

const DEFAULT_CONFIG: GatewayConfig = {
  cors: {
    origin: "*",
    credentials: true,
  },
  transports: ["websocket"],
  pingInterval: 25000,
  pingTimeout: 20000,
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000, // 2 minutes
    skipMiddlewares: true,
  },
};

/**
 * Base gateway class for WebSocket services
 *
 * Usage:
 * ```typescript
 * @WebSocketGateway(BaseGateway.createGatewayConfig())
 * export class MyGateway extends BaseGateway {
 *   @WebSocketServer()
 *   server: Server;
 *
 *   constructor() {
 *     super('MyService');
 *   }
 * }
 * ```
 */
export abstract class BaseGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  protected abstract server: Server;

  protected logger: Logger;
  protected serviceName: string;

  constructor(serviceName: string) {
    this.serviceName = serviceName;
    this.logger = new Logger(`${serviceName}Gateway`);
  }

  afterInit(server: Server) {
    this.logger.log(`${this.serviceName} Gateway initialized`);
    this.onGatewayInit(server);
  }

  handleConnection(client: Socket, ...args: any[]) {
    this.logger.log(`Client connected: ${client.id}`);

    // Send connection established event
    client.emit("connection:established", {
      clientId: client.id,
      server: this.serviceName.toLowerCase(),
      timestamp: Date.now(),
    });

    this.onClientConnect(client, ...args);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
    this.onClientDisconnect(client);
  }

  /**
   * Creates a standard WebSocket configuration for services
   */
  static createGatewayConfig(override?: Partial<GatewayConfig>): GatewayConfig {
    return {
      ...DEFAULT_CONFIG,
      ...override,
      cors: override?.cors
        ? {
            ...DEFAULT_CONFIG.cors,
            ...override.cors,
          }
        : DEFAULT_CONFIG.cors,
      connectionStateRecovery: override?.connectionStateRecovery
        ? {
            ...DEFAULT_CONFIG.connectionStateRecovery,
            ...override.connectionStateRecovery,
          }
        : DEFAULT_CONFIG.connectionStateRecovery,
    } as GatewayConfig;
  }

  /**
   * Wraps a handler with standard try/catch and response formatting
   */
  protected async handleMessage<T = any, R = any>(
    handler: (payload: T, client: Socket) => Promise<R> | R,
    message: BaseMessage & { payload?: T },
    client: Socket,
  ) {
    const startTime = Date.now();
    const requestId = message.id;

    try {
      // this.logger.debug(
      //   `[${requestId}] Handling message type: ${message.type}`,
      //   { payload: message.payload }
      // );

      const result = await handler(message.payload as T, client);

      const duration = Date.now() - startTime;
      // this.logger.debug(`[${requestId}] Request completed in ${duration}ms`);

      return toResponse(result, requestId);
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logger.error(
        `[${requestId}] Request failed after ${duration}ms`,
        error instanceof Error ? error.stack : String(error),
      );

      return toErrorResponse(
        error instanceof Error ? error : String(error),
        requestId,
      );
    }
  }

  /**
   * Standard health check handler
   */
  handleHealthCheck(client: Socket) {
    return {
      event: "health:status",
      data: {
        status: "healthy",
        service: this.serviceName.toLowerCase(),
        timestamp: Date.now(),
      },
    };
  }

  /**
   * Standard ping handler
   */
  handlePing(client: Socket) {
    return {
      event: "pong",
      data: { timestamp: Date.now() },
    };
  }

  /**
   * Hook methods for subclasses to override
   */
  protected onGatewayInit(server: Server): void {
    // Override in subclass if needed
  }

  protected onClientConnect(client: Socket, ...args: any[]): void {
    // Override in subclass if needed
  }

  protected onClientDisconnect(client: Socket): void {
    // Override in subclass if needed
  }

  /**
   * Broadcast to all connected clients
   */
  protected broadcast(event: string, data: any): void {
    this.server.emit(event, data);
  }

  /**
   * Broadcast to all clients except the sender
   */
  protected broadcastFrom(client: Socket, event: string, data: any): void {
    client.broadcast.emit(event, data);
  }

  /**
   * Emit to specific client
   */
  protected emitTo(clientId: string, event: string, data: any): void {
    this.server.to(clientId).emit(event, data);
  }

  /**
   * Join a room
   */
  protected async joinRoom(client: Socket, room: string): Promise<void> {
    await client.join(room);
    this.logger.log(`Client ${client.id} joined room: ${room}`);
  }

  /**
   * Leave a room
   */
  protected async leaveRoom(client: Socket, room: string): Promise<void> {
    await client.leave(room);
    this.logger.log(`Client ${client.id} left room: ${room}`);
  }

  /**
   * Emit to a room
   */
  protected emitToRoom(room: string, event: string, data: any): void {
    this.server.to(room).emit(event, data);
  }

  /**
   * Broadcast to a room (alias for emitToRoom)
   */
  protected broadcastToRoom(room: string, event: string, data: any): void {
    this.emitToRoom(room, event, data);
  }

  /**
   * Join multiple clients to a room
   */
  protected async joinClientsToRoom(
    clientIds: string[],
    room: string,
  ): Promise<void> {
    await this.server.in(clientIds).socketsJoin(room);
    this.logger.log(`Joined ${clientIds.length} clients to room: ${room}`);
  }

  /**
   * Remove multiple clients from a room
   */
  protected async removeClientsFromRoom(
    clientIds: string[],
    room: string,
  ): Promise<void> {
    await this.server.in(clientIds).socketsLeave(room);
    this.logger.log(`Removed ${clientIds.length} clients from room: ${room}`);
  }
}
