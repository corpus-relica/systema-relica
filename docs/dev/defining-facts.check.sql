-- Checks that a public entity is defined only by public facts (#178). Read-only.
-- Prints only problems: no rows means that no entity with a public defining
-- fact (relation 1146, 1225 or 1726, the entity on the left) also has one in
-- a private collection. Such a fact changes the entity's category and methods
-- for everyone, though only the collection's owner can see it.
--
-- A collection is public when it is an element of the global group "public
-- fact collections"; a fact with no collection is global, so public.
--
-- The definition a number or a day has for everyone is left out, wherever it is
-- stored: a number as a value of the kind its UID gives, a day as a date.
--
--   docker exec -i postgres psql -U postgres -d postgres < docs/dev/defining-facts.check.sql
--
-- Archivist refuses such a fact since #178 (packages/archivist/src/fact/
-- definition-access.ts), so a row is older than that or was written by SQL.
-- To repair one, delete the private fact or move it to a public collection.
-- UIDs are text (#29), and "first" is by length, then text.

WITH public_group AS (
  SELECT lh_object_uid AS uid
    FROM facts
   WHERE lh_object_name = 'public fact collections'
     AND rel_type_uid = '1225' AND rh_object_uid = '1330'
     AND collection_uid IS NULL
   ORDER BY length(fact_uid), fact_uid
   LIMIT 1
),
public_collections AS (
  SELECT f.lh_object_uid AS uid
    FROM facts f JOIN public_group g ON g.uid = f.rh_object_uid
   WHERE f.rel_type_uid = '1227' AND f.collection_uid IS NULL
),
definitions AS (
  SELECT f.*,
         f.collection_uid IS NULL
           OR f.collection_uid IN (SELECT uid FROM public_collections)
           AS is_public,
         CASE
           WHEN f.lh_object_uid ~ '^#.*E-' THEN
             CASE split_part(f.lh_object_uid, 'E-', 2)
               WHEN '1' THEN '928233'
               WHEN '2' THEN '928234'
               WHEN '3' THEN '928235'
               WHEN '4' THEN '928236'
               ELSE '920008'
             END
           WHEN f.lh_object_uid ~ '^#(-|0$)' THEN '920005'
           WHEN f.lh_object_uid ~ '^#' THEN '920245'
         END AS number_kind
    FROM facts f
   WHERE f.rel_type_uid IN ('1146', '1225', '1726')
)
SELECT 'private definition of a public entity' AS problem, d.fact_uid,
       d.lh_object_uid AS uid, d.lh_object_name AS name, d.rel_type_uid,
       d.rh_object_uid, d.rh_object_name, d.collection_uid, d.author
  FROM definitions d
 WHERE NOT d.is_public
   AND EXISTS (SELECT 1 FROM definitions p
                WHERE p.lh_object_uid = d.lh_object_uid AND p.is_public)
   AND NOT (d.rel_type_uid = '1726' AND d.number_kind IS NOT NULL
            AND d.rh_object_uid = d.number_kind)
   AND NOT (d.rel_type_uid = '1225' AND d.rh_object_uid = '550571'
            AND d.lh_object_uid ~ '^(1[5-9]|2[0-9])[0-9]{6}$')
 ORDER BY length(d.fact_uid), d.fact_uid;
