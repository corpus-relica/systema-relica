import { ArchivistSocketClient } from "@relica/websocket-clients";
import { ArchivistService } from "../../foundation/core/archivist/archivist.service";
import { FactOrchestrationService } from "../../orchestration/fact-orchestration.service";
import { ArchivistKGDelegate } from "./archivist-kg-delegate";
import { SemanticQueryService } from "./semantic-query.service";
import { StepContextResolver } from "./step-context-resolver";
import { ProcedureRegistry } from "./procedure-registry";
import { registerGellishProcedures } from "./procedures";
import { ModellingRuntime } from "./modelling-runtime";
import { tmpdir } from "os";
import { join } from "path";
import { FileSessionStore } from "./session-store";
import { SessionPreviewer } from "./session-previewer";

/** Where the session files are kept. */
export const sessionDir = (): string =>
  process.env.RELICA_CLARITY2_SESSION_DIR ||
  join(tmpdir(), "relica-clarity2-sessions");

/** NestJS injection token for the ModellingRuntime singleton. */
export const MODELLING_RUNTIME = "MODELLING_RUNTIME";

/**
 * The runtime and what it needs (#1157):
 *
 *   procedures ─┐
 *   store ──────┤
 *   resolver ───┼─→ ModellingRuntime
 *   previewer ──┘
 *
 * The resolver's suggestions read the graph through Archivist in each
 * request's collections (#990); the previewer writes payloads with the
 * Modelling forms' writers (FactOrchestrationService) and asks Archivist for
 * its verdict (#1162). Sessions are kept as files, so a restart keeps them:
 * in RELICA_CLARITY2_SESSION_DIR, else a directory under the system's
 * temporary directory (#1160).
 */
export const ModellingRuntimeProvider = {
  provide: MODELLING_RUNTIME,
  useFactory: (
    archivistClient: ArchivistSocketClient,
    archivistService: ArchivistService,
    orchestration: FactOrchestrationService,
  ): ModellingRuntime => {
    const registry = new ProcedureRegistry();
    registerGellishProcedures(registry);
    const queries = new SemanticQueryService(
      new ArchivistKGDelegate(archivistClient),
      archivistService,
    );
    return new ModellingRuntime(
      registry,
      new FileSessionStore(sessionDir()),
      new StepContextResolver(queries),
      new SessionPreviewer(orchestration, archivistService),
    );
  },
  inject: ["ARCHIVIST_CLIENT", ArchivistService, FactOrchestrationService],
};
