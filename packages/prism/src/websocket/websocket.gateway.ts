import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import { Injectable } from "@nestjs/common";
import { SetupService } from "../setup/setup.service";
import { CacheService } from "../cache/cache.service";
import { ExportService } from "../export/export.service";
import {
  PrismActions,
  PrismEvents,
  PortalUserActions,
} from "@relica/websocket-contracts";
import { BaseGateway } from "@relica/websocket-contracts/server";
import { isUid, type Uid } from "@relica/types";

/**
 * A list of UIDs from the payload, refused unless every entry is UID text
 * (#34): Portal sends text and refuses numbers (#32), so anything else is a
 * caller error, never converted. Absent stays absent.
 */
function uidListOf(value: unknown, field: string): Uid[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || !value.every(isUid)) {
    throw new Error(`Invalid field: ${field} must be a list of UIDs`);
  }
  return value;
}

@Injectable()
@WebSocketGateway(BaseGateway.createGatewayConfig())
export class PrismWebSocketGateway extends BaseGateway {
  @WebSocketServer()
  server: Server;

  private clients: Set<Socket> = new Set();

  constructor(
    private setupService: SetupService,
    private cacheService: CacheService,
    private exportService: ExportService,
  ) {
    super("Prism");
  }

  protected onGatewayInit(server: Server): void {
    // Wire up the circular dependency after initialization
    this.setupService.setWebSocketGateway(this);
    this.cacheService.setWebSocketGateway(this);
  }

  protected onClientConnect(client: Socket): void {
    this.clients.add(client);
    this.logger.log(`Client connected. Total clients: ${this.clients.size}`);

    // Send custom connection acknowledgment (in addition to base class)
    client.emit("message", {
      type: ":relica.connection/open",
      payload: {
        connectionId: `conn-${Date.now()}`,
        connectedAt: Date.now(),
        clientInfo: {
          ip: "unknown",
          userAgent: "unknown",
        },
      },
    });
  }

  protected onClientDisconnect(client: Socket): void {
    this.clients.delete(client);
    this.logger.log(`Client disconnected. Total clients: ${this.clients.size}`);
  }

  @SubscribeMessage(":relica.app/heartbeat")
  handleHeartbeat(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      () => ({
        receivedAt: Date.now(),
        serverTime: new Date().toISOString(),
      }),
      message,
      client,
    );
  }

  @SubscribeMessage(PrismActions.GET_SETUP_STATUS)
  handleGetSetupStatus(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      () => this.setupService.getSetupState(),
      message,
      client,
    );
  }

  @SubscribeMessage(PrismActions.START_SETUP)
  handleStartSetup(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      () => {
        this.setupService.startSetup();
        return { message: "Setup sequence started" };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PrismActions.CREATE_USER)
  handleCreateUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => {
        const { username, email, password } = payload || {};

        if (!username || !password || !email) {
          throw new Error(
            "Missing required fields: username, email, and password are required",
          );
        }

        // Submit credentials to setup service
        this.setupService.submitCredentials(username, email, password);

        return {
          message: "Admin user creation initiated",
          user: {
            username,
            role: "admin",
          },
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PrismActions.RESET_SYSTEM)
  async handleResetSystem(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        this.logger.warn("🚨 Resetting system state via WebSocket");
        // {success, message, errors?}: errors names each step that failed.
        return this.setupService.resetSystem();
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
        this.logger.log("🔄 Cache rebuild requested via WebSocket");
        if (this.cacheService.getRebuildStatus().status === "rebuilding") {
          return {
            success: false,
            message: "Cache rebuild already in progress",
            status: this.cacheService.getRebuildStatus(),
          };
        }
        // A rebuild outlasts the caller's request timeout (#1047): answer
        // at once; progress is reported by GET_CACHE_STATUS.
        void this.cacheService.rebuildAllCaches();
        return {
          success: true,
          message: "Cache rebuild started successfully",
          status: this.cacheService.getRebuildStatus(),
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(PrismActions.GET_CACHE_STATUS)
  handleGetCacheStatus(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      () => this.cacheService.getRebuildStatus(),
      message,
      client,
    );
  }

  // Public broadcast method for services to use
  broadcastSetupStatus(status: any): void {
    const event = {
      type: PrismEvents.SETUP_STATUS_UPDATE,
      data: status,
    };
    this.server.emit(PrismEvents.SETUP_STATUS_UPDATE, event);
  }

  broadcastCacheUpdate(status: any): void {
    const event = {
      type: PrismEvents.CACHE_STATUS_UPDATE,
      data: status,
    };
    this.server.emit(PrismEvents.CACHE_STATUS_UPDATE, event);
  }

  @SubscribeMessage(PortalUserActions.START_BULK_EXPORT)
  async handleStartBulkExport(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, criteria, options } = payload || {};
        console.log("START BULK EXPORT payload:", payload);

        if (!userId) {
          throw new Error("Missing required field: userId");
        }

        if (!criteria || !options) {
          throw new Error("Missing required fields: criteria and options");
        }

        // Validate format
        if (options.format !== "csv" && options.format !== "excel") {
          throw new Error("Only CSV and Excel formats are supported");
        }

        // Create export criteria
        const exportCriteria = {
          userId,
          environmentId,
          customGelQuery: criteria.customGelQuery,
          collections:
            uidListOf(criteria.collections, "criteria.collections") ?? [],
          dateRange: criteria.dateRange,
          creators: criteria.creators,
          factTypes: uidListOf(criteria.factTypes, "criteria.factTypes"),
          format: options.format,
          includeMetadata: options.includeMetadata ?? true,
          maxRecords: Math.min(options.maxRecords || 10000, 10000), // Enforce 10K limit
        };

        this.logger.log(`Starting bulk export for user ${userId}`, {
          collections:
            exportCriteria.collections.length > 0
              ? exportCriteria.collections.join(",")
              : "all",
          dateRange: exportCriteria.dateRange
            ? `${exportCriteria.dateRange.start || "any"} to ${exportCriteria.dateRange.end || "any"}`
            : "none",
          creators:
            exportCriteria.creators?.length > 0
              ? exportCriteria.creators.join(",")
              : "all",
          factTypes:
            exportCriteria.factTypes?.length > 0
              ? exportCriteria.factTypes.join(",")
              : "all",
        });

        const result = await this.exportService.startBulkExport(exportCriteria);

        return {
          message: result.message || "Export completed successfully",
          recordCount: result.recordCount,
          csvData: result.csvData,
          excelData: result.excelData,
          filename: result.filename,
          contentType: result.contentType,
        };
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
        const { userId, visibleCollections } = payload || {};

        if (!userId) {
          throw new Error("Missing required field: userId");
        }

        // Portal sends the caller's collections from the session (#1381).
        if (!Array.isArray(visibleCollections)) {
          throw new Error("Missing required field: visibleCollections");
        }
        uidListOf(visibleCollections, "visibleCollections");

        this.logger.log(`Getting export creators for user ${userId}`);

        const result =
          await this.exportService.getAvailableCreators(visibleCollections);

        return {
          success: true,
          data: result,
        };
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
        const { userId, visibleCollections } = payload || {};

        if (!userId) {
          throw new Error("Missing required field: userId");
        }

        // Portal sends the caller's collections from the session (#1381).
        if (!Array.isArray(visibleCollections)) {
          throw new Error("Missing required field: visibleCollections");
        }
        uidListOf(visibleCollections, "visibleCollections");

        this.logger.log(`Getting export fact types for user ${userId}`);

        const result =
          await this.exportService.getAvailableFactTypes(visibleCollections);

        return {
          success: true,
          data: result,
        };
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
        const { userId, criteria } = payload || {};

        if (!userId) {
          throw new Error("Missing required field: userId");
        }

        this.logger.log(`Getting export preview for user ${userId}`, {
          criteria,
        });

        if (criteria) {
          uidListOf(criteria.collections, "criteria.collections");
          uidListOf(criteria.factTypes, "criteria.factTypes");
        }
        const preview = await this.exportService.getExportPreview(
          criteria || {},
        );

        return {
          recordCount: preview.recordCount,
          message: preview.message,
        };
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
        const { userId, query, estimatePerformance } = payload || {};

        if (!userId) {
          throw new Error("Missing required field: userId");
        }

        if (!query || typeof query !== "string") {
          throw new Error("Missing or invalid required field: query");
        }

        this.logger.log(`Validating GEL query for user ${userId}`, {
          queryLength: query.length,
          estimatePerformance,
        });

        const validation = await this.exportService.validateGelQuery(query);

        return validation;
      },
      message,
      client,
    );
  }

  @SubscribeMessage("health")
  handleHealth(@ConnectedSocket() client: Socket) {
    return super.handleHealthCheck(client);
  }

  @SubscribeMessage("ping")
  handlePing(@ConnectedSocket() client: Socket) {
    return super.handlePing(client);
  }
}
