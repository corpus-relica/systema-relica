-- Migration: Add UID allocation sequences (fact_uid_seq, entity_uid_seq)
-- Date: 2026-07-11
-- Issue: #926 (RLC-552) - Archivist UIDService counter goes stale after
--        out-of-band writers; move allocation authority into Postgres so every
--        writer (live Archivist, E2E suites, seed scripts) draws from one source.
--
-- Ranges mirror the UIDService conventions:
--   entity UIDs (lh_object_uid / rh_object_uid): 1,000,000,001 .. 1,999,999,999
--   fact UIDs (fact_uid):                        2,000,000,001 .. 2,999,999,999
--
-- Idempotent: safe to re-run. The seed step only ever moves a sequence FORWARD
-- (to just past the current DB max), never backward.

CREATE SEQUENCE IF NOT EXISTS public.fact_uid_seq
    AS BIGINT
    MINVALUE 2000000001
    MAXVALUE 2999999999
    START WITH 2000000001;

CREATE SEQUENCE IF NOT EXISTS public.entity_uid_seq
    AS BIGINT
    MINVALUE 1000000001
    MAXVALUE 1999999999
    START WITH 1000000001;

GRANT USAGE, SELECT ON SEQUENCE public.fact_uid_seq TO postgres;
GRANT USAGE, SELECT ON SEQUENCE public.entity_uid_seq TO postgres;

-- Seed both sequences forward to the current DB max (populated DBs).
-- On a fresh DB (no facts) the sequences stay at their START values.
DO $$
DECLARE
    max_fact_uid BIGINT;
    max_entity_uid BIGINT;
    seq_last BIGINT;
    seq_called BOOLEAN;
    seq_next BIGINT;
BEGIN
    -- fact_uid_seq -----------------------------------------------------------
    SELECT COALESCE(MAX(fact_uid), 0)
      INTO max_fact_uid
      FROM public.facts
     WHERE fact_uid BETWEEN 2000000000 AND 2999999999;

    SELECT last_value, is_called INTO seq_last, seq_called FROM public.fact_uid_seq;
    seq_next := CASE WHEN seq_called THEN seq_last + 1 ELSE seq_last END;

    IF max_fact_uid + 1 > seq_next THEN
        PERFORM setval('public.fact_uid_seq', max_fact_uid, true);
        RAISE NOTICE 'fact_uid_seq seeded forward: next value is %', max_fact_uid + 1;
    ELSE
        RAISE NOTICE 'fact_uid_seq already at or ahead of DB max (next: %)', seq_next;
    END IF;

    -- entity_uid_seq ---------------------------------------------------------
    -- Per-column range filters: a combined OR-query's MAX can pick an
    -- out-of-range value from the row's other column.
    SELECT GREATEST(
             COALESCE((SELECT MAX(lh_object_uid) FROM public.facts
                        WHERE lh_object_uid BETWEEN 1000000000 AND 1999999999), 0),
             COALESCE((SELECT MAX(rh_object_uid) FROM public.facts
                        WHERE rh_object_uid BETWEEN 1000000000 AND 1999999999), 0)
           )
      INTO max_entity_uid;

    SELECT last_value, is_called INTO seq_last, seq_called FROM public.entity_uid_seq;
    seq_next := CASE WHEN seq_called THEN seq_last + 1 ELSE seq_last END;

    IF max_entity_uid + 1 > seq_next THEN
        PERFORM setval('public.entity_uid_seq', max_entity_uid, true);
        RAISE NOTICE 'entity_uid_seq seeded forward: next value is %', max_entity_uid + 1;
    ELSE
        RAISE NOTICE 'entity_uid_seq already at or ahead of DB max (next: %)', seq_next;
    END IF;
END $$;
