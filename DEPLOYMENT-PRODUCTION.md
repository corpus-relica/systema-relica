# Systema Relica - Production Deployment Guide

## Overview
This guide covers deploying Systema Relica in production using the 1-container-per-service architecture for optimal performance, security, and scalability.

## Prerequisites
- Docker Engine 20.10+
- Docker Compose 2.0+
- 4GB+ RAM available for build process
- 6GB+ RAM recommended for runtime
- 20GB+ disk space for images and volumes

## Quick Start

### 1. Clone and Configure
```bash
git clone https://github.com/corpus-relica/systema-relica.git
cd systema-relica
cp .env.example .env
# Edit .env with your production values
```

### 2. Build Production Images
```bash
# Sequential build to prevent memory spikes
./scripts/docker-build-prod.sh

# Or use docker-compose (requires more memory)
docker-compose -f docker-compose.prod.yml build
```

### 3. Deploy Services
```bash
# Start all services
docker-compose -f docker-compose.prod.yml up -d

# Check status
docker-compose -f docker-compose.prod.yml ps
```

## Architecture

### Services Overview
The production deployment consists of 11 containers:

#### Backend Services (7)
- **Portal** (2204): API Gateway and WebSocket router
- **Archivist** (3000): Data persistence and knowledge graph operations
- **Clarity** (3001): Semantic model operations
- **Aperture** (3002): Environment and context management
- **Shutter** (3004): Authentication and authorization
- **Prism** (3005): System initialization and monitoring
- **NOUS** (3006): AI/ML inference and reasoning (Python)

#### Databases (2)
- **PostgreSQL** (5432): Primary data storage (knowledge graph and relational data)
- **Redis** (6379): Caching and session storage

#### Frontend (1)
- **Viewfinder** (5173): React-based user interface

### Container Communication
Services communicate via Docker container names:
```yaml
environment:
  - ARCHIVIST_HOST=archivist
  - CLARITY_HOST=clarity
  - APERTURE_HOST=aperture
  # ... etc
```

## Configuration

### Environment Variables
Copy `.env.example` to `.env` and configure:

```bash
# Database passwords (CHANGE THESE!)
POSTGRES_PASSWORD=your_secure_postgres_password
REDIS_PASSWORD=your_secure_redis_password

# JWT secret for authentication
JWT_SECRET=your_secure_jwt_secret_key

# Optional AI API keys: leave empty to go without (a placeholder counts as a key)
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
GROQ_API_KEY=
TYPESAFE_API_KEY=
```

The README's [AI keys](README.md#ai-keys-all-optional) section says what each key adds and what happens without it.

### Generate Secure Secrets
```bash
# Generate JWT secret
openssl rand -base64 32

# Generate secure passwords
openssl rand -base64 24
```

## Deployment Options

### Option 1: Sequential Build (Recommended)
```bash
# Memory-optimized build process
./scripts/docker-build-prod.sh
docker-compose -f docker-compose.prod.yml up -d
```

### Option 2: Docker Compose Build
```bash
# Requires more memory but faster
docker-compose -f docker-compose.prod.yml up --build -d
```

### Option 3: Pre-built Images
```bash
# If using container registry
docker-compose -f docker-compose.prod.yml up -d
```

## Health Checks

### Service Health
```bash
# Check all services
docker-compose -f docker-compose.prod.yml ps

# Check specific service logs
docker-compose -f docker-compose.prod.yml logs portal
docker-compose -f docker-compose.prod.yml logs archivist
```

### Application Health
```bash
# API Gateway health
curl http://localhost:2204/health

# Individual service health
curl http://localhost:3000/health  # Archivist
curl http://localhost:3001/health  # Clarity
curl http://localhost:3002/health  # Aperture
curl http://localhost:3004/health  # Shutter
curl http://localhost:3005/health  # Prism
curl http://localhost:3006/health  # NOUS
```

## Monitoring

### Resource Usage
```bash
# Monitor container resources
docker stats

# Check specific service resources
docker stats portal archivist clarity
```

### Logs
```bash
# All services
docker-compose -f docker-compose.prod.yml logs -f

# Specific service
docker-compose -f docker-compose.prod.yml logs -f portal

# Recent logs only
docker-compose -f docker-compose.prod.yml logs --tail=100 -f
```

## Scaling

### Individual Service Scaling
```bash
# Scale specific services
docker-compose -f docker-compose.prod.yml up --scale archivist=2 -d
docker-compose -f docker-compose.prod.yml up --scale clarity=3 -d
```

### Load Balancer Configuration
For production load balancing, configure your load balancer to:
- **Primary endpoint**: Portal service (port 2204)
- **Health checks**: Use `/health` endpoints
- **Session affinity**: Not required (stateless services)

## Security

### Network Security
- All services run in isolated `rlc-net` network
- Only necessary ports exposed to host
- Inter-service communication via container names

### Data Security
- Use environment variables for secrets
- Consider Docker secrets for sensitive data
- Regular security updates for base images

### SSL/TLS
Configure SSL termination at load balancer level:
```nginx
server {
    listen 443 ssl;
    server_name your-domain.com;
    
    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;
    
    location / {
        proxy_pass http://localhost:2204;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

## Backup and Recovery

### Database Backups
```bash
# PostgreSQL backup
docker-compose exec postgres pg_dump -U postgres postgres > backup.sql

# Redis backup
docker-compose exec redis redis-cli BGSAVE
```

### Volume Backups
```bash
# Backup named volumes
docker run --rm -v systema-relica_postgres_data:/data -v $(pwd):/backup alpine tar czf /backup/postgres_backup.tar.gz /data
```

## Troubleshooting

### Common Issues

#### Service Won't Start
```bash
# Check logs
docker-compose -f docker-compose.prod.yml logs service-name

# Check resource usage
docker stats

# Restart service
docker-compose -f docker-compose.prod.yml restart service-name
```

#### Out of Memory During Build
```bash
# Use sequential build script
./scripts/docker-build-prod.sh

# Or build services individually
docker build -f docker/services/portal.Dockerfile -t portal .
```

#### Database Connection Issues
```bash
# Check database is running
docker-compose -f docker-compose.prod.yml ps postgres redis

# Test connectivity
docker-compose -f docker-compose.prod.yml exec archivist ping postgres
```

### Performance Optimization

#### Resource Limits
Adjust resource limits in `docker-compose.prod.yml`:
```yaml
deploy:
  resources:
    limits:
      cpus: "1.0"
      memory: 1G
    reservations:
      cpus: "0.5"
      memory: 512M
```

#### Database Tuning
- **PostgreSQL**: Adjust `shared_buffers`, `work_mem`
- **Redis**: Set `maxmemory` and `maxmemory-policy`

## Updates and Maintenance

### Rolling Updates
```bash
# Update individual services
docker-compose -f docker-compose.prod.yml build service-name
docker-compose -f docker-compose.prod.yml up -d service-name

# Update all services
./scripts/docker-build-prod.sh
docker-compose -f docker-compose.prod.yml up -d
```

### Maintenance Mode
```bash
# Graceful shutdown
docker-compose -f docker-compose.prod.yml down

# Maintenance with data preservation
docker-compose -f docker-compose.prod.yml down --remove-orphans
# Perform maintenance
docker-compose -f docker-compose.prod.yml up -d
```

## Support

### Health Dashboard
Access the system health dashboard at:
- **Main Application**: http://localhost:5173
- **API Gateway**: http://localhost:2204

### Getting Help
- **Documentation**: Check `docs/` directory
- **Issues**: Report at GitHub repository
- **Logs**: Always include relevant logs when reporting issues

---

*This deployment guide covers the production-ready 1-container-per-service architecture optimized for security, performance, and scalability.*