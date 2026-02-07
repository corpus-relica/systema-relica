#!/bin/bash

# Check if API Token migration has been applied
# Run this script to verify if the access_tokens table exists

set -e  # Exit on any error

# Default database connection parameters (override with environment variables)
DB_HOST=${POSTGRES_HOST:-localhost}
DB_PORT=${POSTGRES_PORT:-5432}
DB_NAME=${POSTGRES_DB:-postgres}
DB_USER=${POSTGRES_USER:-postgres}

echo "🔍 Checking API Token Migration Status"
echo "   Database: $DB_NAME"
echo "   Host: $DB_HOST:$DB_PORT"
echo "   User: $DB_USER"
echo ""

# Check if psql is available
if ! command -v psql &> /dev/null; then
    echo "❌ Error: psql command not found. Please install PostgreSQL client tools."
    exit 1
fi

# Check if table exists
TABLE_EXISTS=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_schema='public' AND table_name='access_tokens');" 2>/dev/null || echo "f")

if [ "$TABLE_EXISTS" = "t" ]; then
    echo "✅ Migration Status: APPLIED"
    echo "   The 'access_tokens' table exists in the database"
    
    # Show current token count
    TOKEN_COUNT=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT COUNT(*) FROM access_tokens;" 2>/dev/null || echo "0")
    echo "   Current API tokens: $TOKEN_COUNT"
    
    echo ""
    echo "📋 Table structure:"
    psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -c "\d access_tokens" 2>/dev/null || echo "   Could not retrieve table structure"
    
    echo ""
    echo "🎉 API Token management is ready to use!"
else
    echo "❌ Migration Status: NOT APPLIED"
    echo "   The 'access_tokens' table does not exist in the database"
    echo ""
    echo "💡 To apply the migration, run:"
    echo "   ./run_access_token_migration.sh"
fi