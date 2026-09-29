import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "socket.io";
import { checkModellingPayload } from "@relica/types";
import { FactWriter } from "../../../orchestration/definition/writers/fact.writer";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { FactOrchestrationService } from "../../../orchestration/fact-orchestration.service";

/**
 * The caller's collections, which Portal sends from the session with every
 * preview (#1103). The writers look up entity names in them, so a preview
 * without them is refused rather than run with none.
 */
export function requirePreviewScope(payload: any): number[] {
  const scope = payload?.visibleCollections;
  if (
    !Array.isArray(scope) ||
    scope.length === 0 ||
    !scope.every((uid) => typeof uid === "number" && Number.isFinite(uid))
  ) {
    throw new Error(
      "PREVIEW_MODEL needs the caller's visible collections from Portal",
    );
  }
  return scope;
}

/**
 * A model whose `modelType` names an adopted form payload must have that
 * payload's shape (#1106): the writers read it as typed. Returns one line
 * per problem, or null when the shape is right or the tag names no schema.
 * Shape only: what a form must fill in is ModelValidator's business.
 */
export function payloadShapeErrors(model: unknown): string[] | null {
  const check = checkModellingPayload(model);
  if (check.status !== "invalid") return null;
  const { modelType } = model as { modelType: string };
  return [
    `The model doesn't match the ${modelType} payload:`,
    ...check.problems,
  ];
}

/**
 * Write Handlers for Definition Order
 *
 * Handles all write operations for the definition knowledge order.
 * Uses orchestration services to validate and write models.
 */
@Injectable()
export class DefinitionWriteHandlers {
  private readonly logger = new Logger(DefinitionWriteHandlers.name);

  constructor(
    private readonly factWriter: FactWriter,
    private readonly modelValidator: ModelValidator,
    private readonly factOrchestrationService: FactOrchestrationService,
  ) {}

  /**
   * Handle PREVIEW_MODEL request
   * Validates and previews a model without persisting it
   */
  async handlePreviewModel(client: Socket, message: any) {
    try {
      const model = message?.payload?.model || message?.model;
      if (!model) {
        throw new Error("Model is required for PREVIEW_MODEL");
      }
      const visibleCollections = requirePreviewScope(message?.payload);

      const shapeErrors = payloadShapeErrors(model);
      if (shapeErrors) {
        return this.createValidationErrorResponse(message.id, shapeErrors);
      }

      // Validate the model
      const validationResult = await this.modelValidator.validateModel(model);
      if (!validationResult.valid) {
        return this.createValidationErrorResponse(
          message.id,
          validationResult.errors,
        );
      }

      // Generate facts preview using orchestration service
      const preview = await this.factOrchestrationService.previewModel(
        model,
        visibleCollections,
      );

      console.log("PREVIEW MODEL:");
      console.table(preview.facts, [
        "lh_object_uid",
        "lh_object_name",
        "rel_type_uid",
        "rel_type_name",
        "rh_object_uid",
        "rh_object_name",
        "partial_definition",
        "full_definition",
      ]);

      const ret = this.createSuccessResponse(message.id, {
        preview,
        validation: validationResult,
      });

      return ret;
    } catch (error) {
      this.logger.error(
        `Error in handlePreviewModel: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle CREATE_MODEL request
   * Validates and persists a model
   */
  async handleCreateModel(client: Socket, message: any) {
    try {
      // Log deprecation warning
      this.logger.warn(
        "CREATE_MODEL action is deprecated. Use PERSIST_FACTS instead for direct fact persistence without regeneration.",
      );

      const model = message?.payload?.model || message?.model;
      if (!model) {
        throw new Error("Model is required for CREATE_MODEL");
      }

      const shapeErrors = payloadShapeErrors(model);
      if (shapeErrors) {
        return this.createValidationErrorResponse(message.id, shapeErrors);
      }

      // Validate the model
      const validationResult = await this.modelValidator.validateModel(model);
      if (!validationResult.valid) {
        return this.createValidationErrorResponse(
          message.id,
          validationResult.errors,
        );
      }

      // Create the model using orchestration service
      const result = await this.factOrchestrationService.createModel(model);

      // Emit success event to all connected clients
      if (result.modelId) {
        client.broadcast.emit("model:created", {
          uid: result.modelId,
          modelType: result.modelType,
          factIds: result.factIds,
          collection: result.collection,
        });
      }

      return this.createSuccessResponse(message.id, {
        uid: result.modelId,
        modelType: result.modelType,
        factIds: result.factIds,
        collection: result.collection,
        validation: validationResult,
      });
    } catch (error) {
      this.logger.error(
        `Error in handleCreateModel: ${error.message}`,
        error.stack,
      );
      return this.createErrorResponse(message.id, error);
    }
  }

  /**
   * Handle PERSIST_FACTS request - directly persist pre-generated facts
   * @param client Socket client
   * @param message Message containing facts array to persist
   */
  async handlePersistFacts(client: Socket, message: any) {
    try {
      const facts = message?.payload?.facts || message?.facts;
      const options = message?.payload?.options || message?.options || {};
      // Portal's description of the caller, handed on to Archivist (#1102)
      const callerScope = message?.payload?.callerScope ?? message?.callerScope;

      if (!facts || !Array.isArray(facts) || facts.length === 0) {
        throw new Error("Facts array is required for PERSIST_FACTS");
      }

      // Validate fact structure (basic validation)
      for (const fact of facts) {
        if (!fact.lh_object_uid || !fact.rel_type_uid || !fact.rh_object_uid) {
          throw new Error("Invalid fact structure: missing required UIDs");
        }
      }

      // Persist facts using orchestration service
      const result = await this.factOrchestrationService.persistFacts(
        facts,
        options,
        callerScope,
      );

      // Emit success event to all connected clients
      if (result.factIds && result.factIds.length > 0) {
        client.broadcast.emit("facts:persisted", {
          factIds: result.factIds,
          collection: result.collection,
          count: result.factIds.length,
        });
      }

      return this.createSuccessResponse(message.id, {
        facts: result.facts,
        factIds: result.factIds,
        collection: result.collection,
      });
    } catch (error) {
      this.logger.error(
        `Error in handlePersistFacts: ${error.message}`,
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

  /**
   * Create a validation error response
   */
  private createValidationErrorResponse(messageId: string, errors: string[]) {
    return {
      id: messageId,
      type: "response",
      success: false,
      error: ["Validation failed:", ...errors].join("\n"),
    };
  }
}
