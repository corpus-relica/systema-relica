import { randomUUID } from "node:crypto";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import type { Uid } from "@relica/types";
import { NOUSSocketClient } from "@relica/websocket-clients";
import {
  NOUSEvents,
  PortalSystemEvents,
  SessionActions,
  type NOUSSessionSuggestRequest,
  type AIResponse,
  type PongResponse,
  type ChatReceiptAcknowledgment,
  type ProcessChatInputRequest,
} from "@relica/websocket-contracts";

export interface NousEventSink {
  server: {
    emit(event: string, body: unknown): unknown;
    to(socketId: string): { emit(event: string, body: unknown): unknown };
  };
}

export interface NousAsked {
  receipt: ChatReceiptAcknowledgment;
  requestId: string;
}

@Injectable()
export class NousWebSocketClientService implements OnModuleInit {
  private readonly logger = new Logger(NousWebSocketClientService.name);
  private portalGateway?: NousEventSink;

  constructor(private readonly nousClient: NOUSSocketClient) {}

  async onModuleInit() {
    this.nousClient.on(NOUSEvents.CHAT_RESPONSE, (payload) => {
      this.logger.debug("Received nous.chat/response event");
      this.emitToRequester(
        PortalSystemEvents.NOUS_CHAT_RESPONSE,
        payload?.data,
      );
    });

    this.nousClient.on(NOUSEvents.CHAT_ERROR, (payload) => {
      this.logger.debug("Received nous.chat/error event");
      this.emitToRequester(PortalSystemEvents.NOUS_CHAT_ERROR, payload?.data);
    });

    this.nousClient.on(NOUSEvents.CHAT_PROGRESS, (payload) => {
      this.emitToRequester(
        PortalSystemEvents.NOUS_CHAT_PROGRESS,
        payload?.data,
        { consume: false },
      );
    });

    this.nousClient.on(NOUSEvents.SESSION_SUGGESTIONS, (payload) => {
      this.emitToRequester(SessionActions.SUGGESTIONS, payload?.data);
    });

    this.nousClient.on(NOUSEvents.CONNECTION_STATUS, (payload) => {
      this.logger.debug("Received nous connection status event");
      if (!this.portalGateway) {
        this.logger.warn("PortalGateway not set, cannot forward event");
        return;
      }
      this.portalGateway.server.emit(
        PortalSystemEvents.NOUS_CONNECTION_STATUS,
        { payload },
      );
    });
  }

  private emitToRequester(
    event: string,
    data: any,
    { consume = true }: { consume?: boolean } = {},
  ): void {
    if (!this.portalGateway) {
      this.logger.warn("PortalGateway not set, cannot forward event");
      return;
    }

    const requestId: string | undefined = data?.requestId;
    const entry = requestId ? this.pendingRequests.get(requestId) : undefined;
    const socketId = entry?.socketId;

    if (!socketId) {
      const note = `NOUS event ${event} has no route (requestId=${
        requestId ?? "none"
      }); dropped`;
      if (consume) {
        this.logger.warn(note);
      } else {
        this.logger.debug(note);
      }
      return;
    }

    if (consume) {
      this.pendingRequests.delete(requestId!);
    }
    this.portalGateway.server.to(socketId).emit(event, { payload: data });
  }

  setPortalGateway(gateway: NousEventSink) {
    this.portalGateway = gateway;
  }

  private static readonly PENDING_REQUEST_TTL_MS = 5 * 60 * 1000;

  private readonly pendingRequests = new Map<
    string,
    { socketId: string; expiresAt: number }
  >();

  private registerPendingRequest(requestId: string, socketId: string): void {
    this.sweepExpiredRequests();
    this.pendingRequests.set(requestId, {
      socketId,
      expiresAt: Date.now() + NousWebSocketClientService.PENDING_REQUEST_TTL_MS,
    });
  }

  private sweepExpiredRequests(): void {
    const now = Date.now();
    for (const [requestId, entry] of this.pendingRequests) {
      if (entry.expiresAt <= now) {
        this.pendingRequests.delete(requestId);
      }
    }
  }

  private async askFor(
    socketId: string,
    failure: string,
    send: (requestId: string) => Promise<ChatReceiptAcknowledgment>,
  ): Promise<NousAsked> {
    const requestId = randomUUID();
    this.registerPendingRequest(requestId, socketId);
    try {
      return { receipt: await send(requestId), requestId };
    } catch (error) {
      this.logger.error(`${failure}:`, error);
      throw new Error(error instanceof Error ? error.message : failure);
    }
  }

  askChat(
    socketId: string,
    request: Omit<ProcessChatInputRequest, "requestId">,
  ): Promise<NousAsked> {
    return this.askFor(socketId, "Failed to process chat input", (requestId) =>
      this.nousClient.processChatInput({ ...request, requestId }),
    );
  }

  askForSuggestions(
    socketId: string,
    request: Omit<NOUSSessionSuggestRequest, "requestId">,
  ): Promise<NousAsked> {
    return this.askFor(
      socketId,
      "Failed to ask NOUS for suggestions",
      (requestId) =>
        this.nousClient.suggestForSession({ ...request, requestId }),
    );
  }

  async generateResponse(
    prompt: string,
    context?: {
      environmentId?: string;
      userId?: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<AIResponse> {
    try {
      const result = await this.nousClient.generateResponse(prompt, context);
      return result;
    } catch (error) {
      this.logger.error("Failed to generate response:", error);
      throw new Error(
        error instanceof Error ? error.message : "Failed to generate response",
      );
    }
  }

  async ping(timestamp?: number): Promise<PongResponse> {
    try {
      const result = await this.nousClient.ping(timestamp);
      return result;
    } catch (error) {
      this.logger.error("Failed to ping NOUS service:", error);
      throw new Error(
        error instanceof Error ? error.message : "Failed to ping NOUS service",
      );
    }
  }

  async clearChatHistory(userId: string): Promise<any> {
    try {
      const result = await this.nousClient.clearChatHistory(userId);
      return result;
    } catch (error) {
      this.logger.error("Failed to clear chat history:", error);
      throw new Error(
        error instanceof Error ? error.message : "Failed to clear chat history",
      );
    }
  }

  async conjureDefinition(
    supertypeUID: Uid,
    newKindName: string,
    jwt?: string,
    newSupertype?: { name: string; definition: string },
  ): Promise<any> {
    try {
      const result = await this.nousClient.conjureDefinition(
        supertypeUID,
        newKindName,
        jwt,
        newSupertype,
      );
      return result;
    } catch (error) {
      this.logger.error("Failed to conjure definition:", error);
      throw new Error(
        error instanceof Error ? error.message : "Failed to conjure definition",
      );
    }
  }

  async isServiceHealthy(): Promise<boolean> {
    return this.nousClient.isServiceHealthy();
  }

  getConnectionInfo() {
    return this.nousClient.getConnectionInfo();
  }
}
