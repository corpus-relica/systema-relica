import { Fact } from '@relica/types';

/**
 * FactGenerator — Generates Fact objects from GNS `create` patterns.
 *
 * Ported from old WorkflowManager.fuckit() (workflowManager.ts:178-233).
 *
 * Parsing rules:
 * - Each expression is `LH > RelType > RH` with parts separated by ` > `
 * - Each part is `ID.Name` (split on first `.`)
 * - `?`-prefixed IDs are variable references → look up Name in context
 * - `@`-prefixed expressions (directives like `@full_definition`) are skipped
 * - Trailing `*` or `+` on names are stripped (cardinality markers)
 * - Dedup facts by quintuple key (lh_uid:lh_name:rel_uid:rh_uid:rh_name)
 */

export type ContextLookup = (
  name: string,
) => { uid: number; value: string } | null;

/**
 * Resolve placeholder UIDs from a set of patterns.
 *
 * Scans patterns for ?N.Name references, looks up each Name in context,
 * and records the first UID found for each ?N number. This establishes
 * the ?N → UID binding (GEL semantics: same ?N = same entity).
 */
function resolvePatternUids(
  patterns: string[],
  lookup: ContextLookup,
  resolvedUids: Map<string, number>,
): void {
  for (const expression of patterns) {
    if (expression.startsWith('@')) continue;
    const parts = expression
      .split('>')
      .map((e) => e.trim())
      .map((e) => {
        const dotIndex = e.indexOf('.');
        if (dotIndex === -1) return [e, e];
        return [e.substring(0, dotIndex), e.substring(dotIndex + 1)];
      });
    for (const [id, name] of parts) {
      if (id.startsWith('?')) {
        const num = id.substring(1);
        if (!resolvedUids.has(num)) {
          const obj = lookup(name);
          if (obj?.uid != null) resolvedUids.set(num, obj.uid);
        }
      }
    }
  }
}

/**
 * Generate facts from a set of GNS create patterns.
 *
 * Placeholder ?N numbers are the primary entity identifiers (GEL semantics):
 * same ?N across patterns = same entity UID. The resolvedUids map should be
 * pre-seeded from match patterns so that ?N bindings are established before
 * create patterns are processed.
 */
export function generateFacts(
  patterns: string[],
  lookup: ContextLookup,
  resolvedUids: Map<string, number> = new Map(),
): Fact[] {
  const facts: Fact[] = [];

  // Resolve any remaining ?N UIDs from the create patterns themselves
  resolvePatternUids(patterns, lookup, resolvedUids);

  for (const expression of patterns) {
    // Skip @-prefixed directives
    if (expression.startsWith('@')) continue;

    const parts = expression
      .split('>')
      .map((e) => e.trim())
      .map((e) => {
        const dotIndex = e.indexOf('.');
        if (dotIndex === -1) return [e, e];
        const id = e.substring(0, dotIndex);
        let name = e.substring(dotIndex + 1);
        // Strip trailing cardinality markers
        if (name.endsWith('*') || name.endsWith('+')) {
          name = name.substring(0, name.length - 1);
        }
        return [id, name];
      });

    if (parts.length < 3) continue;

    let lh_object_uid: any = parts[0][0];
    let lh_object_name: any = parts[0][1];
    let rh_object_uid: any = parts[2][0];
    let rh_object_name: any = parts[2][1];

    if (lh_object_uid.startsWith('?')) {
      const num = lh_object_uid.substring(1);
      const lhObj = lookup(lh_object_name);
      lh_object_name = lhObj?.value;
      lh_object_uid = resolvedUids.get(num) ?? lhObj?.uid;
    }

    if (rh_object_uid.startsWith('?')) {
      const num = rh_object_uid.substring(1);
      const rhObj = lookup(rh_object_name);
      rh_object_name = rhObj?.value;
      rh_object_uid = resolvedUids.get(num) ?? rhObj?.uid;
    }

    const fact: Fact = {
      fact_uid: 1,
      lh_object_uid,
      lh_object_name: lh_object_name || '',
      rel_type_uid: Number(parts[1][0]),
      rel_type_name: parts[1][1],
      rh_object_uid,
      rh_object_name: rh_object_name || '',
    };

    facts.push(fact);
  }

  return facts;
}

/**
 * Check if a fact has complete names (non-empty lh and rh names).
 */
export function isCompleteFact(fact: Fact): boolean {
  return (
    (fact.lh_object_name ?? '') !== '' && (fact.rh_object_name ?? '') !== ''
  );
}

/**
 * Dedup facts by quintuple key.
 */
export function dedupFacts(facts: Fact[]): Fact[] {
  const seen = new Map<string, Fact>();
  for (const f of facts) {
    const key = `${f.lh_object_uid}:${f.lh_object_name}:${f.rel_type_uid}:${f.rh_object_uid}:${f.rh_object_name}`;
    if (!seen.has(key)) {
      seen.set(key, f);
    }
  }
  return Array.from(seen.values());
}

/**
 * Generate and filter facts for all steps in a workflow, matching old
 * WorkflowManager.facts behavior:
 * - Required steps: include all facts
 * - Optional steps: include only complete facts (both names non-empty)
 * - Dedup by quintuple key
 *
 * Match patterns are resolved first to establish ?N → UID bindings
 * before create patterns are processed (GEL semantics).
 */
export function generateAllFacts(
  steps: Array<{
    stepId: string;
    required: boolean;
    matchPatterns?: string[];
    createPatterns: string[];
  }>,
  lookup: ContextLookup,
): Fact[] {
  const allFacts: Fact[] = [];

  for (const step of steps) {
    // ?N bindings are scoped per step — each step has its own namespace
    const resolvedUids = new Map<string, number>();

    // Seed ?N bindings from match patterns first
    if (step.matchPatterns) {
      resolvePatternUids(step.matchPatterns, lookup, resolvedUids);
    }

    const facts = generateFacts(step.createPatterns, lookup, resolvedUids);

    if (step.required) {
      allFacts.push(...facts);
    } else {
      // For optional steps, only include if at least one fact is complete
      const hasComplete = facts.some(isCompleteFact);
      if (hasComplete) {
        allFacts.push(...facts.filter(isCompleteFact));
      }
    }
  }

  return dedupFacts(allFacts);
}
