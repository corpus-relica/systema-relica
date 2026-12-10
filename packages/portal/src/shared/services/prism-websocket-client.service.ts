import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import type { Uid } from "@relica/types";
import { PrismSocketClient } from "@relica/websocket-clients";
import {
  PrismEvents,
  SetupStatusBroadcastEvent,
} from "@relica/websocket-contracts";

/** The refusal of a setup action once setup is complete (#1381). */
export const SETUP_COMPLETE_MESSAGE = "Setup is already complete";

@Injectable()
export class PrismWebSocketClientService implements OnModuleInit {
  private readonly logger = new Logger(PrismWebSocketClientService.name);
  private portalGateway: any; // Will be injected after initialization to avoid circular dependency

  constructor(private readonly prismClient: PrismSocketClient) {}

  async onModuleInit() {
    // Set up event forwarding from Prism to Portal
    this.prismClient.on(
      PrismEvents.SETUP_STATUS_UPDATE,
      (broadcastEvent: SetupStatusBroadcastEvent) => {
        if (!this.portalGateway) {
          this.logger.warn("PortalGateway not set, cannot forward event");
          return;
        }

        if (!this.portalGateway.server) {
          this.logger.warn(
            "PortalGateway server not initialized, cannot forward event",
          );
          return;
        }

        // Forward event directly to frontend clients
        this.portalGateway.server.emit(
          PrismEvents.SETUP_STATUS_UPDATE,
          broadcastEvent,
        );
      },
    );

    // Set up cache status event forwarding
    this.prismClient.on(
      PrismEvents.CACHE_STATUS_UPDATE,
      (broadcastEvent: any) => {
        this.logger.log(
          `🔄 Cache status event received from Prism: ${JSON.stringify(broadcastEvent)}`,
        );

        if (!this.portalGateway) {
          this.logger.warn("PortalGateway not set, cannot forward cache event");
          return;
        }

        if (!this.portalGateway.server) {
          this.logger.warn(
            "PortalGateway server not initialized, cannot forward cache event",
          );
          return;
        }

        this.logger.log(`📡 Forwarding cache status event to frontend clients`);
        // Forward cache status event directly to frontend clients
        this.portalGateway.server.emit(
          PrismEvents.CACHE_STATUS_UPDATE,
          broadcastEvent,
        );
      },
    );
  }

  setPortalGateway(gateway: any) {
    this.portalGateway = gateway;
  }

  // Delegate all methods to the shared PrismSocketClient

  /**
   * Prism's setup status, its `error` state included (#1382): that status
   * carries an `error` field, which this used to read as a failed request,
   * so the wizard saw "Prism isn't answering" and no way out. A request
   * Prism fails, or doesn't answer, is rejected by the client itself.
   */
  async getSetupStatus(): Promise<any> {
    const result = await this.prismClient.getSetupStatus();
    return result?.data || result;
  }

  /**
   * Whether Prism's setup is complete (#1381). It throws only when Prism
   * can't answer, so a check built on it refuses rather than lets through.
   */
  async isSetupComplete(): Promise<boolean> {
    return (await this.getSetupStatus())?.status === "setup_complete";
  }

  async startSetup(): Promise<any> {
    const result = await this.prismClient.startSetup();
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to start setup");
    }
    return result.data || result;
  }

  async createUser(userData: {
    username: string;
    email?: string;
    password: string;
    confirmPassword?: string;
  }): Promise<any> {
    const result = await this.prismClient.createUser(userData);
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to create user");
    }
    return result.data || result;
  }

  async resetSystem(): Promise<any> {
    const result = await this.prismClient.resetSystem();
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to reset system");
    }
    return result.data || result;
  }

  async rebuildCache(): Promise<any> {
    const result = await this.prismClient.rebuildCache();
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to rebuild cache");
    }
    return result.data || result;
  }

  async getCacheStatus(): Promise<any> {
    const result = await this.prismClient.getCacheStatus();
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to get cache status");
    }
    return result.data || result;
  }

  // =====================================================
  // EXPORT OPERATIONS
  // =====================================================

  async startBulkExport(exportRequest: {
    userId: number | string;
    environmentId?: string;
    criteria: {
      collections?: Uid[];
      dateRange?: {
        start?: string;
        end?: string;
      };
      creators?: string[];
      factTypes?: Uid[];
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
    const result = await this.prismClient.startBulkExport(exportRequest);
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to start bulk export");
    }
    return result.data || result;
  }

  async getExportCreators(exportRequest: {
    userId: number | string;
    environmentId?: string;
    visibleCollections: Uid[];
  }): Promise<any> {
    const result = await this.prismClient.getExportCreators(exportRequest);
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to get export creators");
    }
    return result.data || result;
  }

  async getExportFactTypes(exportRequest: {
    userId: number | string;
    environmentId?: string;
    visibleCollections: Uid[];
  }): Promise<any> {
    const result = await this.prismClient.getExportFactTypes(exportRequest);
    if (!result.success && result.error) {
      throw new Error(
        result.error.message || "Failed to get export fact types",
      );
    }
    return result.data || result;
  }

  async getExportPreview(exportRequest: {
    userId: number | string;
    environmentId?: string;
    criteria: any;
  }): Promise<any> {
    const result = await this.prismClient.getExportPreview(exportRequest);
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to get export preview");
    }
    return result.data || result;
  }

  async validateGelQuery(validationRequest: {
    userId: number | string;
    query: string;
    estimatePerformance?: boolean;
  }): Promise<any> {
    const result = await this.prismClient.validateGelQuery(validationRequest);
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to validate GEL query");
    }
    return result.data || result;
  }
}
