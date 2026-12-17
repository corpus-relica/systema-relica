-- Checks that the schema holds UIDs as text (#29). Read-only. Prints only
-- problems: no rows means
--   - no column in `public` is a whole number, except the ones listed in
--     `not_a_uid` below (row ids, user ids, a fact's sequence). A new
--     whole-number column must be added to that list, or it is reported;
--   - every UID column (`uid`, `*_uid`, and Shutter's default collection and
--     owned collections) is `text` (or `text[]`) with collation "C", so UIDs
--     compare and sort by character, and `#` numbers aren't skipped over;
--   - `fact_history` has the columns of `facts`: same names, order, types and
--     collations;
--   - the name search index is built on the expression Archivist searches
--     with (`nameTextOf`, with the text literal '5523'), and the index that
--     pages facts in UID order exists.
--
--   docker exec -i postgres psql -U postgres -d postgres < docs/dev/text-uid-schema.check.sql
--
-- A database made before #29 (bigint UIDs) reports every UID column. The
-- schema is db/init.sql; Shutter's `user_settings` columns are also made by
-- its TypeORM entity, so run this again after Shutter has started.

WITH cols AS (
  SELECT c.relname                         AS table_name,
         a.attname                         AS column_name,
         a.attnum                          AS position,
         format_type(a.atttypid, a.atttypmod) AS column_type,
         coalesce(el.typname, t.typname)   AS base_type,
         co.collname                       AS collation_name
    FROM pg_attribute a
    JOIN pg_class c      ON c.oid = a.attrelid
    JOIN pg_namespace n  ON n.oid = c.relnamespace
    JOIN pg_type t       ON t.oid = a.atttypid
    LEFT JOIN pg_type el ON el.oid = t.typelem AND t.typcategory = 'A'
    LEFT JOIN pg_collation co ON co.oid = a.attcollation
   WHERE n.nspname = 'public'
     AND c.relkind IN ('r', 'p', 'v', 'm')
     AND a.attnum > 0
     AND NOT a.attisdropped
),
not_a_uid(table_name, column_name) AS (VALUES
  ('chat_history', 'id'),
  ('users', 'id'),
  ('refresh_tokens', 'id'),
  ('refresh_tokens', 'user_id'),
  ('access_tokens', 'id'),
  ('access_tokens', 'user_id'),
  ('user_settings', 'id'),
  ('user_settings', 'user_id'),
  ('facts', 'sequence'),
  ('fact_history', 'sequence'),
  ('fact_rows', 'sequence')
),
uid_cols AS (
  SELECT * FROM cols
   WHERE column_name = 'uid'
      OR column_name LIKE '%\_uid'
      OR (table_name = 'user_settings'
          AND column_name IN ('default_collection_id', 'owned_collection_ids'))
),
problems AS (
  SELECT 'whole-number column that is not listed as a non-UID' AS problem,
         table_name, column_name, column_type, collation_name
    FROM cols
   WHERE base_type IN ('int2', 'int4', 'int8', 'numeric', 'oid')
     AND (table_name, column_name) NOT IN (SELECT table_name, column_name FROM not_a_uid)
  UNION ALL
  SELECT 'UID column that is not text', table_name, column_name, column_type, collation_name
    FROM uid_cols
   WHERE base_type <> 'text'
     AND base_type NOT IN ('int2', 'int4', 'int8', 'numeric', 'oid')
  UNION ALL
  SELECT 'UID column whose collation is not "C"', table_name, column_name, column_type, collation_name
    FROM uid_cols
   WHERE base_type = 'text' AND collation_name IS DISTINCT FROM 'C'
  UNION ALL
  SELECT 'fact_history differs from facts here', 'fact_history',
         coalesce(f.column_name, h.column_name),
         coalesce(h.column_type, '(missing)'), h.collation_name
    FROM (SELECT * FROM cols WHERE table_name = 'facts') f
    FULL JOIN (SELECT * FROM cols WHERE table_name = 'fact_history') h
      ON h.position = f.position
   WHERE f.column_name IS DISTINCT FROM h.column_name
      OR f.column_type IS DISTINCT FROM h.column_type
      OR f.collation_name IS DISTINCT FROM h.collation_name
  UNION ALL
  SELECT 'the name search index is missing or built on another expression',
         'facts', 'idx_facts_name_text_trgm', NULL, NULL
   WHERE NOT EXISTS (
     SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'facts'
        AND indexname = 'idx_facts_name_text_trgm'
        AND indexdef LIKE '%USING gin%'
        AND indexdef LIKE '%rel_type_uid = ''5523''::text%'
        AND indexdef LIKE '%gin_trgm_ops%')
  UNION ALL
  SELECT 'the index that pages facts in UID order is missing',
         'facts', 'idx_facts_fact_uid_order', NULL, NULL
   WHERE NOT EXISTS (
     SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'facts'
        AND indexname = 'idx_facts_fact_uid_order'
        AND indexdef LIKE '%length(fact_uid)%')
)
SELECT problem, table_name, column_name, column_type, collation_name
  FROM problems
 ORDER BY problem, table_name, column_name;
