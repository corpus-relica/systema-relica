import { DeleteScope } from "@relica/websocket-contracts";
import { classifyDeleteAccess } from "../fact/delete-access";

/**
 * What an entity delete takes along from the thing's place in time (#1392).
 *
 * An occurrence or a state is tied to time by a fact of the 4800 "location
 * in time" family: `x > 4872 > period` (its actual extent), `x > 4871 >
 * period` (a deadline), `x > 1785 > period`, or `x > 4800 > point` directly.
 * A period ends at points (`period > 1384 > point`, `period > 1281 >
 * point`), and a point has a time value (`point > 5025 > value`, `value >
 * 1726 > time in milliseconds`). Deleting the thing deletes its 4800 fact,
 * which would leave the period, its points and their values used by nothing.
 *
 * So the delete takes them too, in layers (periods, then points, then
 * values), each only when nothing outside the delete uses it: a point is
 * interned by its time and can be shared by several periods, and a period
 * can be another thing's extent or deadline. Whatever stays is kept quietly,
 * as is anything the caller may not delete (like removeAspect's shared
 * number, #1315): the delete of the thing goes ahead, and nothing reveals
 * that a hidden fact exists (#898). Migration 034 cleaned up the leftovers
 * of the delete before this with the same rules.
 */

export const LOCATION_IN_TIME_UID = 4800;
export const PERIOD_IN_TIME_UID = 2064;
export const POINT_IN_TIME_UID = 550023;

const CLASSIFICATION = 1225;
const QUALIFICATION = 1726;
const BEGINS_AT = 1384;
const TERMINATES_AT = 1281;
const HAS_VALUE = 5025;

/** A fact as the unscoped enumeration answers it (bigints may be text). */
export type CascadeFact = {
  fact_uid: number | string;
  lh_object_uid: number | string;
  rel_type_uid: number | string;
  rh_object_uid: number | string;
  uom_uid?: number | string | null;
  collection_uid: number | string | null;
};

/**
 * Every fact that mentions any of `$1` on either side or as a unit.
 * Unscoped and internal only, like `allFactsInvolvingEntity`.
 */
export const factsMentioningAnyQuery = `
  SELECT * FROM facts
  WHERE lh_object_uid = ANY($1::bigint[])
     OR rh_object_uid = ANY($1::bigint[])
     OR uom_uid = ANY($1::bigint[])
`;

/** Delete exactly these facts (`$1`). */
export const deleteFactsByUidQuery = `
  DELETE FROM facts WHERE fact_uid = ANY($1::bigint[]) RETURNING *
`;

type Layer = {
  /** What the candidate must be classified as, if anything. */
  kind?: number;
  /** The candidate's own facts, which go with it: `lh = candidate`. */
  own: number[];
  /** Where candidates come from: `source > rel > candidate`. */
  from: (sources: Sources) => { lh: Set<number>; rels: number[] }[];
  /** The source set the taken candidates join, for the next layer. */
  feeds?: "periods" | "points";
};

type Sources = {
  going: Set<number>;
  periods: Set<number>;
  points: Set<number>;
  timeRelations: number[];
};

const LAYERS: Layer[] = [
  {
    kind: PERIOD_IN_TIME_UID,
    own: [CLASSIFICATION, BEGINS_AT, TERMINATES_AT],
    from: ({ going, timeRelations }) => [{ lh: going, rels: timeRelations }],
    feeds: "periods",
  },
  {
    kind: POINT_IN_TIME_UID,
    own: [CLASSIFICATION, HAS_VALUE],
    from: ({ going, periods, timeRelations }) => [
      { lh: going, rels: timeRelations },
      { lh: periods, rels: [BEGINS_AT, TERMINATES_AT] },
    ],
    feeds: "points",
  },
  {
    own: [QUALIFICATION, CLASSIFICATION],
    from: ({ points }) => [{ lh: points, rels: [HAS_VALUE] }],
  },
];

const n = (value: unknown) => Number(value);

const classifiedAs = (uid: number, kind: number, facts: CascadeFact[]) =>
  facts.some(
    (fact) =>
      n(fact.lh_object_uid) === uid &&
      n(fact.rel_type_uid) === CLASSIFICATION &&
      n(fact.rh_object_uid) === kind,
  );

const mentions = (fact: CascadeFact, uid: number) =>
  n(fact.lh_object_uid) === uid ||
  n(fact.rh_object_uid) === uid ||
  (fact.uom_uid != null && n(fact.uom_uid) === uid);

/**
 * The periods, points and time values that deleting `going` (with
 * `goingFacts`, every fact they take part in) may take along, and their
 * facts. `timeRelations` is 4800 and its subtypes; `fetch` answers every
 * fact mentioning the given UIDs, unscoped; `scope` is the caller's delete
 * authority (`null` for internal callers).
 */
export async function timeCascade<F extends CascadeFact>(
  going: number[],
  goingFacts: F[],
  timeRelations: number[],
  fetch: (uids: number[]) => Promise<F[]>,
  scope: DeleteScope | null,
): Promise<{ uids: number[]; facts: F[] }> {
  const goingSet = new Set(going.map(n));
  const deleting = new Set(goingFacts.map((fact) => n(fact.fact_uid)));
  const known = new Map<number, F>();
  for (const fact of goingFacts) known.set(n(fact.fact_uid), fact);

  // A going thing that is itself a period or a point takes its own points
  // or value along, as a cascaded one does.
  const sources: Sources = {
    going: goingSet,
    periods: new Set(
      going.filter((uid) => classifiedAs(uid, PERIOD_IN_TIME_UID, goingFacts)),
    ),
    points: new Set(
      going.filter((uid) => classifiedAs(uid, POINT_IN_TIME_UID, goingFacts)),
    ),
    timeRelations,
  };
  const taken: number[] = [];
  const takenFacts: F[] = [];

  for (const layer of LAYERS) {
    const candidates = new Set<number>();
    for (const { lh, rels } of layer.from(sources)) {
      for (const fact of known.values()) {
        const rh = n(fact.rh_object_uid);
        if (
          lh.has(n(fact.lh_object_uid)) &&
          rels.includes(n(fact.rel_type_uid)) &&
          deleting.has(n(fact.fact_uid)) &&
          !goingSet.has(rh)
        ) {
          candidates.add(rh);
        }
      }
    }
    if (!candidates.size) continue;

    const facts = await fetch([...candidates]);
    for (const fact of facts) known.set(n(fact.fact_uid), fact);

    const accepted: number[] = [];
    for (const uid of candidates) {
      if (layer.kind !== undefined && !classifiedAs(uid, layer.kind, facts)) {
        continue;
      }
      const its = facts.filter((fact) => mentions(fact, uid));
      const own = its.filter(
        (fact) =>
          n(fact.lh_object_uid) === uid &&
          layer.own.includes(n(fact.rel_type_uid)),
      );
      const usedElsewhere = its.some(
        (fact) => !deleting.has(n(fact.fact_uid)) && !own.includes(fact),
      );
      const allowed = its.every(
        (fact) =>
          classifyDeleteAccess(fact.collection_uid, scope) === "allowed",
      );
      if (usedElsewhere || !allowed) continue;

      accepted.push(uid);
      for (const fact of own) {
        if (deleting.has(n(fact.fact_uid))) continue;
        deleting.add(n(fact.fact_uid));
        takenFacts.push(fact);
      }
    }

    taken.push(...accepted);
    if (layer.feeds) accepted.forEach((uid) => sources[layer.feeds].add(uid));
  }

  return { uids: taken, facts: takenFacts };
}
