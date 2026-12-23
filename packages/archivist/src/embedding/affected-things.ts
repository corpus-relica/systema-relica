import { isDateUid, isUid, Uid } from "@relica/types";
import { MEMBERSHIP_REL } from "../fact/public-collections";

export const DEFINING_RELS: readonly Uid[] = ["1146", "1225", "1726"];

export const SYMBOL_REL = "5523";

export interface FactRow {
  lh_object_uid: Uid;
  rel_type_uid: Uid;
  rh_object_uid: Uid;
  lh_object_name?: string | null;
  rh_object_name?: string | null;
  full_definition?: string | null;
  collection_uid?: Uid | null;
}

/** Answers the thing whose embedded text this fact can change, or null. */
export function thingOf(row: FactRow | null | undefined): Uid | null {
  if (!row) return null;
  const lh = row.lh_object_uid;
  const rel = row.rel_type_uid;
  const rh = row.rh_object_uid;
  const shapesText =
    DEFINING_RELS.includes(rel) || rel === SYMBOL_REL || lh === rh;
  return shapesText && embeddable(lh) ? lh : null;
}

/**
 * Answers the things whose embedded text these created or deleted facts can
 * change.
 */
export function thingsOf(rows: FactRow[]): Uid[] {
  return distinct(rows.map(thingOf));
}

const TEXT_COLUMNS: (keyof FactRow)[] = [
  "lh_object_uid",
  "rel_type_uid",
  "rh_object_uid",
  "lh_object_name",
  "rh_object_name",
  "full_definition",
  "collection_uid",
];

/**
 * Answers the things whose embedded text an edit of a fact can change; none
 * when the edit touches nothing a text depends on.
 */
export function thingsOfEdit(before: FactRow, after: FactRow): Uid[] {
  if (!textColumnsChanged(before, after)) return [];
  return distinct([thingOf(before), thingOf(after)]);
}

/**
 * Answers the deleted things and every thing whose embedded text named them.
 */
export function thingsOfEntityDeletion(uids: Uid[], rows: FactRow[]): Uid[] {
  return distinct([...uids.filter(embeddable), ...thingsOf(rows)]);
}

/**
 * Answers the collections that these created or deleted facts put in or take
 * out of a group. Only global facts count.
 */
export function membershipsOf(rows: FactRow[], groupUid: Uid): Uid[] {
  return distinct(
    rows.map((row) =>
      row.rel_type_uid === MEMBERSHIP_REL &&
      row.rh_object_uid === groupUid &&
      row.collection_uid == null
        ? row.lh_object_uid
        : null,
    ),
  );
}

/**
 * Answers the collections that an edit of a fact puts in or takes out of a
 * group.
 */
export function membershipsOfEdit(
  before: FactRow,
  after: FactRow,
  groupUid: Uid,
): Uid[] {
  const was = membershipsOf([before], groupUid);
  const is = membershipsOf([after], groupUid);
  if (was.join() === is.join()) return [];
  return distinct([...was, ...is]);
}

function textColumnsChanged(before: FactRow, after: FactRow): boolean {
  return TEXT_COLUMNS.some(
    (column) => normalize(before[column]) !== normalize(after[column]),
  );
}

/** Whether a thing can have an embedding; dates can't. */
function embeddable(uid: Uid): boolean {
  return isUid(uid) && !isDateUid(uid);
}

function normalize(value: unknown): string {
  return value == null ? "" : String(value);
}

function distinct(uids: (Uid | null)[]): Uid[] {
  return [...new Set(uids.filter((uid): uid is Uid => uid != null))];
}
