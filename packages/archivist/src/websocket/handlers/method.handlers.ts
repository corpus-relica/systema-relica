import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "socket.io";
import {
  ADMIN_REQUIRED_MESSAGE,
  type DeleteScope,
  MethodCommitScriptPayloadSchema,
  MethodDryRunScriptPayloadSchema,
} from "@relica/websocket-contracts";
import { MethodRuntimeService } from "../../method-runtime/method-runtime.service";
import { MethodAuthorService } from "../../method-runtime/method-author.service";
import { MethodRegistry } from "../../method-runtime/method-registry";

import {
  requireCallerScope,
  requireDeleteScope,
} from "../../fact/delete-access";

/**
 * Method definitions are global (the registry ignores collections), so only
 * an admin may define, update or remove one (#1326). Portal checks the
 * session too; this is the same rule on the caller description Portal sends,
 * so it doesn't rest on Portal alone. In-process callers (E2E fixtures,
 * content checks) use MethodAuthorService directly and are not checked.
 */
function requireAdmin(scope: DeleteScope): DeleteScope {
  if (scope.isAdmin !== true) throw new Error(ADMIN_REQUIRED_MESSAGE);
  return scope;
}

@Injectable()
export class MethodHandlers {
  private readonly logger = new Logger(MethodHandlers.name);

  constructor(
    private readonly methodRuntimeService: MethodRuntimeService,
    private readonly methodAuthorService: MethodAuthorService,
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

    return this.methodRuntimeService.invokeWithFactDetails(
      entityUid,
      methodName,
      params || {},
      visibleCollections,
      defaultCollectionId,
      collectionUid,
      data.isAdmin === true,
      ownedOf(data),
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

  async handleMethodDefine(data: any, client: Socket) {
    requireAdmin(requireCallerScope(data));
    const { name, kindUid, params, dsl, returns, description, isStatic } = data;

    if (!name) throw new Error("name is required for method:define");
    if (!kindUid) throw new Error("kindUid is required for method:define");
    if (!params) throw new Error("params is required for method:define");
    if (!dsl) throw new Error("dsl is required for method:define");

    return this.methodAuthorService.defineMethod(
      name,
      kindUid,
      params,
      dsl,
      returns,
      description,
      isStatic,
    );
  }

  async handleMethodUpdateDefinition(data: any, client: Socket) {
    requireAdmin(requireCallerScope(data));
    const { methodEntityUid, dsl, params, returns, description } = data;

    if (!methodEntityUid) {
      throw new Error(
        "methodEntityUid is required for method:update-definition",
      );
    }

    return this.methodAuthorService.updateDefinition(methodEntityUid, {
      dsl,
      params,
      returns,
      description,
    });
  }

  async handleMethodRemoveDefinition(data: any, client: Socket) {
    const scope = requireAdmin(requireDeleteScope(data));
    const { methodEntityUid } = data;

    if (!methodEntityUid) {
      throw new Error(
        "methodEntityUid is required for method:remove-definition",
      );
    }

    return this.methodAuthorService.removeDefinition(methodEntityUid, scope);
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
    return this.methodRuntimeService.dryRunScript(
      steps,
      visibleCollections,
      defaultCollectionId ?? null,
      collectionUid ?? undefined,
      parsed.data.isAdmin === true,
      parsed.data.ownedCollections ?? [],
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
    return this.methodRuntimeService.commitScript(
      steps,
      key,
      visibleCollections,
      defaultCollectionId ?? null,
      collectionUid ?? undefined,
      parsed.data.isAdmin === true,
      parsed.data.ownedCollections ?? [],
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
function ownedOf(data: any): number[] {
  return Array.isArray(data?.ownedCollections)
    ? data.ownedCollections.map(Number).filter(Number.isFinite)
    : [];
}
