# Prism

Prism sets Systema Relica up from an empty database ("The System Initializer"). It runs the setup flow Viewfinder's wizard drives:
- creates the first admin user;
- loads the seed library from `seed_xls/`;
- lays the collection foundation;
- has Archivist build its caches and embeddings.

It can also reset the system, and it serves the bulk export on Viewfinder's Settings page.

Prism runs on port 3005 and is reached only through Portal. This README is an overview; [AODF.md](./AODF.md) has the file references and the details.

## What it does

- **Setup.** An xstate machine (`src/setup/setup.machine.ts`) runs the steps in order and broadcasts every change as `setup-status-update`:
  1. check the database;
  2. wait for the admin's credentials;
  3. create the admin;
  4. seed;
  5. build the taxonomy caches;
  6. build the embeddings;
  7. finish.
- **Seeding.** `BatchService` converts each seed workbook to CSV and loads the rows into `facts`:
  - temporary UIDs become permanent ones;
  - `@{N}` tokens in method definitions are filled in;
  - the UID counters run across the whole corpus.
- **The caches are Archivist's.** Prism computes none. It starts Archivist's `taxonomy:rebuild` and `embeddings:backfill` jobs and polls them ([docs/cache-management.md](./docs/cache-management.md)).
- **Reset.** It empties the graph, every Redis database, the environments and the users, then goes back to the start of setup.
- **Export.** It exports facts to CSV or Excel through Archivist, for the Settings page.

## The setup flow

| State | What happens | Next |
|---|---|---|
| `idle` | Waiting. On boot Prism checks the database: if it holds data, the machine goes straight to `setup_complete` | `setup/start` → `checking_db` |
| `checking_db` | Counts rows in `facts` and `entities`. Missing tables count as empty; any other error is an error, never "empty" (#1374) | empty → `awaiting_user_credentials`; data → `setup_complete` |
| `awaiting_user_credentials` | Waits for `setup/create-user` (username at least 4 characters, password at least 8, email) | `creating_admin_user` |
| `creating_admin_user` | Writes the `users` row (bcrypt, `is_admin`) and gets the user an environment from Aperture | `seeding_db`; a duplicate username or email goes back to `awaiting_user_credentials` |
| `seeding_db` | Loads `seed_xls/`, has Archivist push its UID sequences past the loaded UIDs (`uid:calibrate-counters`), creates the collection foundation, and gives each user a personal collection, an environment and settings | `building_caches` |
| `building_taxonomy_cache` | Archivist's `taxonomy:rebuild` job, polled every second | `building_embeddings` |
| `building_embeddings` | Archivist's `embeddings:backfill` job. Never fails setup: without NOUS it ends as skipped | `setup_complete` |
| `setup_complete` | Done | – |
| `error` | Any step that throws lands here, with the message | `setup/start` → `idle` |

The machine lives in memory and starts `idle` on every restart. The boot check (`onApplicationBootstrap`, #1367) moves it to `setup_complete` when the database holds data, and `setup/get-status` waits up to 5 s for that check.

Seeding never runs on a deploy: the droplets already hold data. Stage and prod get their data as dev snapshots (see [docs/deployment.md](./docs/deployment.md)).

## Where it sits

```
Viewfinder ── Portal ── WebSocket :3005 ── Prism ─┬─ PostgreSQL (facts, users, user_settings)
                                                  ├─ Redis (FLUSHALL on reset only)
                                                  ├─ Archivist (UID calibration, collection facts,
                                                  │             cache and embeddings jobs, export)
                                                  └─ Aperture (users' environments)
```

- Portal's routes:
  - `GET /api/prism/setup/status`, which needs no sign-in;
  - `POST /api/prism/setup/start`, `POST /api/prism/setup/create-admin-user`, refused once setup is complete (#1381);
  - `POST /api/prism/debug/reset-system`, which works only when `VITE_DEBUG_SECRET` is set and the request sends it as `x-debug-secret`.

  The WebSocket API, and who Portal lets call each action, is in [docs/websocket-api.md](./docs/websocket-api.md).
- Prism's own REST routes are `GET /`, `GET /status` and `GET /batch/status`, all static. There is no `/health`: the health controller isn't registered.
- nginx has no route to Prism. On the droplets only Portal reaches it.

## Running it

Prism needs PostgreSQL and Redis (`yarn docker:up` from the repo root), plus Archivist and Aperture for setup.

```bash
yarn workspace @relica/prism start:dev    # nest watch, port 3005
```

Settings come from the root `.env`, then the root `.env.local`; exported variables win.

| Variable | Default | Use |
|---|---|---|
| `PRISM_PORT` | `3005` | Port |
| `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `localhost`, `5432`, `postgres`, `password`, `postgres` | The database |
| `POSTGRES_POOL_SIZE` | `20` | Prism's own `pg` pool |
| `REDIS_URL`, `REDIS_PASSWORD` | `redis://localhost:6379`, `redis` | Reset's `FLUSHALL` |
| `ARCHIVIST_HOST`, `ARCHIVIST_PORT` | `localhost`, `3000` | Archivist |
| `APERTURE_HOST`, `APERTURE_PORT` | `localhost`, `3003` | Aperture |
| `PRISM_SEED_XLS_DIR` | `../../seed_xls` | Seed workbooks |
| `PRISM_CSV_OUTPUT_DIR` | `../../seed_csv` | The CSVs a seed writes |
| `PRISM_MIN_FREE_UID`, `PRISM_MIN_FREE_FACT_UID` | `1000000000`, `2000000000` | Where seed-minted entity and fact UIDs start |
| `PRISM_MAX_TEMP_UID` | `1000` | Integers below it in a seed's UID columns are temporary (negatives included) |
| `NODE_ENV` | – | `development` turns on TypeORM logging |

## Seed files

- `seed_xls/` holds:
  - the library: a subset of Gellish, files `000`–`032`, plus the gap closures with Gellish's own fact UIDs, `033`–`035`;
  - Relica's own rows: `099` (methods and individuals), `199`;
  - the Relica-authored curation: `900_…`.
- Prism loads them in sorted file order, from each workbook's first sheet.
- How rows and temporary UIDs work is in [AODF.md](./AODF.md) ("Seed loading").
- The project lore has the rules for editing seed files: what goes before or after `099`, negative temps, and `.xlsx` versus `.xls`.

## Tests

Run these one at a time, at 512 MB:

```bash
yarn workspace @relica/prism test
```

Three suites fail on develop-ts before any test runs, because their test module has no `ArchivistSocketClient`: `setup.service`, `setup.integration` and `websocket.integration`. `system-reset.integration` fails the same way, because its module lacks a `BatchService`. The other suites pass.

## More

- [AODF.md](./AODF.md): how each part works, with file references
- [docs/websocket-api.md](./docs/websocket-api.md): actions, events and Portal's routes
- [docs/cache-management.md](./docs/cache-management.md): what Prism asks Archivist to build
- [docs/deployment.md](./docs/deployment.md): how Prism runs on the droplets
- [Archivist's README](../archivist/README.md): the fact store Prism seeds
