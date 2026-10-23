# Production Deployment Guide

> **Out of date.** This guide describes a `docker-compose.prod.yml` that no
> longer exists. Stage and prod are deployed by CI as a release artifact
> (`.github/workflows/deploy-*.yml`, `scripts/ci/build-release.sh`,
> `scripts/deploy-cd-artifact.sh`). For a long-lived local instance beside
> the dev stack, see [`docs/dev/appliance.md`](docs/dev/appliance.md) (#1409).

This guide covers deploying Systema Relica in a production environment using Docker Compose.

## Prerequisites

- Docker Engine 20.10+
- Docker Compose 2.0+
- At least 8GB RAM available for containers
- Ports 2204, 3000-3006, 5173, 5432, 6379 available
- Seed files present in project root (`seed_csv/` and `seed_xls/` directories)

## Quick Start

1. **Clone the repository**
   ```bash
   git clone https://github.com/corpus-relica/systema-relica.git
   cd systema-relica
   ```

2. **Create environment file**
   ```bash
   cp .env.example .env
   ```

3. **Configure environment variables**
   Edit `.env` and set secure passwords:
   - `POSTGRES_PASSWORD`: PostgreSQL database password
   - `REDIS_PASSWORD`: Redis cache password
   - `JWT_SECRET`: JWT signing secret (generate with `openssl rand -base64 32`)
   - Optional: AI API keys if using AI features

4. **Build and start services**
   ```bash
   docker-compose -f docker-compose.prod.yml up -d
   ```

5. **Verify deployment**
   - Portal API: http://localhost:2204/health
   - Frontend: http://localhost:5173

6. **Complete initial setup**
   - Access frontend and complete user registration
   - Run database seeding process (seed files are automatically available)
   - System will import base knowledge from `seed_xls/` and `seed_csv/` directories

## Architecture

The production deployment consists of 3 main containers:

- **Backend**: PM2-managed unified backend running all 7 microservices
  - Portal (2204): API Gateway
  - Archivist (3000): Data persistence
  - Clarity (3001): Semantic modeling
  - Aperture (3002): Environment management
  - Shutter (3004): Authentication
  - Prism (3005): System initialization
  - NOUS (3006): AI/ML processing

- **Frontend**: Vite-built React application served by Node.js

- **Databases**: PostgreSQL and Redis with persistent volumes

## Security Considerations

- All sensitive values use environment variables
- Databases are password-protected
- Services communicate within Docker network
- No development tools or source code in production images

## Troubleshooting

### Services not starting
```bash
# Check logs
docker-compose -f docker-compose.prod.yml logs -f backend

# Verify environment variables
docker-compose -f docker-compose.prod.yml config
```

### Database connection issues
- Ensure database containers are healthy before backend starts
- Check password environment variables are set correctly

### Frontend not accessible
- Verify port 5173 is not already in use
- Check frontend container logs for build errors

## Updating

To update to a new version:

```bash
# Pull latest changes
git pull

# Rebuild and restart
docker-compose -f docker-compose.prod.yml down
docker-compose -f docker-compose.prod.yml build --no-cache
docker-compose -f docker-compose.prod.yml up -d
```

## Backup

Important data to backup:
- PostgreSQL: `postgres_data` volume
- Redis: `redis_data` volume (if persistence needed)

## Support

For issues and questions:
- GitHub Issues: https://github.com/corpus-relica/systema-relica/issues
- Documentation: https://github.com/corpus-relica/systema-relica/wiki