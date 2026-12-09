import { PullResult } from "../../pull/pull.types";
import { MethodResult } from "../method-runtime.types";
import { Uid } from "@relica/types";

/**
 * The 6 quintessential types in Gellish ontology.
 */
export enum QuintessentialType {
  PHYSICAL_OBJECT = "physicalObject",
  ASPECT = "aspect",
  OCCURRENCE = "occurrence",
  ROLE = "role",
  RELATION = "relation",
  STATE = "state",
}

/**
 * Root UIDs for each quintessential type — used for lineage matching.
 */
export const QUINTESSENTIAL_ROOT_UIDS: Record<QuintessentialType, Uid> = {
  [QuintessentialType.PHYSICAL_OBJECT]: "730044",
  [QuintessentialType.ASPECT]: "790229",
  [QuintessentialType.OCCURRENCE]: "193671",
  [QuintessentialType.ROLE]: "160170",
  [QuintessentialType.RELATION]: "2850",
  [QuintessentialType.STATE]: "790123",
};

/**
 * Reverse lookup: root UID → quintessential type.
 */
export const ROOT_UID_TO_QUINT_TYPE = new Map<Uid, QuintessentialType>(
  Object.entries(QUINTESSENTIAL_ROOT_UIDS).map(([type, uid]) => [
    uid,
    type as QuintessentialType,
  ]),
);

/**
 * Entity nature: kind (has supertypes via 1146) or individual (has classification via 1225).
 */
export enum EntityNature {
  KIND = "kind",
  INDIVIDUAL = "individual",
}

/**
 * Result of type detection for a single UID.
 */
export type TypeDetectionResult =
  | { kind: "entity"; nature: EntityNature; quintType: QuintessentialType }
  | { kind: "fact"; row: FactRow };

/**
 * A fact row from PostgreSQL, used for fact envelope assembly.
 */
export interface FactRow {
  fact_uid: Uid;
  lh_object_uid: Uid;
  lh_object_name: string;
  rel_type_uid: Uid;
  rel_type_name: string;
  rh_object_uid: Uid;
  rh_object_name: string;
}

/**
 * A single hydrated entity from the resolution layer.
 */
export interface ResolvedEntity {
  /** The entity UID that was resolved. */
  uid: Uid;
  /** Detected quintessential type. */
  quintType: QuintessentialType;
  /** Detected nature (kind or individual). */
  nature: EntityNature;
  /** Hydrated model from Pull API. */
  model: PullResult;
}

/**
 * A structured fact envelope — returned for fact-capture refs.
 */
export interface ResolvedFact {
  _factUid: Uid;
  lh: { _uid: Uid; name: string };
  rel: { _uid: Uid; name: string };
  rh: { _uid: Uid; name: string };
}

/** A single hydrated return value — either an entity or a fact. */
export type ResolvedReturnValue = ResolvedEntity | ResolvedFact;

/**
 * Result of method resolution.
 *
 * - If the method had `return` / `return:` refs → `resolved` contains keyed hydrated results.
 * - If no return → `raw` contains the passthrough MethodResult.
 *
 * `returnMap` mirrors the interpreter's keyed structure: single-ref keys produce a scalar,
 * query-result keys produce an array.
 * `entities` and `facts` flat arrays are also populated for internal consumers.
 */
export type ResolvedResult =
  | {
      type: "resolved";
      entities: ResolvedEntity[];
      facts: ResolvedFact[];
      returnMap: Record<string, ResolvedReturnValue | ResolvedReturnValue[]>;
      raw: MethodResult;
    }
  | { type: "passthrough"; raw: MethodResult };
