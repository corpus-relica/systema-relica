-- 008: entity embeddings (#963)
--
-- One embedding per thing (a kind, an individual or a value), written by
-- Archivist's embeddings backfill (`embeddings:backfill`) from the text its
-- builder makes out of the thing's names and definition. NOUS computes the
-- vectors (#962); the model is OpenAI text-embedding-3-large asked for 1536
-- dimensions (#961), and each row keeps the model id and a hash of its text,
-- so a rerun re-embeds only what changed and a model switch re-embeds all.
-- Search reads it through the HNSW cosine index (#965).
--
-- Also drops `vector_store`: no code ever used it, and at 4096 dimensions it
-- can't be indexed (pgvector's HNSW and IVFFlat stop at 2000).
--
-- Needs pgvector 0.5.0 or later (HNSW); check with
--   SELECT default_version FROM pg_available_extensions WHERE name = 'vector';
-- Idempotent: a second run changes nothing.

BEGIN;

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.entity_embeddings (
    uid bigint PRIMARY KEY,
    embedding vector(1536) NOT NULL,
    source_text_hash text NOT NULL,
    model_id text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_entity_embeddings_hnsw ON public.entity_embeddings
  USING hnsw (embedding vector_cosine_ops);

DROP TABLE IF EXISTS public.vector_store;

COMMIT;
