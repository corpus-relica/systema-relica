import { Injectable, Logger } from '@nestjs/common';
import { type MethodInfo } from '@relica/websocket-contracts';
import { MethodRegistry } from './method-registry';
import { MethodContext, MethodResult } from './method-runtime.types';
import { MethodInterpreterService } from './dsl';
import { NATIVE_READERS } from './native/native-registry';
import { FactService } from '../fact/fact.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { CacheService } from '../cache/cache.service';
import { ConceptService } from '../concept/concept.service';
import { GraphServicePg } from '../graph/graph.service.pg';
import { MethodResolutionService, TypeDetectorService } from './resolution';
import { ResolvedResult, EntityNature } from './resolution/resolution.types';

/**
 * Hard cap on recursive DSL call-step depth. Dev-time loop protection; adjust
 * if the method catalog grows legitimately deep call chains. See DSLCallStep
 * docs for the full rationale.
 */
export const MAX_CALL_DEPTH = 10;

export interface ResolveResult {
  entityUid: number;
  methodName: string;
  resolvedFrom: number;
  chain: number[];
  params: {
    name: string;
    type: string;
    required: boolean;
    description?: string;
  }[];
}

const unique = (uids: unknown[]): number[] => [
  ...new Set(uids.map((uid) => Number(uid))),
];

@Injectable()
export class MethodRuntimeService {
  private readonly logger = new Logger(MethodRuntimeService.name);

  constructor(
    private readonly registry: MethodRegistry,
    private readonly interpreter: MethodInterpreterService,
    private readonly factService: FactService,
    private readonly gellishBaseService: GellishBaseService,
    private readonly cacheService: CacheService,
    private readonly conceptService: ConceptService,
    private readonly graphService: GraphServicePg,
    private readonly resolutionService: MethodResolutionService,
    private readonly typeDetector: TypeDetectorService,
  ) {}

  async getMethodDefKindUid(): Promise<number> {
    return this.registry.resolveMethodDefKindUid();
  }

  /**
   * Invoke a method on an entity.
   *
   * 1. Resolve entity's kind via classification fact
   * 2. Walk the supertype chain (most-specific first)
   * 3. First registry match wins
   * 4. Execute with MethodContext
   */
  async invoke(
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    isAdmin = false,
  ): Promise<ResolvedResult> {
    return this._invoke(
      entityUid,
      methodName,
      params,
      visibleCollections,
      defaultCollectionId,
      collectionUid,
      0,
      isAdmin,
    );
  }

  /**
   * Invoke a method and hydrate the created-fact UIDs into full fact rows.
   * Additive wrapper around `invoke()` for callers (e.g. the viewfinder
   * commit flow) that need the same fact-row detail dry-run provides, but
   * with the facts actually persisted.
   */
  async invokeWithFactDetails(
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    isAdmin = false,
  ): Promise<ResolvedResult & { createdFactRows: Record<string, unknown>[] }> {
    const resolved = await this.invoke(
      entityUid,
      methodName,
      params,
      visibleCollections,
      defaultCollectionId,
      collectionUid,
      isAdmin,
    );
    // Created fact UIDs live on the raw interpreter result under `raw`
    // (same shape rule as dryRunInvoke — see the comment there).
    const rawResult: any = (resolved as any).raw ?? resolved;
    const createdFactRows = await this.hydrateFactRows(
      rawResult.createdFacts ?? [],
    );
    return { ...resolved, createdFactRows };
  }

  private async hydrateFactRows(
    uids: number[],
  ): Promise<Record<string, unknown>[]> {
    const rows: Record<string, unknown>[] = [];
    for (const uid of uids) {
      const result = await this.graphService.execQuery(
        'SELECT * FROM facts WHERE fact_uid = $1',
        [uid] as any,
      );
      if (result.length > 0) {
        rows.push(result[0]);
      }
    }
    return rows;
  }

  /**
   * Internal invoke entry-point that carries the current recursive call depth.
   * Public `invoke` starts at depth 0; nested DSL call steps delegate here via
   * the `invokeMethod` callback bound into `MethodContext` with `callDepth + 1`.
   */
  private async _invoke(
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: number[],
    defaultCollectionId: number | null | undefined,
    collectionUid: number | undefined,
    callDepth: number,
    isAdmin: boolean,
  ): Promise<ResolvedResult> {
    if (callDepth > MAX_CALL_DEPTH) {
      throw new Error(
        `Method call depth exceeded (limit=${MAX_CALL_DEPTH}). ` +
          `Invocation: ${methodName} on entity ${entityUid} at depth ${callDepth}`,
      );
    }

    const { kindUid, chain } = await this.resolveDispatchChain(entityUid);

    for (const ancestorUid of chain) {
      const method = await this.registry.lookup(ancestorUid, methodName);
      if (method) {
        this.logger.log(
          `Dispatching "${methodName}" on entity ${entityUid} (resolved from kind ${ancestorUid}, depth=${callDepth})`,
        );

        const ctx: MethodContext = {
          factService: this.factService,
          gellishBaseService: this.gellishBaseService,
          cacheService: this.cacheService,
          conceptService: this.conceptService,
          graphService: this.graphService,
          entityUid,
          kindUid,
          visibleCollections,
          defaultCollectionId: defaultCollectionId ?? null,
          collectionUid,
          isAdmin,
          params,
          callDepth,
          // Nested calls act for the same user, so they inherit isAdmin
          invokeMethod: (
            nestedEntityUid,
            nestedMethodName,
            nestedParams,
            nestedVisibleColls,
            nestedDefaultColl,
            nestedCollUid,
          ) =>
            this._invoke(
              nestedEntityUid,
              nestedMethodName,
              nestedParams,
              nestedVisibleColls,
              nestedDefaultColl,
              nestedCollUid,
              callDepth + 1,
              isAdmin,
            ),
        };

        let result: MethodResult;
        if (method.native) {
          // NATIVE (TS-backed) method (#871): call the registered reader instead
          // of the DSL interpreter. It returns a returnMap in graph currency
          // (UID / fact-UID refs), which flows through the SAME resolution layer
          // below — so its hydrated output is indistinguishable from a DSL
          // method's by construction.
          const reader = NATIVE_READERS[method.native];
          if (!reader) {
            throw new Error(
              `Method "${methodName}" is native (${method.native}) but no reader is registered in NATIVE_READERS`,
            );
          }
          const returnMap = await reader(ctx);
          result = { returnMap };
        } else {
          result = await this.interpreter.execute(method.definition, ctx);
        }
        return this.resolutionService.resolve(result, visibleCollections);
      }
    }

    throw new Error(
      `No method "${methodName}" found in supertype chain for entity ${entityUid} (kind ${kindUid}, chain: [${chain.join(', ')}])`,
    );
  }

  /**
   * List all methods available for an entity by walking its supertype chain.
   * Methods on more-specific kinds appear first. The `inherited` flag indicates
   * whether the method is defined directly on the entity's kind or inherited.
   */
  async listMethods(
    entityUid: number,
    visibleCollections: number[],
  ): Promise<MethodInfo[]> {
    const { kindUid, chain } = await this.resolveDispatchChain(entityUid);

    const methods: MethodInfo[] = [];
    const seen = new Set<string>();

    for (const ancestorUid of chain) {
      const kindMethods = await this.registry.listForKind(ancestorUid);
      for (const method of kindMethods) {
        if (!seen.has(method.name)) {
          seen.add(method.name);
          methods.push({
            name: method.name,
            definedOn: ancestorUid,
            params: method.params,
            inherited: ancestorUid !== kindUid,
            description: method.description,
            returns: method.returns,
          });
        }
      }
    }

    return methods;
  }

  /**
   * Dry-run dispatch: resolve which method would fire for a given entity
   * and method name, without executing it. Returns the resolution chain
   * and parameter definitions.
   */
  async resolve(
    entityUid: number,
    methodName: string,
    visibleCollections: number[],
  ): Promise<ResolveResult> {
    const { kindUid, chain } = await this.resolveDispatchChain(entityUid);

    for (const ancestorUid of chain) {
      const method = await this.registry.lookup(ancestorUid, methodName);
      if (method) {
        return {
          entityUid,
          methodName,
          resolvedFrom: ancestorUid,
          chain,
          params: method.params,
        };
      }
    }

    throw new Error(
      `No method "${methodName}" found in supertype chain for entity ${entityUid} (kind ${kindUid}, chain: [${chain.join(', ')}])`,
    );
  }

  /**
   * Dry-run invocation (#1046). The method runs exactly as a real invoke
   * would, including deprecate:, delete: and nested invoke:, but inside
   * GraphServicePg.runRolledBack. Every Postgres write is rolled back and
   * CacheService skips its Redis writes, so nothing persists, even when the
   * method throws partway.
   *
   * wouldCreate is read inside the scope, before the rollback. wouldDelete is
   * read after it, when the deleted rows exist again, so both carry full
   * rows. A fact the run creates and then deletes appears in neither.
   */
  async dryRunInvoke(
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    dslOverride?: string,
    isAdmin = false,
  ): Promise<{
    wouldCreate: Record<string, unknown>[];
    wouldDelete: Record<string, unknown>[];
    returnMap?: Record<string, unknown>;
  }> {
    const { returnMap, wouldCreate, deletedUids } =
      await this.graphService.runRolledBack(async () => {
        let resolved: ResolvedResult;

        if (dslOverride) {
          const { kindUid } = await this.resolveDispatchChain(entityUid);
          const ctx: MethodContext = {
            factService: this.factService,
            gellishBaseService: this.gellishBaseService,
            cacheService: this.cacheService,
            conceptService: this.conceptService,
            graphService: this.graphService,
            entityUid,
            kindUid,
            visibleCollections,
            defaultCollectionId: defaultCollectionId ?? null,
            collectionUid,
            isAdmin,
            params,
            callDepth: 0,
            invokeMethod: (ne, nm, np, nv, nd, nc) =>
              this._invoke(ne, nm, np, nv, nd, nc, 1, isAdmin),
          };
          const result = await this.interpreter.execute(dslOverride, ctx);
          resolved = await this.resolutionService.resolve(
            result,
            visibleCollections,
          );
        } else {
          resolved = await this.invoke(
            entityUid,
            methodName,
            params,
            visibleCollections,
            defaultCollectionId,
            collectionUid,
            isAdmin,
          );
        }

        // Created/deleted fact UIDs live on the raw interpreter result —
        // resolve() nests it under `raw` (both 'resolved' and 'passthrough'
        // shapes). Reading them off the top level found nothing (#929).
        const rawResult: any = (resolved as any).raw ?? resolved;
        return {
          returnMap: (resolved as any).returnMap ?? rawResult.returnMap,
          wouldCreate: await this.hydrateFactRows(
            unique(rawResult.createdFacts ?? []),
          ),
          deletedUids: unique(rawResult.deletedFacts ?? []),
        };
      });

    return {
      wouldCreate,
      wouldDelete: await this.hydrateFactRows(deletedUids),
      returnMap,
    };
  }

  /**
   * Resolve the dispatch chain for an entity.
   *
   * - Individual (has 1225 classification): kindUid from classification, chain = lineageOf(kind)
   * - Kind (has 1146 supertype): entity IS a kind, chain = lineageOf(entity) directly
   */
  private async resolveDispatchChain(
    entityUid: number,
  ): Promise<{ kindUid: number; chain: number[] }> {
    const detection = await this.typeDetector.detect(entityUid);

    if (detection.kind === 'entity') {
      if (detection.nature === EntityNature.KIND) {
        // Entity is a kind — walk its own supertype chain
        const chain = await this.cacheService.lineageOf(entityUid);
        return { kindUid: entityUid, chain };
      }

      // Individual — resolve kind via classification, then walk kind's chain
      const classificationFacts =
        await this.gellishBaseService._getClassificationFactInternal(entityUid);

      if (!classificationFacts || classificationFacts.length === 0) {
        throw new Error(
          `Entity ${entityUid} has no classification fact — cannot determine kind for method dispatch`,
        );
      }

      const kindUid = classificationFacts[0].rh_object_uid;
      const chain = await this.cacheService.lineageOf(kindUid);
      return { kindUid, chain };
    }

    throw new Error(
      `Entity ${entityUid} is not a classifiable entity — cannot dispatch methods`,
    );
  }
}
