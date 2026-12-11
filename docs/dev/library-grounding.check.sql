-- The Gellish 2020 library is grounded (#19). Prints only problems: 0 rows
-- means every kind the library mentions reaches 730000 "anything" through
-- 1146/1726, and no kind is its own supertype.
--
--   docker exec -i postgres psql -U postgres -d postgres < docs/dev/library-grounding.check.sql
--
-- A dead end is a thing that doesn't reach 730000 and has no 1146/1726
-- supertype of its own; everything cut off hangs below one (or below a loop).
-- The release leaves about a hundred; the closure seed (`seed_xls/900_library
-- taxonomy closure, Relica-authored (#19)`) gives each a supertype, and its
-- reasons are in `docs/dev/library-grounding.md`. A fact is the library's when
-- its collection is (UID below 1,000,000,000) or it has none, as
-- `isLibraryCollection` reads it.
--
-- Checks:
--   library-dead-end         a dead end that a library fact mentions, or that
--                            a library fact puts something below (the detail:
--                            how many things hang below it)
--   relica-dead-end          a dead end only Relica's facts mention, besides
--                            the known ones below
--   known-dead-end-gone      a known Relica dead end that is grounded now, or
--                            that nothing mentions: delete it from the list
--   cycle                    a kind that is its own supertype through 1146/1726
--   closure-repeats-release  a Relica-authored 1146/1726 fact (author
--                            'Relica (#…)') in a library collection that a
--                            release fact states too
--   closure-row-unused       a Relica-authored 1146/1726 fact in a library
--                            collection whose left-hand thing no other fact
--                            mentions (it defines something nothing uses)
--
-- Known Relica dead ends, fixed in #21: 2012 occurrence kinds that Gellish 2020
-- removed, still used by Relica's own seeds (the Minecraft lab, Marc's Facts):
-- 193434 accumulation, 193505 destruction, 193517 emission, 193531 explosion,
-- 193698 living, 193769 repair, 193794 making, 194206 conveyance, 194371
-- elimination, 194551 behaviour, 194974 following, 194983 fuming, 195020
-- hitting, 195047 impinging, 195217 regenerating, 195243 restoring.

WITH RECURSIVE
known_relica_dead_ends(uid) AS (
  VALUES ('193434'::text COLLATE "C"), ('193505'), ('193517'), ('193531'),
         ('193698'), ('193769'), ('193794'), ('194206'), ('194371'),
         ('194551'), ('194974'), ('194983'), ('195020'), ('195047'),
         ('195217'), ('195243')
),
tax AS MATERIALIZED (
  SELECT DISTINCT lh_object_uid AS lh, rh_object_uid AS rh FROM facts
   WHERE rel_type_uid IN ('1146', '1726') AND lh_object_uid <> rh_object_uid
),
grounded(uid) AS (
  SELECT '730000'::text COLLATE "C"
  UNION
  SELECT t.lh FROM tax t JOIN grounded g ON t.rh = g.uid
),
cut AS MATERIALIZED (
  SELECT u FROM (SELECT lh AS u FROM tax UNION SELECT rh FROM tax) s
   WHERE u NOT IN (SELECT uid FROM grounded)
),
dead AS MATERIALIZED (
  SELECT u FROM cut WHERE NOT EXISTS (SELECT 1 FROM tax t WHERE t.lh = cut.u)
),
below(top, u) AS (
  SELECT u, u FROM dead
  UNION
  SELECT b.top, t.lh FROM below b JOIN tax t ON t.rh = b.u
),
library_facts AS MATERIALIZED (
  SELECT * FROM facts WHERE collection_uid IS NULL OR length(collection_uid) < 10
),
dead_ends AS MATERIALIZED (
  SELECT d.u,
         (SELECT count(*) - 1 FROM below b WHERE b.top = d.u) AS things_below,
         EXISTS (SELECT 1 FROM library_facts f
                  WHERE f.lh_object_uid = d.u OR f.rh_object_uid = d.u)
      OR EXISTS (SELECT 1 FROM below b JOIN library_facts f ON f.rh_object_uid = b.u
                  WHERE b.top = d.u AND f.rel_type_uid IN ('1146', '1726', '1225')) AS library
    FROM dead d
),
up(start, u, depth) AS (
  SELECT c.u, t.rh, 1 FROM cut c JOIN tax t ON t.lh = c.u
  UNION
  SELECT up.start, t.rh, up.depth + 1 FROM up JOIN tax t ON t.lh = up.u
   WHERE up.depth < 100
),
closure_rows AS MATERIALIZED (
  SELECT * FROM library_facts
   WHERE rel_type_uid IN ('1146', '1726') AND author LIKE 'Relica (#%)'
),
name_of(uid, name) AS (
  SELECT DISTINCT ON (uid) uid, name FROM (
    SELECT lh_object_uid AS uid, lh_object_name AS name, 0 AS o FROM facts
    UNION ALL
    SELECT rh_object_uid, rh_object_name, 1 FROM facts) n
   ORDER BY uid, o, name
)
SELECT 'library-dead-end' AS problem, d.u AS uid,
       n.name || ' (' || d.things_below || ' below)' AS detail
  FROM dead_ends d LEFT JOIN name_of n ON n.uid = d.u
 WHERE d.library
UNION ALL
SELECT 'relica-dead-end', d.u, n.name || ' (' || d.things_below || ' below)'
  FROM dead_ends d LEFT JOIN name_of n ON n.uid = d.u
 WHERE NOT d.library AND d.u NOT IN (SELECT uid FROM known_relica_dead_ends)
UNION ALL
SELECT 'known-dead-end-gone', k.uid, 'grounded now, or nothing mentions it'
  FROM known_relica_dead_ends k
 WHERE k.uid NOT IN (SELECT u FROM dead_ends WHERE NOT library)
UNION ALL
SELECT DISTINCT 'cycle', up.start, n.name
  FROM up LEFT JOIN name_of n ON n.uid = up.start
 WHERE up.start = up.u
UNION ALL
SELECT 'closure-repeats-release', c.fact_uid,
       c.lh_object_name || ' ' || c.rel_type_uid || ' ' || c.rh_object_name || ' (' || c.author || ')'
  FROM closure_rows c
 WHERE EXISTS (SELECT 1 FROM library_facts f
                WHERE f.lh_object_uid = c.lh_object_uid AND f.rel_type_uid = c.rel_type_uid
                  AND f.rh_object_uid = c.rh_object_uid AND coalesce(f.author, '') NOT LIKE 'Relica (#%)')
UNION ALL
SELECT 'closure-row-unused', c.fact_uid,
       c.lh_object_name || ' (' || c.author || ')'
  FROM closure_rows c
 WHERE NOT EXISTS (SELECT 1 FROM facts f
                    WHERE (f.lh_object_uid = c.lh_object_uid OR f.rh_object_uid = c.lh_object_uid)
                      AND f.fact_uid <> c.fact_uid)
ORDER BY 1, 2;
