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

const SCALAR_KIND_RATIONAL_2DEC = "928234";
const SCALAR_KIND_INTEGER = "920005";

interface ResolvedRef {
  uid: Uid | null;
  name: string;
}

/**
 * Answers the UID a name in a method body stands for.
 * @throws if it stands for text, not an entity
 */
const entityUidOf = (refName: string, ref: ResolvedRef): Uid => {
  if (ref.uid === null) {
    throw new Error(
      `${refName} is text ("${ref.name}"), not a thing: it has no UID`,
    );
  }
  return ref.uid;
};

/** Answers how an error message shows a value that should have been a UID. */
const describe = (value: unknown): string =>
  `${typeof value}: ${typeof value === "string" ? JSON.stringify(value) : value}`;

/**
 * Answers whether a query must come back empty: one of its positive lines names
 * a value that stands for no entity.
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

interface FindOrNewValue {
  key: string;
  classifyRelUid: Uid;
  classifyUid: Uid;
}

/**
 * Answers whether a fact would repeat a classification this run already gave
 * the same new entity. The first time, records it in `classified`.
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

export const METHOD_AUTHOR = "system";

@Injectable()
export class MethodInterpreterService {
  private readonly logger = new Logger(MethodInterpreterService.name);

  constructor(private readonly queryService: QueryService) {}

  /**
   * Runs a method body for its caller, and answers what it wrote, deleted and
   * returned.
   * @throws if the body doesn't parse, a value it needs is missing, an `assert:`
   * fails, or the caller may not do what a step does
   */
  async execute(definition: string, ctx: MethodContext): Promise<MethodResult> {
    const parsed = parseMethodDSL(definition);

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
    const classified = new Set<string>();

    const collectionUid = this.resolveCollectionUid(ctx);

    const createdFacts: Uid[] = [];
    const deletedFacts: Uid[] = [];
    const deletedRows: Record<string, unknown>[] = [];
    const returnMap: Record<string, Uid | Uid[]> = {};
    let firstNewEntityUid: Uid | undefined;
    let pendingFacts: Record<string, any>[] = [];

    const flushFactBatch = async () => {
      if (pendingFacts.length === 0) return;

      const submittedFacts = [...pendingFacts];
      const result = await ctx.factService.submitBinaryFacts(
        pendingFacts,
        callerScopeOf(ctx),
      );
      const returnedFacts = result.facts;

      for (const f of returnedFacts) {
        createdFacts.push(f.fact_uid);
      }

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

      if (tempToReal.size > 0) {
        for (const [, ref] of refs) {
          const realUid =
            ref.uid === null ? undefined : tempToReal.get(ref.uid);
          if (realUid !== undefined) {
            ref.uid = realUid;
          }
        }
      }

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

    const executeStep = async (
      step: DSLExecutableStep,
    ): Promise<"ok" | "guard_skipped"> => {
      if (step.type === "fact") {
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
        await flushFactBatch();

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
        await flushFactBatch();

        const passed = this.evaluateGuard(step, refs, queryResults, ctx);
        if (!passed) {
          return "guard_skipped";
        }
      } else if (step.type === "assert") {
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
              return "guard_skipped";
            }
          }
        }
      } else if (step.type === "delete") {
        await flushFactBatch();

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

        pendingFacts.push(fact);
        await flushFactBatch();

        const capturedFactUid = createdFacts[createdFacts.length - 1];
        if (capturedFactUid !== undefined) {
          refs.set(step.varName, { uid: capturedFactUid, name: "" });
        }
      } else if (step.type === "return") {
        await flushFactBatch();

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
        await flushFactBatch();

        if (!ctx.invokeMethod) {
          throw new Error(
            `Call step requires ctx.invokeMethod to be bound (method "${step.methodName}" on ${step.targetRef}). ` +
              `Invoke via MethodRuntimeService.invoke rather than calling the interpreter directly.`,
          );
        }

        const targetUid = this.resolveCallTargetUid(step.targetRef, refs, ctx);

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
        Object.assign(resolvedArgs, step.literalArgs ?? {});

        const callResult = await ctx.invokeMethod(
          targetUid,
          step.methodName,
          resolvedArgs,
          ctx.visibleCollections,
          ctx.defaultCollectionId,
          ctx.collectionUid ?? undefined,
        );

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

    await flushFactBatch();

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
   * Answers the collection a method's facts go into: the one the caller named,
   * else their default, else none. Doesn't check that they may write there.
   */
  private resolveCollectionUid(ctx: MethodContext): Uid | null {
    return ctx.collectionUid ?? ctx.defaultCollectionId ?? null;
  }

  /**
   * Answers what each `let` of a method body stands for, names included, before
   * any of its steps runs. Names and entities found come from what the caller
   * sees.
   * @throws if a value it needs is missing or isn't what it should be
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
    const valueRefs = new Map<string, ResolvedRef>();

    const nameLookups = new Map<string, Uid>();

    for (const binding of bindings) {
      if (binding.type === "ref") {
        let uid: unknown;
        if (!binding.uidVar.startsWith("$")) {
          uid = binding.uidVar;
        } else {
          uid = this.resolveVar(binding.uidVar, params, ctx);
        }

        if (uid === undefined && binding.optional) {
          continue;
        }

        if (!isUid(uid)) {
          throw new Error(
            `Expected a UID for ${binding.uidVar}, got ${describe(uid)}`,
          );
        }

        if (binding.nameVar === "__auto_resolve__") {
          nameLookups.set(binding.name, uid);
          refs.set(binding.name, { uid, name: "" });
        } else {
          const nameValue = this.resolveVar(binding.nameVar, params, ctx);
          if (nameValue !== undefined && typeof nameValue === "string") {
            refs.set(binding.name, { uid, name: nameValue });
          } else {
            nameLookups.set(binding.name, uid);
            refs.set(binding.name, { uid, name: "" });
          }
        }
      } else if (binding.type === "new" || binding.type === "findOrNew") {
        refs.set(binding.name, { uid: binding.tempUid, name: "" });
      } else if (binding.type === "str") {
        refs.set(binding.name, { uid: null, name: "" });
      } else if (
        binding.type === "query" ||
        binding.type === "gelQuery" ||
        binding.type === "firstElement" ||
        binding.type === "lastElement"
      ) {
      }
    }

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

    const nothing = new Set<string>();
    for (const binding of bindings) {
      if (binding.type !== "fn") continue;
      const args = binding.args.map((written) => {
        if (typeof written !== "string") return written.text;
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
        nothing.add(binding.name);
        continue;
      }
      refs.set(binding.name, { uid: value.uid ?? null, name: value.name });
    }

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

        if (binding.type === "findOrNew") {
          let classifyUid: unknown = this.resolveVar(
            binding.classifyVar,
            params,
            ctx,
          );
          if (classifyUid === undefined) {
            const classifyRef = refs.get(binding.classifyVar);
            if (classifyRef) classifyUid = classifyRef.uid;
          }
          if (!isUid(classifyUid)) {
            throw new Error(
              `Expected a UID for ${binding.classifyVar}, got ${describe(classifyUid)}`,
            );
          }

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

    const noEntity = new Set(nothing);
    for (const [refName, ref] of refs) {
      if (ref.uid === null) noEntity.add(refName);
    }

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
   * Answers what a one-line query of a method body finds: each entity on its
   * open side, with the fact it is in. A name that stands for several entities
   * finds for all of them.
   * @throws if a name it uses stands for no UID, or its `[lhName=]` text is
   * empty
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
   * Answers what a query block of a method body finds: each entity on the open
   * side of its last positive line, with the fact it is in.
   * @throws if a line isn't one, or a name it uses stands for no UID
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
   * Answers a query line of a method body as GEL, with a UID for each name.
   * @throws if the line isn't left > relation > right, or a name stands for no
   * UID
   */
  private translateDSLLineToGEL(
    line: string,
    refs: Map<string, ResolvedRef>,
    params: Record<string, unknown>,
    ctx: MethodContext,
  ): string {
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
    if (isUid(token as unknown)) return token;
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
   * Answers what a query found: from each fact, the entity on the side its last
   * positive line leaves open, the right one when it leaves open both or
   * neither.
   */
  private mapGelFactsToQueryResults(
    gelString: string,
    facts: any[],
  ): QueryResultItem[] {
    const parser = new GellishParser();
    const ir = parser.parse(gelString);
    const atoms = flattenToAtoms(ir);

    let resultAtom = atoms[atoms.length - 1];
    for (let i = atoms.length - 1; i >= 0; i--) {
      if (!atoms[i].negate) {
        resultAtom = atoms[i];
        break;
      }
    }

    const lhIsVar = isVariableRef(resultAtom.lh);
    const rhIsVar = isVariableRef(resultAtom.rh);

    const useRh = rhIsVar || !lhIsVar;

    return facts.map((f: any) => ({
      uid: useRh ? f.rh_object_uid : f.lh_object_uid,
      name: String((useRh ? f.rh_object_name : f.lh_object_name) ?? ""),
      factUid: f.fact_uid,
    }));
  }

  /**
   * Answers a named validator's verdict on these entities.
   * @throws if no validator has that name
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

  /**
   * Answers whether a condition holds. `exists` holds for a query that found
   * something, a name that is set and a parameter that isn't empty. `numeric`
   * and `gte` judge parameters as they were sent; `gte` never holds when either
   * side is no number.
   */
  private evaluateGuard(
    step: DSLGuardStep,
    refs: Map<string, ResolvedRef>,
    queryResults: Map<string, QueryResultItem[]>,
    ctx?: MethodContext,
  ): boolean {
    const { condition } = step;

    if (condition.kind === "exists" || condition.kind === "not_exists") {
      const invert = condition.kind === "not_exists";

      const qr = queryResults.get(condition.ref);
      if (qr !== undefined) {
        return qr.length > 0 !== invert;
      }

      const ref = refs.get(condition.ref);
      if (ref !== undefined) return !invert;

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
   * Sets the columns that a step's `[key=$value]` pairs name on its fact: an
   * entity's UID and name, or text. A name that isn't set, and empty text, set
   * nothing.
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

  /**
   * Answers the value of a parameter, or of `$entityUid` or `$kindUid`;
   * undefined for any other name.
   */
  private resolveVar(
    varName: string,
    params: Record<string, unknown>,
    ctx: MethodContext,
  ): unknown {
    const name = varName.slice(1);

    if (name in params) {
      return params[name];
    }

    if (name === "entityUid") return ctx.entityUid;
    if (name === "kindUid") return ctx.kindUid;

    return undefined;
  }

  /**
   * Answers the relation that a step or a query names, by its UID or by a
   * parameter that holds one.
   * @throws if the parameter is missing, or isn't a UID in digits, as text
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
   * Answers a name with each `$variable` in it replaced by what it stands for:
   * a parameter, a UID, an entity's name or a text. One that stands for nothing
   * leaves its own name.
   */
  private interpolateNameExpr(
    expr: string,
    params: Record<string, unknown>,
    ctx: MethodContext,
    refs: Map<string, ResolvedRef>,
  ): string {
    return expr.replace(/\$(\w+)/g, (_, varName) => {
      if (varName in params) {
        return String(params[varName]);
      }

      if (varName === "entityUid") return ctx.entityUid;
      if (varName === "kindUid") return ctx.kindUid;

      for (const [, ref] of refs) {
        if (ref.name && varName.endsWith("Name")) {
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

      const textRef = refs.get(`$${varName}`);
      if (textRef && textRef.uid === null && textRef.name) return textRef.name;

      return varName;
    });
  }

  /**
   * Answers a number's text as its scalar kind writes it: with two decimals, as
   * a whole number, or as given.
   * @throws if it is no number, or isn't whole and its kind asks for a whole
   * one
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
   * Answers what a name in a step stands for.
   * @throws if it stands for nothing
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
   * Answers the UID of the entity that a step calls a method on.
   * @throws if the name stands for no UID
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
   * Answers the value that a step passes to the method it calls: an entity's
   * UID, a text, or a parameter as it was sent. An `optional` one that isn't
   * set is undefined.
   * @throws if one that isn't optional isn't set
   */
  private resolveCallArgValue(
    refName: string,
    paramName: string,
    refs: Map<string, ResolvedRef>,
    ctx: MethodContext,
    optional?: boolean,
  ): unknown {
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
   * Answers the UID that one name for a method call's result stands for: the
   * first entity it answered, else the first value it returned.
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
   * Answers the value of a parameter, else the UID of what a name stands for;
   * undefined when it is neither.
   */
  private resolveVarOrRef(
    varName: string,
    params: Record<string, unknown>,
    ctx: MethodContext,
    refs: Map<string, ResolvedRef>,
  ): unknown {
    const fromVar = this.resolveVar(varName, params, ctx);
    if (fromVar !== undefined) return fromVar;

    const ref = refs.get(varName);
    if (ref) return ref.uid;

    return undefined;
  }

  /**
   * Runs a `for_each` block once for each item, up to the shortest of its
   * lists. A parameter that isn't a list counts as an empty one. A guard that
   * fails skips the rest of that item only.
   * @throws if a list doesn't exist, or an item of one the caller sent is no
   * UID
   */
  private async executeForEach(
    step: DSLForEachStep,
    collections: Map<string, (Uid | ResolvedRef)[]>,
    refs: Map<string, ResolvedRef>,
    ctx: MethodContext,
    executeStep: (step: DSLExecutableStep) => Promise<"ok" | "guard_skipped">,
    flushFactBatch: () => Promise<void>,
  ): Promise<void> {
    const resolvedCollections: (Uid | ResolvedRef)[][] = [];
    for (const colName of step.collections) {
      let col = collections.get(colName);
      if (!col) {
        const paramName = colName.startsWith("$") ? colName.slice(1) : colName;
        const paramVal = ctx.params[paramName];
        if (paramName in ctx.params && !Array.isArray(paramVal)) {
          col = [];
        } else if (Array.isArray(paramVal)) {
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

    const iterCount = Math.min(...resolvedCollections.map((c) => c.length));

    const savedRefs = new Map<string, ResolvedRef | undefined>();
    for (const loopVar of step.loopVars) {
      savedRefs.set(loopVar, refs.get(loopVar));
    }

    try {
      for (let i = 0; i < iterCount; i++) {
        for (let v = 0; v < step.loopVars.length; v++) {
          const loopVar = step.loopVars[v];
          const value = resolvedCollections[v][i];

          if (typeof value === "string") {
            refs.set(loopVar, { uid: value, name: value });
          } else {
            refs.set(loopVar, value);
          }
        }

        for (const bodyStep of step.body) {
          const result = await executeStep(bodyStep);
          if (result === "guard_skipped") {
            this.logger.debug(
              `Guard failed inside for_each iteration ${i} — skipping to next item`,
            );
            break;
          }
        }

        await flushFactBatch();
      }
    } finally {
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
