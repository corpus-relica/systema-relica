# Database Migrations

A migration is a SQL script that changes a database that is already running:
its schema, or the facts it holds. A fresh database gets everything from
`db/init.sql` and the seeds in `seed_xls/`, so a migration is only for a
database installed from an earlier ref.

This directory holds no migration yet. The first migration is 040. Every
database is a text install: each UID column is `text COLLATE "C"`, as
`db/init.sql` makes it, and every migration is written for that.

## Writing a migration

- **Name it `NNN_what_it_does.sql`**, numbered on from the highest number
  here, starting at 040. A unit test in Archivist
  (`src/__tests__/fact-history-schema.spec.ts`) fails on a lower number or a
  number used twice.
- **One transaction per file**: the file opens with `BEGIN;` on a line of its
  own and ends with `COMMIT;` on a line of its own, and uses no psql
  meta-command (no `\i`, `\echo`, `\set`). The dry run below relies on both.
- **Idempotent**: a second run changes nothing.
- **A header** says what the migration does, why, which issue it belongs to,
  and whether it is applied before or after the code that needs it (stage
  deploys on every `develop` merge, so say which comes first).
- **A report before the first change**: a `SELECT` that shows what the
  migration will change, so a dry run shows it without changing anything.
- **UIDs are text**: write them as quoted literals (`rel_type_uid = '1146'`),
  take a new one as `nextval('fact_uid_seq')::text` or
  `nextval('entity_uid_seq')::text`, and find "the lowest UID" with
  `ORDER BY length(col), col` (`uidOrderSql` in `@relica/types`). Never use
  `<`, `>`, `BETWEEN`, `MIN` or `MAX` on a UID column: text compares as text,
  so `'1000000000'` sorts before `'730000'`.
- **Change the fresh install too.** A schema migration makes the same change
  in `db/init.sql`. A migration that changes method definitions patches
  `seed_xls/099` the same way. A data migration fixes the seed that made the
  data, when a seed did.

## A fresh install already carries its ref's migrations

A database installed from a ref's `db/init.sql` and seeds already has what
every migration of that ref does, because each migration changed the seeds
and `db/init.sql` with it. Applying them again would do harm: a data
migration's `INSERT` would write its rows a second time. So a fresh install
records them as applied without running them. The appliance does it by
itself on its first `up` (`migrate.sh --baseline-if-fresh`: only when the
database has no migration record and no data). On a ref with no migration
file this records nothing.

## Two tables of facts

`facts` and `fact_history` have the same columns, and `fact_rows` shows both.
A later column change is made on **both tables in the same migration**, and
`fact_rows` is dropped and created again (`SELECT f.*` is expanded when the
view is made, so it would miss the new column). A statement that moves a row
from one table to the other names its columns. `db/init.sql` gets the same
change, and Archivist's `fact-history-schema.e2e.spec.ts` compares a fresh
install from it with a clone of dev.

## After applying a data migration

A migration writes `facts` with plain SQL, so nothing derived from them
follows by itself: not the Redis taxonomy caches, not the embeddings, not the
copies of facts that Aperture's environments hold. Archivist's own writes
announce every change; a migration has to name what it changed:

```bash
yarn workspace @relica/archivist facts:touched --facts <fact uid…> [--entities <uid…>]
```

- `--facts`: every fact the migration inserted, updated or deleted. Each is
  read again: a 1146/1726 fact reconciles the taxonomy caches, the facts are
  re-embedded where their text reads them, environments holding them get them
  as they now read, and a deleted one is dropped from environments.
- `--entities`: things whose facts were deleted, or moved off a 1146/1726
  fact. The fact rows no longer name them, so name them here; each is
  reconciled (with everything below it) and re-embedded.

Write the UIDs in the migration's header, so each environment runs the same
command. A migration that only changes columns no derived store reads needs
nothing, and its header says so. `taxonomy:reconcile` and
`embeddings:backfill` still work on their own (the backfill is also the net
for anything not named, and for NOUS being down).

The command talks to the running Archivist (`ARCHIVIST_URL`, default
`http://localhost:3000`). The release on a droplet has no `scripts/` (it ships
`package.json` and `dist`), so on a droplet run it from a checkout, through an
SSH tunnel to the droplet's Archivist, e.g.
`ssh -N -L 3300:localhost:3000 <droplet>` and
`ARCHIVIST_URL=http://localhost:3300`.

## How to apply a migration

Nothing applies migrations automatically on dev or on a droplet: apply each
one by hand, in order, on every environment that was installed before it.

### Dry run

A file's own `BEGIN;` and `COMMIT;` mean `BEGIN; \i file; ROLLBACK;` would
commit for real. Strip them, drop the temp helpers between files, and end in
`ROLLBACK;`:

```bash
{ echo "BEGIN;"; for f in db/migrations/NNN_*.sql; do echo "\\echo == $f";
  grep -v -E "^(BEGIN|COMMIT);$" "$f"; echo "DISCARD TEMP;"; done; echo "ROLLBACK;"; } |
  docker exec -i postgres psql -X -w -U postgres -d postgres -v ON_ERROR_STOP=1
```

### Local dev

```bash
docker exec -i postgres psql -U postgres -d postgres < db/migrations/NNN_name.sql
```

### The appliance

`docker/appliance/appliance.sh migrate` runs `migrate.sh` in the image, which
records what it applied in the table `appliance_schema_migrations`:

```bash
docker/appliance/appliance.sh migrate --list          # applied and pending
docker/appliance/appliance.sh migrate --dry-run       # all pending, in one transaction, rolled back
docker/appliance/appliance.sh migrate                 # apply every pending migration, in order
docker/appliance/appliance.sh migrate --mark-applied all|<file>...
```

`appliance.sh upgrade` runs the dry run and then the migrations itself. See
`docs/self-hosting.md`.

### A droplet

The deploy artifact does not include `db/`, so copy the file over first (the
Postgres container is named `postgres`):

```bash
scp db/migrations/NNN_name.sql root@<droplet>:/tmp/
ssh root@<droplet> 'docker exec -i postgres psql -U postgres -d postgres < /tmp/NNN_name.sql'
```

## Checking the schema

`docs/dev/text-uid-schema.check.sql` prints one row per problem with the UID
columns, and none when the schema is right:

```bash
docker exec -i postgres psql -U postgres -d postgres < docs/dev/text-uid-schema.check.sql
```

The Archivist E2E template hashes `db/init.sql` and `db/migrations/*.sql`,
and rebuilds itself when any of them changes.
