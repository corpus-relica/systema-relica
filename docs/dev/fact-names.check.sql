-- Checks that every fact carries its names (#1109). Read-only. Prints only
-- problems: no rows means
--   - no fact has an empty left-hand, relation or right-hand name (a name
--     row, both ends the same thing, may leave its left side to the name
--     itself; a symbol row, 5523, its right side to the symbol), and
--   - no fact stores a relation's formal name (its 1146 name) where the
--     relation has a forward phrase (6066 on Gellish 2020, #17; 1981 on
--     2012, so a 6066 one first) the fact's collection can read
--     (global, public, or the fact's own), which is what the forms and
--     Archivist's writers store. The 13 relations whose library tags are
--     swapped are left out: they keep the formal name until #102. For 1985
--     "active form" (swapped too, but a name row) the phrase is its 1986 one.
--
-- Known as released (Gellish 2020, left so): fact 1050054, a synonym of 40954
-- storage room whose right-hand name the release leaves empty.
--
--   docker exec -i postgres psql -U postgres -d postgres < docs/dev/fact-names.check.sql
--
-- Archivist names every fact at write time (packages/archivist/src/fact/
-- fact-names.ts); migration 014 fixed the rows written before. UIDs are text
-- (#29), so every UID literal is quoted, and "first" is by length, then text.

WITH public_collections AS (
  SELECT DISTINCT lh_object_uid AS uid FROM facts
   WHERE rel_type_uid = '1227'
     AND collection_uid IS NULL
     AND rh_object_uid = (SELECT lh_object_uid FROM facts
                           WHERE rel_type_uid = '1225' AND rh_object_uid = '1330'
                             AND lh_object_name = 'public fact collections'
                             AND collection_uid IS NULL
                           ORDER BY length(fact_uid), fact_uid
                           LIMIT 1)
),
swapped_tags(uid) AS (VALUES
  ('5017'::text COLLATE "C"), ('5019'), ('5171'), ('5418'), ('5530'), ('5531'),
  ('5536'), ('5651'), ('5670'), ('5750'), ('5758'), ('5759'), ('5795')
),
empty_names AS (
  SELECT 'empty relation name' AS problem, rel_type_uid, rel_type_name AS name, fact_uid
    FROM facts WHERE btrim(rel_type_name) = '' OR rel_type_name IS NULL
  UNION ALL
  SELECT 'empty left-hand name', rel_type_uid, rel_type_name, fact_uid
    FROM facts
   WHERE (btrim(lh_object_name) = '' OR lh_object_name IS NULL)
     AND lh_object_uid <> rh_object_uid
  UNION ALL
  SELECT 'empty right-hand name', rel_type_uid, rel_type_name, fact_uid
    FROM facts
   WHERE (btrim(rh_object_name) = '' OR rh_object_name IS NULL)
     AND rel_type_uid <> '5523'
     AND fact_uid <> '1050054'
),
formal_names AS (
  SELECT 'formal relation name, phrase "' || p.phrase || '" in reach' AS problem,
         f.rel_type_uid, f.rel_type_name AS name, f.fact_uid
    FROM facts f
    JOIN facts d ON d.rel_type_uid = '1146' AND d.lh_object_uid = f.rel_type_uid
                AND d.lh_object_name = f.rel_type_name
    CROSS JOIN LATERAL (
      SELECT btrim(s.lh_object_name) AS phrase FROM facts s
       WHERE CASE WHEN f.rel_type_uid = '1985' THEN s.rel_type_uid = '1986'
                  ELSE s.rel_type_uid IN ('6066', '1981') END
         AND s.lh_object_uid = f.rel_type_uid
         AND s.rh_object_uid = f.rel_type_uid AND btrim(s.lh_object_name) <> ''
         AND (s.collection_uid IS NULL
              OR s.collection_uid IN (SELECT uid FROM public_collections)
              OR s.collection_uid = f.collection_uid)
       ORDER BY s.rel_type_uid = '1981', length(s.fact_uid), s.fact_uid LIMIT 1
    ) p
   WHERE f.rel_type_uid NOT IN (SELECT uid FROM swapped_tags)
     AND p.phrase <> f.rel_type_name
)
SELECT problem, rel_type_uid, name, count(*) AS facts,
       (array_agg(fact_uid ORDER BY length(fact_uid), fact_uid))[1] AS first_fact
  FROM (SELECT * FROM empty_names UNION ALL SELECT * FROM formal_names) problems
 GROUP BY problem, rel_type_uid, name
 ORDER BY facts DESC, rel_type_uid;
