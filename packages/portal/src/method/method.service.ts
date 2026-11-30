import { Injectable, Logger } from "@nestjs/common";
import {
  ArchivistSocketClient,
  type MethodCaller,
} from "@relica/websocket-clients";
import {
  DeleteScope,
  MethodAuthorPreview,
  MethodAuthorResult,
  MethodCommitScriptPayload,
  MethodDefineInput,
  MethodDryRunScriptPayload,
  MethodUpdateInput,
} from "@relica/websocket-contracts";

@Injectable()
export class MethodService {
  private readonly logger = new Logger(MethodService.name);

  constructor(private readonly archivistClient: ArchivistSocketClient) {}

  async listAllMethods() {
    try {
      this.logger.debug("Listing all method definitions");
      return await this.archivistClient.listAllMethods();
    } catch (error) {
      this.logger.error("Failed to list all method definitions:", error);
      throw error;
    }
  }

  async dryRunInvokeMethod(
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    dsl?: string,
    isAdmin = false,
    ownedCollections: number[] = [],
    // Who runs it (#1454): Archivist refuses a call without one
    caller?: MethodCaller,
  ) {
    try {
      this.logger.debug(
        `Dry-run invoking method ${methodName} on entity ${entityUid}${dsl ? " (DSL override)" : ""}`,
      );
      return await this.archivistClient.dryRunInvokeMethod(
        entityUid,
        methodName,
        params,
        visibleCollections,
        defaultCollectionId,
        collectionUid,
        dsl,
        isAdmin,
        ownedCollections,
        caller,
      );
    } catch (error) {
      this.logger.error(
        `Failed to dry-run invoke method ${methodName} on entity ${entityUid}:`,
        error,
      );
      throw error;
    }
  }

  async dryRunMethodScript(payload: MethodDryRunScriptPayload) {
    try {
      this.logger.debug(
        `Dry-running a method script of ${payload.steps.length} steps`,
      );
      return await this.archivistClient.dryRunMethodScript(payload);
    } catch (error) {
      this.logger.error("Failed to dry-run a method script:", error);
      throw error;
    }
  }

  async commitMethodScript(payload: MethodCommitScriptPayload) {
    try {
      this.logger.debug(
        `Committing a method script of ${payload.steps.length} steps`,
      );
      return await this.archivistClient.commitMethodScript(payload);
    } catch (error) {
      this.logger.error("Failed to commit a method script:", error);
      throw error;
    }
  }

  async listMethods(
    entityUid: number,
    visibleCollections: number[],
    forIndividuals = false,
  ) {
    try {
      this.logger.debug(`Listing methods for entity ${entityUid}`);
      return await this.archivistClient.listMethods(
        entityUid,
        visibleCollections,
        forIndividuals,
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
    isAdmin = false,
    ownedCollections: number[] = [],
    caller?: MethodCaller,
  ) {
    try {
      this.logger.debug(`Invoking method ${methodName} on entity ${entityUid}`);
      return await this.archivistClient.invokeMethod(
        entityUid,
        methodName,
        params,
        visibleCollections,
        defaultCollectionId,
        collectionUid,
        isAdmin,
        ownedCollections,
        caller,
      );
    } catch (error) {
      this.logger.error(
        `Failed to invoke method ${methodName} on entity ${entityUid}:`,
        error,
      );
      throw error;
    }
  }

  // Method authoring (#1326 admins only, #1327 preview, then write with the
  // preview's key). Archivist answers the writes as data (`outcome`).

  async previewDefineMethod(
    definition: MethodDefineInput,
    callerScope: DeleteScope,
  ): Promise<MethodAuthorPreview> {
    return this.archivistClient.previewDefineMethod(definition, callerScope);
  }

  async defineMethod(
    definition: MethodDefineInput,
    callerScope: DeleteScope,
    key: string,
  ): Promise<MethodAuthorResult> {
    const { name, kindUid } = definition;
    try {
      this.logger.debug(`Defining method '${name}' on kind ${kindUid}`);
      return await this.archivistClient.defineMethod(
        definition,
        callerScope,
        key,
      );
    } catch (error) {
      this.logger.error(`Failed to define method '${name}':`, error);
      throw error;
    }
  }

  async previewUpdateMethod(
    methodEntityUid: number,
    updates: MethodUpdateInput,
    callerScope: DeleteScope,
  ): Promise<MethodAuthorPreview> {
    return this.archivistClient.previewUpdateMethod(
      methodEntityUid,
      updates,
      callerScope,
    );
  }

  async updateMethodDefinition(
    methodEntityUid: number,
    updates: MethodUpdateInput,
    callerScope: DeleteScope,
    key: string,
  ): Promise<MethodAuthorResult> {
    try {
      this.logger.debug(`Updating method definition ${methodEntityUid}`);
      return await this.archivistClient.updateMethodDefinition(
        methodEntityUid,
        updates,
        callerScope,
        key,
      );
    } catch (error) {
      this.logger.error(
        `Failed to update method definition ${methodEntityUid}:`,
        error,
      );
      throw error;
    }
  }

  async previewRemoveMethod(
    methodEntityUid: number,
    deleteScope: DeleteScope,
  ): Promise<MethodAuthorPreview> {
    return this.archivistClient.previewRemoveMethod(
      methodEntityUid,
      deleteScope,
    );
  }

  async removeMethodDefinition(
    methodEntityUid: number,
    deleteScope: DeleteScope,
    key: string,
  ): Promise<MethodAuthorResult> {
    try {
      this.logger.debug(`Removing method definition ${methodEntityUid}`);
      return await this.archivistClient.removeMethodDefinition(
        methodEntityUid,
        deleteScope,
        key,
      );
    } catch (error) {
      this.logger.error(
        `Failed to remove method definition ${methodEntityUid}:`,
        error,
      );
      throw error;
    }
  }
}
