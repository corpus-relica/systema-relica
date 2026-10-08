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

/** A thing's name for a message, as `kindLabel`, else "thing <uid>". */
async function thingLabel(ctx: MethodContext, uid: number): Promise<string> {
  const label = await kindLabel(ctx, uid);
  return label === `kind ${uid}` ? `thing ${uid}` : label;
}

/**
 * The caller can see the thing: one of its defining facts (1146, 1225, 1726
 * with it on the left) is in their collections. An empty scope sees nothing.
 */
async function isVisible(ctx: MethodContext, uid: number): Promise<boolean> {
  if (ctx.visibleCollections.length === 0) return false;
  const rows = await ctx.graphService.execQuery(
    `SELECT 1 FROM facts
      WHERE lh_object_uid = $1 AND rel_type_uid IN (1146, 1225, 1726)
        AND collection_uid = ANY($2::bigint[])
      LIMIT 1`,
    [uid, ctx.visibleCollections],
  );
  return (rows?.length ?? 0) > 0;
}

/**
 * Relations `relateTo` leaves to their own methods, with all their subtypes
 * (the taxonomy caches read 1146/1726 exactly, so a subtype would slip past
 * them). Create Binary Fact refuses the same four (Clarity2
 * `binary-fact.writer.ts` REFUSED_RELATIONS, pointing at forms); 1726 first,
 * as there.
 */
const REFUSED_RELATIONS: { uid: number; message: string }[] = [
  { uid: 1726, message: "qualifies a kind with a value: use addQualification" },
  { uid: 1146, message: "makes a kind: use createKind" },
  { uid: 1225, message: "classifies an individual: use create, createOccurrence or reclassify" },
  { uid: 1980, message: "gives a thing a name: use addAlias" },
];

/**
 * The names `addAlias` gives, and what each may name: Add Name's relations
 * (Clarity2 `name.writer.ts` NAME_RELATIONS, #1194); change both together.
 */
const NAME_RELATIONS = new Map<
  number,
  { label: string; names: "anything" | "kind of occurrence" | "kind of relation" }
>([
  [1981, { label: "A synonym", names: "anything" }],
  [1982, { label: "An abbreviation", names: "anything" }],
  [1983, { label: "A code", names: "anything" }],
  [1984, { label: "A noun form", names: "kind of occurrence" }],
  [1985, { label: "An active form", names: "kind of occurrence" }],
  [1986, { label: "An inverse", names: "kind of relation" }],
  [5523, { label: "A symbol", names: "anything" }],
]);

/** 910035 "natural language": its values are the languages. */
const NATURAL_LANGUAGE = 910035;
/** 589211 "international": the library's codes are in it. */
const INTERNATIONAL = 589211;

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
 * runtime" (#871). Three maps, three consumers, three return contracts
 * (BINDING_FUNCTIONS, #1269, gives a `let` a computed value; see below):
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

/**
 * What a binding function gives its `let`: a UID and name (a ref, like
 * `$uid.$name`), or a name alone (text, like `str()`).
 */
export interface BindingValue {
  uid?: number;
  name: string;
}

/**
 * A binding function (#1269) computes a value a method body can't: the DSL has
 * no arithmetic or string operations. `let $x = fn($a, 6)` passes each `$ref`
 * resolved (a param's raw value, else the ref's `{uid, name}`) and each number
 * literal as a number. Pure and synchronous; a thrown Error aborts the method
 * with its message, like a false `assert:`.
 */
export type BindingFunction = (args: unknown[]) => BindingValue;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Archivist reads a UID from 15,000,000 to 30,000,000 as a date (validation.service.ts). */
const DATE_YEARS = { min: 1500, max: 2999 };

function wholeNumber(fn: string, what: string, value: unknown): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (value == null || String(value).trim() === "" || !Number.isInteger(n)) {
    throw new Error(`${fn}: the ${what} must be a whole number; got ${JSON.stringify(value)}`);
  }
  return n;
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "name" in value) {
    return String((value as BindingValue).name);
  }
  return value == null ? "" : String(value);
}

function expectFnArgs(fn: string, args: unknown[], count: number) {
  if (args.length !== count) {
    throw new Error(`${fn} expects ${count} argument(s); got ${args.length}`);
  }
}

export const BINDING_FUNCTIONS: Record<string, BindingFunction> = {
  /**
   * #1269, *Formal English* §7.5.3: a date is a one-day period whose UID is
   * the date itself, named MM/DD/YYYY (Clarity2 `dayDate`, the Create Date
   * form). `dateOf(1996, 2, 19)` → 19960219 "02/19/1996". The caller gives
   * the date as numbers, so there is no written format to get wrong.
   */
  dateOf: (args) => {
    expectFnArgs("dateOf", args, 3);
    const year = wholeNumber("dateOf", "year", args[0]);
    const month = wholeNumber("dateOf", "month", args[1]);
    const day = wholeNumber("dateOf", "day", args[2]);
    if (year < DATE_YEARS.min || year > DATE_YEARS.max) {
      throw new Error(
        `dateOf: ${year} is outside the years a date can have (${DATE_YEARS.min}–${DATE_YEARS.max})`,
      );
    }
    if (month < 1 || month > 12) {
      throw new Error(`dateOf: ${month} isn't a month (1–12)`);
    }
    const asDate = new Date(Date.UTC(year, month - 1, day));
    if (day < 1 || asDate.getUTCMonth() !== month - 1) {
      throw new Error(`dateOf: ${MONTHS[month - 1]} ${day}, ${year} isn't a date`);
    }
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      uid: year * 10000 + month * 100 + day,
      name: `${pad(month)}/${pad(day)}/${year}`,
    };
  },

  /**
   * #1269: the opening words of a text, for short names (MDR-002 51: a
   * spoken line's content is named "Cypher's line: Let's see…"). "…" only
   * when words were left out; spaces are collapsed.
   */
  firstWords: (args) => {
    expectFnArgs("firstWords", args, 2);
    const count = wholeNumber("firstWords", "word count", args[1]);
    if (count < 1) throw new Error(`firstWords: the word count must be at least 1; got ${count}`);
    const words = textOf(args[0]).trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) throw new Error("firstWords: the text is empty");
    const kept = words.slice(0, count).join(" ");
    return { name: words.length > count ? `${kept}…` : kept };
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
   * #1269 `relateTo`: `assert: factMayBeWritten($self, $relationUid, $target)`
   * before `$self > $relationUid > $target`. The method form of Create Binary
   * Fact (#1124): the taxonomy and name families are refused (each has its own
   * method), both ends must be visible to the caller (else one opaque refusal,
   * #898), a fact with the same relation between the same two things, either
   * way round, is refused naming it, and Submit's own check (names, required
   * roles, role playability) decides the rest. The caller orients the fact:
   * role 1 on the left.
   */
  factMayBeWritten: async (ctx, argUids) => {
    expectArgs("factMayBeWritten", argUids, 3);
    const [lhUid, relUid, rhUid] = argUids;

    const chain = [relUid, ...(await ctx.cacheService.lineageOf(relUid))];
    const refused = REFUSED_RELATIONS.find((r) => chain.includes(r.uid));
    if (refused) {
      return {
        valid: false,
        message: `${await thingLabel(ctx, relUid)} ${refused.message}`,
      };
    }

    for (const uid of [lhUid, rhUid]) {
      if (!(await isVisible(ctx, uid))) {
        return {
          valid: false,
          message: `relateTo: your privileges do not permit relating ${lhUid} to ${rhUid}`,
        };
      }
    }

    const existing = await ctx.graphService.execQuery(
      `SELECT fact_uid, lh_object_name, rel_type_name, rh_object_name FROM facts
        WHERE rel_type_uid = $1
          AND ((lh_object_uid = $2 AND rh_object_uid = $3)
            OR (lh_object_uid = $3 AND rh_object_uid = $2))
          AND collection_uid = ANY($4::bigint[])
        ORDER BY fact_uid LIMIT 1`,
      [relUid, lhUid, rhUid, ctx.visibleCollections],
    );
    const dup = existing?.[0];
    if (dup) {
      return {
        valid: false,
        message: `${dup.lh_object_name} ${dup.rel_type_name} ${dup.rh_object_name} already exists (fact ${dup.fact_uid})`,
      };
    }

    const check = await ctx.factService.checkBatch([
      { lh_object_uid: lhUid, rel_type_uid: relUid, rh_object_uid: rhUid },
    ]);
    if (check.valid) return { valid: true };
    const reasons = check.validationErrors.map((e) => e.message).filter(Boolean);
    return {
      valid: false,
      message: reasons.length > 0 ? reasons.join("; ") : (check.message ?? "the fact is not valid"),
    };
  },

  /**
   * #1269 `addAlias`: `assert: nameMayBeGiven($self, $relationUid)`. The name
   * relations and rules of the Add Name form (#1194): a synonym, abbreviation,
   * code or symbol names anything; a noun or active form only a kind of
   * occurrence; an inverse only a kind of relation. A `languageUid` param, when
   * given, must be a language (a value of 910035 natural language, or 589211
   * "international").
   */
  nameMayBeGiven: async (ctx, argUids) => {
    expectArgs("nameMayBeGiven", argUids, 2);
    const [thingUid, relUid] = argUids;
    const relation = NAME_RELATIONS.get(relUid);
    if (!relation) {
      return {
        valid: false,
        message: `${await thingLabel(ctx, relUid)} isn't a name relation: a synonym (1981), an abbreviation (1982), a code (1983), a noun form (1984), an active form (1985), an inverse (1986) or a symbol (5523)`,
      };
    }
    if (relation.names !== "anything") {
      const isKind = (
        await ctx.graphService.execQuery(
          `SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1146 LIMIT 1`,
          [thingUid],
        )
      )?.length > 0;
      const wanted = relation.names === "kind of relation" ? "relation" : "occurrence";
      if (!isKind || (await categoryOf(ctx, thingUid)) !== wanted) {
        return {
          valid: false,
          message: `${relation.label} is a name for a ${relation.names}, and ${await thingLabel(ctx, thingUid)} isn't one`,
        };
      }
    }
    const languageUid = ctx.params?.languageUid;
    if (languageUid != null && languageUid !== "") {
      const lang = Number(languageUid);
      const isLanguage =
        lang === INTERNATIONAL ||
        (
          await ctx.graphService.execQuery(
            `SELECT 1 FROM facts
              WHERE lh_object_uid = $1 AND rel_type_uid = 1726 AND rh_object_uid = $2
              LIMIT 1`,
            [lang, NATURAL_LANGUAGE],
          )
        )?.length > 0;
      if (!isLanguage) {
        return {
          valid: false,
          message: `${await thingLabel(ctx, lang)} isn't a language`,
        };
      }
    }
    return { valid: true };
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
