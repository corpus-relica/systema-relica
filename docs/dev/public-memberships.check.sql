-- Checks which facts make a collection public (#182). Read-only.
-- Prints only problems: no rows means
--   - every membership fact, `collection > 1227 > public fact collections`,
--     is global (no collection). Only a global one publishes, and only an
--     admin may write one; one stored in a collection does nothing, and
--     someone wrote it before that was refused;
--   - there is one group named "public fact collections" (1225 > 1330), and
--     its classification is global;
--   - the group has at least one member: an install that publishes nothing
--     shows its users no library.
--
--   docker exec -i postgres psql -U postgres -d postgres < docs/dev/public-memberships.check.sql
--
-- Archivist reads the same facts in packages/archivist/src/fact/
-- public-collections.ts. UIDs are text (#29), and "first" is by length, then
-- text.

WITH groups AS (
  SELECT lh_object_uid AS uid, fact_uid, collection_uid
    FROM facts
   WHERE lh_object_name = 'public fact collections'
     AND rel_type_uid = '1225' AND rh_object_uid = '1330'
),
public_group AS (
  SELECT uid, fact_uid FROM groups
   WHERE collection_uid IS NULL
   ORDER BY length(fact_uid), fact_uid
   LIMIT 1
),
memberships AS (
  SELECT f.fact_uid, f.lh_object_uid, f.lh_object_name, f.rh_object_uid,
         f.collection_uid, f.author
    FROM facts f
   WHERE f.rel_type_uid = '1227'
     AND f.rh_object_uid IN (SELECT uid FROM groups)
)
SELECT 'membership fact that is not global' AS problem, fact_uid,
       lh_object_uid AS uid, lh_object_name AS name, collection_uid, author
  FROM memberships WHERE collection_uid IS NOT NULL
UNION ALL
SELECT 'second group', g.fact_uid, g.uid, 'public fact collections',
       g.collection_uid, NULL
  FROM groups g
 WHERE g.fact_uid NOT IN (SELECT fact_uid FROM public_group)
UNION ALL
SELECT 'no public collection', NULL, NULL, NULL, NULL, NULL
 WHERE NOT EXISTS (SELECT 1 FROM memberships m JOIN public_group g ON g.uid = m.rh_object_uid
                    WHERE m.collection_uid IS NULL);
