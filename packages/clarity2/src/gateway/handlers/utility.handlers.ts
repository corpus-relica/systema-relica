import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "socket.io";

/**
 * Utility Handlers
 *
 * Handles utility operations like health checks, ping, version, and metrics.
 * These are not specific to any knowledge order.
 */
@Injectable()
export class UtilityHandlers {
  private readonly logger = new Logger(UtilityHandlers.name);
  private readonly VERSION = "2.0.0"; // Clarity2 version

  constructor() {}

  /**
   * Handle health:check request
   */
  async handleHealthCheck(client: Socket, message: any) {
    try {
      return this.createSuccessResponse(message?.id, {
        status: "healthy",
        service: "clarity2",
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      this.logger.error(
        `Error in handleHealthCheck: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message?.id, error);
    }
  }

  /**
   * Handle ping request
   */
  async handlePing(client: Socket, message: any) {
    try {
      return this.createSuccessResponse(message?.id, {
        pong: true,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      this.logger.error(`Error in handlePing: ${error.message}`, error.stack);
      return this.createErrorResponse(message?.id, error);
    }
  }

  /**
   * Handle version request
   */
  async handleVersion(client: Socket, message: any) {
    try {
      return this.createSuccessResponse(message?.id, {
        version: this.VERSION,
        service: "clarity2",
        architecture: "domains-first",
        knowledgeOrders: ["definition", "knowledge", "requirements"],
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      this.logger.error(
        `Error in handleVersion: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message?.id, error);
    }
  }

  /**
   * Handle metrics request (stub for future implementation)
   */
  async handleMetrics(client: Socket, message: any) {
    try {
      // TODO: Implement actual metrics collection
      return this.createSuccessResponse(message?.id, {
        metrics: {
          uptime: process.uptime(),
          memory: process.memoryUsage(),
          connections: 0, // TODO: Track active connections
          requestsProcessed: 0, // TODO: Track requests
        },
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      this.logger.error(
        `Error in handleMetrics: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message?.id, error);
    }
  }

  /**
   * Create a success response
   */
  private createSuccessResponse(messageId: string, data: any) {
    return {
      id: messageId || "unknown",
      type: "response",
      success: true,
      data,
    };
  }

  /**
   * Create an error response
   */
  private createErrorResponse(messageId: string, error: Error) {
    return {
      id: messageId || "unknown",
      type: "response",
      success: false,
      // A string, as the contract's toErrorResponse sends: BaseWebSocketClient
      // does new Error(response.error), so an object arrives as "[object Object]"
      error: error.message,
    };
  }
}
