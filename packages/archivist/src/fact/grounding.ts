import { byFactUid } from "../graph/uid-order";
import { Uid } from "@relica/types";

export const DEFINING_RELATIONS: readonly Uid[] = ["1146", "1225", "1726"];

export class LastDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LastDefinitionError";
  }
}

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

export async function definingRelations(cache: {
  allDescendantsOf(uid: Uid): Promise<Uid[]>;
}): Promise<Uid[]> {
  const cones = await Promise.all(
    DEFINING_RELATIONS.map(async (uid) => [
      uid,
      ...(await cache.allDescendantsOf(uid)),
    ]),
  );
  return [...new Set(cones.flat())];
}

export const ANYTHING = "730000";

export const GROUNDING_RELATIONS: readonly Uid[] = ["1146", "1726", "1225"];

export type RunQuery = (
  sql: string,
  params: unknown[],
) => Promise<Array<Record<string, unknown>>>;

export interface AddedTriple {
  lh_object_uid: Uid;
  rel_type_uid: Uid;
  rh_object_uid: Uid;
}

export interface GraphChange {
  removing: Uid[];
  adding: AddedTriple[];
}

export const NO_CHANGE: GraphChange = { removing: [], adding: [] };

const changeParams = (change: GraphChange) => [
  change.removing,
  change.adding.map((t) => t.lh_object_uid),
  change.adding.map((t) => t.rel_type_uid),
  change.adding.map((t) => t.rh_object_uid),
];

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

export async function groundingOf(
  run: RunQuery,
  uids: Uid[],
  change: GraphChange = NO_CHANGE,
): Promise<Map<Uid, Grounding>> {
  const result = new Map<Uid, Grounding>();
  if (!uids.length) return result;
  const rows = await run(groundingQuery, [uids, ...changeParams(change)]);
  for (const row of rows ?? []) {
    result.set(row.uid as Uid, {
      exists: Boolean(row.exists),
      lineage: Boolean(row.lineage),
      grounded: Boolean(row.grounded),
    });
  }
  return result;
}

export async function isGrounded(run: RunQuery, uid: Uid) {
  if (uid === ANYTHING) return true;
  return (await groundingOf(run, [uid])).get(uid)?.grounded ?? false;
}

export interface TouchedFact {
  lh_object_uid: Uid;
  rel_type_uid: Uid;
}

async function beforeAndAfter(run: RunQuery, uids: Uid[], change: GraphChange) {
  const [before, after] = await Promise.all([
    groundingOf(run, uids),
    groundingOf(run, uids, change),
  ]);
  return { before, after };
}

const lostAmong = (
  uids: Uid[],
  { before, after }: Awaited<ReturnType<typeof beforeAndAfter>>,
) =>
  uids.filter((uid) => {
    const then = after.get(uid);
    return before.get(uid)?.grounded && then?.exists && !then.grounded;
  });

export async function cutOffBy(
  run: RunQuery,
  touched: TouchedFact[],
  change: GraphChange,
): Promise<Uid[]> {
  const sides = [
    ...new Set(
      touched
        .filter((fact) => GROUNDING_RELATIONS.includes(fact.rel_type_uid))
        .map((fact) => fact.lh_object_uid),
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
    .map((row) => row.uid as Uid)
    .filter((uid) => !sides.includes(uid));
  if (!below.length) return [];
  return lostAmong(below, await beforeAndAfter(run, below, change));
}

export class CutOffError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CutOffError";
  }
}

export interface SeeingScope {
  visibleCollections: Uid[];
}

const visibleNamesQuery = `
  SELECT DISTINCT ON (lh_object_uid) lh_object_uid AS uid, lh_object_name AS name
    FROM facts
   WHERE lh_object_uid = ANY($1::text[])
     AND rel_type_uid IN ('1146', '1225', '1726')
     AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[])
          OR collection_uid IS NULL)
   ORDER BY lh_object_uid, ${byFactUid()}
`;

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
    scope === null ? null : scope.visibleCollections,
  ]);
  const names = new Map<Uid, string>(
    (rows ?? []).map((row) => [row.uid as Uid, String(row.name)]),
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
