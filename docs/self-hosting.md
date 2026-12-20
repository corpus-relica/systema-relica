# Running your own Relica

The appliance is the one way to run your own instance of Relica, for
evaluation and development while Relica is pre-release: it is not for
production use yet (see [`SECURITY.md`](../SECURITY.md)). It is one Docker
image holding every service (nginx in front, the services under pm2), with its
own Postgres and Redis, published on one port of your machine.

To work on Relica's code instead, use dev mode: see
[Developing Relica](../README.md#developing-relica).
[`docs/deployment.md`](deployment.md) shows a server setup (PM2, nginx with
TLS, DigitalOcean droplets, GitHub Actions) as a worked example.

- **Address:** `http://localhost:8204`, nginx in front of everything,
  published on 127.0.0.1 only.
- **Code:** a built image of one commit of this repository.
- **Postgres and Redis:** containers `relica-appliance-postgres` and
  `relica-appliance-redis`, not published, with their own volumes.
- **Settings:** `~/.config/relica-appliance/appliance.env` (mode 600).

Everything is driven by `docker/appliance/appliance.sh`
(`appliance.sh help` lists its commands). Files: `Dockerfile` (the image),
`compose.yml` (the three containers), `render-nginx.sh` (the nginx site),
`ecosystem.appliance.config.js` (pm2), `migrate.sh` (migrations, recorded),
`appliance.env.example`.

## Requirements

- **Docker** 24 or newer, with Compose v2: Docker Engine on Linux, Docker
  Desktop on macOS and Windows.
- **Memory.** The appliance needs about 3.5 GB at rest (the app's limit is
  3 GB, Postgres 1 GB, Redis 512 MB), and building the image needs about
  4 GB more while it runs. On Docker Desktop, give its VM 12 GB or more
  while building (Settings → Resources → Memory).
- **git, openssl, curl and bash**, and a clone of this repository: the image
  is built from it.
- **One heavy thing at a time.** A build is the whole workspace build (every
  package, the UI included). Don't run it alongside other builds.

Hosts:

- **Linux:** tested end to end on release 0.19.0 (2026-12-17): a fresh
  clone, the build, the first `up` on an empty database, the setup wizard,
  then `upgrade`, `backup` and `status`, with Docker Desktop for Linux.
- **macOS:** expected to work. `appliance.sh` is checked under bash 3.2, the
  version macOS ships, but a full run on a Mac is not yet confirmed.
- **Windows:** only through WSL2, with the repository cloned inside the WSL
  filesystem (not under `/mnt/c`) and Docker Desktop's WSL integration
  turned on. Untested: no full run under WSL2 yet.

## First run

```bash
git clone https://github.com/corpus-relica/systema-relica.git
cd systema-relica
docker/appliance/appliance.sh init                  # env file with fresh secrets
$EDITOR ~/.config/relica-appliance/appliance.env    # optional AI keys, see below
docker/appliance/appliance.sh build                 # builds the checked-out commit
docker/appliance/appliance.sh up
docker/appliance/appliance.sh logs app              # wait for the services to come up
```

`build` builds the commit you have checked out. On a fresh clone that is
`main`, the latest release. To run a particular release, check out its tag
first (`git checkout <tag>`), or name any branch, tag or commit:
`appliance.sh build <ref>`. Only committed files go into the image: if the
checkout has uncommitted changes, `build` says so and builds without them.

The first `up` creates the database and records its migration baseline: a
fresh install's seeds already contain every migration of its version, so
none is run (a release with no migration files records 0). Keep the clone
where it is afterwards: the database container reads `db/init.sql` from it.

Then open `http://localhost:8204` and run the setup wizard. It seeds the
library, builds the taxonomy caches, embeds the corpus (with
`OPENAI_API_KEY`; without it, search answers by name only until
`appliance.sh embeddings backfill`), and makes your admin account last.
Setup is open to anyone who can reach the port until the admin exists,
which is why the port is published on 127.0.0.1 only.

The first seed takes 15–20 minutes with `OPENAI_API_KEY` set, and 10–15
minutes without it, since there are then no embeddings to build. Measured on
a 32-CPU Linux machine (Docker Desktop, its VM given 13.6 GB), each from an
empty database:

- with the key, 16 minutes (release 0.19.0): the seed 7 minutes, the caches
  half a minute, the embeddings 8 minutes;
- without it, 12 minutes: the seed 11½ minutes, the caches half a minute,
  and "Building entity embeddings..." skipped in about 2 seconds.

The seed itself took 7 minutes in one run and 11–13 in others: the first
start of a new image on a new volume is slower.

Then, if you like, run the checks; each prints only mismatches, so no rows
means in sync:

```bash
docker exec relica-appliance-app sh -c \
  'for f in /opt/systema-relica/db/checks/*.sql; do echo "== $f"; \
     PGPASSWORD=$POSTGRES_PASSWORD psql -h postgres -U postgres -X -q -f "$f"; done'
```

## AI keys

All three are optional; Relica runs without any of them, and each switches
on a part of NOUS. They go in `~/.config/relica-appliance/appliance.env`;
leave the ones you don't have empty, since a placeholder counts as a key.

- `ANTHROPIC_API_KEY`: NOUS chat and the document importer. Without it, chat
  and import fail.
- `OPENAI_API_KEY`: meaning search (embeddings) and the definition helper.
  Without it, search answers by name only and Suggest does nothing.
- `TYPESAFE_API_KEY`: the resolve judge and the supertype placer. Without
  it, every verdict is `ambiguous` and every status `review`.

The README's [AI keys](../README.md#ai-keys-all-optional) section has the
details, including what each sends off your machine. After adding a key,
`appliance.sh up` recreates the app with the new settings.

## Day to day

```bash
docker/appliance/appliance.sh status        # containers, pm2 processes, health
docker/appliance/appliance.sh logs [app|postgres|redis]
docker/appliance/appliance.sh psql
docker/appliance/appliance.sh down          # stop; data stays in the volumes
docker/appliance/appliance.sh up            # start the current image again
```

The containers restart with Docker (`restart: unless-stopped`).

## Programs that use it

Give a program `http://localhost:8204` as Relica's address, as you would any
Relica server. To keep each program's writes apart, make it its own account
(the Users page, as admin).

A program that signs in with an API token gets one from the appliance
itself: sign in at `http://localhost:8204` as that account, open
Settings → API Access Tokens → Create Token, and copy the `srt_…` value
(shown once). The README's [API tokens](../README.md#api-tokens) section has
the rest. A token is never admin, even an admin's, so a program that needs
admin actions (defining methods, library edits) signs in with a username and
password instead.

[Getting started](getting-started.md) goes from here to Relica's MCP server
and its SDK.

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
30 3 * * * /path/to/systema-relica/docker/appliance/appliance.sh backup >> ~/relica-appliance/backup.log 2>&1
```

Old backups are not pruned; delete them by hand.

## Upgrading

```bash
git pull                                       # or: git checkout <tag>
docker/appliance/appliance.sh upgrade          # to the checked-out commit
docker/appliance/appliance.sh upgrade <ref>    # or any branch, tag or commit
```

It backs up, builds the commit, shows the dry run of the migrations it
brings, asks, then stops the app, applies them (recording each), and starts
the new image. `appliance.sh` and `compose.yml` run from your checkout, so
upgrade the checkout and the image together, and finish the setup wizard
before the first upgrade. If the new image misbehaves:

```bash
docker/appliance/appliance.sh rollback
```

goes back to the previous image. Migrations are not undone: if one ran,
restore the backup `upgrade` took.

**After a migration.** Some migrations end with "After applying" steps
(`taxonomy:reconcile <uids>`, `embeddings:backfill …`). Those CLIs are
TypeScript run by ts-node, which the image doesn't ship, so the appliance
has its own way to start the same Archivist jobs:

```bash
docker/appliance/appliance.sh taxonomy reconcile <uid…>     # or: taxonomy rebuild
docker/appliance/appliance.sh embeddings backfill [--uids <u,u…> | --collection <uid>]
docker/appliance/appliance.sh embeddings status
```

Each starts the job and follows it to the end. A backfill re-embeds only
what changed, so a full one after any migration is cheap. If one times out,
ask for its status rather than starting it again: the job may still be
running.

**If embeddings failed** (e.g. setup ran before `OPENAI_API_KEY` was set:
Archivist logs `not_configured`, and search answers by name only): add the
key to the env file, `appliance.sh up` (it recreates the app with the new
settings), then `appliance.sh embeddings backfill`.

## What the appliance is not

- Not reachable from other machines: nginx is published on 127.0.0.1.
  Exposing it would need TLS and a look at what is open before the first
  admin exists.
- Not built from your working tree: only committed files, through
  `git archive`. The UI build bakes its whole environment into the bundle,
  so building from a checkout with `.env` files would ship your keys to the
  browser.
