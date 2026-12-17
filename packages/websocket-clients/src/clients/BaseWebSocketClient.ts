import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { io, Socket } from "socket.io-client";

/** How long a request waits for its answer unless the call says otherwise. */
export const REQUEST_TIMEOUT_MS = 30_000;

export interface WebSocketServiceClient {
  connect(): Promise<void>;
  disconnect(): void;
  sendMessage(message: ServiceMessage): Promise<ServiceResponse>;
  isConnected(): boolean;
  onBroadcast(callback: (message: any) => void): void;
  offBroadcast(callback: (message: any) => void): void;
}

export interface ServiceMessage {
  id?: string;
  type: "request";
  service: string;
  action: string;
  payload?: any;
}

export interface ServiceResponse {
  id: string;
  type: "response";
  success: boolean;
  data?: any;
  error?: string;
}

// Base class that all WebSocket services can extend
export abstract class BaseWebSocketClient
  implements OnModuleInit, OnModuleDestroy
{
  protected socket: Socket | null = null;
  protected readonly logger = new Logger(this.constructor.name);
  protected readonly pendingRequests = new Map<
    string,
    { resolve: Function; reject: Function }
  >();
  protected messageCounter = 0;
  protected eventHandlers: Map<string, Function[]> = new Map();

  // Connection resilience enhancements
  protected reconnectAttempts = 0;
  protected readonly messageQueue: Array<{
    action: string;
    payload: any;
    timeoutMs?: number;
    resolve: (value: any) => void;
    reject: (reason: any) => void;
  }> = [];

  constructor(
    protected readonly configService: ConfigService,
    protected readonly serviceName: string,
    protected readonly defaultPort: number,
  ) {}

  async onModuleInit() {
    this.connect().catch((err) => {
      this.logger.warn(
        `Could not connect to ${this.serviceName} on startup: ${err.message}`,
      );
      this.logger.warn(`Will retry when first request is made`);
    });
  }

  async onModuleDestroy() {
    this.disconnect();
  }

  async connect(): Promise<void> {
    if (this.socket?.connected) {
      return;
    }

    const host = this.configService.get<string>(
      `${this.serviceName.toUpperCase()}_HOST`,
      "localhost",
    );
    const port = this.configService.get<number>(
      `${this.serviceName.toUpperCase()}_PORT`,
      this.defaultPort,
    );
    const url = `ws://${host}:${port}`;

    this.logger.log(`Attempt to connect at ${url}`);

    this.socket = io(url, {
      transports: ["websocket"],
      autoConnect: false,
      reconnection: true,
      reconnectionAttempts: Infinity, // Never give up reconnecting
      reconnectionDelay: 1000, // Start with 1 second
      reconnectionDelayMax: 30000, // Max 30 seconds between attempts
      randomizationFactor: 0.5, // Add some jitter to prevent thundering herd
      timeout: 20000, // Connection timeout
      // Using JSON for optimal performance and compatibility
    });

    this.setupEventHandlers();

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Failed to connect to ${this.serviceName} service`));
      }, 5000);

      this.socket!.on("connect", () => {
        clearTimeout(timeout);
        this.logger.log(`Connected to ${this.serviceName} service at ${url}`);
        resolve();
      });

      this.socket!.on("connect_error", (error) => {
        clearTimeout(timeout);
        this.logger.error(
          `Failed to connect to ${this.serviceName} service:`,
          error,
        );
        reject(error);
      });

      this.socket!.connect();
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.logger.log(`Disconnected from ${this.serviceName} service`);
    }
  }

  protected setupEventHandlers(): void {
    if (!this.socket) return;

    this.socket.on("disconnect", () => {
      this.logger.warn(`Disconnected from ${this.serviceName} service`);
    });

    this.socket.on("reconnect", (attemptNumber) => {
      this.logger.log(
        `Reconnected to ${this.serviceName} service after ${attemptNumber} attempts`,
      );
      this.reconnectAttempts = 0;
      this.flushMessageQueue();
    });

    this.socket.on("reconnect_attempt", (attemptNumber) => {
      this.reconnectAttempts = attemptNumber;
      // Reduce log level after 5 attempts to avoid log spam
      if (attemptNumber <= 5) {
        this.logger.warn(
          `Reconnection attempt ${attemptNumber} to ${this.serviceName} service`,
        );
      } else if (attemptNumber % 10 === 0) {
        // Log every 10th attempt after the first 5
        this.logger.warn(
          `Still attempting to reconnect to ${this.serviceName} service (attempt ${attemptNumber})`,
        );
      }
    });

    this.socket.on("reconnect_error", (error) => {
      // Only log first few errors to avoid spam
      if (this.reconnectAttempts <= 3) {
        this.logger.error(
          `Reconnection error for ${this.serviceName} service:`,
          error.message,
        );
      }
    });

    this.socket.on("reconnect_failed", () => {
      this.logger.error(
        `Failed to reconnect to ${this.serviceName} service after all attempts`,
      );
    });

    this.socket.on("error", (error) => {
      this.logger.error(`${this.serviceName} service error:`, error);
    });

    this.socket.on("connect", () => {
      if (this.reconnectAttempts > 0) {
        this.logger.log(
          `Successfully connected to ${this.serviceName} service`,
        );
        this.reconnectAttempts = 0;
      }
      this.flushMessageQueue();
    });

    // Allow subclasses to add service-specific event handlers
    this.setupServiceSpecificEventHandlers();
  }

  // Hook for subclasses to implement service-specific event handling
  protected setupServiceSpecificEventHandlers(): void {
    // Default implementation does nothing
  }

  protected generateMessageId(): string {
    // Use crypto.randomUUID if available (Node.js 14.17.0+ and modern browsers)
    if (typeof globalThis !== "undefined" && globalThis.crypto?.randomUUID) {
      return globalThis.crypto.randomUUID();
    }

    // Fallback to manual UUID v4 generation
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
      /[xy]/g,
      function (c) {
        const r = (Math.random() * 16) | 0;
        const v = c === "x" ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      },
    );
  }

  // Direct JSON communication for optimal performance

  /**
   * Send a request and wait for its answer, rejecting after `timeoutMs`
   * (REQUEST_TIMEOUT_MS by default). Only a call known to run long passes
   * more, e.g. the method dry runs (#1265).
   */
  protected async sendRequestMessage(
    action: string,
    payload: any,
    timeoutMs: number = REQUEST_TIMEOUT_MS,
  ): Promise<any> {
    // If socket is disconnected, queue the message
    if (!this.socket?.connected) {
      this.logger.log(
        `Not connected to ${this.serviceName}, queueing message for ${action}`,
      );

      return new Promise((resolve, reject) => {
        this.messageQueue.push({ action, payload, timeoutMs, resolve, reject });

        // Try to connect if not already attempting
        if (this.socket && !this.socket.active) {
          this.connect().catch((err) => {
            this.logger.error(`Failed to initiate connection: ${err.message}`);
          });
        }
      });
    }

    // Create proper request message structure per WebSocket contracts
    const message = {
      id: this.generateMessageId(),
      type: "request" as const,
      service: this.serviceName,
      action,
      payload,
    };

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Request timeout for ${this.serviceName} service`));
      }, timeoutMs);

      this.socket!.emit(action, message, (response: any) => {
        clearTimeout(timeout);

        if (response && response.success === false) {
          reject(new Error(response.error || "Request failed"));
        } else {
          resolve(response?.data || response);
        }
      });
    });
  }

  protected flushMessageQueue(): void {
    if (this.messageQueue.length === 0) return;

    this.logger.log(
      `Flushing ${this.messageQueue.length} queued messages for ${this.serviceName}`,
    );

    while (this.messageQueue.length > 0) {
      const { action, payload, timeoutMs, resolve, reject } =
        this.messageQueue.shift()!;

      // Re-send the message now that we're connected
      this.sendRequestMessage(action, payload, timeoutMs)
        .then(resolve)
        .catch(reject);
    }
  }

  // Event handling methods for services that need them
  public on(event: string, handler: Function): void {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, []);
    }
    this.eventHandlers.get(event)!.push(handler);
  }

  public off(event: string, handler: Function): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      const index = handlers.indexOf(handler);
      if (index > -1) {
        handlers.splice(index, 1);
      }
    }
  }

  protected emitToHandlers(event: string, payload: any): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      handlers.forEach((handler) => {
        try {
          handler(payload);
        } catch (error) {
          this.logger.error(`Error in event handler for ${event}:`, error);
        }
      });
    }
  }

  // Connection utilities
  isConnected(): boolean {
    return this.socket?.connected || false;
  }

  async ensureConnected(): Promise<void> {
    if (!this.isConnected()) {
      await this.connect();
    }
  }
}
