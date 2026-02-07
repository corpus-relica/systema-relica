# Database Migrations

This directory contains SQL migration scripts for the Systema Relica database.

## Migration 001: API Access Tokens

**File:** `001_add_access_tokens_table.sql`  
**Issue:** RLC-78 - Implement Frontend API Token Management Interface  
**Date:** 2025-01-28

### What it does:
- Creates the `access_tokens` table for API token management
- Adds necessary indexes for performance
- Sets up proper foreign key relationships with the `users` table
- Configures permissions

### Table Schema:
```sql
CREATE TABLE public.access_tokens (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash varchar(255) NOT NULL UNIQUE,
    name varchar(255) NOT NULL,
    created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_active boolean NOT NULL DEFAULT true
);
```

## How to Apply Migrations

### Option 1: Using the migration script (Recommended)
```bash
cd packages/dataplex
./run_access_token_migration.sh
```

### Option 2: Manual execution
```bash
psql -h localhost -p 5432 -U postgres -d postgres -f migrations/001_add_access_tokens_table.sql
```

### Option 3: Using environment variables
```bash
export POSTGRES_HOST=localhost
export POSTGRES_PORT=5432
export POSTGRES_DB=your_database
export POSTGRES_USER=your_user
export PGPASSWORD=your_password

./run_access_token_migration.sh
```

## Checking Migration Status

To verify if migrations have been applied:
```bash
cd packages/dataplex
./check_access_token_migration.sh
```

## Notes

- The migration script is idempotent - it can be run multiple times safely
- It will skip creation if the table already exists
- All scripts use environment variables for database connection parameters
- Default values match the typical development setup (localhost:5432, postgres/postgres)