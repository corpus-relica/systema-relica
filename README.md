# Systema Relica (TypeScript Implementation)

> Semantic modeling platform for relationship-aware knowledge representation

## Implementation Note

This repository contains the **TypeScript implementation** of Systema Relica, designed for active development and broad community adoption. For those interested in the original philosophical implementation, see [systema-relica-clj](https://github.com/corpus-relica/systema-relica-clj).

## Why

Expression begets experience. Yesterday's applications were hamstrung by 1970s data abstraction commitments, and tomorrow's applications won't be best built on those foundations. Now is the time to reconsider fundamental assumptions about how data is organized and addressed in systems. 

The specific problem: the information needed to interpret a database traditionally lives outside it. To empower next generation cognitive applications, we provide a semantic modeling platform that co-locates data with the information needed for its interpretation.

## Table of Contents

- [Install](#install)
- [Usage](#usage)
- [Deployment](#deployment)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Contributing](#contributing)
- [License](#license)

## Install

### Prerequisites
- Docker 24.0+ and Docker Compose 2.0+
- 8GB RAM minimum, 16GB recommended
- 20GB free disk space

### Development Setup
```bash
# Clone the repository
git clone https://github.com/corpus-relica/systema-relica.git
cd systema-relica

# Install dependencies
yarn install

# Copy environment template and configure
cp .env.example .env
# Edit .env with your values (or use defaults for development)

# Start database containers (PostgreSQL, Redis)
./scripts/start-databases.sh

# Build and start all services
yarn build
yarn start:dev
```

### Running Services
```bash
# Start only databases (Docker)
./scripts/start-databases.sh

# Start all services locally
yarn start:dev

# Or start individual services
yarn workspace @relica/archivist start:dev
yarn workspace @relica/portal start:dev
# etc.
```

## Usage

After installation, the system will be available at:

- **Frontend (Viewfinder)**: http://localhost:5173
- **API Gateway (Portal)**: http://localhost:2204

### Basic Troubleshooting

**Services won't start:**
- Ensure databases are running: `./scripts/start-databases.sh`
- Check service logs in terminal output
- Check port conflicts: `lsof -i :3000` (or relevant port)

**Database connection issues:**
- Verify environment variables in `.env`
- Check database containers: `docker compose logs postgres redis`
- Ensure containers are healthy: `docker compose ps`

**Frontend not loading:**
- Check backend is running: `curl http://localhost:2204/health`
- Check browser console for errors
- Verify no firewall blocking ports 5173 or 2204

The platform enables applications to maintain persistent, relationship-aware representations of complex information using the Gellish Ontological Modeling Language.

## Deployment

### PM2 Deployment (Recommended for Stage/Dev)

PM2 provides process management with auto-restart, log aggregation, and monitoring - ideal for stage and development deployments.

#### Prerequisites
- Node.js 18+
- Python 3.10+ (for NOUS service)
- PM2 installed globally: `npm install -g pm2`
- Docker (for databases)

#### Quick Start
```bash
# Configure environment (optional - defaults work for local dev)
cp .env.stage.example .env.stage
# Edit .env.stage if needed

# Deploy everything (builds, starts databases, starts services)
yarn deploy:stage
```

#### PM2 Commands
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

#### Service Ports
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

### Digital Ocean Droplet Provisioning

Automated scripts for creating and configuring DO droplets as deployment targets.

#### Prerequisites
- [doctl](https://docs.digitalocean.com/reference/doctl/how-to/install/) installed and authenticated (`doctl auth init`)
- SSH key registered in your DO account
- DO API token configured for doctl

#### Create a Droplet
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

#### Provision a Droplet
```bash
# Install all software and configure the droplet
yarn droplet:provision <droplet-ip>

# Preview without executing
yarn droplet:provision <droplet-ip> --dry-run
```

This installs: Node.js 22 LTS, Yarn, Python 3, PM2, Docker CE + Compose, Git.
Configures: UFW firewall (SSH/HTTP/HTTPS only), PM2 auto-start on reboot.

#### Verify a Droplet
```bash
# Run health checks against a provisioned droplet
yarn droplet:verify <droplet-ip>
```

#### Full Workflow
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

### Continuous Deployment (GitHub Actions)

Automated deployment via GitHub Actions. Per [ADR-024](docs/dev/ADR/024-defensive-deployment-hardening.md) the runner builds a release artifact, scps a tarball to the droplet, and flips a `current` symlink — no TypeScript sources, internal docs, or dev toolchain ship to the droplet.

#### How It Works
- **Stage**: Auto-deploys on every push to `develop-ts`
- **Production**: Auto-deploys on push to `main` (requires manual approval via GitHub Environments)

#### GitHub Secrets Required

Configure these in Settings > Secrets and variables > Actions:

| Secret | Description |
|--------|-------------|
| `DO_STAGE_HOST` | Stage droplet IP address |
| `DO_PROD_HOST`  | Production droplet IP address |
| `DO_SSH_KEY`    | SSH private key for root access to droplets |

#### GitHub Environment Variables Required

Configure these as per-environment variables (Settings > Environments > [env] > Variables):

| Variable       | Environment | Description                                            |
|----------------|-------------|--------------------------------------------------------|
| `STAGE_DOMAIN` | stage       | Public domain baked into the viewfinder prod build     |
| `PROD_DOMAIN`  | production  | Public domain baked into the viewfinder prod build     |

#### GitHub Environments Required

Create these in Settings > Environments:
- **stage** — No protection rules (auto-deploy)
- **production** — Add required reviewers for approval gate

#### One-Time Droplet Setup

Before the first deploy, place the environment file at the shared persistent path on each droplet:
```bash
scp .env.stage.example root@<droplet-ip>:/opt/systema-relica/shared/.env.stage
ssh root@<droplet-ip> "mkdir -p /opt/systema-relica/shared && vi /opt/systema-relica/shared/.env.stage"
# Edit with real values (DB passwords, JWT secret, API keys)
```

The deploy script symlinks `/opt/systema-relica/shared/.env.stage` into each release directory, so secrets survive release pruning.

#### Deploy Flow
```
Push to develop-ts/main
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
(populated on each deploy).

### Nginx Reverse Proxy + SSL

Nginx provides HTTPS access, serves the frontend, and proxies API requests to Portal.

#### How It Works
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

#### Domains
| Environment | Domain | Droplet IP |
|-------------|--------|------------|
| Stage | stage.relica.dev | 142.93.126.46 |
| Production | relica.dev | 159.65.218.179 |

#### DNS Setup
Point domain A records at the droplet IPs before running nginx setup:
- `stage.relica.dev` → `142.93.126.46`
- `relica.dev` → `159.65.218.179`

#### One-Time Nginx Setup (per droplet)
After provisioning and first deploy, SSH into each droplet and run:
```bash
# On the droplet (after code is deployed)
cd /opt/systema-relica
./scripts/setup-nginx.sh stage.relica.dev   # or relica.dev for prod
```

This installs nginx + certbot, obtains SSL certificates, and configures the reverse proxy.

#### Nginx Config
- Template: `config/nginx/systema-relica.conf` (version-controlled)
- Deployed config: `/etc/nginx/sites-available/systema-relica`
- Config is automatically updated on each CD deploy

### Database Initialization

PostgreSQL and Redis run as Docker containers. On first deploy, the database is automatically initialized.

#### How It Works
1. `docker compose up -d` starts postgres and redis containers
2. On first start (empty data volume), Docker runs `init.sql` which creates all tables
3. Prism's setup flow detects an empty database and asks for the admin's username, email and password
4. Prism seeds the knowledge graph from `seed_xls/` files (~53K facts)
5. Prism has Archivist build the Redis caches (lineage, subtypes) and the embeddings
6. Shutter makes the admin account, which needs the library loaded (#1382); a setup that stops before this shows Try again

On subsequent starts, the data volume persists and initialization is skipped.

#### Schema Ownership
| Tables | Service | Init Method |
|--------|---------|-------------|
| `facts`, `entities` | Prism | init.sql |
| `setup_state` | Prism | init.sql + created at Prism boot |
| `users`, `refresh_tokens`, `access_tokens`, `user_settings` | Shutter | init.sql + TypeORM |
| `environments` | Aperture | init.sql + TypeORM |
| `chat_history` | NOUS | init.sql |
| `entity_embeddings` | Archivist | init.sql + `db/migrations/008` |
| `modelling_session` | Clarity | init.sql |

#### Seed Data
- **Source:** `seed_xls/` (11 Gellish ontology XLS files)
- **Generated:** `seed_csv/` (created by Prism from XLS on first run)
- Prism processes XLS → CSV → PostgreSQL `facts` and `entities` tables

#### Resetting the Database (Stage Only)
```bash
# On the droplet - removes all data, next deploy will re-initialize
pm2 stop all
docker compose down -v    # -v removes data volumes
docker compose up -d
pm2 start ecosystem.config.js
# Prism will detect empty DB and start setup flow
```

### Database Backups

#### Manual Backup
```bash
# On the droplet
./scripts/backup-postgres.sh                    # Default: /opt/systema-relica/backups/
./scripts/backup-postgres.sh --keep 14          # Keep last 14 backups
./scripts/backup-postgres.sh --dir /mnt/backups # Custom directory
```

#### Automated Backups (Cron)
```bash
# One-time setup on each droplet
./scripts/setup-backup-cron.sh            # Daily at 2 AM UTC, keep 7
./scripts/setup-backup-cron.sh --keep 3   # Stage: fewer backups
```

#### Restoring from Backup
```bash
# On the droplet
pm2 stop all
./scripts/restore-postgres.sh /opt/systema-relica/backups/systema-relica_20260206_020000.sql.gz
pm2 start ecosystem.config.js
# Redis caches rebuild automatically on Prism startup
```

#### Backup Locations
- Backup files: `/opt/systema-relica/backups/`
- Backup logs: `/opt/systema-relica/logs/backup.log`
- Cron schedule: `crontab -l` (look for `backup-postgres.sh`)

## Architecture

```
┌─────────────────────────────────────────────┐
│          Frontend Layer                     │
│    Viewfinder (React/Vite)                  │
└─────────────────┬───────────────────────────┘
                  │ HTTP/WebSocket
┌─────────────────▼───────────────────────────┐
│          Gateway Layer                      │
│         Portal (API Gateway)                │
└────┬─────┬──────┬──────┬──────┬──────┬─────┘
     │     │      │      │      │      │
┌────▼──┐ ┌▼────┐ ┌▼────┐ ┌▼────┐ ┌▼───┐ ┌▼───┐
│Prism  │ │Arch.│ │Aper.│ │Clar.│ │Shut│ │NOUS│
│System │ │Data │ │Media│ │Sem. │ │Auth│ │ AI │
└───────┘ └─────┘ └─────┘ └─────┘ └────┘ └────┘
     │       │       │       │       │      │
┌────▼───────▼───────▼───────▼───────▼──────▼─┐
│     PostgreSQL     │  Redis  │ File Storage │
└──────────────────────────────────────────────┘
```

### Services

- **Portal**: API gateway and authentication orchestration
- **Archivist**: Data persistence and knowledge graph operations
- **Clarity**: Semantic object mapping and knowledge representation
- **Aperture**: Environment management and media processing
- **NOUS**: AI/ML inference and reasoning (Python)
- **Prism**: System initialization and health monitoring
- **Shutter**: Authentication and security policies

## Project Structure

```
systema-relica/
├── packages/              # TypeScript microservices
│   ├── portal/            # API Gateway
│   ├── archivist/         # Data service
│   ├── clarity/           # Semantic mapper
│   ├── aperture/          # Environment manager
│   ├── prism/             # System coordinator
│   ├── shutter/           # Auth service
│   └── viewfinder/            # Frontend UI
├── packages_py/           # Python services
│   └── nous/              # AI/ML service
├── seed_csv/              # Initial data files
└── docker-compose.yml     # Database containers (postgres, redis)
```

## Contributing

Questions and issues: [GitHub Issues](https://github.com/corpus-relica/systema-relica/issues)

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.

## License

[GNU General Public License](LICENSE) © Corpus Relica
