import { ArchivistSocketClient } from '@relica/websocket-clients';
import { ArchivistKGDelegate } from './archivist-kg-delegate';
import { SemanticQueryServiceImpl } from './semantic-query.service';
import { StepContextResolverImpl } from './step-context-resolver';
import { ProcedureRegistry } from './procedure-registry';
import { registerGellishProcedures } from './procedures';
import { ModellingRuntime } from './modelling-runtime';

/**
 * NestJS injection token for the ModellingRuntime singleton.
 */
export const MODELLING_RUNTIME = 'MODELLING_RUNTIME';

/**
 * Factory provider that wires the full SCION.core dependency chain:
 *
 *   ArchivistSocketClient
 *     → ArchivistKGDelegate
 *       → SemanticQueryServiceImpl
 *         → StepContextResolverImpl
 *           → ProcedureRegistry + registerGellishProcedures()
 *             → ModellingRuntime
 *
 * visibleCollections is NOT baked in here — it's session-scoped and
 * threaded per-call from SessionHandlers. The query service here uses
 * the default (empty), which is fine since the runtime's queryCandidates
 * calls go through the per-session query service anyway.
 */
export const ModellingRuntimeProvider = {
  provide: MODELLING_RUNTIME,
  useFactory: (archivistClient: ArchivistSocketClient): ModellingRuntime => {
    const kgDelegate = new ArchivistKGDelegate(archivistClient);
    const queryService = new SemanticQueryServiceImpl(kgDelegate);
    const resolver = new StepContextResolverImpl();
    const registry = new ProcedureRegistry();
    registerGellishProcedures(registry);

    return new ModellingRuntime(registry, resolver, queryService);
  },
  inject: ['ARCHIVIST_CLIENT'],
};
