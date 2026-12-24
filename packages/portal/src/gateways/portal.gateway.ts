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
  isDefinitionRefusedMessage,
  isUnavailableMessage,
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
import { isUid, type Uid } from "@relica/types";
import { uidsOf } from "../shared/uids";
import { uidRefusalMessage } from "../shared/pipes";

const USER_ORIGIN: EnvironmentChangeOrigin = "user";

interface ConnectedClient {
  userId: string;
  username?: string;
  environmentId?: string;
  socketToken?: string;
  isGuest?: boolean;
  socket: Socket;
  visibleCollections?: Uid[];
  defaultCollectionId?: Uid | null;
  ownedCollections?: Uid[];
  personUid?: Uid | null;
  isAdmin?: boolean;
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
    this.collectionsService.onOwnershipChange((userId, uid, change) =>
      this.updateOwnedCollections(userId, uid, change),
    );
    this.prismClient.setPortalGateway(this);
    this.apertureClient.setPortalGateway(this);
    this.nousClient.setPortalGateway(this);
  }

  protected onClientConnect(client: Socket): void {}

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
   * Answers whether a token can be sent on as the user's own: a session's
   * access token, never an API token.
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

  private requireVisibleCollections(clientData: ConnectedClient): Uid[] {
    const visibleCollections = uidsOf(clientData.visibleCollections);

    if (visibleCollections.length === 0) {
      throw WebSocketErrors.forbidden(
        "No visible collections resolved for this session",
      );
    }

    return visibleCollections;
  }

  /**
   * Answers the caller description of this socket's session, for Archivist to
   * decide a write or a delete with.
   * @throws unauthorized when nobody is signed in; forbidden for a guest,
   * naming the `action`, or a session with no collections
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
   * Answers the caller description of an admin, to define, update or remove a
   * method.
   * @throws forbidden for anyone else who is signed in
   */
  private requireMethodAuthor(client: Socket): DeleteScope {
    const scope = this.requireDeleteScope(client, "author methods");
    if (!scope.isAdmin) {
      throw WebSocketErrors.forbidden(ADMIN_REQUIRED_MESSAGE);
    }
    return scope;
  }

  /**
   * Answers the session of a signed-in admin.
   * @throws unauthorized when nobody is signed in, forbidden for anyone but an
   * admin
   */
  private requireAdmin(client: Socket): ConnectedClient {
    const clientData = this.requireAuth(client);
    if (clientData.isAdmin !== true) {
      throw WebSocketErrors.forbidden(ADMIN_REQUIRED_MESSAGE);
    }
    return clientData;
  }

  /**
   * Throws once setup is complete, for everyone, admins included, and when
   * Prism can't say whether it is.
   */
  private async requireSetupOpen(): Promise<void> {
    if (await this.prismClient.isSetupComplete()) {
      throw WebSocketErrors.forbidden(SETUP_COMPLETE_MESSAGE);
    }
  }

  /**
   * Answers an export request as the session's own: its user, and the
   * collections it may read. What the payload claims of either is dropped.
   */
  private describeExport(
    client: Socket,
    payload: any,
  ): { request: any; visibleCollections: Uid[] } {
    const clientData = this.requireAuth(client);
    const visibleCollections = this.requireVisibleCollections(clientData);
    const request = { ...(payload || {}), userId: clientData.userId };
    delete request.visibleCollections;
    return { request, visibleCollections };
  }

  /**
   * Answers an export request that asks only for collections the session sees:
   * the ones it names, else all of them.
   * @throws forbidden when it names one the session doesn't see
   */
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

  /**
   * Answers what the call answers. A denial is thrown as forbidden; a fact
   * naming an entity the caller can't see, or an admin's refused definition, as
   * a bad request, each with its message.
   */
  private async forwardDenial<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (error instanceof Error && isDenialMessage(error.message)) {
        throw WebSocketErrors.forbidden(error.message);
      }
      if (
        error instanceof Error &&
        (isUnavailableMessage(error.message) ||
          isDefinitionRefusedMessage(error.message))
      ) {
        throw WebSocketErrors.badRequest(error.message);
      }
      if (error instanceof CollectionCallerRefusal) {
        throw WebSocketErrors.forbidden(error.message);
      }
      throw error;
    }
  }

  /**
   * Answers this socket's session as the caller of collection work.
   * @throws unauthorized when nobody is signed in; forbidden for a guest or a
   * session with no collections
   */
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
   * Adds a collection to, or takes it from, what every open socket of its owner
   * may see and write.
   */
  private updateOwnedCollections(
    userId: string,
    collectionUid: Uid,
    change: "added" | "removed",
  ): void {
    for (const clientData of this.connectedClients.values()) {
      if (String(clientData.userId) !== String(userId)) continue;
      const without = (uids?: Uid[]) =>
        (uids ?? []).filter((uid) => uid !== collectionUid);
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
   * Answers the caller description for writing these facts, and completes each
   * fact in place from the session: its author, and its collection when it
   * names none.
   * @throws forbidden for a guest, unauthorized for a session with no username,
   * and a bad request for a fact it can't take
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
   * Answers who runs a method: the session's username and person, who become
   * the author of the facts it writes.
   * @throws unauthorized when the session has no username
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

        let visibleCollections: Uid[] = [];
        let defaultCollectionId: Uid | null = null;
        let ownedCollections: Uid[] = [];
        let personUid: Uid | null = null;
        if (isGuestSession) {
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

        try {
          const publicCollections =
            await this.archivistClient.getPublicCollectionUids();
          const visibleCollections = uidsOf(publicCollections);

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
        const validation = LoadEntityRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const uid = payload.uid;

        const result = await this.apertureClient.loadEntity(
          Number(clientData.userId),
          uid,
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
        const validation = ClearEntitiesRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);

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
          payload.factUid,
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
        const validation = LoadSubtypesConeRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const uid = payload.uid;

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
        const validation = UnloadEntityRequestSchema.safeParse(payload);

        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const uid = payload.uid;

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
        const validation = UnloadSubtypesConeRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const uid = payload.uid;

        const result = await this.apertureClient.unloadSubtypesCone(
          Number(clientData.userId),
          uid,
          clientData.environmentId,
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
        const deleteScope = this.requireDeleteScope(client);

        const validation = DeleteEntityRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const uid = payload.uid;

        const result = await this.forwardDenial(() =>
          this.archivistClient.deleteEntity(uid, deleteScope),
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
        const deleteScope = this.requireDeleteScope(client);

        const validation = DeleteFactRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const factUid = payload.uid;

        const result = await this.forwardDenial(() =>
          this.archivistClient.deleteFact(factUid, deleteScope),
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

        const result = await this.apertureClient.unloadMultipleEntities(
          Number(clientData.userId),
          uids,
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
        const validation =
          GetSpecializationHierarchyRequestSchema.safeParse(payload);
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

        if (!clientData.jwt) {
          throw WebSocketErrors.forbidden(
            "Chat requires an authenticated user session",
          );
        }

        const { receipt, requestId } = await this.nousClient.askChat(
          client.id,
          {
            message: payload.message,
            userId: clientData.userId,
            context: {
              environmentId: clientData.environmentId,
              timestamp: Date.now(),
            },
            auth: { jwt: clientData.jwt },
          },
        );

        return {
          message: receipt.message,
          success: receipt.success,
          timestamp: receipt.timestamp,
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
        const validation = ExecuteQueryRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        const filterOptions = {
          ...payload.filterOptions,
          collections: visibleCollections,
        };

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
        const validation = ValidateQueryRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }
        const clientData = this.requireAuth(client);
        const visibleCollections = uidsOf(clientData.visibleCollections);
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

        const result = await this.archivistClient.searchText(
          payload.searchTerm,
          visibleCollections,
          undefined,
          payload.pageSize,
          payload.page || 1,
          validation.data.filter,
        );

        return result;
      },
      message,
      client,
    );
  }

  /**
   * Answers the entities whose name or meaning matches a query, among those the
   * session sees. Refuses to narrow to a collection the session doesn't see.
   */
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
   * Answers which existing entity each mention means, among those the session
   * sees.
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
   * Answers which existing kinds each new concept is a kind of, among those the
   * session sees.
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
        const validation = GetCollectionsRequestSchema.safeParse(payload);
        if (!validation.success) {
          throw WebSocketErrors.validation(
            `Invalid payload format: ${validation.error.issues.map((i) => i.message).join(", ")}`,
          );
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);

        const result = await this.archivistClient.getEntityCollections(
          validation.data.includeCounts,
          visibleCollections,
        );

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

  /**
   * Clears nothing yet: answers that the chat history is cleared, while NOUS
   * still has it.
   */
  @SubscribeMessage("clearChatHistory")
  async handleClearChatHistory(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        this.requireAuth(client);
        return { message: "Chat history cleared" };
      },
      message,
      client,
    );
  }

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
        this.requireAdmin(client);
        const result = await this.prismClient.rebuildCache();
        return result;
      },
      message,
      client,
    );
  }

  /**
   * Answers the dashboard's counters, checks and last sweeps to any signed-in
   * user but a guest, naming only what the session sees.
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

  /**
   * Runs one of the dashboard's sweeps and answers what it found. Admins only.
   */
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

  /**
   * Lists what cuts entities off from "anything", to any signed-in user but a
   * guest, naming only what the session sees.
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
   * Answers a request to attach a cut-off entity as the session's own, with its
   * username as the new fact's author.
   * @throws forbidden for a guest, unauthorized for a session with no username,
   * and a bad request when a field is missing or wrong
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

  /**
   * Puts a cut-off entity under a kind. A refusal is part of the answer; a
   * denial is thrown as forbidden.
   */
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

  /**
   * Answers the caller description of an admin, to change the library.
   * @throws forbidden for anyone else who is signed in
   */
  private requireLibraryEditor(client: Socket): DeleteScope {
    const scope = this.requireDeleteScope(client, "edit the library");
    if (!scope.isAdmin) {
      throw WebSocketErrors.forbidden(ADMIN_REQUIRED_MESSAGE);
    }
    return scope;
  }

  /**
   * Answers what a library edit would change, and why it would be refused.
   * Writes nothing. Admins only.
   */
  @SubscribeMessage(LibraryEditActions.PREVIEW_EDIT)
  async handleLibraryEditPreview(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.requireLibraryEditor(client);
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

  /**
   * Makes a library edit that was previewed. A refusal is part of the answer; a
   * denial is thrown as forbidden. Admins only.
   */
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

  @SubscribeMessage(FactActions.CREATE)
  async handleFactCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const callerScope = this.describeCreate(client, [payload]);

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

        return this.forwardDenial(() =>
          this.archivistClient.submitFactBatch({ facts, callerScope }),
        );
      },
      message,
      client,
    );
  }

  /**
   * Answers whether Submit would accept one new fact from this session, and
   * writes nothing.
   */
  @SubscribeMessage(FactActions.VALIDATE)
  async handleFactValidate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        return this.archivistClient.validateFact(
          payload,
          this.requireVisibleCollections(this.requireAuth(client)),
        );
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
        const callerScope = this.requireDeleteScope(
          client,
          "update collections",
        );
        if (!isUid(payload.uid)) {
          throw new Error(uidRefusalMessage("Collection UID"));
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
        const callerScope = this.requireDeleteScope(client, "rename entities");
        const clientData = this.requireAuth(client);

        if (!isUid(payload.entity_uid)) {
          throw new Error(uidRefusalMessage("entity_uid"));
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
        const caller = this.collectionCaller(client);

        if (!isUid(payload?.uid)) {
          throw WebSocketErrors.validation(uidRefusalMessage("Collection UID"));
        }

        return this.forwardDenial(() =>
          this.collectionsService.drop(caller, payload.uid),
        );
      },
      message,
      client,
    );
  }
  /** Answers what dropping a collection would leave pointing at nothing. */
  @SubscribeMessage(EntityActions.COLLECTION_REFERENCES)
  async handleEntityCollectionReferences(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const caller = this.collectionCaller(client);
        if (!isUid(payload?.uid)) {
          throw WebSocketErrors.validation(uidRefusalMessage("Collection UID"));
        }
        return this.forwardDenial(() =>
          this.collectionsService.references(caller, payload.uid),
        );
      },
      message,
      client,
    );
  }

  /** Deletes a collection's facts and keeps the collection. */
  @SubscribeMessage(EntityActions.COLLECTION_EMPTY)
  async handleEntityCollectionEmpty(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const caller = this.collectionCaller(client);
        if (!isUid(payload?.uid)) {
          throw WebSocketErrors.validation(uidRefusalMessage("Collection UID"));
        }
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

        if (!clientData.jwt) {
          throw WebSocketErrors.forbidden(
            "Definition generation requires an authenticated user session",
          );
        }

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
          payload.uid,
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
        const callerScope = this.requireDeleteScope(client, "write facts");
        const clientData = this.requireAuth(client);
        if (!payload || typeof payload !== "object") {
          throw WebSocketErrors.badRequest("A fact update must be an object");
        }
        try {
          describeFactUpdate(payload);
        } catch (error) {
          if (error instanceof FactCreateRefusal) {
            throw WebSocketErrors.badRequest(error.message);
          }
          throw error;
        }

        const result = await this.forwardDenial(() =>
          this.archivistClient.updateFact(payload, callerScope),
        );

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
        this.requireAuth(client);

        if (!isUid(payload.uid)) {
          throw new Error(uidRefusalMessage("uid"));
        }

        return this.archivistClient.getRelationNames(payload.uid);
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
          payload.uid,
          visibleCollections,
        );
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PortalUserActions.START_BULK_EXPORT)
  async handleStartBulkExport(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const request = this.describeScopedExport(client, payload);
        try {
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
        const clientData = this.requireAuth(client);
        try {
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

  @SubscribeMessage(ClarityActions.NAME_GET)
  async getName(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing NAME_GET to Clarity service");

        const uid = payload?.uid;
        if (!isUid(uid)) {
          throw new Error(uidRefusalMessage("uid"));
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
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

  @SubscribeMessage(ClarityActions.NAME_GET_BATCH)
  async getNameBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing NAME_GET_BATCH to Clarity service");

        const uids = payload?.uids;
        if (!Array.isArray(uids) || uids.length === 0) {
          throw new Error("Valid UIDs array is required");
        }

        if (!uids.every(isUid)) {
          throw new Error(uidRefusalMessage("Every uid"));
        }

        this.logger.debug(
          `Portal routing batch name request for ${uids.length} UIDs`,
        );

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const clarityResponse = await this.clarityClient.getNamesBatch(
          uids,
          visibleCollections,
        );

        return clarityResponse;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ClarityActions.DEFINITION_GET)
  async getDefinition(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing DEFINITION_GET to Clarity service");

        const uid = payload?.uid;
        if (!isUid(uid)) {
          throw new Error(uidRefusalMessage("uid"));
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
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

        const uids = payload?.uids;
        if (!Array.isArray(uids) || uids.length === 0) {
          throw new Error("Valid UIDs array is required");
        }

        if (!uids.every(isUid)) {
          throw new Error(uidRefusalMessage("Every uid"));
        }

        this.logger.debug(
          `Portal routing batch definition request for ${uids.length} UIDs`,
        );

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        const clarityResponse = await this.clarityClient.getDefinitionsBatch(
          uids,
          visibleCollections,
        );

        return clarityResponse;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ClarityActions.PREVIEW_MODEL)
  async previewModel(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing PREVIEW_MODEL to Clarity service");

        const model = payload?.model;
        if (!model) {
          throw new Error("Model data is required");
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(`Portal routing preview model request`);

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

  @SubscribeMessage(ClarityActions.PERSIST_FACTS)
  async persistFacts(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        this.logger.debug("Portal routing PERSIST_FACTS to Clarity service");

        const facts = payload?.facts;
        if (!facts || !Array.isArray(facts)) {
          throw new Error("Facts array is required");
        }

        const callerScope = this.describeCreate(client, facts);

        this.logger.debug(
          `Portal routing persist facts request for ${facts.length} facts`,
        );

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

        const uid = payload?.uid;
        if (!isUid(uid)) {
          throw new Error(uidRefusalMessage("uid"));
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(
          `Portal routing classified models request for kind UID: ${uid}`,
        );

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

        const uid = payload?.uid;
        if (!isUid(uid)) {
          throw new Error(uidRefusalMessage("uid"));
        }

        const clientData = this.requireAuth(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(
          `Portal routing location-in-time model request for individual UID: ${uid}`,
        );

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

        if (!isUid(rootUid)) {
          throw new Error(uidRefusalMessage("rootUid"));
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

  /**
   * Answers who is modelling, and which collections they may read.
   * @throws unauthorized when nobody is signed in; forbidden for a guest or a
   * session with no collections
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
   * Sends a modelling session's new state to every open socket of its owner,
   * and to nobody else.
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
        const target: Record<string, any> = {
          collection_uid: payload?.collectionUid,
        };
        const callerScope = this.describeCreate(client, [target]);
        const result = await this.forwardDenial(() =>
          this.clarityClient.sessionCommit({
            sessionId: payload?.sessionId,
            previewKey: payload?.previewKey,
            collectionUid: target.collection_uid,
            callerScope,
            author: target.author,
            ...caller,
          }),
        );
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
   * Asks the agent for proposals for the current step of the caller's modelling
   * session. They come back to this socket alone; nothing is set or written.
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
        const { requestId } = await this.nousClient.askForSuggestions(
          client.id,
          {
            userId: caller.actor.userId,
            sessionId: payload?.sessionId,
            viewModel: viewModel as any,
            auth: { jwt: clientData.jwt },
          },
        );
        return { requestId };
      },
      message,
      client,
    );
  }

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
        const caller = this.methodCaller(client);
        const visibleCollections = this.requireVisibleCollections(clientData);
        this.logger.debug(
          `Portal routing METHOD_INVOKE to Archivist: ${payload.methodName}`,
        );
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
   * Answers what a list of method calls, run as one, would write and delete.
   * Writes nothing. A step that fails is part of the answer; a malformed
   * script, a guest or a denial is an error.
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
   * Commits a script of method calls that was dry-run, given the key its dry
   * run answered. The answer says whether it was committed, was refused, or may
   * have been written; a malformed script, a guest or a denial is an error.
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
   * Answers a method authoring request, read by its schema.
   * @throws a validation error naming each field that is wrong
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
