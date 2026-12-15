# Prism

Prism sets Systema Relica up from an empty database ("The System Initializer"). It runs the setup flow Viewfinder's wizard drives:
- asks for the first admin's details;
- loads the seed library from `seed_xls/`;
- lays the collection foundation;
- has Archivist build its caches and embeddings;
- has Shutter make the admin, like any other account.

It can also reset the system, and it serves the bulk export on Viewfinder's Settings page.

Prism runs on port 3005 and is reached only through Portal. This README is an overview; [AODF.md](./AODF.md) has the file references and the details.

## What it does

- **Setup.** An xstate machine (`src/setup/setup.machine.ts`) runs the steps in order and broadcasts every change as `setup-status-update`:
  1. check the database;
  2. wait for the admin's credentials;
  3. seed;
  4. build the taxonomy caches;
  5. build the embeddings;
  6. have Shutter make the admin;
  7. finish.

  The admin is made last because an account's collection and person are facts whose kinds come from the library (#1382). A record in Postgres (`setup_state`) says whether a setup started and never finished.
- **Seeding.** `BatchService` converts each seed workbook to CSV and loads the rows into `facts`:
  - every UID cell is read by its shape, as text: temporary UIDs become permanent ones, other UIDs and `#` numbers (`#34E-1`) load as written, an empty collection is global, and anything else (`0`, a leading zero, a misspelt `#` number, text) stops the run with the file, row and column (#34);
  - `@{N}` tokens in method definitions are filled in;
  - the UID counters run across the whole corpus;
  - a broken file or row stops the run, naming the file and the row or column: a missing column, a file with no data rows, an empty fact, left, right or relation UID, a fact UID used twice, a failed insert (#15). Nothing is inserted until every file is checked, and the log reports rows read, loaded and refused per file. Blank rows inside the data are skipped and counted.
- **The caches are Archivist's.** Prism computes none. It starts Archivist's `taxonomy:rebuild` and `embeddings:backfill` jobs and polls them ([docs/cache-management.md](./docs/cache-management.md)).
- **Reset.** It empties the graph (with its embeddings and the setup record), every Redis database, the environments and the users, then goes back to the start of setup. The UID sequences are kept, so no UID is handed out twice.
- **Export.** It exports facts to CSV or Excel through Archivist, for the Settings page.

## The setup flow

| State | What happens | Next |
|---|---|---|
| `idle` | Waiting. On boot Prism reads the setup record: a finished setup (or data from before the record) goes straight to `setup_complete`, one that never finished to `error` | `setup/start` → `checking_db` |
| `checking_db` | Reads the setup record. A setup that never finished is emptied (as Reset does) first. Any error is an error, never "empty" (#1374) | empty → `awaiting_user_credentials` (or `seeding_db` with the details still held); data → `setup_complete` |
| `awaiting_user_credentials` | Waits for `setup/create-user`, which is refused with the reason unless the username has at least 4 characters, the email is valid and the password has at least 8. Prism holds the details in memory until the end | `seeding_db` |
| `seeding_db` | Records that setup started, loads `seed_xls/`, has Archivist push its UID sequences past the loaded UIDs (`uid:calibrate-counters`) and creates the collection foundation | `building_caches` |
| `building_taxonomy_cache` | Archivist's `taxonomy:rebuild` job, polled every second | `building_embeddings` |
| `building_embeddings` | Archivist's `embeddings:backfill` job. Never fails setup: without NOUS it ends as skipped | `creating_admin_user` |
| `creating_admin_user` | Shutter's loopback-only `api/internal/first-admin` makes the account (user, personal collection, person, environment, owned default), then the setup record is marked complete | `setup_complete` |
| `setup_complete` | Done | – |
| `error` | Any step that throws lands here, with the message. The wizard shows it with a Try again button | `setup/start` → `checking_db` |

The machine lives in memory and starts `idle` on every restart. The boot check (`onApplicationBootstrap`, #1367) reads the setup record, and `setup/get-status` waits up to 5 s for that check. It never resumes a setup by itself: Try again does.

Seeding never runs on a deploy: the droplets already hold data. Stage and prod get their data as dev snapshots (see [docs/deployment.md](./docs/deployment.md)).

## Where it sits

```
Viewfinder ── Portal ── WebSocket :3005 ── Prism ─┬─ PostgreSQL (facts, setup_state; Shutter's
                                                  │              tables emptied on reset)
                                                  ├─ Redis (FLUSHALL on reset only)
                                                  ├─ Archivist (UID calibration, collection facts,
                                                  │             cache and embeddings jobs, export)
                                                  ├─ Shutter (HTTP on loopback: setup's admin)
                                                  └─ Aperture (environments emptied on reset)
```

- Portal's routes:
  - `GET /api/prism/setup/status`, which needs no sign-in;
  - `POST /api/prism/setup/start`, `POST /api/prism/setup/create-admin-user`, refused once setup is complete (#1381);
  - `POST /api/prism/debug/reset-system`, which works only when `VITE_DEBUG_SECRET` is set and the request sends it as `x-debug-secret`.

  The WebSocket API, and who Portal lets call each action, is in [docs/websocket-api.md](./docs/websocket-api.md).
- Prism's own REST routes are `GET /` (the route list), `GET /status` and `GET /batch/status` (static), and `GET /health`, which checks Postgres.
- nginx has no route to Prism. On the droplets only Portal reaches it.

## Running it

Prism needs PostgreSQL and Redis (`yarn docker:up` from the repo root), plus Archivist, Aperture and Shutter for setup.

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
| `SHUTTER_HOST`, `SHUTTER_PORT` | `localhost`, `3004` | Shutter, which makes setup's admin |
| `PRISM_SEED_XLS_DIR` | `../../seed_xls` | Seed workbooks |
| `PRISM_CSV_OUTPUT_DIR` | `../../seed_csv` | The CSVs a seed writes |
| `PRISM_MIN_FREE_UID`, `PRISM_MIN_FREE_FACT_UID` | `1000000000`, `2000000000` | Where seed-minted entity and fact UIDs start |
| `PRISM_MAX_TEMP_UID` | `1000` | Positive whole numbers below it in a seed's UID columns are temporary, and so is any negative one; `0` is refused (#34) |
| `NODE_ENV` | – | `development` turns on TypeORM logging |

## Seed files

- `seed_xls/` holds:
  - the library: a subset of Gellish, files `000`–`032`, plus the gap closures with Gellish's own fact UIDs, `033`–`035`;
  - Relica's own rows: `099` (methods and individuals), `199`;
  - the Relica-authored curation: `900_…`.
- Prism loads them in sorted file order, from each workbook's first sheet.
- How rows and temporary UIDs work is in [AODF.md](./AODF.md) ("Seed loading").
- The rules for editing seed files (what goes before or after `099`, negative temps, `.xlsx` versus `.xls`) are in [AODF.md](./AODF.md) ("Seed loading").

## Tests

Run them one at a time, at 512 MB:

```bash
NODE_OPTIONS='--max-old-space-size=512' yarn workspace @relica/prism test --runInBand
```

Every suite passes. Setup's specs build `SetupService` directly with stubs; [AODF.md](./AODF.md) ("TESTING") lists them.

## More

- [AODF.md](./AODF.md): how each part works, with file references
- [docs/websocket-api.md](./docs/websocket-api.md): actions, events and Portal's routes
- [docs/cache-management.md](./docs/cache-management.md): what Prism asks Archivist to build
- [docs/deployment.md](./docs/deployment.md): how Prism runs on the droplets
- [Archivist's README](../archivist/README.md): the fact store Prism seeds
