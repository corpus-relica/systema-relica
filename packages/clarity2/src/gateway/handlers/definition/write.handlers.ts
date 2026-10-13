import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "socket.io";
import { checkModellingPayload } from "@relica/types";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { FactOrchestrationService } from "../../../orchestration/fact-orchestration.service";
import { refused } from "../../../orchestration/submit-gate";

/**
 * The caller's collections, which Portal sends from the session with every
 * preview (#1103). The writers look up entity names in them, so a preview
 * without them is refused rather than run with none.
 */
export function requirePreviewScope(
  payload: any,
  action = "PREVIEW_MODEL",
): number[] {
  const scope = payload?.visibleCollections;
  if (
    !Array.isArray(scope) ||
    scope.length === 0 ||
    !scope.every((uid) => typeof uid === "number" && Number.isFinite(uid))
  ) {
    throw new Error(
      `${action} needs the caller's visible collections from Portal`,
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

      const { problems, validation: validationResult } =
        await this.precheck(model);
      if (problems) {
        return this.createValidationErrorResponse(message.id, problems);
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
   * What refuses a model before any writer sees it: an adopted payload of
   * the wrong shape (#1106), or ModelValidator's rules. Preview answers
   * these as an error; submit as a refusal.
   */
  private async precheck(
    model: any,
  ): Promise<{ problems: string[] | null; validation?: any }> {
    const shapeErrors = payloadShapeErrors(model);
    if (shapeErrors) return { problems: shapeErrors };
    const validation = await this.modelValidator.validateModel(model);
    return {
      problems: validation.valid ? null : validation.errors,
      validation,
    };
  }

  /**
   * Handle SUBMIT_MODEL (#1261): one payload previewed, checked and written
   * here, with the caller Portal describes. A refusal, a write and an
   * uncertain write are all answered as data; an error means the request
   * itself was malformed or Archivist denied the caller.
   */
  async handleSubmitModel(client: Socket, message: any) {
    try {
      const payload = message?.payload ?? {};
      const model = payload.model;
      if (!model) {
        throw new Error("Model is required for SUBMIT_MODEL");
      }
      const visibleCollections = requirePreviewScope(payload, "SUBMIT_MODEL");
      const { callerScope, author, previewKey } = payload;
      if (!callerScope || typeof author !== "string" || !author) {
        throw new Error("SUBMIT_MODEL needs the caller Portal describes");
      }

      const { problems } = await this.precheck(model);
      const result = problems
        ? refused(problems)
        : await this.factOrchestrationService.submitModel(model, {
            visibleCollections,
            callerScope,
            author,
            previewKey: typeof previewKey === "string" ? previewKey : undefined,
          });
      return this.createSuccessResponse(message.id, result);
    } catch (error) {
      this.logger.error(
        `Error in handleSubmitModel: ${error.message}`,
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
