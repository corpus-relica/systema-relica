import type { RelationReadings } from "@relica/types";

/**
 * A fact is a duplicate (#810) when a fact of the same relation already
 * relates the same two things in the same roles. Facts are compared by
 * role, not by side: a stored fact's phrase says which end plays role 1
 * (#1248), so "living room is a part of Apt 302" and "Apt 302 has as part
 * living room" (the library's inverse-stored form: the sides swapped, the
 * inverse phrase) are one fact, while "B is a specialization of A" is not a
 * copy of "A is a specialization of B" (that is a cycle). A phrase the
 * relation never recorded, or none, reads as stored (role 1 on the left).
 *
 * A name fact relates a thing to itself and carries the name in its name
 * columns ("car is a synonym of car" named "auto", and again named
 * "automobile"), so when both sides are the same thing the names count:
 * two different synonyms of one thing are both allowed, the same one twice
 * is not.
 *
 * Only facts the caller can see count (their visible collections and global
 * facts): a copy in a collection they can't see is never revealed, and their
 * own is written, as `relateByTriple` has done since #1102. `null` looks
 * everywhere (internal callers only).
 */

export class DuplicateFactError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DuplicateFactError";
  }
}

export interface FactKey {
  fact_uid?: unknown;
  lh_object_uid: unknown;
  rel_type_uid: unknown;
  rh_object_uid: unknown;
  lh_object_name?: unknown;
  rh_object_name?: unknown;
  rel_type_name?: unknown;
}

export interface StoredFact {
  idx: number | string;
  fact_uid: number | string;
  lh_object_uid: number | string;
  rh_object_uid: number | string;
  lh_object_name: string | null;
  rel_type_name: string | null;
  rh_object_name: string | null;
}

export interface Duplicate {
  /** Index of the duplicate fact in the facts checked. */
  index: number;
  message: string;
}

/** Each relation's readings, by relation UID (FactNames.relationWordings). */
export type Readings = Map<number, RelationReadings>;

/**
 * The stored facts of the same relation between the same two things, either
 * way round, for each fact given as parallel arrays ($1 lh, $2 rel, $3 rh,
 * $4 lh name, $5 rh name; `idx` is the 1-based position), in the visible
 * collections ($6, NULL = everywhere), leaving out the facts checked
 * themselves ($7: a fact already written in a dry run or an invoke must not
 * match itself). Roles are compared afterwards (`keyOf`). Uses
 * idx_facts_lh_rel_rh.
 */
export const storedFactsQuery = `
  SELECT n.idx, f.fact_uid, f.lh_object_uid, f.rh_object_uid,
         f.lh_object_name, f.rel_type_name, f.rh_object_name
  FROM unnest($1::bigint[], $2::bigint[], $3::bigint[], $4::text[], $5::text[])
       WITH ORDINALITY AS n(lh, rel, rh, lh_name, rh_name, idx)
  JOIN facts f
    ON f.rel_type_uid = n.rel
   AND ((f.lh_object_uid = n.lh AND f.rh_object_uid = n.rh)
     OR (f.lh_object_uid = n.rh AND f.rh_object_uid = n.lh))
   AND (n.lh <> n.rh
     OR (f.lh_object_name IS NOT DISTINCT FROM n.lh_name
         AND f.rh_object_name IS NOT DISTINCT FROM n.rh_name))
  WHERE ($6::bigint[] IS NULL
         OR f.collection_uid = ANY($6)
         OR f.collection_uid IS NULL
         OR f.collection_uid = 0)
    AND f.fact_uid <> ALL($7::bigint[])
  ORDER BY n.idx, f.fact_uid
`;

/** Temporary UIDs 1–100 name things that don't exist yet (mirrors isTempUIDP). */
const isTemp = (uid: unknown) => {
  const n = Number(uid);
  return n >= 1 && n <= 100;
};

const text = (value: unknown) => (value == null ? "" : String(value));

const describe = (fact: {
  lh_object_name?: unknown;
  rel_type_name?: unknown;
  rh_object_name?: unknown;
}) =>
  `${text(fact.lh_object_name) || "?"} ${text(fact.rel_type_name) || "?"} ${
    text(fact.rh_object_name) || "?"
  }`;

/**
 * Whether the fact's left-hand thing plays role 1: its phrase reads role 2
 * first only when the relation records it so (and not also as reading role
 * 1 first); anything else reads as stored.
 */
export const roleOneOnLeft = (fact: FactKey, readings: Readings): boolean => {
  const of = readings.get(Number(fact.rel_type_uid));
  const phrase = text(fact.rel_type_name).trim();
  if (!of || !phrase) return true;
  return !(of.role2First.includes(phrase) && !of.role1First.includes(phrase));
};

/** The key two facts share when they are the same fact (see the header). */
export const keyOf = (fact: FactKey, readings: Readings): string => {
  const lh = Number(fact.lh_object_uid);
  const rh = Number(fact.rh_object_uid);
  const rel = Number(fact.rel_type_uid);
  if (lh === rh) {
    return JSON.stringify([
      rel,
      lh,
      text(fact.lh_object_name),
      text(fact.rh_object_name),
    ]);
  }
  const [role1, role2] = roleOneOnLeft(fact, readings) ? [lh, rh] : [rh, lh];
  return JSON.stringify([rel, role1, role2]);
};

type Query = (sql: string, params: unknown[]) => Promise<StoredFact[]>;

/**
 * The duplicates among `facts`: a fact repeated earlier in the same list, or
 * one that already exists where the caller can see it. Facts with a
 * temporary UID on any side are new and can only repeat within the list.
 * Expects the names already filled in (FactNames.complete), and `readings`
 * for the facts' relations.
 */
export async function findDuplicates(
  facts: FactKey[],
  visible: number[] | null,
  query: Query,
  readings: Readings,
): Promise<Duplicate[]> {
  const duplicates = new Map<number, string>();
  const keys = facts.map((fact) => keyOf(fact, readings));

  const first = new Map<string, number>();
  keys.forEach((key, index) => {
    const earlier = first.get(key);
    if (earlier === undefined) {
      first.set(key, index);
    } else {
      duplicates.set(
        index,
        `${describe(facts[index])} is given twice (also fact ${earlier + 1} of this batch)`,
      );
    }
  });

  const stored = facts
    .map((fact, index) => ({ fact, index }))
    .filter(
      ({ fact }) =>
        !isTemp(fact.lh_object_uid) &&
        !isTemp(fact.rh_object_uid) &&
        !isTemp(fact.rel_type_uid),
    );
  if (stored.length) {
    const own = facts
      .map((fact) => Number(fact.fact_uid))
      .filter((uid) => Number.isFinite(uid) && uid > 0);
    const rows = await query(storedFactsQuery, [
      stored.map(({ fact }) => Number(fact.lh_object_uid)),
      stored.map(({ fact }) => Number(fact.rel_type_uid)),
      stored.map(({ fact }) => Number(fact.rh_object_uid)),
      stored.map(({ fact }) => text(fact.lh_object_name)),
      stored.map(({ fact }) => text(fact.rh_object_name)),
      visible,
      own,
    ]);
    // Rows come in fact UID order, so the first match per fact is reported.
    for (const row of rows) {
      const { fact, index } = stored[Number(row.idx) - 1];
      if (duplicates.has(index)) continue;
      const same =
        keyOf(
          { ...row, rel_type_uid: fact.rel_type_uid } as FactKey,
          readings,
        ) === keys[index];
      if (same) {
        duplicates.set(
          index,
          `${describe(row)} already exists (fact ${row.fact_uid})`,
        );
      }
    }
  }

  return [...duplicates.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, message]) => ({ index, message }));
}

/** Refuse writing `facts` if any is a duplicate: one message naming each. */
export async function assertNoDuplicates(
  facts: FactKey[],
  visible: number[] | null,
  query: Query,
  readings: Readings,
): Promise<void> {
  const duplicates = await findDuplicates(facts, visible, query, readings);
  if (!duplicates.length) return;
  const listed = duplicates.slice(0, 10).map((d) => d.message);
  const more = duplicates.length - listed.length;
  throw new DuplicateFactError(
    `Not written: ${listed.join("; ")}${more ? `; and ${more} more` : ""}.`,
  );
}
