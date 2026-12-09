import { byFactUid, byUid } from "../graph/uid-order";
import { isMintedEntityUidSql, isMintedFactUidSql } from "@relica/types";
/**
 * The dashboard's checks (#1043), read-only. Each runs in well under a second
 * on dev (~57k facts); timings are in the queries' comments.
 */

/** Taxonomy left sides (each has a lineage key) and right sides (a subtypes
 *  key). ~7 ms. */
export const taxonomyEntitiesQuery = `
  SELECT count(DISTINCT lh_object_uid)::int AS lh,
         count(DISTINCT rh_object_uid) FILTER (WHERE rh_object_uid <> lh_object_uid)::int AS rh
  FROM facts WHERE rel_type_uid IN ('1146', '1726')
`;

/** ~50 ms together. A value is a 1726 left side with no 1146 (#959). */
export const rowCountsQuery = `
  SELECT
    (SELECT count(*)::int FROM facts) AS facts,
    (SELECT count(*)::int FROM (
       SELECT lh_object_uid FROM facts UNION SELECT rh_object_uid FROM facts) e) AS entities,
    (SELECT count(DISTINCT lh_object_uid)::int FROM facts WHERE rel_type_uid = '1146') AS kinds,
    (SELECT count(DISTINCT lh_object_uid)::int FROM facts WHERE rel_type_uid = '1225') AS individuals,
    (SELECT count(*)::int FROM (
       SELECT lh_object_uid FROM facts WHERE rel_type_uid = '1726'
       EXCEPT SELECT lh_object_uid FROM facts WHERE rel_type_uid = '1146') v) AS values,
    (SELECT count(DISTINCT collection_uid)::int FROM facts WHERE collection_uid IS NOT NULL) AS collections
`;

/** Each sequence against the highest UID in its range (#926: facts 2B–3B,
 *  entities 1B–2B). A minted UID has ten digits, so among them the text
 *  `max` is the numeric one (it isn't across lengths: '999' > '1000'). */
export const uidSequencesQuery = `
  SELECT
    (SELECT last_value FROM fact_uid_seq)::bigint AS fact_last,
    (SELECT coalesce(max(fact_uid), '0') FROM facts
       WHERE ${isMintedFactUidSql("fact_uid")})::bigint AS fact_max,
    (SELECT last_value FROM entity_uid_seq)::bigint AS entity_last,
    greatest(
      (SELECT coalesce(max(lh_object_uid), '0') FROM facts
         WHERE ${isMintedEntityUidSql("lh_object_uid")})::bigint,
      (SELECT coalesce(max(rh_object_uid), '0') FROM facts
         WHERE ${isMintedEntityUidSql("rh_object_uid")})::bigint) AS entity_max
`;

/**
 * The three ways a kind fails to reach 730000 "anything" (copied from
 * systema-relica-ctx taxonomy-cache-audit/scripts/
 * kinds-not-reaching-730000-anything.sql; #1049, #1070). ~230 ms.
 */
export const rootlessKindsCountsQuery = `
  WITH tax AS (
    SELECT DISTINCT lh_object_uid lh, rh_object_uid rh FROM facts
    WHERE rel_type_uid IN ('1146', '1726')
  )
  SELECT
    (SELECT count(*)::int FROM (
       SELECT DISTINCT rh FROM tax
       WHERE rh <> '730000' AND rh NOT IN (SELECT lh FROM tax)) s) AS no_supertype,
    (SELECT count(*)::int FROM (
       WITH RECURSIVE up(start, u) AS (
         SELECT DISTINCT lh_object_uid, lh_object_uid FROM facts
         WHERE rel_type_uid IN ('1146', '1726')
         UNION SELECT up.start, f.rh_object_uid FROM up
         JOIN facts f ON f.lh_object_uid = up.u AND f.rel_type_uid IN ('1146', '1726'))
       SELECT start FROM up GROUP BY start HAVING bool_or(u = '730000') = false) s) AS chain_misses,
    (SELECT count(*)::int FROM (
       SELECT DISTINCT rh_object_uid FROM facts c
       WHERE c.rel_type_uid = '1225' AND c.rh_object_uid <> '730000'
         AND NOT EXISTS (
           SELECT 1 FROM facts d WHERE d.lh_object_uid = c.rh_object_uid
             AND d.rel_type_uid IN ('1146', '1726'))) s) AS never_defined
`;

/** A collection is classified (1225) under 970178 "collection of facts" or
 *  a kind below it. Facts whose collection is none. ~10 ms. */
export const danglingCollectionsQuery = `
  WITH RECURSIVE cone(uid) AS (
    SELECT '970178' COLLATE "C"
    UNION SELECT f.lh_object_uid FROM facts f JOIN cone c ON f.rh_object_uid = c.uid
    WHERE f.rel_type_uid = '1146'
  ),
  collections AS (
    SELECT DISTINCT lh_object_uid AS uid FROM facts
    WHERE rel_type_uid = '1225' AND rh_object_uid IN (SELECT uid FROM cone)
  )
  SELECT count(DISTINCT collection_uid)::int AS collections, count(*)::int AS facts
  FROM facts
  WHERE collection_uid IS NOT NULL AND collection_uid NOT IN (SELECT uid FROM collections)
`;

/** Relation types used in facts whose 1146 chain never reaches 2850
 *  "relation". ~10 ms. */
export const unrootedRelationsQuery = `
  WITH RECURSIVE used AS (SELECT DISTINCT rel_type_uid AS uid FROM facts),
  up(start, u) AS (
    SELECT uid, uid FROM used
    UNION SELECT up.start, f.rh_object_uid FROM up
    JOIN facts f ON f.lh_object_uid = up.u AND f.rel_type_uid = '1146'
  ),
  unrooted AS (SELECT start FROM up GROUP BY start HAVING bool_or(u = '2850') = false)
  SELECT (SELECT count(*)::int FROM unrooted) AS relations,
         (SELECT count(*)::int FROM facts
            WHERE rel_type_uid IN (SELECT start FROM unrooted)) AS facts
`;

/** Stored embeddings (#963). ~6 ms. */
export const embeddedCountQuery = `
  SELECT count(*)::int AS embedded FROM entity_embeddings
`;

// ---------------------------------------------------------------- sweeps
// Each answers `uid` and `detail` (what is wrong, in words), UID order.

/** The kinds `rootlessKindsCountsQuery` counts, listed. ~250 ms. */
export const rootlessKindsSweepQuery = `
  WITH tax AS (
    SELECT DISTINCT lh_object_uid lh, rh_object_uid rh FROM facts
    WHERE rel_type_uid IN ('1146', '1726')
  ),
  found AS (
    SELECT DISTINCT rh AS uid, 'a supertype with no supertype of its own' AS detail
    FROM tax WHERE rh <> '730000' AND rh NOT IN (SELECT lh FROM tax)
    UNION ALL
    SELECT start, 'its supertypes never reach "anything"' FROM (
      WITH RECURSIVE up(start, u) AS (
        SELECT DISTINCT lh_object_uid, lh_object_uid FROM facts
        WHERE rel_type_uid IN ('1146', '1726')
        UNION SELECT up.start, f.rh_object_uid FROM up
        JOIN facts f ON f.lh_object_uid = up.u AND f.rel_type_uid IN ('1146', '1726'))
      SELECT start FROM up GROUP BY start HAVING bool_or(u = '730000') = false) s
    UNION ALL
    SELECT DISTINCT rh_object_uid, 'things are classified under it, but it is never defined'
    FROM facts c
    WHERE c.rel_type_uid = '1225' AND c.rh_object_uid <> '730000'
      AND NOT EXISTS (
        SELECT 1 FROM facts d WHERE d.lh_object_uid = c.rh_object_uid
          AND d.rel_type_uid IN ('1146', '1726'))
  )
  SELECT uid, string_agg(detail, '; ') AS detail FROM found GROUP BY uid ORDER BY ${byUid("uid")}
`;

/** Things named in other facts that have no defining fact (1146, 1225 or
 *  1726 on the left) at all. ~20 ms. */
export const undefinedThingsSweepQuery = `
  WITH mentions AS (
    SELECT lh_object_uid AS uid, rel_type_name FROM facts
    WHERE rel_type_uid NOT IN ('1146', '1225', '1726')
    UNION ALL
    SELECT rh_object_uid, rel_type_name FROM facts
    WHERE rel_type_uid NOT IN ('1146', '1225', '1726')
  )
  SELECT m.uid,
    'named in ' || count(*) || ' fact' || CASE WHEN count(*) > 1 THEN 's' ELSE '' END
      || ' (' || string_agg(DISTINCT m.rel_type_name, ', ') || ') but never defined'
      AS detail
  FROM mentions m
  WHERE NOT EXISTS (
    SELECT 1 FROM facts d WHERE d.lh_object_uid = m.uid
      AND d.rel_type_uid IN ('1146', '1225', '1726'))
  GROUP BY m.uid ORDER BY ${byUid("m.uid")}
`;

/** Things whose facts disagree on their name. Rows that name a thing by
 *  itself (lh = rh: synonyms, inverse phrases, #894) hold the phrase in the
 *  left name, so they are left out. ~20 ms. */
export const nameDriftSweepQuery = `
  SELECT lh_object_uid AS uid,
    string_agg(DISTINCT lh_object_name, ' / ') AS detail
  FROM facts WHERE lh_object_uid <> rh_object_uid
  GROUP BY lh_object_uid HAVING count(DISTINCT lh_object_name) > 1
  ORDER BY ${byUid("lh_object_uid")}
`;

/** For each found UID ($1): a name (from the lowest fact naming it) and the
 *  collections of the facts naming it, 0 for global facts. */
export const sweepItemsContextQuery = `
  WITH naming AS (
    SELECT f.lh_object_uid AS uid, f.fact_uid, f.lh_object_name AS name, f.collection_uid
    FROM facts f WHERE f.lh_object_uid = ANY($1::text[])
    UNION ALL
    SELECT f.rh_object_uid, f.fact_uid, f.rh_object_name, f.collection_uid
    FROM facts f WHERE f.rh_object_uid = ANY($1::text[])
  )
  SELECT uid,
    (array_agg(name ORDER BY ${byFactUid()}) FILTER (WHERE name IS NOT NULL AND name <> ''))[1] AS name,
    array_agg(DISTINCT coalesce(collection_uid, '0')) AS collections
  FROM naming GROUP BY uid
`;
