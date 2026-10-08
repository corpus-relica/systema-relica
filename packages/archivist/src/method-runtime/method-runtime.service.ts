import { Injectable, Logger } from "@nestjs/common";
import {
  CREATE_DENIED_MESSAGE,
  DELETE_DENIED_MESSAGE,
  MethodScriptSchema,
  UPDATE_DENIED_MESSAGE,
  type DryRunValidation,
  type MethodDryRunScriptResult,
  type MethodInfo,
  type MethodScriptStep,
  type MethodScriptStepResult,
} from "@relica/websocket-contracts";
import {
  bindingOf,
  checkScriptRefs,
  fillRefs,
  fillTarget,
  StepBinding,
} from "./script/script-refs";
import { MethodRegistry } from "./method-registry";
import { MethodContext, MethodResult } from "./method-runtime.types";
import { MethodInterpreterService } from "./dsl";
import { NATIVE_READERS } from "./native/native-registry";
import { FactService } from "../fact/fact.service";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import { CacheService } from "../cache/cache.service";
import { ConceptService } from "../concept/concept.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import { MethodResolutionService, TypeDetectorService } from "./resolution";
import { ResolvedResult, EntityNature } from "./resolution/resolution.types";

/**
 * Hard cap on recursive DSL call-step depth. Dev-time loop protection; adjust
 * if the method catalog grows legitimately deep call chains. See DSLCallStep
 * docs for the full rationale.
 */
export const MAX_CALL_DEPTH = 10;

/**
 * A method script stops before its next step once it has run this long, so
 * the caller gets an answer before the dry runs' 120 s request timeout
 * (DRY_RUN_TIMEOUT_MS in websocket-clients). The rest of that time is left
 * for Submit's verdict on what the steps made (#1264, #1265).
 */
export const SCRIPT_TIME_BUDGET_MS = 90_000;

/**
 * A real invoke longer than this is rolled back and writes nothing (#1054),
 * the dry runs' budget.
 */
export const INVOKE_TIME_LIMIT_MS = SCRIPT_TIME_BUDGET_MS;

/** Archivist's opaque denials: a script passes them on as errors. */
const DENIAL_MESSAGES: readonly string[] = [
  DELETE_DENIED_MESSAGE,
  UPDATE_DENIED_MESSAGE,
  CREATE_DENIED_MESSAGE,
];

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
   *
   * All or nothing (#1054): the whole invoke, nested `invoke:` steps
   * included, runs on one transaction that commits only if it succeeds. A
   * failure, or a run longer than INVOKE_TIME_LIMIT_MS, writes nothing. Inside
   * a dry run it joins the dry run's scope and stays rolled back.
   */
  async invoke(
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    isAdmin = false,
    ownedCollections: number[] = [],
  ): Promise<ResolvedResult> {
    return this.graphService.runCommitted(
      () =>
        this._invoke(
          entityUid,
          methodName,
          params,
          visibleCollections,
          defaultCollectionId,
          collectionUid,
          0,
          isAdmin,
          ownedCollections,
        ),
      { timeoutMs: INVOKE_TIME_LIMIT_MS },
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
    ownedCollections: number[] = [],
  ): Promise<ResolvedResult & { createdFactRows: Record<string, unknown>[] }> {
    const resolved = await this.invoke(
      entityUid,
      methodName,
      params,
      visibleCollections,
      defaultCollectionId,
      collectionUid,
      isAdmin,
      ownedCollections,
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
        "SELECT * FROM facts WHERE fact_uid = $1",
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
    ownedCollections: number[] = [],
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
          ownedCollections,
          params,
          callDepth,
          // Nested calls act for the same user, so they inherit isAdmin and
          // the owned collections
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
              ownedCollections,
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
      `No method "${methodName}" found in supertype chain for entity ${entityUid} (kind ${kindUid}, chain: [${chain.join(", ")}])`,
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
      `No method "${methodName}" found in supertype chain for entity ${entityUid} (kind ${kindUid}, chain: [${chain.join(", ")}])`,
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
   * `validation` is Submit's verdict on wouldCreate (#1265, verdictOf).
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
    ownedCollections: number[] = [],
  ): Promise<{
    wouldCreate: Record<string, unknown>[];
    wouldDelete: Record<string, unknown>[];
    returnMap?: Record<string, unknown>;
    validation: DryRunValidation;
  }> {
    const { returnMap, wouldCreate, deletedUids, validation } =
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
            ownedCollections,
            params,
            callDepth: 0,
            invokeMethod: (ne, nm, np, nv, nd, nc) =>
              this._invoke(
                ne,
                nm,
                np,
                nv,
                nd,
                nc,
                1,
                isAdmin,
                ownedCollections,
              ),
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
            ownedCollections,
          );
        }

        // Created/deleted fact UIDs live on the raw interpreter result —
        // resolve() nests it under `raw` (both 'resolved' and 'passthrough'
        // shapes). Reading them off the top level found nothing (#929).
        const rawResult: any = (resolved as any).raw ?? resolved;
        const created = await this.hydrateFactRows(
          unique(rawResult.createdFacts ?? []),
        );
        return {
          returnMap: (resolved as any).returnMap ?? rawResult.returnMap,
          wouldCreate: created,
          deletedUids: unique(rawResult.deletedFacts ?? []),
          validation: await this.verdictOf(created),
        };
      });

    return {
      wouldCreate,
      wouldDelete: await this.hydrateFactRows(deletedUids),
      returnMap,
      validation,
    };
  }

  /**
   * Dry-run a script of method calls (#1264). Every step goes through the
   * normal invoke inside ONE rolled-back scope, so a step sees what earlier
   * steps made, and nothing persists. Steps refer to earlier steps' results
   * with `$name` / `$name.key` (script/script-refs.ts).
   *
   * A step that fails stops the run: the answer has `ok: false`, the failed
   * step and the steps before it. Denials of the caller's access are thrown
   * instead, so Portal answers them as it does for a single invoke. A run
   * that reaches SCRIPT_TIME_BUDGET_MS stops before its next step, so the
   * caller gets an answer before the 120 s request timeout.
   *
   * Each step's wouldCreate is read right after it, inside the scope; its
   * wouldDelete is read after the rollback, except for facts an earlier
   * step made, which only ever existed inside the scope. The totals are
   * netted like dryRunInvoke's: a fact made and then deleted is in neither.
   * `validation` is Submit's verdict on the totals' wouldCreate (#1265,
   * verdictOf), whether a step failed or not.
   */
  async dryRunScript(
    steps: MethodScriptStep[],
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    isAdmin = false,
    ownedCollections: number[] = [],
  ): Promise<MethodDryRunScriptResult> {
    const parsed = MethodScriptSchema.safeParse(steps);
    if (!parsed.success) {
      throw new Error(`Invalid method script: ${parsed.error.message}`);
    }
    checkScriptRefs(parsed.data);

    const started = this.now();
    const done: {
      result: MethodScriptStepResult;
      createdUids: number[];
      deletedUids: number[];
    }[] = [];
    const outcome: { failedStep?: MethodDryRunScriptResult["failedStep"] } = {};
    // Rows the run made, read inside the scope; a later step's delete of
    // one of them can't be read after the rollback.
    const madeRows = new Map<number, Record<string, unknown>>();

    const totals = await this.graphService.runRolledBack(async () => {
      const bindings = new Map<string, StepBinding>();

      for (let index = 0; index < parsed.data.length; index++) {
        const step = parsed.data[index];
        const fail = (message: string, target: number | string) => {
          outcome.failedStep = {
            index,
            ...(step.let ? { let: step.let } : {}),
            target,
            method: step.method,
            message,
          };
        };
        if (this.now() - started >= SCRIPT_TIME_BUDGET_MS) {
          fail(
            `Time budget exceeded (${SCRIPT_TIME_BUDGET_MS / 1000} s) before this step`,
            step.target,
          );
          break;
        }

        let target: number | string = step.target;
        try {
          target = fillTarget(step.target, bindings);
          const args = fillRefs(step.args ?? {}, bindings) as Record<
            string,
            unknown
          >;
          const resolved = await this.invoke(
            target,
            step.method,
            args,
            visibleCollections,
            defaultCollectionId,
            collectionUid,
            isAdmin,
            ownedCollections,
          );
          // The interpreter's own result is under `raw` (#929).
          const raw: MethodResult = (resolved as any).raw ?? resolved;
          const binding = bindingOf(raw);
          if (step.let && binding.primary === undefined) {
            fail(
              `Returned nothing for later steps to use as $${step.let}`,
              target,
            );
            break;
          }
          if (step.let) bindings.set(step.let, binding);

          const createdUids = unique(raw.createdFacts ?? []);
          const deletedUids = unique(raw.deletedFacts ?? []);
          const rows = await this.readFactRows(createdUids);
          rows.forEach((row, uid) => madeRows.set(uid, row));
          done.push({
            createdUids,
            deletedUids,
            result: {
              index,
              ...(step.let ? { let: step.let } : {}),
              target,
              method: step.method,
              wouldCreate: createdUids
                .filter((uid) => rows.has(uid))
                .map((uid) => rows.get(uid)!),
              wouldDelete: [], // filled in after the rollback
              ...(Object.keys(binding.values).length
                ? { values: binding.values }
                : {}),
              ...((resolved as any).returnMap
                ? { returnMap: (resolved as any).returnMap }
                : {}),
            },
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          if (DENIAL_MESSAGES.includes(message)) throw error;
          fail(message, target);
          break;
        }
      }

      // The totals' created rows are read at the end, so they show what
      // later steps did to them, and checked here, still inside the scope.
      const deleted = new Set(done.flatMap((s) => s.deletedUids));
      const netCreated = unique(done.flatMap((s) => s.createdUids)).filter(
        (uid) => !deleted.has(uid),
      );
      const rows = await this.readFactRows(netCreated);
      const created = netCreated
        .filter((uid) => rows.has(uid))
        .map((uid) => rows.get(uid)!);
      return { created, validation: await this.verdictOf(created) };
    });

    // Facts that existed before the run are back after the rollback.
    const deletedBefore = unique(done.flatMap((s) => s.deletedUids)).filter(
      (uid) => !madeRows.has(uid),
    );
    const deletedRows = await this.readFactRows(deletedBefore);
    const rowOfDeleted = (uid: number) =>
      madeRows.get(uid) ?? deletedRows.get(uid);
    for (const step of done) {
      step.result.wouldDelete = step.deletedUids
        .map(rowOfDeleted)
        .filter((row): row is Record<string, unknown> => row !== undefined);
    }

    const { failedStep } = outcome;
    return {
      ok: failedStep === undefined,
      steps: done.map((s) => s.result),
      ...(failedStep ? { failedStep } : {}),
      wouldCreate: totals.created,
      wouldDelete: deletedBefore
        .filter((uid) => deletedRows.has(uid))
        .map((uid) => deletedRows.get(uid)!),
      validation: totals.validation,
    };
  }

  /**
   * What fact:submitBatch would say about a dry run's created facts (#1265):
   * Submit's own check (FactService.checkBatch) on copies of the rows. Call
   * it inside the rolled-back scope, where the new things exist with their
   * real UIDs and classifications, so every role is checked (stricter than
   * the Modelling preview, whose new things carry temp UIDs that skip the
   * role checks). Report only: nothing is refused on it. A check that fails
   * outright is reported as such, never thrown, so the dry run still answers.
   */
  private async verdictOf(
    rows: Record<string, unknown>[],
  ): Promise<DryRunValidation> {
    if (rows.length === 0) {
      return { valid: true, validationErrors: [], checked: 0 };
    }
    try {
      const check = await this.factService.checkBatch(
        rows.map((row) => ({ ...row })),
      );
      return {
        ...check,
        validationErrors: check.validationErrors.map((error) => ({
          ...error,
          fact_uid: Number(rows[error.index]?.fact_uid),
        })),
        checked: rows.length,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Dry-run validation failed: ${message}`);
      return {
        valid: false,
        message: `Validation error: ${message}`,
        validationErrors: [],
        checked: 0,
      };
    }
  }

  /** Clock for the script time budget; tests replace it. */
  now: () => number = () => Date.now();

  /** Fact rows by UID, in one query. A UID with no row is left out. */
  private async readFactRows(
    uids: number[],
  ): Promise<Map<number, Record<string, unknown>>> {
    const rows = new Map<number, Record<string, unknown>>();
    if (uids.length === 0) return rows;
    const result = await this.graphService.execQuery(
      "SELECT * FROM facts WHERE fact_uid = ANY($1::bigint[])",
      [uids] as any,
    );
    for (const row of result) rows.set(Number(row.fact_uid), row);
    return rows;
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

    if (detection.kind === "entity") {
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
