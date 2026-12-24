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
import { Uid } from "@relica/types";

export const MAX_CALL_DEPTH = 10;

export const SCRIPT_TIME_BUDGET_MS = 90_000;

export const INVOKE_TIME_LIMIT_MS = SCRIPT_TIME_BUDGET_MS + 15_000;

export const SCRIPT_COMMIT_TIME_LIMIT_MS = 105_000;

export const SCRIPT_COMMIT_BUSY_MESSAGE =
  "Another script is being committed. Nothing was written: try again in a minute.";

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
  entityUid: Uid;
  methodName: string;
  resolvedFrom: Uid;
  chain: Uid[];
  params: {
    name: string;
    type: string;
    required: boolean;
    description?: string;
  }[];
}

const unique = (uids: Uid[]): Uid[] => [...new Set(uids)];

interface ScriptCaller {
  visibleCollections: Uid[];
  defaultCollectionId?: Uid | null;
  collectionUid?: Uid;
  isAdmin: boolean;
  ownedCollections: Uid[];
  libraryEdit?: boolean;
  author?: MethodAuthor;
}

interface ScriptRun {
  done: {
    result: MethodScriptStepResult;
    createdUids: Uid[];
    deletedUids: Uid[];
  }[];
  failedStep?: MethodDryRunScriptResult["failedStep"];
  madeRows: Map<Uid, Record<string, unknown>>;
  created: Record<string, unknown>[];
  deletedBefore: Uid[];
  validation: DryRunValidation;
  key?: string;
}

@Injectable()
export class MethodRuntimeService {
  private readonly logger = new Logger(MethodRuntimeService.name);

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
    @Optional()
    private readonly entityRetrievalService?: EntityRetrievalService,
  ) {}

  async getMethodDefKindUid(): Promise<Uid> {
    return this.registry.resolveMethodDefKindUid();
  }

  /**
   * Runs a method on an entity and answers what it returned. All or nothing:
   * when it fails, takes too long, or would write a fact Submit's check
   * refuses, nothing is written. Inside a dry run or a script it writes only as
   * that run does.
   * @throws MethodWritesRefused with the reasons, when the check refuses
   */
  async invoke(
    entityUid: Uid,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: Uid[],
    defaultCollectionId?: Uid | null,
    collectionUid?: Uid,
    isAdmin = false,
    ownedCollections: Uid[] = [],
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
        verify: (resolved) =>
          this.assertWritesAccepted(resolved, visibleCollections),
      },
    );
  }

  /**
   * Throws MethodWritesRefused if Submit's check refuses a fact this run made and
   * kept, or can't run.
   */
  private async assertWritesAccepted(
    resolved: ResolvedResult,
    visible: Uid[],
  ): Promise<void> {
    const raw: any = (resolved as any)?.raw ?? resolved;
    const uids = unique(raw?.createdFacts ?? []);
    const rows = await this.readFactRows(uids);
    const created = uids
      .filter((uid) => rows.has(uid))
      .map((uid) => rows.get(uid)!);
    const validation = await this.verdictOf(created, visible);
    if (!validation.valid) throw new MethodWritesRefused(validation);
  }

  /**
   * Runs a method as `invoke` does, and answers the facts it made as whole rows
   * too.
   */
  async invokeWithFactDetails(
    entityUid: Uid,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: Uid[],
    defaultCollectionId?: Uid | null,
    collectionUid?: Uid,
    isAdmin = false,
    ownedCollections: Uid[] = [],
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
    const rawResult: any = (resolved as any).raw ?? resolved;
    const createdFactRows = await this.hydrateFactRows(
      rawResult.createdFacts ?? [],
    );
    return { ...resolved, createdFactRows };
  }

  private async hydrateFactRows(
    uids: Uid[],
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
   * Runs a method on an entity, in the scope its caller opened, and answers
   * what it returned.
   * @throws if nothing answers the name, or method calls are nested too deep
   */
  private async _invoke(
    entityUid: Uid,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: Uid[],
    defaultCollectionId: Uid | null | undefined,
    collectionUid: Uid | undefined,
    callDepth: number,
    isAdmin: boolean,
    ownedCollections: Uid[] = [],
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
   * Lists the methods an entity answers to, those of the nearest kind first,
   * each marked as its own kind's or inherited. With `forIndividuals`, those
   * that a kind's individuals answer to.
   * @throws if an individual is asked for its individuals' methods
   */
  async listMethods(
    entityUid: Uid,
    visibleCollections: Uid[],
    options: { forIndividuals?: boolean } = {},
  ): Promise<MethodInfo[]> {
    const { kindUid, chain, side } = await this.resolveDispatchChain(entityUid);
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
   * Answers which method a name would run on an entity, the kind that defines
   * it and the parameters it takes. Runs nothing.
   * @throws if nothing answers the name
   */
  async resolve(
    entityUid: Uid,
    methodName: string,
    visibleCollections: Uid[],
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
   * Answers what a method would write, delete and return, and Submit's verdict on
   * what it would write. Writes nothing. A fact the run makes and then deletes is in
   * neither list. `dslOverride` runs that body instead of the stored one.
   */
  async dryRunInvoke(
    entityUid: Uid,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: Uid[],
    defaultCollectionId?: Uid | null,
    collectionUid?: Uid,
    dslOverride?: string,
    isAdmin = false,
    ownedCollections: Uid[] = [],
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

        const rawResult: any = (resolved as any).raw ?? resolved;
        const created = await this.hydrateFactRows(
          unique(rawResult.createdFacts ?? []),
        );
        return {
          returnMap: (resolved as any).returnMap ?? rawResult.returnMap,
          wouldCreate: created,
          deletedUids: unique(rawResult.deletedFacts ?? []),
          validation: await this.verdictOf(created, visibleCollections),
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
   * Answers what a list of method calls, run as one, would write, delete and
   * return, and Submit's verdict on what it would write. Writes nothing. Each
   * step sees what the earlier ones made, and may use what they returned. A
   * step that fails, or running out of time, stops the run and is part of the
   * answer. When every step ran, the answer has the key that commits the
   * script.
   * @throws if the script is malformed, or the caller may not do what a step
   * does
   */
  async dryRunScript(
    steps: MethodScriptStep[],
    visibleCollections: Uid[],
    defaultCollectionId?: Uid | null,
    collectionUid?: Uid,
    isAdmin = false,
    ownedCollections: Uid[] = [],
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

    const { deletedBefore } = run;
    const deletedRows = await this.readFactRows(deletedBefore);
    const rowOfDeleted = (uid: Uid) =>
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
   * Runs a script that was dry-run and commits it, all or nothing: only when
   * every step ran, what it wrote is what `key` stands for, and Submit's check
   * accepts it. Otherwise nothing is written, and the answer says why; while
   * another script is being committed, that is `busy`. `uncertain` means it may
   * have been written: committing it again could then make everything twice.
   * @throws if the script is malformed, or the caller may not do what a step
   * does
   */
  async commitScript(
    steps: MethodScriptStep[],
    key: string,
    visibleCollections: Uid[],
    defaultCollectionId?: Uid | null,
    collectionUid?: Uid,
    isAdmin = false,
    ownedCollections: Uid[] = [],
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

  /**
   * Answers a script whose shape and references are sound.
   * @throws if either isn't
   */
  private parseScript(steps: MethodScriptStep[]): MethodScriptStep[] {
    const parsed = MethodScriptSchema.safeParse(steps);
    if (!parsed.success) {
      throw new Error(`Invalid method script: ${parsed.error.message}`);
    }
    checkScriptRefs(parsed.data);
    return parsed.data;
  }

  /**
   * Runs a script's steps in the scope the caller opened, each step seeing what the
   * earlier ones wrote. A step that fails stops the run and is answered as
   * `failedStep`; so does reaching the time budget. Answers the net facts made and
   * deleted, and Submit's verdict on those made.
   * @throws if the caller may not do what a step does
   */
  private async runScript(
    steps: MethodScriptStep[],
    caller: ScriptCaller,
  ): Promise<ScriptRun> {
    const started = this.now();
    const done: ScriptRun["done"] = [];
    let failedStep: ScriptRun["failedStep"];
    const madeRows = new Map<Uid, Record<string, unknown>>();
    const bindings = new Map<string, StepBinding>();

    for (let index = 0; index < steps.length; index++) {
      const step = steps[index];
      const fail = (message: string, target: Uid | string) => {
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

      let target: Uid | string = step.target;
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
      validation: await this.verdictOf(created, caller.visibleCollections),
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
   * Answers what Submit would say about facts this run made, for a caller who sees
   * `visible`. Never throws: a check that can't run answers `valid: false` with the
   * reason.
   */
  private async verdictOf(
    rows: Record<string, unknown>[],
    visible: Uid[],
  ): Promise<DryRunValidation> {
    if (rows.length === 0) {
      return { valid: true, validationErrors: [], checked: 0 };
    }
    try {
      const check = await this.factService.checkBatch(
        rows.map((row) => ({ ...row })),
        visible,
      );
      return {
        ...check,
        validationErrors: check.validationErrors.map((error) => ({
          ...error,
          fact_uid: rows[error.index]?.fact_uid as Uid,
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

  /** Answers the time that a script's budget is measured by. */
  now: () => number = () => Date.now();

  /**
   * Answers facts as whole rows, by UID. One that doesn't exist is left out.
   */
  private async readFactRows(
    uids: Uid[],
  ): Promise<Map<Uid, Record<string, unknown>>> {
    const rows = new Map<Uid, Record<string, unknown>>();
    if (uids.length === 0) return rows;
    const result = await this.graphService.execQuery<
      Record<string, unknown> & { fact_uid: Uid }
    >("SELECT * FROM facts WHERE fact_uid = ANY($1::text[])", [uids] as any);
    for (const row of result) rows.set(row.fact_uid, row);
    return rows;
  }

  /**
   * Answers the method of this name and side on the nearest kind of a chain
   * that has one, and that kind.
   */
  private async findOnChain(
    chain: Uid[],
    methodName: string,
    side: MethodSide,
  ): Promise<{ method: MethodDefinition; ancestorUid: Uid } | undefined> {
    for (const ancestorUid of chain) {
      const method = await this.registry.lookup(ancestorUid, methodName, side);
      if (method) return { method, ancestorUid };
    }
    return undefined;
  }

  /**
   * Answers the error for a name that no method answers to. When the name is a
   * method of the other side, a kind's own or its individuals', it says where
   * to send it.
   */
  private async noMethodError(
    entityUid: Uid,
    methodName: string,
    kindUid: Uid,
    chain: Uid[],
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
   * Answers whether an entity takes methods as a kind or as an individual, one
   * in no category included; undefined for a fact.
   * @throws if no fact says what the entity is
   */
  private async dispatchNatureOf(
    entityUid: Uid,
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
   * Answers the kind an entity takes its methods from, the kinds to look for
   * one on, nearest first, and whose methods it takes: a kind's own, or an
   * individual's.
   * @throws for a fact, and for a value that takes no methods
   */
  private async resolveDispatchChain(
    entityUid: Uid,
  ): Promise<{ kindUid: Uid; chain: Uid[]; side: MethodSide }> {
    const nature = await this.dispatchNatureOf(entityUid);

    if (nature !== undefined) {
      if (nature === EntityNature.KIND) {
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
