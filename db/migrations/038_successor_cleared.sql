-- Migration 038: successors cleared (#1453, M3 of the #860 plan)
--
-- facts.successor_uid (Gellish column 67) says which fact replaced this one.
-- From #860 on a fact in `facts` is a current fact, so it never has one: a
-- replaced fact moves to fact_history (migration 039) with its successor.
-- One value is set on dev: library fact 1790249 "normal state is a synonym of
-- normal" (thing 911105, status accepted, 1998) names 1910686 "normal is a
-- qualification of condition" (the same thing, 1996). That is a data slip in
-- the Gellish file, not a replacement: a synonym isn't replaced by a
-- classification, an older one at that. seed_xls/030 is patched to match.
--
-- Report first (every fact with a successor, with both facts), then the
-- change. Idempotent; updated_at is not touched. No fact UID, triple or row
-- count changes; no facts:touched needed.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/038_successor_cleared.sql

BEGIN;

SELECT 'migration 038: report' AS step,
       f.fact_uid,
       f.lh_object_name || ' / ' || f.rel_type_name || ' / ' || f.rh_object_name AS fact,
       f.approval_status,
       f.successor_uid,
       s.lh_object_name || ' / ' || s.rel_type_name || ' / ' || s.rh_object_name AS successor,
       s.approval_status AS successor_status
  FROM facts f
  LEFT JOIN facts s ON s.fact_uid = f.successor_uid
 WHERE f.successor_uid IS NOT NULL
 ORDER BY f.fact_uid;

UPDATE facts SET successor_uid = NULL WHERE successor_uid IS NOT NULL;

SELECT 'migration 038: after' AS step,
       count(*) FILTER (WHERE successor_uid IS NOT NULL) AS successors_left
  FROM facts;

COMMIT;
