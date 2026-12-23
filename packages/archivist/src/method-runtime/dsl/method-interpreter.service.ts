import { Injectable, Logger } from "@nestjs/common";
import { isDigitUid, isTempUid, isUid, Uid } from "@relica/types";
import {
  MethodContext,
  MethodResult,
  DSLBinding,
  DSLExecutableStep,
  DSLForEachStep,
  DSLGelQueryBinding,
  DSLGuardStep,
  QueryResultItem,
} from "../method-runtime.types";
import { parseMethodDSL } from "./method-dsl-parser";
import {
  PAIR_METADATA_KEYS,
  SPLIT_DEFINITION_KEY,
  STRING_METADATA_KEYS,
} from "./bracket-metadata";
import { callerScopeOf } from "../caller-scope";
import {
  ASSERT_VALIDATORS,
  callBindingFunction,
  type AssertVerdict,
} from "../native/native-registry";
import { QueryService } from "../../query/query.service";
import { GellishParser } from "../../query/GellishParser2";
import { flattenToAtoms } from "../../query/gel-parser-result-handler";
import { isVariableRef } from "../../query/gel-ir";
import { splitDefinition } from "../../fact/definition-split";

/** Well-known scalar kind UIDs for value formatting. */
const SCALAR_KIND_RATIONAL_2DEC = "928234";
const SCALAR_KIND_INTEGER = "920005";

/**
 * Resolved reference: a uid + name pair. `uid` is null for text: a `str()`
 * binding or a binding function that answers a name alone (#699, #1269),
 * which names no entity.
 */
interface ResolvedRef {
  uid: Uid | null;
  name: string;
}

/** The UID of a ref that must name a thing; a text ref names none. */
const entityUidOf = (refName: string, ref: ResolvedRef): Uid => {
  if (ref.uid === null) {
    throw new Error(
      `${refName} is text ("${ref.name}"), not a thing: it has no UID`,
    );
  }
  return ref.uid;
};

/** What a value that should have been a UID is, for an error message. */
const describe = (value: unknown): string =>
  `${typeof value}: ${typeof value === "string" ? JSON.stringify(value) : value}`;

/**
 * Whether a query names, on a positive line, a binding function's "nothing"
 * (#1315): it finds nothing, as a fact about nothing can't exist (#1395), so
 * a body can read around a thing that may be missing (unplace with no
 * coordinate system answers `removed: []`). A negated line naming one is left
 * to fail as an unresolved ref.
 */
const namesNothing = (
  binding: Extract<DSLBinding, { type: "query" | "gelQuery" }>,
  nothing: Set<string>,
): boolean => {
  if (nothing.size === 0) return false;
  const tokens =
    binding.type === "query"
      ? [binding.pattern.lh, binding.pattern.rh]
      : binding.lines
          .filter((line) => !line.trim().startsWith("!"))
          .flatMap((line) => line.split(">"));
  return tokens.some((token) => nothing.has(token.trim().replace(/^=/, "")));
};

/** The value a findOrNew binding names: its classification and its name (#1395). */
interface FindOrNewValue {
  key: string;
  classifyRelUid: Uid;
  classifyUid: Uid;
}

/**
 * Whether a fact step classifies a findOrNew value again (#1395). Two bindings
 * that name one new value share it, and each body checks `if: $class
 * not_exists` before writing the value's classification, so the second would
 * write the same fact, which Submit refuses as given twice. The first write
 * counts; later ones are skipped.
 */
const classifiesAgain = (
  value: FindOrNewValue | undefined,
  relUid: Uid,
  rhUid: Uid,
  classified: Set<string>,
): boolean => {
  if (!value) return false;
  if (relUid !== value.classifyRelUid || rhUid !== value.classifyUid)
    return false;
  if (classified.has(value.key)) return true;
  classified.add(value.key);
  return false;
};

/**
 * Generic interpreter for method DSL definitions.
 *
 * Execution flow:
 *   1. Parse DSL → bindings + steps (unified, definition-ordered)
 *   2. Resolve bindings: lookup missing names via getNames(), assign temp UIDs
 *   3. Walk steps in definition order:
 *      - Fact steps: batch consecutive facts, submit together
 *      - Deprecate steps: flush pending batch, then delete the fact
 *      - Delete steps: flush pending batch, then delete entity and all its facts
 *      - For_each steps: flush, zip collections, iterate body per item
 *   4. Return created and deleted fact UIDs
 */

/**
 * The author of a fact a method writes when nobody called it (#1454): an
 * in-process caller (a fixture, a content check, an internal write). A
 * method called by a person writes that person's username as the author
 * and their person UID as author_uid (operator decision 2026-11-24, which
 * replaced #1102's "the method wrote it").
 */
export const METHOD_AUTHOR = "system";

@Injectable()
export class MethodInterpreterService {
  private readonly logger = new Logger(MethodInterpreterService.name);

  constructor(private readonly queryService: QueryService) {}

  async execute(definition: string, ctx: MethodContext): Promise<MethodResult> {
    const parsed = parseMethodDSL(definition);

    // Phase 1: Resolve all bindings (scalar refs and query arrays)
    const queryResults = new Map<string, QueryResultItem[]>();
    const collections = new Map<string, (Uid | ResolvedRef)[]>();
    const values = new Map<string, FindOrNewValue>();
    const refs = await this.resolveBindings(
      parsed.bindings,
      ctx,
      queryResults,
      collections,
      values,
    );
    // The values whose classification this run has written (#1395).
    const classified = new Set<string>();

    // Phase 2: Prepare context for fact assembly
    const collectionUid = this.resolveCollectionUid(ctx);

    // Relation names are left to FactService (#1109): it names each fact's
    // relation by the forms' reading phrase in the invoker's collections.

    // Phase 3: Walk steps in definition order
    const createdFacts: Uid[] = [];
    const deletedFacts: Uid[] = [];
    // The deleted facts' rows, so a method can return what it deleted (#1315).
    const deletedRows: Record<string, unknown>[] = [];
    const returnMap: Record<string, Uid | Uid[]> = {};
    let firstNewEntityUid: Uid | undefined;
    let pendingFacts: Record<string, any>[] = [];

    /** Flush pending fact batch via submitBinaryFacts. */
    const flushFactBatch = async () => {
      if (pendingFacts.length === 0) return;

      // Snapshot pending facts before clearing (needed for temp→real UID mapping)
      const submittedFacts = [...pendingFacts];
      const result = await ctx.factService.submitBinaryFacts(
        pendingFacts,
        callerScopeOf(ctx),
      );
      const returnedFacts = result.facts;

      for (const f of returnedFacts) {
        createdFacts.push(f.fact_uid);
      }

      // Build temp→real UID map from submitted vs returned facts
      // submitBinaryFacts replaces temp UIDs (1–99, #1263) with real UIDs
      const tempToReal = new Map<Uid, Uid>();
      for (
        let i = 0;
        i < submittedFacts.length && i < returnedFacts.length;
        i++
      ) {
        const submitted = submittedFacts[i];
        const returned = returnedFacts[i];
        const submittedLh = submitted.lh_object_uid;
        const returnedLh = returned.lh_object_uid;
        if (submittedLh !== returnedLh && isTempUid(submittedLh)) {
          tempToReal.set(submittedLh, returnedLh);
        }
        const submittedRh = submitted.rh_object_uid;
        const returnedRh = returned.rh_object_uid;
        if (submittedRh !== returnedRh && isTempUid(submittedRh)) {
          tempToReal.set(submittedRh, returnedRh);
        }
      }

      // Update refs with real UIDs so subsequent batches use them
      if (tempToReal.size > 0) {
        for (const [, ref] of refs) {
          const realUid =
            ref.uid === null ? undefined : tempToReal.get(ref.uid);
          if (realUid !== undefined) {
            ref.uid = realUid;
          }
        }
      }

      // Capture first new entity UID from the first batch that contains one
      if (firstNewEntityUid === undefined) {
        const firstNewBinding = parsed.bindings.find((b) => b.type === "new");
        if (
          firstNewBinding &&
          firstNewBinding.type === "new" &&
          returnedFacts[0]
        ) {
          firstNewEntityUid = returnedFacts[0].lh_object_uid;
        }
      }

      pendingFacts = [];
    };

    /** Execute a single step, mutating pendingFacts/createdFacts/deletedFacts. Returns 'guard_skipped' if a guard fails at top level. */
    const executeStep = async (
      step: DSLExecutableStep,
    ): Promise<"ok" | "guard_skipped"> => {
      if (step.type === "fact") {
        // Assemble fact object with temp UIDs intact — batch handles resolution
        const lh = this.resolveStepRef(step.lhRef, refs);
        const rh = this.resolveStepRef(step.rhRef, refs);
        const lhUid = entityUidOf(step.lhRef, lh);
        const rhUid = entityUidOf(step.rhRef, rh);
        const relUid = this.resolveRelUid(step.relUid, ctx);

        if (classifiesAgain(values.get(step.lhRef), relUid, rhUid, classified))
          return "ok";

        const fact: Record<string, any> = {
          lh_object_uid: lhUid,
          lh_object_name: lh.name,
          rel_type_uid: relUid,
          rel_type_name: "",
          rh_object_uid: rhUid,
          rh_object_name: rh.name,
          collection_uid: collectionUid,
          author: ctx.author?.username ?? METHOD_AUTHOR,
          author_uid: ctx.author?.personUid ?? null,
        };

        this.applyBracketMetadata(fact, step.metadata, refs, ctx);

        pendingFacts.push(fact);
      } else if (step.type === "deprecate") {
        // Flush any pending fact batch before deprecating
        await flushFactBatch();

        // Resolve the fact UID from params or refs
        const factUid = this.resolveVarOrRef(
          step.factRef,
          ctx.params,
          ctx,
          refs,
        );
        if (!isUid(factUid)) {
          throw new Error(
            `Expected a fact UID for ${step.factRef}, got ${describe(factUid)}`,
          );
        }

        const deleteResult = await ctx.factService.deleteFact(
          factUid,
          callerScopeOf(ctx),
        );
        if (deleteResult === false) {
          throw new Error(
            `Fact ${factUid} not found for deprecation (ref: ${step.factRef})`,
          );
        }

        deletedFacts.push(factUid);
        if (deleteResult?.deletedFact)
          deletedRows.push(deleteResult.deletedFact);
      } else if (step.type === "guard") {
        // Flush any pending fact batch before evaluating guard
        await flushFactBatch();

        const passed = this.evaluateGuard(step, refs, queryResults, ctx);
        if (!passed) {
          return "guard_skipped";
        }
      } else if (step.type === "assert") {
        // Terminal semantic-validation gate. Flush pending facts first (validators
        // read the graph), resolve each arg ref to a UID, invoke the named TS
        // validator, and ABORT the whole method (throw) on an invalid verdict.
        // Unlike `guard:` (skips), a failed `assert:` is an error surfaced to the
        // caller (Portal → HTTP 422) with the validator's message.
        await flushFactBatch();

        const assertArgUids = step.args.map((ref) => {
          const value = this.resolveVarOrRef(ref, ctx.params, ctx, refs);
          if (!isUid(value)) {
            throw new Error(
              `assert: arg ${ref} did not resolve to a UID (got ${describe(value)})`,
            );
          }
          return value;
        });

        const verdict = await this.runAssertValidator(
          step.validator,
          assertArgUids,
          ctx,
        );
        if (!verdict.valid) {
          throw new Error(
            verdict.message ||
              `assert: ${step.validator}(${step.args.join(", ")}) failed`,
          );
        }
      } else if (step.type === "if") {
        // Flush any pending fact batch before evaluating condition
        await flushFactBatch();

        const passed = this.evaluateGuard(
          { type: "guard", condition: step.condition },
          refs,
          queryResults,
          ctx,
        );
        if (passed) {
          for (const bodyStep of step.body) {
            const result = await executeStep(bodyStep);
            if (result === "guard_skipped") {
              // A nested guard terminates the whole method (not just the if body).
              return "guard_skipped";
            }
          }
        }
        // On fail: body is skipped, but method execution continues with the next step.
      } else if (step.type === "delete") {
        // Flush any pending fact batch before deleting entity
        await flushFactBatch();

        // Resolve the entity UID from params or refs (refs needed for for_each loop vars)
        const entityUid = this.resolveVarOrRef(
          step.entityRef,
          ctx.params,
          ctx,
          refs,
        );
        if (!isUid(entityUid)) {
          throw new Error(
            `Expected an entity UID for ${step.entityRef}, got ${describe(entityUid)}`,
          );
        }

        const deleteResult = await ctx.entityService.deleteEntity(
          entityUid,
          callerScopeOf(ctx),
        );
        if (!deleteResult || deleteResult.result !== "success") {
          throw new Error(
            `Entity ${entityUid} could not be deleted (ref: ${step.entityRef})`,
          );
        }

        // Collect all deleted fact UIDs from the entity deletion
        if (
          deleteResult.deletedFacts &&
          Array.isArray(deleteResult.deletedFacts)
        ) {
          for (const fact of deleteResult.deletedFacts) {
            deletedFacts.push(fact.fact_uid);
            deletedRows.push(fact);
          }
        }
      } else if (step.type === "for_each") {
        // Flush pending batch before loop
        await flushFactBatch();

        await this.executeForEach(
          step,
          collections,
          refs,
          ctx,
          async (bodyStep) => executeStep(bodyStep),
          async () => flushFactBatch(),
        );
      } else if (step.type === "factCapture") {
        // Fact-capture step: create the fact AND store the resulting fact_uid in refs.
        // Flush any pending batch first so temp→real UID mapping is up to date.
        await flushFactBatch();

        const lh = this.resolveStepRef(step.lhRef, refs);
        const rh = this.resolveStepRef(step.rhRef, refs);
        const relUid = this.resolveRelUid(step.relUid, ctx);

        const fact: Record<string, any> = {
          lh_object_uid: entityUidOf(step.lhRef, lh),
          lh_object_name: lh.name,
          rel_type_uid: relUid,
          rel_type_name: "",
          rh_object_uid: entityUidOf(step.rhRef, rh),
          rh_object_name: rh.name,
          collection_uid: collectionUid,
          author: ctx.author?.username ?? METHOD_AUTHOR,
          author_uid: ctx.author?.personUid ?? null,
        };

        this.applyBracketMetadata(fact, step.metadata, refs, ctx);

        // Submit as a single-fact batch to get the real fact_uid back
        pendingFacts.push(fact);
        await flushFactBatch();

        // The last createdFact is the one we just submitted
        const capturedFactUid = createdFacts[createdFacts.length - 1];
        if (capturedFactUid !== undefined) {
          refs.set(step.varName, { uid: capturedFactUid, name: "" });
        }
      } else if (step.type === "return") {
        // Flush pending batch before resolving return refs
        await flushFactBatch();

        // A key given twice in one return: block joins its values into one
        // list (#1315: disconnect's `removed` covers both directions).
        const given = new Set<string>();
        const put = (key: string, value: Uid | Uid[]) => {
          const prev = returnMap[key];
          returnMap[key] =
            given.has(key) && prev !== undefined
              ? ([] as Uid[]).concat(prev, value)
              : value;
          given.add(key);
        };
        for (const { key, ref: refName } of step.entries) {
          const ref = refs.get(refName);
          if (ref) {
            if (ref.uid !== null) {
              put(key, ref.uid);
            } else {
              // Text (a str() binding): there is no thing to return.
              this.logger.warn(
                `Return ref ${refName} (key: ${key}) is text, not a UID`,
              );
            }
          } else if (queryResults.has(refName)) {
            const items = queryResults.get(refName)!;
            put(
              key,
              items.map((item) => item.uid),
            );
          } else if (collections.has(refName)) {
            // Destructured query halves ([$facts, $entities]) live in
            // collections, not queryResults — fact-uid halves return fact
            // refs (graph currency, #871), entity halves return entity uids.
            const col = collections.get(refName)!;
            put(
              key,
              col
                .map((item) => (typeof item === "string" ? item : item.uid))
                .filter((uid): uid is Uid => uid !== null),
            );
          } else {
            const paramVal = this.resolveVar(refName, ctx.params, ctx);
            if (isUid(paramVal)) {
              put(key, paramVal);
            } else {
              this.logger.warn(
                `Return ref ${refName} (key: ${key}) could not be resolved to a UID`,
              );
            }
          }
        }
      } else if (step.type === "call") {
        // Flush any pending facts so nested invocations see a consistent state
        await flushFactBatch();

        if (!ctx.invokeMethod) {
          throw new Error(
            `Call step requires ctx.invokeMethod to be bound (method "${step.methodName}" on ${step.targetRef}). ` +
              `Invoke via MethodRuntimeService.invoke rather than calling the interpreter directly.`,
          );
        }

        // Resolve target entity UID from the refs map (or fall back to params)
        const targetUid = this.resolveCallTargetUid(step.targetRef, refs, ctx);

        // Resolve each arg ref to a concrete value (UIDs by convention)
        const resolvedArgs: Record<string, unknown> = {};
        for (const [paramName, refName] of Object.entries(step.args)) {
          const isOptional = step.optionalArgs?.includes(paramName);
          const value = this.resolveCallArgValue(
            refName,
            paramName,
            refs,
            ctx,
            isOptional,
          );
          if (value !== undefined) {
            resolvedArgs[paramName] = value;
          }
        }
        // Text values (`key="…"`, #1270) were decoded at parse time.
        Object.assign(resolvedArgs, step.literalArgs ?? {});

        // Dispatch the nested call through the runtime — depth is incremented by the binder
        const callResult = await ctx.invokeMethod(
          targetUid,
          step.methodName,
          resolvedArgs,
          ctx.visibleCollections,
          ctx.defaultCollectionId,
          ctx.collectionUid ?? undefined,
        );

        // Merge nested fact accounting into the caller's accumulators so the
        // outer method's `createdFacts` reflects everything written under this
        // invocation (direct + nested). The callResult may come through the
        // resolution layer as { type: 'passthrough', raw } or { type: 'resolved', ... },
        // so peek at both shapes.
        const rawResult = (callResult as any)?.raw ?? callResult;
        if (rawResult?.createdFacts && Array.isArray(rawResult.createdFacts)) {
          createdFacts.push(...(rawResult.createdFacts as Uid[]));
        }
        if (rawResult?.deletedFacts && Array.isArray(rawResult.deletedFacts)) {
          deletedFacts.push(...(rawResult.deletedFacts as Uid[]));
        }
        if (Array.isArray(rawResult?.deletedRows)) {
          deletedRows.push(...rawResult.deletedRows);
        }

        // Capture returned entities into the caller's ref map
        if (step.destructuredCaptures) {
          const returnMap =
            (callResult as any)?.raw?.returnMap ?? callResult?.raw?.returnMap;
          for (const { key, varName: capVar } of step.destructuredCaptures) {
            const val = returnMap?.[key];
            if (val === undefined) {
              throw new Error(
                `Destructured capture key "${key}" not found in returnMap from "${step.methodName}". ` +
                  `Available keys: ${returnMap ? Object.keys(returnMap).join(", ") : "none"}`,
              );
            }
            const uid: Uid | undefined = Array.isArray(val) ? val[0] : val;
            // An empty list has no first item: the variable stays unbound.
            if (uid === undefined) continue;
            const names = await ctx.gellishBaseService.getNames(
              uid,
              ctx.visibleCollections,
            );
            const name = names?.[0] ?? uid;
            refs.set(capVar, { uid, name });
          }
        } else if (step.varName) {
          const capturedUid = this.extractCapturedUid(callResult);
          if (capturedUid !== undefined) {
            const names = await ctx.gellishBaseService.getNames(
              capturedUid,
              ctx.visibleCollections,
            );
            const capturedName = names?.[0] ?? capturedUid;
            refs.set(step.varName, { uid: capturedUid, name: capturedName });
          } else {
            this.logger.warn(
              `Call step for method "${step.methodName}" returned no usable UID to bind to ${step.varName}`,
            );
          }
        }
      }

      return "ok";
    };

    for (const step of parsed.steps) {
      const result = await executeStep(step);
      if (result === "guard_skipped") {
        this.logger.debug(`Guard failed — skipping remaining steps`);
        // Convert queryResults and return early
        const queryResultsObj: Record<string, QueryResultItem[]> = {};
        for (const [key, items] of queryResults) {
          queryResultsObj[key] = items;
        }
        return {
          createdFacts,
          deletedFacts,
          ...(deletedRows.length > 0 ? { deletedRows } : {}),
          entityUid: firstNewEntityUid,
          ...(Object.keys(returnMap).length > 0 ? { returnMap } : {}),
          guardSkipped: true,
          ...(queryResults.size > 0 ? { queryResults: queryResultsObj } : {}),
        };
      }
    }

    // Flush any remaining fact batch
    await flushFactBatch();

    // Convert queryResults to plain object for result
    const queryResultsObj: Record<string, QueryResultItem[]> = {};
    for (const [key, items] of queryResults) {
      queryResultsObj[key] = items;
    }

    return {
      createdFacts,
      deletedFacts,
      ...(deletedRows.length > 0 ? { deletedRows } : {}),
      entityUid: firstNewEntityUid,
      ...(Object.keys(returnMap).length > 0 ? { returnMap } : {}),
      ...(queryResults.size > 0 ? { queryResults: queryResultsObj } : {}),
    };
  }

  /**
   * Resolve which collection_uid to stamp on created facts: the caller's
   * override, else their default. Whether they may write there is decided
   * when the facts are written, from the caller's scope (#1102).
   */
  private resolveCollectionUid(ctx: MethodContext): Uid | null {
    return ctx.collectionUid ?? ctx.defaultCollectionId ?? null;
  }

  /**
   * Resolve all let bindings into a name → ResolvedRef map.
   * Auto-resolves missing name variables via getNames().
   */
  private async resolveBindings(
    bindings: DSLBinding[],
    ctx: MethodContext,
    queryResults: Map<string, QueryResultItem[]>,
    collections?: Map<string, (Uid | ResolvedRef)[]>,
    values?: Map<string, FindOrNewValue>,
  ): Promise<Map<string, ResolvedRef>> {
    const refs = new Map<string, ResolvedRef>();
    const params = ctx.params;
    // findOrNew bindings that name the same value share it (#1395): a 30 × 30
    // closet's length and width are one "30", not two things of that name.
    const valueRefs = new Map<string, ResolvedRef>();

    // Collect all UIDs that need name lookups
    const nameLookups = new Map<string, Uid>(); // nameVar → uid to look up

    for (const binding of bindings) {
      if (binding.type === "ref") {
        // Resolve UID: either a $var or a UID literal
        let uid: unknown;
        if (!binding.uidVar.startsWith("$")) {
          // UID literal, as written (e.g., "2064")
          uid = binding.uidVar;
        } else {
          uid = this.resolveVar(binding.uidVar, params, ctx);
        }

        // Optional binding: skip if param is absent
        if (uid === undefined && binding.optional) {
          // Don't add to refs — absence signals "skipped"
          continue;
        }

        if (!isUid(uid)) {
          throw new Error(
            `Expected a UID for ${binding.uidVar}, got ${describe(uid)}`,
          );
        }

        // Check if name needs auto-resolution (UID literal binding)
        if (binding.nameVar === "__auto_resolve__") {
          nameLookups.set(binding.name, uid);
          refs.set(binding.name, { uid, name: "" });
        } else {
          // Check if name var is in params
          const nameValue = this.resolveVar(binding.nameVar, params, ctx);
          if (nameValue !== undefined && typeof nameValue === "string") {
            refs.set(binding.name, { uid, name: nameValue });
          } else {
            // Need to look up the name
            nameLookups.set(binding.name, uid);
            // Store uid temporarily so we can fill in name later
            refs.set(binding.name, { uid, name: "" });
          }
        }
      } else if (binding.type === "new" || binding.type === "findOrNew") {
        // New or find-or-create entity — temp UID assigned at parse time
        refs.set(binding.name, { uid: binding.tempUid, name: "" });
      } else if (binding.type === "str") {
        // String-valued ref (#699) — no entity (uid null), name resolved below
        refs.set(binding.name, { uid: null, name: "" });
      } else if (
        binding.type === "query" ||
        binding.type === "gelQuery" ||
        binding.type === "firstElement" ||
        binding.type === "lastElement"
      ) {
        // Deferred — resolved after scalar bindings are ready
      }
    }

    // Batch-resolve all missing names
    if (nameLookups.size > 0) {
      const lookupEntries = Array.from(nameLookups.entries());
      const nameResults = await Promise.all(
        lookupEntries.map(([, uid]) =>
          ctx.gellishBaseService.getNames(uid, ctx.visibleCollections),
        ),
      );

      for (let i = 0; i < lookupEntries.length; i++) {
        const [refName] = lookupEntries[i];
        const names = nameResults[i];
        const ref = refs.get(refName)!;
        ref.name = names?.[0] ?? ref.uid ?? "";
      }
    }

    // Binding functions (#1269), before the name expressions so a str()/new()
    // can use their value: `str($speakerName's line: $opening)`.
    // The ones that answered nothing (#1315): a query naming one finds nothing.
    const nothing = new Set<string>();
    for (const binding of bindings) {
      if (binding.type !== "fn") continue;
      const args = binding.args.map((written) => {
        if (typeof written !== "string") return written.text; // "…" (#1270)
        if (/^-?\d+$/.test(written)) return Number(written);
        const optional = written.endsWith("?");
        const arg = optional ? written.slice(0, -1) : written;
        const fromParam = this.resolveVar(arg, params, ctx);
        if (fromParam !== undefined) return fromParam;
        const ref = refs.get(arg);
        if (ref) return ref;
        if (optional) return undefined;
        throw new Error(`${binding.fn}(): unresolved argument ${arg}`);
      });
      const value = await callBindingFunction(binding.fn, args, ctx);
      if (value === null) {
        // "nothing": `if: $x exists` is false (#1315)
        nothing.add(binding.name);
        continue;
      }
      refs.set(binding.name, { uid: value.uid ?? null, name: value.name });
    }

    // Resolve name expressions for new(), findOrNew(), and str() bindings
    for (const binding of bindings) {
      if (
        binding.type === "new" ||
        binding.type === "findOrNew" ||
        binding.type === "str"
      ) {
        const ref = refs.get(binding.name)!;
        ref.name = this.interpolateNameExpr(
          binding.nameExpr,
          params,
          ctx,
          refs,
        );

        // Apply scalar-kind formatting/validation for value entities
        if (
          binding.nameExpr.includes("$valueStr") &&
          params.scalarKind != null
        ) {
          if (!isUid(params.scalarKind)) {
            throw new Error(
              `Expected a UID for $scalarKind, got ${describe(params.scalarKind)}`,
            );
          }
          ref.name = this.formatScalarValue(ref.name, params.scalarKind);
        }

        // findOrNew: look up existing entity by name + classification
        if (binding.type === "findOrNew") {
          let classifyUid: unknown = this.resolveVar(
            binding.classifyVar,
            params,
            ctx,
          );
          // classifyVar may reference a ref binding (e.g. a literal UID let)
          if (classifyUid === undefined) {
            const classifyRef = refs.get(binding.classifyVar);
            if (classifyRef) classifyUid = classifyRef.uid;
          }
          if (!isUid(classifyUid)) {
            throw new Error(
              `Expected a UID for ${binding.classifyVar}, got ${describe(classifyUid)}`,
            );
          }

          // The lookup is case-insensitive, so the key is too.
          const key = `${binding.classifyRelUid}|${classifyUid}|${ref.name.toLowerCase()}`;
          values?.set(binding.name, {
            key,
            classifyRelUid: binding.classifyRelUid,
            classifyUid,
          });
          const same = valueRefs.get(key);
          if (same) {
            ref.uid = same.uid;
            ref.name = same.name;
            continue;
          }
          valueRefs.set(key, ref);

          const existingUid =
            await ctx.gellishBaseService.findEntityByClassificationAndName(
              binding.classifyRelUid,
              classifyUid,
              ref.name,
              ctx.visibleCollections,
            );

          if (existingUid != null) {
            ref.uid = existingUid;
            this.logger.debug(
              `findOrNew: reusing existing entity ${ref.uid} (name="${ref.name}", classified by ${classifyUid})`,
            );
          }
        }
      }
    }

    // A text ref names no entity either, so a query naming one finds nothing
    // (as it did when text refs carried UID 0, which no fact has).
    const noEntity = new Set(nothing);
    for (const [refName, ref] of refs) {
      if (ref.uid === null) noEntity.add(refName);
    }

    // Resolve query bindings (must run after scalar refs are resolved).
    // Ordering matters: a later query may reference a prior query's result
    // by name (fan-out multi-hop traversal — #694). We pass queryResults so
    // executeQueryBinding can look up prior-result uid collections.
    for (const binding of bindings) {
      let items: QueryResultItem[] | undefined;

      if (
        (binding.type === "query" || binding.type === "gelQuery") &&
        namesNothing(binding, noEntity)
      ) {
        items = [];
      } else if (binding.type === "query") {
        items = await this.executeQueryBinding(
          binding,
          ctx,
          refs,
          params,
          queryResults,
        );
      } else if (binding.type === "gelQuery") {
        items = await this.executeGelQueryBinding(binding, ctx, refs, params);
      }

      if (items !== undefined) {
        queryResults.set(binding.name, items);

        // Destructured query: split results into parallel typed arrays
        const destNames =
          (binding.type === "query" || binding.type === "gelQuery") &&
          binding.destructuredNames;
        if (destNames && collections) {
          const [factUidVar, entityVar] = destNames;
          const factUids: Uid[] = items.map((item) => item.factUid);
          const entities: ResolvedRef[] = items.map((item) => ({
            uid: item.uid,
            name: item.name,
          }));
          collections.set(factUidVar, factUids);
          collections.set(entityVar, entities);
        }
      }
    }

    // Resolve first() bindings (must run after query bindings populate queryResults/collections).
    for (const binding of bindings) {
      if (binding.type === "firstElement") {
        const { name, sourceRef } = binding;

        const qr = queryResults.get(sourceRef);
        if (qr !== undefined) {
          if (qr.length > 0) {
            refs.set(name, { uid: qr[0].uid, name: qr[0].name });
          }
          continue;
        }

        if (collections) {
          const col = collections.get(sourceRef);
          if (col !== undefined) {
            if (col.length > 0) {
              const first = col[0];
              if (typeof first === "string") {
                refs.set(name, { uid: first, name: first });
              } else {
                refs.set(name, { uid: first.uid, name: first.name });
              }
            }
            continue;
          }
        }

        const existing = refs.get(sourceRef);
        if (existing) {
          refs.set(name, { uid: existing.uid, name: existing.name });
        }
      }
    }

    // Resolve last() bindings (#759) — mirrors first() with [length - 1] index.
    for (const binding of bindings) {
      if (binding.type === "lastElement") {
        const { name, sourceRef } = binding;

        const qr = queryResults.get(sourceRef);
        if (qr !== undefined) {
          if (qr.length > 0) {
            refs.set(name, {
              uid: qr[qr.length - 1].uid,
              name: qr[qr.length - 1].name,
            });
          }
          continue;
        }

        if (collections) {
          const col = collections.get(sourceRef);
          if (col !== undefined) {
            if (col.length > 0) {
              const last = col[col.length - 1];
              if (typeof last === "string") {
                refs.set(name, { uid: last, name: last });
              } else {
                refs.set(name, { uid: last.uid, name: last.name });
              }
            }
            continue;
          }
        }

        const existing = refs.get(sourceRef);
        if (existing) {
          refs.set(name, { uid: existing.uid, name: existing.name });
        }
      }
    }

    return refs;
  }

  /**
   * Execute a single-line query binding by translating to GEL and dispatching
   * through the GEL pipeline. Fan-out refs (prior query results with multiple
   * UIDs) generate GEL OR blocks: `uid1 > rel > ? | uid2 > rel > ?`.
   */
  private async executeQueryBinding(
    binding: {
      type: "query";
      name: string;
      pattern: {
        lh: string;
        relUid: Uid;
        rh: string;
        relExact?: boolean;
      };
      lhNameFilter?: string;
    },
    ctx: MethodContext,
    refs: Map<string, ResolvedRef>,
    params: Record<string, unknown>,
    queryResults: Map<string, QueryResultItem[]>,
  ): Promise<QueryResultItem[]> {
    const { lh, rh } = binding.pattern;
    const relUid = this.resolveRelUid(binding.pattern.relUid, ctx);
    const lhIsWild = lh === "*";
    const rhIsWild = rh === "*";

    const resolveQueryUids = (refName: string): Uid[] => {
      const refEntry = refs.get(refName);
      if (refEntry) return [entityUidOf(refName, refEntry)];

      const qr = queryResults.get(refName);
      if (qr !== undefined) return qr.map((item) => item.uid);

      const resolved = this.resolveVar(refName, params, ctx);
      if (!isUid(resolved)) {
        throw new Error(
          `Expected a UID for query pattern ref ${refName}, got ${describe(resolved)}`,
        );
      }
      return [resolved];
    };

    const lhUids = lhIsWild ? null : resolveQueryUids(lh);
    const rhUids = rhIsWild ? null : resolveQueryUids(rh);

    if ((lhUids && lhUids.length === 0) || (rhUids && rhUids.length === 0)) {
      return [];
    }

    const lhSet = lhUids ?? [null];
    const rhSet = rhUids ?? [null];

    // Exact-match modifier (#891/#899): `=` on the relation slot suppresses
    // GEL descendant-cone expansion (GEL_SPEC §5.2b) — required whenever the
    // query result feeds a deprecate loop.
    const relToken = binding.pattern.relExact ? `=${relUid}` : relUid;

    const gelStatements: string[] = [];
    for (const lhUid of lhSet) {
      for (const rhUid of rhSet) {
        const l = lhUid ?? "?";
        const r = rhUid ?? "?";
        gelStatements.push(`${l} > ${relToken} > ${r}`);
      }
    }

    const gelString = gelStatements.join(" | ");

    this.logger.debug(`GEL query [${binding.name}]: ${gelString}`);

    const filterOptions =
      ctx.visibleCollections.length > 0
        ? { collections: ctx.visibleCollections }
        : undefined;

    const { facts } = await this.queryService.execute(gelString, filterOptions);

    // Post-query lh_object_name filter (#892): keep only facts whose lh name
    // equals the resolved [lhName=$param] string. Applied on the RAW facts —
    // the mapped items carry the variable-side name, which for a fixed-both-
    // sides pattern (e.g. `$self > 1981 > $self`) is NOT the phrase slot.
    let filteredFacts = facts;
    if (binding.lhNameFilter) {
      const filterValue = this.resolveVar(binding.lhNameFilter, params, ctx);
      if (typeof filterValue !== "string" || filterValue.length === 0) {
        throw new Error(
          `lhName filter ${binding.lhNameFilter} in query [${binding.name}] ` +
            `must resolve to a non-empty string, got ${typeof filterValue}: ${filterValue}`,
        );
      }
      filteredFacts = facts.filter(
        (f: any) => f.lh_object_name === filterValue,
      );
    }

    return this.mapGelFactsToQueryResults(gelString, filteredFacts);
  }

  /**
   * Execute a block-form GEL query binding through the GEL pipeline.
   *
   * 1. Resolve DSL $refs in each line to UIDs
   * 2. Join lines into a GEL string
   * 3. Dispatch to QueryService.execute()
   * 4. Map facts[] → QueryResultItem[] using the variable side of the last positive statement
   */
  private async executeGelQueryBinding(
    binding: DSLGelQueryBinding,
    ctx: MethodContext,
    refs: Map<string, ResolvedRef>,
    params: Record<string, unknown>,
  ): Promise<QueryResultItem[]> {
    const gelLines = binding.lines.map((line) =>
      this.translateDSLLineToGEL(line, refs, params, ctx),
    );
    const gelString = gelLines.join("\n");

    this.logger.debug(
      `GEL query [${binding.name}]: ${gelString.replace(/\n/g, " | ")}`,
    );

    const filterOptions =
      ctx.visibleCollections.length > 0
        ? { collections: ctx.visibleCollections }
        : undefined;

    const { facts } = await this.queryService.execute(gelString, filterOptions);

    return this.mapGelFactsToQueryResults(gelString, facts);
  }

  /**
   * Translate a single DSL query line to GEL syntax.
   *
   * Handles: $refName → resolved UID, * → ?, ?N → ?N, !prefix → !prefix
   */
  private translateDSLLineToGEL(
    line: string,
    refs: Map<string, ResolvedRef>,
    params: Record<string, unknown>,
    ctx: MethodContext,
  ): string {
    // Preserve negation prefix
    let prefix = "";
    let body = line;
    if (body.startsWith("!")) {
      prefix = "!";
      body = body.slice(1).trim();
    }

    const parts = body.split(">").map((s) => s.trim());
    if (parts.length !== 3) {
      throw new Error(
        `GEL query line must have 3 parts (LH > REL > RH): ${line}`,
      );
    }

    const translated = parts.map((token) =>
      this.translateDSLToken(token, refs, params, ctx),
    );

    return `${prefix}${translated[0]} > ${translated[1]} > ${translated[2]}`;
  }

  private translateDSLToken(
    token: string,
    refs: Map<string, ResolvedRef>,
    params: Record<string, unknown>,
    ctx: MethodContext,
  ): string {
    if (token === "*") return "?";
    if (/^\?\d*$/.test(token)) return token;
    // A UID as written: digits, or a `#` number
    if (isUid(token as unknown)) return token;
    // Exact-match prefix (#891): `=UID` / `=$ref` — passed through to GEL,
    // which matches the UID without descendant-cone expansion. Only valid on
    // concrete positions (a wildcard/placeholder has no UID to pin).
    if (token.startsWith("=")) {
      const inner = this.translateDSLToken(
        token.slice(1).trim(),
        refs,
        params,
        ctx,
      );
      if (!isUid(inner as unknown)) {
        throw new Error(
          `Exact-match prefix "=" requires a concrete UID or $ref, got: ${token}`,
        );
      }
      return `=${inner}`;
    }
    if (token.startsWith("$")) {
      const ref = refs.get(token);
      if (ref) return entityUidOf(token, ref);

      const val = this.resolveVar(token, params, ctx);
      if (isUid(val)) return val;

      throw new Error(`Cannot resolve DSL ref ${token} to a GEL UID`);
    }
    throw new Error(`Unrecognized GEL token in query line: ${token}`);
  }

  /**
   * Map GEL pipeline facts[] to QueryResultItem[].
   *
   * Parses the GEL string to find the last positive statement, determines
   * which side (lh or rh) holds the variable, and extracts that side.
   */
  private mapGelFactsToQueryResults(
    gelString: string,
    facts: any[],
  ): QueryResultItem[] {
    // Parse the GEL string to inspect the IR for variable positions
    const parser = new GellishParser();
    const ir = parser.parse(gelString);
    const atoms = flattenToAtoms(ir);

    // Find the last non-negated atom (the result statement)
    let resultAtom = atoms[atoms.length - 1];
    for (let i = atoms.length - 1; i >= 0; i--) {
      if (!atoms[i].negate) {
        resultAtom = atoms[i];
        break;
      }
    }

    // Determine which side has a variable
    const lhIsVar = isVariableRef(resultAtom.lh);
    const rhIsVar = isVariableRef(resultAtom.rh);

    // Default to rh side (most common: $entity > rel > ?result)
    const useRh = rhIsVar || !lhIsVar;

    return facts.map((f: any) => ({
      uid: useRh ? f.rh_object_uid : f.lh_object_uid,
      name: String((useRh ? f.rh_object_name : f.lh_object_name) ?? ""),
      factUid: f.fact_uid,
    }));
  }

  /**
   * Evaluate a guard condition. Returns true if the guard passes.
   *
   * For 'exists' conditions:
   *   - Checks scalar refs map: passes if ref exists
   *   - Checks queryResults map: passes if ref exists and array.length > 0
   */
  /**
   * Dispatch a named TS validator invoked from the DSL via `assert:`. Returns a
   * verdict `{ valid, message? }`; the interpreter throws (aborts the method) on
   * an invalid verdict. New validated-mutation methods register a case here.
   */
  private async runAssertValidator(
    name: string,
    argUids: Uid[],
    ctx: MethodContext,
  ): Promise<AssertVerdict> {
    const validator = ASSERT_VALIDATORS[name];
    if (!validator) {
      throw new Error(`Unknown assert validator: ${name}`);
    }
    return validator(ctx, argUids);
  }

  private evaluateGuard(
    step: DSLGuardStep,
    refs: Map<string, ResolvedRef>,
    queryResults: Map<string, QueryResultItem[]>,
    ctx?: MethodContext,
  ): boolean {
    const { condition } = step;

    if (condition.kind === "exists" || condition.kind === "not_exists") {
      const invert = condition.kind === "not_exists";

      // Check queryResults first (query bindings produce arrays)
      const qr = queryResults.get(condition.ref);
      if (qr !== undefined) {
        return qr.length > 0 !== invert;
      }

      // Check scalar refs
      const ref = refs.get(condition.ref);
      if (ref !== undefined) return !invert;

      // Check params (for guards on method params like $startTime)
      if (ctx) {
        const paramName = condition.ref.startsWith("$")
          ? condition.ref.slice(1)
          : condition.ref;
        const paramVal = ctx.params[paramName];
        return (paramVal != null && paramVal !== "") !== invert;
      }

      return invert;
    }

    if (condition.kind === "numeric" || condition.kind === "not_numeric") {
      const invert = condition.kind === "not_numeric";

      // Numeric guards test the RAW param value — a resolved ref is already a
      // UID, so coercibility only makes sense on the incoming string (#859).
      let raw: unknown;
      if (ctx) {
        const paramName = condition.ref.startsWith("$")
          ? condition.ref.slice(1)
          : condition.ref;
        raw = ctx.params[paramName];
      }

      const coercible =
        raw != null && String(raw).trim() !== "" && !isNaN(Number(raw));
      return coercible !== invert;
    }

    if (condition.kind === "gte") {
      // Ordering guard tests the RAW param values (same rule as numeric, #859):
      // resolved refs are UIDs, so ordering only means anything on the incoming
      // scalars (#1015 setDeadline: guard: $dueMs gte $fromMs). Either side
      // uncoercible or absent → fail (skip); an unordered pair is never a pass.
      if (!ctx) return false;
      const rawOf = (r: string): unknown =>
        ctx.params[r.startsWith("$") ? r.slice(1) : r];
      const left = rawOf(condition.ref);
      const right = rawOf(condition.compareRef);
      const coercibleVal = (v: unknown): boolean =>
        v != null && String(v).trim() !== "" && !isNaN(Number(v));
      if (!coercibleVal(left) || !coercibleVal(right)) return false;
      return Number(left) >= Number(right);
    }

    throw new Error(`Unknown guard condition kind: ${(condition as any).kind}`);
  }

  /**
   * Resolve a $variable from params or context.
   * Context provides: $entityUid, $kindUid
   */
  /**
   * Expand a fact step's bracket metadata onto the fact (both fact-building
   * sites use this). A string key's `$x` is a param, else a binding's name
   * (e.g. a `str()` binding), so a method can compose the text it writes.
   */
  private applyBracketMetadata(
    fact: Record<string, any>,
    metadata: Record<string, string>,
    refs: Map<string, ResolvedRef>,
    ctx: MethodContext,
  ): void {
    for (const [key, refName] of Object.entries(metadata)) {
      const pairDef = PAIR_METADATA_KEYS[key];
      if (pairDef) {
        const metaRef = refs.get(refName);
        if (metaRef) {
          fact[pairDef.uidField] = metaRef.uid;
          fact[pairDef.nameField] = metaRef.name;
        }
        continue;
      }

      const stringColumns = STRING_METADATA_KEYS[key];
      if (!stringColumns && key !== SPLIT_DEFINITION_KEY) continue;

      const raw =
        this.resolveVar(refName, ctx.params, ctx) ?? refs.get(refName)?.name;
      if (raw == null) continue;
      const value = String(raw).trim();
      if (value === "") continue;

      if (key === SPLIT_DEFINITION_KEY) {
        Object.assign(
          fact,
          splitDefinition(value, String(fact.rh_object_name ?? "")),
        );
        continue;
      }
      for (const col of stringColumns) {
        fact[col] = value;
      }
    }
  }

  private resolveVar(
    varName: string,
    params: Record<string, unknown>,
    ctx: MethodContext,
  ): unknown {
    const name = varName.slice(1); // strip $

    // Check params first
    if (name in params) {
      return params[name];
    }

    // Check context
    if (name === "entityUid") return ctx.entityUid;
    if (name === "kindUid") return ctx.kindUid;

    return undefined;
  }

  /**
   * Resolve a DSL fact-step / query-binding relation UID.
   *
   * A UID literal → passes through as written.
   * `$paramName` → looked up in `ctx.params`; its value must be a UID (text).
   *
   * Throws a descriptive error if the referenced param is missing, null, or
   * not a UID: a JSON number is refused, never converted. See DSLv2b (#688).
   */
  private resolveRelUid(relUid: Uid | string, ctx: MethodContext): Uid {
    if (!relUid.startsWith("$")) return relUid;
    const paramName = relUid.slice(1);
    const value = ctx.params[paramName];
    if (value == null) {
      throw new Error(
        `Method parameter '${paramName}' required for relation UID but not provided`,
      );
    }
    if (!isDigitUid(value)) {
      throw new Error(
        `Method parameter '${paramName}' for relation UID must be a UID (digits, as text), got ${describe(value)}`,
      );
    }
    return value;
  }

  /**
   * Interpolate a name expression like "$entityName-$aspectKindName".
   * Resolves $vars from params, context, or resolved refs.
   */
  private interpolateNameExpr(
    expr: string,
    params: Record<string, unknown>,
    ctx: MethodContext,
    refs: Map<string, ResolvedRef>,
  ): string {
    return expr.replace(/\$(\w+)/g, (_, varName) => {
      // Check params
      if (varName in params) {
        return String(params[varName]);
      }

      // Check context
      if (varName === "entityUid") return ctx.entityUid;
      if (varName === "kindUid") return ctx.kindUid;

      // Check if it matches a resolved ref's name (e.g., $entityName from $entityRef)
      // Walk refs to find one whose nameVar matches
      // For name expressions, the var typically comes from a ref binding's resolved name
      for (const [, ref] of refs) {
        if (ref.name && varName.endsWith("Name")) {
          // Try to match: if there's a ref whose uidVar corresponds to this nameVar
          // e.g., $entityName → look for ref with uidVar=$entityUid
          const uidVarName = varName.replace(/Name$/, "Uid");
          if (uidVarName in params || uidVarName === "entityUid") {
            const uid =
              uidVarName === "entityUid" ? ctx.entityUid : params[uidVarName];
            if (ref.uid === uid) {
              return ref.name;
            }
          }
        }
      }

      // A text binding (str(), a binding function like firstWords, #1269):
      // its value. Entity refs keep the *Name convention above.
      const textRef = refs.get(`$${varName}`);
      if (textRef && textRef.uid === null && textRef.name) return textRef.name;

      return varName; // fallback: use the var name as-is
    });
  }

  /**
   * Format a value string according to its scalar kind.
   * - 928234 (rational, 2 decimals): format to 2 decimal places
   * - 920005 (integer): validate whole number, reject decimals
   * - Other kinds: pass through unchanged
   */
  private formatScalarValue(value: string, scalarKindUid: Uid): string {
    const num = Number(value);
    if (isNaN(num)) {
      throw new Error(`Invalid numeric value: "${value}"`);
    }

    switch (scalarKindUid) {
      case SCALAR_KIND_RATIONAL_2DEC:
        return num.toFixed(2);

      case SCALAR_KIND_INTEGER:
        if (!Number.isInteger(num)) {
          throw new Error(
            `Integer scalar kind (${SCALAR_KIND_INTEGER}) requires a whole number, got "${value}"`,
          );
        }
        return String(num);

      default:
        return value;
    }
  }

  /**
   * Resolve a step's $ref to a uid/name pair.
   * Temp UIDs (1-99 from new() bindings) are kept as-is — the batch
   * submission handles consistent temp UID → real UID resolution.
   */
  private resolveStepRef(
    refName: string,
    refs: Map<string, ResolvedRef>,
  ): ResolvedRef {
    const ref = refs.get(refName);
    if (!ref) {
      throw new Error(`Unresolved reference: ${refName}`);
    }
    return ref;
  }

  /**
   * Resolve the target entity UID for a call step. Falls back to params
   * (for cases where the target is passed in as a method parameter).
   */
  private resolveCallTargetUid(
    targetRef: string,
    refs: Map<string, ResolvedRef>,
    ctx: MethodContext,
  ): Uid {
    const refEntry = refs.get(targetRef);
    if (refEntry) return entityUidOf(targetRef, refEntry);

    const fromParam = this.resolveVar(targetRef, ctx.params, ctx);
    if (isUid(fromParam)) return fromParam;

    throw new Error(`Unresolved call target ref: ${targetRef}`);
  }

  /**
   * Resolve a call step's arg value. Arg values are always $refs that
   * resolve to either a bound ref (use uid) or a param (use directly).
   *
   * String-valued refs from `str()` bindings (#699) carry their value in
   * `name` and have no uid (null) — pass `name` through as the
   * callee's param so dynamic name composition flows across invoke boundaries.
   */
  private resolveCallArgValue(
    refName: string,
    paramName: string,
    refs: Map<string, ResolvedRef>,
    ctx: MethodContext,
    optional?: boolean,
  ): unknown {
    // Bare UID literal (e.g. an @{N} seed token resolved to a permanent UID —
    // #790/#821): the UID as written. A `$ref` starts with `$`, which no UID does.
    if (!refName.startsWith("$")) return refName;

    const refEntry = refs.get(refName);
    if (refEntry) {
      if (refEntry.uid === null) return refEntry.name;
      return refEntry.uid;
    }

    const fromParam = this.resolveVar(refName, ctx.params, ctx);
    if (fromParam !== undefined) return fromParam;

    if (optional) return undefined;

    throw new Error(
      `Unresolved call arg ref ${refName} for param "${paramName}"`,
    );
  }

  /**
   * Pull the first usable captured UID out of a ResolvedResult.
   * Prefers `entities[0]` (hydrated); falls back to first value in `raw.returnMap`.
   */
  private extractCapturedUid(
    result: import("../resolution/resolution.types").ResolvedResult,
  ): Uid | undefined {
    if (result.type === "resolved" && result.entities.length > 0) {
      return result.entities[0].uid;
    }
    if (result.raw.returnMap) {
      const firstVal = Object.values(result.raw.returnMap)[0];
      if (firstVal !== undefined) {
        return Array.isArray(firstVal) ? firstVal[0] : firstVal;
      }
    }
    return undefined;
  }

  /**
   * Resolve a $variable from params, context, or refs (for scalars bound by for_each).
   * Used by deprecate steps that may reference loop-bound scalar variables.
   */
  private resolveVarOrRef(
    varName: string,
    params: Record<string, unknown>,
    ctx: MethodContext,
    refs: Map<string, ResolvedRef>,
  ): unknown {
    // Try params/context first
    const fromVar = this.resolveVar(varName, params, ctx);
    if (fromVar !== undefined) return fromVar;

    // Try refs (for_each binds a fact UID as a ref with uid = the fact UID)
    const ref = refs.get(varName);
    if (ref) return ref.uid;

    return undefined;
  }

  /**
   * Execute a for_each step: zip-iterate over parallel collections.
   *
   * For each iteration:
   *   - Bind loop vars: fact UIDs (text) go into refs as { uid, name: uid },
   *     ResolvedRefs go into refs directly
   *   - Execute body steps
   *   - Guard failure skips remaining body for that item, not the whole loop
   *   - Clean up loop var bindings after each iteration
   */
  private async executeForEach(
    step: DSLForEachStep,
    collections: Map<string, (Uid | ResolvedRef)[]>,
    refs: Map<string, ResolvedRef>,
    ctx: MethodContext,
    executeStep: (step: DSLExecutableStep) => Promise<"ok" | "guard_skipped">,
    flushFactBatch: () => Promise<void>,
  ): Promise<void> {
    // Look up all collections (query results first, then fall back to params)
    const resolvedCollections: (Uid | ResolvedRef)[][] = [];
    for (const colName of step.collections) {
      let col = collections.get(colName);
      if (!col) {
        // Fall back to ctx.params — allows for_each over array params
        const paramName = colName.startsWith("$") ? colName.slice(1) : colName;
        const paramVal = ctx.params[paramName];
        if (paramName in ctx.params && !Array.isArray(paramVal)) {
          // Param declared but not an array (undefined/null/scalar) — treat as empty collection
          col = [];
        } else if (Array.isArray(paramVal)) {
          // An array param lists things: each item a UID (text) or a
          // `{uid, name}`. Batch-resolve names for the UIDs so fact steps get
          // proper entity names.
          const uids: Uid[] = paramVal.filter(isUid);
          const nameMap = new Map<Uid, string>();
          if (uids.length > 0 && ctx.gellishBaseService) {
            const nameResults = await Promise.all(
              uids.map((uid) =>
                ctx.gellishBaseService.getNames(uid, ctx.visibleCollections),
              ),
            );
            for (let i = 0; i < uids.length; i++) {
              const names = nameResults[i];
              nameMap.set(uids[i], names?.[0] ?? uids[i]);
            }
          }
          col = paramVal.map((item, index): ResolvedRef => {
            if (isUid(item)) {
              return { uid: item, name: nameMap.get(item) ?? item };
            }
            if (typeof item === "object" && item !== null && "uid" in item) {
              return item as ResolvedRef;
            }
            throw new Error(
              `for_each: item ${index + 1} of ${colName} must be a UID, got ${describe(item)}`,
            );
          });
        }
      }
      if (!col) {
        throw new Error(`for_each collection not found: ${colName}`);
      }
      resolvedCollections.push(col);
    }

    // Determine iteration count (shortest collection)
    const iterCount = Math.min(...resolvedCollections.map((c) => c.length));

    // Save any existing bindings that loop vars would shadow
    const savedRefs = new Map<string, ResolvedRef | undefined>();
    for (const loopVar of step.loopVars) {
      savedRefs.set(loopVar, refs.get(loopVar));
    }

    try {
      for (let i = 0; i < iterCount; i++) {
        // Bind loop variables for this iteration
        for (let v = 0; v < step.loopVars.length; v++) {
          const loopVar = step.loopVars[v];
          const value = resolvedCollections[v][i];

          if (typeof value === "string") {
            // A fact UID — bind as a ref with uid = value
            refs.set(loopVar, { uid: value, name: value });
          } else {
            // ResolvedRef (e.g., entity)
            refs.set(loopVar, value);
          }
        }

        // Execute body steps
        for (const bodyStep of step.body) {
          const result = await executeStep(bodyStep);
          if (result === "guard_skipped") {
            // Guard inside for_each: skip remaining body for this item only
            this.logger.debug(
              `Guard failed inside for_each iteration ${i} — skipping to next item`,
            );
            break;
          }
        }

        // Flush any pending facts from this iteration
        await flushFactBatch();
      }
    } finally {
      // Restore original bindings
      for (const [loopVar, saved] of savedRefs) {
        if (saved === undefined) {
          refs.delete(loopVar);
        } else {
          refs.set(loopVar, saved);
        }
      }
    }
  }
}
