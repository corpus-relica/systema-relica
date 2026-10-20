import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BaseWebSocketClient } from "./BaseWebSocketClient";
import {
  PrismActions,
  PrismEvents,
  SetupStatusBroadcastEvent,
  PortalUserActions,
} from "@relica/websocket-contracts";

@Injectable()
export class PrismSocketClient extends BaseWebSocketClient {
  constructor(configService: ConfigService) {
    super(configService, "prism", 3005);
  }

  protected setupServiceSpecificEventHandlers(): void {
    if (!this.socket) return;

    // Forward Prism setup status broadcast events to registered handlers
    this.socket.on(
      PrismEvents.SETUP_STATUS_UPDATE,
      (broadcastEvent: SetupStatusBroadcastEvent) => {
        this.emitToHandlers(PrismEvents.SETUP_STATUS_UPDATE, broadcastEvent);
      },
    );

    // Forward Prism cache status broadcast events to registered handlers
    this.socket.on(PrismEvents.CACHE_STATUS_UPDATE, (broadcastEvent: any) => {
      this.emitToHandlers(PrismEvents.CACHE_STATUS_UPDATE, broadcastEvent);
    });
  }

  // =====================================================
  // SETUP OPERATIONS
  // =====================================================

  /**
   * Refuses at once when Prism isn't connected (#1367): the base client
   * queues a request made while disconnected, with no timeout, so Portal's
   * status request (and Viewfinder's startup spinner) hung until Prism came
   * back. Portal answers the refusal as `{success: false, error}`.
   */
  async getSetupStatus(): Promise<any> {
    if (!this.isConnected()) {
      // Never connected: start the socket's own reconnect loop, don't wait.
      if (!this.socket) this.connect().catch(() => undefined);
      throw new Error("Prism is not connected");
    }
    const payload = {};
    return this.sendRequestMessage(PrismActions.GET_SETUP_STATUS, payload);
  }

  async startSetup(): Promise<any> {
    const payload = {};
    return this.sendRequestMessage(PrismActions.START_SETUP, payload);
  }

  async createUser(userData: {
    username: string;
    email?: string;
    password: string;
    confirmPassword?: string;
  }): Promise<any> {
    return this.sendRequestMessage(PrismActions.CREATE_USER, userData);
  }

  async importData(importData: {
    dataSource: string;
    options?: any;
  }): Promise<any> {
    return this.sendRequestMessage(PrismActions.IMPORT_DATA, importData);
  }

  async resetSystem(): Promise<any> {
    const payload = {};
    return this.sendRequestMessage(PrismActions.RESET_SYSTEM, payload);
  }

  // =====================================================
  // CACHE OPERATIONS
  // =====================================================

  async rebuildCache(): Promise<any> {
    const payload = {};
    return this.sendRequestMessage(PrismActions.REBUILD_CACHE, payload);
  }

  async getCacheStatus(): Promise<any> {
    const payload = {};
    return this.sendRequestMessage(PrismActions.GET_CACHE_STATUS, payload);
  }

  // =====================================================
  // EXPORT OPERATIONS
  // =====================================================

  async startBulkExport(exportRequest: {
    userId: number | string;
    environmentId?: string;
    criteria: {
      /** The collections read; Portal sets them from the session (#1381). */
      collections?: number[];
      dateRange?: {
        start?: string;
        end?: string;
      };
      creators?: string[];
      factTypes?: number[];
    };
    options: {
      format: "csv" | "excel";
      includeMetadata: boolean;
      maxRecords: number;
      excelOptions?: {
        includeCharts: boolean;
        includeConditionalFormatting: boolean;
        includeHyperlinks: boolean;
      };
    };
  }): Promise<any> {
    return this.sendRequestMessage(
      PortalUserActions.START_BULK_EXPORT,
      exportRequest,
    );
  }

  async getExportCreators(exportRequest: {
    userId: number | string;
    environmentId?: string;
    /** The caller's collections, from Portal's session (#1381). */
    visibleCollections: number[];
  }): Promise<any> {
    return this.sendRequestMessage(
      PortalUserActions.GET_EXPORT_CREATORS,
      exportRequest,
    );
  }

  async getExportFactTypes(exportRequest: {
    userId: number | string;
    environmentId?: string;
    /** The caller's collections, from Portal's session (#1381). */
    visibleCollections: number[];
  }): Promise<any> {
    return this.sendRequestMessage(
      PortalUserActions.GET_EXPORT_FACT_TYPES,
      exportRequest,
    );
  }

  async getExportPreview(exportRequest: {
    userId: number | string;
    environmentId?: string;
    criteria: any;
  }): Promise<any> {
    return this.sendRequestMessage(
      PortalUserActions.GET_EXPORT_PREVIEW,
      exportRequest,
    );
  }

  async validateGelQuery(validationRequest: {
    userId: number | string;
    query: string;
    estimatePerformance?: boolean;
  }): Promise<any> {
    return this.sendRequestMessage(
      PortalUserActions.VALIDATE_GEL_QUERY,
      validationRequest,
    );
  }

  // Connection utilities inherited from BaseWebSocketClient
}
