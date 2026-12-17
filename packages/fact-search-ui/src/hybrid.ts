import {
  ANYTHING,
  CLASSIFICATION,
  QUALIFICATION,
  SPECIALIZATION,
  type Uid,
} from "@relica/types";

// search:hybrid in the picker (#1209): which request each mode sends, and how
// a hit is handed back to callers that read fact rows.

export type PickerMode =
  | "search"
  | "query"
  | "constrained"
  | "individuals"
  | "values";

export interface HybridParent {
  uid: Uid;
  name: string;
  via: Uid;
}

/** One thing found by search:hybrid (contract `HybridSearchHitSchema`). */
export interface HybridHit {
  uid: Uid;
  name: string;
  matchedName: string;
  matchedVia: Uid;
  nature: string;
  category: string;
  definition: string;
  parents: HybridParent[];
  score: number;
}

export interface HybridFilter {
  type: "constraint" | "individuals-of";
  uid: Uid;
  exclude?: Uid[];
}

export interface HybridOptions {
  filter?: HybridFilter;
  valuesOf?: Uid;
  limit: number;
}

export type ExecuteHybridSearch = (
  query: string,
  options: HybridOptions,
) => Promise<{ hits: HybridHit[] }>;

/** The best 20 first; "more" adds 20 up to search:hybrid's maximum, 100. */
export const HYBRID_FIRST_LIMIT = 20;
export const HYBRID_LIMIT_STEP = 20;
export const HYBRID_MAX_LIMIT = 100;

export const nextLimit = (limit: number): number =>
  Math.min(limit + HYBRID_LIMIT_STEP, HYBRID_MAX_LIMIT);

/**
 * What a mode asks search:hybrid for. `values` asks for the values of
 * `constraintUID` and its subtypes, and only those: search:hybrid leaves values
 * out unless `valuesOf` names a kind.
 */
export function hybridOptions(
  mode: PickerMode,
  constraintUID: Uid | undefined,
  exclude: Uid[] | undefined,
  limit: number,
): HybridOptions {
  const without = exclude?.length ? { exclude } : {};
  if (mode === "values" && constraintUID) {
    return { valuesOf: constraintUID, limit };
  }
  if (mode === "constrained" && constraintUID) {
    return {
      filter: { type: "constraint", uid: constraintUID, ...without },
      limit,
    };
  }
  if (mode === "individuals" && constraintUID) {
    return {
      filter: { type: "individuals-of", uid: constraintUID, ...without },
      limit,
    };
  }
  return { limit };
}

/**
 * A hit as the picker's callback hands it back: callers read
 * `lh_object_uid`/`lh_object_name`, as they do from a fact row.
 */
export const hitToResult = (hit: HybridHit) => ({
  ...hit,
  lh_object_uid: hit.uid,
  lh_object_name: hit.name,
});

const NAME_RELATIONS: Record<Uid, string> = {
  "1981": "synonym",
  "1982": "abbreviation",
  "1983": "code",
  "6066": "phrase",
  "1986": "inverse phrase",
  "5523": "symbol",
};

/** The defining relations: a match through them is the thing's own name. */
const OWN_NAME_RELATIONS: Uid[] = [
  SPECIALIZATION,
  CLASSIFICATION,
  QUALIFICATION,
];

/**
 * "via synonym 'locality'" when the thing matched through another of its
 * names, else null.
 */
export function matchedVia(hit: HybridHit): string | null {
  if (OWN_NAME_RELATIONS.includes(hit.matchedVia)) return null;
  if (!hit.matchedName || hit.matchedName === hit.name) return null;
  const relation = NAME_RELATIONS[hit.matchedVia] ?? "another name";
  return `via ${relation} '${hit.matchedName}'`;
}

/**
 * The graph's category colours (3d-graph-ui `layouts/entityAppearance.ts`
 * `CATEGORY_COLORS`, also Viewfinder `tokens.ts`): change them together.
 */
const CATEGORY_COLORS: Record<string, string> = {
  "physical-object": "#8d70c9",
  occurrence: "#7fa44a",
  role: "#ca5686",
  information: "#4a86c5",
  aspect: "#49adad",
  relation: "#c7703f",
  state: "#607D8B",
  anything: "#C5A58D",
};

export interface PillColors {
  background: string;
  text: string;
  border: string;
}

/**
 * The nature · category pill drawn as the graph draws the node: a kind (or
 * value) filled with its category's colour, an individual dark with the
 * colour as text and border, "anything" white.
 */
export function pillColors(hit: HybridHit): PillColors {
  const color =
    hit.uid === ANYTHING ? "#fff" : CATEGORY_COLORS[hit.category] ?? "#999";
  return hit.nature === "individual"
    ? { background: "#08090D", text: color, border: color }
    : { background: color, text: "#333", border: color };
}

/** "under: artefact, furniture", or null for a thing with no parents. */
export function parentsLine(hit: HybridHit): string | null {
  const names = (hit.parents ?? []).map(
    (parent) => parent.name || `${parent.uid}`,
  );
  return names.length ? `under: ${names.join(", ")}` : null;
}
