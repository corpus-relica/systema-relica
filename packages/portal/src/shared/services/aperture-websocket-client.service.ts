import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { ApertureSocketClient } from "@relica/websocket-clients";
import {
  ApertureEvents,
  PortalSystemEvents,
  type EnvironmentChangeOrigin,
} from "@relica/websocket-contracts";

@Injectable()
export class ApertureWebSocketClientService implements OnModuleInit {
  private readonly logger = new Logger(ApertureWebSocketClientService.name);
  private portalGateway: any; // Will be injected after initialization to avoid circular dependency

  constructor(private readonly apertureClient: ApertureSocketClient) {}

  async onModuleInit() {
    // Set up event forwarding from Aperture to Portal
    this.apertureClient.on(ApertureEvents.LOADED_FACTS, (payload) => {
      this.logger.debug(`Received aperture.facts/loaded event`);
      this.forwardToEnvironmentRoom(PortalSystemEvents.LOADED_FACTS, payload);
    });

    this.apertureClient.on(ApertureEvents.UNLOADED_FACTS, (payload) => {
      this.logger.debug(`Received aperture.facts/unloaded event`);
      this.forwardToEnvironmentRoom(PortalSystemEvents.UNLOADED_FACTS, payload);
    });

    // Facts the environment holds, rewritten in the graph by anyone (#1377)
    this.apertureClient.on(ApertureEvents.UPDATED_FACTS, (payload) => {
      this.logger.debug(`Received aperture.facts/updated event`);
      this.forwardToEnvironmentRoom(PortalSystemEvents.UPDATED_FACTS, payload);
    });

    this.apertureClient.on(ApertureEvents.ENTITY_SELECTED, (payload) => {
      this.logger.debug(`Received entity selected event`, payload);
      this.forwardToEnvironmentRoom(
        PortalSystemEvents.SELECTED_ENTITY,
        payload,
      );
    });

    this.apertureClient.on(ApertureEvents.ENTITY_DESELECTED, (payload) => {
      this.logger.debug(`Received entity deselected event`);
      this.forwardToEnvironmentRoom(PortalSystemEvents.SELECTED_NONE, payload);
    });

    this.apertureClient.on(ApertureEvents.FACT_SELECTED, (payload) => {
      this.logger.debug(`Received fact selected event`, payload);
      this.forwardToEnvironmentRoom(PortalSystemEvents.SELECTED_FACT, payload);
    });

    this.apertureClient.on(ApertureEvents.FACT_DESELECTED, (payload) => {
      this.logger.debug(`Received fact deselected event`);
      this.forwardToEnvironmentRoom(
        PortalSystemEvents.DESELECTED_FACT,
        payload,
      );
    });
  }

  setPortalGateway(gateway: any) {
    this.portalGateway = gateway;
  }

  private forwardToEnvironmentRoom(event: string, payload: any) {
    if (!this.portalGateway) {
      this.logger.warn("PortalGateway not set, cannot forward event");
      return;
    }
    const environmentId = payload?.environmentId;
    if (!environmentId) {
      this.logger.warn(
        `No environmentId in payload for ${event}, skipping forward`,
      );
      return;
    }
    this.portalGateway.server
      .to(`env:${environmentId}`)
      .emit(event, { payload });
  }

  // private setupBroadcastListener() {
  //   if (!this.socket || !this.portalGateway) return;

  //   // Listen for setup status broadcasts from Prism
  //   this.socket.on(PrismEvents.SETUP_STATUS_UPDATE, (broadcastEvent: SetupStatusBroadcastEvent) => {
  //     this.logger.log('📡 Received setup status broadcast from Prism, forwarding to frontend clients');

  //     // Forward the broadcast to all connected frontend clients via Portal Gateway
  //     this.portalGateway.server.emit(PrismEvents.SETUP_STATUS_UPDATE, broadcastEvent);
  //   });
  // }

  // Delegate all methods to the shared ApertureSocketClient
  async getEnvironment(userId: number, environmentId?: string): Promise<any> {
    const result = await this.apertureClient.getEnvironment(
      userId.toString(),
      environmentId,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to get environment");
    }
    return result.data || result;
  }

  async createEnvironment(environmentData: any): Promise<any> {
    const result = await this.apertureClient.createEnvironment(
      environmentData.userId,
      environmentData.name,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to create environment");
    }
    return result.data || result;
  }

  async updateEnvironment(
    environmentId: string,
    environmentData: any,
  ): Promise<any> {
    const result = await this.apertureClient.updateEnvironment(
      environmentData.userId,
      environmentId,
      environmentData,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to update environment");
    }
    return result.data || result;
  }

  // The environment-mutating wrappers below take an optional trailing `origin`
  // (#995), mirroring ApertureSocketClient. Both layers must carry it: the
  // gateway and controllers reach Aperture through THIS wrapper, never the raw
  // client, so a param added to only one of them silently never arrives.
  async selectEntity(
    userId: number,
    environmentId: string,
    uid: number,
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.selectEntity(
      userId.toString(),
      environmentId,
      uid.toString(),
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to select entity");
    }
    return result.data || result;
  }

  async selectFact(
    userId: number,
    environmentId: string,
    uid: number,
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.selectFact(
      userId.toString(),
      environmentId,
      uid.toString(),
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to select fact");
    }
    return result.data || result;
  }

  async selectNone(
    userId: number,
    environmentId: string,
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.deselectEntity(
      userId.toString(),
      environmentId,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to deselect entities");
    }
    return result.data || result;
  }

  async loadEntities(environmentId: string, filters?: any): Promise<any> {
    // For now, we'll need to pass the UIDs array and userId from the filters
    // This assumes filters contains { uids: number[], userId: number }
    if (!filters || !filters.uids || !filters.userId) {
      throw new Error(
        "loadEntities requires filters with uids array and userId",
      );
    }
    const result = await this.apertureClient.loadEntities(
      filters.userId,
      filters.uids,
      environmentId,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to load entities");
    }
    return result.data || result;
  }

  async loadSpecializationHierarchy(
    uid: string,
    userId: string,
    visibleCollections?: number[],
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.loadSpecializationHierarchy(
      Number(userId),
      Number(uid),
      undefined,
      visibleCollections,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(
        result.error.message || "Failed to load specialization hierarchy",
      );
    }
    return result.data || result;
  }

  async clearEnvironmentEntities(
    userId: string,
    environmentId?: string,
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.clearEnvironment(
      userId,
      environmentId,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(
        result.error.message || "Failed to clear environment entities",
      );
    }
    return result.data || result;
  }

  async loadAllRelatedFacts(
    userId: number,
    environmentId: string,
    uid: number,
    visibleCollections?: number[],
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.loadAllRelatedFacts(
      Number(userId),
      environmentId,
      Number(uid),
      visibleCollections,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to load related facts");
    }
    return result.data || result;
  }

  // #948: load a single fact instance into the environment by fact UID
  async loadFactInstance(
    userId: number,
    environmentId: string,
    factUid: number,
    visibleCollections?: number[],
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.loadFactInstance(
      Number(userId),
      environmentId,
      Number(factUid),
      visibleCollections,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to load fact instance");
    }
    return result.data || result;
  }

  async loadEntity(
    userId: number,
    uid: number,
    environmentId?: string,
    visibleCollections?: number[],
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.loadEntity(
      userId,
      uid,
      environmentId,
      visibleCollections,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to load entity");
    }
    return result.data || result;
  }

  async unloadEntity(
    userId: number,
    uid: number,
    environmentId?: string,
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.unloadEntity(
      userId,
      uid,
      environmentId,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to unload entity");
    }
    return result.data || result;
  }

  async loadSubtypesCone(
    userId: number,
    uid: number,
    environmentId: string,
    visibleCollections?: number[],
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.loadSubtypesCone(
      userId,
      uid,
      environmentId,
      visibleCollections,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to load subtypes cone");
    }
    return result.data || result;
  }

  async unloadSubtypesCone(
    userId: number,
    uid: number,
    environmentId?: number,
    visibleCollections?: number[],
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.unloadSubtypesCone(
      userId,
      uid,
      environmentId,
      visibleCollections,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(result.error.message || "Failed to unload subtypes cone");
    }
    return result.data || result;
  }

  async loadMultipleEntities(
    userId: number,
    uids: number[],
    environmentId?: string,
    visibleCollections?: number[],
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.loadMultipleEntities(
      userId,
      uids,
      environmentId,
      visibleCollections,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(
        result.error.message || "Failed to load multiple entities",
      );
    }
    return result.data || result;
  }

  async unloadMultipleEntities(
    userId: number,
    uids: number[],
    environmentId?: string,
    origin?: EnvironmentChangeOrigin,
  ): Promise<any> {
    const result = await this.apertureClient.unloadMultipleEntities(
      userId,
      uids,
      environmentId,
      origin,
    );
    if (!result.success && result.error) {
      throw new Error(
        result.error.message || "Failed to unload multiple entities",
      );
    }
    return result.data || result;
  }
}
