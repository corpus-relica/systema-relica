# ADR-002: PM2 Unified Backend Over Microcontainer Architecture

**Date**: 2025-07-05  
**Status**: Accepted  
**Context**: RLC-117 Phase 1 - Critical Docker Infrastructure Issues  
**Decision**: Consolidate 7 individual service containers into single PM2-managed backend container

## Context

During RLC-117 Phase 1 implementation, we encountered critical resource and usability constraints with our 1-container-per-service architecture that made development and deployment consistently unreliable.

### The Original Architecture

Our initial approach followed microservices best practices:
- **7 individual backend containers**: Portal, Archivist, Clarity, Aperture, Shutter, Prism, NOUS
- **3 database containers**: PostgreSQL, Neo4j, Redis  
- **1 frontend container**: Knowledge Integrator
- **Total: 11 containers** requiring orchestration

### Critical Problems Encountered

1. **Memory Constraints & Resource Exhaustion**
   - `docker-compose up` consistently failed due to memory limits
   - System required 8GB+ RAM just to start all containers
   - Individual containers had overlapping Node.js runtimes (7x Node.js processes)
   - Build contexts consumed excessive memory during parallel builds

2. **Docker Compose Timeouts**
   - Services frequently failed to start within timeout windows
   - Dependency chains created cascading failures
   - Network creation/binding often failed under resource pressure
   - Inconsistent startup behavior across different machines

3. **Development Usability Crisis**
   - Debugging required understanding complex container networking
   - Log aggregation scattered across 7+ containers
   - Service restart cycles took 2-3 minutes minimum
   - Container health checks consumed additional resources
   - Port conflicts when running services locally vs containerized

4. **WebSocket Connectivity Issues**
   - Inter-container communication failed intermittently
   - Container DNS resolution inconsistencies
   - Network bridge limitations under resource pressure
   - Complex service discovery mechanisms

5. **Build and Development Workflow Problems**
   - Material UI icon imports timing out during builds
   - Module system conflicts (CJS vs ESM) across containers
   - Shared package building required careful orchestration
   - Docker volume mounting performance issues

## Decision

**We will consolidate all 7 backend services into a single PM2-managed container** while maintaining logical service separation through process management.

### New Architecture

- **1 unified backend container**: All 7 services managed by PM2
- **3 database containers**: PostgreSQL, Neo4j, Redis (unchanged)
- **1 frontend container**: Knowledge Integrator (unchanged)
- **Total: 5 containers** (down from 11)

### PM2 Process Management

```javascript
// ecosystem.config.js
module.exports = {
  apps: [
    { name: 'portal', script: 'packages/portal/dist/main.js', env: { PORT: 2204 } },
    { name: 'archivist', script: 'packages/archivist/dist/main.js', env: { PORT: 3000 } },
    { name: 'clarity', script: 'packages/clarity/dist/main.js', env: { PORT: 3001 } },
    { name: 'aperture', script: 'packages/aperture/dist/main.js', env: { PORT: 3002 } },
    { name: 'shutter', script: 'packages/shutter/dist/main.js', env: { PORT: 3004 } },
    { name: 'prism', script: 'packages/prism/dist/main.js', env: { PORT: 3005 } },
    { name: 'nous', script: 'packages_py/nous/main.py', interpreter: 'python3', env: { PORT: 3006 } }
  ]
}
```

## Consequences

### Positive

1. **Dramatic Resource Reduction**
   - Memory usage dropped from 8GB+ to ~2GB for backend services
   - Single Node.js runtime shared across all TypeScript services
   - Eliminated container orchestration overhead
   - Faster startup times (30 seconds vs 3+ minutes)

2. **Simplified Networking**
   - All services communicate via localhost (127.0.0.1)
   - No container-to-container networking complexity
   - Eliminated DNS resolution issues
   - Consistent, reliable service discovery

3. **Superior Development Experience**
   - Single container for all backend debugging
   - Unified logging through PM2: `pm2 logs`
   - Individual service management: `pm2 restart archivist`
   - Immediate service restarts (seconds vs minutes)

4. **Resolved Build Issues**
   - Shared Node.js modules and dependencies
   - Single build context eliminates conflicts
   - Material UI timeout issues resolved
   - Module system compatibility simplified

5. **Production Benefits**
   - Easier deployment and scaling
   - Reduced container orchestration complexity
   - Better resource utilization
   - Simplified monitoring and logging

### Negative

1. **Reduced Isolation**
   - Services share memory space and file system
   - Process failures could potentially impact other services
   - Harder to apply service-specific resource limits
   - Security boundaries less defined

2. **PM2 Dependency**
   - Added dependency on PM2 process manager
   - New operational knowledge required
   - Process management different from container management
   - PM2-specific configuration and monitoring

3. **Deployment Granularity**
   - Cannot deploy individual services independently
   - All services restart together during deployments
   - Service-specific scaling requires PM2 cluster mode
   - Harder to implement blue-green deployments per service

4. **Debugging Changes**
   - Process-level debugging instead of container-level
   - Shared resources make performance profiling complex
   - Service logs intermingled unless properly configured
   - Memory leak isolation more difficult

## Technical Analysis

### Resource Usage Comparison

| Metric | Individual Containers | PM2 Unified Backend | Improvement |
|--------|----------------------|-------------------|-------------|
| Memory Usage | 8GB+ | ~2GB | 75% reduction |
| Startup Time | 180+ seconds | 30 seconds | 83% faster |
| Container Count | 11 | 5 | 55% reduction |
| Network Complexity | Container mesh | Localhost only | Massive simplification |
| Build Time | 15+ minutes | 5 minutes | 67% faster |

### WebSocket Communication

```typescript
// Before: Container-to-container
const archivistClient = io('http://archivist:3000', {
  transports: ['websocket']
});

// After: Localhost
const archivistClient = io('http://localhost:3000', {
  transports: ['websocket']
});
```

### PM2 Process Management Benefits

```bash
# Process monitoring
pm2 status
pm2 logs archivist
pm2 restart clarity

# Scaling specific services
pm2 scale nous 4

# Memory/CPU monitoring
pm2 monit
```

### Dockerfile Simplification

```dockerfile
# Before: 7 individual Dockerfiles with complex multi-stage builds
# After: Single unified Dockerfile
FROM node:22-alpine AS runtime
RUN npm install -g pm2@latest
# Install both Node.js and Python dependencies
# Start all services with PM2
CMD ["pm2-runtime", "start", "ecosystem.config.js"]
```

## Alternatives Considered

### Option 1: Optimize Individual Containers
- **Pros**: Maintained service isolation, followed microservices patterns
- **Cons**: Still required 8GB+ memory, complex networking, build timeouts persisted
- **Why rejected**: Didn't solve fundamental resource constraints

### Option 2: Container Clustering (Docker Swarm/K8s)
- **Pros**: Better resource management, service scaling
- **Cons**: Added massive operational complexity, resource overhead for orchestration
- **Why rejected**: Overkill for development, worse resource usage

### Option 3: Hybrid Container + Local Services
- **Pros**: Flexible development, reduced container count
- **Cons**: Inconsistent environments, complex setup for contributors
- **Why rejected**: Poor developer experience, environment inconsistency

### Option 4: Monolith Architecture
- **Pros**: Single codebase, shared dependencies
- **Cons**: Lost service boundaries, harder to maintain, conflicted with design goals
- **Why rejected**: Architectural regression, lost benefits of service separation

## Lessons Learned

1. **Resource constraints dominate architecture** - Even good designs fail if they can't run reliably
2. **Microservices aren't always micro** - Container overhead can exceed service value
3. **Developer experience is critical** - Complex local setup blocks development velocity
4. **Usability beats purity** - Working architecture > theoretically perfect architecture
5. **Shared resources can be beneficial** - Not all isolation is worth the cost
6. **Process management != container management** - PM2 provides lightweight service orchestration
7. **Localhost networking is reliable** - Container networking adds unnecessary complexity for co-located services

### The Resource Constraint Reality

Our experience revealed that **resource efficiency is a first-class architectural concern**:

- **Memory**: 11 containers consumed more RAM than most development machines had available
- **CPU**: Container orchestration overhead competed with actual application work
- **I/O**: Docker volume performance impacted build and startup times
- **Network**: Container networking added latency and failure points

The PM2 approach acknowledged that our services were **logically separate but physically co-deployed** - PM2 process management gave us service boundaries without container isolation costs.

## Future Considerations

### When to Reconsider Individual Containers

1. **Service scaling requirements diverge significantly**
2. **Security isolation becomes critical**
3. **Services grow large enough to justify container overhead**
4. **Resource constraints are eliminated (much larger development machines)**

### Evolution Path

1. **Phase 2**: Production PM2 configuration with clustering
2. **Phase 3**: Enhanced process monitoring and health checks  
3. **Phase 4**: Security hardening for shared container
4. **Phase 5**: Documentation and operational procedures

### Scaling Considerations

- Use PM2 cluster mode for CPU-intensive services
- Monitor memory usage as services grow
- Consider container splitting only when PM2 limits are reached
- Maintain service boundaries for future container migration

## References

- **Implementation**: PR #166 - PM2 Unified Backend Architecture
- **Epic**: RLC-116 - Docker Infrastructure Overhaul for Open Source Deployment
- **Phase 1**: RLC-117 - Critical Dockerfile Fixes
- **Migration Guide**: `MIGRATION-PM2.md`
- **PM2 Documentation**: https://pm2.keymetrics.io/
- **Test Scripts**: `test-pm2-architecture.sh`

## Decision

**PM2 unified backend architecture is our standard for service orchestration.** The dramatic improvements in resource usage, development experience, and deployment reliability justify the trade-offs in service isolation.

Future container splitting proposals must demonstrate that service-specific benefits outweigh the proven advantages of the unified approach.