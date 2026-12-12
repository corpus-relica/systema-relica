# The appliance: a local Relica for dogfooding

A second, long-lived Relica on the dev machine (#1409), kept apart from the
nest-watched dev stack, for running real applications (Sightcone,
relica-mcp) against. It runs the same release artifact as stage and prod,
laid out like a droplet, so using it also tests the deploy path.

| | Dev stack | Appliance |
|---|---|---|
| Address | Viewfinder dev server, Portal on `localhost:2204` | `http://localhost:8204` (nginx in front of everything) |
| Code | your working tree, nest watch | a built image of one git ref (default `origin/main`) |
| Postgres / Redis | containers `postgres`, `redis` on 5432/6379 | containers `relica-appliance-postgres`, `relica-appliance-redis`, not published |
| Data | whatever dev holds | its own volumes, from a fresh setup |
| Settings | `.env.local` | `~/.config/relica-appliance/appliance.env` (mode 600) |

Everything is driven by `docker/appliance/appliance.sh`. Files:
`Dockerfile` (the image), `compose.yml` (the three containers),
`render-nginx.sh` (plain-http site from `config/nginx/systema-relica.conf`),
`ecosystem.appliance.config.js` (pm2: the droplets' ecosystem + nginx),
`migrate.sh` (migrations, recorded), `appliance.env.example`.

## Before the first run

- **Docker Desktop's memory.** The appliance runs in Docker Desktop's VM:
  about 3.5 GB at rest (app limit 3 GB, Postgres 1 GB, Redis 512 MB), and
  the image build needs about 4 GB more while it runs. With the VM at its
  8 GB default and other containers running, raise it (Docker Desktop →
  Settings → Resources → Memory) to 12 GB or more.
- **One heavy thing at a time.** A build is the whole workspace build
  (`yarn install` + every package, viewfinder included). Don't run it while
  tests or other builds run.

## First run

```bash
docker/appliance/appliance.sh init          # env file with fresh secrets
$EDITOR ~/.config/relica-appliance/appliance.env   # optional AI keys, see below
docker/appliance/appliance.sh build         # origin/main; or a branch/tag/sha
docker/appliance/appliance.sh up <sha>      # the sha `build` printed
docker/appliance/appliance.sh logs app      # wait for the services to come up
```

The AI keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `TYPESAFE_API_KEY`) are
all optional; leave the ones you don't have empty. The README's
[AI keys](../../README.md#ai-keys-all-optional) section says what each adds
and what happens without it.

Then open `http://localhost:8204` and run the setup wizard. It seeds the
library, builds the taxonomy caches, makes your admin account, and embeds
the corpus (needs `OPENAI_API_KEY`; without it, search answers by name only
until `appliance.sh embeddings backfill`). Setup is open to anyone who can reach the port until the
admin exists, which is why the port is published on 127.0.0.1 only.

**Then set the migration baseline.** A fresh setup is built from the
seeds of the image's ref, and the seeds already carry every migration of
that ref (method migrations patch `seed_xls/099` too; data migrations fix
data a fresh install never had). So record them all as applied and run
none:

```bash
docker/appliance/appliance.sh migrate --mark-applied all
```

Since #29 a fresh install holds text UIDs, and migrations 001 to 039 were
written for bigint UIDs: `migrate` and `migrate --dry-run` refuse them on
such an install and say to mark them applied (`db/migrations/README.md`, "A
text install"). An appliance set up before #29 (bigint UIDs) still applies
and dry-runs them as before; it moves to text by being set up again, not by
a migration.

Applying them anyway did harm, not good, when it was still possible: on a
fresh seed the dry run showed 007, 014 and 034 finding nothing to fix, while 013 added a second
mount of `show` (which 019 then moved onto the one the seed already has)
and flagged `createOccurrence` for a hand check. Done once on 2026-10-23
for #1409; if a later ref's dry run reports real changes on a fresh
install, that migration is missing from the seeds: fix the seed.

Then run the checks; each prints only mismatches, so no rows means in
sync (the three content checks printed none on 2026-10-23; #29 added
`text-uid-schema.check.sql`, which prints none on an install made since):

```bash
docker exec relica-appliance-app sh -c \
  'for f in /opt/systema-relica/db/checks/*.sql; do echo "== $f"; \
     PGPASSWORD=$POSTGRES_PASSWORD psql -h postgres -U postgres -X -q -f "$f"; done'
```

## Day to day

```bash
docker/appliance/appliance.sh status        # containers, pm2 processes, health
docker/appliance/appliance.sh logs [app|postgres|redis]
docker/appliance/appliance.sh psql
docker/appliance/appliance.sh down          # stop; data stays in the volumes
docker/appliance/appliance.sh up            # start the current image again
```

The containers restart with Docker Desktop (`restart: unless-stopped`).

## Pointing applications at it

Make an account for each application on the appliance (Viewfinder, or the
Users page as admin), then:

- **relica-mcp:** `RELICA_BASE_URL=http://localhost:8204` with that
  account's `RELICA_USERNAME`/`RELICA_EMAIL` and `RELICA_PASSWORD` (or
  `RELICA_API_TOKEN`). Register it as a second MCP server rather than
  repointing the dev one.
- **Sightcone:** its Relica base URL set to `http://localhost:8204`.

API tokens are made on Viewfinder's Settings page, which until #1410 calls
Shutter at `localhost:3004` directly, i.e. your dev Shutter, and fails. The
same goes for the default-collection picker. Until #1410 is in the
appliance's image, use username and password.

## Backups

```bash
docker/appliance/appliance.sh backup        # → ~/relica-appliance/backups/
docker/appliance/appliance.sh restore <file>
```

A backup is one tarball: a Postgres dump and Redis's RDB (the taxonomy
caches are authoritative, so they travel with the data). `restore` takes a
backup of the current data first, stops the app, and puts both back.
`upgrade` always takes one.

For a nightly backup, a crontab line:

```
30 3 * * * /home/marc/Relica/dev/systema-relica/docker/appliance/appliance.sh backup >> ~/relica-appliance/backup.log 2>&1
```

Old backups are not pruned; delete them by hand.

## Upgrading

```bash
docker/appliance/appliance.sh upgrade                 # to origin/main
docker/appliance/appliance.sh upgrade v0.19.0         # or any ref
```

It backs up, builds the ref, shows the dry run of the migrations the new ref
brings, asks, then stops the app, applies them (recording each), and starts
the new image. If the new image misbehaves:

```bash
docker/appliance/appliance.sh rollback
```

goes back to the previous image. Migrations are not undone: if one ran,
restore the backup `upgrade` took.

**After a migration.** Some migrations end with "After applying" steps
(`taxonomy:reconcile <uids>`, `embeddings:backfill …`). Those CLIs are
TypeScript run by ts-node, which the release artifact doesn't ship, so the
appliance has its own way to start the same Archivist jobs:

```bash
docker/appliance/appliance.sh taxonomy reconcile <uid…>     # or: taxonomy rebuild
docker/appliance/appliance.sh embeddings backfill [--uids <u,u…> | --collection <uid>]
docker/appliance/appliance.sh embeddings status
```

Each starts the job and follows it to the end. A backfill re-embeds only
what changed, so a full one after any migration is cheap.

**If embeddings failed** (e.g. setup ran before `OPENAI_API_KEY` was set:
Archivist logs `not_configured`, and search answers by name only): add the
key to the env file, `appliance.sh up` (it recreates the app with the new
settings), then `appliance.sh embeddings backfill`.

## What the appliance is not

- Not reachable from other machines: nginx is published on 127.0.0.1.
  Exposing it would need TLS and a look at what is open before the first
  admin exists.
- Not a copy of dev: it starts from a fresh setup, and its backups are not
  dev's snapshots (`scripts/export-environment.sh`); `restore` takes only
  its own.
- Not built from your working tree: only committed refs, through
  `git archive`. The viewfinder build bakes its whole environment into the
  bundle (`vite.config.ts` `define`), so building from a checkout with
  `.env` files would ship your keys to the browser.
