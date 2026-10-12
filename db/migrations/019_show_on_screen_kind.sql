-- 019: show mounted on visual display unit (#1298)
--
-- `show` (#1274, text shown on a screen) was mounted on physical object 730044,
-- so every physical object offered it: a chair, a car, a person. Migration 018
-- brings in Gellish's screen kind, visual display unit 70449; this moves the
-- method onto it. The 2069 wiring's left side moves, its fact UID stays.
-- MethodRegistry reads mounts on every lookup, so no restart is needed.
--
-- Run AFTER 018 (it refuses to run without visual display unit). Idempotent:
-- a second run finds nothing mounted on 730044 and changes nothing.

BEGIN;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM facts WHERE lh_object_uid = 70449 AND rel_type_uid = 1146) THEN
    RAISE EXCEPTION 'visual display unit (70449) is not defined: apply 018_screen_kind_library.sql first';
  END IF;
END
$do$;

UPDATE facts w
   SET lh_object_uid = 70449, lh_object_name = 'visual display unit', updated_at = CURRENT_TIMESTAMP
  FROM facts m
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name = 'show'
   AND w.rel_type_uid = 2069 AND w.rh_object_uid = m.lh_object_uid AND w.lh_object_uid = 730044;

COMMIT;

-- Report: where show is mounted.
SELECT m.lh_object_name AS method, w.lh_object_uid AS mounted_on, w.lh_object_name AS kind
  FROM facts m
  JOIN facts w ON w.rh_object_uid = m.lh_object_uid AND w.rel_type_uid IN (2069, 1727)
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name = 'show';
