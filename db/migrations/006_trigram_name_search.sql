-- 006: trigram name search (#959)
--
-- Installs pg_trgm and indexes the name each fact row gives its left-hand
-- thing, for search:hybrid's ranked, typo-tolerant name search. The indexed
-- expression is Archivist's `nameTextOf` (packages/archivist/src/graph/
-- queries.pg.ts): a name fact carries the name in lh_object_name, except the
-- library's symbols, stored "megaohm is symbolised by Mohm" (5523) with the
-- symbol in rh_object_name. The planner uses the index only for that exact
-- expression, so change both together.
--
-- pg_trgm is a trusted extension that ships with Postgres (contrib); the
-- database owner can create it. Idempotent: a second run changes nothing.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_facts_name_text_trgm ON public.facts
  USING gin (
    (CASE WHEN rel_type_uid = 5523 AND rel_type_name = 'is symbolised by'
          THEN rh_object_name ELSE lh_object_name END)
    gin_trgm_ops
  );

COMMIT;
