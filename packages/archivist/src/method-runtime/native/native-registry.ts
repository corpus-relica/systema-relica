import {
  dayUidOf,
  isUid,
  numberKindOf,
  numberUidOf,
  type Uid,
} from "@relica/types";
import type { MethodContext } from "../method-runtime.types";
import { callerScopeOf } from "../caller-scope";
import { isGrounded } from "../../fact/grounding";
import { byFactUid } from "../../graph/uid-order";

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
async function kindLabel(ctx: MethodContext, uid: Uid): Promise<string> {
  if (ctx.visibleCollections.length > 0) {
    const rows = await ctx.graphService.execQuery<{ lh_object_name: string }>(
      `SELECT lh_object_name FROM facts
        WHERE lh_object_uid = $1 AND rel_type_uid IN ('1146', '1726', '1225')
          AND collection_uid = ANY($2::text[])
        ORDER BY ${byFactUid()} LIMIT 1`,
      [uid, ctx.visibleCollections],
    );
    const name = rows?.[0]?.lh_object_name;
    if (name) return `"${name}" (${uid})`;
  }
  return `kind ${uid}`;
}

/** A thing's name for a message, as `kindLabel`, else "thing <uid>". */
async function thingLabel(ctx: MethodContext, uid: Uid): Promise<string> {
  const label = await kindLabel(ctx, uid);
  return label === `kind ${uid}` ? `thing ${uid}` : label;
}

/**
 * The caller can see the thing: one of its defining facts (1146, 1225, 1726
 * with it on the left) is in their collections. An empty scope sees nothing.
 */
async function isVisible(ctx: MethodContext, uid: Uid): Promise<boolean> {
  if (ctx.visibleCollections.length === 0) return false;
  const rows = await ctx.graphService.execQuery(
    `SELECT 1 FROM facts
      WHERE lh_object_uid = $1 AND rel_type_uid IN ('1146', '1225', '1726')
        AND collection_uid = ANY($2::text[])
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
const REFUSED_RELATIONS: { uid: Uid; message: string }[] = [
  {
    uid: "1726",
    message: "qualifies a kind with a value: use addQualification",
  },
  { uid: "1146", message: "makes a kind: use createKind" },
  {
    uid: "1225",
    message:
      "classifies an individual: use create, createOccurrence or reclassify",
  },
  { uid: "1980", message: "gives a thing a name: use addAlias" },
];

/**
 * The names `addAlias` gives, and what each may name: Add Name's relations
 * (Clarity2 `name.writer.ts` NAME_RELATIONS, #1194); change both together.
 */
const NAME_RELATIONS = new Map<
  Uid,
  {
    label: string;
    names: "anything" | "kind of occurrence" | "kind of relation";
  }
>([
  ["1981", { label: "A synonym", names: "anything" }],
  ["1982", { label: "An abbreviation", names: "anything" }],
  ["1983", { label: "A code", names: "anything" }],
  ["1984", { label: "A noun form", names: "kind of occurrence" }],
  ["1985", { label: "An active form", names: "kind of occurrence" }],
  ["1986", { label: "An inverse", names: "kind of relation" }],
  ["5523", { label: "A symbol", names: "anything" }],
]);

/** 910035 "natural language": its values are the languages. */
const NATURAL_LANGUAGE = "910035";
/** 589211 "international": the library's codes are in it. */
const INTERNATIONAL = "589211";

/** 730000 "anything": the root, which every kind reaches and no fact defines. */
const ANYTHING = "730000";

/** Like `isVisible`, but the root counts as seen: it has no defining fact. */
const isSeen = async (ctx: MethodContext, uid: Uid) =>
  uid === ANYTHING || isVisible(ctx, uid);

/** The thing reaches the root on its (overlay-aware) lineage, itself first. */
const reachesAnything = async (ctx: MethodContext, uid: Uid) =>
  uid === ANYTHING ||
  (await ctx.cacheService.lineageOf(uid)).includes(ANYTHING);

/** A fact `lh > rel > rh` with exactly that relation, in the caller's collections. */
async function hasFact(
  ctx: MethodContext,
  lh: Uid,
  rel: Uid,
  rh?: Uid,
): Promise<boolean> {
  if (ctx.visibleCollections.length === 0) return false;
  const rows = await ctx.graphService.execQuery(
    `SELECT 1 FROM facts
      WHERE lh_object_uid = $1 AND rel_type_uid = $2
        AND ($3::text IS NULL OR rh_object_uid = $3)
        AND collection_uid = ANY($4::text[])
      LIMIT 1`,
    [lh, rel, rh ?? null, ctx.visibleCollections],
  );
  return (rows?.length ?? 0) > 0;
}

/** A kind: the root, or something with a 1146 fact (any collection: taxonomy). */
async function isKind(ctx: MethodContext, uid: Uid): Promise<boolean> {
  if (uid === ANYTHING) return true;
  const rows = await ctx.graphService.execQuery(
    `SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1146' LIMIT 1`,
    [uid],
  );
  return (rows?.length ?? 0) > 0;
}

/**
 * Why `uid` can't be the new supertype or kind: not a kind, or a kind that
 * doesn't reach "anything" (its subtypes and individuals would be ungrounded).
 */
async function notAGroundedKind(
  ctx: MethodContext,
  uid: Uid,
): Promise<string | undefined> {
  if (!(await isKind(ctx, uid)))
    return `${await thingLabel(ctx, uid)} isn't a kind`;
  if (!(await reachesAnything(ctx, uid))) {
    return `${await kindLabel(ctx, uid)} doesn't reach "anything" (${ANYTHING}), so nothing under it would either`;
  }
  return undefined;
}

/**
 * A kind's category, unscoped: whether a kind is a role is taxonomy, the same
 * for every caller, and the scoped lookup answers "anything" for an empty
 * scope, which would let every kind through.
 */
const categoryOf = (ctx: MethodContext, uid: Uid) =>
  ctx.gellishBaseService._getCategoryInternal(uid);

function expectArgs(name: string, argUids: Uid[], count: number) {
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
) => Promise<Record<string, Uid | Uid[]>>;

/**
 * 1393 "is a next version of" (Gellish Part 4 §7.1.3): each version is its
 * own piece of information, role 1 the next version, role 2 the one before.
 */
export const NEXT_VERSION_OF = "1393";

/** The version tree the called piece of information belongs to (#1358). */
const versionTreeOf = (ctx: MethodContext) =>
  ctx.factService.relationTree(
    ctx.entityUid,
    NEXT_VERSION_OF,
    ctx.visibleCollections,
  );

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
    const returnMap: Record<string, Uid> = {};
    if (role1Fact) returnMap.role1 = role1Fact.fact_uid;
    if (role2Fact) returnMap.role2 = role2Fact.fact_uid;
    return returnMap;
  },

  /**
   * #1262 `rename(name)` on anything: #1074's entity rename as a method, with
   * the invoker's scope, so its rules apply unchanged (every defining fact in
   * a collection the caller may write; collections, method definitions and
   * system kinds refused). It joins the run's transaction, so a dry run rolls
   * it back and a failing script commit undoes it. A rename creates and
   * deletes no fact, so a dry run lists nothing; the returned entity carries
   * the new name.
   */
  renameEntity: async (ctx) => {
    const name = String(ctx.params?.name ?? "").trim();
    if (name === "") throw new Error("rename: the new name is empty");
    if (!ctx.entityRetrievalService) {
      throw new Error("rename: renaming isn't available in this runtime");
    }
    const result = await ctx.entityRetrievalService.renameEntity(
      ctx.entityUid,
      name,
      callerScopeOf(ctx),
    );
    if (!result.success) throw new Error(result.error ?? "rename failed");
    return { entity: ctx.entityUid };
  },

  /**
   * #1186 `getVersions()` on information: every version in the tree the
   * piece of information belongs to (1393 either way, scoped, at most 100),
   * oldest first, itself included. A tree because versions branch; the DSL
   * can't walk one. The walk is Archivist's relation tree (#1358), the same
   * one Clarity2's value model reads.
   */
  getVersions: async (ctx) => ({
    versions: (await versionTreeOf(ctx)).members,
  }),

  /**
   * #1186 `getCurrentVersions()` on information: the tree's branch ends, the
   * versions nothing is a next version of (even one past the cap). One for a
   * chain, several when it branched, none in an empty scope.
   */
  getCurrentVersions: async (ctx) => ({
    current: (await versionTreeOf(ctx)).ends,
  }),
};

/**
 * What a binding function gives its `let`: a UID and name (a ref, like
 * `$uid.$name`), or a name alone (text, like `str()`).
 */
export interface BindingValue {
  /** Absent or null for text: a name with no entity behind it. */
  uid?: Uid | null;
  name: string;
}

/**
 * A binding function (#1269) computes a value a method body can't: the DSL has
 * no arithmetic or string operations. `let $x = fn($a, 6)` passes each `$ref`
 * resolved (a param's raw value, else the ref's `{uid, name}`), `undefined`
 * for an absent optional `$ref?`, and each number literal as a number. It may
 * READ the graph through `ctx` (#1262; it runs in the run's scope, so it sees
 * the run's own writes) but never writes: a native write would be invisible
 * to dry runs. A thrown Error aborts the method with its message, like a false
 * `assert:`. `null` means "nothing" (#1315): the `let` stays unset, so
 * `if: $x exists` is false and the body can skip a step.
 */
export type BindingFunction = (
  args: unknown[],
  ctx: MethodContext,
) => BindingValue | null | Promise<BindingValue | null>;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The years a date's UID can hold (`isDateUid`, `dayUidOf` in @relica/types). */
const DATE_YEARS = { min: 1500, max: 2999 };

function wholeNumber(fn: string, what: string, value: unknown): number {
  const n =
    typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (value == null || String(value).trim() === "" || !Number.isInteger(n)) {
    throw new Error(
      `${fn}: the ${what} must be a whole number; got ${JSON.stringify(value)}`,
    );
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

/**
 * A UID from a `$ref` (`{uid, name}`) or a param's raw value. A UID is text
 * (digits, or a `#` number); a JSON number is refused, never converted.
 */
function uidOf(fn: string, what: string, value: unknown): Uid {
  const raw =
    value && typeof value === "object" && "uid" in value
      ? (value as BindingValue).uid
      : value;
  if (!isUid(raw)) {
    throw new Error(
      `${fn}: the ${what} must be a UID; got ${JSON.stringify(value)}`,
    );
  }
  return raw;
}

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function expectFnArgs(fn: string, args: unknown[], count: number) {
  if (args.length !== count) {
    throw new Error(`${fn} expects ${count} argument(s); got ${args.length}`);
  }
}

/** A number written as the library writes its values (#1395). */
const PLAIN_DECIMAL = /^([+-]?)(\d+)(?:\.(\d+))?$/;
/** More decimals than this is float noise ("0.30000000000000004"), not a measure. */
const MAX_DECIMALS = 6;
const SCALE = 10n ** BigInt(MAX_DECIMALS);
/** A turn, in millionths of a degree. */
const TURN = 360n * SCALE;

/**
 * A number as an exact count of millionths, from a param's text or number:
 * plain decimals only, at most 6 decimals. `what` names it in the message.
 */
function millionthsOf(fn: string, what: string, value: unknown): bigint {
  const text = textOf(value).trim();
  if (value == null || text === "") {
    throw new Error(`${fn}: the ${what} is missing`);
  }
  if (/^[+-]?\.\d+$/.test(text)) {
    throw new Error(
      `${fn}: write the ${what} "${text}" as "${text.replace(".", "0.")}"`,
    );
  }
  if (/^[+-]?\d+\.$/.test(text)) {
    throw new Error(
      `${fn}: write the ${what} "${text}" as "${text.slice(0, -1)}"`,
    );
  }
  const parts = PLAIN_DECIMAL.exec(text);
  if (!parts) {
    throw new Error(
      `${fn}: the ${what} must be a plain decimal number like 148.375; got "${text}"`,
    );
  }
  const [, sign, whole, fraction = ""] = parts;
  if (fraction.length > MAX_DECIMALS) {
    throw new Error(
      `${fn}: the ${what} ${text} has ${fraction.length} decimals; round it to at most ${MAX_DECIMALS}`,
    );
  }
  const magnitude =
    BigInt(whole) * SCALE + BigInt(fraction.padEnd(MAX_DECIMALS, "0"));
  return sign === "-" ? -magnitude : magnitude;
}

/**
 * How to write a number that `numberUidOf` refused, for the commonest slips;
 * the general rule otherwise. A number's UID is its written value (MDR-003),
 * so nothing is tidied here: "5" and "5.0" are different numbers, and only
 * the caller knows which was meant.
 */
function howToWriteNumber(text: string): string {
  const unsigned = text.replace(/^[+-]/, "");
  const sign = text.startsWith("-") ? "-" : "";
  if (/^\+[0-9.]/.test(text)) return `leave out the "+": "${unsigned}"`;
  if (/^\.[0-9]+$/.test(unsigned)) return `write it "${sign}0${unsigned}"`;
  if (/^[0-9]+\.$/.test(unsigned)) {
    const whole = unsigned.slice(0, -1);
    return `write it "${sign}${whole}" or "${sign}${whole}.0" (two different numbers)`;
  }
  if (/^-0+(\.0+)?$/.test(text)) {
    return `zero has no sign: write it "${unsigned}"`;
  }
  if (/^0[0-9]+(\.[0-9]+)?$/.test(unsigned)) {
    return `leave out the leading zeros: "${sign}${unsigned.replace(/^0+(?=[0-9])/, "")}"`;
  }
  if (/^[0-9]+(\.[0-9]+)?$/.test(unsigned)) {
    return "a number has at most 40 digits and 99 decimals";
  }
  return "write plain digits with an optional - in front and one decimal point, like 3.4, -10.1 or 0.5 (no grouping, no exponent, no unit)";
}

/**
 * The written number a method was given (#28): a param's text with the
 * spaces around it dropped, or a JS number as JavaScript writes it (a JSON
 * 3.40 has already lost its zero by then: send "3.40" to mean it). Throws,
 * saying how to write a number, when it isn't one.
 */
function writtenNumber(fn: string, value: unknown): { text: string; uid: Uid } {
  const text = textOf(value).trim();
  if (value == null || text === "") {
    throw new Error(`${fn}: the number is missing`);
  }
  const uid = numberUidOf(text);
  if (uid === null) {
    throw new Error(
      `${fn}: "${text}" isn't a number as it must be written: ${howToWriteNumber(text)}`,
    );
  }
  return { text, uid };
}

/** Millionths written back as the library writes them: "148.375", "90", "-0.5". */
function textOfMillionths(n: bigint): string {
  const sign = n < 0n ? "-" : "";
  const magnitude = n < 0n ? -n : n;
  const whole = (magnitude / SCALE).toString();
  const fraction = (magnitude % SCALE)
    .toString()
    .padStart(MAX_DECIMALS, "0")
    .replace(/0+$/, "");
  return `${sign}${whole}${fraction === "" ? "" : `.${fraction}`}`;
}

/** An angle in degrees, turned into [0, 360): "-90" and "270" are one value. */
const normalAngle = (n: bigint) => ((n % TURN) + TURN) % TURN;

/** Kinds and values of Part 8's shape model (#1395). */
const SHAPE = "550256";
const BLOCK_SHAPE = "550810";
const SOLID_BLOCK = "911239";

/**
 * A thing's shape chain in the caller's collections, Part 8 §5 (#1395): its
 * shape (`thing > =1727 > S`, S a 550256), the correlation modelling it
 * (`M > =5714 > S`), the correlation's kinds, and its coordinate system
 * (`M > =1876 > C`). `null` when the thing has no shape. Two shapes, models
 * or coordinate systems are refused: which one is meant can't be told.
 */
interface ShapeChain {
  shape: Uid;
  model?: Uid;
  modelKinds: Uid[];
  space?: BindingValue;
}

async function shapeChainOf(
  ctx: MethodContext,
  fn: string,
  thing: Uid,
): Promise<ShapeChain | null> {
  if (ctx.visibleCollections.length === 0) return null;
  const scope = ctx.visibleCollections;
  const one = async <T>(rows: T[], several: string): Promise<T | undefined> => {
    if (rows.length > 1) {
      throw new Error(
        `${fn}: ${await thingLabel(ctx, thing)} has ${rows.length} ${several}, so which one is meant can't be told`,
      );
    }
    return rows[0];
  };
  const shapes = await ctx.graphService.execQuery<{ uid: Uid }>(
    `SELECT DISTINCT a.rh_object_uid AS uid
       FROM facts a
       JOIN facts k ON k.lh_object_uid = a.rh_object_uid
        AND k.rel_type_uid = '1225' AND k.rh_object_uid = $3
        AND k.collection_uid = ANY($2::text[])
      WHERE a.lh_object_uid = $1 AND a.rel_type_uid = '1727'
        AND a.collection_uid = ANY($2::text[])`,
    [thing, scope, SHAPE],
  );
  const shape = await one(shapes ?? [], "shapes");
  if (!shape) return null;
  const chain: ShapeChain = { shape: shape.uid, modelKinds: [] };
  const models = await ctx.graphService.execQuery<{ uid: Uid }>(
    `SELECT DISTINCT lh_object_uid AS uid FROM facts
      WHERE rel_type_uid = '5714' AND rh_object_uid = $1
        AND collection_uid = ANY($2::text[])`,
    [chain.shape, scope],
  );
  const model = await one(models ?? [], "models of its shape");
  if (!model) return chain;
  chain.model = model.uid;
  const kinds = await ctx.graphService.execQuery<{ uid: Uid }>(
    `SELECT DISTINCT rh_object_uid AS uid FROM facts
      WHERE lh_object_uid = $1 AND rel_type_uid = '1225'
        AND collection_uid = ANY($2::text[])`,
    [chain.model, scope],
  );
  chain.modelKinds = (kinds ?? []).map((row) => row.uid);
  const spaces = await ctx.graphService.execQuery<{
    uid: Uid;
    name: string | null;
  }>(
    `SELECT DISTINCT rh_object_uid AS uid, rh_object_name AS name FROM facts
      WHERE lh_object_uid = $1 AND rel_type_uid = '1876'
        AND collection_uid = ANY($2::text[])`,
    [chain.model, scope],
  );
  const space = await one(spaces ?? [], "coordinate systems");
  if (space) {
    chain.space = { uid: space.uid, name: String(space.name ?? "") };
  }
  return chain;
}

/**
 * The unit a coordinate system's axes are measured in: the uom of its
 * `C > =5716 > axis` facts (Part 8 §6: "units are defined for the whole
 * coordinate system"). `null` when it has none; two units are refused.
 */
async function unitOfSpaceIn(
  ctx: MethodContext,
  fn: string,
  space: Uid,
): Promise<BindingValue | null> {
  if (ctx.visibleCollections.length === 0) return null;
  const rows = await ctx.graphService.execQuery<{
    uid: Uid;
    name: string | null;
  }>(
    `SELECT DISTINCT uom_uid AS uid, uom_name AS name FROM facts
      WHERE lh_object_uid = $1 AND rel_type_uid = '5716' AND uom_uid IS NOT NULL
        AND collection_uid = ANY($2::text[])`,
    [space, ctx.visibleCollections],
  );
  if ((rows?.length ?? 0) > 1) {
    throw new Error(
      `${fn}: ${await thingLabel(ctx, space)} has ${rows.length} units, so which one is meant can't be told`,
    );
  }
  const row = rows?.[0];
  return row ? { uid: row.uid, name: String(row.name ?? "") } : null;
}

export const BINDING_FUNCTIONS = {
  /**
   * #1269, *Formal English* §7.5.3: a date is a one-day period whose UID is
   * the date itself, named MM/DD/YYYY (Clarity2 `dayDate`, the Create Date
   * form). `dateOf(1996, 2, 19)` → "19960219" named "02/19/1996". The caller gives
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
      throw new Error(
        `dateOf: ${MONTHS[month - 1]} ${day}, ${year} isn't a date`,
      );
    }
    const uid = dayUidOf(year, month, day);
    if (uid === null) {
      throw new Error(
        `dateOf: ${MONTHS[month - 1]} ${day}, ${year} isn't a date`,
      );
    }
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      uid,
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
    if (count < 1)
      throw new Error(
        `firstWords: the word count must be at least 1; got ${count}`,
      );
    const words = textOf(args[0]).trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) throw new Error("firstWords: the text is empty");
    const kept = words.slice(0, count).join(" ");
    return { name: words.length > count ? `${kept}…` : kept };
  },

  /**
   * #1262 `changeSupertype`: the definition the new 1146 gets.
   * `definitionOr($definition?, $self, $from)` is the given text, else the
   * "that …" clause of the old `self > =1146 > from` fact in the caller's
   * collections (`partial_definition`, the library split, #1110), which
   * `[definedAs=…]` rebuilds as "is a <new supertype> that …". A writer may
   * still store the whole sentence as the partial (older Relica facts did,
   * until migration 033, #1144), so a leading "is a(n) <from>" is dropped.
   * Blank when there's nothing to carry.
   */
  definitionOr: async (args, ctx) => {
    expectFnArgs("definitionOr", args, 3);
    const given = textOf(args[0]).trim();
    if (given !== "") return { name: given };
    const self = uidOf("definitionOr", "thing", args[1]);
    const from = uidOf("definitionOr", "old supertype", args[2]);
    if (ctx.visibleCollections.length === 0) return { name: "" };
    const rows = await ctx.graphService.execQuery(
      `SELECT partial_definition, rh_object_name FROM facts
        WHERE lh_object_uid = $1 AND rel_type_uid = '1146' AND rh_object_uid = $2
          AND collection_uid = ANY($3::text[])
        ORDER BY ${byFactUid()} LIMIT 1`,
      [self, from, ctx.visibleCollections],
    );
    const row = rows?.[0];
    const clause = String(row?.partial_definition ?? "").trim();
    const fromName = String(row?.rh_object_name ?? "").trim();
    return { name: replaceLeadingIsA(clause, fromName, "") };
  },

  /**
   * #1262 `reclassify`: the description an individual keeps when it moves
   * from one kind to another. An individual's description is on its 1225
   * fact (#936: model views read `partial_definition`), so
   * `carriedPartial($self, $from, $new)` and `carriedFull(…)` give the old
   * `self > =1225 > from` fact's two columns, read in the caller's
   * collections, with a leading "is a(n) <from>" made "is a(n) <new>".
   * Blank when there's nothing to carry (the column is then not written).
   */
  carriedPartial: (args, ctx) =>
    carriedClassificationText(
      "carriedPartial",
      "partial_definition",
      args,
      ctx,
    ),
  carriedFull: (args, ctx) =>
    carriedClassificationText("carriedFull", "full_definition", args, ctx),

  /**
   * #1315 `removeAspect`: `unusedValueOf($self, $aspect)` gives the aspect's
   * number (its `aspect > 5025 > value`) when `self > 1727 > aspect` holds in
   * the caller's collections and nothing but the aspect uses the number, all
   * of it deletable by the caller (`EntityService.onlyUsedBy`); else nothing,
   * so the body's `if: $x exists` keeps the number. A number is one entity
   * per written value (#28: its UID is its text; before, interned by name),
   * so other aspects often share one. Read before the aspect is deleted,
   * which is why the aspect's own facts don't count as uses.
   */
  unusedValueOf: async (args, ctx) => {
    expectFnArgs("unusedValueOf", args, 2);
    const self = uidOf("unusedValueOf", "owner", args[0]);
    const aspect = uidOf("unusedValueOf", "aspect", args[1]);
    if (ctx.visibleCollections.length === 0) return null;
    const rows = await ctx.graphService.execQuery<{
      value: Uid;
      name: string | null;
    }>(
      `SELECT v.rh_object_uid AS value, v.rh_object_name AS name
         FROM facts p
         JOIN facts v ON v.lh_object_uid = p.rh_object_uid AND v.rel_type_uid = '5025'
        WHERE p.lh_object_uid = $1 AND p.rel_type_uid = '1727' AND p.rh_object_uid = $2
          AND p.collection_uid = ANY($3::text[])
          AND v.collection_uid = ANY($3::text[])
        ORDER BY ${byFactUid("v.fact_uid")}`,
      [self, aspect, ctx.visibleCollections],
    );
    const scope = callerScopeOf(ctx);
    for (const row of rows ?? []) {
      const value = row.value;
      if (await ctx.entityService.onlyUsedBy(value, aspect, scope)) {
        return { uid: value, name: String(row.name ?? value) };
      }
    }
    return null;
  },

  /**
   * #28, MDR-003: a number is identified by its written value, so its UID
   * is computed, never looked up by name. `numberOf("3.4")` → `#34E-1` named
   * "3.4"; "3.40" is `#340E-2`, a different number. The text must be plain
   * decimal text (`numberUidOf`); anything else fails the method with how to
   * write it, before any step runs.
   */
  numberOf: (args) => {
    expectFnArgs("numberOf", args, 1);
    const { text, uid } = writtenNumber("numberOf", args[0]);
    return { uid, name: text };
  },

  /**
   * #28, MDR-003: the kind of a written number, which follows from how it
   * is written: `numberKindOf("3.4")` → 928233 "rational number with one
   * decimal", "12000" → 920245 "natural number". The kind's name is read
   * from the graph, since the library's names for these kinds changed
   * between Gellish versions; with none stored the name is left empty and
   * the write names it (`FactNames`).
   *
   * Takes the written text; `numberKindOf` in `@relica/types` takes the UID.
   */
  numberKindOf: async (args, ctx) => {
    expectFnArgs("numberKindOf", args, 1);
    const { uid } = writtenNumber("numberKindOf", args[0]);
    const kind = numberKindOf(uid)!;
    const names = await ctx.gellishBaseService.getNames(kind);
    return { uid: kind, name: names?.[0] ?? "" };
  },

  /**
   * #1395: a number named as the library names its values, so equal numbers
   * are one value (values are found by name): "148.3750" → "148.375", "90.0"
   * → "90", "-0" → "0". `numberText($length?, "length")`: the text names the
   * number in the refusals. Plain decimals only, at most 6 decimals (more is
   * float noise); ".5" and "5." are refused with how to write them.
   */
  numberText: (args) => {
    expectFnArgs("numberText", args, 2);
    const what = textOf(args[1]).trim() || "number";
    return {
      name: textOfMillionths(millionthsOf("numberText", what, args[0])),
    };
  },

  /**
   * #1395: three numbers as one value's name, as the library writes its
   * triples of real numbers (920263): "10, 0, 2.5".
   */
  tripleText: (args) => {
    expectFnArgs("tripleText", args, 3);
    const names = ["x", "y", "z"].map((what, i) =>
      textOfMillionths(millionthsOf("tripleText", what, args[i])),
    );
    return { name: names.join(", ") };
  },

  /**
   * #1395: three angles in degrees as one value's name, each turned into
   * [0, 360), so "-90, 0, 0" and "270, 0, 0" are one value.
   */
  angleTripleText: (args) => {
    expectFnArgs("angleTripleText", args, 3);
    const names = ["rx", "ry", "rz"].map((what, i) =>
      textOfMillionths(
        normalAngle(millionthsOf("angleTripleText", what, args[i])),
      ),
    );
    return { name: names.join(", ") };
  },

  /**
   * #1395 `placeIn`: the coordinate system of a thing's shape (Part 8 §5:
   * `thing > 1727 > shape`, `model > 5714 > shape`, `model > 1876 > space`),
   * read in the caller's collections. Refuses a thing with none, and a thing
   * with two shapes, models or coordinate systems.
   */
  coordinateSystemOf: async (args, ctx) => {
    expectFnArgs("coordinateSystemOf", args, 1);
    const thing = uidOf("coordinateSystemOf", "thing", args[0]);
    const chain = await shapeChainOf(ctx, "coordinateSystemOf", thing);
    if (chain?.space) return chain.space;
    throw new Error(
      `${await thingLabel(ctx, thing)} has no coordinate system: give it one with setBlockShape or defineCoordinateSystem first`,
    );
  },

  /**
   * #1395: as `coordinateSystemOf`, but nothing when the thing has no
   * coordinate system (`if: $x exists` is then false). Ambiguity still
   * refuses.
   */
  findCoordinateSystem: async (args, ctx) => {
    expectFnArgs("findCoordinateSystem", args, 1);
    const thing = uidOf("findCoordinateSystem", "thing", args[0]);
    const chain = await shapeChainOf(ctx, "findCoordinateSystem", thing);
    return chain?.space ?? null;
  },

  /**
   * #1395 `placeIn`: the unit a coordinate system is measured in, which a
   * displacement in it uses. Refuses a coordinate system with no unit.
   */
  unitOfSpace: async (args, ctx) => {
    expectFnArgs("unitOfSpace", args, 1);
    const space = uidOf("unitOfSpace", "coordinate system", args[0]);
    const unit = await unitOfSpaceIn(ctx, "unitOfSpace", space);
    if (unit) return unit;
    throw new Error(
      `${await thingLabel(ctx, space)} has no unit on its axes, so a displacement in it has none`,
    );
  },
} satisfies Record<string, BindingFunction>;

/**
 * `text` with a leading "is a(n) <fromName>" replaced: by "is a(n)
 * <toName>", or dropped when `toName` is empty. Unchanged otherwise.
 */
function replaceLeadingIsA(text: string, fromName: string, toName: string) {
  if (fromName === "") return text;
  const sentence = new RegExp(`^is an? ${escapeRegExp(fromName)}(\\s+|$)`, "i");
  if (!sentence.test(text)) return text;
  const rest = text.replace(sentence, "").trim();
  if (toName === "") return rest;
  const article = /^[aeiou]/i.test(toName) ? "an" : "a";
  return `is ${article} ${toName}${rest === "" ? "" : ` ${rest}`}`;
}

async function carriedClassificationText(
  fn: string,
  column: "partial_definition" | "full_definition",
  args: unknown[],
  ctx: MethodContext,
): Promise<BindingValue> {
  expectFnArgs(fn, args, 3);
  const self = uidOf(fn, "thing", args[0]);
  const from = uidOf(fn, "old kind", args[1]);
  const toName = textOf(args[2]).trim();
  if (ctx.visibleCollections.length === 0) return { name: "" };
  const rows = await ctx.graphService.execQuery(
    `SELECT ${column} AS text, rh_object_name FROM facts
      WHERE lh_object_uid = $1 AND rel_type_uid = '1225' AND rh_object_uid = $2
        AND collection_uid = ANY($3::text[])
      ORDER BY ${byFactUid()} LIMIT 1`,
    [self, from, ctx.visibleCollections],
  );
  const row = rows?.[0];
  const text = String(row?.text ?? "").trim();
  const fromName = String(row?.rh_object_name ?? "").trim();
  return { name: replaceLeadingIsA(text, fromName, toName) };
}

/** Calls binding function `fn` (the parser has checked that it exists). */
export function callBindingFunction(
  fn: string,
  args: unknown[],
  ctx: MethodContext,
): Promise<BindingValue | null> {
  const f = (BINDING_FUNCTIONS as Record<string, BindingFunction>)[fn];
  return Promise.resolve(f(args, ctx));
}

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
  argUids: Uid[],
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

    // Submit's duplicate rule (#810), so the refusal names the fact.
    const [dup] = await ctx.factService.duplicatesOf(
      [{ lh_object_uid: lhUid, rel_type_uid: relUid, rh_object_uid: rhUid }],
      ctx.visibleCollections,
    );
    if (dup) return { valid: false, message: dup.message };

    const check = await ctx.factService.checkBatch([
      { lh_object_uid: lhUid, rel_type_uid: relUid, rh_object_uid: rhUid },
    ]);
    if (check.valid) return { valid: true };
    const reasons = check.validationErrors
      .map((e) => e.message)
      .filter(Boolean);
    return {
      valid: false,
      message:
        reasons.length > 0
          ? reasons.join("; ")
          : check.message ?? "the fact is not valid",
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
      const isKind =
        (
          await ctx.graphService.execQuery(
            `SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1146' LIMIT 1`,
            [thingUid],
          )
        )?.length > 0;
      const wanted =
        relation.names === "kind of relation" ? "relation" : "occurrence";
      if (!isKind || (await categoryOf(ctx, thingUid)) !== wanted) {
        return {
          valid: false,
          message: `${relation.label} is a name for a ${relation.names}, and ${await thingLabel(ctx, thingUid)} isn't one`,
        };
      }
    }
    const languageUid = ctx.params?.languageUid;
    if (languageUid != null && languageUid !== "") {
      const lang = uidOf("addAlias", "language", languageUid);
      const isLanguage =
        lang === INTERNATIONAL ||
        (
          await ctx.graphService.execQuery(
            `SELECT 1 FROM facts
              WHERE lh_object_uid = $1 AND rel_type_uid = '1726' AND rh_object_uid = $2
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
   * #1262 `changeSupertype`: `assert: supertypeChangeValid($self, $from, $to)`
   * before `$self > 1146 > $to` and the deprecate of `$self > =1146 > $from`.
   * `from` must be a current supertype of the kind in the caller's
   * collections; `to` a grounded kind (reaches "anything") that isn't the kind,
   * `from`, a current supertype, or under the kind (a cycle); and the kind keeps
   * its category: `to` has `from`'s, except that a kind may leave "anything"
   * (a `from` in no category) for a real one. A thing the caller can't see
   * gets one opaque refusal (#898).
   */
  supertypeChangeValid: async (ctx, argUids) => {
    expectArgs("supertypeChangeValid", argUids, 3);
    const [selfUid, fromUid, toUid] = argUids;

    for (const uid of [selfUid, fromUid, toUid]) {
      if (!(await isSeen(ctx, uid))) {
        return {
          valid: false,
          message: `changeSupertype: your privileges do not permit changing the supertype of ${selfUid}`,
        };
      }
    }

    const self = await kindLabel(ctx, selfUid);
    if (!(await hasFact(ctx, selfUid, "1146"))) {
      return {
        valid: false,
        message: `${await thingLabel(ctx, selfUid)} isn't a kind: an individual is moved with reclassify`,
      };
    }
    if (!(await hasFact(ctx, selfUid, "1146", fromUid))) {
      return {
        valid: false,
        message: `${await kindLabel(ctx, fromUid)} isn't a supertype of ${self}`,
      };
    }
    if (toUid === fromUid) {
      return {
        valid: false,
        message: `${self} is already a subtype of ${await kindLabel(ctx, toUid)}`,
      };
    }
    if (toUid === selfUid) {
      return { valid: false, message: `${self} can't be its own supertype` };
    }

    const problem = await notAGroundedKind(ctx, toUid);
    if (problem) return { valid: false, message: problem };

    const to = await kindLabel(ctx, toUid);
    if (await hasFact(ctx, selfUid, "1146", toUid)) {
      return { valid: false, message: `${self} is already a subtype of ${to}` };
    }
    if ((await ctx.cacheService.lineageOf(toUid)).includes(selfUid)) {
      return {
        valid: false,
        message: `${to} is under ${self}, so it can't become its supertype (that would be a cycle)`,
      };
    }

    const fromCategory = await categoryOf(ctx, fromUid);
    const toCategory = await categoryOf(ctx, toUid);
    if (fromCategory !== "anything" && fromCategory !== toCategory) {
      return {
        valid: false,
        message: `${self} is under ${await kindLabel(ctx, fromUid)}, ${withArticle(fromCategory)}, and ${to} is ${toCategory === "anything" ? "in no category" : withArticle(toCategory)}: a kind keeps its category`,
      };
    }
    return { valid: true };
  },

  /**
   * #1262 `reclassify`: `assert: classificationChangeValid($self, $from, $new)`
   * before `$self > 1225 > $new` and the deprecate of `$self > =1225 > $from`.
   * The thing must be an individual classified as `from` in the caller's
   * collections, and `new` a grounded kind it isn't classified as yet, in
   * `from`'s category unless `from` is in none (#1338). Whether `new` may have
   * individuals is `kindMayBeInstantiated`; whether the thing's relations
   * survive is `reclassificationValid`.
   */
  classificationChangeValid: async (ctx, argUids) => {
    expectArgs("classificationChangeValid", argUids, 3);
    const [selfUid, fromUid, newUid] = argUids;

    for (const uid of [selfUid, fromUid, newUid]) {
      if (!(await isSeen(ctx, uid))) {
        return {
          valid: false,
          message: `reclassify: your privileges do not permit reclassifying ${selfUid}`,
        };
      }
    }

    const self = await thingLabel(ctx, selfUid);
    if (await hasFact(ctx, selfUid, "1146")) {
      return {
        valid: false,
        message: `${self} is a kind: a kind is moved with changeSupertype`,
      };
    }
    if (!(await hasFact(ctx, selfUid, "1225", fromUid))) {
      return {
        valid: false,
        message: `${self} isn't classified as ${await kindLabel(ctx, fromUid)}`,
      };
    }

    const problem = await notAGroundedKind(ctx, newUid);
    if (problem) return { valid: false, message: problem };

    if (newUid === fromUid || (await hasFact(ctx, selfUid, "1225", newUid))) {
      return {
        valid: false,
        message: `${self} is already classified as ${await kindLabel(ctx, newUid)}`,
      };
    }

    // #1338: an individual keeps its category, as a kind does in
    // changeSupertype: a car can become a sports car, not a meeting or a
    // priority (an aspect that would belong to nothing). One classified as a
    // kind in no category may move to a real one.
    const fromCategory = await categoryOf(ctx, fromUid);
    const newCategory = await categoryOf(ctx, newUid);
    if (fromCategory !== "anything" && fromCategory !== newCategory) {
      return {
        valid: false,
        message: `${self} is classified as ${await kindLabel(ctx, fromUid)}, ${withArticle(fromCategory)}, and ${await kindLabel(ctx, newUid)} is ${newCategory === "anything" ? "in no category" : withArticle(newCategory)}: an individual keeps its category`,
      };
    }
    return { valid: true };
  },

  /**
   * #1262, #810: the end-state check of the edit methods, after their deletes.
   * The thing must still be grounded (`isGrounded`, the #1073 rule): its
   * 1146/1726 chain reaches "anything", or a kind it is classified as does.
   * Read from Postgres on the run's own transaction, so it sees this run's
   * writes. Reads every collection: grounding is taxonomy, the same for
   * every caller.
   */
  endsGrounded: async (ctx, argUids) => {
    expectArgs("endsGrounded", argUids, 1);
    const [selfUid] = argUids;
    const run = (sql: string, params: unknown[]) =>
      ctx.graphService.execQuery(sql, params);
    if (await isGrounded(run, selfUid)) return { valid: true };
    return {
      valid: false,
      message: `${await thingLabel(ctx, selfUid)} would be left with no supertype or classification that reaches "anything" (${ANYTHING})`,
    };
  },

  /**
   * #1349 `closePeriod`: a period has one end. Refuses a period that already
   * ends (1281) in the caller's collections, naming what it is the period of
   * (`* > 4872 > period`, else the period) and the end it has; moving an end
   * is reanchorEnd's job. An empty scope passes, as the body's own scoped
   * reads see nothing either.
   */
  periodMayEnd: async (ctx, argUids) => {
    expectArgs("periodMayEnd", argUids, 1);
    const [periodUid] = argUids;
    if (ctx.visibleCollections.length === 0) return { valid: true };
    const ends = await ctx.graphService.execQuery(
      `SELECT e.rh_object_uid AS point, v.rh_object_name AS ms
         FROM facts e
         LEFT JOIN facts v
           ON v.lh_object_uid = e.rh_object_uid AND v.rel_type_uid = '5025'
          AND v.collection_uid = ANY($2::text[])
        WHERE e.lh_object_uid = $1 AND e.rel_type_uid = '1281'
          AND e.collection_uid = ANY($2::text[])
        ORDER BY ${byFactUid("e.fact_uid")}
        LIMIT 1`,
      [periodUid, ctx.visibleCollections],
    );
    const end = ends?.[0];
    if (!end) return { valid: true };
    const owners = await ctx.graphService.execQuery<{ lh_object_uid: Uid }>(
      `SELECT lh_object_uid FROM facts
        WHERE rh_object_uid = $1 AND rel_type_uid = '4872'
          AND collection_uid = ANY($2::text[])
        ORDER BY ${byFactUid()}
        LIMIT 1`,
      [periodUid, ctx.visibleCollections],
    );
    const ownerUid = owners?.[0]?.lh_object_uid;
    const label = await thingLabel(
      ctx,
      ownerUid != null ? ownerUid : periodUid,
    );
    const ms = Number(end.ms);
    const when =
      end.ms != null && Number.isFinite(ms)
        ? new Date(ms).toISOString()
        : `point ${end.point}`;
    return {
      valid: false,
      message: `${label} already ends at ${when}. reanchorEnd moves an end.`,
    };
  },

  /**
   * #1395 `setBlockShape`, `defineCoordinateSystem`: a thing's coordinate
   * system keeps one unit, so what is already placed in it keeps meaning what
   * it meant. Passes when the thing has no coordinate system yet, or one with
   * no unit; refuses another unit. `unitMatches($self, $unit)`.
   */
  unitMatches: async (ctx, argUids) => {
    expectArgs("unitMatches", argUids, 2);
    const [selfUid, unitUid] = argUids;
    const chain = await shapeChainOf(ctx, "unitMatches", selfUid);
    if (!chain?.space?.uid) return { valid: true };
    const unit = await unitOfSpaceIn(ctx, "unitMatches", chain.space.uid);
    if (!unit || unit.uid === unitUid) return { valid: true };
    return {
      valid: false,
      message: `${await thingLabel(ctx, selfUid)} is measured in ${unit.name || `unit ${unit.uid}`}; a shape in ${await thingLabel(ctx, unitUid)} would mix units`,
    };
  },

  /**
   * #1395 `setBlockShape`: only a part gets a block shape. Refuses a thing
   * whose shape is modelled by anything but a solid block (an assembly's
   * geometric model, from `defineCoordinateSystem`: its parts get block
   * shapes), or is qualified as anything but a block shape; ambiguity refuses
   * too. A thing with no shape passes.
   */
  mayTakeBlockShape: async (ctx, argUids) => {
    expectArgs("mayTakeBlockShape", argUids, 1);
    const [selfUid] = argUids;
    const chain = await shapeChainOf(ctx, "mayTakeBlockShape", selfUid);
    if (!chain) return { valid: true };
    if (chain.model != null && !chain.modelKinds.includes(SOLID_BLOCK)) {
      return {
        valid: false,
        message: `${await thingLabel(ctx, selfUid)} is an assembly: its shape is modelled by ${await thingLabel(ctx, chain.model)}, not a solid block, so its parts get block shapes`,
      };
    }
    const qualities = await ctx.graphService.execQuery<{ uid: Uid }>(
      `SELECT DISTINCT rh_object_uid AS uid FROM facts
        WHERE lh_object_uid = $1 AND rel_type_uid = '5020'
          AND collection_uid = ANY($2::text[])`,
      [chain.shape, ctx.visibleCollections],
    );
    const other = (qualities ?? [])
      .map((row) => row.uid)
      .find((uid) => uid !== BLOCK_SHAPE);
    if (other == null) return { valid: true };
    return {
      valid: false,
      message: `${await thingLabel(ctx, selfUid)}'s shape is ${await kindLabel(ctx, other)}, not a block shape`,
    };
  },

  /**
   * #1395 `placeIn`: a thing can't be placed in itself. Refuses the thing as
   * its own reference, and a reference whose coordinate system is the
   * thing's own. `notOwnSpace($self, $reference)`.
   */
  notOwnSpace: async (ctx, argUids) => {
    expectArgs("notOwnSpace", argUids, 2);
    const [selfUid, referenceUid] = argUids;
    const own = async () => {
      if (selfUid === referenceUid) return true;
      const mine = await shapeChainOf(ctx, "notOwnSpace", selfUid);
      const theirs = await shapeChainOf(ctx, "notOwnSpace", referenceUid);
      return mine?.space?.uid != null && mine.space.uid === theirs?.space?.uid;
    };
    if (!(await own())) return { valid: true };
    return {
      valid: false,
      message: `${await thingLabel(ctx, selfUid)} can't be placed in itself`,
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
