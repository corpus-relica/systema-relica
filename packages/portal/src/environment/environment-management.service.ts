import { Injectable, NotFoundException } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import type { EnvironmentChangeOrigin } from "@relica/websocket-contracts";
import { ApertureWebSocketClientService } from "../shared/services/aperture-websocket-client.service";
import type { Uid } from "@relica/types";

@Injectable()
export class EnvironmentManagementService {
  private static readonly ORIGIN: EnvironmentChangeOrigin = "agent";

  constructor(
    private readonly apertureClient: ApertureWebSocketClientService,
    private readonly archivistClient: ArchivistSocketClient,
  ) {}

  async resolveEnvironmentId(userId: string): Promise<string> {
    const body = await this.apertureClient.getEnvironment(Number(userId));
    const env = body?.environment ?? body;
    const id = env?.id;

    if (id === undefined || id === null) {
      throw new NotFoundException(`No environment found for user ${userId}`);
    }
    return String(id);
  }

  private async assertVisible(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<void> {
    const result = await this.archivistClient.getDefinitiveFacts(
      uid,
      visibleCollections,
    );

    const facts = Array.isArray(result)
      ? result
      : result?.facts ?? result?.data;

    if (!Array.isArray(facts) || facts.length === 0) {
      throw new NotFoundException(
        `Entity ${uid} is not in your visible collections`,
      );
    }
  }

  private async assertFactVisible(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<void> {
    const result = await this.archivistClient.getFact(uid, visibleCollections);
    const fact = result?.fact ?? result?.data ?? result;

    if (fact?.fact_uid !== uid) {
      throw new NotFoundException(
        `Fact ${uid} is not in your visible collections`,
      );
    }
  }

  async loadEntity(
    userId: string,
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.loadEntity(
      Number(userId),
      uid,
      environmentId,
      visibleCollections,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async loadEntities(
    userId: string,
    uids: Uid[],
    visibleCollections: Uid[],
  ): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.loadMultipleEntities(
      Number(userId),
      uids,
      environmentId,
      visibleCollections,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async loadAllRelatedFacts(
    userId: string,
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.loadAllRelatedFacts(
      Number(userId),
      environmentId,
      uid,
      visibleCollections,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async loadSubtypesCone(
    userId: string,
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.loadSubtypesCone(
      Number(userId),
      uid,
      environmentId,
      visibleCollections,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async unloadEntity(userId: string, uid: Uid): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.unloadEntity(
      Number(userId),
      uid,
      environmentId,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async unloadEntities(userId: string, uids: Uid[]): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.unloadMultipleEntities(
      Number(userId),
      uids,
      environmentId,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async selectEntity(
    userId: string,
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    await this.assertVisible(uid, visibleCollections);
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.selectEntity(
      Number(userId),
      environmentId,
      uid,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async selectFact(
    userId: string,
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    await this.assertFactVisible(uid, visibleCollections);
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.selectFact(
      Number(userId),
      environmentId,
      uid,
      EnvironmentManagementService.ORIGIN,
    );
  }

  async clearEnvironment(userId: string): Promise<any> {
    const environmentId = await this.resolveEnvironmentId(userId);
    return this.apertureClient.clearEnvironmentEntities(
      userId,
      environmentId,
      EnvironmentManagementService.ORIGIN,
    );
  }
}
