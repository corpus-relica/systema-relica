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

@Injectable()
export class NousWebSocketClientService implements OnModuleInit {
  private readonly logger = new Logger(NousWebSocketClientService.name);
  private portalGateway: any; // Will be injected after initialization to avoid circular dependency

  constructor(private readonly nousClient: NOUSSocketClient) {}

  async onModuleInit() {
    // Set up event forwarding from NOUS to Portal
    // Chat replies are per-asker: they carry that user's scoped graph data, so
    // they go to the one socket that asked, never to every connected client.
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

    // Progress steps arrive MANY times before the single terminal reply, so
    // this must not consume the routing entry the way the terminal events do.
    // Routing progress through emitToRequester would delete the entry on the
    // very first step, and the final answer would then find no socket and fall
    // back to broadcasting to every connected client — reintroducing the exact
    // cross-user disclosure #987 removed, via a path that looks harmless.
    this.nousClient.on(NOUSEvents.CHAT_PROGRESS, (payload) => {
      this.emitToRequester(
        PortalSystemEvents.NOUS_CHAT_PROGRESS,
        payload?.data,
        { consume: false },
      );
    });

    // A modelling session's proposals (#1170) belong to the session's owner
    // alone: routed like a chat reply, and dropped rather than broadcast when
    // there is no route, since they describe one person's session.
    this.nousClient.on(NOUSEvents.SESSION_SUGGESTIONS, (payload) => {
      this.emitToRequester(SessionActions.SUGGESTIONS, payload?.data, {
        dropIfUnroutable: true,
      });
    });

    // Service health, not a per-user answer — genuinely everyone's business.
    // Note the payload is NOT wrapped in `.data` on this event, unlike the
    // chat events, so forwarding `payload.data` here sent undefined.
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

  /**
   * Forward a NOUS event to the client whose request produced it.
   *
   * Portal<->NOUS is one socket shared by every user, so the correlation id
   * echoed in the payload is the only discriminator available — there is no
   * per-user connection to infer the recipient from.
   *
   * Falls back to a broadcast when the payload carries no usable correlation,
   * which is what a NOUS build predating #987 emits. That fallback is the
   * pre-existing behaviour and is deliberately loud: it is exactly the
   * cross-user disclosure this method exists to remove, so it should be
   * visible in the logs rather than silently tolerated.
   *
   * `consume` decides whether this event ends the request. Terminal events
   * (response, error) release the routing entry; progress events (#989) fire
   * repeatedly before them and must leave it in place, or the reply they
   * precede loses its route and broadcasts.
   */
  private emitToRequester(
    event: string,
    data: any,
    {
      consume = true,
      dropIfUnroutable = false,
    }: { consume?: boolean; dropIfUnroutable?: boolean } = {},
  ): void {
    if (!this.portalGateway) {
      this.logger.warn("PortalGateway not set, cannot forward event");
      return;
    }

    const requestId: string | undefined = data?.requestId;
    const entry = requestId ? this.pendingRequests.get(requestId) : undefined;
    const socketId = entry?.socketId;

    if (!socketId) {
      // A progress step is not worth broadcasting to everyone. The terminal
      // events keep the loud fallback because losing a user's answer entirely
      // is worse than over-delivering it; an unroutable progress line is
      // simply dropped.
      if (!consume || dropIfUnroutable) {
        this.logger.debug(
          `NOUS progress event carried no routable correlation (requestId=${
            requestId ?? "none"
          }); dropping`,
        );
        return;
      }

      this.logger.warn(
        `NOUS event ${event} carried no routable correlation (requestId=${
          requestId ?? "none"
        }); broadcasting to all clients`,
      );
      this.portalGateway.server.emit(event, { payload: data });
      return;
    }

    if (consume) {
      this.pendingRequests.delete(requestId!);
    }
    this.portalGateway.server.to(socketId).emit(event, { payload: data });
  }

  setPortalGateway(gateway: any) {
    this.portalGateway = gateway;
  }

  /**
   * How long a routing entry survives without an answer. Generous relative to
   * a single chat turn, because an agent run is several tool calls deep
   * (#988/#989); short enough that a NOUS crash does not leak entries for the
   * process lifetime.
   */
  private static readonly PENDING_REQUEST_TTL_MS = 5 * 60 * 1000;

  /**
   * Correlation id -> the socket that asked, so a reply can be routed back to
   * one client instead of broadcast to every connected session.
   *
   * Portal<->NOUS is a single socket shared by all users, so the correlation
   * id echoed in the payload is the only available discriminator.
   */
  private readonly pendingRequests = new Map<
    string,
    { socketId: string; expiresAt: number }
  >();

  /**
   * Remember which socket a request came from. Called before the send, so the
   * entry is present however fast NOUS answers.
   */
  registerPendingRequest(requestId: string, socketId: string): void {
    this.sweepExpiredRequests();
    this.pendingRequests.set(requestId, {
      socketId,
      expiresAt: Date.now() + NousWebSocketClientService.PENDING_REQUEST_TTL_MS,
    });
  }

  /**
   * Drop entries for requests NOUS never answered. Swept on registration
   * rather than on a timer: entries only accumulate when requests are being
   * made, so that is exactly when the sweep is worth paying for, and it keeps
   * the service free of an interval to tear down.
   */
  private sweepExpiredRequests(): void {
    const now = Date.now();
    for (const [requestId, entry] of this.pendingRequests) {
      if (entry.expiresAt <= now) {
        this.pendingRequests.delete(requestId);
      }
    }
  }

  // Delegate all methods to the shared NOUSSocketClient
  async processChatInput(
    options: ProcessChatInputRequest,
  ): Promise<ChatReceiptAcknowledgment> {
    try {
      const result = await this.nousClient.processChatInput(options);
      // This returns only the receipt acknowledgment
      // The actual AI response will come via event forwarding (nous.chat/response)
      return result;
    } catch (error) {
      // The request will never be answered, so drop its routing entry rather
      // than leaving it to the sweep.
      if (options.requestId) {
        this.pendingRequests.delete(options.requestId);
      }
      this.logger.error("Failed to process chat input:", error);
      throw new Error(
        error instanceof Error ? error.message : "Failed to process chat input",
      );
    }
  }

  /**
   * Ask NOUS for proposals for a session's current step (#1170). Only the
   * receipt comes back; the proposals arrive as nous.session/suggestions and
   * go to the socket registered for `requestId`.
   */
  async suggestForSession(
    request: NOUSSessionSuggestRequest,
  ): Promise<ChatReceiptAcknowledgment> {
    try {
      return await this.nousClient.suggestForSession(request);
    } catch (error) {
      this.pendingRequests.delete(request.requestId);
      this.logger.error("Failed to ask NOUS for suggestions:", error);
      throw new Error(
        error instanceof Error
          ? error.message
          : "Failed to ask NOUS for suggestions",
      );
    }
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

  // Utility methods
  async isServiceHealthy(): Promise<boolean> {
    return this.nousClient.isServiceHealthy();
  }

  getConnectionInfo() {
    return this.nousClient.getConnectionInfo();
  }
}
