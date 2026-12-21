<!-- Moved from the README. Current as of v0.20.0. -->

# Deployment

> Running Relica on servers: PM2, nginx with TLS, DigitalOcean droplets and GitHub Actions, with the scripts set up for two servers, stage and prod. To run your own instance, use the appliance (see [Running your own Relica](self-hosting.md)); read this page as a worked example of a server setup.

## PM2 Deployment

PM2 provides process management with auto-restart, log aggregation, and monitoring - ideal for stage and development deployments.

### Prerequisites
- Node.js 22+
- Python 3.10+ (for NOUS service)
- PM2 installed globally: `npm install -g pm2`
- Docker (for databases)

### Quick Start
```bash
# Configure environment: POSTGRES_PASSWORD, REDIS_PASSWORD and JWT_SECRET
# have no default (generate each with: openssl rand -hex 32)
cp .env.stage.example .env.stage
# Edit .env.stage

# Deploy everything (builds, starts databases, starts services)
yarn deploy:stage
```

### PM2 Commands
```bash
# Deployment
yarn deploy:stage      # Build and start all services
yarn deploy:stop       # Stop all services
yarn deploy:restart    # Restart all services
yarn deploy:status     # View status and recent logs
yarn deploy:logs       # Stream all logs

# Direct PM2 commands
pm2 status             # Service status table
pm2 logs               # Stream all logs
pm2 logs portal        # Stream specific service logs
pm2 monit              # Real-time monitoring dashboard
pm2 restart portal     # Restart specific service
```

### Service Ports
| Service | Port | Description |
|---------|------|-------------|
| Viewfinder | — | Frontend (served by nginx from static build) |
| Portal | 2204 | API Gateway (proxied by nginx) |
| Archivist | 3000 | Data Layer (internal only) |
| Clarity2 | 3001 | Semantic Mapper (internal only) |
| Aperture | 3003 | Environment Manager (internal only) |
| Shutter | 3004 | Auth Service (internal only) |
| Prism | 3005 | System Initializer (internal only) |
| NOUS | 3006 | AI/ML Service (internal only) |

Every service, Portal included, listens on `127.0.0.1` only, so nothing but
nginx (and anything else on the same host) can reach it. To change that, set
`BIND_HOST` for all of them or `<SERVICE>_BIND_HOST` for one (`PORTAL_BIND_HOST`,
`ARCHIVIST_BIND_HOST`, `NOUS_BIND_HOST`, …). The internal services check no
credentials, so never give them an address other machines can reach; Shutter's
internal routes also need Portal and Prism on the same host.

## Digital Ocean Droplet Provisioning

Automated scripts for creating and configuring DO droplets as deployment targets.

### Prerequisites
- [doctl](https://docs.digitalocean.com/reference/doctl/how-to/install/) installed and authenticated (`doctl auth init`)
- SSH key registered in your DO account
- DO API token configured for doctl

### Create a Droplet
```bash
# Create a stage droplet (Ubuntu 24.04, 8GB RAM)
yarn droplet:create stage

# Create a prod droplet
yarn droplet:create prod

# Custom region/size
yarn droplet:create stage --region sfo3 --size s-2vcpu-4gb

# Preview without creating
yarn droplet:create stage --dry-run
```

### Provision a Droplet
```bash
# Install all software and configure the droplet
yarn droplet:provision <droplet-ip>

# Preview without executing
yarn droplet:provision <droplet-ip> --dry-run
```

This installs: Node.js 22 LTS, Yarn, Python 3, PM2, Docker CE + Compose, Git.
Configures: UFW firewall (SSH/HTTP/HTTPS only), PM2 auto-start on reboot.

### Verify a Droplet
```bash
# Run health checks against a provisioned droplet
yarn droplet:verify <droplet-ip>
```

Run it from your own machine; it reaches the server over ssh. Besides the
software and the firewall, it fails when Portal, an internal service, Postgres
or Redis listens on the server anywhere but loopback, or answers when it tries
the port from your machine. Any other port listening on a public address,
except 22, 80 and 443, is reported as a warning.

### Full Workflow
```bash
# 1. Create droplet
yarn droplet:create stage
# Note the IP from output

# 2. Provision it (wait ~30s after creation for SSH)
yarn droplet:provision <ip>

# 3. Verify everything installed
yarn droplet:verify <ip>

# 4. Set up CD pipeline (see below)
```

## Continuous Deployment (GitHub Actions)

Automated deployment via GitHub Actions. Per [ADR-024](dev/ADR/024-defensive-deployment-hardening.md) the runner builds a release artifact, scps a tarball to the droplet, and flips a `current` symlink — no TypeScript sources, internal docs, or dev toolchain ship to the droplet.

### How It Works
- **Stage**: Auto-deploys on every push to `develop`
- **Production**: Auto-deploys on push to `main`; each deploy waits for approval only if the `production` environment has required reviewers

### GitHub Secrets Required

Configure these in Settings > Secrets and variables > Actions:

| Secret | Description |
|--------|-------------|
| `DO_STAGE_HOST` | Stage droplet IP address |
| `DO_PROD_HOST`  | Production droplet IP address |
| `DO_SSH_KEY`    | SSH private key for root access to droplets |

`DO_SSH_KEY` is the whole private key file, `BEGIN` and `END` lines included, with no passphrase (nothing in the workflow can type one); its public half goes in `/root/.ssh/authorized_keys` on each droplet. Secrets belong to one repository: a fork, or a moved repository, needs its own.

### GitHub Environment Variables Required

Configure these as per-environment variables (Settings > Environments > [env] > Variables):

| Variable       | Environment | Description                                            |
|----------------|-------------|--------------------------------------------------------|
| `STAGE_DOMAIN` | stage       | Public domain baked into the viewfinder prod build     |
| `PROD_DOMAIN`  | production  | Public domain baked into the viewfinder prod build     |

### GitHub Environments Required

Create these in Settings > Environments:
- **stage** — No protection rules (auto-deploy)
- **production** — Add required reviewers for approval gate

### One-Time Droplet Setup

Before the first deploy, place the environment file at the shared persistent path on each droplet:
```bash
scp .env.stage.example root@<droplet-ip>:/opt/systema-relica/shared/.env.stage
ssh root@<droplet-ip> "mkdir -p /opt/systema-relica/shared && vi /opt/systema-relica/shared/.env.stage"
# Edit with real values (DB passwords, JWT secret, API keys)
```

`POSTGRES_PASSWORD`, `REDIS_PASSWORD` and `JWT_SECRET` have no default. Both deploy paths (`yarn deploy:stage` and the CI deploy, `scripts/deploy-cd-artifact.sh`) check them first and stop, before anything running changes, when the file is missing, a value is empty or one Relica has published (`password`, `redis`, the old development JWT secret, the examples' placeholders), or `JWT_SECRET` is under 32 characters (`scripts/lib/deploy-secrets.sh`). Shutter itself refuses to start without a `JWT_SECRET` of 32 characters or more unless `NODE_ENV` is `development`. Generate each with `openssl rand -hex 32`.

The AI keys in it are optional: leave the ones you don't have empty (a placeholder counts as a key). The README's [AI keys](../README.md#ai-keys-all-optional) section says what each adds.

The deploy script symlinks `/opt/systema-relica/shared/.env.stage` into each release directory, so secrets survive release pruning.

Every `*_HOST` in it is `127.0.0.1`, as in the example: the services listen only there, and `localhost` can resolve to `::1`.

The databases also need setting up once, before the first deploy: the deploy checks that the `postgres` and `redis` containers are running but never starts them. See [Database Initialization](#database-initialization).

### Deploy Flow
```
Push to develop/main
  → GitHub Actions checks out code
  → yarn install + build chain on the runner
  → scripts/ci/build-release.sh stages a release tree, prunes devDeps, runs
    source-scrub + dev-binary assertions, and produces release-<sha>.tar.gz
  → scp tarball + deploy-cd-artifact.sh to /tmp on the droplet
  → ssh: /tmp/deploy-cd-artifact.sh unpacks to /opt/systema-relica-release-<sha>/,
    flips /opt/systema-relica/current, reloads PM2, reloads nginx, prunes to
    3 most recent prior releases
  → Health check (pm2 status)
```

Rollback is a single symlink flip via `/opt/systema-relica/bin/deploy-rollback.sh`
(populated on each deploy). It changes the code only: a database the new release
changed stays as it is.

### Releases

The production workflow tags each release itself:

1. **Version gate:** it reads the version from the root `package.json` and fails if the tag `v<version>` already exists.
2. **Deploy** to the production droplet.
3. **Release:** after a successful deploy, it creates the tag at `main`'s commit and a GitHub Release.

So a release is: bump `version` in the root `package.json` on `develop`, then merge `develop` into `main` with a merge commit (not a squash, so the two branches keep one history). Never push a version tag by hand: the next deploy of that version then stops at the gate. If one was pushed, delete it (`git push origin :refs/tags/v<version>`) and re-run the workflow.

## Nginx Reverse Proxy + SSL

Nginx provides HTTPS access, serves the frontend, and proxies API requests to Portal.

### How It Works
```
Internet → nginx (port 443/HTTPS)
  ├── / ............... Frontend static files (viewfinder dist/)
  ├── /socket.io ...... WebSocket proxy → Portal (localhost:2204)
  └── /auth, /api, ... HTTP proxy → Portal (localhost:2204)
```

- Frontend is served directly by nginx from static build output (no PM2 process)
- Portal API and WebSocket connections are proxied through nginx
- All other backend services (Archivist, Clarity, etc.) are internal only
- SSL certificates from Let's Encrypt with auto-renewal

### Domains
| Environment | Domain | Droplet IP |
|-------------|--------|------------|
| Stage | stage.relica.dev | `<stage-droplet-ip>` |
| Production | relica.dev | `<prod-droplet-ip>` |

### DNS Setup
Point domain A records at the droplet IPs before running nginx setup:
- `stage.relica.dev` → `<stage-droplet-ip>`
- `relica.dev` → `<prod-droplet-ip>`

### One-Time Nginx Setup (per droplet)
After provisioning and first deploy, SSH into each droplet and run:
```bash
# On the droplet (after code is deployed)
cd /opt/systema-relica
./scripts/setup-nginx.sh stage.relica.dev   # or relica.dev for prod
```

This installs nginx + certbot, obtains SSL certificates, and configures the reverse proxy.

### Nginx Config
- Template: `config/nginx/systema-relica.conf` (version-controlled)
- Deployed config: `/etc/nginx/sites-available/systema-relica`
- Config is automatically updated on each CD deploy

## Database Initialization

PostgreSQL and Redis run as Docker containers next to the PM2 services. The release tarball carries no `docker-compose.yml`, `docker/` or `db/`, so each droplet keeps its own copies in the shared directory, which deploys leave alone:

```
/opt/systema-relica/shared/
├── docker-compose.yml   # the repository's, for the version you install
├── db/init.sql          # the repository's db/init.sql, for the same version
└── .env.stage           # POSTGRES_PASSWORD and REDIS_PASSWORD are read from here
```

`docker-compose.yml` builds the Postgres image from `docker/databases/postgres.Dockerfile`, which isn't copied: build that image once (or use an existing Postgres 16 image with pgvector 0.8 or later) and put its name in the `postgres` service's `image:` instead of `build:`.

Fill in `POSTGRES_PASSWORD` and `REDIS_PASSWORD` in `.env.stage` before the containers are first started: Postgres keeps the password its data volume was created with, and the repository's `docker-compose.yml` falls back to `password` and `redis` (its local-development values) when they are empty. To change the Postgres password later, run `ALTER USER postgres PASSWORD '…'` in the database as well as editing `.env.stage`.

### How It Works
1. Start the containers from the shared directory:
   ```bash
   cd /opt/systema-relica/shared
   docker compose -p systema-relica --env-file .env.stage up -d postgres redis
   ```
2. On first start (empty data volume), Postgres runs `db/init.sql`, which creates every table. It is the only schema: Prism and the other services create none of the graph's tables, so a volume started without it stays empty and setup fails
3. Prism's setup flow detects an empty database and asks for the admin's username, email and password
4. Prism seeds the knowledge graph from `seed_xls/` files
5. Prism has Archivist build the Redis caches (lineage, subtypes) and the embeddings
6. Shutter makes the admin account, which needs the library loaded (#1382); a setup that stops before this shows Try again

On subsequent starts, the data volume persists and `init.sql` is not read again. A later change to `db/init.sql` reaches an existing database only through a migration in `db/migrations/`, applied by hand; copy the new `init.sql` into `shared/db/` too, so a database made later matches.

### Schema Ownership
| Tables | Service | Init Method |
|--------|---------|-------------|
| `facts`, `entities` | Prism | init.sql |
| `setup_state` | Prism | init.sql + created at Prism boot |
| `users`, `refresh_tokens`, `access_tokens`, `user_settings` | Shutter | init.sql + TypeORM |
| `environments` | Aperture | init.sql + TypeORM |
| `chat_history` | NOUS | init.sql |
| `entity_embeddings` | Archivist | init.sql |
| `modelling_session` | Clarity | init.sql |

### Seed Data
- **Source:** `seed_xls/` (the Gellish 2020 library's `.xlsx` files plus Relica's own; `seed_xls/README.md` lists them)
- **Generated:** `/opt/systema-relica/shared/seed_csv/` (written by Prism from the `.xlsx` files during setup)
- Prism processes XLSX → CSV → PostgreSQL `facts` and `entities` tables

### Resetting the Database
This deletes every fact and account on that droplet; back it up first. Stop only Relica's services: `pm2 stop all` would also stop any other app on the server.
```bash
# On the droplet
pm2 stop archivist clarity2 aperture shutter prism portal nous
docker rm -f postgres redis
docker volume rm systema-relica_postgres_data systema-relica_redis_data
cd /opt/systema-relica/shared
docker compose -p systema-relica --env-file .env.stage up -d postgres redis
pm2 start archivist clarity2 aperture shutter prism portal nous
# Prism detects the empty database: run the setup flow in the browser
```

## Database Backups

### Manual Backup
```bash
# On the droplet
./scripts/backup-postgres.sh                    # Default: /opt/systema-relica/backups/
./scripts/backup-postgres.sh --keep 14          # Keep last 14 backups
./scripts/backup-postgres.sh --dir /mnt/backups # Custom directory
```

### Automated Backups (Cron)
```bash
# One-time setup on each droplet
./scripts/setup-backup-cron.sh            # Daily at 2 AM UTC, keep 7
./scripts/setup-backup-cron.sh --keep 3   # Stage: fewer backups
```

The cron job writes its log to `/opt/systema-relica/logs/backup.log`, a folder the setup script creates. If that folder is removed, the shell can't open the log, the backup never starts, and nothing reports it: check that new files appear in `/opt/systema-relica/backups/`, and run `setup-backup-cron.sh` again if they don't. A backup includes the embeddings, so allow some hundreds of MB per file.

### Restoring from Backup
```bash
# On the droplet
pm2 stop archivist clarity2 aperture shutter prism portal nous
./scripts/restore-postgres.sh /opt/systema-relica/backups/systema-relica_20260206_020000.sql.gz
pm2 start archivist clarity2 aperture shutter prism portal nous
```

Redis still holds the caches of the database you replaced, and nothing rebuilds them on startup: sign in as an admin and start a cache rebuild from Viewfinder's Dashboard (or Settings). A backup made before a schema change needs the release it was made with: roll the code back first.

### Backup Locations
- Backup files: `/opt/systema-relica/backups/`
- Backup logs: `/opt/systema-relica/logs/backup.log`
- Cron schedule: `crontab -l` (look for `backup-postgres.sh`)
