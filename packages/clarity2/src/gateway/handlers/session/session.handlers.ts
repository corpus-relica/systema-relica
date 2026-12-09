import { Injectable, Inject, Logger } from "@nestjs/common";
import { Socket } from "socket.io";
import { isStoredUid, isUid } from "@relica/types";
import { MODELLING_RUNTIME } from "../../../workflow/session/modelling-runtime.provider";
import {
  ModellingRuntime,
  SessionCaller,
} from "../../../workflow/session/modelling-runtime";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";

/**
 * Modelling session requests (#1157), as Portal forwards them: every one
 * carries the caller Portal described from the session (`actor`,
 * `readContext`), which Clarity2 trusts and never takes from a client
 * (Portal is the only way in, see PROJECT_LORE's service trust model).
 *
 * Every failure is a rejected request (#1161): `success: false` with the
 * reason, which the socket client turns into an error, so a denied, unknown
 * or refused request never arrives as data.
 */
@Injectable()
export class SessionHandlers {
  private readonly logger = new Logger(SessionHandlers.name);

  constructor(
    @Inject(MODELLING_RUNTIME)
    private readonly runtime: ModellingRuntime,
    private readonly archivistService: ArchivistService,
  ) {}

  handleSessionInit(_client: Socket, message: any) {
    return this.respond(message, "init", async (payload) => {
      const result = await this.runtime.init(
        payload.procedureId,
        payload.prefill,
        callerOf(payload),
      );
      return { sessionId: result.sessionId, viewModel: result.viewModel };
    });
  }

  handleSessionEvent(_client: Socket, message: any) {
    return this.respond(message, "event", async (payload) => ({
      sessionId: payload.sessionId,
      viewModel: await this.runtime.apply(
        payload.sessionId,
        payload.event ?? {},
        callerOf(payload),
      ),
    }));
  }

  handleSessionGet(_client: Socket, message: any) {
    return this.respond(message, "get", async (payload) => ({
      sessionId: payload.sessionId,
      viewModel: await this.runtime.get(payload.sessionId, callerOf(payload)),
    }));
  }

  handleSessionList(_client: Socket, message: any) {
    return this.respond(message, "list", async (payload) => ({
      sessions: await this.runtime.list(callerOf(payload)),
    }));
  }

  handleSessionListProcedures(_client: Socket, message: any) {
    return this.respond(message, "list procedures", async () => ({
      procedures: this.runtime.listProcedures(),
    }));
  }

  /**
   * Commit (#1163): the runtime checks the session and the preview key, then
   * the facts go to Archivist as one batch, which decides where this caller
   * may write (#1102). A rejected batch rejects the request with Archivist's
   * reasons and leaves the session waiting.
   */
  handleSessionCommit(_client: Socket, message: any) {
    return this.respond(message, "commit", async (payload) => {
      const collectionUid = payload.collectionUid;
      // a collection UID is text (#31); a number or "0" is refused
      if (!isStoredUid(collectionUid)) {
        throw new Error("Pick a collection to write to");
      }
      const { author, callerScope } = payload;
      const persisted = await this.runtime.commit(
        payload.sessionId,
        {
          previewKey: String(payload.previewKey ?? ""),
          // Archivist names the collection from its UID (#1102).
          collection: { uid: collectionUid, name: "" },
        },
        callerOf(payload),
        async (facts) => {
          const response = await this.archivistService.createFactBatch(
            facts.map((fact) => ({ ...fact, author })),
            callerScope,
          );
          return response?.facts ?? [];
        },
      );
      return { sessionId: payload.sessionId, persistedFacts: persisted };
    });
  }

  handleSessionAbort(_client: Socket, message: any) {
    return this.respond(message, "abort", async (payload) => {
      await this.runtime.abort(payload.sessionId, callerOf(payload));
      return { sessionId: payload.sessionId };
    });
  }

  private async respond(
    message: any,
    what: string,
    handle: (payload: any) => Promise<unknown>,
  ) {
    try {
      const data = await handle(message?.payload ?? message ?? {});
      return { id: message?.id, type: "response", success: true, data };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Session ${what} refused: ${reason}`);
      return {
        id: message?.id,
        type: "response",
        success: false,
        error: reason,
      };
    }
  }
}

/** The caller Portal described; a request without one is refused. */
function callerOf(payload: any): SessionCaller {
  const actor = payload?.actor;
  const readContext = payload?.readContext;
  if (!actor?.userId || !["user", "agent"].includes(actor.kind)) {
    throw new Error("A session request needs the caller Portal describes");
  }
  const scope = readContext?.visibleCollections;
  // UIDs are text (#31): a collection that isn't one is refused, never
  // converted or dropped
  if (Array.isArray(scope) && !scope.every(isUid)) {
    throw new Error(
      "A session request's visible collections must be UIDs (text: digits)",
    );
  }
  return {
    actor: { userId: String(actor.userId), kind: actor.kind },
    readContext: { visibleCollections: Array.isArray(scope) ? scope : [] },
  };
}
