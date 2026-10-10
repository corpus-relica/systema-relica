-- Migration 014: every Relica fact carries its names, relations by phrase (#1109)
--
-- Relica's writers stored a relation's FORMAL name ("classification of an
-- individual thing") where the forms store its reading phrase ("is
-- classified as a"), and method definitions were written with no relation
-- name (and their wiring with no kind name). Since #1109 Archivist names
-- every fact it writes (fact/fact-names.ts); this brings the stored rows
-- in line:
--
-- 1. A Relica fact (fact UID >= 2,000,000,000) whose relation name is empty
--    or one of the relation's formal names (its 1146 names) gets the
--    relation's first forward phrase (1981, lowest fact UID) among the
--    global and public phrases and those in the fact's own collection, else
--    the relation's name. The 13 relations whose library tags are swapped
--    keep the formal name (validation reads their role-1-first phrase as
--    inverse until #1146); an empty one gets the formal name. 1985 "active
--    form" is swapped too but a name row, so it takes its role-1-first
--    phrase, tagged 1986 ("is an active form of").
-- 2. An empty left- or right-hand name gets the thing's name: its defining
--    names (1146, 1225, 1726 on the left; lowest fact UID), else any name it
--    carries on another fact. A name row (both ends the same thing) keeps
--    its left side, a symbol row (5523) its right side.
--
-- Library facts are untouched (none store a formal name where a phrase
-- exists). Idempotent: a second run changes nothing. Apply after the
-- Archivist build with #1109 is deployed, so no new formal names follow.
-- Check with docs/dev/fact-names.check.sql (0 rows). Names only: no
-- taxonomy change, no reconcile needed. Aperture environments show the new
-- names after a reload.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/014_fact_names.sql

BEGIN;

CREATE TEMP TABLE public_collections ON COMMIT DROP AS
  SELECT DISTINCT lh_object_uid AS uid FROM facts
   WHERE rel_type_uid = 1227
     AND rh_object_uid IN (SELECT lh_object_uid FROM facts
                            WHERE rel_type_uid = 1225
                              AND lh_object_name = 'public fact collections');

CREATE TEMP TABLE swapped_tags (uid bigint PRIMARY KEY) ON COMMIT DROP;
INSERT INTO swapped_tags VALUES
  (5017), (5019), (5171), (5418), (5530), (5531), (5536),
  (5651), (5670), (5750), (5758), (5759), (5795);

-- The relation's name: its 1146 name with the lowest fact UID.
CREATE FUNCTION pg_temp.relation_name(rel bigint) RETURNS text
LANGUAGE sql STABLE AS $fn$
  SELECT lh_object_name FROM facts
   WHERE rel_type_uid = 1146 AND lh_object_uid = rel AND lh_object_name <> ''
   ORDER BY fact_uid LIMIT 1
$fn$;

-- What a fact of `rel` in collection `coll` is stored with.
CREATE FUNCTION pg_temp.preferred(rel bigint, coll bigint) RETURNS text
LANGUAGE sql STABLE AS $fn$
  SELECT CASE WHEN rel IN (SELECT uid FROM swapped_tags)
              THEN pg_temp.relation_name(rel)
              ELSE COALESCE(
                (SELECT btrim(lh_object_name) FROM facts
                  WHERE rel_type_uid = CASE WHEN rel = 1985 THEN 1986 ELSE 1981 END
                    AND lh_object_uid = rel
                    AND rh_object_uid = rel AND btrim(lh_object_name) <> ''
                    AND (collection_uid IS NULL
                         OR collection_uid IN (SELECT uid FROM public_collections)
                         OR collection_uid = coll)
                  ORDER BY fact_uid LIMIT 1),
                pg_temp.relation_name(rel))
         END
$fn$;

-- A thing's name: its defining names, else any name it carries.
CREATE FUNCTION pg_temp.thing_name(thing bigint) RETURNS text
LANGUAGE sql STABLE AS $fn$
  SELECT COALESCE(
    (SELECT lh_object_name FROM facts
      WHERE lh_object_uid = thing AND rel_type_uid IN (1146, 1225, 1726)
        AND lh_object_uid <> rh_object_uid AND lh_object_name <> ''
      ORDER BY CASE rel_type_uid WHEN 1146 THEN 0 WHEN 1225 THEN 1 ELSE 2 END,
               fact_uid
      LIMIT 1),
    (SELECT name FROM (
       SELECT lh_object_name AS name, fact_uid FROM facts
        WHERE lh_object_uid = thing AND lh_object_uid <> rh_object_uid
          AND lh_object_name <> ''
       UNION ALL
       SELECT rh_object_name, fact_uid FROM facts
        WHERE rh_object_uid = thing AND lh_object_uid <> rh_object_uid
          AND rh_object_name <> '' AND rel_type_uid <> 5523
     ) named ORDER BY fact_uid LIMIT 1))
$fn$;

CREATE TEMP TABLE before_counts ON COMMIT DROP AS
  SELECT
    (SELECT count(*) FROM facts WHERE rel_type_name = '') AS empty_rel,
    (SELECT count(*) FROM facts
      WHERE lh_object_name = '' AND lh_object_uid <> rh_object_uid) AS empty_lh,
    (SELECT count(*) FROM facts
      WHERE rh_object_name = '' AND rel_type_uid <> 5523) AS empty_rh;

-- 1. Relation names.
WITH target AS (
  SELECT f.fact_uid, pg_temp.preferred(f.rel_type_uid, f.collection_uid) AS name
    FROM facts f
   WHERE f.fact_uid >= 2000000000
     AND (f.rel_type_name = ''
          OR f.rel_type_name IN (SELECT lh_object_name FROM facts
                                  WHERE rel_type_uid = 1146
                                    AND lh_object_uid = f.rel_type_uid))
)
UPDATE facts f
   SET rel_type_name = target.name, updated_at = CURRENT_TIMESTAMP
  FROM target
 WHERE f.fact_uid = target.fact_uid
   AND target.name IS NOT NULL AND target.name <> f.rel_type_name;

-- 2. Things' names.
UPDATE facts f
   SET lh_object_name = pg_temp.thing_name(f.lh_object_uid),
       updated_at = CURRENT_TIMESTAMP
 WHERE f.lh_object_name = '' AND f.lh_object_uid <> f.rh_object_uid
   AND pg_temp.thing_name(f.lh_object_uid) IS NOT NULL;

UPDATE facts f
   SET rh_object_name = pg_temp.thing_name(f.rh_object_uid),
       updated_at = CURRENT_TIMESTAMP
 WHERE f.rh_object_name = '' AND f.rel_type_uid <> 5523
   AND pg_temp.thing_name(f.rh_object_uid) IS NOT NULL;

-- Report: what was empty before and is left now (left should be 0).
SELECT 'empty relation names' AS what, b.empty_rel AS before,
       (SELECT count(*) FROM facts WHERE rel_type_name = '') AS now
  FROM before_counts b
UNION ALL
SELECT 'empty left-hand names', b.empty_lh,
       (SELECT count(*) FROM facts
         WHERE lh_object_name = '' AND lh_object_uid <> rh_object_uid)
  FROM before_counts b
UNION ALL
SELECT 'empty right-hand names', b.empty_rh,
       (SELECT count(*) FROM facts
         WHERE rh_object_name = '' AND rel_type_uid <> 5523)
  FROM before_counts b;

COMMIT;
