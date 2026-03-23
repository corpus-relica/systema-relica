import { Injectable, Logger } from '@nestjs/common';
import {
  MethodContext,
  MethodResult,
  DSLBinding,
  DSLStep,
} from '../method-runtime.types';
import { parseMethodDSL } from './method-dsl-parser';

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
 *   1. Parse DSL → bindings + steps
 *   2. Resolve bindings: lookup missing names via getNames(), assign temp UIDs
 *   3. Execute steps sequentially: build fact objects, call submitBinaryFact,
 *      track temp UID → real UID mapping
 *   4. Return created fact UIDs and first new entity UID
 */
@Injectable()
export class MethodInterpreterService {
  private readonly logger = new Logger(MethodInterpreterService.name);

  async execute(definition: string, ctx: MethodContext): Promise<MethodResult> {
    const parsed = parseMethodDSL(definition);

    // Phase 1: Resolve all bindings
    const refs = await this.resolveBindings(parsed.bindings, ctx);

    // Phase 2: Execute fact steps sequentially
    const createdFacts: number[] = [];
    const tempUidMap = new Map<number, number>(); // tempUid → realUid
    let firstNewEntityUid: number | undefined;

    const collectionUid = ctx.visibleCollections[0] ?? null;

    for (const step of parsed.steps) {
      const lh = this.resolveStepRef(step.lhRef, refs, tempUidMap);
      const rh = this.resolveStepRef(step.rhRef, refs, tempUidMap);

      // Resolve relation name
      const relNames = await ctx.gellishBaseService.getNames(step.relUid);
      const relName = relNames?.[0] ?? '';

      // Build fact object
      const fact: Record<string, any> = {
        lh_object_uid: lh.uid,
        lh_object_name: lh.name,
        rel_type_uid: step.relUid,
        rel_type_name: relName,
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

      // Submit fact
      const result = await ctx.factService.submitBinaryFact(fact);
      createdFacts.push(result.fact_uid);

      // Track temp UID → real UID mapping
      if (lh.uid >= 1 && lh.uid <= 99) {
        tempUidMap.set(lh.uid, result.lh_object_uid);
        if (firstNewEntityUid === undefined) {
          firstNewEntityUid = result.lh_object_uid;
        }
      }
      if (rh.uid >= 1 && rh.uid <= 99) {
        tempUidMap.set(rh.uid, result.rh_object_uid);
      }
    }

    return {
      createdFacts,
      entityUid: firstNewEntityUid,
    };
  }

  /**
   * Resolve all let bindings into a name → ResolvedRef map.
   * Auto-resolves missing name variables via getNames().
   */
  private async resolveBindings(
    bindings: DSLBinding[],
    ctx: MethodContext,
  ): Promise<Map<string, ResolvedRef>> {
    const refs = new Map<string, ResolvedRef>();
    const params = ctx.params;

    // Collect all UIDs that need name lookups
    const nameLookups = new Map<string, number>(); // nameVar → uid to look up

    for (const binding of bindings) {
      if (binding.type === 'ref') {
        const uid = this.resolveVar(binding.uidVar, params, ctx);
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
      } else if (binding.type === 'new') {
        // New entity — temp UID assigned at parse time
        refs.set(binding.name, { uid: binding.tempUid, name: '' });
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

    // Resolve name expressions for new() bindings
    for (const binding of bindings) {
      if (binding.type === 'new') {
        const ref = refs.get(binding.name)!;
        ref.name = this.interpolateNameExpr(binding.nameExpr, params, ctx, refs);
      }
    }

    return refs;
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
   * Resolve a step's $ref to a uid/name pair.
   * Checks resolved refs map, applying temp→real UID mapping.
   */
  private resolveStepRef(
    refName: string,
    refs: Map<string, ResolvedRef>,
    tempUidMap: Map<number, number>,
  ): ResolvedRef {
    const ref = refs.get(refName);
    if (!ref) {
      throw new Error(`Unresolved reference: ${refName}`);
    }

    // If this is a temp UID that's been resolved, use the real UID
    const realUid = tempUidMap.get(ref.uid);
    if (realUid !== undefined) {
      return { uid: realUid, name: ref.name };
    }

    return ref;
  }
}
