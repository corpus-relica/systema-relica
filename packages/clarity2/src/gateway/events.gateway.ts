import {
  OnGatewayInit,
  OnGatewayDisconnect,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import { Logger } from "@nestjs/common";
import { ClarityActions } from "@relica/websocket-contracts";

// Handler imports
import { DefinitionReadHandlers } from "./handlers/definition/read.handlers";
import { DefinitionWriteHandlers } from "./handlers/definition/write.handlers";
import { UtilityHandlers } from "./handlers/utility.handlers";
import { SessionHandlers } from "./handlers/session/session.handlers";

/**
 * Main WebSocket Gateway for Clarity2
 *
 * Delegates all operations to specialized handlers organized by:
 * - Operation type (read/write)
 * - Knowledge order (definition/knowledge/requirements)
 * - Utility operations
 */
@WebSocketGateway({ cors: true })
export class EventsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() server: Server;
  private readonly logger = new Logger(EventsGateway.name);

  constructor(
    private readonly readHandlers: DefinitionReadHandlers,
    private readonly writeHandlers: DefinitionWriteHandlers,
    private readonly utilityHandlers: UtilityHandlers,
    private readonly sessionHandlers: SessionHandlers,
  ) {}

  afterInit(server: Server) {
    this.logger.log("WebSocket Gateway initialized");
  }

  handleConnection(client: Socket) {
    this.logger.log(`Client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  // ==================== READ OPERATIONS ====================

  @SubscribeMessage(ClarityActions.MODEL_GET)
  async getModel(client: Socket, message: any) {
    return this.readHandlers.handleModelGet(client, message);
  }

  @SubscribeMessage(ClarityActions.MODEL_GET_BATCH)
  async getModelBatch(client: Socket, message: any) {
    return this.readHandlers.handleModelGetBatch(client, message);
  }

  @SubscribeMessage(ClarityActions.KIND_GET)
  async getKind(client: Socket, message: any) {
    return this.readHandlers.handleKindGet(client, message);
  }

  @SubscribeMessage(ClarityActions.INDIVIDUAL_GET)
  async getIndividual(client: Socket, message: any) {
    return this.readHandlers.handleIndividualGet(client, message);
  }

  @SubscribeMessage(ClarityActions.NAME_GET)
  async getName(client: Socket, message: any) {
    return this.readHandlers.handleNameGet(client, message);
  }

  @SubscribeMessage(ClarityActions.NAME_GET_BATCH)
  async getNameBatch(client: Socket, message: any) {
    return this.readHandlers.handleNameGetBatch(client, message);
  }

  @SubscribeMessage(ClarityActions.DEFINITION_GET)
  async getDefinition(client: Socket, message: any) {
    return this.readHandlers.handleDefinitionGet(client, message);
  }

  @SubscribeMessage(ClarityActions.DEFINITION_GET_BATCH)
  async getDefinitionBatch(client: Socket, message: any) {
    return this.readHandlers.handleDefinitionGetBatch(client, message);
  }

  @SubscribeMessage(ClarityActions.GET_CLASSIFIED_MODELS)
  async getClassifiedModels(client: Socket, message: any) {
    return this.readHandlers.handleGetClassifiedModels(client, message);
  }

  @SubscribeMessage(ClarityActions.LOCATION_IN_TIME_GET)
  async getLocationInTimeModel(client: Socket, message: any) {
    return this.readHandlers.handleLocationInTimeGet(client, message);
  }

  @SubscribeMessage(ClarityActions.PULL_FETCH)
  async fetchPull(client: Socket, message: any) {
    return this.readHandlers.handlePullFetch(client, message);
  }

  @SubscribeMessage(ClarityActions.SCAFFOLD_FACTS)
  async scaffoldFacts(client: Socket, message: any) {
    return this.readHandlers.handleScaffoldFacts(client, message);
  }

  @SubscribeMessage(ClarityActions.PERSIST_DRAFTS)
  async persistDrafts(client: Socket, message: any) {
    return this.readHandlers.handlePersistDrafts(client, message);
  }

  // ==================== WRITE OPERATIONS ====================

  @SubscribeMessage(ClarityActions.PREVIEW_MODEL)
  async previewModel(client: Socket, message: any) {
    return this.writeHandlers.handlePreviewModel(client, message);
  }

  // One payload previewed, checked and written here (#1261)
  @SubscribeMessage(ClarityActions.SUBMIT_MODEL)
  async submitModel(client: Socket, message: any) {
    return this.writeHandlers.handleSubmitModel(client, message);
  }

  @SubscribeMessage(ClarityActions.PERSIST_FACTS)
  async persistFacts(client: Socket, message: any) {
    return this.writeHandlers.handlePersistFacts(client, message);
  }

  // ==================== UTILITY OPERATIONS ====================

  @SubscribeMessage("health:check")
  async healthCheck(client: Socket, message: any) {
    return this.utilityHandlers.handleHealthCheck(client, message);
  }

  @SubscribeMessage("ping")
  async ping(client: Socket, message: any) {
    return this.utilityHandlers.handlePing(client, message);
  }

  @SubscribeMessage("version")
  async version(client: Socket, message: any) {
    return this.utilityHandlers.handleVersion(client, message);
  }

  @SubscribeMessage("metrics")
  async metrics(client: Socket, message: any) {
    return this.utilityHandlers.handleMetrics(client, message);
  }

  // ==================== SESSION OPERATIONS (SCION.core) ====================

  @SubscribeMessage(ClarityActions.SESSION_INIT)
  async sessionInit(client: Socket, message: any) {
    return this.sessionHandlers.handleSessionInit(client, message);
  }

  @SubscribeMessage(ClarityActions.SESSION_EVENT)
  async sessionEvent(client: Socket, message: any) {
    return this.sessionHandlers.handleSessionEvent(client, message);
  }

  @SubscribeMessage(ClarityActions.SESSION_COMMIT)
  async sessionCommit(client: Socket, message: any) {
    return this.sessionHandlers.handleSessionCommit(client, message);
  }

  @SubscribeMessage(ClarityActions.SESSION_ABORT)
  async sessionAbort(client: Socket, message: any) {
    return this.sessionHandlers.handleSessionAbort(client, message);
  }

  @SubscribeMessage(ClarityActions.SESSION_GET)
  async sessionGet(client: Socket, message: any) {
    return this.sessionHandlers.handleSessionGet(client, message);
  }

  @SubscribeMessage(ClarityActions.SESSION_LIST)
  async sessionList(client: Socket, message: any) {
    return this.sessionHandlers.handleSessionList(client, message);
  }

  @SubscribeMessage(ClarityActions.SESSION_LIST_PROCEDURES)
  async sessionListProcedures(client: Socket, message: any) {
    return this.sessionHandlers.handleSessionListProcedures(client, message);
  }
}
