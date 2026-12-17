# ADR-003: Revert to 1-Container-Per-Service Architecture for Production Deployment

## Status
Accepted

## Context
Following the successful implementation of PM2 unified backend architecture (documented in ADR-002), we've reconsidered the trade-offs between development convenience and production best practices. While the PM2 approach effectively solved our development resource constraints (reducing memory usage from 8GB+ to ~2GB), it introduced concerns for production deployment.

## Decision
We will implement a **dual-track approach**:
- **Development**: Continue using PM2 unified backend or local CLI/tmux scripts
- **Production**: Revert to 1-container-per-service architecture with memory optimizations

## Rationale

### Problems with PM2 Unified Backend in Production
1. **Reduced Service Isolation**: All services share memory space and file system
2. **Security Boundaries**: Services run in the same container with shared resources
3. **Deployment Granularity**: Cannot deploy/scale individual services independently
4. **Fault Isolation**: Process failures could impact other services
5. **Monitoring Complexity**: Harder to isolate performance issues to specific services

### Production Environment Differences
- **Resource Availability**: Production environments typically have more resources than development machines
- **Scaling Requirements**: Need to scale individual services based on load
- **Fault Tolerance**: Service isolation critical for production reliability
- **Monitoring**: Service-level metrics and health checks essential

## Implementation

### Architecture Overview
Return to 1-container-per-service architecture with **11 total containers**:
- **7 Backend Services**: Portal, Archivist, Clarity, Aperture, Shutter, Prism, NOUS
- **3 Databases**: PostgreSQL, Neo4j, Redis
- **1 Frontend**: Knowledge Integrator

### Memory Optimization Strategy
To avoid the original 8GB+ memory issue, we implement three key optimizations:

#### 1. Shared Base Images
All Node.js services extend a common base image (`docker/base/node.Dockerfile`):
```dockerfile
FROM node:22-alpine AS base
RUN apk add --no-cache dumb-init
WORKDIR /usr/src/app
```

#### 2. Sequential Build Process
Prevent memory spikes from parallel builds (`scripts/docker-build-prod.sh`):
```bash
export DOCKER_BUILDKIT=1
docker build -f docker/base/node.Dockerfile -t base .
docker-compose build --no-parallel portal
docker-compose build --no-parallel archivist
# ... sequential builds
```

#### 3. Multi-stage Production Builds
Each service Dockerfile uses optimized multi-stage builds:
- Build stage: Install dependencies and compile TypeScript
- Production stage: Copy only built artifacts and production dependencies

### Service Discovery
Services communicate via Docker container names:
- `ARCHIVIST_HOST=archivist` (not `localhost`)
- `CLARITY_HOST=clarity` (not `localhost`)
- Database hosts remain as container names

### Production Configuration
- **docker-compose.prod.yml**: Production-optimized container orchestration
- **Named volumes**: Persistent data storage without bind mounts
- **Resource limits**: Proper CPU and memory constraints
- **Health checks**: All services have health monitoring
- **Environment variables**: Secure configuration management

## Consequences

### Positive
✅ **Service Isolation**: Each service runs in its own container
✅ **Independent Scaling**: Scale services based on individual load patterns
✅ **Fault Isolation**: Service failures don't cascade to other services
✅ **Security**: Proper container boundaries and resource isolation
✅ **Monitoring**: Service-level metrics and health checks
✅ **Deployment Flexibility**: Deploy individual services independently
✅ **Memory Optimized**: Shared base images and sequential builds prevent memory spikes

### Negative
❌ **Development Complexity**: Maintaining both PM2 and container configurations
❌ **Build Time**: Longer build times due to individual container builds
❌ **Resource Overhead**: Container overhead vs. process overhead

### Neutral
🔄 **Development Impact**: Minimal - developers can continue using PM2 or local scripts
🔄 **CI/CD**: Requires separate build pipelines for development and production

## Monitoring and Validation

### Success Metrics
- Memory usage during build process < 4GB
- All services start successfully and communicate
- Health checks pass for all services
- Service isolation verified (failure of one service doesn't affect others)

### Rollback Plan
If production deployment fails:
1. Revert to existing PM2 unified backend architecture
2. Use ADR-002 configuration as fallback
3. Investigate and resolve specific container issues

## Related Documents
- [ADR-002: PM2 Unified Backend Architecture](./002-pm2-unified-backend-over-microcontainer-architecture.md)
- [Running your own Relica (the appliance)](../../self-hosting.md)
- [Docker Build Script](../../scripts/docker-build-prod.sh)

## Implementation Timeline
- **Phase 1**: Extract pre-PM2 Docker configuration ✅
- **Phase 2**: Modernize individual service Dockerfiles ✅
- **Phase 3**: Implement memory optimization strategy ✅
- **Phase 4**: Create production docker-compose configuration ✅
- **Phase 5**: Testing and validation
- **Phase 6**: Documentation and deployment guides

---

*This ADR represents a strategic decision to optimize for production deployment while maintaining development efficiency through a dual-track approach.*