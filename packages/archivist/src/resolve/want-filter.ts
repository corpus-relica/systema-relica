import type {
  HybridSearchInput,
  ResolveWant,
} from "@relica/websocket-contracts";
import { Uid } from "@relica/types";

export const ANYTHING_UID = "730000";
export const RELATION_UID = "2850";
/** State is under relation (via 5517), and occurrence under state. */
export const STATE_UID = "790123";

/**
 * What `want`/`under` ask of search:hybrid (#1309, resolve lab L2).
 * - kind: the kinds under `under` (or 730000);
 * - individual: the individuals of `under` (730000: every individual);
 * - value: the values of `under` (required by the contract);
 * - relation: the kinds under `under` (or 2850), states and occurrences left
 *   out: without that, every state and occurrence kind is a relation candidate;
 * - any: no filter (`dropsValues` then leaves out values but not pieces of
 *   information, as search does).
 */
export function searchFilterOf(
  want: ResolveWant,
  under?: Uid,
): Pick<HybridSearchInput, "filter" | "valuesOf"> {
  switch (want) {
    case "kind":
      return { filter: { type: "constraint", uid: under ?? ANYTHING_UID } };
    case "individual":
      return { filter: { type: "individuals-of", uid: under ?? ANYTHING_UID } };
    case "value":
      return under === undefined ? {} : { valuesOf: under };
    case "relation":
      return {
        filter: {
          type: "constraint",
          uid: under ?? RELATION_UID,
          exclude: [STATE_UID],
        },
      };
    case "any":
      return {};
  }
}

/** `any` never answers a value; a piece of information is no plain value. */
export function dropsValues(want: ResolveWant): boolean {
  return want === "any";
}

export function isPlainValue(hit: { nature: string; category: string }) {
  return hit.nature === "qualification" && hit.category !== "information";
}
