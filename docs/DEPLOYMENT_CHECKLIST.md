# Systema Relica - Deployment Checklist (From Scratch)

Consolidated from deployment sessions 2026-02-05 through 2026-02-06 (issues #448, #449, #451, #452). Use this when provisioning a new droplet or recovering from a total loss.

## Phase 0: Prerequisites (Local Machine)
- [ ] `doctl` installed and authenticated (`doctl auth init`)
- [ ] SSH keypair available (registered in DigitalOcean account)
- [ ] DNS A records configured (e.g. `stage.relica.dev`, `relica.dev` → droplet IPs)
- [ ] GitHub repo secrets configured:
  - `DO_SSH_KEY` - SSH private key (paste manually in GitHub UI, not via CLI)
  - `DO_STAGE_HOST` - stage droplet IP
  - `DO_PROD_HOST` - prod droplet IP
- [ ] GitHub Environments created:
  - `stage` - no protection rules
  - `production` - required reviewers

## Phase 1: Create & Provision Droplet
- [ ] Create droplet: `./scripts/create-droplet.sh prod` (Ubuntu 24.04, s-4vcpu-8gb)
- [ ] Wait ~30s for SSH availability
- [ ] Provision: `./scripts/provision-droplet.sh <droplet-ip>`
  - Installs: Node.js 22, Yarn, Python 3, PM2, Docker CE + Compose, Git
  - Configures: UFW firewall (22/80/443 only), PM2 startup, deploy directory
- [ ] Verify: `./scripts/verify-droplet.sh <droplet-ip>`

## Phase 2: Environment Configuration
- [ ] Copy `.env.stage.example` → `.env.stage` (or `.env.prod`)
- [ ] **FILL IN EVERY CREDENTIAL** (the example leaves them empty; the deploy refuses an empty or published value, and Shutter a `JWT_SECRET` under 32 characters):
  - `POSTGRES_PASSWORD` - `openssl rand -hex 24`
  - `REDIS_PASSWORD` - `openssl rand -hex 24`
  - `JWT_SECRET` - `openssl rand -hex 32`
  - AI API keys if needed (OPENAI, ANTHROPIC, GROQ)
- [ ] SCP env file to droplet: `scp .env.stage root@<ip>:/opt/systema-relica/`

## Phase 3: Database Security (CRITICAL - Ransomware Prevention)

> **Context**: Stage was hit by database ransomware due to PostgreSQL being exposed on a public port with default credentials. These steps are non-negotiable.

- [ ] Verify `docker-compose.yml` binds ports to localhost only:
  - `127.0.0.1:5432:5432` (PostgreSQL)
  - `127.0.0.1:6379:6379` (Redis)
- [ ] Verify UFW denies all incoming except 22/80/443
- [ ] Verify database credentials are NOT defaults on production
- [ ] After DB is running, verify ports are not externally reachable:
  - `nmap <droplet-ip> -p 5432,6379` (from external machine - should show filtered/closed)
- [ ] After the services are deployed, `./scripts/verify-droplet.sh <droplet-ip>` passes its listening-port checks: Portal (2204), the internal services (3000-3006), Postgres and Redis listen on loopback only and don't answer from outside

## Phase 4: Nginx + SSL
- [ ] Run setup script: `./scripts/setup-nginx.sh <domain>` (on droplet)
  - Installs nginx + certbot
  - Obtains Let's Encrypt certificate (needs port 80 open, DNS resolving)
  - Configures HTTPS with security headers
  - Sets up auto-renewal
- [ ] Verify HTTPS: `curl -I https://<domain>`
- [ ] Verify HTTP→HTTPS redirect: `curl -I http://<domain>`
- [ ] Verify certbot auto-renewal: `certbot renew --dry-run`
- [ ] **IMPORTANT**: When adding new Portal routes, add them to `config/nginx/systema-relica.conf` (Portal has no global `/api` prefix)

## Phase 5: First Deploy
- [ ] Push to trigger CD pipeline (develop → stage, main → prod)
- [ ] Monitor GitHub Actions workflow
- [ ] SSH to droplet and verify:
  - `pm2 status` - all services online
  - `docker ps` - postgres and redis healthy
  - `pm2 logs` - no errors
- [ ] Verify frontend loads at `https://<domain>`
- [ ] Run Prism setup flow (creates admin user, seeds database, builds caches)
- [ ] Smoke test: fact search, environment creation, entity browsing

## Phase 6: Backups
- [ ] Set up automated backups: `./scripts/setup-backup-cron.sh` (2 AM UTC daily)
- [ ] Verify cron scheduled: `crontab -l`
- [ ] Test manual backup: `./scripts/backup-postgres.sh`
- [ ] Test restore procedure: `./scripts/restore-postgres.sh <backup-file>`
- [ ] Backups stored at `/opt/systema-relica/backups/`
- [ ] Retention: 3 daily (stage), 7 daily (prod)

## Post-Deploy Verification
- [ ] All PM2 services online: `pm2 status`
- [ ] Database containers healthy: `docker ps`
- [ ] SSL working: `curl -I https://<domain>`
- [ ] Security headers present: `curl -I https://<domain> | grep -E "Strict-Transport|X-Frame"`
- [ ] DB ports not externally accessible: `nmap <ip> -p 5432,6379`
- [ ] Backup cron active: `crontab -l`

## Gotchas / Lessons Learned
- **SSH keys in GitHub Actions**: Use `printf '%s\n' "$SSH_KEY"` not echo (preserves newlines)
- **Build order matters**: shared libs → UI libs → backend services → frontend
- **Vite env vars are build-time**: `VITE_PORTAL_API_URL` must be set before `yarn build`. `scripts/ci/build-release.sh` reads `RELEASE_DOMAIN` (from `PROD_DOMAIN` / `STAGE_DOMAIN` GH environment variables) and exports `VITE_PORTAL_API_URL=https://$RELEASE_DOMAIN` before building viewfinder — see ADR-024.
- **PM2 doesn't remove deleted processes**: If you remove a service from `ecosystem.config.js`, explicitly `pm2 delete <name>`
- **Prism seed paths**: Relative to PM2 cwd (`./packages/prism`), currently `../../seed_xls`
- **Prism needs 2G memory** for seed processing
- **Postgres password hash mismatch**: After `docker compose down -v` + fresh init, may need `ALTER USER postgres WITH PASSWORD 'newpass'`
- **CD timeout**: First-run Docker image builds can exceed 10m; timeout is set to 20m
