-- Role relations on the Gellish 2020 library (#16). Prints only problems:
-- 0 rows means the install reads its roles the 2020 way.
--
--   docker exec -i postgres psql -U postgres -d postgres < docs/dev/role-relations.check.sql
--
-- 2020 states a relation's required roles with 5944 (role 1) and 5945 (role 2),
-- relation first, and who can play a role with 5343 "by definition being a
-- role of an individual thing" and its subtypes (5817, 5847, 5849). The
-- library stores a grant role first with a 1986 phrase ("is by definition a
-- role of a"); Relica stores it player first with the base phrase ("can by
-- definition possibly play a role as a"). 2012's 4731, 4733 and 4714 mean
-- other things in 2020.
--
-- Checks:
--   relica-2012-role-relation  a fact Relica wrote (a minted fact UID, or
--                              one outside the library's collections) on
--                              4731, 4733 or 4714
--   role-without-grant         a role 5944/5945 name with no grant of the 5343
--                              family anywhere on its 1146 chain, besides the
--                              four known below
--   unrecorded-grant-phrase    a 5343-family fact whose phrase is neither the
--                              relation's name nor one of its 1981, 1986 or
--                              6066 phrases (the walk would read it as stored)
--
-- Known roles without a grant, as released (left so; the release is the
-- source): 990157 social entity (a kind 6316/6317 name as a role), 6458
-- management board and 6470 group management board (under organisation),
-- 790378 verified (an assessment status). The release leaves 640082 owner
-- and 6440 business partner (a kind of owner) without one too; Relica grants
-- owner to social entity, since its ownership methods need it, and business
-- partner inherits it (seed `900_role grants, Relica-authored (#21)`).

WITH RECURSIVE
grant_rels(uid) AS (
  SELECT '5343'::text COLLATE "C"
  UNION
  SELECT f.lh_object_uid FROM facts f JOIN grant_rels g ON f.rh_object_uid = g.uid
   WHERE f.rel_type_uid = '1146'
),
inverse_phrases AS (
  SELECT rh_object_uid AS rel, lh_object_name AS phrase FROM facts
   WHERE rel_type_uid = '1986' AND rh_object_uid IN (SELECT uid FROM grant_rels)
),
-- each grant's role end, read by its phrase: a 1986 phrase puts the role first
grant_roles AS (
  SELECT CASE WHEN EXISTS (SELECT 1 FROM inverse_phrases p
                            WHERE p.rel = g.rel_type_uid AND p.phrase = g.rel_type_name)
              THEN g.lh_object_uid ELSE g.rh_object_uid END AS role
    FROM facts g
   WHERE g.rel_type_uid IN (SELECT uid FROM grant_rels)
),
named_roles AS (
  SELECT DISTINCT rh_object_uid AS role FROM facts WHERE rel_type_uid IN ('5944', '5945')
),
chains(role, level, depth) AS (
  SELECT role, role, 0 FROM named_roles
  UNION
  SELECT c.role, f.rh_object_uid, c.depth + 1 FROM chains c
    JOIN facts f ON f.lh_object_uid = c.level AND f.rel_type_uid = '1146'
   WHERE c.depth < 50
)
SELECT 'relica-2012-role-relation' AS problem, fact_uid AS uid,
       lh_object_name || ' > ' || rel_type_uid || ' > ' || rh_object_name AS detail
  FROM facts
 WHERE rel_type_uid IN ('4731', '4733', '4714')
   AND (fact_uid ~ '^2[0-9]{9}$'
        OR (collection_uid IS NOT NULL AND length(collection_uid) >= 10))
UNION ALL
SELECT 'role-without-grant', r.role,
       (SELECT lh_object_name FROM facts WHERE lh_object_uid = r.role AND rel_type_uid = '1146' LIMIT 1)
  FROM named_roles r
 WHERE r.role NOT IN ('990157', '6458', '6470', '790378')
   AND NOT EXISTS (SELECT 1 FROM chains c JOIN grant_roles g ON g.role = c.level
                    WHERE c.role = r.role)
UNION ALL
SELECT 'unrecorded-grant-phrase', g.fact_uid,
       g.lh_object_name || ' > ' || g.rel_type_uid || ' "' || g.rel_type_name || '" > ' || g.rh_object_name
  FROM facts g
 WHERE g.rel_type_uid IN (SELECT uid FROM grant_rels)
   AND NOT EXISTS (SELECT 1 FROM facts p
                    WHERE p.rh_object_uid = g.rel_type_uid
                      AND p.rel_type_uid IN ('1981', '1986', '6066')
                      AND p.lh_object_name = g.rel_type_name)
   AND NOT EXISTS (SELECT 1 FROM facts d
                    WHERE d.lh_object_uid = g.rel_type_uid AND d.rel_type_uid = '1146'
                      AND d.lh_object_name = g.rel_type_name)
ORDER BY 1, 2;
