import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";

@Injectable()
export class MethodService {
  private readonly logger = new Logger(MethodService.name);

  constructor(private readonly archivistClient: ArchivistSocketClient) {}

  async listMethods(entityUid: number, visibleCollections: number[]) {
    try {
      this.logger.debug(`Listing methods for entity ${entityUid}`);
      return await this.archivistClient.listMethods(
        entityUid,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(
        `Failed to list methods for entity ${entityUid}:`,
        error,
      );
      throw error;
    }
  }

  async invokeMethod(
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
  ) {
    try {
      this.logger.debug(
        `Invoking method ${methodName} on entity ${entityUid}`,
      );
      return await this.archivistClient.invokeMethod(
        entityUid,
        methodName,
        params,
        visibleCollections,
        defaultCollectionId,
        collectionUid,
      );
    } catch (error) {
      this.logger.error(
        `Failed to invoke method ${methodName} on entity ${entityUid}:`,
        error,
      );
      throw error;
    }
  }
}
