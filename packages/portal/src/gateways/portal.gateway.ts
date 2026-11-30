import { randomUUID } from "node:crypto";
import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import {
  ArchivistSocketClient,
  ClaritySocketClient,
} from "@relica/websocket-clients";
import {
  ClearEntitiesRequestSchema,
  ClarityActions,
  DeleteEntityRequestSchema,
  DeleteFactRequestSchema,
  EntityActions,
  EntityEvents,
  ExecuteQueryRequestSchema,
  ExecuteSearchRequestSchema,
  HybridSearchRequestSchema,
  ResolveRequestSchema,
  SuggestSupertypeRequestSchema,
  MethodCommitScriptInputSchema,
  MethodDefineInputSchema,
  MethodDefineWithKeyInputSchema,
  MethodRemoveInputSchema,
  MethodRemoveWithKeyInputSchema,
  MethodUpdateTargetInputSchema,
  MethodUpdateWithKeyInputSchema,
  MethodDryRunScriptInputSchema,
  ExecuteUidSearchRequestSchema,
  FactActions,
  FactEvents,
  GetCollectionsRequestSchema,
  GetSpecializationHierarchyRequestSchema,
  LoadEntitiesRequestSchema,
  LoadEntityRequestSchema,
  LoadSpecializationHierarchyRequestSchema,
  LoadSubtypesConeRequestSchema,
  NOUSActions,
  PortalUserActions,
  PrismActions,
  StatsActions,
  StatsGetClientPayloadSchema,
  StatsRunSweepClientPayloadSchema,
  ReconcileActions,
  ReconcileListClientPayloadSchema,
  ReconcileAttachClientPayloadSchema,
  LibraryEditActions,
  LibraryEditPreviewClientPayloadSchema,
  LibraryEditCommitClientPayloadSchema,
  SelectEntityRequestSchema,
  SelectFactRequestSchema,
  UnloadEntitiesRequestSchema,
  UnloadEntityRequestSchema,
  UnloadSubtypesConeRequestSchema,
  ValidateQueryRequestSchema,
  MethodActions,
  DeleteScope,
  ADMIN_REQUIRED_MESSAGE,
  isDenialMessage,
} from "@relica/websocket-contracts";
import type {
  EnvironmentChangeOrigin,
  SessionCaller,
} from "@relica/websocket-contracts";
import {
  BaseGateway,
  WebSocketErrors,
} from "@relica/websocket-contracts/server";
import { Server, Socket } from "socket.io";
import { ApertureWebSocketClientService } from "../shared/services/aperture-websocket-client.service";
import { NousWebSocketClientService } from "../shared/services/nous-websocket-client.service";
import {
  PrismWebSocketClientService,
  SETUP_COMPLETE_MESSAGE,
} from "../shared/services/prism-websocket-client.service";
import { scopeExportCollections } from "../prism/export-scope";
import {
  CollectionScopeService,
  describeFactCreate,
  describeFactUpdate,
  describeMethodCaller,
  FactCreateRefusal,
  type MethodCaller,
  markCollections,
  toDeleteScope,
  ownedBesidesDefault,
} from "../shared/services/collection-scope.service";
import {
  CollectionCaller,
  CollectionCallerRefusal,
  CollectionsService,
} from "../shared/services/collections.service";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";
import { assertSearchableCollection } from "../search/search-filter";

/**
 * The `origin` of every environment change made through this socket.
 *
 * The socket is the person's path: Viewfinder sends `PortalUserActions`, while
 * the agent changes the environment only over REST, where
 * `EnvironmentManagementService` stamps `"agent"` (ADR-027 §5 keeps the agent
 * off this socket). Stamped here and never read from the payload, the same rule
 * as the agent's side, so no client can label its changes as someone else's.
 * Without it Viewfinder's changes arrived with no origin, which reads as
 * unknown — indistinguishable from a reconcile repair or a deletion eviction.
 */
const USER_ORIGIN: EnvironmentChangeOrigin = "user";

interface ConnectedClient {
  userId: string;
  /**
   * The token's username claim, stamped as the author of this session's
   * facts (#1102). Undefined for guests and for tokens minted before the
   * claim existed; writes then refuse rather than fall back to the email.
   */
  username?: string;
  environmentId?: string;
  socketToken?: string;
  isGuest?: boolean;
  socket: Socket;
  visibleCollections?: number[];
  defaultCollectionId?: number | null;
  /**
   * Collections this account owns, the default included (#1288). Resolved
   * at `auth` and kept current by Portal's own collection create and delete
   * (`updateOwnedCollections`), so a new collection is usable at once on
   * every socket of its owner.
   */
  ownedCollections?: number[];
  /**
   * Graph individual (⊂ person 990010) representing the human behind this
   * session's account (#1019). Mirrors the REST-side req.user.personUid so
   * the two identity paths never drift; null/undefined = no mapping.
   */
  personUid?: number | null;
  /** From the validated JWT's admin claim; gates deletes (#1045). */
  isAdmin?: boolean;
  /**
   * The session's enriched access token, retained so Portal can forward it to
   * NOUS and have NOUS act on-behalf-of this user rather than as a shared
   * service identity (ADR-026, #987).
   *
   * Deliberately narrow: set only for non-guest sessions presenting a real
   * 3-segment JWT, cleared with the rest of the client state on disconnect,
   * and overwritten on re-auth. Undefined means "no forwardable credential" —
   * callers must refuse to proceed rather than fall back to an unscoped call.
   *
   * NOTE: this puts a live user credential in Portal's process memory for the
   * socket's lifetime. It is not logged and not returned in any ack.
   */
  jwt?: string;
}

@Injectable()
@WebSocketGateway(
  BaseGateway.createGatewayConfig({
    cors: {
      origin: true,
      credentials: true,
    },
  }),
)
export class PortalGateway extends BaseGateway {
  @WebSocketServer()
  server: Server;

  private connectedClients = new Map<string, ConnectedClient>();
  private socketTokens = new Map<
    string,
    { userId: string; createdAt: number; isGuest?: boolean }
  >();

  constructor(
    private readonly apertureClient: ApertureWebSocketClientService,
    private readonly shutterClient: ShutterRestClientService,
    private readonly nousClient: NousWebSocketClientService,
    private readonly prismClient: PrismWebSocketClientService,
    private readonly archivistClient: ArchivistSocketClient,
    private readonly clarityClient: ClaritySocketClient,
    private readonly collectionScopeService: CollectionScopeService,
    private readonly collectionsService: CollectionsService,
  ) {
    super("Portal");
    // A collection created or dropped (over WS or REST) changes what its
    // owner may see and write on every open socket (#1288).
    this.collectionsService.onOwnershipChange((userId, uid, change) =>
      this.updateOwnedCollections(userId, uid, change),
    );
    // Set up the broadcast forwarding after initialization
    this.prismClient.setPortalGateway(this);
    this.apertureClient.setPortalGateway(this);
    this.nousClient.setPortalGateway(this);
  }

  // Override connection handling for auth tracking
  protected onClientConnect(client: Socket): void {
    // Let base class handle the connection
    // Portal-specific auth will be handled in auth handlers
  }

  protected onClientDisconnect(client: Socket): void {
    this.cleanupClientState(client);
  }

  private cleanupClientState(client: Socket): void {
    const existingClient = this.connectedClients.get(client.id);
    if (!existingClient) {
      return;
    }

    if (existingClient.environmentId) {
      client.leave(`env:${existingClient.environmentId}`);
    }

    if (existingClient.socketToken) {
      this.socketTokens.delete(existingClient.socketToken);
    }

    this.connectedClients.delete(client.id);
  }

  private generateSocketToken(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Whether a credential is safe to forward to a downstream service that will
   * present it to Portal's REST surface.
   *
   * Mirrors the rules in `AuthService.assertAccessTokenShape`, as a predicate
   * rather than a throw: an unforwardable token must not fail the WS handshake
   * (the WS path re-resolves scope server-side and works fine), it must only
   * mean "no credential to forward".
   *
   * The `srt_` case is the one that matters. A machine token validates to
   * `{userId, tokenType, tokenId}` with NO `visibleCollections`, so the REST
   * guard falls back to `[]` — under default-deny every downstream read then
   * returns empty with no error at all. Refusing to forward turns that silent
   * wrong answer into a loud refusal.
   */
  private isForwardableAccessToken(token: unknown): token is string {
    return (
      typeof token === "string" &&
      token.trim().length > 0 &&
      !token.startsWith("srt_") &&
      token.split(".").length === 3
    );
  }

  private async validateJWT(
    jwt: string,
  ): Promise<{ userId: string; user: any } | null> {
    try {
      const validationResult = await this.shutterClient.validateToken(jwt);
      if (validationResult.valid && validationResult.user) {
        return {
          userId: validationResult.user.userId,
          user: validationResult.user,
        };
      }
      return null;
    } catch (error) {
      this.logger.error("JWT validation failed:", error);
      return null;
    }
  }

  private requireAuth(client: Socket): ConnectedClient {
    const clientData = this.connectedClients.get(client.id);
    if (!clientData) {
      throw WebSocketErrors.unauthorized("Not authenticated");
    }
    return clientData;
  }

  private broadcastToEnvironment(
    environmentId: string,
    event: string,
    message: any,
  ) {
    this.server.to(`env:${environmentId}`).emit(event, message);
  }

  private requireVisibleCollections(clientData: ConnectedClient): number[] {
    const visibleCollections = (clientData.visibleCollections || [])
      .map((uid) => Number(uid))
      .filter((uid) => Number.isFinite(uid));

    if (visibleCollections.length === 0) {
      throw WebSocketErrors.forbidden(
        "No visible collections resolved for this session",
      );
    }

    return visibleCollections;
  }

  /**
   * The caller's scope for this socket (#1045 deletes, #1072 collection
   * updates): authenticated, not a guest, taken from the session and never
   * from the payload. Archivist applies the rules.
   */
  private requireDeleteScope(client: Socket, action = "delete"): DeleteScope {
    const clientData = this.requireAuth(client);
    if (clientData.isGuest) {
      throw WebSocketErrors.forbidden(`Guest sessions cannot ${action}`);
    }
    return toDeleteScope({
      visibleCollections: this.requireVisibleCollections(clientData),
      defaultCollectionId: clientData.defaultCollectionId,
      ownedCollections: clientData.ownedCollections,
      isAdmin: clientData.isAdmin,
    });
  }

  /**
   * The caller description for defining, updating or removing a method: only
   * an admin may (#1326; guests never are). Archivist checks it again.
   */
  private requireMethodAuthor(client: Socket): DeleteScope {
    const scope = this.requireDeleteScope(client, "author methods");
    if (!scope.isAdmin) {
      throw WebSocketErrors.forbidden(ADMIN_REQUIRED_MESSAGE);
    }
    return scope;
  }

  /**
   * A signed-in admin, for actions on the whole system (#1381: cache
   * rebuild). Guests are never admins.
   */
  private requireAdmin(client: Socket): ConnectedClient {
    const clientData = this.requireAuth(client);
    if (clientData.isAdmin !== true) {
      throw WebSocketErrors.forbidden(ADMIN_REQUIRED_MESSAGE);
    }
    return clientData;
  }

  /**
   * Setup actions answer only while setup isn't complete (#1381), for
   * everyone, admins included: Prism drops them once it is, and would answer
   * as if they had started.
   */
  private async requireSetupOpen(): Promise<void> {
    if (await this.prismClient.isSetupComplete()) {
      throw WebSocketErrors.forbidden(SETUP_COMPLETE_MESSAGE);
    }
  }

  /**
   * An export request as Prism gets it (#1381): the session's user, and the
   * session's collections for Portal to scope it by. Prism and Archivist
   * trust what they're sent, so the client's own claims are dropped.
   */
  private describeExport(
    client: Socket,
    payload: any,
  ): { request: any; visibleCollections: number[] } {
    const clientData = this.requireAuth(client);
    const visibleCollections = this.requireVisibleCollections(clientData);
    const request = { ...(payload || {}), userId: clientData.userId };
    delete request.visibleCollections;
    return { request, visibleCollections };
  }

  /** The request with `criteria.collections` narrowed to the caller's. */
  private describeScopedExport(client: Socket, payload: any): any {
    const { request, visibleCollections } = this.describeExport(
      client,
      payload,
    );
    const criteria = request.criteria || {};
    return {
      ...request,
      criteria: {
        ...criteria,
        collections: scopeExportCollections(
          criteria.collections,
          visibleCollections,
        ),
      },
    };
  }

  /** Surface Archivist's opaque delete/update/create denial as forbidden. */
  private async forwardDenial<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (error instanceof Error && isDenialMessage(error.message)) {
        throw WebSocketErrors.forbidden(error.message);
      }
      if (error instanceof CollectionCallerRefusal) {
        throw WebSocketErrors.forbidden(error.message);
      }
      throw error;
    }
  }

  /** This socket's session, as collection work needs it (#1288). */
  private collectionCaller(client: Socket): CollectionCaller {
    const clientData = this.requireAuth(client);
    if (clientData.isGuest) {
      throw WebSocketErrors.forbidden(
        "Guest sessions cannot manage collections",
      );
    }
    return {
      ...clientData,
      visibleCollections: this.requireVisibleCollections(clientData),
    };
  }

  /**
   * Keep every open socket of `userId` current after a collection it owns
   * was created or dropped (#1288): scope is otherwise read only at `auth`.
   */
  private updateOwnedCollections(
    userId: string,
    collectionUid: number,
    change: "added" | "removed",
  ): void {
    for (const clientData of this.connectedClients.values()) {
      if (String(clientData.userId) !== String(userId)) continue;
      const without = (uids?: number[]) =>
        (uids ?? []).filter((uid) => Number(uid) !== collectionUid);
      clientData.ownedCollections =
        change === "added"
          ? [...without(clientData.ownedCollections), collectionUid]
          : without(clientData.ownedCollections);
      clientData.visibleCollections =
        change === "added"
          ? [...without(clientData.visibleCollections), collectionUid]
          : without(clientData.visibleCollections);
    }
  }

  /**
   * The caller of a fact create (#1102): their scope for Archivist to decide
   * with, and each fact described in place (author = the session's
   * username, an absent collection = their default). Guests are refused.
   */
  private describeCreate(client: Socket, facts: any[]): DeleteScope {
    const callerScope = this.requireDeleteScope(client, "write facts");
    const clientData = this.requireAuth(client);
    for (const fact of facts) {
      if (!fact || typeof fact !== "object") {
        throw WebSocketErrors.badRequest("Each fact must be an object");
      }
      try {
        describeFactCreate(fact, clientData);
      } catch (error) {
        if (error instanceof FactCreateRefusal) {
          throw error.reason === "unauthorized"
            ? WebSocketErrors.unauthorized(error.message)
            : WebSocketErrors.badRequest(error.message);
        }
        throw error;
      }
    }
    return callerScope;
  }

  /**
   * Who runs a method (#1454): the session's username and person UID, which
   * Archivist writes as the author of every fact the method writes. No
   * username refuses (unauthorized), never falling back to the email; a
   * payload's own author is never read.
   */
  private methodCaller(client: Socket): MethodCaller {
    try {
      return describeMethodCaller(this.requireAuth(client));
    } catch (error) {
      if (error instanceof FactCreateRefusal) {
        throw WebSocketErrors.unauthorized(error.message);
      }
      throw error;
    }
  }

  @SubscribeMessage("auth")
  async handleAuth(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const jwt = payload?.jwt;
        if (!jwt) {
          throw WebSocketErrors.badRequest("JWT is required");
        }

        this.cleanupClientState(client);

        const authResult = await this.validateJWT(jwt);
        if (!authResult) {
          throw WebSocketErrors.unauthorized("Invalid JWT");
        }

        const parsedUserId = Number(authResult.userId);
        const isGuestSession =
          authResult.user?.guest === true ||
          authResult.userId === "guest" ||
          !Number.isFinite(parsedUserId);

        // Resolve visible collections for this session
        let visibleCollections: number[] = [];
        let defaultCollectionId: number | null = null;
        let ownedCollections: number[] = [];
        let personUid: number | null = null;
        if (isGuestSession) {
          // Guest JWTs are setup-only. They should not receive general data access.
          visibleCollections = [];
          defaultCollectionId = null;
        } else {
          try {
            const scope = await this.collectionScopeService.resolveForJwt(jwt);
            visibleCollections = scope.visibleCollections;
            defaultCollectionId = scope.defaultCollectionId;
            ownedCollections = scope.ownedCollections ?? [];
            personUid = scope.personUid ?? null;
          } catch (error) {
            if (error instanceof ForbiddenException) {
              throw WebSocketErrors.forbidden(error.message);
            }
            if (error instanceof ServiceUnavailableException) {
              throw WebSocketErrors.serviceUnavailable(error.message);
            }
            this.logger.error("Failed to resolve visible collections", error);
            throw WebSocketErrors.serviceUnavailable(
              "Failed to resolve collection visibility for session",
            );
          }
        }

        // Resolve user's default environment and join Socket.IO room
        let environmentId: string | undefined;
        if (!isGuestSession) {
          try {
            const env = await this.apertureClient.getEnvironment(parsedUserId);
            environmentId = env?.id?.toString();
            if (environmentId) {
              client.join(`env:${environmentId}`);
            }
          } catch (error) {
            this.logger.warn(
              `Failed to resolve environment for user ${authResult.userId}:`,
              error,
            );
          }
        }

        const socketToken = this.generateSocketToken();
        this.socketTokens.set(socketToken, {
          userId: authResult.userId,
          createdAt: Date.now(),
          isGuest: isGuestSession,
        });

        // Retain the credential ONLY for real user sessions holding a real
        // JWT. Re-auth lands here too (viewfinder re-auths the same socket
        // after a token refresh), and since `handleAuth` rewrites the whole
        // map entry the stored token is replaced rather than left to expire —
        // which matters, because access tokens live 15 minutes.
        const forwardableJwt = this.isForwardableAccessToken(jwt)
          ? jwt
          : undefined;
        if (!isGuestSession && !forwardableJwt) {
          this.logger.warn(
            `Session for user ${authResult.userId} authenticated with a non-forwardable credential; on-behalf-of calls will be refused`,
          );
        }

        this.connectedClients.set(client.id, {
          userId: authResult.userId,
          username: isGuestSession
            ? undefined
            : authResult.user?.username || undefined,
          environmentId,
          socketToken,
          isGuest: isGuestSession,
          socket: client,
          visibleCollections,
          defaultCollectionId,
          ownedCollections,
          personUid,
          isAdmin: !isGuestSession && authResult.user?.admin === true,
          jwt: isGuestSession ? undefined : forwardableJwt,
        });

        return {
          token: socketToken,
          userId: authResult.userId,
          environmentId,
          user: authResult.user,
          clientId: client.id,
          visibleCollections,
          defaultCollectionId,
          personUid,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage("guest-auth")
  async handleGuestAuth(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        const socketToken = this.generateSocketToken();
        const guestId = "guest-user";

        // Guests see public collections only
        try {
          const publicCollections =
            await this.archivistClient.getPublicCollectionUids();
          const visibleCollections = (publicCollections || [])
            .map((uid) => Number(uid))
            .filter((uid) => Number.isFinite(uid));

          if (visibleCollections.length === 0) {
            throw WebSocketErrors.forbidden(
              "No public collections available for guest session",
            );
          }

          this.socketTokens.set(socketToken, {
            userId: guestId,
            createdAt: Date.now(),
            isGuest: true,
          });

          this.connectedClients.set(client.id, {
            userId: guestId,
            socketToken,
            isGuest: true,
            socket: client,
            visibleCollections,
            defaultCollectionId: null,
          });

          return {
            token: socketToken,
            userId: guestId,
            visibleCollections,
          };
        } catch (error) {
          this.logger.error(
            "Failed to resolve public collections for guest session",
            error,
          );
          throw WebSocketErrors.serviceUnavailable(
            "Guest session initialization failed",
          );
        }
      },
      message,
      client,
    );
  }

  @SubscribeMessage("ping")
  handlePing(@ConnectedSocket() client: Socket) {
    return super.handlePing(client);
  }

  @SubscribeMessage(PortalUserActions.SELECT_ENTITY)
  async handleSelectEntity(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = SelectEntityRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);

        await this.apertureClient.selectEntity(
          Number(clientData.userId),
          clientData.environmentId,
          payload.uid,
          USER_ORIGIN,
        );

        return { message: "Entity selected" };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.SELECT_FACT)
  async handleSelectFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = SelectFactRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);

        await this.apertureClient.selectFact(
          Number(clientData.userId),
          clientData.environmentId,
          payload.uid,
          USER_ORIGIN,
        );

        return { message: "Fact selected" };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.SELECT_NONE)
  async handleSelectNone(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);

        await this.apertureClient.selectNone(
          Number(clientData.userId),
          clientData.environmentId,
          USER_ORIGIN,
        );

        return { message: "Entity deselected" };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY)
  async handleLoadSpecializationHierarchy(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation =
          LoadSpecializationHierarchyRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        const result = await this.apertureClient.loadSpecializationHierarchy(
          payload.uid.toString(),
          clientData.userId,
          visibleCollections,
          USER_ORIGIN,
        );

        if (!result) {
          throw new Error("Failed to load specialization hierarchy");
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.LOAD_ENTITY)
  async handleLoadEntity(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = LoadEntityRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const uid = payload.uid;

        // Call Aperture service to load entity
        const result = await this.apertureClient.loadEntity(
          Number(clientData.userId),
          Number(uid),
          clientData.environmentId,
          visibleCollections,
          USER_ORIGIN,
        );

        if (!result) {
          throw new Error(
            "Failed to load entity - no response from Aperture service",
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.CLEAR_ENTITIES)
  async handleClearEntities(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = ClearEntitiesRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);

        // Call Aperture service to clear environment entities
        const result = await this.apertureClient.clearEnvironmentEntities(
          clientData.userId,
          clientData.environmentId,
          USER_ORIGIN,
        );

        if (!result) {
          throw new Error(
            "Failed to clear entities - no response from Aperture service",
          );
        }

        return {
          message: "Entities cleared",
          data: {
            ...result,
            clearedFactCount: result.factUids ? result.factUids.length : 0,
          },
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.LOAD_ALL_RELATED_FACTS)
  async handleLoadAllRelatedFacts(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        const result = await this.apertureClient.loadAllRelatedFacts(
          Number(clientData.userId),
          clientData.environmentId,
          payload.uid,
          visibleCollections,
          USER_ORIGIN,
        );
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.LOAD_FACT_INSTANCE)
  async handleLoadFactInstance(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        const result = await this.apertureClient.loadFactInstance(
          Number(clientData.userId),
          clientData.environmentId,
          Number(payload.factUid),
          visibleCollections,
          USER_ORIGIN,
        );
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.LOAD_SUBTYPES_CONE)
  async handleLoadSubtypesCone(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = LoadSubtypesConeRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const uid = payload.uid;

        // Call Aperture service to load subtypes cone
        const result = await this.apertureClient.loadSubtypesCone(
          Number(clientData.userId),
          uid,
          clientData.environmentId,
          visibleCollections,
          USER_ORIGIN,
        );

        if (!result) {
          throw new Error(
            "Failed to load subtypes cone - no response from Aperture service",
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.UNLOAD_ENTITY)
  async handleUnloadEntity(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = UnloadEntityRequestSchema.safeParse(payload);

        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const uid = payload.uid;

        // Call Aperture service to unload entity
        const result = await this.apertureClient.unloadEntity(
          Number(clientData.userId),
          uid,
          clientData.environmentId,
          USER_ORIGIN,
        );

        if (!result) {
          throw new Error(
            "Failed to unload entity - no response from Aperture service",
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.UNLOAD_SUBTYPES_CONE)
  async handleUnloadSubtypesCone(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = UnloadSubtypesConeRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const uid = payload.uid;

        // Call Aperture service to unload subtypes cone
        const result = await this.apertureClient.unloadSubtypesCone(
          Number(clientData.userId),
          uid,
          clientData.environmentId
            ? Number(clientData.environmentId)
            : undefined,
          visibleCollections,
          USER_ORIGIN,
        );

        if (!result) {
          throw new Error(
            "Failed to unload subtypes cone - no response from Aperture service",
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.DELETE_ENTITY)
  async handleDeleteEntity(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Authenticate before looking at the payload
        const deleteScope = this.requireDeleteScope(client);

        // Validate payload
        const validation = DeleteEntityRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const uid = payload.uid;

        // Archivist enforces the scope against every fact the delete removes
        const result = await this.forwardDenial(() =>
          this.archivistClient.deleteEntity(Number(uid), deleteScope),
        );

        if (!result) {
          throw new Error(
            "Failed to delete entity - no response from Archivist service",
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.DELETE_FACT)
  async handleDeleteFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Authenticate before looking at the payload
        const deleteScope = this.requireDeleteScope(client);

        // Validate payload
        const validation = DeleteFactRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const factUid = payload.uid;

        // Archivist enforces the scope against the fact's stored collection
        const result = await this.forwardDenial(() =>
          this.archivistClient.deleteFact(Number(factUid), deleteScope),
        );

        if (!result) {
          throw new Error(
            "Failed to delete fact - no response from Archivist service",
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.LOAD_ENTITIES)
  async handleLoadEntities(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = LoadEntitiesRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const uids = payload.uids;

        if (!Array.isArray(uids) || uids.length === 0) {
          throw WebSocketErrors.badRequest("uids must be a non-empty array");
        }

        // Call Aperture service to load multiple entities
        const result = await this.apertureClient.loadMultipleEntities(
          Number(clientData.userId),
          uids,
          clientData.environmentId,
          visibleCollections,
          USER_ORIGIN,
        );

        if (!result) {
          throw new Error(
            "Failed to load entities - no response from Aperture service",
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.UNLOAD_ENTITIES)
  async handleUnloadEntities(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = UnloadEntitiesRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const uids = payload.uids;

        if (!Array.isArray(uids) || uids.length === 0) {
          throw WebSocketErrors.badRequest("uids must be a non-empty array");
        }

        // Call Aperture service to unload multiple entities
        const result = await this.apertureClient.unloadMultipleEntities(
          Number(clientData.userId),
          uids.map((uid) => Number(uid)),
          clientData.environmentId,
          USER_ORIGIN,
        );
        if (!result) {
          throw new Error(
            "Failed to unload entities - no response from Aperture service",
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.GET_SPECIALIZATION_HIERARCHY)
  async handleGetSpecializationHierarchy(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation =
          GetSpecializationHierarchyRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        // Call Aperture service to get specialization hierarchy
        const result = await this.apertureClient.loadSpecializationHierarchy(
          payload.uid.toString(),
          clientData.userId,
          visibleCollections,
          USER_ORIGIN,
        );

        if (!result) {
          throw new Error("Failed to get specialization hierarchy");
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.CHAT_USER_INPUT)
  async handleChatUserInput(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);

        // NOUS answers as this user, in this user's collection scope, so it
        // needs this user's credential. Without one there is no safe way to
        // proceed: calling anyway would either answer in some other identity's
        // scope or (for a claim-less principal) silently read nothing at all.
        if (!clientData.jwt) {
          throw WebSocketErrors.forbidden(
            "Chat requires an authenticated user session",
          );
        }

        // Correlates the eventual reply back to THIS socket. Minted
        // server-side: the clientId viewfinder puts in its payloads is
        // undefined (it reads response.data.clientID, Portal returns clientId),
        // and a client-supplied id would be spoofable regardless.
        const requestId = randomUUID();
        this.nousClient.registerPendingRequest(requestId, client.id);

        // Process chat input through NOUS - this returns only receipt acknowledgment
        const result = await this.nousClient.processChatInput({
          message: payload.message,
          userId: clientData.userId,
          context: {
            environmentId: clientData.environmentId,
            timestamp: Date.now(),
          },
          auth: { jwt: clientData.jwt },
          requestId,
        });

        // Note: The actual AI response will come via event forwarding
        // from NousWebSocketClientService when the nous.chat/response event is received

        return {
          message: result.message,
          success: result.success,
          timestamp: result.timestamp,
          requestId,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.EXECUTE_QUERY)
  async handleExecuteQuery(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = ExecuteQueryRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        // Inject visible collections for tenant isolation
        const filterOptions = {
          ...payload.filterOptions,
          collections: visibleCollections,
        };

        // Forward to Archivist for query execution
        const result = await this.archivistClient.executeQuery(
          payload.query,
          visibleCollections,
          {
            page: payload.page,
            pageSize: payload.pageSize,
            filterOptions,
          },
        );

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.VALIDATE_QUERY)
  async handleValidateQuery(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = ValidateQueryRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }
        const clientData = this.requireAuth(client); // Forward to Archivist for query validation (no execution)
        const visibleCollections = (clientData.visibleCollections || [])
          .map((uid) => Number(uid))
          .filter((uid) => Number.isFinite(uid));
        const result = await this.archivistClient.validateQuery(
          payload.query,
          visibleCollections,
        );
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.EXECUTE_SEARCH)
  async handleExecuteSearch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);

        const validation = ExecuteSearchRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const visibleCollections = this.requireVisibleCollections(clientData);

        // Forward to Archivist for search execution with tenant isolation
        const result = await this.archivistClient.searchText(
          payload.searchTerm,
          visibleCollections, // tenant isolation
          undefined, // collectionUID - single-collection filter
          payload.pageSize, // limit
          payload.page || 1, // page (not offset!)
          validation.data.filter, // a kind or individuals picker (#1104)
        );

        return result;
      },
      message,
      client,
    );
  }

  /** search:hybrid for the caller, in the session's collections (#959). */
  @SubscribeMessage(PortalUserActions.HYBRID_SEARCH)
  async handleHybridSearch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);

        const validation = HybridSearchRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", ")}`,
          );
        }

        const visibleCollections = this.requireVisibleCollections(clientData);
        const { query, filter, valuesOf, collectionUID, limit, vectors } =
          validation.data;
        const input = {
          query,
          filter,
          valuesOf,
          collectionUID,
          limit,
          vectors,
        };
        assertSearchableCollection(input, visibleCollections);
        return await this.archivistClient.searchHybrid(
          input,
          visibleCollections,
        );
      },
      message,
      client,
    );
  }

  /**
   * search:resolve for the caller, in the session's collections (#1309).
   * Every field of the input is passed on: a field missing here is silently
   * dropped on WS while REST keeps it.
   */
  @SubscribeMessage(PortalUserActions.RESOLVE)
  async handleResolve(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);

        const validation = ResolveRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", ")}`,
          );
        }

        const visibleCollections = this.requireVisibleCollections(clientData);
        const { mentions } = validation.data;
        return await this.archivistClient.resolve(
          { mentions },
          visibleCollections,
        );
      },
      message,
      client,
    );
  }

  /**
   * search:suggest-supertype for the caller, in the session's collections
   * (#1427). Every field of the input is passed on: a field missing here is
   * silently dropped on WS while REST keeps it.
   */
  @SubscribeMessage(PortalUserActions.SUGGEST_SUPERTYPE)
  async handleSuggestSupertype(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);

        const validation = SuggestSupertypeRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", ")}`,
          );
        }

        const visibleCollections = this.requireVisibleCollections(clientData);
        const { concepts } = validation.data;
        return await this.archivistClient.suggestSupertype(
          { concepts },
          visibleCollections,
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.EXECUTE_UID_SEARCH)
  async handleExecuteUidSearch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const validation = ExecuteUidSearchRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        const result = await this.archivistClient.searchUid(
          payload.uid,
          visibleCollections,
        );

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.GET_COLLECTIONS)
  async handleGetCollections(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Validate payload
        const validation = GetCollectionsRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        // Forward to Archivist for collections retrieval, scoped to visible collections
        const result = await this.archivistClient.getEntityCollections(
          validation.data.includeCounts,
          visibleCollections,
        );

        // Marked from the session (#1288): which are the caller's own and
        // which is their default, so the Collections page can offer what
        // Archivist would allow
        return markCollections(result, clientData);
      },
      message,
      client,
    );
  }

  @SubscribeMessage("generateAIResponse")
  async handleGenerateAIResponse(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);

        // Generate AI response through NOUS
        const result = await this.nousClient.generateResponse(payload.prompt, {
          ...payload.context,
          userId: clientData.userId,
          environmentId: clientData.environmentId,
        });

        return {
          response: result.response,
          metadata: result.metadata,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage("clearChatHistory")
  async handleClearChatHistory(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        this.requireAuth(client);
        // TODO: Implement chat history clearing when NOUS supports it
        return { message: "Chat history cleared" };
      },
      message,
      client,
    );
  }

  // Prism setup handlers
  @SubscribeMessage("prism/startSetup")
  async handlePrismStartSetup(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        await this.requireSetupOpen();
        const result = await this.prismClient.startSetup();
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage("prism/createUser")
  async handlePrismCreateUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        await this.requireSetupOpen();
        const { username, email, password } = payload;

        if (!username || !email || !password) {
          throw new Error(
            "Missing required fields: username, email, and password are required",
          );
        }

        const result = await this.prismClient.createUser({
          username,
          email,
          password,
        });
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage("prism/getSetupStatus")
  async handlePrismGetSetupStatus(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        const result = await this.prismClient.getSetupStatus();
        return result;
      },
      message,
      client,
    );
  }

  // Contract-based Prism handlers
  @SubscribeMessage(PrismActions.GET_SETUP_STATUS)
  async handleGetSetupStatus(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        const result = await this.prismClient.getSetupStatus();
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PrismActions.START_SETUP)
  async handleStartSetup(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        await this.requireSetupOpen();
        const result = await this.prismClient.startSetup();
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PrismActions.CREATE_USER)
  async handleCreateUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        await this.requireSetupOpen();
        const { username, email, password } = payload;

        if (!username || !email || !password) {
          throw new Error(
            "Missing required fields: username, email, and password are required",
          );
        }

        const result = await this.prismClient.createUser({
          username,
          email,
          password,
        });
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PrismActions.REBUILD_CACHE)
  async handleRebuildCache(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        // A rebuild is for bootstrap and overwrites writes made during it.
        this.requireAdmin(client);
        const result = await this.prismClient.rebuildCache();
        return result;
      },
      message,
      client,
    );
  }

  // =====================================================
  // DASHBOARD STATS (#1043)
  // =====================================================

  /**
   * The dashboard's counters, checks and last sweeps. Any signed-in user may
   * ask: Archivist limits what names a collection, a thing or a user to the
   * caller description built here from the session (any scope in the
   * payload is ignored).
   */
  @SubscribeMessage(StatsActions.GET)
  async handleStatsGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.requireDeleteScope(client, "read stats");
        const parsed = StatsGetClientPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          throw WebSocketErrors.badRequest(
            "stats:get needs { checks: [{ name, maxAge }], sweeps? }",
          );
        }
        return this.archivistClient.getStats({ ...parsed.data, callerScope });
      },
      message,
      client,
    );
  }

  /** Runs a sweep: admins only, as Archivist checks again. */
  @SubscribeMessage(StatsActions.RUN_SWEEP)
  async handleStatsRunSweep(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.requireAdmin(client);
        const callerScope = this.requireDeleteScope(client, "run sweeps");
        const parsed = StatsRunSweepClientPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          throw WebSocketErrors.badRequest("stats:run-sweep needs { name }");
        }
        return this.archivistClient.runStatsSweep({
          name: parsed.data.name,
          callerScope,
        });
      },
      message,
      client,
    );
  }

  // =====================================================
  // THINGS CUT OFF FROM "ANYTHING" (#1397)
  // =====================================================

  /**
   * Lists the breaks of things cut off from "anything". Any signed-in user
   * (guests refused); Archivist names only what the session's collections
   * show, from the caller description built here.
   */
  @SubscribeMessage(ReconcileActions.LIST_CUT_OFF)
  async handleReconcileList(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.requireDeleteScope(
          client,
          "list cut-off things",
        );
        const parsed = ReconcileListClientPayloadSchema.safeParse(
          payload ?? {},
        );
        if (!parsed.success) {
          throw WebSocketErrors.badRequest(
            "reconcile:list-cut-off needs { limit? }",
          );
        }
        return this.archivistClient.listCutOff({
          ...parsed.data,
          callerScope,
        });
      },
      message,
      client,
    );
  }

  /**
   * The caller and author of an attach: the session's caller description,
   * and its username as the new fact's author (no username = refused, as
   * for any fact create, #1102). The payload's own claims are dropped.
   */
  private describeAttach(client: Socket, payload: unknown) {
    const callerScope = this.requireDeleteScope(
      client,
      "attach cut-off things",
    );
    const { username } = this.requireAuth(client);
    if (!username) {
      throw WebSocketErrors.unauthorized(
        "Your session has no username; sign in again to write facts",
      );
    }
    const parsed = ReconcileAttachClientPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw WebSocketErrors.badRequest(
        "reconcile needs { breakUid, targetUid, definition? }",
      );
    }
    return { ...parsed.data, author: username, callerScope };
  }

  @SubscribeMessage(ReconcileActions.PREVIEW_ATTACH)
  async handleReconcilePreview(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const request = this.describeAttach(client, payload);
        return this.forwardDenial(() =>
          this.archivistClient.previewAttach(request),
        );
      },
      message,
      client,
    );
  }

  /** Writes `break > 1146 > target`; a refusal is data, a denial forbidden. */
  @SubscribeMessage(ReconcileActions.ATTACH)
  async handleReconcileAttach(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const request = this.describeAttach(client, payload);
        return this.forwardDenial(() =>
          this.archivistClient.attachCutOff(request),
        );
      },
      message,
      client,
    );
  }

  // =====================================================
  // CHANGING THE LIBRARY ON PURPOSE (#1340)
  // =====================================================

  /**
   * The caller description for a library edit: admins only (guests never
   * are), as Archivist checks again. Methods can't change the library, so
   * these are the deliberate way.
   */
  private requireLibraryEditor(client: Socket): DeleteScope {
    const scope = this.requireDeleteScope(client, "edit the library");
    if (!scope.isAdmin) {
      throw WebSocketErrors.forbidden(ADMIN_REQUIRED_MESSAGE);
    }
    return scope;
  }

  /** What a library edit would change, and why it would be refused. */
  @SubscribeMessage(LibraryEditActions.PREVIEW_EDIT)
  async handleLibraryEditPreview(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.requireLibraryEditor(client);
        // The admin who asked (#1454): the author of what the edit writes
        const caller = this.methodCaller(client);
        const parsed = LibraryEditPreviewClientPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          throw WebSocketErrors.badRequest(
            "library:preview-edit needs { edit }",
          );
        }
        return this.forwardDenial(() =>
          this.archivistClient.previewLibraryEdit({
            ...parsed.data,
            callerScope,
            ...caller,
          }),
        );
      },
      message,
      client,
    );
  }

  /** Makes a previewed library edit; a refusal is data, a denial forbidden. */
  @SubscribeMessage(LibraryEditActions.COMMIT_EDIT)
  async handleLibraryEditCommit(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.requireLibraryEditor(client);
        const caller = this.methodCaller(client);
        const parsed = LibraryEditCommitClientPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          throw WebSocketErrors.badRequest(
            "library:commit-edit needs { edit, key }",
          );
        }
        return this.forwardDenial(() =>
          this.archivistClient.commitLibraryEdit({
            ...parsed.data,
            callerScope,
            ...caller,
          }),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PrismActions.GET_CACHE_STATUS)
  async handleGetCacheStatus(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        const result = await this.prismClient.getCacheStatus();
        return result;
      },
      message,
      client,
    );
  }

  // =====================================================
  // FACT OPERATIONS (for modelling interface)
  // =====================================================

  @SubscribeMessage(FactActions.CREATE)
  async handleFactCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.describeCreate(client, [payload]);

        // Forward to Archivist for unvalidated fact creation
        return this.forwardDenial(() =>
          this.archivistClient.createFact({ ...payload, callerScope }),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.SUBMIT_FACT)
  async handleFactSubmitFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.describeCreate(client, [payload]);

        // Forward to Archivist for validated fact creation
        return this.forwardDenial(() =>
          this.archivistClient.submitFact({ ...payload, callerScope }),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.SUBMIT_BATCH)
  async handleFactSubmitBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.requireAuth(client);
        const facts = Array.isArray(payload) ? payload : payload?.facts;
        if (!Array.isArray(facts) || facts.length === 0) {
          throw WebSocketErrors.badRequest("Facts array is required");
        }

        const callerScope = this.describeCreate(client, facts);

        // Forward to Archivist for validated batch fact creation
        return this.forwardDenial(() =>
          this.archivistClient.submitFactBatch({ facts, callerScope }),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.VALIDATE)
  async handleFactValidate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.requireAuth(client);
        // Forward to Archivist for fact validation
        const result = await this.archivistClient.validateFact(payload);
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTIONS_GET)
  async handleEntityCollectionsGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        // Archivist marks what this caller may write to; Portal marks their
        // default, from the session (#1102).
        const result = await this.archivistClient.getEntityCollections(
          true,
          visibleCollections,
          toDeleteScope({
            visibleCollections,
            defaultCollectionId: clientData.defaultCollectionId,
            ownedCollections: clientData.ownedCollections,
            isAdmin: clientData.isAdmin,
          }),
        );
        return markCollections(result, clientData);
      },
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTION_CREATE)
  async handleEntityCollectionCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // A collection the caller owns (#1288); only name and description
        // are taken from the payload
        const caller = this.collectionCaller(client);
        return this.forwardDenial(() =>
          this.collectionsService.create(caller, {
            name: payload?.name,
            description: payload?.description,
          }),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTION_UPDATE)
  async handleEntityCollectionUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Authenticate before looking at the payload; Archivist decides who
        // may rename what (#1072)
        const callerScope = this.requireDeleteScope(
          client,
          "update collections",
        );
        if (!payload.uid || typeof payload.uid !== "number") {
          throw new Error("Collection UID is required and must be a number");
        }

        if (
          !payload.name ||
          typeof payload.name !== "string" ||
          payload.name.trim().length === 0
        ) {
          throw new Error(
            "Collection name is required and must be a non-empty string",
          );
        }

        // Only the fields Archivist reads; never a client-supplied scope
        const { uid, name, description } = payload;
        return this.forwardDenial(() =>
          this.archivistClient.updateCollection(
            { uid, name, description },
            callerScope,
          ),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.RENAME)
  async handleEntityRename(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Authenticate before looking at the payload. The caller description
        // comes from the session, never the client; Archivist decides who may
        // rename (#1074).
        const callerScope = this.requireDeleteScope(client, "rename entities");
        const clientData = this.requireAuth(client);

        if (
          !payload.entity_uid ||
          typeof payload.entity_uid !== "number" ||
          !Number.isInteger(payload.entity_uid) ||
          payload.entity_uid <= 0
        ) {
          throw new Error(
            "entity_uid is required and must be a positive integer",
          );
        }
        if (
          !payload.new_name ||
          typeof payload.new_name !== "string" ||
          payload.new_name.trim().length === 0
        ) {
          throw new Error(
            "new_name is required and must be a non-empty string",
          );
        }

        const newName = payload.new_name.trim();
        const result = await this.forwardDenial(() =>
          this.archivistClient.renameEntity(
            payload.entity_uid,
            newName,
            callerScope,
          ),
        );

        // Only a successful rename reaches here. Fan out to every tab in the environment so non-initiating clients
        // invalidate cached names and re-render live. The client extracts the
        // event payload as `message.data`, so wrap it accordingly.
        if (clientData.environmentId) {
          this.broadcastToEnvironment(
            clientData.environmentId,
            EntityEvents.RENAMED,
            { data: { entity_uid: payload.entity_uid, new_name: newName } },
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTION_DELETE)
  async handleEntityCollectionDelete(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Authenticate before looking at the payload
        const caller = this.collectionCaller(client);

        if (!payload?.uid || typeof payload.uid !== "number") {
          throw WebSocketErrors.validation(
            "Collection UID is required and must be a number",
          );
        }

        // Archivist decides who may delete which collection (#1061, owners
        // since #1288); only the uid and the confirmation come from the
        // payload
        return this.forwardDenial(() =>
          this.collectionsService.drop(caller, payload.uid),
        );
      },
      message,
      client,
    );
  }
  /** What dropping a collection would leave dangling (#1288). */
  @SubscribeMessage(EntityActions.COLLECTION_REFERENCES)
  async handleEntityCollectionReferences(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const caller = this.collectionCaller(client);
        if (!payload?.uid || typeof payload.uid !== "number") {
          throw WebSocketErrors.validation(
            "Collection UID is required and must be a number",
          );
        }
        return this.forwardDenial(() =>
          this.collectionsService.references(caller, payload.uid),
        );
      },
      message,
      client,
    );
  }

  /** Delete a collection's facts and keep the collection (#1288). */
  @SubscribeMessage(EntityActions.COLLECTION_EMPTY)
  async handleEntityCollectionEmpty(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const caller = this.collectionCaller(client);
        if (!payload?.uid || typeof payload.uid !== "number") {
          throw WebSocketErrors.validation(
            "Collection UID is required and must be a number",
          );
        }
        // Only the uid and the confirmation come from the payload (#1314)
        return this.forwardDenial(() =>
          this.collectionsService.empty(caller, payload.uid),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(NOUSActions.CONJURE_DEFINITION)
  async handleConjureDefinition(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);

        // Definition generation reads the supertype's hierarchy. Since #988
        // that read goes through Portal rather than straight at Archivist, so
        // it needs the caller's own credential — without one the read is
        // unscoped and comes back empty rather than failing.
        if (!clientData.jwt) {
          throw WebSocketErrors.forbidden(
            "Definition generation requires an authenticated user session",
          );
        }

        // Forward to NOUS for definition generation
        const result = await this.nousClient.conjureDefinition(
          payload.supertypeUID,
          payload.newKindName,
          clientData.jwt,
          payload.newSupertype,
        );
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_DEFINITIVE)
  async handleFactGetDefinitive(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.log("[Portal] GET_DEFINITIVE request", {
          uid: payload.uid,
        });

        const result = await this.archivistClient.getDefinitiveFacts(
          payload.uid,
          visibleCollections,
        );

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_ALL_RELATED)
  async handleFactGetAllRelated(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.log("[Portal] GET_ALL_RELATED request", {
          uid: payload.uid,
        });

        const result = await this.archivistClient.getAllRelated(
          Number(payload.uid),
          visibleCollections,
        );

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_QUALIFICATIONS)
  async handleGetQualifications(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.log("[Portal] GET_QUALIFICATIONS request", {
          uid: payload.uid,
        });

        const result = await this.archivistClient.getQualifications(
          payload.uid,
          visibleCollections,
        );

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.UPDATE)
  async handleFactUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Portal describes the caller from the session and Archivist decides
        // on the fact's stored collection (#1051); guests are refused here.
        const callerScope = this.requireDeleteScope(client, "write facts");
        const clientData = this.requireAuth(client);
        if (!payload || typeof payload !== "object") {
          throw WebSocketErrors.badRequest("A fact update must be an object");
        }
        describeFactUpdate(payload);

        const result = await this.forwardDenial(() =>
          this.archivistClient.updateFact(payload, callerScope),
        );

        // Fan out the updated fact row to every tab in the environment so the
        // 3D graph + any open FactPanel re-render live (e.g. a #832 edge
        // re-expression that swaps lh/rh). The client extracts the event
        // payload as `message.data`, so wrap it accordingly.
        if (result?.updatedFact && clientData.environmentId) {
          this.broadcastToEnvironment(
            clientData.environmentId,
            FactEvents.UPDATED,
            { data: result.updatedFact },
          );
        }

        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_RELATION_NAMES)
  async handleGetRelationNames(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // Relation-kind surface forms are ontological (not collection-scoped
        // data), so this read only needs authentication (#832).
        this.requireAuth(client);

        if (
          !payload.uid ||
          typeof payload.uid !== "number" ||
          payload.uid <= 0
        ) {
          throw new Error("uid must be a positive integer");
        }

        return this.archivistClient.getRelationNames(Number(payload.uid));
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET)
  async handleFactGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const result = await this.archivistClient.getFact(
          Number(payload.uid),
          visibleCollections,
        );
        return result;
      },
      message,
      client,
    );
  }

  // =====================================================
  // EXPORT OPERATIONS (forward to Prism)
  // =====================================================

  @SubscribeMessage(PortalUserActions.START_BULK_EXPORT)
  async handleStartBulkExport(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const request = this.describeScopedExport(client, payload);
        try {
          // Forward to Prism for bulk export
          const result = await this.prismClient.startBulkExport(request);
          return result;
        } catch (error) {
          this.logger.error("Error forwarding to Prism", error.stack);
          throw error;
        }
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.GET_EXPORT_CREATORS)
  async handleGetExportCreators(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { request, visibleCollections } = this.describeExport(
          client,
          payload,
        );
        try {
          // Forward to Prism, which reads them from the caller's collections
          const result = await this.prismClient.getExportCreators({
            ...request,
            visibleCollections,
          });
          return { success: true, data: result };
        } catch (error) {
          this.logger.error("Error forwarding to Prism", error.stack);
          return {
            success: false,
            error: error.message || "Unknown error occurred",
          };
        }
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.GET_EXPORT_FACT_TYPES)
  async handleGetExportFactTypes(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { request, visibleCollections } = this.describeExport(
          client,
          payload,
        );
        try {
          // Forward to Prism, which reads them from the caller's collections
          const result = await this.prismClient.getExportFactTypes({
            ...request,
            visibleCollections,
          });
          return { success: true, data: result };
        } catch (error) {
          this.logger.error("Error forwarding to Prism", error.stack);
          return {
            success: false,
            error: error.message || "Unknown error occurred",
          };
        }
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.GET_EXPORT_PREVIEW)
  async handleGetExportPreview(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const request = this.describeScopedExport(client, payload);
        try {
          // Forward to Prism for export preview (matches other export operations)
          const result = await this.prismClient.getExportPreview(request);
          return result;
        } catch (error) {
          this.logger.error("Error getting export preview:", error);
          throw error;
        }
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.VALIDATE_GEL_QUERY)
  async handleValidateGelQuery(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        // A syntax check: it reads no facts, so it needs no collections.
        const clientData = this.requireAuth(client);
        try {
          // Forward to Prism for GEL query validation
          const result = await this.prismClient.validateGelQuery({
            ...payload,
            userId: clientData.userId,
          });
          return result;
        } catch (error) {
          this.logger.error("Error validating GEL query:", error);
          throw error;
        }
      },
      message,
      client,
    );
  }

  // =====================================================
  // NAME OPERATIONS (forward to Clarity)
  // =====================================================

  // Single name retrieval
  @SubscribeMessage(ClarityActions.NAME_GET)
  async getName(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing NAME_GET to Clarity service");

        // Validate payload
        const uid = payload?.uid;
        if (!uid || typeof uid !== "number") {
          throw new Error("Valid UID is required");
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        // Forward to Clarity service
        const clarityResponse = await this.clarityClient.getName(
          uid,
          visibleCollections,
        );

        return clarityResponse;
      },
      message,
      client,
    );
  }

  // Batch name retrieval
  @SubscribeMessage(ClarityActions.NAME_GET_BATCH)
  async getNameBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing NAME_GET_BATCH to Clarity service");

        // Validate payload
        const uids = payload?.uids;
        if (!Array.isArray(uids) || uids.length === 0) {
          throw new Error("Valid UIDs array is required");
        }

        // Validate all UIDs are numbers
        const validUIDs = uids.filter(
          (uid) => typeof uid === "number" && !isNaN(uid),
        );
        if (validUIDs.length !== uids.length) {
          throw new Error("All UIDs must be valid numbers");
        }

        this.logger.debug(
          `Portal routing batch name request for ${uids.length} UIDs`,
        );

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        // Forward to Clarity service
        const clarityResponse = await this.clarityClient.getNamesBatch(
          validUIDs,
          visibleCollections,
        );

        return clarityResponse;
      },
      message,
      client,
    );
  }

  // =====================================================
  // DEFINITION OPERATIONS (forward to Clarity)
  // =====================================================

  // Single definition retrieval
  @SubscribeMessage(ClarityActions.DEFINITION_GET)
  async getDefinition(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing DEFINITION_GET to Clarity service");

        // Validate payload
        const uid = payload?.uid;
        if (!uid || typeof uid !== "number") {
          throw new Error("Valid UID is required");
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        // Forward to Clarity service
        const clarityResponse = await this.clarityClient.getDefinition(
          uid,
          visibleCollections,
        );

        return clarityResponse;
      },
      message,
      client,
    );
  }

  // Batch definition retrieval
  @SubscribeMessage(ClarityActions.DEFINITION_GET_BATCH)
  async getDefinitionBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug(
          "Portal routing DEFINITION_GET_BATCH to Clarity service",
        );

        // Validate payload
        const uids = payload?.uids;
        if (!Array.isArray(uids) || uids.length === 0) {
          throw new Error("Valid UIDs array is required");
        }

        // Validate all UIDs are numbers
        const validUIDs = uids.filter(
          (uid) => typeof uid === "number" && !isNaN(uid),
        );
        if (validUIDs.length !== uids.length) {
          throw new Error("All UIDs must be valid numbers");
        }

        this.logger.debug(
          `Portal routing batch definition request for ${uids.length} UIDs`,
        );

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        // Forward to Clarity service
        const clarityResponse = await this.clarityClient.getDefinitionsBatch(
          validUIDs,
          visibleCollections,
        );

        return clarityResponse;
      },
      message,
      client,
    );
  }

  // =====================================================
  // MODELLING OPERATIONS (forward to Clarity2) - Phase 1
  // =====================================================

  // Preview model for real-time fact generation
  @SubscribeMessage(ClarityActions.PREVIEW_MODEL)
  async previewModel(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing PREVIEW_MODEL to Clarity service");

        // Validate payload
        const model = payload?.model;
        if (!model) {
          throw new Error("Model data is required");
        }

        // The writers name referenced entities from the caller's collections,
        // resolved from the session; anything the payload claims is ignored
        // (#1103)
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(`Portal routing preview model request`);

        // Forward to Clarity service
        const clarityResponse = await this.clarityClient.previewModel(
          model,
          visibleCollections,
        );

        this.logger.debug(`Portal received preview response from Clarity`);

        return clarityResponse;
      },
      message,
      client,
    );
  }

  // Preview, check and write one payload on Clarity2 (#1261); the same
  // caller description as POST /model/submit.
  @SubscribeMessage(ClarityActions.SUBMIT_MODEL)
  async submitModel(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const model = payload?.model;
        if (!model || typeof model !== "object" || Array.isArray(model)) {
          throw WebSocketErrors.badRequest("Model data is required");
        }
        const previewKey = payload?.previewKey;
        if (previewKey !== undefined && typeof previewKey !== "string") {
          throw WebSocketErrors.badRequest("previewKey must be a string");
        }
        const caller: Record<string, any> = {
          collection_uid: model.meta?.collection?.uid,
        };
        const callerScope = this.describeCreate(client, [caller]);
        return this.forwardDenial(() =>
          this.clarityClient.submitModel({
            model,
            previewKey,
            visibleCollections: this.requireVisibleCollections(clientData),
            callerScope,
            author: caller.author,
          }),
        );
      },
      message,
      client,
    );
  }

  // Persist pre-generated facts directly without regeneration
  @SubscribeMessage(ClarityActions.PERSIST_FACTS)
  async persistFacts(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing PERSIST_FACTS to Clarity service");

        // Validate payload
        const facts = payload?.facts;
        if (!facts || !Array.isArray(facts)) {
          throw new Error("Facts array is required");
        }

        const callerScope = this.describeCreate(client, facts);

        this.logger.debug(
          `Portal routing persist facts request for ${facts.length} facts`,
        );

        // Forward to Clarity service, which hands the scope to Archivist
        const clarityResponse = await this.forwardDenial(() =>
          this.clarityClient.persistFacts(facts, callerScope, payload?.options),
        );

        this.logger.debug(`Portal received persist response from Clarity`);

        return clarityResponse;
      },
      message,
      client,
    );
  }

  // =====================================================
  // CLASSIFICATION OPERATIONS (forward to Clarity)
  // =====================================================

  // Get classified models for Sightcone integration
  @SubscribeMessage(ClarityActions.GET_CLASSIFIED_MODELS)
  async getClassifiedModels(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug(
          "Portal routing GET_CLASSIFIED_MODELS to Clarity service",
        );

        // Validate payload
        const uid = payload?.uid;
        if (!uid || typeof uid !== "number") {
          throw new Error("Valid UID is required");
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(
          `Portal routing classified models request for kind UID: ${uid}`,
        );

        // Forward to Clarity service
        const clarityResponse = await this.clarityClient.getClassifiedModels(
          uid,
          visibleCollections,
        );

        this.logger.debug(
          `Portal received ${clarityResponse?.models?.length || 0} classified models from Clarity`,
        );

        return clarityResponse;
      },
      message,
      client,
    );
  }

  // Get location-in-time model for temporal entities
  @SubscribeMessage(ClarityActions.LOCATION_IN_TIME_GET)
  async getLocationInTimeModel(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug(
          "Portal routing LOCATION_IN_TIME_GET to Clarity service",
        );

        // Validate payload
        const uid = payload?.uid;
        if (!uid || typeof uid !== "number") {
          throw new Error("Valid UID is required");
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(
          `Portal routing location-in-time model request for individual UID: ${uid}`,
        );

        // Forward to Clarity service
        const clarityResponse = await this.clarityClient.getLocationInTimeModel(
          uid,
          visibleCollections,
        );

        this.logger.debug(
          `Portal received location-in-time model from Clarity for UID: ${uid}`,
        );
        return clarityResponse;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ClarityActions.PULL_FETCH)
  async fetchPull(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing PULL_FETCH to Clarity service");

        const rootUid = payload?.rootUid;
        const spec = payload?.spec;

        if (typeof rootUid !== "number" || Number.isNaN(rootUid)) {
          throw new Error("Valid rootUid is required");
        }

        if (!spec || typeof spec !== "object") {
          throw new Error("Spec object is required");
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        const clarityResponse = await this.clarityClient.fetchPull(
          rootUid,
          spec,
          visibleCollections,
        );

        return clarityResponse;
      },
      message,
      client,
    );
  }

  // =====================================================
  // MODELLING SESSIONS (#1157)
  // =====================================================

  /**
   * Who is asking and what they may read (#990, #1159), from the session and
   * never from the payload. Guests can't model, and a session without
   * collections can't start or go on (#991): it could read nothing.
   */
  private sessionCaller(client: Socket): SessionCaller {
    const clientData = this.requireAuth(client);
    if (clientData.isGuest) {
      throw WebSocketErrors.forbidden("Guest sessions cannot model");
    }
    return {
      actor: { userId: String(clientData.userId), kind: "user" },
      readContext: {
        visibleCollections: this.requireVisibleCollections(clientData),
      },
    };
  }

  /**
   * The session's new state, to every socket of its owner (#1161): another
   * tab, or later an agent's changes, show up without asking. Never to anyone
   * else.
   */
  private pushSessionState(userId: string, sessionId: string, viewModel: any) {
    for (const [socketId, connected] of this.connectedClients) {
      if (String(connected.userId) === userId) {
        this.server.to(socketId).emit(ClarityActions.SESSION_STATE, {
          data: { sessionId, viewModel },
        });
      }
    }
  }

  @SubscribeMessage(ClarityActions.SESSION_LIST_PROCEDURES)
  async sessionListProcedures(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        this.requireAuth(client);
        return this.clarityClient.sessionListProcedures();
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ClarityActions.SESSION_INIT)
  async sessionInit(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const caller = this.sessionCaller(client);
        const result = await this.clarityClient.sessionInit(
          payload?.procedureId,
          payload?.prefill,
          caller,
        );
        this.pushSessionState(
          caller.actor.userId,
          result.sessionId,
          result.viewModel,
        );
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ClarityActions.SESSION_EVENT)
  async sessionEvent(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const caller = this.sessionCaller(client);
        const result = await this.clarityClient.sessionEvent(
          payload?.sessionId,
          payload?.event,
          caller,
        );
        this.pushSessionState(
          caller.actor.userId,
          result.sessionId,
          result.viewModel,
        );
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ClarityActions.SESSION_GET)
  async sessionGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) =>
        this.clarityClient.sessionGet(
          payload?.sessionId,
          this.sessionCaller(client),
        ),
      message,
      client,
    );
  }

  @SubscribeMessage(ClarityActions.SESSION_LIST)
  async sessionList(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => this.clarityClient.sessionList(this.sessionCaller(client)),
      message,
      client,
    );
  }

  @SubscribeMessage(ClarityActions.SESSION_COMMIT)
  async sessionCommit(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const caller = this.sessionCaller(client);
        // The facts are Clarity2's, so describe a stand-in for the collection
        // and author they will be written with (#1102): an absent collection
        // is the caller's default, and Archivist decides where they may write.
        const target: Record<string, any> = {
          collection_uid: payload?.collectionUid,
        };
        const callerScope = this.describeCreate(client, [target]);
        const result = await this.forwardDenial(() =>
          this.clarityClient.sessionCommit({
            sessionId: payload?.sessionId,
            previewKey: payload?.previewKey,
            collectionUid: Number(target.collection_uid),
            callerScope,
            author: target.author,
            ...caller,
          }),
        );
        // The session is gone: tell the owner's other tabs.
        this.pushSessionState(caller.actor.userId, payload?.sessionId, null);
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ClarityActions.SESSION_ABORT)
  async sessionAbort(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const caller = this.sessionCaller(client);
        const result = await this.clarityClient.sessionAbort(
          payload?.sessionId,
          caller,
        );
        this.pushSessionState(caller.actor.userId, payload?.sessionId, null);
        return result;
      },
      message,
      client,
    );
  }

  /**
   * Ask the agent for proposals for the session's current step (#1170).
   * Portal reads the session as its owner (Clarity2 refuses anyone else) and
   * hands NOUS the view model with the owner's credential, so NOUS reads the
   * graph as them. It proposes only: nothing is set and nothing is written.
   * The proposals come back as SESSION_SUGGESTIONS to this socket alone.
   */
  @SubscribeMessage(ClarityActions.SESSION_SUGGEST)
  async sessionSuggest(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const caller = this.sessionCaller(client);
        const clientData = this.requireAuth(client);
        if (!clientData.jwt) {
          throw WebSocketErrors.forbidden(
            "Suggestions require an authenticated user session",
          );
        }
        const { viewModel } = await this.clarityClient.sessionGet(
          payload?.sessionId,
          caller,
        );
        const requestId = randomUUID();
        this.nousClient.registerPendingRequest(requestId, client.id);
        await this.nousClient.suggestForSession({
          requestId,
          userId: caller.actor.userId,
          sessionId: payload?.sessionId,
          viewModel: viewModel as any,
          auth: { jwt: clientData.jwt },
        });
        return { requestId };
      },
      message,
      client,
    );
  }

  // =====================================================
  // METHOD RUNTIME
  // =====================================================

  @SubscribeMessage(MethodActions.INVOKE)
  async handleMethodInvoke(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        if (clientData.isGuest) {
          throw WebSocketErrors.forbidden(
            "Guest sessions cannot invoke methods",
          );
        }
        // Who runs it (#1454): the author of the facts it writes
        const caller = this.methodCaller(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(
          `Portal routing METHOD_INVOKE to Archivist: ${payload.methodName}`,
        );
        // Archivist writes the method's facts with this caller's scope and
        // refuses a collection they may not write to (#1102).
        return this.forwardDenial(() =>
          this.archivistClient.invokeMethod(
            payload.entityUid,
            payload.methodName,
            payload.params || {},
            visibleCollections,
            clientData.defaultCollectionId,
            payload.collectionUid,
            clientData.isAdmin === true,
            ownedBesidesDefault(clientData),
            caller,
          ),
        );
      },
      message,
      client,
    );
  }

  /**
   * method:dry-run-script (#1264): dry-run a list of method calls as one
   * run, with this caller's scope. A step that fails is part of the answer
   * (`ok: false`, `failedStep`); a malformed script, a guest or a denial is
   * an error.
   */
  @SubscribeMessage(MethodActions.DRY_RUN_SCRIPT)
  async handleMethodDryRunScript(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        if (clientData.isGuest) {
          throw WebSocketErrors.forbidden(
            "Guest sessions cannot dry-run method scripts",
          );
        }
        const caller = this.methodCaller(client);
        const validation = MethodDryRunScriptInputSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", ")}`,
          );
        }
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(
          `Portal routing METHOD_DRY_RUN_SCRIPT to Archivist: ${validation.data.steps.length} steps`,
        );
        return this.forwardDenial(() =>
          this.archivistClient.dryRunMethodScript({
            steps: validation.data.steps,
            collectionUid: validation.data.collectionUid,
            visibleCollections,
            defaultCollectionId: clientData.defaultCollectionId,
            ownedCollections: ownedBesidesDefault(clientData),
            isAdmin: clientData.isAdmin === true,
            ...caller,
          }),
        );
      },
      message,
      client,
    );
  }

  /**
   * method:commit-script (#1276): commit a dry-run script with the key its
   * dry run answered, with this caller's scope. The answer's `outcome` is
   * committed, refused or uncertain; a malformed script, a guest or a denial
   * is an error.
   */
  @SubscribeMessage(MethodActions.COMMIT_SCRIPT)
  async handleMethodCommitScript(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        if (clientData.isGuest) {
          throw WebSocketErrors.forbidden(
            "Guest sessions cannot commit method scripts",
          );
        }
        const caller = this.methodCaller(client);
        const validation = MethodCommitScriptInputSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(", ")}`,
          );
        }
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(
          `Portal routing METHOD_COMMIT_SCRIPT to Archivist: ${validation.data.steps.length} steps`,
        );
        return this.forwardDenial(() =>
          this.archivistClient.commitMethodScript({
            steps: validation.data.steps,
            collectionUid: validation.data.collectionUid,
            key: validation.data.key,
            visibleCollections,
            defaultCollectionId: clientData.defaultCollectionId,
            ownedCollections: ownedBesidesDefault(clientData),
            isAdmin: clientData.isAdmin === true,
            ...caller,
          }),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.LIST)
  async handleMethodList(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug("Portal routing METHOD_LIST to Archivist");
        return this.archivistClient.listMethods(
          payload.entityUid,
          visibleCollections,
          payload.forIndividuals === true,
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.RESOLVE)
  async handleMethodResolve(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(
          `Portal routing METHOD_RESOLVE to Archivist: ${payload.methodName}`,
        );
        return this.archivistClient.resolveMethod(
          payload.entityUid,
          payload.methodName,
          visibleCollections,
        );
      },
      message,
      client,
    );
  }

  /**
   * Method authoring (#1326 admins only, #1327 checked): a preview runs every
   * check and writes nothing; a write carries the preview's key and answers
   * `outcome` written, refused or uncertain. Guests and non-admins are
   * refused here (forbidden); Archivist checks the caller description again.
   */
  private authorPayload<T>(
    schema: {
      safeParse(data: unknown):
        | { success: true; data: T }
        | {
            success: false;
            error: { issues: { path: PropertyKey[]; message: string }[] };
          };
    },
    payload: unknown,
  ): T {
    const validation = schema.safeParse(payload);
    if (validation.success === false) {
      throw WebSocketErrors.validation(
        `Invalid payload format: ${validation.error.issues.map((i) => `${i.path.map(String).join(".")} ${i.message}`).join(", ")}`,
      );
    }
    return validation.data;
  }

  @SubscribeMessage(MethodActions.PREVIEW_DEFINE)
  async handleMethodPreviewDefine(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.requireMethodAuthor(client);
        const input = this.authorPayload(MethodDefineInputSchema, payload);
        return this.forwardDenial(() =>
          this.archivistClient.previewDefineMethod(input, callerScope),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.DEFINE)
  async handleMethodDefine(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.requireMethodAuthor(client);
        const { key, ...input } = this.authorPayload(
          MethodDefineWithKeyInputSchema,
          payload,
        );
        this.logger.debug(
          `Portal routing METHOD_DEFINE to Archivist: ${input.name}`,
        );
        return this.forwardDenial(() =>
          this.archivistClient.defineMethod(input, callerScope, key),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.PREVIEW_UPDATE)
  async handleMethodPreviewUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.requireMethodAuthor(client);
        const { methodEntityUid, ...updates } = this.authorPayload(
          MethodUpdateTargetInputSchema,
          payload,
        );
        return this.forwardDenial(() =>
          this.archivistClient.previewUpdateMethod(
            methodEntityUid,
            updates,
            callerScope,
          ),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.UPDATE_DEFINITION)
  async handleMethodUpdateDefinition(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.requireMethodAuthor(client);
        const { methodEntityUid, key, ...updates } = this.authorPayload(
          MethodUpdateWithKeyInputSchema,
          payload,
        );
        this.logger.debug(
          `Portal routing METHOD_UPDATE_DEFINITION to Archivist: ${methodEntityUid}`,
        );
        return this.forwardDenial(() =>
          this.archivistClient.updateMethodDefinition(
            methodEntityUid,
            updates,
            callerScope,
            key,
          ),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.PREVIEW_REMOVE)
  async handleMethodPreviewRemove(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const deleteScope = this.requireMethodAuthor(client);
        const { methodEntityUid } = this.authorPayload(
          MethodRemoveInputSchema,
          payload,
        );
        return this.forwardDenial(() =>
          this.archivistClient.previewRemoveMethod(
            methodEntityUid,
            deleteScope,
          ),
        );
      },
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.REMOVE_DEFINITION)
  async handleMethodRemoveDefinition(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const deleteScope = this.requireMethodAuthor(client);
        const { methodEntityUid, key } = this.authorPayload(
          MethodRemoveWithKeyInputSchema,
          payload,
        );
        this.logger.debug(
          `Portal routing METHOD_REMOVE_DEFINITION to Archivist: ${methodEntityUid}`,
        );
        return this.forwardDenial(() =>
          this.archivistClient.removeMethodDefinition(
            methodEntityUid,
            deleteScope,
            key,
          ),
        );
      },
      message,
      client,
    );
  }
}
