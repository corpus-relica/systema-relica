import { Injectable, Logger } from '@nestjs/common';
import {
  MethodContext,
  MethodResult,
  DSLBinding,
  DSLExecutableStep,
  DSLForEachStep,
  DSLGuardStep,
  QueryResultItem,
} from '../method-runtime.types';
import { parseMethodDSL } from './method-dsl-parser';

/** Well-known scalar kind UIDs for value formatting. */
const SCALAR_KIND_RATIONAL_2DEC = 928234;
const SCALAR_KIND_INTEGER = 920005;

/**
 * Known bracket metadata keys that expand to uid/name pairs on the fact.
 * The interpreter splits a resolved ref (uid + name) into two fields.
 */
const PAIR_METADATA_KEYS: Record<
  string,
  { uidField: string; nameField: string }
> = {
  uom: { uidField: 'uom_uid', nameField: 'uom_name' },
  lhRole: { uidField: 'lh_role_uid', nameField: 'lh_role_name' },
  rhRole: { uidField: 'rh_role_uid', nameField: 'rh_role_name' },
  collection: { uidField: 'collection_uid', nameField: 'collection_name' },
};

/**
 * Known bracket metadata keys that expand to string values on the fact.
 * Each key maps to one or more fact columns that receive the resolved string.
 */
const STRING_METADATA_KEYS: Record<string, string[]> = {
  definition: ['partial_definition', 'full_definition'],
};

/** Resolved reference: a uid + name pair. */
interface ResolvedRef {
  uid: number;
  name: string;
}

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
@Injectable()
export class MethodInterpreterService {
  private readonly logger = new Logger(MethodInterpreterService.name);

  async execute(definition: string, ctx: MethodContext): Promise<MethodResult> {
    const parsed = parseMethodDSL(definition);

    // Phase 1: Resolve all bindings (scalar refs and query arrays)
    const queryResults = new Map<string, QueryResultItem[]>();
    const collections = new Map<string, (number | ResolvedRef)[]>();
    const refs = await this.resolveBindings(
      parsed.bindings,
      ctx,
      queryResults,
      collections,
    );

    // Phase 2: Prepare context for fact assembly
    const collectionUid = this.resolveCollectionUid(ctx);

    // Resolve all relation names in parallel (including fact steps inside for_each bodies).
    // Parameterized relUids ($paramName) are resolved against ctx.params first so the
    // prefetch works the same for literal and parameterized forms. See DSLv2b (#688).
    const allFactSteps = this.collectFactSteps(parsed.steps);
    const uniqueRelUids = [
      ...new Set(allFactSteps.map((s) => this.resolveRelUid(s.relUid, ctx))),
    ];
    const relNameResults = await Promise.all(
      uniqueRelUids.map((uid) => ctx.gellishBaseService.getNames(uid)),
    );
    const relNameMap = new Map<number, string>();
    uniqueRelUids.forEach((uid, i) => {
      relNameMap.set(uid, relNameResults[i]?.[0] ?? '');
    });

    // Phase 3: Walk steps in definition order
    const createdFacts: number[] = [];
    const deletedFacts: number[] = [];
    const returnUids: number[] = [];
    let firstNewEntityUid: number | undefined;
    let pendingFacts: Record<string, any>[] = [];

    /** Flush pending fact batch via submitBinaryFacts. */
    const flushFactBatch = async () => {
      if (pendingFacts.length === 0) return;

      // Snapshot pending facts before clearing (needed for temp→real UID mapping)
      const submittedFacts = [...pendingFacts];
      const result = await ctx.factService.submitBinaryFacts(pendingFacts);
      const returnedFacts = result.facts;

      // Note: pg returns bigint columns as strings — coerce to numbers
      for (const f of returnedFacts) {
        createdFacts.push(Number(f.fact_uid));
      }

      // Build temp→real UID map from submitted vs returned facts
      // submitBinaryFacts replaces temp UIDs (1-100) with real UIDs
      const tempToReal = new Map<number, number>();
      for (
        let i = 0;
        i < submittedFacts.length && i < returnedFacts.length;
        i++
      ) {
        const submitted = submittedFacts[i];
        const returned = returnedFacts[i];
        const submittedLh = Number(submitted.lh_object_uid);
        const returnedLh = Number(returned.lh_object_uid);
        if (
          submittedLh !== returnedLh &&
          submittedLh >= 1 &&
          submittedLh <= 100
        ) {
          tempToReal.set(submittedLh, returnedLh);
        }
        const submittedRh = Number(submitted.rh_object_uid);
        const returnedRh = Number(returned.rh_object_uid);
        if (
          submittedRh !== returnedRh &&
          submittedRh >= 1 &&
          submittedRh <= 100
        ) {
          tempToReal.set(submittedRh, returnedRh);
        }
      }

      // Update refs with real UIDs so subsequent batches use them
      if (tempToReal.size > 0) {
        for (const [, ref] of refs) {
          const realUid = tempToReal.get(ref.uid);
          if (realUid !== undefined) {
            ref.uid = realUid;
          }
        }
      }

      // Capture first new entity UID from the first batch that contains one
      if (firstNewEntityUid === undefined) {
        const firstNewBinding = parsed.bindings.find((b) => b.type === 'new');
        if (
          firstNewBinding &&
          firstNewBinding.type === 'new' &&
          returnedFacts[0]
        ) {
          firstNewEntityUid = Number(returnedFacts[0].lh_object_uid);
        }
      }

      pendingFacts = [];
    };

    /** Execute a single step, mutating pendingFacts/createdFacts/deletedFacts. Returns 'guard_skipped' if a guard fails at top level. */
    const executeStep = async (
      step: DSLExecutableStep,
    ): Promise<'ok' | 'guard_skipped'> => {
      if (step.type === 'fact') {
        // Assemble fact object with temp UIDs intact — batch handles resolution
        const lh = this.resolveStepRef(step.lhRef, refs);
        const rh = this.resolveStepRef(step.rhRef, refs);
        const relUid = this.resolveRelUid(step.relUid, ctx);

        const fact: Record<string, any> = {
          lh_object_uid: lh.uid,
          lh_object_name: lh.name,
          rel_type_uid: relUid,
          rel_type_name: relNameMap.get(relUid) ?? '',
          rh_object_uid: rh.uid,
          rh_object_name: rh.name,
          collection_uid: collectionUid,
        };

        // Expand bracket metadata
        for (const [key, refName] of Object.entries(step.metadata)) {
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
          if (stringColumns) {
            // Resolve the $var from params (string value)
            const value = this.resolveVar(refName, ctx.params, ctx);
            if (value != null && value !== '') {
              for (const col of stringColumns) {
                fact[col] = String(value);
              }
            }
          }
        }

        pendingFacts.push(fact);
      } else if (step.type === 'deprecate') {
        // Flush any pending fact batch before deprecating
        await flushFactBatch();

        // Resolve the fact UID from params or refs
        const factUid = this.resolveVarOrRef(
          step.factRef,
          ctx.params,
          ctx,
          refs,
        );
        if (typeof factUid !== 'number') {
          throw new Error(
            `Expected numeric fact UID for ${step.factRef}, got ${typeof factUid}: ${factUid}`,
          );
        }

        const deleteResult = await ctx.factService.deleteFact(factUid);
        if (deleteResult === false) {
          throw new Error(
            `Fact ${factUid} not found for deprecation (ref: ${step.factRef})`,
          );
        }

        deletedFacts.push(factUid);
      } else if (step.type === 'guard') {
        // Flush any pending fact batch before evaluating guard
        await flushFactBatch();

        const passed = this.evaluateGuard(step, refs, queryResults, ctx);
        if (!passed) {
          return 'guard_skipped';
        }
      } else if (step.type === 'if') {
        // Flush any pending fact batch before evaluating condition
        await flushFactBatch();

        const passed = this.evaluateGuard(
          { type: 'guard', condition: step.condition },
          refs,
          queryResults,
          ctx,
        );
        if (passed) {
          for (const bodyStep of step.body) {
            const result = await executeStep(bodyStep);
            if (result === 'guard_skipped') {
              // A nested guard terminates the whole method (not just the if body).
              return 'guard_skipped';
            }
          }
        }
        // On fail: body is skipped, but method execution continues with the next step.
      } else if (step.type === 'delete') {
        // Flush any pending fact batch before deleting entity
        await flushFactBatch();

        // Resolve the entity UID from params or refs (refs needed for for_each loop vars)
        const entityUid = this.resolveVarOrRef(
          step.entityRef,
          ctx.params,
          ctx,
          refs,
        );
        if (typeof entityUid !== 'number') {
          throw new Error(
            `Expected numeric entity UID for ${step.entityRef}, got ${typeof entityUid}: ${entityUid}`,
          );
        }

        const deleteResult = await ctx.conceptService.deleteEntity(entityUid);
        if (!deleteResult || deleteResult.result !== 'success') {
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
            deletedFacts.push(Number(fact.fact_uid));
          }
        }
      } else if (step.type === 'for_each') {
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
      } else if (step.type === 'factCapture') {
        // Fact-capture step: create the fact AND store the resulting fact_uid in refs.
        // Flush any pending batch first so temp→real UID mapping is up to date.
        await flushFactBatch();

        const lh = this.resolveStepRef(step.lhRef, refs);
        const rh = this.resolveStepRef(step.rhRef, refs);
        const relUid = this.resolveRelUid(step.relUid, ctx);

        const fact: Record<string, any> = {
          lh_object_uid: lh.uid,
          lh_object_name: lh.name,
          rel_type_uid: relUid,
          rel_type_name: relNameMap.get(relUid) ?? '',
          rh_object_uid: rh.uid,
          rh_object_name: rh.name,
          collection_uid: collectionUid,
        };

        // Expand bracket metadata (same as regular fact step)
        for (const [key, refName] of Object.entries(step.metadata)) {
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
          if (stringColumns) {
            const value = this.resolveVar(refName, ctx.params, ctx);
            if (value != null && value !== '') {
              for (const col of stringColumns) {
                fact[col] = String(value);
              }
            }
          }
        }

        // Submit as a single-fact batch to get the real fact_uid back
        pendingFacts.push(fact);
        await flushFactBatch();

        // The last createdFact is the one we just submitted
        const capturedFactUid = createdFacts[createdFacts.length - 1];
        if (capturedFactUid !== undefined) {
          refs.set(step.varName, { uid: capturedFactUid, name: '' });
        }
      } else if (step.type === 'return') {
        // Flush pending batch before resolving return refs
        await flushFactBatch();

        // Resolve each return ref to a UID (or array of UIDs from query results)
        for (const refName of step.refs) {
          const ref = refs.get(refName);
          if (ref) {
            returnUids.push(ref.uid);
          } else if (queryResults.has(refName)) {
            // Query result array — extract all UIDs
            const items = queryResults.get(refName)!;
            for (const item of items) {
              returnUids.push(item.uid);
            }
          } else {
            // Try params
            const paramVal = this.resolveVar(refName, ctx.params, ctx);
            if (typeof paramVal === 'number') {
              returnUids.push(paramVal);
            } else {
              this.logger.warn(
                `Return ref ${refName} could not be resolved to a UID`,
              );
            }
          }
        }
      } else if (step.type === 'call') {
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
          resolvedArgs[paramName] = this.resolveCallArgValue(
            refName,
            paramName,
            refs,
            ctx,
          );
        }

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
          createdFacts.push(...rawResult.createdFacts.map((n: any) => Number(n)));
        }
        if (rawResult?.deletedFacts && Array.isArray(rawResult.deletedFacts)) {
          deletedFacts.push(...rawResult.deletedFacts.map((n: any) => Number(n)));
        }

        // Capture the first returned entity into the caller's ref map (if a varName was given)
        if (step.varName) {
          const capturedUid = this.extractCapturedUid(callResult);
          if (capturedUid !== undefined) {
            const names = await ctx.gellishBaseService.getNames(capturedUid);
            const capturedName = names?.[0] ?? String(capturedUid);
            refs.set(step.varName, { uid: capturedUid, name: capturedName });
          } else {
            this.logger.warn(
              `Call step for method "${step.methodName}" returned no usable UID to bind to ${step.varName}`,
            );
          }
        }
      }

      return 'ok';
    };

    for (const step of parsed.steps) {
      const result = await executeStep(step);
      if (result === 'guard_skipped') {
        this.logger.debug(`Guard failed — skipping remaining steps`);
        // Convert queryResults and return early
        const queryResultsObj: Record<string, QueryResultItem[]> = {};
        for (const [key, items] of queryResults) {
          queryResultsObj[key] = items;
        }
        return {
          createdFacts,
          deletedFacts,
          entityUid: firstNewEntityUid,
          ...(returnUids.length > 0 ? { returnUids } : {}),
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
      entityUid: firstNewEntityUid,
      ...(returnUids.length > 0 ? { returnUids } : {}),
      ...(queryResults.size > 0 ? { queryResults: queryResultsObj } : {}),
    };
  }

  /**
   * Resolve which collection_uid to stamp on created facts.
   * Priority: explicit caller override → user's default → first visible → null.
   * Validates the chosen collection is in the user's visible set.
   */
  private resolveCollectionUid(ctx: MethodContext): number | null {
    const { collectionUid, defaultCollectionId, visibleCollections } = ctx;

    const chosen: number | null | undefined =
      collectionUid ?? defaultCollectionId ?? visibleCollections[0] ?? null;

    if (chosen != null && chosen !== 0 && visibleCollections.length > 0) {
      if (!visibleCollections.includes(chosen)) {
        throw new Error(
          `Collection ${chosen} is not in the set of visible collections [${visibleCollections.join(', ')}]`,
        );
      }
    }

    return chosen ?? null;
  }

  /**
   * Resolve all let bindings into a name → ResolvedRef map.
   * Auto-resolves missing name variables via getNames().
   */
  private async resolveBindings(
    bindings: DSLBinding[],
    ctx: MethodContext,
    queryResults: Map<string, QueryResultItem[]>,
    collections?: Map<string, (number | ResolvedRef)[]>,
  ): Promise<Map<string, ResolvedRef>> {
    const refs = new Map<string, ResolvedRef>();
    const params = ctx.params;

    // Collect all UIDs that need name lookups
    const nameLookups = new Map<string, number>(); // nameVar → uid to look up

    for (const binding of bindings) {
      if (binding.type === 'ref') {
        // Resolve UID: either a $var or a numeric literal
        let uid: unknown;
        if (!binding.uidVar.startsWith('$')) {
          // Numeric literal UID (e.g., "2064")
          uid = parseInt(binding.uidVar, 10);
        } else {
          uid = this.resolveVar(binding.uidVar, params, ctx);
        }

        // Optional binding: skip if param is absent
        if (uid === undefined && binding.optional) {
          // Don't add to refs — absence signals "skipped"
          continue;
        }

        if (typeof uid !== 'number') {
          throw new Error(
            `Expected numeric UID for ${binding.uidVar}, got ${typeof uid}: ${uid}`,
          );
        }

        // Check if name needs auto-resolution (numeric literal binding)
        if (binding.nameVar === '__auto_resolve__') {
          nameLookups.set(binding.name, uid);
          refs.set(binding.name, { uid, name: '' });
        } else {
          // Check if name var is in params
          const nameValue = this.resolveVar(binding.nameVar, params, ctx);
          if (nameValue !== undefined && typeof nameValue === 'string') {
            refs.set(binding.name, { uid, name: nameValue });
          } else {
            // Need to look up the name
            nameLookups.set(binding.name, uid);
            // Store uid temporarily so we can fill in name later
            refs.set(binding.name, { uid, name: '' });
          }
        }
      } else if (binding.type === 'new' || binding.type === 'findOrNew') {
        // New or find-or-create entity — temp UID assigned at parse time
        refs.set(binding.name, { uid: binding.tempUid, name: '' });
      } else if (binding.type === 'str') {
        // String-valued ref (#699) — uid=0 sentinel, name resolved below
        refs.set(binding.name, { uid: 0, name: '' });
      } else if (binding.type === 'query') {
        // Deferred — resolved after scalar bindings are ready
      }
    }

    // Batch-resolve all missing names
    if (nameLookups.size > 0) {
      const lookupEntries = Array.from(nameLookups.entries());
      const nameResults = await Promise.all(
        lookupEntries.map(([, uid]) => ctx.gellishBaseService.getNames(uid)),
      );

      for (let i = 0; i < lookupEntries.length; i++) {
        const [refName] = lookupEntries[i];
        const names = nameResults[i];
        const ref = refs.get(refName)!;
        ref.name = names?.[0] ?? String(ref.uid);
      }
    }

    // Resolve name expressions for new(), findOrNew(), and str() bindings
    for (const binding of bindings) {
      if (
        binding.type === 'new' ||
        binding.type === 'findOrNew' ||
        binding.type === 'str'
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
          binding.nameExpr.includes('$valueStr') &&
          params.scalarKind != null
        ) {
          ref.name = this.formatScalarValue(
            ref.name,
            Number(params.scalarKind),
          );
        }

        // findOrNew: look up existing entity by name + classification
        if (binding.type === 'findOrNew') {
          const classifyUid = this.resolveVar(binding.classifyVar, params, ctx);
          if (typeof classifyUid !== 'number') {
            throw new Error(
              `Expected numeric UID for ${binding.classifyVar}, got ${typeof classifyUid}: ${classifyUid}`,
            );
          }

          const existingUid =
            await ctx.gellishBaseService.findEntityByClassificationAndName(
              binding.classifyRelUid,
              classifyUid,
              ref.name,
            );

          if (existingUid != null) {
            ref.uid = Number(existingUid);
            this.logger.debug(
              `findOrNew: reusing existing entity ${ref.uid} (name="${ref.name}", classified by ${classifyUid})`,
            );
          }
        }
      }
    }

    // Resolve query bindings (must run after scalar refs are resolved).
    // Ordering matters: a later query may reference a prior query's result
    // by name (fan-out multi-hop traversal — #694). We pass queryResults so
    // executeQueryBinding can look up prior-result uid collections.
    for (const binding of bindings) {
      if (binding.type === 'query') {
        const items = await this.executeQueryBinding(
          binding,
          ctx,
          refs,
          params,
          queryResults,
        );
        queryResults.set(binding.name, items);

        // Destructured query: split results into parallel typed arrays
        if (binding.destructuredNames && collections) {
          const [factUidVar, entityVar] = binding.destructuredNames;
          const factUids: number[] = items.map((item) => item.factUid);
          const entities: ResolvedRef[] = items.map((item) => ({
            uid: item.uid,
            name: item.name,
          }));
          collections.set(factUidVar, factUids);
          collections.set(entityVar, entities);
        }
      }
    }

    return refs;
  }

  /**
   * Execute a query binding against the facts table.
   * Supports wildcard queries on either side as well as fully bound two-ref queries.
   *
   * Ref resolution for lh/rh (non-wildcard):
   *   1. Scalar refs (`let $x = $uid.$name`) resolve to a single-element uid set.
   *   2. Prior query results (another `query:` binding earlier in the method)
   *      resolve to the set of result uids — enables multi-hop fan-out
   *      (#694: getPeriod, getPoint). Empty source → empty downstream result.
   *   3. Params / context vars resolve to a single-element uid set.
   *
   * Returns an array of QueryResultItems — one per matching fact.
   * The `uid` is the entity on the wildcard side, or the rh side for fully bound queries;
   * `factUid` is the fact UID.
   */
  private async executeQueryBinding(
    binding: {
      type: 'query';
      name: string;
      pattern: { lh: string; relUid: number | string; rh: string };
    },
    ctx: MethodContext,
    refs: Map<string, ResolvedRef>,
    params: Record<string, unknown>,
    queryResults: Map<string, QueryResultItem[]>,
  ): Promise<QueryResultItem[]> {
    const { lh, rh } = binding.pattern;
    const relUid = this.resolveRelUid(binding.pattern.relUid, ctx);
    const lhIsWild = lh === '*';
    const rhIsWild = rh === '*';
    const isFullyBound = !lhIsWild && !rhIsWild;

    const resolveQueryUids = (refName: string): number[] => {
      const refEntry = refs.get(refName);
      if (refEntry) {
        return [refEntry.uid];
      }

      const qr = queryResults.get(refName);
      if (qr !== undefined) {
        // Prior query result — fan out over its uids. May be empty.
        return qr.map((item) => item.uid);
      }

      const resolved = this.resolveVar(refName, params, ctx);
      if (typeof resolved !== 'number') {
        throw new Error(
          `Expected numeric UID for query pattern ref ${refName}, got ${typeof resolved}: ${resolved}`,
        );
      }

      return [resolved];
    };

    let sql: string;
    let queryParams: any[];

    if (isFullyBound) {
      const lhUids = resolveQueryUids(lh);
      const rhUids = resolveQueryUids(rh);
      if (lhUids.length === 0 || rhUids.length === 0) return [];

      const collectionClause =
        ctx.visibleCollections.length > 0
          ? 'AND (collection_uid = ANY($4::bigint[]) OR collection_uid IS NULL)'
          : '';

      queryParams = [lhUids, relUid, rhUids];
      if (ctx.visibleCollections.length > 0) {
        queryParams.push(ctx.visibleCollections);
      }

      sql = `SELECT fact_uid, lh_object_uid, lh_object_name, rh_object_uid, rh_object_name
        FROM facts
        WHERE lh_object_uid = ANY($1::bigint[]) AND rel_type_uid = $2 AND rh_object_uid = ANY($3::bigint[]) ${collectionClause}`;
    } else {
      const fixedRef = lhIsWild ? rh : lh;
      const fixedUids = resolveQueryUids(fixedRef);
      if (fixedUids.length === 0) return [];

      const collectionClause =
        ctx.visibleCollections.length > 0
          ? 'AND (collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)'
          : '';

      queryParams = [fixedUids, relUid];
      if (ctx.visibleCollections.length > 0) {
        queryParams.push(ctx.visibleCollections);
      }

      const whereField = lhIsWild ? 'rh_object_uid' : 'lh_object_uid';
      sql = `SELECT fact_uid, lh_object_uid, lh_object_name, rh_object_uid, rh_object_name
        FROM facts
        WHERE ${whereField} = ANY($1::bigint[]) AND rel_type_uid = $2 ${collectionClause}`;
    }

    const rows = await ctx.graphService.execQuery(sql, queryParams);

    // Map results: uid is the entity on the wildcard side, or the rh side for fully bound queries
    return rows.map((row: any) => ({
      uid: Number(lhIsWild ? row.lh_object_uid : row.rh_object_uid),
      name: String(lhIsWild ? row.lh_object_name : row.rh_object_name) || '',
      factUid: Number(row.fact_uid),
    }));
  }

  /**
   * Evaluate a guard condition. Returns true if the guard passes.
   *
   * For 'exists' conditions:
   *   - Checks scalar refs map: passes if ref exists
   *   - Checks queryResults map: passes if ref exists and array.length > 0
   */
  private evaluateGuard(
    step: DSLGuardStep,
    refs: Map<string, ResolvedRef>,
    queryResults: Map<string, QueryResultItem[]>,
    ctx?: MethodContext,
  ): boolean {
    const { condition } = step;

    if (condition.kind === 'exists') {
      // Check queryResults first (query bindings produce arrays)
      const qr = queryResults.get(condition.ref);
      if (qr !== undefined) {
        return qr.length > 0;
      }

      // Check scalar refs
      const ref = refs.get(condition.ref);
      if (ref !== undefined) return true;

      // Check params (for guards on method params like $startTime)
      if (ctx) {
        const paramName = condition.ref.startsWith('$')
          ? condition.ref.slice(1)
          : condition.ref;
        const paramVal = ctx.params[paramName];
        return paramVal != null && paramVal !== '';
      }

      return false;
    }

    throw new Error(`Unknown guard condition kind: ${(condition as any).kind}`);
  }

  /**
   * Resolve a $variable from params or context.
   * Context provides: $entityUid, $kindUid
   */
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
    if (name === 'entityUid') return ctx.entityUid;
    if (name === 'kindUid') return ctx.kindUid;

    return undefined;
  }

  /**
   * Resolve a DSL fact-step / query-binding relation UID.
   *
   * Numeric literal → passes through unchanged.
   * `$paramName` string → looked up in `ctx.params` and coerced to a positive integer.
   *
   * Throws a descriptive error if the referenced param is missing, null, or
   * not a positive integer. See DSLv2b (#688).
   */
  private resolveRelUid(relUid: number | string, ctx: MethodContext): number {
    if (typeof relUid === 'number') return relUid;
    const paramName = relUid.startsWith('$') ? relUid.slice(1) : relUid;
    const value = ctx.params[paramName];
    if (value == null) {
      throw new Error(
        `Method parameter '${paramName}' required for relation UID but not provided`,
      );
    }
    const coerced = Number(value);
    if (!Number.isInteger(coerced) || coerced <= 0) {
      throw new Error(
        `Method parameter '${paramName}' for relation UID must be a positive integer, got: ${value}`,
      );
    }
    return coerced;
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
      if (varName === 'entityUid') return String(ctx.entityUid);
      if (varName === 'kindUid') return String(ctx.kindUid);

      // Check if it matches a resolved ref's name (e.g., $entityName from $entityRef)
      // Walk refs to find one whose nameVar matches
      // For name expressions, the var typically comes from a ref binding's resolved name
      for (const [, ref] of refs) {
        if (ref.name && varName.endsWith('Name')) {
          // Try to match: if there's a ref whose uidVar corresponds to this nameVar
          // e.g., $entityName → look for ref with uidVar=$entityUid
          const uidVarName = varName.replace(/Name$/, 'Uid');
          if (uidVarName in params || uidVarName === 'entityUid') {
            const uid =
              uidVarName === 'entityUid' ? ctx.entityUid : params[uidVarName];
            if (ref.uid === uid) {
              return ref.name;
            }
          }
        }
      }

      return varName; // fallback: use the var name as-is
    });
  }

  /**
   * Format a value string according to its scalar kind.
   * - 928234 (rational, 2 decimals): format to 2 decimal places
   * - 920005 (integer): validate whole number, reject decimals
   * - Other kinds: pass through unchanged
   */
  private formatScalarValue(value: string, scalarKindUid: number): string {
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
  ): number {
    const refEntry = refs.get(targetRef);
    if (refEntry) return refEntry.uid;

    const fromParam = this.resolveVar(targetRef, ctx.params, ctx);
    if (typeof fromParam === 'number') return fromParam;

    throw new Error(`Unresolved call target ref: ${targetRef}`);
  }

  /**
   * Resolve a call step's arg value. Arg values are always $refs that
   * resolve to either a bound ref (use uid) or a numeric param (use directly).
   *
   * String-valued refs from `str()` bindings (#699) carry their value in
   * `name` with `uid === 0` as a sentinel — pass `name` through as the
   * callee's param so dynamic name composition flows across invoke boundaries.
   */
  private resolveCallArgValue(
    refName: string,
    paramName: string,
    refs: Map<string, ResolvedRef>,
    ctx: MethodContext,
  ): unknown {
    const refEntry = refs.get(refName);
    if (refEntry) {
      if (refEntry.uid === 0) return refEntry.name;
      return refEntry.uid;
    }

    const fromParam = this.resolveVar(refName, ctx.params, ctx);
    if (fromParam !== undefined) return fromParam;

    throw new Error(
      `Unresolved call arg ref ${refName} for param "${paramName}"`,
    );
  }

  /**
   * Pull the first usable captured UID out of a ResolvedResult.
   * Prefers `entities[0]` (hydrated); falls back to `raw.returnUids[0]` for
   * passthrough results.
   */
  private extractCapturedUid(
    result: import('../resolution/resolution.types').ResolvedResult,
  ): number | undefined {
    if (result.type === 'resolved' && result.entities.length > 0) {
      return result.entities[0].uid;
    }
    if (result.raw.returnUids && result.raw.returnUids.length > 0) {
      return result.raw.returnUids[0];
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

    // Try refs (for_each may bind scalars as refs with uid = the scalar value)
    const ref = refs.get(varName);
    if (ref) return ref.uid;

    return undefined;
  }

  /**
   * Execute a for_each step: zip-iterate over parallel collections.
   *
   * For each iteration:
   *   - Bind loop vars: scalars (number) go into refs as { uid: N, name: '' },
   *     ResolvedRefs go into refs directly
   *   - Execute body steps
   *   - Guard failure skips remaining body for that item, not the whole loop
   *   - Clean up loop var bindings after each iteration
   */
  private async executeForEach(
    step: DSLForEachStep,
    collections: Map<string, (number | ResolvedRef)[]>,
    refs: Map<string, ResolvedRef>,
    ctx: MethodContext,
    executeStep: (step: DSLExecutableStep) => Promise<'ok' | 'guard_skipped'>,
    flushFactBatch: () => Promise<void>,
  ): Promise<void> {
    // Look up all collections (query results first, then fall back to params)
    const resolvedCollections: (number | ResolvedRef)[][] = [];
    for (const colName of step.collections) {
      let col = collections.get(colName);
      if (!col) {
        // Fall back to ctx.params — allows for_each over array params
        const paramName = colName.startsWith('$') ? colName.slice(1) : colName;
        const paramVal = ctx.params[paramName];
        if (paramName in ctx.params && !Array.isArray(paramVal)) {
          // Param declared but not an array (undefined/null/scalar) — treat as empty collection
          col = [];
        } else if (Array.isArray(paramVal)) {
          // Batch-resolve names for numeric UIDs so fact steps get proper entity names
          const numericUids = paramVal
            .filter((item) => typeof item === 'number')
            .map(Number);
          const nameMap = new Map<number, string>();
          if (numericUids.length > 0 && ctx.gellishBaseService) {
            const nameResults = await Promise.all(
              numericUids.map((uid) => ctx.gellishBaseService.getNames(uid)),
            );
            for (let i = 0; i < numericUids.length; i++) {
              const names = nameResults[i];
              nameMap.set(numericUids[i], names?.[0] ?? String(numericUids[i]));
            }
          }
          col = paramVal.map((item) => {
            if (typeof item === 'number') {
              return {
                uid: item,
                name: nameMap.get(item) ?? String(item),
              } as ResolvedRef;
            }
            if (typeof item === 'object' && item !== null && 'uid' in item) {
              return item as ResolvedRef;
            }
            const num = Number(item);
            return {
              uid: num,
              name: nameMap.get(num) ?? String(num),
            } as ResolvedRef;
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

          if (typeof value === 'number') {
            // Scalar (e.g., factUid) — bind as a ref with uid = value
            refs.set(loopVar, { uid: value, name: String(value) });
          } else {
            // ResolvedRef (e.g., entity)
            refs.set(loopVar, value);
          }
        }

        // Execute body steps
        for (const bodyStep of step.body) {
          const result = await executeStep(bodyStep);
          if (result === 'guard_skipped') {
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

  /**
   * Recursively collect all DSLFactStep nodes from a step tree,
   * including those inside for_each bodies.
   */
  private collectFactSteps(
    steps: DSLExecutableStep[],
  ): { relUid: number | string }[] {
    const result: { relUid: number | string }[] = [];
    for (const step of steps) {
      if (step.type === 'fact' || step.type === 'factCapture') {
        result.push(step);
      } else if (step.type === 'for_each' || step.type === 'if') {
        result.push(...this.collectFactSteps(step.body));
      }
    }
    return result;
  }
}
