-- E2E TEMPLATE ONLY (#29). Not a migration: never run this on dev, stage or
-- prod. Those move to text UIDs by being reinstalled from the seeds (#12).
--
-- The E2E template is a dump of the dev database, and dev holds bigint UIDs
-- until that reinstall, while db/init.sql and the code hold text. template.ts
-- runs this on the build database, after the restore, when it finds
-- facts.fact_uid is not text, so the clones have the schema db/init.sql
-- gives a fresh install. `fact-history-schema.e2e.spec.ts` compares the two
-- and fails on any difference, so a change to a UID column or to an index on
-- facts in db/init.sql is made here too.
--
-- Delete this file, and the step in template.ts, once dev is a text install.

BEGIN;

-- The view names both tables' columns, and the name search index compares
-- rel_type_uid with a literal: both are made again below.
DROP VIEW IF EXISTS public.fact_rows;
DROP INDEX IF EXISTS public.idx_facts_name_text_trgm;

ALTER TABLE public.facts
  ALTER COLUMN fact_uid TYPE text COLLATE "C" USING fact_uid::text,
  ALTER COLUMN language_uid TYPE text COLLATE "C" USING language_uid::text,
  ALTER COLUMN lh_context_uid TYPE text COLLATE "C" USING lh_context_uid::text,
  ALTER COLUMN lh_object_uid TYPE text COLLATE "C" USING lh_object_uid::text,
  ALTER COLUMN lh_role_uid TYPE text COLLATE "C" USING lh_role_uid::text,
  ALTER COLUMN rel_type_uid TYPE text COLLATE "C" USING rel_type_uid::text,
  ALTER COLUMN rh_object_uid TYPE text COLLATE "C" USING rh_object_uid::text,
  ALTER COLUMN rh_role_uid TYPE text COLLATE "C" USING rh_role_uid::text,
  ALTER COLUMN uom_uid TYPE text COLLATE "C" USING uom_uid::text,
  ALTER COLUMN successor_uid TYPE text COLLATE "C" USING successor_uid::text,
  ALTER COLUMN collection_uid TYPE text COLLATE "C" USING collection_uid::text,
  ALTER COLUMN validity_context_uid TYPE text COLLATE "C" USING validity_context_uid::text,
  ALTER COLUMN creator_uid TYPE text COLLATE "C" USING creator_uid::text,
  ALTER COLUMN author_uid TYPE text COLLATE "C" USING author_uid::text;

ALTER TABLE public.fact_history
  ALTER COLUMN fact_uid TYPE text COLLATE "C" USING fact_uid::text,
  ALTER COLUMN language_uid TYPE text COLLATE "C" USING language_uid::text,
  ALTER COLUMN lh_context_uid TYPE text COLLATE "C" USING lh_context_uid::text,
  ALTER COLUMN lh_object_uid TYPE text COLLATE "C" USING lh_object_uid::text,
  ALTER COLUMN lh_role_uid TYPE text COLLATE "C" USING lh_role_uid::text,
  ALTER COLUMN rel_type_uid TYPE text COLLATE "C" USING rel_type_uid::text,
  ALTER COLUMN rh_object_uid TYPE text COLLATE "C" USING rh_object_uid::text,
  ALTER COLUMN rh_role_uid TYPE text COLLATE "C" USING rh_role_uid::text,
  ALTER COLUMN uom_uid TYPE text COLLATE "C" USING uom_uid::text,
  ALTER COLUMN successor_uid TYPE text COLLATE "C" USING successor_uid::text,
  ALTER COLUMN collection_uid TYPE text COLLATE "C" USING collection_uid::text,
  ALTER COLUMN validity_context_uid TYPE text COLLATE "C" USING validity_context_uid::text,
  ALTER COLUMN creator_uid TYPE text COLLATE "C" USING creator_uid::text,
  ALTER COLUMN author_uid TYPE text COLLATE "C" USING author_uid::text;

ALTER TABLE public.entities
  ALTER COLUMN uid TYPE text COLLATE "C" USING uid::text,
  ALTER COLUMN type_uid TYPE text COLLATE "C" USING type_uid::text;
ALTER TABLE public.entity_embeddings
  ALTER COLUMN uid TYPE text COLLATE "C" USING uid::text;
ALTER TABLE public.modelling_session
  ALTER COLUMN uid TYPE text COLLATE "C" USING uid::text;

-- Shutter's columns. owned_collection_ids is made by Shutter's entity, so a
-- database Shutter never started on may lack it.
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS owned_collection_ids integer[] NOT NULL DEFAULT '{}';
ALTER TABLE public.user_settings
  ALTER COLUMN owned_collection_ids DROP DEFAULT;
ALTER TABLE public.user_settings
  ALTER COLUMN default_collection_id TYPE text COLLATE "C" USING default_collection_id::text,
  ALTER COLUMN person_uid TYPE text COLLATE "C" USING person_uid::text,
  ALTER COLUMN owned_collection_ids TYPE text[] COLLATE "C" USING owned_collection_ids::text[];
ALTER TABLE public.user_settings
  ALTER COLUMN owned_collection_ids SET DEFAULT '{}';

-- As in db/init.sql, word for word.
CREATE VIEW public.fact_rows AS
  SELECT f.*, false AS ended FROM public.facts f
  UNION ALL
  SELECT h.*, true AS ended FROM public.fact_history h;

CREATE INDEX IF NOT EXISTS idx_facts_name_text_trgm ON public.facts
  USING gin (
    (CASE WHEN rel_type_uid = '5523' AND rel_type_name = 'is symbolised by'
          THEN rh_object_name ELSE lh_object_name END)
    gin_trgm_ops
  );

CREATE INDEX IF NOT EXISTS idx_facts_fact_uid_order ON public.facts
  ((length(fact_uid)), fact_uid COLLATE "C");

COMMIT;

ANALYZE;
