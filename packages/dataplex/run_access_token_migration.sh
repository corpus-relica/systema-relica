#!/bin/bash

# API Token Migration Script
# Run this script to add the access_tokens table to your existing development database

set -e  # Exit on any error

# Default database connection parameters (override with environment variables)
DB_HOST=${POSTGRES_HOST:-localhost}
DB_PORT=${POSTGRES_PORT:-5432}
DB_NAME=${POSTGRES_DB:-postgres}
DB_USER=${POSTGRES_USER:-postgres}

echo "🚀 Running API Token Migration for RLC-78"
echo "   Database: $DB_NAME"
echo "   Host: $DB_HOST:$DB_PORT"
echo "   User: $DB_USER"
echo ""

# Check if psql is available
if ! command -v psql &> /dev/null; then
    echo "❌ Error: psql command not found. Please install PostgreSQL client tools."
    exit 1
fi

# Prompt for password if not set in environment
if [ -z "$PGPASSWORD" ]; then
    echo "💡 Tip: Set PGPASSWORD environment variable to avoid password prompt"
    echo "   Example: export PGPASSWORD=your_password"
    echo ""
fi

# Run the migration
echo "📋 Executing migration: 001_add_access_tokens_table.sql"
if psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -f "migrations/001_add_access_tokens_table.sql"; then
    echo ""
    echo "✅ Migration completed successfully!"
    echo ""
    echo "📊 Verifying table creation..."
    
    # Verify the table was created
    TABLE_EXISTS=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_schema='public' AND table_name='access_tokens');")
    
    if [ "$TABLE_EXISTS" = "t" ]; then
        echo "✅ Table 'access_tokens' verified in database"
        
        # Show table structure
        echo ""
        echo "📋 Table structure:"
        psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -c "\d access_tokens"
        
        echo ""
        echo "🎉 API Token management is now ready!"
        echo "   You can now create API tokens through the Knowledge Integrator Settings page."
    else
        echo "❌ Error: Table verification failed"
        exit 1
    fi
else
    echo ""
    echo "❌ Migration failed!"
    echo "   Check the error messages above for details."
    exit 1
fi