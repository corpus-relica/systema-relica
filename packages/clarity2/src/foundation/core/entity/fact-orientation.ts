import type { RelationReadings } from "./relation-readings";
import { Uid } from "@relica/types";

/**
 * Which end of a stored fact plays which role (#1248), read from the
 * relation's readings: the same table Create Binary Fact stores facts by
 * (#1124), so reading and writing can't disagree.
 */

/** Why a fact reads the way it does. */
export type OrientationBasis =
  /** A `stored-role-2-first` relation (5138): role 2 is on the left. */
  | "stored-role-2-first"
  /** The stored phrase reads role 1 first (the name, usually a 6066). */
  | "role-1-first-phrase"
  /** The stored phrase reads role 2 first (usually a 1986): stored inverse. */
  | "role-2-first-phrase"
  /** No phrase, or one the relation doesn't record: read as stored. */
  | "unmatched";

export interface FactOrientation {
  /** The UID at the role-1 end. */
  role1: Uid;
  /** The UID at the role-2 end. */
  role2: Uid;
  basis: OrientationBasis;
}

interface StoredFact {
  lh_object_uid: Uid;
  rel_type_name?: unknown;
  rh_object_uid: Uid;
}

/**
 * Which end of `fact` plays role 1 and which role 2. A 5138-family fact
 * has role 2 on the left whatever its phrase. Otherwise the stored phrase
 * decides; a phrase that is in neither list (none, or one the relation
 * never recorded, e.g. "is father of" where 5287 records "is a father of")
 * is read as stored, role 1 on the left, as every Relica write is (#1124).
 */
export function orientationOf(
  fact: StoredFact,
  readings: RelationReadings,
): FactOrientation {
  const lh = fact.lh_object_uid;
  const rh = fact.rh_object_uid;
  const asStored = (basis: OrientationBasis): FactOrientation => ({
    role1: lh,
    role2: rh,
    basis,
  });
  const reversed = (basis: OrientationBasis): FactOrientation => ({
    role1: rh,
    role2: lh,
    basis,
  });

  if (readings.stored === 2) return reversed("stored-role-2-first");
  const phrase = String(fact.rel_type_name ?? "").trim();
  const role1 = readings.role1First.includes(phrase);
  const role2 = readings.role2First.includes(phrase);
  if (role2 && !role1) return reversed("role-2-first-phrase");
  if (role1 && !role2) return asStored("role-1-first-phrase");
  return asStored("unmatched");
}

/** The role `uid` plays in `fact` (1 or 2), or null when it is on neither end. */
export function roleOf(
  uid: Uid,
  fact: StoredFact,
  readings: RelationReadings,
): 1 | 2 | null {
  const { role1, role2 } = orientationOf(fact, readings);
  if (role1 === uid) return 1;
  if (role2 === uid) return 2;
  return null;
}
