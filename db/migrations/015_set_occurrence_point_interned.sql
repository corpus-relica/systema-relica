-- Migration 015: setOccurrencePoint anchors at the interned point (#1139)
--
-- MDR-002 D1 (#1108): a point in time is ONE entity per millisecond, made or
-- found by findOrCreatePoint and named "<ms>·<time-in-ms UID>"; openPeriod,
-- closePeriod, setDeadline and reanchorPoint already use it. setOccurrencePoint
-- (and anchorAtPoint, which delegates to it) instead minted a new point on
-- every call ("<entity> - point in time") with its own value. The new body
-- invokes findOrCreatePoint as reanchorPoint does, then writes
-- entity > 4800 > point: a new millisecond writes the same 4 facts as before,
-- an existing one only the 4800 fact. The never-read optional param
-- `timeUnit` is dropped (points are milliseconds).
--
-- Replaces the body (full_definition JSON of its 1225 fact into "Relica
-- method definition") only where it is still exactly the old one, so a second
-- run changes nothing; the report at the end names the state. Same body as
-- seed_xls/099 (time unit as @{523}) and seed_xls_bak/100. The 26 points on
-- dev made the old way are left as they are (operator). Needs no new code:
-- apply any time.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/015_set_occurrence_point_interned.sql

BEGIN;

UPDATE facts SET full_definition = $new${"params":[{"name":"atMs","type":"number","required":true,"description":"Point timestamp in ms epoch"}],"returns":[{"key":"point","description":"The interned point-in-time entity for that millisecond"}],"dsl":"let $entityRef = $entityUid.$entityName\nlet $pointInTimeKind = 550023\nlet $timeUnitUid = 1000000023\nlet $timeUnitName = str(time in milliseconds)\nlet $point = invoke: findOrCreatePoint($pointInTimeKind, valueMs=$atMs, unitUid=$timeUnitUid, unitName=$timeUnitName)\n$entityRef > 4800 > $point\nreturn $point","description":"Anchor this occurrence or state at a point in time (4800 location in time). The point is the interned one for that millisecond (findOrCreatePoint, named <ms>·<time-in-ms UID>), so things at the same instant share one point (MDR-002 D1, #1139). Use reanchorPoint to change it."}$new$
 WHERE rel_type_uid = 1225 AND rh_object_name = 'Relica method definition'
   AND lh_object_name = 'setOccurrencePoint'
   AND full_definition = $old${"params":[{"name":"atMs","type":"number","required":true,"description":"Point timestamp in ms epoch"},{"name":"timeUnit","type":"number","required":false,"description":"Time unit UID (defaults to milliseconds)"}],"returns":[{"key":"point","description":"The created point-in-time entity"}],"dsl":"let $entityRef = $entityUid.$entityName\nlet $pointInTimeKind = 550023\nlet $timeUnit = 1000000023\nlet $pointName = str($entityName - point in time)\nlet $point = invoke: create($pointInTimeKind, name=$pointName)\nlet $value = new($atMs)\n$value > 1726 > $timeUnit\n$point > 5025 > $value\n$entityRef > 4800 > $point\nreturn $point"}$old$;

COMMIT;

-- Report: should read "new body".
SELECT lh_object_name AS method,
       CASE WHEN full_definition LIKE '%invoke: findOrCreatePoint(%'
            THEN 'new body'
            ELSE 'NOT UPDATED: body differs from the one this migration expects' END AS state
  FROM facts
 WHERE rel_type_uid = 1225 AND rh_object_name = 'Relica method definition'
   AND lh_object_name = 'setOccurrencePoint';
