import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BaseWebSocketClient } from "./BaseWebSocketClient";
import {
  NOUSActions,
  NOUSEvents,
  ProcessChatInputRequest,
  NOUSSessionSuggestRequest,
  GenerateResponseRequest,
  PingRequest,
  AIResponse,
  PongResponse,
  ChatReceiptAcknowledgment,
} from "@relica/websocket-contracts";

@Injectable()
export class NOUSSocketClient extends BaseWebSocketClient {
  constructor(configService: ConfigService) {
    super(configService, "nous", 3006);
  }

  protected setupServiceSpecificEventHandlers(): void {
    if (!this.socket) return;

    // Forward NOUS events to registered handlers
    this.socket.on(NOUSEvents.CHAT_RESPONSE, (payload) => {
      this.emitToHandlers(NOUSEvents.CHAT_RESPONSE, payload);
    });

    this.socket.on(NOUSEvents.CHAT_ERROR, (payload) => {
      this.emitToHandlers(NOUSEvents.CHAT_ERROR, payload);
    });

    // Progress steps during a turn (#989). This relay is REQUIRED, not
    // optional plumbing: `on()` registers against this client's own handler
    // map, so a consumer that subscribes to an event with no relay here gets a
    // handler that is never called — no error, no warning, nothing on the
    // socket. Portal's CHAT_PROGRESS listener was silently dead for exactly
    // this reason. Any new NOUS event needs a line here too.
    this.socket.on(NOUSEvents.CHAT_PROGRESS, (payload) => {
      this.emitToHandlers(NOUSEvents.CHAT_PROGRESS, payload);
    });

    // Proposals for a modelling session's step (#1170), routed by requestId.
    this.socket.on(NOUSEvents.SESSION_SUGGESTIONS, (payload) => {
      this.emitToHandlers(NOUSEvents.SESSION_SUGGESTIONS, payload);
    });

    this.socket.on(NOUSEvents.AI_RESPONSE, (payload) => {
      this.emitToHandlers(NOUSEvents.AI_RESPONSE, payload);
    });

    this.socket.on(NOUSEvents.AI_ERROR, (payload) => {
      this.emitToHandlers(NOUSEvents.AI_ERROR, payload);
    });

    this.socket.on(NOUSEvents.CONNECTION_STATUS, (payload) => {
      this.emitToHandlers(NOUSEvents.CONNECTION_STATUS, payload);
    });
  }

  // =====================================================
  // CHAT OPERATIONS
  // =====================================================

  /**
   * Process chat input and return receipt acknowledgment.
   * The actual AI response arrives later via the nous.chat/response event —
   * correlate it back to this call using `requestId`.
   *
   * @param options.message   User message
   * @param options.userId    User identifier
   * @param options.context   Optional context including environmentId
   * @param options.auth      The caller's credential, so NOUS acts on-behalf-of
   *                          them rather than as a shared identity (ADR-026)
   * @param options.requestId Correlation id, echoed on the response so the
   *                          reply can be routed to the client that asked
   */
  async processChatInput(
    options: ProcessChatInputRequest,
  ): Promise<ChatReceiptAcknowledgment> {
    return this.sendRequestMessage(NOUSActions.CHAT_PROCESS_INPUT, options);
  }

  /**
   * Ask for proposals for a modelling session's current step (#1170). Only
   * the receipt comes back here; the proposals arrive later as
   * nous.session/suggestions with the same `requestId`.
   */
  async suggestForSession(
    request: NOUSSessionSuggestRequest,
  ): Promise<ChatReceiptAcknowledgment> {
    return this.sendRequestMessage(NOUSActions.SESSION_SUGGEST, request);
  }

  /**
   * Generate AI response for a given prompt
   * @param prompt The prompt to process
   * @param context Optional context
   * @returns Promise<AIResponse>
   */
  async generateResponse(
    prompt: string,
    context?: {
      environmentId?: string;
      userId?: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<AIResponse> {
    const payload: GenerateResponseRequest = {
      prompt,
      context,
    };

    return this.sendRequestMessage(NOUSActions.AI_GENERATE_RESPONSE, payload);
  }

  // =====================================================
  // SYSTEM OPERATIONS
  // =====================================================

  /**
   * Send ping to check connection and get pong response
   * @param timestamp Optional timestamp
   * @returns Promise<PongResponse>
   */
  async ping(timestamp?: number): Promise<PongResponse> {
    const payload: PingRequest = {
      timestamp: timestamp || Date.now(),
    };

    return this.sendRequestMessage(NOUSActions.SYSTEM_PING, payload);
  }

  /**
   * Clear chat history for a user (if supported by server)
   * @param userId User identifier
   * @returns Promise<any>
   */
  async clearChatHistory(userId: string): Promise<any> {
    const payload = { userId };

    return this.sendRequestMessage(NOUSActions.CHAT_CLEAR_HISTORY, payload);
  }

  /**
   * Generate a definition for a new concept based on its supertype
   * @param supertypeUID UID of the supertype concept
   * @param newKindName Name of the new concept to define
   * @returns Promise<any>
   */
  async conjureDefinition(
    supertypeUID: number,
    newKindName: string,
    jwt?: string,
    newSupertype?: { name: string; definition: string },
  ): Promise<any> {
    const payload = {
      supertypeUID,
      newKindName,
      ...(newSupertype ? { newSupertype } : {}),
      ...(jwt ? { auth: { jwt } } : {}),
    };

    return this.sendRequestMessage(NOUSActions.CONJURE_DEFINITION, payload);
  }

  // =====================================================
  // UTILITY METHODS
  // =====================================================

  /**
   * Check if NOUS service is available and responding
   * @returns Promise<boolean>
   */
  async isServiceHealthy(): Promise<boolean> {
    try {
      const response = await this.ping();
      return response.pong === true;
    } catch (error) {
      this.logger.error("NOUS health check failed:", error);
      return false;
    }
  }

  /**
   * Get service connection information
   * @returns Object with connection details
   */
  getConnectionInfo() {
    return {
      serviceName: this.serviceName,
      isConnected: this.isConnected(),
      sid: this.socket?.id,
    };
  }
}
