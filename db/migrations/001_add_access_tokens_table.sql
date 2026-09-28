-- Migration: Add access_tokens table for API token management
-- Date: 2025-01-28
-- Issue: RLC-78 - Implement Frontend API Token Management Interface

-- Check if the table already exists to prevent errors on re-run
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM information_schema.tables 
                   WHERE table_schema = 'public' 
                   AND table_name = 'access_tokens') THEN
        
        -- Create the access_tokens table
        CREATE TABLE public.access_tokens (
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

        -- Add indexes for faster token lookups
        CREATE INDEX idx_access_tokens_token_hash ON public.access_tokens(token_hash);
        CREATE INDEX idx_access_tokens_user_id ON public.access_tokens(user_id);

        -- Set permissions
        ALTER TABLE public.access_tokens OWNER TO postgres;
        GRANT ALL ON TABLE public.access_tokens TO postgres;

        -- Grant sequence permissions
        GRANT USAGE, SELECT ON SEQUENCE public.access_tokens_id_seq TO postgres;

        RAISE NOTICE 'Successfully created access_tokens table with indexes and permissions';
    ELSE
        RAISE NOTICE 'Table access_tokens already exists, skipping creation';
    END IF;
END $$;