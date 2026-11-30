-- Migration 037: intention blanked (#1453, M2 of the #860 plan)
--
-- facts.intention held source column 62 of the Gellish dictionary files,
-- which is TOPini's "Facts inherited to subtypes of related concepts" flag
-- (Y or N), not an intention: 1,931 values on dev (1,604 N, 327 Y). Since
-- #1452 the loader no longer loads it; this clears what earlier loads left.
-- Y and N become NULL; '' and anything else stay as they are.
--
-- Report first (intention by value), then the change. Idempotent; updated_at
-- is not touched. No fact UID, triple or row count changes; no facts:touched
-- needed (nothing derived reads intention).
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/037_intention_blanked.sql

BEGIN;

SELECT 'migration 037: report' AS step,
       CASE WHEN intention IS NULL THEN 'NULL'
            WHEN intention = '' THEN 'empty'
            WHEN intention IN ('Y', 'N') THEN intention
            ELSE 'other' END AS intention,
       count(*) AS facts
  FROM facts
 GROUP BY 2
 ORDER BY 2;

UPDATE facts SET intention = NULL WHERE intention IN ('Y', 'N');

SELECT 'migration 037: after' AS step,
       count(*) FILTER (WHERE intention IN ('Y', 'N')) AS y_or_n_left
  FROM facts;

COMMIT;
