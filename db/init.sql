-- =============================================================================
-- Systema Relica - PostgreSQL Schema Initialization
-- =============================================================================
-- This script is executed automatically by Docker's postgres entrypoint on
-- first start (when the data volume is empty). It is idempotent - safe to
-- re-run on an existing database.
--
-- Table ownership:
--   Shutter:   users, refresh_tokens, access_tokens, user_settings
--   Aperture:  environments
--   Clarity:   modelling_session
--   NOUS:      chat_history
--   Archivist: entity_embeddings
--   Prism:     facts, fact_history (and the view fact_rows), entities, setup_state
--
-- UIDs are text (#29): digits ("730000") or `#` and a number ("#34E-1").
-- Every UID column is `text COLLATE "C"`, so two UID columns always compare,
-- and UIDs sort by character whatever the database's locale (the default
-- en_US.utf8 skips over `#`). "Lowest UID first" is `length(col), col`
-- (`uidOrderSql` in @relica/types), never the column alone: as text,
-- '1000000000' sorts before '730000'. docs/dev/text-uid-schema.check.sql
-- prints no rows when the schema is right.
-- =============================================================================

-- Enable pgvector extension (installed in Dockerfile)
CREATE EXTENSION IF NOT EXISTS vector;

-- Trigram matching for ranked name search (#959, migration 006)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- =============================================================================
-- NOUS: Chat History
-- =============================================================================

CREATE SEQUENCE IF NOT EXISTS public.chat_history_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 2147483647
	START 1
	CACHE 1
	NO CYCLE;

ALTER SEQUENCE public.chat_history_id_seq OWNER TO postgres;
GRANT ALL ON SEQUENCE public.chat_history_id_seq TO postgres;

CREATE TABLE IF NOT EXISTS public.chat_history (
	id serial4 NOT NULL,
	"role" varchar(10) NULL,
	"content" text NULL,
	"time" timestamp NULL DEFAULT CURRENT_TIMESTAMP,
	search_vector tsvector NULL,
	CONSTRAINT chat_history_pkey PRIMARY KEY (id),
	CONSTRAINT chat_history_role_check CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying, 'system'::character varying])::text[])))
);
CREATE INDEX IF NOT EXISTS chat_history_vector_idx ON public.chat_history USING gin (search_vector);

ALTER TABLE public.chat_history OWNER TO postgres;
GRANT ALL ON TABLE public.chat_history TO postgres;

-- =============================================================================
-- Aperture: Environments
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.environments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(255) NOT NULL,
    user_id varchar(255) NOT NULL,
    selected_entity_id varchar(255),
    selected_fact_id varchar(255),
    facts jsonb DEFAULT '[]',
    created_at timestamp DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_environments_user_id ON public.environments(user_id);

ALTER TABLE public.environments OWNER TO postgres;
GRANT ALL ON TABLE public.environments TO postgres;

-- =============================================================================
-- Clarity: Modelling Session
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.modelling_session (
    uid text COLLATE "C" PRIMARY KEY,
    state jsonb NOT NULL
);

ALTER TABLE public.modelling_session OWNER TO postgres;
GRANT ALL ON TABLE public.modelling_session TO postgres;

-- =============================================================================
-- Archivist: Entity Embeddings (#963, migration 008)
-- =============================================================================
-- One embedding per thing, written by Archivist's embeddings backfill; the
-- model id and a hash of the embedded text are kept per row. HNSW needs
-- pgvector 0.5.0 or later.

CREATE TABLE IF NOT EXISTS public.entity_embeddings (
    uid text COLLATE "C" PRIMARY KEY,
    embedding vector(1536) NOT NULL,
    source_text_hash text NOT NULL,
    model_id text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_entity_embeddings_hnsw ON public.entity_embeddings
  USING hnsw (embedding vector_cosine_ops);

ALTER TABLE public.entity_embeddings OWNER TO postgres;
GRANT ALL ON TABLE public.entity_embeddings TO postgres;

-- =============================================================================
-- Schema Permissions
-- =============================================================================

GRANT ALL ON SCHEMA public TO postgres;

-- =============================================================================
-- Shutter: Users & Authentication
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.users (
    id serial PRIMARY KEY,
    username varchar(50) UNIQUE NOT NULL,
    email varchar(255) UNIQUE NOT NULL,
    password_hash varchar(255) NOT NULL,
    first_name varchar(255) NOT NULL,
    last_name varchar(255) NOT NULL,
    created_at timestamp DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp DEFAULT CURRENT_TIMESTAMP,
    last_login timestamp,
    is_active boolean DEFAULT true,
    is_admin boolean DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);
CREATE INDEX IF NOT EXISTS idx_users_username ON public.users(username);

CREATE TABLE IF NOT EXISTS public.refresh_tokens (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash varchar(255) UNIQUE NOT NULL,
    expires_at timestamp NOT NULL,
    created_at timestamp DEFAULT CURRENT_TIMESTAMP,
    revoked_at timestamp,
    replaced_by_token_hash varchar(255)
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_token_hash ON public.refresh_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON public.refresh_tokens(user_id);

CREATE TABLE IF NOT EXISTS public.access_tokens (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash varchar(255) NOT NULL UNIQUE,
    name varchar(255) NOT NULL,
    created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_active boolean NOT NULL DEFAULT true,
    CONSTRAINT fk_access_tokens_user
        FOREIGN KEY(user_id)
        REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_access_tokens_token_hash ON public.access_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_access_tokens_user_id ON public.access_tokens(user_id);

CREATE TABLE IF NOT EXISTS public.user_settings (
    id serial PRIMARY KEY,
    user_id integer UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- UIDs (#29); Shutter's entity declares the same three columns
    default_collection_id text COLLATE "C",
    person_uid text COLLATE "C",
    owned_collection_ids text[] COLLATE "C" NOT NULL DEFAULT '{}',
    active_environment_id uuid NOT NULL,
    created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_user_settings_user
        FOREIGN KEY(user_id)
        REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_user_settings_user_id ON public.user_settings(user_id);

ALTER TABLE public.users OWNER TO postgres;
GRANT ALL ON TABLE public.users TO postgres;
ALTER TABLE public.refresh_tokens OWNER TO postgres;
GRANT ALL ON TABLE public.refresh_tokens TO postgres;
ALTER TABLE public.access_tokens OWNER TO postgres;
GRANT ALL ON TABLE public.access_tokens TO postgres;
ALTER TABLE public.user_settings OWNER TO postgres;
GRANT ALL ON TABLE public.user_settings TO postgres;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO postgres;

-- =============================================================================
-- Prism: Facts and Entities (Knowledge Graph)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.entities (
    uid TEXT COLLATE "C" PRIMARY KEY,
    name VARCHAR(500) NOT NULL,
    type_uid TEXT COLLATE "C",
    type_name VARCHAR(500),
    definition TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.facts (
    fact_uid TEXT COLLATE "C" PRIMARY KEY,
    sequence INTEGER,
    language_uid TEXT COLLATE "C",
    language VARCHAR(100),
    lh_context_uid TEXT COLLATE "C",
    lh_context_name VARCHAR(500),
    lh_object_uid TEXT COLLATE "C" NOT NULL,
    lh_cardinalities VARCHAR(50),
    lh_object_name VARCHAR(500),
    lh_role_uid TEXT COLLATE "C",
    lh_role_name VARCHAR(500),
    rel_type_uid TEXT COLLATE "C" NOT NULL,
    rel_type_name VARCHAR(500),
    rh_object_uid TEXT COLLATE "C" NOT NULL,
    rh_cardinalities VARCHAR(50),
    rh_object_name VARCHAR(500),
    rh_role_uid TEXT COLLATE "C",
    rh_role_name VARCHAR(500),
    partial_definition TEXT,
    full_definition TEXT,
    uom_uid TEXT COLLATE "C",
    uom_name VARCHAR(100),
    remarks TEXT,
    approval_status VARCHAR(50),
    successor_uid TEXT COLLATE "C",
    -- Gellish columns 9 and 10, timestamptz since migration 036 (#1453)
    effective_from TIMESTAMPTZ,
    latest_update TIMESTAMPTZ,
    author VARCHAR(255),
    reference VARCHAR(500),
    collection_uid TEXT COLLATE "C",
    collection_name VARCHAR(500),
    validity_context_uid TEXT COLLATE "C",
    validity_context_name VARCHAR(500),
    intention VARCHAR(500),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    -- Migration 039 (#1453): Gellish column 24 (reason), 13 (UID of creator
    -- of fact) and 6 (UID of author of latest change, the UID half of author)
    reason TEXT,
    creator_uid TEXT COLLATE "C",
    author_uid TEXT COLLATE "C"
);

CREATE INDEX IF NOT EXISTS idx_facts_lh_uid ON public.facts(lh_object_uid);
CREATE INDEX IF NOT EXISTS idx_facts_rh_uid ON public.facts(rh_object_uid);
CREATE INDEX IF NOT EXISTS idx_facts_rel_type ON public.facts(rel_type_uid);
CREATE INDEX IF NOT EXISTS idx_facts_collection ON public.facts(collection_uid);
CREATE INDEX IF NOT EXISTS idx_facts_language ON public.facts(language_uid);
CREATE INDEX IF NOT EXISTS idx_facts_approval ON public.facts(approval_status);

CREATE INDEX IF NOT EXISTS idx_entities_type ON public.entities(type_uid);
CREATE INDEX IF NOT EXISTS idx_entities_name ON public.entities(name);

CREATE INDEX IF NOT EXISTS idx_facts_lh_rel_rh ON public.facts(lh_object_uid, rel_type_uid, rh_object_uid);
CREATE INDEX IF NOT EXISTS idx_facts_collection_rel ON public.facts(collection_uid, rel_type_uid);
-- The name a row gives its left-hand thing; a library symbol (5523) is on the
-- right. Must match Archivist's nameTextOf exactly (#959, migration 006),
-- the text literal '5523' included (#29): Postgres uses this index only for
-- that exact expression.
CREATE INDEX IF NOT EXISTS idx_facts_name_text_trgm ON public.facts
  USING gin (
    (CASE WHEN rel_type_uid = '5523' AND rel_type_name = 'is symbolised by'
          THEN rh_object_name ELSE lh_object_name END)
    gin_trgm_ops
  );
-- Facts in UID order (shorter first, then by character: `uidOrderSql` in
-- @relica/types), so paging by fact UID reads the index instead of sorting
-- the table (#27, #29).
CREATE INDEX IF NOT EXISTS idx_facts_fact_uid_order ON public.facts
  ((length(fact_uid)), fact_uid COLLATE "C");

-- Facts that stopped being true (#860, migration 039): the same columns as
-- facts. A later column change is made on both tables in the same migration,
-- and fact_rows is dropped and created again.
CREATE TABLE IF NOT EXISTS public.fact_history (LIKE public.facts INCLUDING DEFAULTS);

CREATE INDEX IF NOT EXISTS idx_fact_history_lh_uid ON public.fact_history(lh_object_uid);
CREATE INDEX IF NOT EXISTS idx_fact_history_rh_uid ON public.fact_history(rh_object_uid);
CREATE INDEX IF NOT EXISTS idx_fact_history_collection ON public.fact_history(collection_uid);
CREATE INDEX IF NOT EXISTS idx_fact_history_fact_uid ON public.fact_history(fact_uid);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_history_successor ON public.fact_history(successor_uid)
  WHERE successor_uid IS NOT NULL;

-- Both tables, with `ended` (false for facts, true for fact_history)
DROP VIEW IF EXISTS public.fact_rows;
CREATE VIEW public.fact_rows AS
  SELECT f.*, false AS ended FROM public.facts f
  UNION ALL
  SELECT h.*, true AS ended FROM public.fact_history h;

-- How far the current setup got (#1382): one row, written when setup starts
-- loading the library and completed when setup's admin exists. Data with no
-- row means a setup from before the record, which counts as finished. Prism
-- also creates this table at boot, so existing databases need no migration.
CREATE TABLE IF NOT EXISTS public.setup_state (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

ALTER TABLE public.entities OWNER TO postgres;
GRANT ALL ON TABLE public.entities TO postgres;
ALTER TABLE public.facts OWNER TO postgres;
GRANT ALL ON TABLE public.facts TO postgres;
ALTER TABLE public.fact_history OWNER TO postgres;
GRANT ALL ON TABLE public.fact_history TO postgres;
ALTER VIEW public.fact_rows OWNER TO postgres;
GRANT ALL ON TABLE public.fact_rows TO postgres;
ALTER TABLE public.setup_state OWNER TO postgres;
GRANT ALL ON TABLE public.setup_state TO postgres;

-- UID allocation sequences (#926) — the single allocation authority for
-- entity UIDs (1B range) and fact UIDs (2B range). All writers (Archivist
-- UIDService, E2E suites, tools) allocate via nextval; bulk seed loaders bump
-- them afterward via setval (Prism Step-0 calibrate). A sequence counts in
-- bigint; a UID is text, so a writer takes `nextval(...)::text` (#29).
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
