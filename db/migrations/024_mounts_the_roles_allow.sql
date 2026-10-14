-- Migration 024: three methods move to the kind their relation's role allows (#1327)
--
-- Since #1327 defining or updating a method checks its mount: an instance
-- method (2069) that writes the thing it's called on into a relation must be
-- mounted on a kind that can play that relation's role. A sweep of every
-- method on dev (2026-10-13) found three that can't, so nobody could update
-- them; they move to the kind the library grants the role to:
--
-- 1. isTriggeringOf, isTriggeredBy -> creation or termination 1341 (from
--    occurrence 193671, #1302). 2026 "triggering of creation or termination"
--    grants triggering (4604) and triggered (4603) to 1341 only, so a plain
--    occurrence was offered calls whose fact Submit refuses.
-- 2. linkDepiction's 2069 wiring -> individual object 730067 (from anything
--    730000). 1000004332 "is depicted in" inherits 5046's role 1 "about"
--    (4174), granted to individual object. Its 1727 wiring on anything (the
--    kind side, #1304) stays: kind-side methods aren't mount-checked.
--
-- Each moved wiring keeps its fact UID. Every step acts only while the data is
-- still in its old state, so a second run changes nothing; the report at the
-- end names where each method is mounted. MethodRegistry reads mounts on every
-- lookup, so it needs no code and no restart: apply any time. The same changes
-- are in seed_xls/099 and seed_xls_bak/100.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/024_mounts_the_roles_allow.sql

BEGIN;

UPDATE facts w
   SET lh_object_uid = 1341, lh_object_name = 'creation or termination', updated_at = CURRENT_TIMESTAMP
  FROM facts m
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('isTriggeringOf', 'isTriggeredBy')
   AND w.rel_type_uid = 2069 AND w.rh_object_uid = m.lh_object_uid AND w.lh_object_uid = 193671;

UPDATE facts w
   SET lh_object_uid = 730067, lh_object_name = 'individual object', updated_at = CURRENT_TIMESTAMP
  FROM facts m
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name = 'linkDepiction'
   AND w.rel_type_uid = 2069 AND w.rh_object_uid = m.lh_object_uid AND w.lh_object_uid = 730000;

COMMIT;

-- Report: where the moved methods are mounted.
SELECT m.lh_object_name AS method, w.rel_type_uid AS side, w.lh_object_uid AS mounted_on,
       w.lh_object_name AS kind, w.fact_uid
  FROM facts m
  JOIN facts w ON w.rh_object_uid = m.lh_object_uid AND w.rel_type_uid IN (2069, 1727)
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('isTriggeringOf', 'isTriggeredBy', 'linkDepiction')
 ORDER BY m.lh_object_name, w.rel_type_uid;
