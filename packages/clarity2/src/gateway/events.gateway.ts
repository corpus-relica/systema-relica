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
import { WorkflowHandlers } from "./handlers/workflow/workflow.handlers";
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
    private readonly workflowHandlers: WorkflowHandlers,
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

  @SubscribeMessage(ClarityActions.CREATE_MODEL)
  async createModel(client: Socket, message: any) {
    return this.writeHandlers.handleCreateModel(client, message);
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

  // ==================== WORKFLOW OPERATIONS ====================

  @SubscribeMessage(ClarityActions.WORKFLOW_LIST)
  async workflowList(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowList(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_STATE)
  async workflowState(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowState(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_INIT)
  async workflowInit(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowInit(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_INCREMENT)
  async workflowIncrement(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowIncrement(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_DECREMENT)
  async workflowDecrement(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowDecrement(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_SET_VALUE)
  async workflowSetValue(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowSetValue(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_SET_KG_VALUE)
  async workflowSetKGValue(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowSetKGValue(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_VALIDATE)
  async workflowValidate(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowValidate(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_FINALIZE)
  async workflowFinalize(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowFinalize(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_POP)
  async workflowPop(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowPop(client, message);
  }

  @SubscribeMessage(ClarityActions.WORKFLOW_BRANCH)
  async workflowBranch(client: Socket, message: any) {
    return this.workflowHandlers.handleWorkflowBranch(client, message);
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
}
