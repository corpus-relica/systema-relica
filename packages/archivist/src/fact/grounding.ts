import { byFactUid } from "../graph/uid-order";
/**
 * A thing can't lose its last defining fact while other facts still mention
 * it (#810): deleting "gizmo is a specialization of device" when that is
 * gizmo's only supertype would leave gizmo undefined, and since every write
 * checks that a thing is defined, nothing could repair it. A defining fact is
 * a 1146 (specialization), 1225 (classification) or 1726 (qualification), or
 * a subtype of one, with the thing on the left.
 *
 * The thing may go entirely: a delete that also removes every other fact
 * about it is allowed (removing a method deletes its classification with its
 * wiring). Defining facts and mentions are counted across all collections,
 * since being defined is a property of the thing; the refusal names only the
 * thing, which the caller can see on the fact they are deleting, so nothing
 * hidden is revealed.
 */

export const DEFINING_RELATIONS = [1146, 1225, 1726];

export class LastDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LastDefinitionError";
  }
}

/**
 * For the thing `$1`: whether a defining fact ($2 = the defining relations
 * with their subtypes) and whether any fact at all, on either side or as a
 * unit, remains besides the facts being deleted ($3). Unscoped and internal
 * only.
 */
export const staysDefinedQuery = `
  SELECT
    EXISTS (
      SELECT 1 FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = ANY($2::text[])
        AND fact_uid <> ALL($3::text[])
    ) AS defined,
    EXISTS (
      SELECT 1 FROM facts
      WHERE (lh_object_uid = $1 OR rh_object_uid = $1 OR uom_uid = $1)
        AND fact_uid <> ALL($3::text[])
    ) AS mentioned
`;

export interface StaysDefined {
  defined: boolean;
  mentioned: boolean;
}

/** Refuse when the thing would be left undefined but still mentioned. */
export function assertStaysDefined(
  thingName: string,
  state: StaysDefined,
): void {
  if (state.defined || !state.mentioned) return;
  throw new LastDefinitionError(
    `"${thingName}" would be left without a supertype or classification. ` +
      `Add its new one first, or delete the whole thing.`,
  );
}

/**
 * The defining relations with every subtype, from the taxonomy cache
 * (`allDescendantsOf` excludes the root itself).
 */
export async function definingRelations(cache: {
  allDescendantsOf(uid: number): Promise<number[]>;
}): Promise<number[]> {
  const cones = await Promise.all(
    DEFINING_RELATIONS.map(async (uid) => [
      uid,
      ...(await cache.allDescendantsOf(uid)).map(Number),
    ]),
  );
  return [...new Set(cones.flat())];
}

/**
 * Taxonomic orphans (#1073). A thing is GROUNDED when its own chain of
 * supertypes (1146) and qualifications (1726) reaches 730000 "anything", or
 * the chain of a kind it is classified as (1225) does. That is the rule
 * `endsGrounded` asserts after a definition edit (#1262). The chain is read
 * exactly as the taxonomy caches read it: the subtypes of 1146 and 1726 (e.g.
 * 5277 "is a partial specialization of") don't count (#1207). An ungrounded
 * thing gets no category and no methods, and can't be found in Viewfinder.
 *
 * Deletes and edits may not cut a grounded thing off: the thing on the left
 * of a changed 1146/1726/1225 fact, and, when that thing's own chain stops
 * reaching the root, everything below it (its subtypes and values, and what
 * is classified as any of them). Things that were already orphans never
 * block anything. Counted in every collection, like #810: being grounded is a
 * property of the thing.
 */

/** 730000 "anything": the root every kind reaches; no fact defines it. */
export const ANYTHING = 730000;

/** The relations that make a thing's chain: what the taxonomy reads, and classification. */
export const GROUNDING_RELATIONS = [1146, 1726, 1225];

/** Runs one SQL statement and answers its rows: a pg client or `execQuery`. */
export type RunQuery = (
  sql: string,
  params: unknown[],
) => Promise<Array<Record<string, unknown>>>;

/** A triple a change would add. */
export interface AddedTriple {
  lh_object_uid: number | string;
  rel_type_uid: number | string;
  rh_object_uid: number | string;
}

/**
 * A change to judge before making it: the facts it would remove and the
 * triples it would add (an update removes its old row and adds its new one).
 */
export interface GraphChange {
  removing: number[];
  adding: AddedTriple[];
}

export const NO_CHANGE: GraphChange = { removing: [], adding: [] };

const changeParams = (change: GraphChange) => [
  change.removing.map(Number),
  change.adding.map((t) => Number(t.lh_object_uid)),
  change.adding.map((t) => Number(t.rel_type_uid)),
  change.adding.map((t) => Number(t.rh_object_uid)),
];

/**
 * For each thing in $1, in the graph without the facts $2 and with the
 * triples ($3 lh, $4 rel, $5 rh): whether it is still mentioned anywhere,
 * on either side or as a relation, role or unit (`exists`), whether its own 1146/1726 chain reaches the root (`lineage`),
 * and whether that chain or a classified kind's does (`grounded`). Each step
 * is an index lookup (LATERAL), so a handful of things takes under a
 * millisecond. Unscoped and internal only.
 */
// A recursive query's seed must carry the UID columns' collation ("C", #29):
// a parameter's text has the database default, and Postgres refuses the mix.
export const groundingQuery = `
  WITH RECURSIVE
  starts(start) AS (SELECT DISTINCT unnest($1::text[]) COLLATE "C"),
  added(lh, rel, rh) AS (
    SELECT t.lh COLLATE "C", t.rel COLLATE "C", t.rh COLLATE "C"
      FROM unnest($3::text[], $4::text[], $5::text[]) AS t(lh, rel, rh)
  ),
  seeds(start, u, own) AS (
    SELECT start, start, true FROM starts
    UNION
    SELECT s.start, c.rh, false FROM starts s
      CROSS JOIN LATERAL (
        SELECT f.rh_object_uid AS rh FROM facts f
         WHERE f.lh_object_uid = s.start AND f.rel_type_uid = '1225'
           AND f.fact_uid <> ALL($2::text[])
        UNION ALL
        SELECT a.rh FROM added a WHERE a.lh = s.start AND a.rel = '1225'
      ) c
  ),
  up(start, u, own) AS (
    SELECT start, u, own FROM seeds
    UNION
    SELECT up.start, e.rh, up.own FROM up
      CROSS JOIN LATERAL (
        SELECT f.rh_object_uid AS rh FROM facts f
         WHERE f.lh_object_uid = up.u AND f.rel_type_uid IN ('1146', '1726')
           AND f.fact_uid <> ALL($2::text[])
        UNION ALL
        SELECT a.rh FROM added a WHERE a.lh = up.u AND a.rel IN ('1146', '1726')
      ) e
  )
  SELECT s.start AS uid,
    (EXISTS (SELECT 1 FROM facts f
              WHERE f.lh_object_uid = s.start AND f.fact_uid <> ALL($2::text[]))
     OR EXISTS (SELECT 1 FROM facts f
                 WHERE f.rh_object_uid = s.start AND f.fact_uid <> ALL($2::text[]))
     OR EXISTS (SELECT 1 FROM added a WHERE a.lh = s.start OR a.rh = s.start)
     OR EXISTS (SELECT 1 FROM facts f
                 WHERE f.rel_type_uid = s.start AND f.fact_uid <> ALL($2::text[]))
     OR EXISTS (SELECT 1 FROM facts f
                 WHERE (f.uom_uid = s.start OR f.lh_role_uid = s.start
                        OR f.rh_role_uid = s.start)
                   AND f.fact_uid <> ALL($2::text[])))
      AS exists,
    EXISTS (SELECT 1 FROM up
             WHERE up.start = s.start AND up.u = '${ANYTHING}' AND up.own) AS lineage,
    EXISTS (SELECT 1 FROM up
             WHERE up.start = s.start AND up.u = '${ANYTHING}') AS grounded
  FROM starts s
`;

/**
 * Everything below the things $1 in the same changed graph ($2–$5 as in
 * `groundingQuery`): them, their subtypes and values (1146/1726, any depth),
 * and what is classified (1225) as any of those. Unscoped, internal only.
 */
export const belowQuery = `
  WITH RECURSIVE
  added(lh, rel, rh) AS (
    SELECT t.lh COLLATE "C", t.rel COLLATE "C", t.rh COLLATE "C"
      FROM unnest($3::text[], $4::text[], $5::text[]) AS t(lh, rel, rh)
  ),
  down(u) AS (
    SELECT DISTINCT unnest($1::text[]) COLLATE "C"
    UNION
    SELECT e.lh FROM down
      CROSS JOIN LATERAL (
        SELECT f.lh_object_uid AS lh FROM facts f
         WHERE f.rh_object_uid = down.u AND f.rel_type_uid IN ('1146', '1726')
           AND f.fact_uid <> ALL($2::text[])
        UNION ALL
        SELECT a.lh FROM added a WHERE a.rh = down.u AND a.rel IN ('1146', '1726')
      ) e
  )
  SELECT u AS uid FROM down
  UNION
  SELECT c.lh FROM down
    CROSS JOIN LATERAL (
      SELECT f.lh_object_uid AS lh FROM facts f
       WHERE f.rh_object_uid = down.u AND f.rel_type_uid = '1225'
         AND f.fact_uid <> ALL($2::text[])
      UNION ALL
      SELECT a.lh FROM added a WHERE a.rh = down.u AND a.rel = '1225'
    ) c
`;

export interface Grounding {
  exists: boolean;
  lineage: boolean;
  grounded: boolean;
}

/** `groundingQuery` for these things, keyed by UID. */
export async function groundingOf(
  run: RunQuery,
  uids: number[],
  change: GraphChange = NO_CHANGE,
): Promise<Map<number, Grounding>> {
  const result = new Map<number, Grounding>();
  if (!uids.length) return result;
  const rows = await run(groundingQuery, [
    uids.map(Number),
    ...changeParams(change),
  ]);
  for (const row of rows ?? []) {
    result.set(Number(row.uid), {
      exists: Boolean(row.exists),
      lineage: Boolean(row.lineage),
      grounded: Boolean(row.grounded),
    });
  }
  return result;
}

/** Whether the thing is grounded now. */
export async function isGrounded(run: RunQuery, uid: number) {
  if (Number(uid) === ANYTHING) return true;
  return (await groundingOf(run, [uid])).get(Number(uid))?.grounded ?? false;
}

/** A fact a change would remove or rewrite: its row before the change. */
export interface TouchedFact {
  lh_object_uid: number | string;
  rel_type_uid: number | string;
}

/** Each thing's grounding now and after the change. */
async function beforeAndAfter(
  run: RunQuery,
  uids: number[],
  change: GraphChange,
) {
  const [before, after] = await Promise.all([
    groundingOf(run, uids),
    groundingOf(run, uids, change),
  ]);
  return { before, after };
}

/** The things grounded now and, still mentioned, not after. */
const lostAmong = (
  uids: number[],
  { before, after }: Awaited<ReturnType<typeof beforeAndAfter>>,
) =>
  uids.filter((uid) => {
    const then = after.get(uid);
    return before.get(uid)?.grounded && then?.exists && !then.grounded;
  });

/**
 * The things `change` would cut off from the root: the left sides of the
 * touched 1146/1726/1225 facts that are grounded now and wouldn't be (a thing
 * the change removes entirely isn't counted), else, for each whose own chain
 * would stop reaching the root, the grounded things below it. Below is only
 * searched when no left side is lost, since a left side is already a reason.
 */
export async function cutOffBy(
  run: RunQuery,
  touched: TouchedFact[],
  change: GraphChange,
): Promise<number[]> {
  const sides = [
    ...new Set(
      touched
        .filter((fact) =>
          GROUNDING_RELATIONS.includes(Number(fact.rel_type_uid)),
        )
        .map((fact) => Number(fact.lh_object_uid)),
    ),
  ].filter((uid) => uid !== ANYTHING);
  if (!sides.length) return [];

  const state = await beforeAndAfter(run, sides, change);
  const direct = lostAmong(sides, state);
  if (direct.length) return direct;

  const unhooked = sides.filter(
    (uid) => state.before.get(uid)?.lineage && !state.after.get(uid)?.lineage,
  );
  if (!unhooked.length) return [];

  const below = (await run(belowQuery, [unhooked, ...changeParams(change)]))
    .map((row) => Number(row.uid))
    .filter((uid) => !sides.includes(uid));
  if (!below.length) return [];
  return lostAmong(below, await beforeAndAfter(run, below, change));
}

/** A delete or edit refused because it would cut things off from the root. */
export class CutOffError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CutOffError";
  }
}

/** The caller's collections: `null` for an internal caller, who sees everything. */
export interface SeeingScope {
  visibleCollections: number[];
}

/**
 * Names of the things the caller can see, from a defining fact in their
 * collections or a global one ($2 NULL: every collection), before the change.
 */
const visibleNamesQuery = `
  SELECT DISTINCT ON (lh_object_uid) lh_object_uid AS uid, lh_object_name AS name
    FROM facts
   WHERE lh_object_uid = ANY($1::text[])
     AND rel_type_uid IN ('1146', '1225', '1726')
     AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[])
          OR collection_uid IS NULL)
   ORDER BY lh_object_uid, ${byFactUid()}
`;

/**
 * Refuse a change that would cut things off from the root (#1073), before it
 * is made. A cut-off thing the caller can't see gets `deny()`, the caller's
 * opaque denial (#898), so nothing about it is revealed; otherwise a
 * CutOffError names up to three. An internal caller (`null`) sees everything.
 */
export async function assertNoneCutOff(
  run: RunQuery,
  touched: TouchedFact[],
  change: GraphChange,
  scope: SeeingScope | null,
  deny: () => Error,
): Promise<void> {
  const cut = await cutOffBy(run, touched, change);
  if (!cut.length) return;

  const rows = await run(visibleNamesQuery, [
    cut,
    scope === null ? null : scope.visibleCollections.map(Number),
  ]);
  const names = new Map<number, string>(
    (rows ?? []).map((row) => [Number(row.uid), String(row.name)]),
  );
  if (scope !== null && cut.some((uid) => !names.has(uid))) throw deny();

  const labels = cut
    .slice(0, 3)
    .map((uid) => (names.get(uid) ? `"${names.get(uid)}"` : `thing ${uid}`));
  const more = cut.length - labels.length;
  const one = cut.length === 1;
  throw new CutOffError(
    `This would cut ${labels.join(", ")}${more ? ` and ${more} more` : ""} ` +
      `off from "anything" (${ANYTHING}): none of ${one ? "its" : "their"} ` +
      `supertypes or classifications would lead there any more. Give ${
        one ? "it a new one" : "them new ones"
      } first.`,
  );
}
