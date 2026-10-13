-- Migration 020: where each graph method is mounted (#1302)
--
-- A method's mount is the menu an agent sees for a kind, so mount a method on
-- the kind its relation's roles allow (#1271). The review of every mount on
-- dev (2026-10-12) moves these; every other mount stays (decisions on #1302):
--
-- 1. Event methods -> occurrence 193671 (from state 790123). Both ends of
--    1388 "is before" are occurrences, and the cause of 1922/4671/4672 is an
--    occurrence, so a plain state (a weather reading) was offered calls that
--    Submit refuses. Occurrence is under state, so every occurrence keeps them:
--      occursBefore, occursAfter, causeBeginOf, causeEndOf, getEffects,
--      isTriggeringOf, isTriggeredBy
--    The caused side (causedByBegin, causedByEnd, relateCause, getCauses) is a
--    state and stays. How plain states are ordered is #1191.
-- 2. connect, getConnected -> connection assembly 340022 (from physical
--    object 730044): 1487's connecting side is a connection assembly (a
--    doorway, an archway). getConnections (called on the connected room) and
--    disconnect stay on physical object.
-- 3. owns, getOwned, removeOwnership -> social entity 990157 (from anything
--    730000): called on the owner, a person or an organization. getOwner,
--    called on the owned thing, stays on anything.
-- 4. Deletes the physical-object wirings of addInvolvement and
--    removeInvolvement: both are called on the occurrence (5644's involver is
--    an occurrence) and keep their occurrence wirings.
-- 5. The getDescriptions wiring names 730000 by its synonym "something";
--    it gets the name "anything", as seed 099 already has it.
--
-- Each moved wiring keeps its fact UID. Every step acts only while the data is
-- still in its old state, so a second run changes nothing; the report at the
-- end names where each method is mounted. MethodRegistry reads mounts on every
-- lookup, so it needs no code and no restart: apply any time. The same changes
-- are in seed_xls/099 and seed_xls_bak/100.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/020_method_mounts_review.sql

BEGIN;

-- 1-3. Remounts: the 2069 wiring's left side moves, its fact UID stays.
UPDATE facts w
   SET lh_object_uid = 193671, lh_object_name = 'occurrence', updated_at = CURRENT_TIMESTAMP
  FROM facts m
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('occursBefore', 'occursAfter', 'causeBeginOf', 'causeEndOf',
                            'getEffects', 'isTriggeringOf', 'isTriggeredBy')
   AND w.rel_type_uid = 2069 AND w.rh_object_uid = m.lh_object_uid AND w.lh_object_uid = 790123;

UPDATE facts w
   SET lh_object_uid = 340022, lh_object_name = 'connection assembly', updated_at = CURRENT_TIMESTAMP
  FROM facts m
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('connect', 'getConnected')
   AND w.rel_type_uid = 2069 AND w.rh_object_uid = m.lh_object_uid AND w.lh_object_uid = 730044;

UPDATE facts w
   SET lh_object_uid = 990157, lh_object_name = 'social entity', updated_at = CURRENT_TIMESTAMP
  FROM facts m
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('owns', 'getOwned', 'removeOwnership')
   AND w.rel_type_uid = 2069 AND w.rh_object_uid = m.lh_object_uid AND w.lh_object_uid = 730000;

-- 4. The stray physical-object wirings of the involvement methods.
DELETE FROM facts w
 USING facts m
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('addInvolvement', 'removeInvolvement')
   AND w.rel_type_uid = 2069 AND w.rh_object_uid = m.lh_object_uid AND w.lh_object_uid = 730044;

-- 5. getDescriptions' wiring names anything by its own name.
UPDATE facts w
   SET lh_object_name = 'anything', updated_at = CURRENT_TIMESTAMP
  FROM facts m
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name = 'getDescriptions'
   AND w.rel_type_uid = 2069 AND w.rh_object_uid = m.lh_object_uid
   AND w.lh_object_uid = 730000 AND w.lh_object_name <> 'anything';

COMMIT;

-- Report: where the reviewed methods are mounted.
SELECT m.lh_object_name AS method, w.lh_object_uid AS mounted_on, w.lh_object_name AS kind, w.fact_uid
  FROM facts m
  JOIN facts w ON w.rh_object_uid = m.lh_object_uid AND w.rel_type_uid IN (2069, 1727)
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('occursBefore', 'occursAfter', 'causeBeginOf', 'causeEndOf',
                            'getEffects', 'isTriggeringOf', 'isTriggeredBy',
                            'connect', 'getConnected', 'owns', 'getOwned', 'removeOwnership', 'getOwner',
                            'addInvolvement', 'removeInvolvement', 'getDescriptions')
 ORDER BY w.lh_object_uid, m.lh_object_name;
