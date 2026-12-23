import {
  dayUidOf,
  howToWriteNumber,
  isUid,
  numberKindOf,
  numberUidOf,
  type Uid,
} from "@relica/types";
import type { MethodContext } from "../method-runtime.types";
import { callerScopeOf } from "../caller-scope";
import { isGrounded } from "../../fact/grounding";
import { byFactUid } from "../../graph/uid-order";

const NOT_INSTANTIABLE = new Set(["role", "relation"]);

const withArticle = (word: string) =>
  word === "information"
    ? word
    : `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`;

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

async function thingLabel(ctx: MethodContext, uid: Uid): Promise<string> {
  const label = await kindLabel(ctx, uid);
  return label === `kind ${uid}` ? `thing ${uid}` : label;
}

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
  ["6066", { label: "A forward phrase", names: "kind of relation" }],
  ["1986", { label: "An inverse", names: "kind of relation" }],
  ["5523", { label: "A symbol", names: "anything" }],
]);

const NATURAL_LANGUAGE = "910035";
const INTERNATIONAL = "589211";

const ANYTHING = "730000";

const isSeen = async (ctx: MethodContext, uid: Uid) =>
  uid === ANYTHING || isVisible(ctx, uid);

const reachesAnything = async (ctx: MethodContext, uid: Uid) =>
  uid === ANYTHING ||
  (await ctx.cacheService.lineageOf(uid)).includes(ANYTHING);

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

async function isKind(ctx: MethodContext, uid: Uid): Promise<boolean> {
  if (uid === ANYTHING) return true;
  const rows = await ctx.graphService.execQuery(
    `SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1146' LIMIT 1`,
    [uid],
  );
  return (rows?.length ?? 0) > 0;
}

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

const categoryOf = (ctx: MethodContext, uid: Uid) =>
  ctx.gellishBaseService._getCategoryInternal(uid);

function expectArgs(name: string, argUids: Uid[], count: number) {
  if (argUids.length !== count || argUids.some((u) => u == null)) {
    throw new Error(
      `assert: ${name} expects ${count} argument(s); got [${argUids.join(", ")}]`,
    );
  }
}

export type NativeReader = (
  ctx: MethodContext,
) => Promise<Record<string, Uid | Uid[]>>;

export const NEXT_VERSION_OF = "1393";

const versionTreeOf = (ctx: MethodContext) =>
  ctx.factService.relationTree(
    ctx.entityUid,
    NEXT_VERSION_OF,
    ctx.visibleCollections,
  );

export const NATIVE_READERS: Record<string, NativeReader> = {
  getRequiredRoles: async (ctx) => {
    const { role1Fact, role2Fact } =
      await ctx.gellishBaseService.getEffectiveRequiredRoleFacts(ctx.entityUid);
    const returnMap: Record<string, Uid> = {};
    if (role1Fact) returnMap.role1 = role1Fact.fact_uid;
    if (role2Fact) returnMap.role2 = role2Fact.fact_uid;
    return returnMap;
  },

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

  getVersions: async (ctx) => ({
    versions: (await versionTreeOf(ctx)).members,
  }),

  getCurrentVersions: async (ctx) => ({
    current: (await versionTreeOf(ctx)).ends,
  }),
};

export interface BindingValue {
  uid?: Uid | null;
  name: string;
}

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

const PLAIN_DECIMAL = /^([+-]?)(\d+)(?:\.(\d+))?$/;
const MAX_DECIMALS = 6;
const SCALE = 10n ** BigInt(MAX_DECIMALS);
const TURN = 360n * SCALE;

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

const normalAngle = (n: bigint) => ((n % TURN) + TURN) % TURN;

const SHAPE = "550256";
const BLOCK_SHAPE = "550810";
const SOLID_BLOCK = "911239";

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

  carriedPartial: (args, ctx) =>
    carriedClassificationText(
      "carriedPartial",
      "partial_definition",
      args,
      ctx,
    ),
  carriedFull: (args, ctx) =>
    carriedClassificationText("carriedFull", "full_definition", args, ctx),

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

  numberOf: (args) => {
    expectFnArgs("numberOf", args, 1);
    const { text, uid } = writtenNumber("numberOf", args[0]);
    return { uid, name: text };
  },

  numberKindOf: async (args, ctx) => {
    expectFnArgs("numberKindOf", args, 1);
    const { uid } = writtenNumber("numberKindOf", args[0]);
    const kind = numberKindOf(uid)!;
    const names = await ctx.gellishBaseService.getNames(
      kind,
      ctx.visibleCollections,
    );
    return { uid: kind, name: names?.[0] ?? "" };
  },

  numberText: (args) => {
    expectFnArgs("numberText", args, 2);
    const what = textOf(args[1]).trim() || "number";
    return {
      name: textOfMillionths(millionthsOf("numberText", what, args[0])),
    };
  },

  tripleText: (args) => {
    expectFnArgs("tripleText", args, 3);
    const names = ["x", "y", "z"].map((what, i) =>
      textOfMillionths(millionthsOf("tripleText", what, args[i])),
    );
    return { name: names.join(", ") };
  },

  angleTripleText: (args) => {
    expectFnArgs("angleTripleText", args, 3);
    const names = ["rx", "ry", "rz"].map((what, i) =>
      textOfMillionths(
        normalAngle(millionthsOf("angleTripleText", what, args[i])),
      ),
    );
    return { name: names.join(", ") };
  },

  coordinateSystemOf: async (args, ctx) => {
    expectFnArgs("coordinateSystemOf", args, 1);
    const thing = uidOf("coordinateSystemOf", "thing", args[0]);
    const chain = await shapeChainOf(ctx, "coordinateSystemOf", thing);
    if (chain?.space) return chain.space;
    throw new Error(
      `${await thingLabel(ctx, thing)} has no coordinate system: give it one with setBlockShape or defineCoordinateSystem first`,
    );
  },

  findCoordinateSystem: async (args, ctx) => {
    expectFnArgs("findCoordinateSystem", args, 1);
    const thing = uidOf("findCoordinateSystem", "thing", args[0]);
    const chain = await shapeChainOf(ctx, "findCoordinateSystem", thing);
    return chain?.space ?? null;
  },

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

export function callBindingFunction(
  fn: string,
  args: unknown[],
  ctx: MethodContext,
): Promise<BindingValue | null> {
  const f = (BINDING_FUNCTIONS as Record<string, BindingFunction>)[fn];
  return Promise.resolve(f(args, ctx));
}

export interface AssertVerdict {
  valid: boolean;
  message?: string;
}

export type AssertValidator = (
  ctx: MethodContext,
  argUids: Uid[],
) => Promise<AssertVerdict>;

export const ASSERT_VALIDATORS: Record<string, AssertValidator> = {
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

    const [dup] = await ctx.factService.duplicatesOf(
      [{ lh_object_uid: lhUid, rel_type_uid: relUid, rh_object_uid: rhUid }],
      ctx.visibleCollections,
    );
    if (dup) return { valid: false, message: dup.message };

    const check = await ctx.factService.checkBatch(
      [{ lh_object_uid: lhUid, rel_type_uid: relUid, rh_object_uid: rhUid }],
      ctx.visibleCollections,
    );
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

  nameMayBeGiven: async (ctx, argUids) => {
    expectArgs("nameMayBeGiven", argUids, 2);
    const [thingUid, relUid] = argUids;
    const relation = NAME_RELATIONS.get(relUid);
    if (!relation) {
      return {
        valid: false,
        message: `${await thingLabel(ctx, relUid)} isn't a name relation: a synonym (1981), an abbreviation (1982), a code (1983), a noun form (1984), an active form (1985), a forward phrase (6066), an inverse (1986) or a symbol (5523)`,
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
