import { Injectable, Logger, Optional } from "@nestjs/common";
import {
  isDenialMessage,
  MethodScriptSchema,
  type DryRunValidation,
  SCRIPT_COMMIT_UNCERTAIN_MESSAGE,
  type MethodCommitScriptResult,
  type MethodDryRunScriptResult,
  type ScriptCommitRefusal,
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
import { scriptKey } from "./script/script-key";
import { MethodWritesRefused } from "./invoke-refusal";
import { mintedInScope } from "../graph/transaction-scope";
import { MethodRegistry } from "./method-registry";
import {
  MethodAuthor,
  MethodContext,
  MethodDefinition,
  MethodResult,
  MethodSide,
} from "./method-runtime.types";
import { MethodInterpreterService } from "./dsl";
import { NATIVE_READERS } from "./native/native-registry";
import { individualDispatchOf } from "./resolution/individual-dispatch";
import { FactService } from "../fact/fact.service";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import { CacheService } from "../cache/cache.service";
import { EntityService } from "../entity/entity.service";
import { EntityRetrievalService } from "../entity-retrieval/entity-retrieval.service";
import {
  CommitOutcomeUnknownError,
  GraphServicePg,
  ScopeTimeoutError,
} from "../graph/graph.service.pg";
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
 * A real invoke longer than this is rolled back and writes nothing (#1054):
 * the dry runs' budget plus time for Submit's check before the COMMIT
 * (#1266), as a script commit has (SCRIPT_COMMIT_TIME_LIMIT_MS).
 */
export const INVOKE_TIME_LIMIT_MS = SCRIPT_TIME_BUDGET_MS + 15_000;

/**
 * A script commit is rolled back past this (#1276): the steps' own budget
 * (SCRIPT_TIME_BUDGET_MS) plus time for Submit's check and the key, still
 * under Portal's 120 s wait (DRY_RUN_TIMEOUT_MS), so Archivist says what
 * happened before Portal stops waiting.
 */
export const SCRIPT_COMMIT_TIME_LIMIT_MS = 105_000;

/**
 * Script commits run one at a time (#1276, operator): each holds one of the
 * pool's database connections for its whole run, 20-60 s for an imported
 * scene, so a second one is refused at once rather than queued.
 */
export const SCRIPT_COMMIT_BUSY_MESSAGE =
  "Another script is being committed. Nothing was written: try again in a minute.";

/** Thrown inside a script commit to roll it back; answered as `refused`. */
class ScriptCommitRefused extends Error {
  constructor(
    readonly reason: ScriptCommitRefusal,
    message: string,
    readonly details: {
      failedStep?: MethodDryRunScriptResult["failedStep"];
      validation?: DryRunValidation;
    } = {},
  ) {
    super(message);
  }
}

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

/** Who runs a script: the caller description Portal sends. */
interface ScriptCaller {
  visibleCollections: number[];
  defaultCollectionId?: number | null;
  collectionUid?: number;
  isAdmin: boolean;
  ownedCollections: number[];
  /** An admin's library edit (#1340): the library is writable. */
  libraryEdit?: boolean;
  /** Who called (#1454): the author of every fact the script writes. */
  author?: MethodAuthor;
}

/** What running a script's steps inside a scope gave (runScript). */
interface ScriptRun {
  done: {
    result: MethodScriptStepResult;
    createdUids: number[];
    deletedUids: number[];
  }[];
  failedStep?: MethodDryRunScriptResult["failedStep"];
  /** Every row the run made, as read right after its step. */
  madeRows: Map<number, Record<string, unknown>>;
  /** The net created rows, read at the end. */
  created: Record<string, unknown>[];
  /** Facts that existed before the run and that it deleted. */
  deletedBefore: number[];
  validation: DryRunValidation;
  /** The run's key (script/script-key.ts), when every step ran. */
  key?: string;
}

@Injectable()
export class MethodRuntimeService {
  private readonly logger = new Logger(MethodRuntimeService.name);

  /** A script commit is running (one at a time, SCRIPT_COMMIT_BUSY_MESSAGE). */
  private committingScript = false;

  constructor(
    private readonly registry: MethodRegistry,
    private readonly interpreter: MethodInterpreterService,
    private readonly factService: FactService,
    private readonly gellishBaseService: GellishBaseService,
    private readonly cacheService: CacheService,
    private readonly entityService: EntityService,
    private readonly graphService: GraphServicePg,
    private readonly resolutionService: MethodResolutionService,
    private readonly typeDetector: TypeDetectorService,
    // Last and optional: the native `rename` needs it (#1262), and the many
    // specs that build the runtime by hand don't.
    @Optional()
    private readonly entityRetrievalService?: EntityRetrievalService,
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
   *
   * Before the COMMIT, the facts it created go through Submit's check
   * (#1266); if any fails, nothing is written and it throws
   * `MethodWritesRefused` with the reasons. Only an invoke that opens its own
   * transaction is checked: one inside a dry run or a script commit (or a
   * nested `invoke:` step) leaves it to that scope's owner, which checks
   * the totals.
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
    {
      libraryEdit = false,
      author,
    }: { libraryEdit?: boolean; author?: MethodAuthor } = {},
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
          libraryEdit,
          author,
        ),
      {
        timeoutMs: INVOKE_TIME_LIMIT_MS,
        verify: (resolved) => this.assertWritesAccepted(resolved),
      },
    );
  }

  /**
   * Refuses an invoke whose created facts Submit would refuse (#1266). Runs
   * inside the committing scope, so it sees the new facts and things as the
   * COMMIT would keep them; a fact created and deleted in the same run has
   * no row and isn't checked. A check that fails outright refuses too.
   */
  private async assertWritesAccepted(resolved: ResolvedResult): Promise<void> {
    const raw: any = (resolved as any)?.raw ?? resolved;
    const uids = unique(raw?.createdFacts ?? []);
    const rows = await this.readFactRows(uids);
    const created = uids
      .filter((uid) => rows.has(uid))
      .map((uid) => rows.get(uid)!);
    const validation = await this.verdictOf(created);
    if (!validation.valid) throw new MethodWritesRefused(validation);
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
    { author }: { author?: MethodAuthor } = {},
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
      { author },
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
    libraryEdit = false,
    author?: MethodAuthor,
  ): Promise<ResolvedResult> {
    if (callDepth > MAX_CALL_DEPTH) {
      throw new Error(
        `Method call depth exceeded (limit=${MAX_CALL_DEPTH}). ` +
          `Invocation: ${methodName} on entity ${entityUid} at depth ${callDepth}`,
      );
    }

    const { kindUid, chain, side } = await this.resolveDispatchChain(entityUid);

    const found = await this.findOnChain(chain, methodName, side);
    if (found) {
      const { method, ancestorUid } = found;
      this.logger.log(
        `Dispatching "${methodName}" on entity ${entityUid} (resolved from kind ${ancestorUid}, depth=${callDepth})`,
      );

      const ctx: MethodContext = {
        factService: this.factService,
        gellishBaseService: this.gellishBaseService,
        cacheService: this.cacheService,
        entityService: this.entityService,
        graphService: this.graphService,
        entityRetrievalService: this.entityRetrievalService,
        entityUid,
        kindUid,
        visibleCollections,
        defaultCollectionId: defaultCollectionId ?? null,
        collectionUid,
        isAdmin,
        ownedCollections,
        libraryEdit,
        ...(author ? { author } : {}),
        params,
        callDepth,
        // Nested calls act for the same user, so they inherit isAdmin, the
        // owned collections, a library edit and the caller (#1454)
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
            libraryEdit,
            author,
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

    throw await this.noMethodError(entityUid, methodName, kindUid, chain, side);
  }

  /**
   * List all methods available for an entity by walking its supertype chain.
   * Methods on more-specific kinds appear first. The `inherited` flag indicates
   * whether the method is defined directly on the entity's kind or inherited.
   */
  async listMethods(
    entityUid: number,
    visibleCollections: number[],
    options: { forIndividuals?: boolean } = {},
  ): Promise<MethodInfo[]> {
    const { kindUid, chain, side } = await this.resolveDispatchChain(entityUid);
    // A kind's own menu has the kind's methods; `forIndividuals` asks for the
    // menu its individuals get instead (#1304), along the same lineage.
    if (options.forIndividuals && side !== "kind") {
      throw new Error(
        `Entity ${entityUid} is an individual, so it has no individuals: list its own methods, or its kind's (${kindUid}) with forIndividuals`,
      );
    }
    const listSide: MethodSide = options.forIndividuals ? "individual" : side;

    const methods: MethodInfo[] = [];
    const seen = new Set<string>();

    for (const ancestorUid of chain) {
      const kindMethods = await this.registry.listForKind(
        ancestorUid,
        listSide,
      );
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
    const { kindUid, chain, side } = await this.resolveDispatchChain(entityUid);

    const found = await this.findOnChain(chain, methodName, side);
    if (found) {
      return {
        entityUid,
        methodName,
        resolvedFrom: found.ancestorUid,
        chain,
        params: found.method.params,
      };
    }

    throw await this.noMethodError(entityUid, methodName, kindUid, chain, side);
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
    { author }: { author?: MethodAuthor } = {},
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
            entityService: this.entityService,
            graphService: this.graphService,
            entityRetrievalService: this.entityRetrievalService,
            entityUid,
            kindUid,
            visibleCollections,
            defaultCollectionId: defaultCollectionId ?? null,
            collectionUid,
            isAdmin,
            ownedCollections,
            ...(author ? { author } : {}),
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
                false,
                author,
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
            { author },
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
   * verdictOf), whether a step failed or not. `key` is what committing the
   * script must write (#1276, script/script-key.ts), when every step ran.
   */
  async dryRunScript(
    steps: MethodScriptStep[],
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    isAdmin = false,
    ownedCollections: number[] = [],
    {
      libraryEdit = false,
      author,
    }: { libraryEdit?: boolean; author?: MethodAuthor } = {},
  ): Promise<MethodDryRunScriptResult> {
    const script = this.parseScript(steps);
    const run = await this.graphService.runRolledBack(() =>
      this.runScript(script, {
        visibleCollections,
        defaultCollectionId,
        collectionUid,
        isAdmin,
        ownedCollections,
        libraryEdit,
        author,
      }),
    );

    // Facts that existed before the run are back after the rollback.
    const { deletedBefore } = run;
    const deletedRows = await this.readFactRows(deletedBefore);
    const rowOfDeleted = (uid: number) =>
      run.madeRows.get(uid) ?? deletedRows.get(uid);
    for (const step of run.done) {
      step.result.wouldDelete = step.deletedUids
        .map(rowOfDeleted)
        .filter((row): row is Record<string, unknown> => row !== undefined);
    }

    const { failedStep } = run;
    return {
      ok: failedStep === undefined,
      steps: run.done.map((s) => s.result),
      ...(failedStep ? { failedStep } : {}),
      wouldCreate: run.created,
      wouldDelete: deletedBefore
        .filter((uid) => deletedRows.has(uid))
        .map((uid) => deletedRows.get(uid)!),
      validation: run.validation,
      ...(run.key ? { key: run.key } : {}),
    };
  }

  /**
   * Commit a script of method calls (#1276): the same steps as its dry run
   * (runScript), in one transaction that commits only if every step ran, the
   * run's key equals the one its dry run answered (so it writes what was
   * reviewed), and Submit's check accepts what it wrote. Otherwise nothing is
   * written and the answer says why (`refused`). Cache upkeep and the
   * deletion and change announcements wait for the COMMIT (#1054).
   *
   * One script commit runs at a time; another one meanwhile is refused as
   * `busy`. A denial of the caller's access, a malformed script or a
   * reference to a later step is thrown, as for the dry run. A COMMIT that gets no answer is
   * `uncertain`: it may have been written, and a second commit would make
   * every new thing twice.
   */
  async commitScript(
    steps: MethodScriptStep[],
    key: string,
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    isAdmin = false,
    ownedCollections: number[] = [],
    {
      libraryEdit = false,
      author,
    }: { libraryEdit?: boolean; author?: MethodAuthor } = {},
  ): Promise<MethodCommitScriptResult> {
    const script = this.parseScript(steps);
    const caller: ScriptCaller = {
      visibleCollections,
      defaultCollectionId,
      collectionUid,
      isAdmin,
      ownedCollections,
      libraryEdit,
      author,
    };

    if (this.committingScript) {
      return {
        outcome: "refused",
        reason: "busy",
        message: SCRIPT_COMMIT_BUSY_MESSAGE,
      };
    }
    this.committingScript = true;

    let run: ScriptRun;
    try {
      run = await this.graphService.runCommitted(
        async () => {
          const run = await this.runScript(script, caller);
          const { failedStep, validation } = run;
          if (failedStep) {
            throw new ScriptCommitRefused(
              "failed-step",
              `Step ${failedStep.index + 1} (${failedStep.method}) failed: ${failedStep.message}. Nothing was written.`,
              { failedStep },
            );
          }
          if (run.key !== key) {
            throw new ScriptCommitRefused(
              "changed",
              "The script, or what it would write, changed since the dry run that was reviewed. Nothing was written: dry-run it again and review it.",
            );
          }
          if (!validation.valid) {
            throw new ScriptCommitRefused(
              "invalid",
              `Submit's check refuses what the script would write${validation.message ? ` (${validation.message})` : ""}. Nothing was written.`,
              { validation },
            );
          }
          return run;
        },
        { timeoutMs: SCRIPT_COMMIT_TIME_LIMIT_MS },
      );
    } catch (error) {
      if (error instanceof ScriptCommitRefused) {
        return {
          outcome: "refused",
          reason: error.reason,
          message: error.message,
          ...error.details,
        };
      }
      if (error instanceof ScopeTimeoutError) {
        return {
          outcome: "refused",
          reason: "timeout",
          message: error.message,
        };
      }
      if (error instanceof CommitOutcomeUnknownError) {
        this.logger.error(`Script commit: ${error.message}`);
        return {
          outcome: "uncertain",
          message: SCRIPT_COMMIT_UNCERTAIN_MESSAGE,
        };
      }
      throw error;
    } finally {
      this.committingScript = false;
    }

    return {
      outcome: "committed",
      steps: run.done.map(({ result, deletedUids }) => ({
        index: result.index,
        ...(result.let ? { let: result.let } : {}),
        target: result.target,
        method: result.method,
        created: result.wouldCreate,
        deleted: deletedUids,
        ...(result.values ? { values: result.values } : {}),
        ...(result.returnMap ? { returnMap: result.returnMap } : {}),
      })),
      created: run.created,
      deleted: run.deletedBefore,
      validation: run.validation,
    };
  }

  /** A script checked before anything runs: its shape, then its references. */
  private parseScript(steps: MethodScriptStep[]): MethodScriptStep[] {
    const parsed = MethodScriptSchema.safeParse(steps);
    if (!parsed.success) {
      throw new Error(`Invalid method script: ${parsed.error.message}`);
    }
    checkScriptRefs(parsed.data);
    return parsed.data;
  }

  /**
   * Run a script's steps inside the scope the caller opened: rolled back for
   * a dry run, committed for a commit (#1276), so both run the same steps the
   * same way. Every step goes through the public invoke, which joins that
   * scope.
   *
   * A step that fails stops the run and is reported in `failedStep`; a denial
   * of the caller's access is thrown. A run that reaches
   * SCRIPT_TIME_BUDGET_MS stops before its next step. Each step's created
   * rows are read right after it; its deleted rows are left to the caller
   * (`wouldDelete` is empty here), since only a dry run can read them back
   * after its rollback. The totals' created rows are netted (a fact made and
   * then deleted is in neither) and read at the end, so they show what later
   * steps did to them, then checked with Submit's check (verdictOf).
   */
  private async runScript(
    steps: MethodScriptStep[],
    caller: ScriptCaller,
  ): Promise<ScriptRun> {
    const started = this.now();
    const done: ScriptRun["done"] = [];
    let failedStep: ScriptRun["failedStep"];
    // Rows the run made, read inside the scope; a later step's delete of
    // one of them can't be read after a rollback.
    const madeRows = new Map<number, Record<string, unknown>>();
    const bindings = new Map<string, StepBinding>();

    for (let index = 0; index < steps.length; index++) {
      const step = steps[index];
      const fail = (message: string, target: number | string) => {
        failedStep = {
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
          caller.visibleCollections,
          caller.defaultCollectionId,
          caller.collectionUid,
          caller.isAdmin,
          caller.ownedCollections,
          { libraryEdit: caller.libraryEdit, author: caller.author },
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
            wouldDelete: [],
            ...(Object.keys(binding.values).length
              ? { values: binding.values }
              : {}),
            ...((resolved as any).returnMap
              ? { returnMap: (resolved as any).returnMap }
              : {}),
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // A denial is passed on as an error; a library refusal (#1340) is a
        // failed step like any other.
        if (isDenialMessage(message)) throw error;
        fail(message, target);
        break;
      }
    }

    const deleted = new Set(done.flatMap((s) => s.deletedUids));
    const netCreated = unique(done.flatMap((s) => s.createdUids)).filter(
      (uid) => !deleted.has(uid),
    );
    const rows = await this.readFactRows(netCreated);
    const created = netCreated
      .filter((uid) => rows.has(uid))
      .map((uid) => rows.get(uid)!);
    const deletedBefore = unique(done.flatMap((s) => s.deletedUids)).filter(
      (uid) => !madeRows.has(uid),
    );
    return {
      done,
      failedStep,
      madeRows,
      created,
      deletedBefore,
      validation: await this.verdictOf(created),
      ...(failedStep
        ? {}
        : {
            key: scriptKey({
              steps,
              collectionUid: caller.collectionUid,
              created,
              deletedFactUids: deletedBefore,
              mintedEntityUids: mintedInScope(),
              createdFactUids: done.flatMap((s) => s.createdUids),
            }),
          }),
    };
  }

  /**
   * What fact:submitBatch would say about a dry run's created facts (#1265):
   * Submit's own check (FactService.checkBatch) on copies of the rows. Call
   * it inside the rolled-back scope, where the new things exist with their
   * real UIDs and classifications, so every role is checked (stricter than
   * the Modelling preview, whose new things carry temp UIDs that skip the
   * role checks). The dry runs only report it; a script commit and a real
   * invoke (#1266, assertWritesAccepted) refuse on it. A check that fails
   * outright answers `valid: false` with the reason, never throws, so a dry
   * run still answers and a commit refuses (fail closed).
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
      this.logger.warn(`Submit's check failed to run: ${message}`);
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

  /** The nearest method of that name and side along a dispatch chain. */
  private async findOnChain(
    chain: number[],
    methodName: string,
    side: MethodSide,
  ): Promise<{ method: MethodDefinition; ancestorUid: number } | undefined> {
    for (const ancestorUid of chain) {
      const method = await this.registry.lookup(ancestorUid, methodName, side);
      if (method) return { method, ancestorUid };
    }
    return undefined;
  }

  /**
   * Why nothing answers `methodName` (#1304): when the method is on the chain
   * for the OTHER side, say so, so the caller sends it to the right thing.
   */
  private async noMethodError(
    entityUid: number,
    methodName: string,
    kindUid: number,
    chain: number[],
    side: MethodSide,
  ): Promise<Error> {
    const other: MethodSide = side === "kind" ? "individual" : "kind";
    if (await this.findOnChain(chain, methodName, other)) {
      return new Error(
        side === "kind"
          ? `No method "${methodName}" for a kind: it is a method of a kind's individuals, not of the kind itself. Entity ${entityUid} is a kind; send it to one of its individuals.`
          : `No method "${methodName}" for an individual: it is a method of a kind itself, not of its individuals. Entity ${entityUid} is an individual; send it to its kind (${kindUid}).`,
      );
    }
    return new Error(
      `No method "${methodName}" found in supertype chain for entity ${entityUid} (kind ${kindUid}, chain: [${chain.join(", ")}])`,
    );
  }

  /**
   * Kind or individual, for dispatch. `detect` decides for everything that
   * reaches a category; a thing in none (it throws there) dispatches along
   * its own lineage all the same (#1262), so methods mounted on "anything"
   * reach it. Undefined: a fact UID or a thing with no defining fact.
   */
  private async dispatchNatureOf(
    entityUid: number,
  ): Promise<EntityNature | undefined> {
    try {
      const detection = await this.typeDetector.detect(entityUid);
      return detection.kind === "entity" ? detection.nature : undefined;
    } catch (error) {
      const nature = await this.typeDetector.natureOf(entityUid);
      if (nature === undefined) throw error;
      return nature;
    }
  }

  /**
   * Resolve the dispatch chain for an entity.
   *
   * - Kind (has 1146 supertype): entity IS a kind, chain = lineageOf(entity) directly,
   *   side "kind" (1727 wirings)
   * - Anything else that is classified (1225), or a piece of information
   *   stored as a value (1726, #1186): `individualDispatchOf` decides the
   *   kind and chain, side "individual" (2069 wirings); other values are
   *   refused there
   */
  private async resolveDispatchChain(
    entityUid: number,
  ): Promise<{ kindUid: number; chain: number[]; side: MethodSide }> {
    const nature = await this.dispatchNatureOf(entityUid);

    if (nature !== undefined) {
      if (nature === EntityNature.KIND) {
        // Entity is a kind — walk its own supertype chain
        const chain = await this.cacheService.lineageOf(entityUid);
        return { kindUid: entityUid, chain, side: "kind" };
      }

      const dispatch = await individualDispatchOf(
        this.graphService,
        this.cacheService,
        entityUid,
      );
      if ("refusal" in dispatch) throw new Error(dispatch.refusal);
      const { kindUid, chain } = dispatch;
      return { kindUid, chain, side: "individual" };
    }

    throw new Error(
      `Entity ${entityUid} is not a classifiable entity — cannot dispatch methods`,
    );
  }
}
