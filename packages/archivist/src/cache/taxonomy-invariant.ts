import { CacheService } from "./cache.service";
import {
  LinearizationService,
  LineageC3Error,
} from "../linearization/linearization.service";
import { Uid } from "@relica/types";

/**
 * The taxonomy cache invariant (#1047), checked for given entities and
 * everything below them:
 * - an entity's stored lineage equals `calculateLineage` (none when it has no
 *   lineage);
 * - an entity is never a member of its own subtypes set;
 * - every ancestor in its lineage lists it as a subtype;
 * - every member of its subtypes set has it in its stored lineage.
 *
 * A scoped port of `taxonomy-cache-audit/scripts/redis-taxonomy-cache-drift-all-kinds.js`, used by
 * tests to assert the caches after exercising a write path.
 */
export interface TaxonomyViolation {
  uid: Uid;
  rule:
    | "lineage-mismatch"
    | "stale-lineage"
    | "self-subtype"
    | "missing-from-ancestor"
    | "subtype-without-ancestor";
  detail: string;
}

export async function checkTaxonomyInvariant(
  uids: Iterable<Uid>,
  cache: CacheService,
  linearization: LinearizationService,
): Promise<TaxonomyViolation[]> {
  const entities = new Set<Uid>();
  for (const uid of uids) {
    entities.add(uid);
    for (const d of await cache.allDescendantsOf(uid)) entities.add(d);
  }

  const violations: TaxonomyViolation[] = [];
  for (const uid of entities) {
    let expected: Uid[];
    try {
      expected =
        (await linearization.calculateLineage(uid, null, { strict: true })) ??
        [];
    } catch (error) {
      if (!(error instanceof LineageC3Error)) throw error;
      expected = [];
    }
    const stored = await cache.lineageOf(uid);

    if (expected.length === 0 && stored.length > 0) {
      violations.push({
        uid,
        rule: "stale-lineage",
        detail: `stored [${stored}], expected none`,
      });
    } else if (stored.join() !== expected.join()) {
      violations.push({
        uid,
        rule: "lineage-mismatch",
        detail: `stored [${stored}], expected [${expected}]`,
      });
    }

    if (await cache.hasSubtype(uid, uid)) {
      violations.push({ uid, rule: "self-subtype", detail: "" });
    }
    for (const ancestor of expected.slice(1)) {
      if (!(await cache.hasSubtype(ancestor, uid))) {
        violations.push({
          uid,
          rule: "missing-from-ancestor",
          detail: `not in subtypes of ${ancestor}`,
        });
      }
    }
    for (const member of await cache.allDescendantsOf(uid)) {
      if (!(await cache.lineageOf(member)).includes(uid)) {
        violations.push({
          uid,
          rule: "subtype-without-ancestor",
          detail: `subtype ${member} has no ${uid} in its lineage`,
        });
      }
    }
  }
  return violations;
}
