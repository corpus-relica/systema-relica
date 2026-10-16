-- Checks that pieces of information are stored as values (#1186). Read-only.
-- Prints only problems: no rows means
--   - no individual is classified (1225) under information 970002 or a kind
--     under it, other than the platform's own and the known ones below. A
--     piece of information is a VALUE of an information kind,
--     `x > 1726 > note` (#1121, the Gellish way; MDR-002 addendum 43);
--   - no piece of information includes another by 5444: parts are 5630
--     "includes as information", whole first, and versions are 1393;
--   - no act outputs a piece of information directly (4786): the act outputs
--     an expression (words, a document), which presents it (4996), as `say`
--     and `assertClaim` write it.
--
--   docker exec -i postgres psql -U postgres -d postgres < docs/dev/information-individuals.check.sql
--
-- Not problems, so not printed:
--   - method definitions (1225 "Relica method definition") and image data
--     sets (492043, addDepiction): the platform's own conventions;
--   - 492012 www.gellish.net, the library's website (van Renssen's row);
--   - 1900975938 "Boss", the Minecraft lab's (collection 1900975803).
-- Nothing refuses an information individual at write time (no Submit rule):
-- the methods and forms write values, and this check reports what slips by.

WITH RECURSIVE information(uid) AS (
  SELECT 970002::bigint
  UNION
  SELECT f.lh_object_uid FROM facts f JOIN information i ON f.rh_object_uid = i.uid
   WHERE f.rel_type_uid = 1146
),
image_data_sets(uid) AS (
  SELECT 492043::bigint
  UNION
  SELECT f.lh_object_uid FROM facts f JOIN image_data_sets i ON f.rh_object_uid = i.uid
   WHERE f.rel_type_uid = 1146
),
method_definition_kind AS (
  SELECT lh_object_uid AS uid FROM facts
   WHERE rel_type_uid = 1146 AND rh_object_uid = 911621
     AND lh_object_name = 'Relica method definition'
),
known(uid) AS (VALUES (492012::bigint), (1900975938::bigint)),
-- Pieces of information: values of an information kind, and the individuals
-- this check reports.
pieces AS (
  SELECT DISTINCT lh_object_uid AS uid FROM facts
   WHERE rel_type_uid IN (1726, 1225) AND rh_object_uid IN (SELECT uid FROM information)
)
SELECT 'information individual' AS problem, f.fact_uid, f.lh_object_uid AS thing,
       f.lh_object_name AS name, f.rh_object_name AS kind, f.collection_name
  FROM facts f
 WHERE f.rel_type_uid = 1225
   AND f.rh_object_uid IN (SELECT uid FROM information)
   AND f.rh_object_uid NOT IN (SELECT uid FROM method_definition_kind)
   AND f.rh_object_uid NOT IN (SELECT uid FROM image_data_sets)
   AND f.lh_object_uid NOT IN (SELECT uid FROM known)
UNION ALL
SELECT 'includes by 5444 (parts are 5630)', f.fact_uid, f.lh_object_uid,
       f.lh_object_name, f.rh_object_name, f.collection_name
  FROM facts f
 WHERE f.rel_type_uid = 5444
   AND f.lh_object_uid IN (SELECT uid FROM pieces)
   AND f.rh_object_uid IN (SELECT uid FROM pieces)
UNION ALL
SELECT 'act outputs a piece of information (4786)', f.fact_uid, f.lh_object_uid,
       f.lh_object_name, f.rh_object_name, f.collection_name
  FROM facts f
 WHERE f.rel_type_uid = 4786
   AND f.rh_object_uid IN (SELECT uid FROM pieces)
 ORDER BY 1, 2;
