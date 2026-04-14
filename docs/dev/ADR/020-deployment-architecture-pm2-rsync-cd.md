# ADR-020: Deployment Architecture — Database-Only Docker, PM2 Services, rsync CD

**Date**: 2026-02-05
**Status**: Accepted — amended by [ADR-024](024-defensive-deployment-hardening.md) (2026-04-13): builds move to CI and deploys ship an artifact tarball rather than the full source tree. PM2-as-runtime and databases-in-Docker remain authoritative.
**Context**: Service Dockerfiles had drifted out of sync with the codebase, and the project needed a deployment strategy for V1.0 staging and production
**Decision**: Containerize only databases (PostgreSQL, Redis), run application services natively via PM2, deploy via rsync + on-droplet build

## Context

As Systema Relica moved toward its first deployable milestone, the existing Docker setup was broken and overly complex:

- `clarity.Dockerfile` referenced a non-existent `packages/clarity` directory (renamed to `clarity2`)
- Port mismatches between `docker-compose.yml` and actual service configuration
- Frontend Dockerfile with hardcoded `localhost` URLs
- Health checks using `curl` on Alpine images that didn't have it installed
- 7 service Dockerfiles + base image + frontend Dockerfile — all stale

We had a choice: fix and maintain full containerization, or take a different approach. The decision needed to account for:

1. **V1.0 timeline**: We needed to deploy *now*, not after perfecting a container orchestration setup
2. **Team size**: Single developer — operational complexity has a direct velocity cost
3. **Service count**: 7 TypeScript services + 1 Python service + 1 frontend — modest scale
4. **Deployment target**: DigitalOcean droplets (single-node), not Kubernetes clusters

## Decision

Adopt a three-layer deployment architecture:

### Layer 1: Databases in Docker
PostgreSQL and Redis run in Docker containers with persistent volumes. These benefit from containerization because they're stateful, have complex installation requirements, and need data isolation.

### Layer 2: Application Services via PM2
All 7 TypeScript services and the NOUS Python service run as native processes managed by PM2. PM2 provides auto-restart, log aggregation, memory limits, and systemd integration for reboot survival.

### Layer 3: rsync-based Continuous Deployment
GitHub Actions rsyncs source code to the droplet, then executes an on-droplet build-and-reload script. Stage deploys automatically on push to `develop-ts`; production deploys on push to `main`.

```
┌─────────────────────────────────────────────────────┐
│                   Nginx (HTTPS)                     │
│  SSL termination, reverse proxy, static frontend    │
├──────────────────────┬──────────────────────────────┤
│     PM2 Services     │      Docker Containers       │
│  Portal     (2204)   │   PostgreSQL (5432)           │
│  Archivist  (3000)   │   Redis      (6379)           │
│  Clarity2   (3001)   │                               │
│  Aperture   (3003)   │   Volumes:                    │
│  Shutter    (3004)   │     postgres_data              │
│  Prism      (3005)   │     redis_data                 │
│  NOUS       (3006)   │                               │
├──────────────────────┴──────────────────────────────┤
│              DigitalOcean Droplet                    │
└─────────────────────────────────────────────────────┘

CD Pipeline:
  Push to develop-ts
    → GitHub Actions checkout
    → rsync to droplet (excludes node_modules, .env, dist)
    → SSH: deploy-cd.sh
      → yarn install --frozen-lockfile
      → yarn build (all packages)
      → docker compose up -d (databases)
      → pm2 reload / pm2 start
      → nginx reload
      → health check
```

## Consequences

### Positive

1. **Deployed in days, not weeks**: Avoided the yak-shave of fixing 9 stale Dockerfiles, multi-stage builds, container networking, and image registry setup
2. **Direct debugging**: Services run natively — `pm2 logs archivist`, `node --inspect`, `strace` all work without Docker exec indirection
3. **Fast iteration cycle**: Code change → rsync → build → PM2 reload. No Docker layer cache invalidation, no image push/pull
4. **Resource efficient**: No Docker overhead per service (memory, PID namespace, overlay filesystem). All 8 services share the host kernel directly.
5. **Simple service discovery**: All services on `localhost` — no Docker networking, no DNS resolution, no bridge networks
6. **PM2 ecosystem**: Auto-restart on crash, memory limits (256M–2G per service), log rotation, `pm2 save` + systemd for reboot survival
7. **Database isolation preserved**: PostgreSQL and Redis benefit from containerization (data volumes, health checks, init scripts) without the drawbacks extending to application services

### Negative

1. **No container reproducibility for services**: "Works on my machine" risk — the droplet's Node/Python version must be manually kept in sync with development
2. **Single-node limitation**: This architecture doesn't scale horizontally. All services on one droplet means a single point of failure.
3. **Build on droplet**: Builds consume droplet CPU/memory during deployment. A large build could temporarily impact running services.
4. **No rollback mechanism**: No image tags to revert to. Rolling back requires reverting the git commit and re-deploying. (PM2 doesn't support blue-green.)
5. **Environment management**: `.env.stage` files must be manually placed on droplets via `scp`. No secrets management system.

## Technical Analysis

### Why Not Full Containerization

| Concern | Full Docker | PM2 Native |
|---------|-------------|------------|
| Stale Dockerfiles | 9 files to maintain | 0 Dockerfiles |
| Inter-service networking | Docker bridge, DNS | localhost |
| Debugging | `docker exec -it` + limited tools | Direct `pm2 logs`, `node --inspect` |
| Memory overhead | ~50MB per container baseline | ~0 (native processes) |
| Build time | Multi-stage builds + image push | `yarn build` (one step) |
| Port management | Docker port mapping | Direct port binding |
| Log access | `docker logs` or volume mounts | `pm2 logs` with rotation |

### PM2 Configuration Highlights

```javascript
// ecosystem.config.js
{
  name: 'archivist',
  script: 'dist/main.js',
  cwd: './packages/archivist',
  max_memory_restart: '512M',
  autorestart: true,
  env: { PORT: 3000, NODE_ENV: 'production' }
}
```

Memory limits by service role:
- **Gateway/Data**: Portal, Archivist, Clarity2, Aperture — 512M
- **Auth**: Shutter — 256M (lightweight)
- **AI**: NOUS — 1G (LLM context)
- **Init**: Prism — 2G (seed data processing)

### CD Pipeline Design

**Why rsync over container registry?**
- No Docker image build in CI (saves 5-10 min)
- No registry costs or management
- Source code is small (~50MB after excluding node_modules)
- Build on droplet ensures exact target architecture match

**Why build on droplet?**
- Native dependencies (e.g., pgvector) compile for the actual target
- No cross-compilation concerns
- `yarn install --frozen-lockfile` ensures reproducible dependency tree
- Tradeoff: ~10 min build time on droplet (acceptable for V1.0 deploy frequency)

### Nginx Integration

Nginx handles SSL termination (Let's Encrypt), serves the frontend as static files, and reverse-proxies API/WebSocket traffic to Portal. The frontend is built on-droplet with the correct `VITE_PORTAL_API_URL` baked in (domain extracted from nginx config).

## Alternatives Considered

### Option 1: Fix All Dockerfiles + Docker Compose Orchestration
- **Pros**: Container reproducibility, standard deployment pattern
- **Cons**: 9 stale Dockerfiles to fix and maintain, Docker networking complexity, multi-stage build optimization, image registry setup, 2+ weeks of work
- **Why rejected**: Massive scope for V1.0 timeline. Fix 9 broken Dockerfiles or ship the product — chose the product.

### Option 2: Kubernetes / Docker Swarm
- **Pros**: Horizontal scaling, rolling deployments, service mesh, health-based routing
- **Cons**: Astronomical operational overhead for a single developer. K8s requires cluster management, YAML manifests, ingress controllers, persistent volume claims, secrets management.
- **Why rejected**: Equivalent to buying a semi-truck to deliver a pizza. Revisit at meaningful scale.

### Option 3: Platform-as-a-Service (Railway, Render, Fly.io)
- **Pros**: Zero infrastructure management, automatic SSL, push-to-deploy
- **Cons**: 8 services × PaaS pricing = significant monthly cost, limited control over inter-service networking, WebSocket support varies, vendor lock-in
- **Why rejected**: Cost-prohibitive for 8+ services at V1.0 stage. DigitalOcean droplets are dramatically cheaper.

### Option 4: Serverless (AWS Lambda, Vercel Functions)
- **Pros**: Zero server management, auto-scaling
- **Cons**: Fundamental architecture mismatch — our services are long-running WebSocket servers, not request-response functions. Cold starts, connection limits, and stateful service patterns make serverless unsuitable.
- **Why rejected**: Architecture incompatibility. WebSocket-first services cannot be serverless.

## Lessons Learned

1. **Containers for state, processes for compute**: Databases genuinely benefit from containerization (volumes, init scripts, health checks). Stateless application services don't need the overhead.
2. **Stale Dockerfiles are worse than no Dockerfiles**: A broken container setup gives false confidence. PM2 with no containers is more honest than Docker with wrong ports.
3. **rsync is underrated**: For single-node deployments, rsync + SSH is simpler and faster than any CI/CD pipeline involving container registries.
4. **Build where you run**: On-droplet builds avoid cross-compilation issues entirely. The tradeoff (build time during deploy) is acceptable at low deploy frequency.

## Future Considerations

1. **Container revival for production**: When team size or traffic justify it, containerize services with properly maintained Dockerfiles. The PM2 ecosystem.config.js maps cleanly to Docker Compose service definitions.
2. **Blue-green deployments**: PM2 doesn't support zero-downtime deploys natively. For production reliability, consider a second PM2 instance or a load balancer with health checks.
3. **Secrets management**: Replace manual `.env.stage` files with a secrets manager (HashiCorp Vault, SOPS, or DigitalOcean managed secrets).
4. **Multi-node**: If a single droplet becomes insufficient, the first step is splitting databases to a managed service (DO Managed PostgreSQL, Managed Redis), then scaling application services across droplets behind a load balancer.
5. **Monitoring**: Add PM2 metrics export (Prometheus) and centralized logging (Loki, Datadog) as the deployment matures.

## References

- [PR #446: Remove service containerization, simplify to database-only](https://github.com/corpus-relica/systema-relica/pull/446)
- [PR #447: PM2-based deployment for stage/dev](https://github.com/corpus-relica/systema-relica/pull/447)
- [PR #454: GitHub Actions CD pipeline for stage and prod](https://github.com/corpus-relica/systema-relica/pull/454)
- [PR #453: DO droplet provisioning scripts](https://github.com/corpus-relica/systema-relica/pull/453)
- [PR #455: Nginx reverse proxy + SSL configuration](https://github.com/corpus-relica/systema-relica/pull/455)
- ADR-002: PM2 Unified Backend (original PM2 decision, different context)
- ADR-003: Revert to Individual Container Architecture (previous container decision, now superseded by this ADR)

## Decision

Systema Relica deploys with databases in Docker containers (PostgreSQL, Redis) and application services as native PM2-managed processes, deployed via rsync + on-droplet build through GitHub Actions. This architecture prioritizes operational simplicity and deployment velocity for V1.0 over container reproducibility, with a clear upgrade path to full containerization when scale demands it.
