-- Migration 039: fact_history, and the reason and people columns (#1453, M4 of the #860 plan)
--
-- The #860 model: `facts` keeps what holds now. A fact that stops being true
-- moves to `fact_history`, with the same columns, and says how it ended in
-- Gellish's own columns (status, successor, date of latest change, reason,
-- author). Nothing ends a fact yet: fact_history stays empty, and every
-- existing row reads as it does today.
--
-- 1. Three columns on facts (and so on fact_history), from the full column
--    table of *Semantic Modeling in Formal English* (#1453 decision D3):
--    - reason (text, col 24): why the row's status became what it is.
--      Written by nobody yet; ignored on the wire.
--    - creator_uid (bigint, col 13 "UID of creator of fact"): the person who
--      first proposed the FACT, who may not be who wrote the line (the book's
--      Eiffel example). NULL unless someone states it; never filled from author.
--    - author_uid (bigint, col 6 "UID of author of latest change"): the UID
--      half of the pair whose name half is `author` (col 12). Filled here
--      where `author` is an account's username and that account has a person
--      (user_settings.person_uid, #1019). Library names ("Andries van Renssen",
--      "electrical peers"), "system" and the like match no account.
-- 2. fact_history: made LIKE facts INCLUDING DEFAULTS (identical columns by
--    construction), indexed on both sides, the collection and the fact UID,
--    with a unique index on the successor.
-- 3. The view fact_rows: both tables, with `ended` (false for facts, true for
--    fact_history). A later column change is made on both tables in the same
--    migration, and fact_rows is dropped and created again (README).
--
-- Report first (how many authors match an account), then a guard: it refuses
-- to run before 036 (the dates must be timestamptz, or fact_history would get
-- the old types). Idempotent: a second run adds, fills and creates nothing.
-- updated_at is not touched. No fact UID, triple or row count changes; no
-- facts:touched needed.
--
-- New Archivist code (#1453) writes creator_uid and author_uid, so apply 036
-- to 039 before it runs. The code of the time keeps working: its inserts name
-- their columns.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/039_fact_history_table.sql

BEGIN;

-- The authors and the accounts they match. Without Shutter's tables (a
-- database that has none) every count is NULL and nothing is filled.
CREATE OR REPLACE FUNCTION pg_temp.fact_authors()
RETURNS TABLE (
  accounts_present boolean,
  rows_with_author bigint,
  rows_matching_an_account bigint,
  rows_matching_an_account_with_a_person bigint,
  authors_matching_an_account bigint,
  authors_matching_none bigint,
  rows_matching_none bigint
)
LANGUAGE plpgsql AS $fn$
BEGIN
  IF to_regclass('users') IS NULL OR to_regclass('user_settings') IS NULL THEN
    RETURN QUERY SELECT false, count(*) FILTER (WHERE coalesce(author, '') <> ''),
      NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint
      FROM facts;
    RETURN;
  END IF;
  RETURN QUERY EXECUTE $q$
    WITH a AS (
      SELECT f.author,
             EXISTS (SELECT 1 FROM users u WHERE u.username = f.author) AS matches,
             EXISTS (SELECT 1 FROM users u JOIN user_settings s ON s.user_id = u.id
                      WHERE u.username = f.author AND s.person_uid IS NOT NULL) AS has_person
        FROM facts f
       WHERE coalesce(f.author, '') <> ''
    )
    SELECT true,
           count(*),
           count(*) FILTER (WHERE matches),
           count(*) FILTER (WHERE has_person),
           count(DISTINCT author) FILTER (WHERE matches),
           count(DISTINCT author) FILTER (WHERE NOT matches),
           count(*) FILTER (WHERE NOT matches)
      FROM a
  $q$;
END
$fn$;

-- 1. Report
SELECT 'migration 039: report' AS step, r.*,
       to_regclass('fact_history') IS NOT NULL AS fact_history_exists
  FROM pg_temp.fact_authors() r;

-- 2. Refuse before 036
DO $do$
BEGIN
  IF (SELECT format_type(atttypid, atttypmod) FROM pg_attribute
       WHERE attrelid = 'facts'::regclass AND attname = 'effective_from')
     <> 'timestamp with time zone' THEN
    RAISE EXCEPTION 'migration 039: facts.effective_from is not timestamptz yet: apply 036 first';
  END IF;
END
$do$;

-- 3. The three columns, after updated_at
ALTER TABLE facts
  ADD COLUMN IF NOT EXISTS reason text,
  ADD COLUMN IF NOT EXISTS creator_uid bigint,
  ADD COLUMN IF NOT EXISTS author_uid bigint;

-- 4. author_uid from the accounts (only where it is still empty)
DO $do$
BEGIN
  IF to_regclass('users') IS NOT NULL AND to_regclass('user_settings') IS NOT NULL THEN
    EXECUTE $q$
      UPDATE facts f
         SET author_uid = s.person_uid
        FROM users u
        JOIN user_settings s ON s.user_id = u.id
       WHERE f.author = u.username
         AND s.person_uid IS NOT NULL
         AND f.author_uid IS NULL
    $q$;
  END IF;
END
$do$;

-- 5. fact_history, its indexes and fact_rows
CREATE TABLE IF NOT EXISTS fact_history (LIKE facts INCLUDING DEFAULTS);
ALTER TABLE fact_history OWNER TO postgres;
GRANT ALL ON TABLE fact_history TO postgres;

CREATE INDEX IF NOT EXISTS idx_fact_history_lh_uid ON fact_history(lh_object_uid);
CREATE INDEX IF NOT EXISTS idx_fact_history_rh_uid ON fact_history(rh_object_uid);
CREATE INDEX IF NOT EXISTS idx_fact_history_collection ON fact_history(collection_uid);
CREATE INDEX IF NOT EXISTS idx_fact_history_fact_uid ON fact_history(fact_uid);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_history_successor ON fact_history(successor_uid)
  WHERE successor_uid IS NOT NULL;

DROP VIEW IF EXISTS fact_rows;
CREATE VIEW fact_rows AS
  SELECT f.*, false AS ended FROM facts f
  UNION ALL
  SELECT h.*, true AS ended FROM fact_history h;
ALTER VIEW fact_rows OWNER TO postgres;
GRANT ALL ON TABLE fact_rows TO postgres;

-- 6. After
SELECT 'migration 039: after' AS step,
       (SELECT count(author_uid) FROM facts) AS rows_with_author_uid,
       (SELECT count(creator_uid) FROM facts) AS rows_with_creator_uid,
       (SELECT count(*) FROM fact_history) AS fact_history_rows,
       to_regclass('fact_rows') IS NOT NULL AS fact_rows_exists;

COMMIT;
