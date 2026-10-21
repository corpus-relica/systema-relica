# Deploying Prism

Prism runs on the stage and prod droplets under PM2, alongside the other services. It deploys the same way they do. After the first setup its only job on a droplet is to report `setup_complete`: a deploy never seeds.

## How it runs

- **Process:** PM2 app `prism` in `ecosystem.config.js`:
  - `dist/main.js`, working directory `packages/prism`;
  - one instance, `max_memory_restart` 2G;
  - `merge_logs: true`, so log files keep one name across deploys (#1085).
- **Settings:** the ecosystem file loads `.env.stage`, then `.env.local`. The prism entry sets:
  - `NODE_ENV=production`, `PRISM_PORT=3005`;
  - the Postgres and Redis connection, from the env file or the defaults;
  - `PRISM_SEED_XLS_DIR=../../seed_xls`, `PRISM_CSV_OUTPUT_DIR=../../seed_csv`;
  - `ARCHIVIST_HOST`/`ARCHIVIST_PORT`. Aperture falls back to `localhost:3003`.
  - `PORT` and `ARCHIVIST_URL` are set too, but Prism reads neither.
- **Network:**
  - Prism listens on 3005, all interfaces. UFW keeps the port closed from outside (only 22, 80 and 443 are open).
  - nginx has no route to Prism, so the only way in is through Portal (`/api/prism/…` and Portal's WebSocket).

## What a deploy does

The deploy workflows build a release artifact (`scripts/ci/build-release.sh`) and run `scripts/deploy-cd-artifact.sh` on the droplet:
- `deploy-stage.yml` runs on every merge to develop-ts;
- `deploy-prod.yml` runs on every merge to main.

1. The artifact carries the built `dist/`, `ecosystem.config.js`, `config/` and `seed_xls/`. It does not carry `db/`: migrations are applied by hand ([db/migrations/README.md](../../../db/migrations/README.md)).
2. `seed_csv` becomes a symlink to `/opt/systema-relica/shared/seed_csv`, so the CSVs Prism writes survive releases.
3. Every app is deleted and started again from `ecosystem.config.js`: archivist, clarity2, aperture, shutter, prism, portal and nous.
4. When Prism starts, its boot check reads the setup record (`setup_state`, #1382), finds data with no unfinished setup, and reports `setup_complete`. A database from before the record has no row and counts as set up.

`scripts/deploy-rollback.sh` restarts the apps from an earlier release the same way.

## Getting data onto a droplet

The droplets' graphs are snapshots of dev; they are never seeded by Prism there.
- `systema-relica-ctx/scripts/snapshot-push.sh <stage|prod> <snapshot|latest|fresh>` uploads a snapshot.
- It restores the snapshot with `scripts/import-environment.sh`, stopping PM2 apps before and starting them after.
- It restores the whole database (users, settings and environments as well as the graph) and, where the Redis versions allow, Redis.

Deploy the code first, then the data. Shutter's TypeORM `synchronize` makes the running Shutter's entities authoritative, so a newer database restored under an older Shutter loses columns that Shutter doesn't know on its next start.

## First setup on a new machine

On an empty database:

1. Start PostgreSQL and Redis.
2. Create the schema from `db/init.sql`. The local `docker-compose.yml` runs it on an empty volume.
   - Prism doesn't create the graph's tables: without them, setup stops at its database check with "The facts and entities tables are missing: apply db/init.sql first".
   - It already carries every schema migration.
   - Migrations that change data also change the seed files, so a fresh seed needs no migrations ([db/migrations/README.md](../../../db/migrations/README.md)).
3. Start the services: Shutter, Archivist, Aperture, Clarity2, NOUS, Prism, then Portal.
4. Open Viewfinder. It finds setup not done and shows the wizard. Enter the admin's username, email and password; Prism then seeds and has Archivist build the caches and embeddings.

If NOUS has no API key, the embeddings step is skipped. Run `yarn workspace @relica/archivist embeddings:backfill` once NOUS is ready.

## Checking it

```bash
pm2 status prism
pm2 logs prism --lines 100
curl -s localhost:3005/status                  # static "operational"
curl -s localhost:3005/health                  # {status, services: {postgres}}: Postgres reachable
curl -s localhost:2204/api/prism/setup/status  # the setup status, through Portal
```

## Reset

A reset empties the graph, Redis, the environments and the users. On a droplet that's the whole system: never run it there.
- Portal's route `POST /api/prism/debug/reset-system` works only when `VITE_DEBUG_SECRET` is set.
- The request must also send it as `x-debug-secret`.
