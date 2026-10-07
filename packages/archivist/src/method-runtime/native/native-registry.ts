import type { MethodContext } from "../method-runtime.types";

/** Categories with no individuals: roles are played, relations relate (#1268, #1127). */
const NOT_INSTANTIABLE = new Set(["role", "relation"]);

/**
 * A category with its article: "a role", "an occurrence"; information is a
 * mass noun, so it takes none ("is information").
 */
const withArticle = (word: string) =>
  word === "information"
    ? word
    : `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`;

/**
 * A kind's name for a refusal message: from a defining fact the caller can
 * see, else just its UID (a hidden kind's name is not given away, #898).
 */
async function kindLabel(ctx: MethodContext, uid: number): Promise<string> {
  if (ctx.visibleCollections.length > 0) {
    const rows = await ctx.graphService.execQuery(
      `SELECT lh_object_name FROM facts
        WHERE lh_object_uid = $1 AND rel_type_uid IN (1146, 1726, 1225)
          AND collection_uid = ANY($2::bigint[])
        ORDER BY fact_uid LIMIT 1`,
      [uid, ctx.visibleCollections],
    );
    const name = rows?.[0]?.lh_object_name;
    if (name) return `"${name}" (${uid})`;
  }
  return `kind ${uid}`;
}

/**
 * A kind's category, unscoped: whether a kind is a role is taxonomy, the same
 * for every caller, and the scoped lookup answers "anything" for an empty
 * scope, which would let every kind through.
 */
const categoryOf = (ctx: MethodContext, uid: number) =>
  ctx.gellishBaseService._getCategoryInternal(uid);

function expectArgs(name: string, argUids: number[], count: number) {
  if (argUids.length !== count || argUids.some((u) => u == null)) {
    throw new Error(
      `assert: ${name} expects ${count} argument(s); got [${argUids.join(", ")}]`,
    );
  }
}

/**
 * Named catalog of "atomic TS-defined operations at the base of the method
 * runtime" (#871). Two maps, two consumers, two return contracts:
 *
 *   - NATIVE_READERS    → dispatched as NATIVE methods. Return graph CURRENCY
 *                         (a returnMap of UID / fact-UID refs) that the SHARED
 *                         resolution layer hydrates — byte-identical to a DSL
 *                         method's returnMap. Value ESCAPES to the caller.
 *   - ASSERT_VALIDATORS → invoked by the DSL `assert:` gate. Return a VERDICT
 *                         consumed by the interpreter (abort-or-continue). Value
 *                         NEVER escapes to the caller, so it is exempt from the
 *                         currency rule.
 *
 * The stable string KEY is the contract. The graph/DSL only ever names the key
 * (`{ native: "getRequiredRoles" }`, `assert: reclassificationValid(...)`) — it
 * never references a file or function. Entries close over `ctx.<service>`, so
 * the real instances still come from Nest DI via MethodContext. Refactor-safe:
 * moving a backing TS function touches exactly one line here.
 *
 * See #879 for the longer-term policy on which readers should be TS-primary.
 */

/**
 * A native reader receives the invocation context and returns a returnMap in
 * graph currency. The receiver is `ctx.entityUid`; args live in `ctx.params`.
 * Keys with no value are simply omitted (an empty map → passthrough, exactly
 * like a DSL reader that binds nothing).
 */
export type NativeReader = (
  ctx: MethodContext,
) => Promise<Record<string, number | number[]>>;

export const NATIVE_READERS: Record<string, NativeReader> = {
  /**
   * Surface #841's required-role resolver as a dispatchable envelope method on
   * relation kinds (2850). Returns the EFFECTIVE 4731 / 4733 required-role FACTS
   * as fact-UID refs → hydrated to ResolvedFacts (role kind = rh, defining
   * ancestor = lh, slot = rel). #841's public {uid,name,definedOn} shape is left
   * untouched (its clarity2 consumer depends on it); this reads the shared walk.
   */
  getRequiredRoles: async (ctx) => {
    const { role1Fact, role2Fact } =
      await ctx.gellishBaseService.getEffectiveRequiredRoleFacts(ctx.entityUid);
    const returnMap: Record<string, number> = {};
    if (role1Fact) returnMap.role1 = Number(role1Fact.fact_uid);
    if (role2Fact) returnMap.role2 = Number(role2Fact.fact_uid);
    return returnMap;
  },
};

/** Verdict returned by an assert validator; consumed by the `assert:` gate. */
export interface AssertVerdict {
  valid: boolean;
  message?: string;
}

/**
 * An assert validator receives the context plus the ordered UID args resolved
 * from the `assert: name($a, $b)` refs, and returns a verdict. A false verdict
 * ABORTS the whole method (interpreter throws → Portal 422) with `message`.
 */
export type AssertValidator = (
  ctx: MethodContext,
  argUids: number[],
) => Promise<AssertVerdict>;

export const ASSERT_VALIDATORS: Record<string, AssertValidator> = {
  /**
   * #1268: `create` (and `reclassify`) refuse a kind that can have no
   * individuals: a role or a relation. A kind reported as "anything" (the
   * root, an orphan, a cold cache) passes, as before.
   */
  kindMayBeInstantiated: async (ctx, argUids) => {
    expectArgs("kindMayBeInstantiated", argUids, 1);
    const [kindUid] = argUids;
    const category = await categoryOf(ctx, kindUid);
    if (!NOT_INSTANTIABLE.has(category)) return { valid: true };
    return {
      valid: false,
      message: `${await kindLabel(ctx, kindUid)} is ${withArticle(category)}, and nothing can be classified as ${withArticle(category)}`,
    };
  },

  /**
   * #1268: a kind-taking method checks the category its name promises:
   * `assert: kindInCategoryOf($kindRef, $root)` with `let $root = 193671`
   * (occurrence) etc. Exact: the kind's category must be the root's own, so
   * an occurrence kind is not a state kind and a role is not an aspect.
   */
  kindInCategoryOf: async (ctx, argUids) => {
    expectArgs("kindInCategoryOf", argUids, 2);
    const [kindUid, rootUid] = argUids;
    const category = await categoryOf(ctx, kindUid);
    const wanted = await categoryOf(ctx, rootUid);
    if (category === wanted) return { valid: true };
    return {
      valid: false,
      message: `${await kindLabel(ctx, kindUid)} is ${category === "anything" ? "in no category" : withArticle(category)}, not a kind of ${wanted}`,
    };
  },

  /**
   * #868 reclassify gate. Delta-checked: a fact counts as a violation only if
   * the swap flips it valid→invalid, so pre-existing bad data never blocks.
   * Lives in FactService (needs getAllRelatedFacts + validationService).
   */
  reclassificationValid: async (ctx, argUids) => {
    const [individualUid, newKindUid] = argUids;
    if (individualUid == null || newKindUid == null) {
      throw new Error(
        `assert: reclassificationValid expects (individual, newKind); got [${argUids.join(", ")}]`,
      );
    }
    const result = await ctx.factService.validateReclassification(
      individualUid,
      newKindUid,
      ctx.visibleCollections,
    );
    if (result.valid) return { valid: true };
    if (result.restricted) {
      // #898: at least one violating fact lies outside the caller's
      // visibleCollections. Generic denial ONLY — no counts, no fact detail,
      // no partial listing of visible violations, no acknowledgment that an
      // unseen fact exists; the deny must read like a plain authorization
      // failure so it is not an oracle for hidden data.
      return {
        valid: false,
        message: `reclassify blocked: your privileges do not permit reclassifying entity ${individualUid} to kind ${newKindUid}`,
      };
    }
    const detail = result.violations
      .map(
        (v) =>
          `${v.message ?? "role not playable"} [fact ${v.factUid}, rel ${v.relTypeUid}]`,
      )
      .join("; ");
    return {
      valid: false,
      message: `reclassify blocked: entity ${individualUid} cannot become kind ${newKindUid} — ${result.violations.length} relation(s) would break: ${detail}`,
    };
  },
};
