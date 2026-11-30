-- Migration 036: the two fact dates become timestamps (#1453, M1 of the #860 plan)
--
-- facts.effective_from (Gellish column 9, start of validity) and
-- facts.latest_update (column 10, date of latest change) are varchar today.
-- Both become timestamptz, and every value that is a date is CONVERTED, on
-- every row (library and Relica, every relation; operator decision D1 of
-- #1453, which replaces the issue's "blank every start"). Only a value that
-- isn't a date becomes NULL ('' included).
--
-- What counts as a date mirrors the Prism loader's dateOrBlank (#1452):
--   YYYY-MM-DD, optionally followed by a time (an offset Z, +hh, +hhmm or
--   +hh:mm, or none, which means UTC); M/D/YY or M/D/YYYY (month first);
--   D-Mon-YY, D/Mon/YY and the four-digit years; a two-digit year under 50 is
--   20xx, else 19xx; the day is checked against its month (29-Feb-01, 2/31,
--   31-Apr are not dates), and a year before 1 is not a date.
-- A date-only value becomes UTC midnight; a date-time keeps its instant (the
-- loader keeps only the day: db/fixtures/fact-date-shapes.json pins both).
-- Every conversion names UTC or the text's own offset, so the session's
-- TimeZone setting doesn't matter; the report prints it anyway.
--
-- Report first (counts by shape, the non-dates, the library rows whose two
-- dates differ, Relica rows with a start that isn't 1146/1726, library values
-- with a time of day), then the change, then the counts after.
--
-- Idempotent: a column that is already timestamptz is left alone, so a
-- second run reports and changes nothing. Changes no fact UID, triple or row
-- count, so the taxonomy caches are untouched; no facts:touched needed (no
-- derived store reads these columns). The ALTER rewrites facts under an
-- ACCESS EXCLUSIVE lock (seconds on dev's 57k rows).
--
-- The code of the time keeps working: Archivist writes ISO text, which a
-- timestamptz takes, and reads a Date, which serialises as ISO text.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/036_fact_dates_become_timestamps.sql

BEGIN;

-- A fact date from its stored text, or NULL when it isn't a date.
CREATE OR REPLACE FUNCTION pg_temp.fact_date(v text) RETURNS timestamptz
LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  t text := btrim(coalesce(v, ''));
  m text[];
  y int;
  mo int;
  d int;
  rest text;
  months text[] := ARRAY['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
BEGIN
  IF t = '' THEN
    RETURN NULL;
  END IF;
  m := regexp_match(t, '^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](.*))?$');
  IF m IS NOT NULL THEN
    y := m[1]::int; mo := m[2]::int; d := m[3]::int; rest := nullif(btrim(m[4]), '');
  ELSE
    m := regexp_match(t, '^(\d{1,2})/(\d{1,2})/(\d{2}|\d{4})$');
    IF m IS NOT NULL THEN
      mo := m[1]::int; d := m[2]::int; y := m[3]::int;
      IF length(m[3]) = 2 THEN
        y := CASE WHEN y < 50 THEN 2000 + y ELSE 1900 + y END;
      END IF;
    ELSE
      m := regexp_match(t, '^(\d{1,2})[/-]([A-Za-z]{3})[/-](\d{2}|\d{4})$');
      IF m IS NULL THEN
        RETURN NULL;
      END IF;
      mo := array_position(months, lower(m[2]));
      IF mo IS NULL THEN
        RETURN NULL;
      END IF;
      d := m[1]::int; y := m[3]::int;
      IF length(m[3]) = 2 THEN
        y := CASE WHEN y < 50 THEN 2000 + y ELSE 1900 + y END;
      END IF;
    END IF;
  END IF;
  IF y < 1 OR mo < 1 OR mo > 12 OR d < 1 THEN
    RETURN NULL;
  END IF;
  IF d > extract(day FROM (make_date(y, mo, 1) + interval '1 month - 1 day')) THEN
    RETURN NULL;
  END IF;
  IF rest IS NULL THEN
    RETURN make_timestamptz(y, mo, d, 0, 0, 0, 'UTC');
  END IF;
  BEGIN
    IF rest ~* '(z|[+-]\d{2}(:?\d{2})?)$' THEN
      RETURN (format('%s-%s-%s %s', lpad(y::text, 4, '0'), mo, d, rest))::timestamptz;
    END IF;
    RETURN (format('%s-%s-%s %s', lpad(y::text, 4, '0'), mo, d, rest))::timestamp AT TIME ZONE 'UTC';
  EXCEPTION WHEN others THEN
    -- a time that doesn't parse keeps the day, as the loader does
    RETURN make_timestamptz(y, mo, d, 0, 0, 0, 'UTC');
  END;
END
$fn$;

-- The shape of a stored date's text, for the report.
CREATE OR REPLACE FUNCTION pg_temp.fact_date_shape(v text) RETURNS text
LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE
    WHEN v IS NULL THEN 'NULL'
    WHEN btrim(v) = '' THEN 'empty'
    WHEN v ~ '^\d{4}-\d{1,2}-\d{1,2}$' THEN 'YYYY-MM-DD'
    WHEN v ~ '^\d{4}-\d{1,2}-\d{1,2}[ T]' THEN 'date-time'
    WHEN v ~ '^\d{1,2}/\d{1,2}/(\d{2}|\d{4})$' THEN 'M/D/Y'
    WHEN v ~ '^\d{1,2}[/-][A-Za-z]{3}[/-](\d{2}|\d{4})$' THEN 'D-Mon-Y'
    ELSE 'other'
  END
$fn$;

-- 1. Report
SELECT 'migration 036: report' AS step,
       current_setting('TimeZone') AS time_zone,
       'every conversion names UTC or the text''s own offset; the session setting does not matter' AS rule;

SELECT 'migration 036: by shape' AS step, column_name, shape,
       count(*) AS values,
       count(*) FILTER (WHERE converts) AS dates,
       count(*) FILTER (WHERE NOT converts) AS not_dates
  FROM (
    SELECT 'effective_from' AS column_name,
           pg_temp.fact_date_shape(effective_from::text) AS shape,
           pg_temp.fact_date(effective_from::text) IS NOT NULL AS converts
      FROM facts
    UNION ALL
    SELECT 'latest_update',
           pg_temp.fact_date_shape(latest_update::text),
           pg_temp.fact_date(latest_update::text) IS NOT NULL
      FROM facts
  ) s
 GROUP BY column_name, shape
 ORDER BY column_name, shape;

SELECT 'migration 036: not a date, becomes NULL' AS step, fact_uid, column_name, value
  FROM (
    SELECT fact_uid, 'effective_from' AS column_name, effective_from::text AS value FROM facts
    UNION ALL
    SELECT fact_uid, 'latest_update', latest_update::text FROM facts
  ) s
 WHERE btrim(coalesce(value, '')) <> ''
   AND pg_temp.fact_date(value) IS NULL
 ORDER BY fact_uid, column_name;

SELECT 'migration 036: counts' AS step,
       count(*) FILTER (WHERE fact_uid < 2000000000
                          AND pg_temp.fact_date(effective_from::text)
                              IS DISTINCT FROM pg_temp.fact_date(latest_update::text))
         AS library_rows_whose_two_dates_differ,
       count(*) FILTER (WHERE fact_uid >= 2000000000
                          AND rel_type_uid NOT IN (1146, 1726)
                          AND pg_temp.fact_date(effective_from::text) IS NOT NULL)
         AS relica_starts_not_1146_1726_kept,
       count(*) FILTER (WHERE fact_uid < 2000000000
                          AND (pg_temp.fact_date_shape(effective_from::text) = 'date-time'
                               OR pg_temp.fact_date_shape(latest_update::text) = 'date-time'))
         AS library_values_with_a_time_of_day
  FROM facts;

-- 2. Change: each column only while it isn't a timestamptz yet
DO $do$
BEGIN
  IF (SELECT format_type(atttypid, atttypmod) FROM pg_attribute
       WHERE attrelid = 'facts'::regclass AND attname = 'effective_from')
     <> 'timestamp with time zone' THEN
    ALTER TABLE facts
      ALTER COLUMN effective_from TYPE timestamptz USING pg_temp.fact_date(effective_from::text);
  END IF;
  IF (SELECT format_type(atttypid, atttypmod) FROM pg_attribute
       WHERE attrelid = 'facts'::regclass AND attname = 'latest_update')
     <> 'timestamp with time zone' THEN
    ALTER TABLE facts
      ALTER COLUMN latest_update TYPE timestamptz USING pg_temp.fact_date(latest_update::text);
  END IF;
END
$do$;

-- 3. After
SELECT 'migration 036: after' AS step,
       format_type(a.atttypid, a.atttypmod) AS effective_from_type,
       (SELECT format_type(atttypid, atttypmod) FROM pg_attribute
         WHERE attrelid = 'facts'::regclass AND attname = 'latest_update') AS latest_update_type,
       (SELECT count(effective_from) FROM facts) AS starts,
       (SELECT count(*) - count(effective_from) FROM facts) AS no_start,
       (SELECT count(latest_update) FROM facts) AS latest_updates,
       (SELECT count(*) - count(latest_update) FROM facts) AS no_latest_update
  FROM pg_attribute a
 WHERE a.attrelid = 'facts'::regclass AND a.attname = 'effective_from';

COMMIT;
