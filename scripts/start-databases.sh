#!/bin/bash

# =============================================================================
# START DATABASES FOR LOCAL DEVELOPMENT
# =============================================================================
# Starts only the database services (PostgreSQL, Redis) in containers
# while keeping all application services available to run locally via CLI.

echo "🗄️  Starting database services in Docker..."
echo ""

# Start only the database services
# Try docker compose v2 first, fall back to docker-compose v1
if command -v docker &> /dev/null && docker compose version &> /dev/null; then
  docker compose up -d postgres redis
elif command -v docker-compose &> /dev/null; then
  docker-compose up -d postgres redis
else
  echo "❌ Neither 'docker compose' nor 'docker-compose' command found"
  echo "   Please install Docker Compose"
  exit 1
fi

echo ""
echo "⏳ Waiting for databases to be ready..."

# Wait for PostgreSQL
echo "🐘 Waiting for PostgreSQL..."
POSTGRES_ATTEMPTS=0
MAX_ATTEMPTS=30
until docker exec postgres pg_isready -U postgres > /dev/null 2>&1; do
  if [ $POSTGRES_ATTEMPTS -eq $MAX_ATTEMPTS ]; then
    echo "❌ PostgreSQL failed to start after $MAX_ATTEMPTS attempts"
    echo "   Check: docker logs postgres"
    exit 1
  fi
  echo "   PostgreSQL is starting up... (attempt $((POSTGRES_ATTEMPTS+1))/$MAX_ATTEMPTS)"
  sleep 2
  ((POSTGRES_ATTEMPTS++))
done
echo "✅ PostgreSQL is ready"

# Wait for Redis
echo "🔴 Waiting for Redis..."
REDIS_ATTEMPTS=0
until docker exec redis redis-cli ping > /dev/null 2>&1; do
  if [ $REDIS_ATTEMPTS -eq $MAX_ATTEMPTS ]; then
    echo "❌ Redis failed to start after $MAX_ATTEMPTS attempts"
    echo "   Check: docker logs redis"
    exit 1
  fi
  echo "   Redis is starting up... (attempt $((REDIS_ATTEMPTS+1))/$MAX_ATTEMPTS)"
  sleep 2
  ((REDIS_ATTEMPTS++))
done
echo "✅ Redis is ready"

echo ""
echo "🎉 All databases are ready for local development!"
echo ""
echo "Database endpoints:"
echo "  📊 PostgreSQL: localhost:5432"
echo "  🔴 Redis: localhost:6379"
echo ""
echo "Now you can start individual services with:"
echo "  ./scripts/start-archivist.sh"
echo "  ./scripts/start-clarity2.sh"
echo "  ./scripts/start-aperture.sh"
echo "  etc..."
