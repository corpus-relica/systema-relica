import { DATE_UIDS } from "../search/never-fuzzy";
import { Uid } from "@relica/types";

/**
 * Which things a fact change can re-word (#964): the write-path refresh
 * re-reads these from Postgres and re-embeds the ones whose text changed, so
 * listing a thing too many costs a read, never a wrong row.
 *
 * A thing's embed text (`embedTextPartsQuery`) reads its defining facts
 * (1146, 1225, 1726: name, definition, parents), the facts that name it
 * (the 1980 family, which relate a thing to itself) and the library's
 * symbols (5523, the thing on the left). Nothing else, so a fact of any
 * other shape changes no text.
 */

export const DEFINING_RELS = [1146, 1225, 1726];

/** The library's symbols: "megaohm is symbolised by Mohm", the thing on the left. */
export const SYMBOL_REL = "5523";

/** Membership of a collection in a group, e.g. in "public fact collections". */
export const MEMBERSHIP_REL = "1227";

/** A fact as the write paths hold it (bigints may come back as strings). */
export interface FactRow {
  lh_object_uid: Uid;
  rel_type_uid: Uid;
  rh_object_uid: Uid;
  lh_object_name?: string | null;
  rh_object_name?: string | null;
  full_definition?: string | null;
  collection_uid?: Uid | null;
}

/** The thing whose text this fact can change, if any. */
export function thingOf(row: FactRow | null | undefined): Uid | null {
  if (!row) return null;
  const lh = row.lh_object_uid;
  const rel = row.rel_type_uid;
  const rh = row.rh_object_uid;
  const shapesText =
    DEFINING_RELS.includes(rel) ||
    rel === SYMBOL_REL ||
    // a name fact relates a thing to itself (whether `rel` is in the 1980
    // family is left to the re-read)
    lh === rh;
  return shapesText && embeddable(lh) ? lh : null;
}

/** The things these facts (created or deleted) can re-word. */
export function thingsOf(rows: FactRow[]): Uid[] {
  return distinct(rows.map(thingOf));
}

/** The fact columns an embed text, or what may read it, depends on. */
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
 * The things a fact edit can re-word: the left side before and after, when
 * a column the text depends on changed. A collection move counts, since a
 * text reads public and global facts only.
 */
export function thingsOfEdit(before: FactRow, after: FactRow): Uid[] {
  if (!textColumnsChanged(before, after)) return [];
  return distinct([thingOf(before), thingOf(after)]);
}

/** The things a deleted entity leaves to re-word: itself, and every thing its facts named. */
export function thingsOfEntityDeletion(uids: Uid[], rows: FactRow[]): Uid[] {
  return distinct([...uids.map(Number).filter(embeddable), ...thingsOf(rows)]);
}

/**
 * The collections these facts (created or deleted) move in or out of a
 * group, e.g. "public fact collections": `collection > 1227 > group`.
 */
export function membershipsOf(rows: FactRow[], groupUid: Uid): Uid[] {
  return distinct(
    rows.map((row) =>
      row.rel_type_uid === MEMBERSHIP_REL && row.rh_object_uid === groupUid
        ? row.lh_object_uid
        : null,
    ),
  );
}

/** The collections a fact edit moves in or out of a group. */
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

/** Date UIDs are never embedded (search/never-fuzzy). */
function embeddable(uid: Uid): boolean {
  return (
    Number.isFinite(uid) &&
    uid > 0 &&
    (uid < DATE_UIDS.first || uid > DATE_UIDS.last)
  );
}

function normalize(value: unknown): string {
  return value == null ? "" : String(value);
}

function distinct(uids: (number | null)[]): Uid[] {
  return [...new Set(uids.filter((uid): uid is number => uid != null))];
}
