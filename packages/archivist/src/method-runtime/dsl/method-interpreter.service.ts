import { Injectable, Logger } from '@nestjs/common';
import {
  MethodContext,
  MethodResult,
  DSLBinding,
  DSLFactStep,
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
const PAIR_METADATA_KEYS: Record<string, { uidField: string; nameField: string }> = {
  uom: { uidField: 'uom_uid', nameField: 'uom_name' },
  lhRole: { uidField: 'lh_role_uid', nameField: 'lh_role_name' },
  rhRole: { uidField: 'rh_role_uid', nameField: 'rh_role_name' },
  collection: { uidField: 'collection_uid', nameField: 'collection_name' },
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
 *   4. Return created and deleted fact UIDs
 */
@Injectable()
export class MethodInterpreterService {
  private readonly logger = new Logger(MethodInterpreterService.name);

  async execute(definition: string, ctx: MethodContext): Promise<MethodResult> {
    const parsed = parseMethodDSL(definition);

    // Phase 1: Resolve all bindings (scalar refs and query arrays)
    const queryResults = new Map<string, QueryResultItem[]>();
    const refs = await this.resolveBindings(parsed.bindings, ctx, queryResults);

    // Phase 2: Prepare context for fact assembly
    const collectionUid = this.resolveCollectionUid(ctx);

    // Resolve all relation names in parallel (only for fact steps)
    const factSteps = parsed.steps.filter((s): s is DSLFactStep => s.type === 'fact');
    const uniqueRelUids = [...new Set(factSteps.map((s) => s.relUid))];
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
    let firstNewEntityUid: number | undefined;
    let pendingFacts: Record<string, any>[] = [];

    /** Flush pending fact batch via submitBinaryFacts. */
    const flushFactBatch = async () => {
      if (pendingFacts.length === 0) return;

      const result = await ctx.factService.submitBinaryFacts(pendingFacts);
      const returnedFacts = result.facts;

      // Note: pg returns bigint columns as strings — coerce to numbers
      for (const f of returnedFacts) {
        createdFacts.push(Number(f.fact_uid));
      }

      // Capture first new entity UID from the first batch that contains one
      if (firstNewEntityUid === undefined) {
        const firstNewBinding = parsed.bindings.find((b) => b.type === 'new');
        if (firstNewBinding && firstNewBinding.type === 'new' && returnedFacts[0]) {
          firstNewEntityUid = Number(returnedFacts[0].lh_object_uid);
        }
      }

      pendingFacts = [];
    };

    for (const step of parsed.steps) {
      if (step.type === 'fact') {
        // Assemble fact object with temp UIDs intact — batch handles resolution
        const lh = this.resolveStepRef(step.lhRef, refs);
        const rh = this.resolveStepRef(step.rhRef, refs);

        const fact: Record<string, any> = {
          lh_object_uid: lh.uid,
          lh_object_name: lh.name,
          rel_type_uid: step.relUid,
          rel_type_name: relNameMap.get(step.relUid) ?? '',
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
          }
        }

        pendingFacts.push(fact);
      } else if (step.type === 'deprecate') {
        // Flush any pending fact batch before deprecating
        await flushFactBatch();

        // Resolve the fact UID from params
        const factUid = this.resolveVar(step.factRef, ctx.params, ctx);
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

        const passed = this.evaluateGuard(step, refs, queryResults);
        if (!passed) {
          this.logger.debug(`Guard failed: ${JSON.stringify(step.condition)} — skipping remaining steps`);
          // Convert queryResults and return early
          const queryResultsObj: Record<string, QueryResultItem[]> = {};
          for (const [key, items] of queryResults) {
            queryResultsObj[key] = items;
          }
          return {
            createdFacts,
            deletedFacts,
            entityUid: firstNewEntityUid,
            guardSkipped: true,
            ...(queryResults.size > 0 ? { queryResults: queryResultsObj } : {}),
          };
        }
      } else if (step.type === 'delete') {
        // Flush any pending fact batch before deleting entity
        await flushFactBatch();

        // Resolve the entity UID from params
        const entityUid = this.resolveVar(step.entityRef, ctx.params, ctx);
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
        if (deleteResult.deletedFacts && Array.isArray(deleteResult.deletedFacts)) {
          for (const fact of deleteResult.deletedFacts) {
            deletedFacts.push(Number(fact.fact_uid));
          }
        }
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
  ): Promise<Map<string, ResolvedRef>> {
    const refs = new Map<string, ResolvedRef>();
    const params = ctx.params;

    // Collect all UIDs that need name lookups
    const nameLookups = new Map<string, number>(); // nameVar → uid to look up

    for (const binding of bindings) {
      if (binding.type === 'ref') {
        const uid = this.resolveVar(binding.uidVar, params, ctx);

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
      } else if (binding.type === 'new' || binding.type === 'findOrNew') {
        // New or find-or-create entity — temp UID assigned at parse time
        refs.set(binding.name, { uid: binding.tempUid, name: '' });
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

    // Resolve name expressions for new() and findOrNew() bindings
    for (const binding of bindings) {
      if (binding.type === 'new' || binding.type === 'findOrNew') {
        const ref = refs.get(binding.name)!;
        ref.name = this.interpolateNameExpr(binding.nameExpr, params, ctx, refs);

        // Apply scalar-kind formatting/validation for value entities
        if (binding.nameExpr.includes('$valueStr') && params.scalarKind != null) {
          ref.name = this.formatScalarValue(ref.name, Number(params.scalarKind));
        }

        // findOrNew: look up existing entity by name + classification
        if (binding.type === 'findOrNew') {
          const classifyUid = this.resolveVar(binding.classifyVar, params, ctx);
          if (typeof classifyUid !== 'number') {
            throw new Error(
              `Expected numeric UID for ${binding.classifyVar}, got ${typeof classifyUid}: ${classifyUid}`,
            );
          }

          const existingUid = await ctx.gellishBaseService.findEntityByClassificationAndName(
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

    // Resolve query bindings (must run after scalar refs are resolved)
    for (const binding of bindings) {
      if (binding.type === 'query') {
        const items = await this.executeQueryBinding(binding, ctx, refs, params);
        queryResults.set(binding.name, items);
      }
    }

    return refs;
  }

  /**
   * Execute a query binding against the facts table.
   * One side of the pattern is a wildcard (*), the other is a resolved $ref or param.
   *
   * Returns an array of QueryResultItems — one per matching fact.
   * The `uid` is the entity on the wildcard side; `factUid` is the fact UID.
   */
  private async executeQueryBinding(
    binding: { type: 'query'; name: string; pattern: { lh: string; relUid: number; rh: string } },
    ctx: MethodContext,
    refs: Map<string, ResolvedRef>,
    params: Record<string, unknown>,
  ): Promise<QueryResultItem[]> {
    const { lh, relUid, rh } = binding.pattern;
    const lhIsWild = lh === '*';

    // Resolve the non-wildcard side
    const fixedRef = lhIsWild ? rh : lh;
    let fixedUid: number;

    // Try resolved refs first (from earlier let bindings), then params/context
    const refEntry = refs.get(fixedRef);
    if (refEntry) {
      fixedUid = refEntry.uid;
    } else {
      const resolved = this.resolveVar(fixedRef, params, ctx);
      if (typeof resolved !== 'number') {
        throw new Error(
          `Expected numeric UID for query pattern ref ${fixedRef}, got ${typeof resolved}: ${resolved}`,
        );
      }
      fixedUid = resolved;
    }

    // Build collection scoping clause
    const collectionClause = ctx.visibleCollections.length > 0
      ? 'AND (collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)'
      : '';
    const queryParams: any[] = lhIsWild
      ? [fixedUid, relUid] // rh is fixed
      : [fixedUid, relUid]; // lh is fixed

    if (ctx.visibleCollections.length > 0) {
      queryParams.push(ctx.visibleCollections);
    }

    const whereField = lhIsWild ? 'rh_object_uid' : 'lh_object_uid';
    const sql = `SELECT fact_uid, lh_object_uid, lh_object_name, rh_object_uid, rh_object_name
      FROM facts
      WHERE ${whereField} = $1 AND rel_type_uid = $2 ${collectionClause}`;

    const rows = await ctx.graphService.execQuery(sql, queryParams);

    // Map results: uid is the entity on the wildcard side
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
      return ref !== undefined;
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
            const uid = uidVarName === 'entityUid'
              ? ctx.entityUid
              : params[uidVarName];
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
}
