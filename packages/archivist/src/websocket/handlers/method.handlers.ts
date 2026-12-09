import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "socket.io";
import {
  ADMIN_REQUIRED_MESSAGE,
  type DeleteScope,
  DefineMethodRequestSchema,
  MethodCommitScriptPayloadSchema,
  MethodDryRunScriptPayloadSchema,
  PreviewDefineMethodRequestSchema,
  PreviewRemoveMethodRequestSchema,
  PreviewUpdateMethodRequestSchema,
  RemoveMethodDefinitionRequestSchema,
  UpdateMethodDefinitionRequestSchema,
} from "@relica/websocket-contracts";
import { MethodRuntimeService } from "../../method-runtime/method-runtime.service";
import { MethodAuthoringGate } from "../../method-runtime/authoring/method-authoring-gate";
import { MethodRegistry } from "../../method-runtime/method-registry";
import { callerOf } from "../../method-runtime/method-caller";

import {
  requireCallerScope,
  requireDeleteScope,
} from "../../fact/delete-access";
import { Uid } from "@relica/types";

/**
 * Method definitions are global (the registry ignores collections), so only
 * an admin may define, update or remove one, or preview doing so (#1326).
 * Portal checks the session too; this is the same rule on the caller
 * description Portal sends, so it doesn't rest on Portal alone. Every write
 * goes through MethodAuthoringGate's checks and needs a preview's key
 * (#1327); in-process callers (E2E fixtures, content checks) use
 * MethodAuthorService directly and are not checked.
 */
function requireAdmin(scope: DeleteScope): DeleteScope {
  if (scope.isAdmin !== true) throw new Error(ADMIN_REQUIRED_MESSAGE);
  return scope;
}

/** The payload, or an error naming each field that doesn't fit. */
function payloadOf<T>(
  schema: {
    safeParse(data: unknown):
      | { success: true; data: T }
      | {
          success: false;
          error: { issues: { path: PropertyKey[]; message: string }[] };
        };
  },
  data: unknown,
  action: string,
): T {
  const parsed = schema.safeParse(data);
  if (parsed.success === false) {
    throw new Error(
      `Invalid ${action} payload: ${parsed.error.issues
        .map(
          (issue) =>
            `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`,
        )
        .join("; ")}`,
    );
  }
  return parsed.data;
}

/** The method fields of a define or update payload, without the rest. */
const defineInputOf = (p: any) => ({
  name: p.name,
  kindUid: p.kindUid,
  params: p.params,
  dsl: p.dsl,
  returns: p.returns,
  description: p.description,
  isStatic: p.isStatic,
});
const updateInputOf = (p: any) => ({
  dsl: p.dsl,
  params: p.params,
  returns: p.returns,
  description: p.description,
});

@Injectable()
export class MethodHandlers {
  private readonly logger = new Logger(MethodHandlers.name);

  constructor(
    private readonly methodRuntimeService: MethodRuntimeService,
    private readonly authoringGate: MethodAuthoringGate,
    private readonly methodRegistry: MethodRegistry,
  ) {}

  async handleMethodInvoke(data: any, client: Socket) {
    const { entityUid, methodName, params } = data;
    const visibleCollections = data.visibleCollections || [];
    const defaultCollectionId = data.defaultCollectionId ?? null;
    const collectionUid = data.collectionUid ?? undefined;

    if (!entityUid) {
      throw new Error("entityUid is required for method:invoke");
    }
    if (!methodName) {
      throw new Error("methodName is required for method:invoke");
    }
    // Who called (#1454): checked before anything runs
    const author = callerOf(data);

    return this.methodRuntimeService.invokeWithFactDetails(
      entityUid,
      methodName,
      params || {},
      visibleCollections,
      defaultCollectionId,
      collectionUid,
      data.isAdmin === true,
      ownedOf(data),
      { author },
    );
  }

  async handleMethodList(data: any, client: Socket) {
    const { entityUid } = data;
    const visibleCollections = data.visibleCollections || [];

    if (!entityUid) {
      throw new Error("entityUid is required for method:list");
    }

    const methods = await this.methodRuntimeService.listMethods(
      entityUid,
      visibleCollections,
      { forIndividuals: data.forIndividuals === true },
    );

    return { entityUid, methods };
  }

  async handleMethodResolve(data: any, client: Socket) {
    const { entityUid, methodName } = data;
    const visibleCollections = data.visibleCollections || [];

    if (!entityUid) {
      throw new Error("entityUid is required for method:resolve");
    }
    if (!methodName) {
      throw new Error("methodName is required for method:resolve");
    }

    return this.methodRuntimeService.resolve(
      entityUid,
      methodName,
      visibleCollections,
    );
  }

  async handleMethodPreviewDefine(data: any, client: Socket) {
    requireAdmin(requireCallerScope(data));
    const p = payloadOf(
      PreviewDefineMethodRequestSchema.shape.payload,
      data,
      "method:preview-define",
    );
    return this.authoringGate.previewDefine(defineInputOf(p));
  }

  async handleMethodDefine(data: any, client: Socket) {
    requireAdmin(requireCallerScope(data));
    const p = payloadOf(
      DefineMethodRequestSchema.shape.payload,
      data,
      "method:define",
    );
    return this.authoringGate.define(defineInputOf(p), p.key);
  }

  async handleMethodPreviewUpdate(data: any, client: Socket) {
    requireAdmin(requireCallerScope(data));
    const p = payloadOf(
      PreviewUpdateMethodRequestSchema.shape.payload,
      data,
      "method:preview-update",
    );
    return this.authoringGate.previewUpdate(
      p.methodEntityUid,
      updateInputOf(p),
    );
  }

  async handleMethodUpdateDefinition(data: any, client: Socket) {
    requireAdmin(requireCallerScope(data));
    const p = payloadOf(
      UpdateMethodDefinitionRequestSchema.shape.payload,
      data,
      "method:update-definition",
    );
    return this.authoringGate.update(
      p.methodEntityUid,
      updateInputOf(p),
      p.key,
    );
  }

  async handleMethodPreviewRemove(data: any, client: Socket) {
    requireAdmin(requireDeleteScope(data));
    const p = payloadOf(
      PreviewRemoveMethodRequestSchema.shape.payload,
      data,
      "method:preview-remove",
    );
    return this.authoringGate.previewRemove(p.methodEntityUid);
  }

  async handleMethodRemoveDefinition(data: any, client: Socket) {
    const scope = requireAdmin(requireDeleteScope(data));
    const p = payloadOf(
      RemoveMethodDefinitionRequestSchema.shape.payload,
      data,
      "method:remove-definition",
    );
    return this.authoringGate.remove(p.methodEntityUid, scope, p.key);
  }

  async handleMethodDryRun(data: any, client: Socket) {
    const { entityUid, methodName, params, dsl } = data;
    const visibleCollections = data.visibleCollections || [];
    const defaultCollectionId = data.defaultCollectionId ?? null;
    const collectionUid = data.collectionUid ?? undefined;

    if (!entityUid) {
      throw new Error("entityUid is required for method:dry-run");
    }
    if (!methodName) {
      throw new Error("methodName is required for method:dry-run");
    }
    const author = callerOf(data);

    return this.methodRuntimeService.dryRunInvoke(
      entityUid,
      methodName,
      params || {},
      visibleCollections,
      defaultCollectionId,
      collectionUid,
      dsl,
      data.isAdmin === true,
      ownedOf(data),
      { author },
    );
  }

  /**
   * method:dry-run-script (#1264): a list of method calls dry-run as one
   * run. Portal describes the caller; a failing step is part of the answer,
   * a malformed script or a denial is an error.
   */
  async handleMethodDryRunScript(data: unknown, client: Socket) {
    const parsed = MethodDryRunScriptPayloadSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(
        `Invalid method:dry-run-script payload: ${parsed.error.issues
          .map(
            (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
          )
          .join("; ")}`,
      );
    }
    const { steps, visibleCollections, defaultCollectionId, collectionUid } =
      parsed.data;
    const author = callerOf(parsed.data);
    return this.methodRuntimeService.dryRunScript(
      steps,
      visibleCollections,
      defaultCollectionId ?? null,
      collectionUid ?? undefined,
      parsed.data.isAdmin === true,
      parsed.data.ownedCollections ?? [],
      { author },
    );
  }

  /**
   * method:commit-script (#1276): commit a script that was dry-run, with
   * that dry run's key. A refusal or an uncertain outcome is part of the
   * answer; a malformed script or a denial is an error.
   */
  async handleMethodCommitScript(data: unknown, client: Socket) {
    const parsed = MethodCommitScriptPayloadSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(
        `Invalid method:commit-script payload: ${parsed.error.issues
          .map(
            (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
          )
          .join("; ")}`,
      );
    }
    const {
      steps,
      key,
      visibleCollections,
      defaultCollectionId,
      collectionUid,
    } = parsed.data;
    const author = callerOf(parsed.data);
    return this.methodRuntimeService.commitScript(
      steps,
      key,
      visibleCollections,
      defaultCollectionId ?? null,
      collectionUid ?? undefined,
      parsed.data.isAdmin === true,
      parsed.data.ownedCollections ?? [],
      { author },
    );
  }

  async handleMethodListAll() {
    return this.methodRegistry.listAll();
  }

  async handleGetDefKindUid() {
    const uid = await this.methodRuntimeService.getMethodDefKindUid();
    return { methodDefKindUid: uid };
  }
}

/** The caller's owned collections besides the default, as Portal sent them (#1288). */
function ownedOf(data: any): Uid[] {
  return Array.isArray(data?.ownedCollections)
    ? data.ownedCollections.map(Number).filter(Number.isFinite)
    : [];
}
