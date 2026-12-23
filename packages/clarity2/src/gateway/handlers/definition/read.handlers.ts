import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "socket.io";
import { isUid } from "@relica/types";
import { ModelReader } from "../../../orchestration/definition/readers/model.reader";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { DefinitionReader } from "../../../orchestration/definition/readers/definition.reader";
import { PullReader } from "../../../orchestration/definition/readers/pull.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";

/**
 * Read Handlers for Definition Order
 *
 * Handles all read operations for the definition knowledge order.
 * Uses orchestration services to retrieve models, names, and definitions.
 */
@Injectable()
export class DefinitionReadHandlers {
  private readonly logger = new Logger(DefinitionReadHandlers.name);

  constructor(
    private readonly modelReader: ModelReader,
    private readonly nameReader: NameReader,
    private readonly definitionReader: DefinitionReader,
    private readonly pullReader: PullReader,
    private readonly archivistService: ArchivistService,
  ) {}

  /**
   * Handle MODEL_GET request
   */
  async handleModelGet(client: Socket, message: any) {
    try {
      const uid = message?.payload?.uid || message?.uid;
      if (!isUid(uid)) {
        throw new Error(
          "A UID (text: digits, or # and a number) is required for MODEL_GET",
        );
      }

      const visibleCollections = message?.payload?.visibleCollections || [];
      const model = await this.modelReader.readModel(uid, visibleCollections);
      return this.createSuccessResponse(message.id, { model });
    } catch (error) {
      this.logger.error(
        `Error in handleModelGet: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle MODEL_GET_BATCH request
   */
  async handleModelGetBatch(client: Socket, message: any) {
    try {
      const uids = message?.payload?.uids || message?.uids;
      if (!Array.isArray(uids) || !uids.every(isUid)) {
        throw new Error(
          "An array of UIDs (text: digits, or # and a number) is required for MODEL_GET_BATCH",
        );
      }

      const visibleCollections = message?.payload?.visibleCollections || [];
      const models = await this.modelReader.readModelBatch(
        uids,
        visibleCollections,
      );
      return this.createSuccessResponse(message.id, { models });
    } catch (error) {
      this.logger.error(
        `Error in handleModelGetBatch: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle KIND_GET request
   * Kinds are handled by ModelReader which routes to appropriate domain
   */
  async handleKindGet(client: Socket, message: any) {
    try {
      const uid = message?.payload?.uid || message?.uid;
      if (!isUid(uid)) {
        throw new Error(
          "A UID (text: digits, or # and a number) is required for KIND_GET",
        );
      }

      // ModelReader handles kind models through its routing logic
      const visibleCollections = message?.payload?.visibleCollections || [];
      const model = await this.modelReader.readModel(uid, visibleCollections);
      return this.createSuccessResponse(message.id, { kind: model });
    } catch (error) {
      this.logger.error(
        `Error in handleKindGet: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle INDIVIDUAL_GET request
   * Individuals are handled by ModelReader which routes to appropriate domain
   */
  async handleIndividualGet(client: Socket, message: any) {
    try {
      const uid = message?.payload?.uid || message?.uid;
      if (!isUid(uid)) {
        throw new Error(
          "A UID (text: digits, or # and a number) is required for INDIVIDUAL_GET",
        );
      }

      // ModelReader handles individual models through its routing logic
      const visibleCollections = message?.payload?.visibleCollections || [];
      const model = await this.modelReader.readModel(uid, visibleCollections);
      return this.createSuccessResponse(message.id, { individual: model });
    } catch (error) {
      this.logger.error(
        `Error in handleIndividualGet: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle NAME_GET request
   */
  async handleNameGet(client: Socket, message: any) {
    try {
      const uid = message?.payload?.uid || message?.uid;
      if (!isUid(uid)) {
        throw new Error(
          "A UID (text: digits, or # and a number) is required for NAME_GET",
        );
      }

      const visibleCollections = message?.payload?.visibleCollections || [];
      const result = await this.nameReader.getName(uid, visibleCollections);
      return this.createSuccessResponse(message.id, result);
    } catch (error) {
      this.logger.error(
        `Error in handleNameGet: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle NAME_GET_BATCH request
   */
  async handleNameGetBatch(client: Socket, message: any) {
    try {
      const uids = message?.payload?.uids || message?.uids;
      if (!Array.isArray(uids) || !uids.every(isUid)) {
        throw new Error(
          "An array of UIDs (text: digits, or # and a number) is required for NAME_GET_BATCH",
        );
      }

      const visibleCollections = message?.payload?.visibleCollections || [];
      const result = await this.nameReader.getNameBatch(
        uids,
        visibleCollections,
      );
      return this.createSuccessResponse(message.id, result);
    } catch (error) {
      this.logger.error(
        `Error in handleNameGetBatch: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle DEFINITION_GET request
   */
  async handleDefinitionGet(client: Socket, message: any) {
    try {
      const uid = message?.payload?.uid || message?.uid;
      if (!isUid(uid)) {
        throw new Error(
          "A UID (text: digits, or # and a number) is required for DEFINITION_GET",
        );
      }

      const visibleCollections = message?.payload?.visibleCollections || [];
      const result = await this.definitionReader.getDefinition(
        uid,
        visibleCollections,
      );
      return this.createSuccessResponse(message.id, result);
    } catch (error) {
      this.logger.error(
        `Error in handleDefinitionGet: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle DEFINITION_GET_BATCH request
   */
  async handleDefinitionGetBatch(client: Socket, message: any) {
    try {
      const uids = message?.payload?.uids || message?.uids;
      if (!Array.isArray(uids) || !uids.every(isUid)) {
        throw new Error(
          "An array of UIDs (text: digits, or # and a number) is required for DEFINITION_GET_BATCH",
        );
      }

      const visibleCollections = message?.payload?.visibleCollections || [];
      const result = await this.definitionReader.getDefinitionBatch(
        uids,
        visibleCollections,
      );
      return this.createSuccessResponse(message.id, result);
    } catch (error) {
      this.logger.error(
        `Error in handleDefinitionGetBatch: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle GET_CLASSIFIED_MODELS request
   * Retrieves all models classified by a given classifier UID
   */
  async handleGetClassifiedModels(client: Socket, message: any) {
    try {
      const {
        uid: classificationUid,
        collectionUid,
        visibleCollections = [],
      } = message?.payload || message || {};

      if (!isUid(classificationUid)) {
        throw new Error(
          "Classification UID is required for GET_CLASSIFIED_MODELS",
        );
      }

      this.logger.debug(
        `Getting classified models for classification UID: ${classificationUid}${
          collectionUid ? ` in collection ${collectionUid}` : ""
        }`,
      );

      // Use ModelReader to get all models classified by the given UID
      const models = await this.modelReader.readClassifiedModels(
        classificationUid,
        visibleCollections,
        collectionUid,
      );

      return this.createSuccessResponse(message.id, { models });
    } catch (error) {
      this.logger.error(
        `Error in handleGetClassifiedModels: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle LOCATION_IN_TIME_GET request
   * Routes to occurrence domain via model reader (temporal primitives)
   */
  async handleLocationInTimeGet(client: Socket, message: any) {
    try {
      const uid = message?.payload?.uid || message?.uid;
      if (!isUid(uid)) {
        throw new Error(
          "A UID (text: digits, or # and a number) is required for LOCATION_IN_TIME_GET",
        );
      }

      // Temporal entities are now primitives - occurrence domain handles temporal data
      // Use ModelReader which will route to occurrence domain
      const visibleCollections = message?.payload?.visibleCollections || [];
      const model = await this.modelReader.readModel(uid, visibleCollections);
      return this.createSuccessResponse(message.id, { locationInTime: model });
    } catch (error) {
      this.logger.error(
        `Error in handleLocationInTimeGet: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle PULL_FETCH request
   */
  async handlePullFetch(client: Socket, message: any) {
    try {
      const rootUid = message?.payload?.rootUid ?? message?.rootUid;
      const spec = message?.payload?.spec ?? message?.spec;

      if (!isUid(rootUid)) {
        throw new Error(
          "Valid rootUid is required for PULL_FETCH (a UID is text: digits, or # and a number)",
        );
      }

      if (!spec || typeof spec !== "object") {
        throw new Error("Spec object is required for PULL_FETCH");
      }

      const visibleCollections = message?.payload?.visibleCollections || [];
      const result = await this.pullReader.fetchPull(
        rootUid,
        spec,
        visibleCollections,
      );
      return this.createSuccessResponse(message.id, { result });
    } catch (error) {
      this.logger.error(
        `Error in handlePullFetch: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Answers the facts an edited object would mean, writing nothing. Refuses a
   * request that doesn't say which collections the caller can see.
   */
  async handleScaffoldFacts(client: Socket, message: any) {
    try {
      const spec = message?.payload?.spec ?? message?.spec;
      const payload = message?.payload?.payload ?? message?.payload;
      const options = message?.payload?.options ?? message?.options;

      if (!spec || typeof spec !== "object") {
        throw new Error("Spec object is required for SCAFFOLD_FACTS");
      }

      if (!payload || typeof payload !== "object") {
        throw new Error("Payload object is required for SCAFFOLD_FACTS");
      }

      const visibleCollections = message?.payload?.visibleCollections;
      if (!Array.isArray(visibleCollections)) {
        throw new Error(
          "SCAFFOLD_FACTS needs the caller's visible collections from Portal",
        );
      }

      const result = await this.pullReader.scaffoldFacts(
        spec,
        payload,
        visibleCollections,
        options,
      );
      return this.createSuccessResponse(message.id, result);
    } catch (error) {
      this.logger.error(
        `Error in handleScaffoldFacts: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle PERSIST_DRAFTS request
   */
  async handlePersistDrafts(client: Socket, message: any) {
    try {
      const drafts = message?.payload?.drafts ?? message?.drafts;

      if (!drafts || !Array.isArray(drafts)) {
        throw new Error("Drafts array is required for PERSIST_DRAFTS");
      }

      if (drafts.length === 0) {
        throw new Error("Drafts array cannot be empty");
      }

      // Use the archivistService to persist the fact drafts, with Portal's
      // description of the caller (#1102)
      const callerScope = message?.payload?.callerScope ?? message?.callerScope;
      const result = await this.archivistService.persistFacts(
        drafts,
        callerScope,
      );
      return this.createSuccessResponse(message.id, result);
    } catch (error) {
      this.logger.error(
        `Error in handlePersistDrafts: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Create a success response
   */
  private createSuccessResponse(messageId: string, data: any) {
    return {
      id: messageId,
      type: "response",
      success: true,
      data,
    };
  }

  /**
   * Create an error response
   */
  private createErrorResponse(messageId: string, error: Error) {
    return {
      id: messageId,
      type: "response",
      success: false,
      // A string, as the contract's toErrorResponse sends: BaseWebSocketClient
      // does new Error(response.error), so an object arrives as "[object Object]"
      error: error.message,
    };
  }
}
