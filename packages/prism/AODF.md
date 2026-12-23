# SERVICE: PRISM - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: prism
- **Package Path**: packages/prism/
- **Namespace**: @relica/prism
- **Primary Role**: Sets the system up from an empty database. It seeds the library, lays the collection foundation, has Archivist build its caches and has Shutter make the first admin. It also resets the system and serves the bulk export.
- **Mental Model**: "The System Initializer"

## INTEGRATION POINTS
- **WebSocket Actions** (`src/websocket/websocket.gateway.ts`, contract `websocket-contracts/src/services/prism.ts`):
  - `setup/get-status` → `handleGetSetupStatus` (80): the status, after the boot check (waits up to 5 s)
  - `setup/start` → `handleStartSetup` (92): sends `START_SETUP`
  - `setup/create-user` → `handleCreateUser` (107): sends the credentials. It checks them first and refuses with the reason (see Credentials), and refuses outside `awaiting_user_credentials`.
  - `setup/reset-system` → `handleResetSystem` (138): see RESET
  - `cache/rebuild` → `handleRebuildCache` (154): starts a taxonomy rebuild in the background (one at a time); Portal lets only admins call it (#1381)
  - `cache/get-status` → `handleGetCacheStatus` (183): `CacheRebuildStatus`
  - `user:startBulkExport`, `user:getExportCreators`, `user:getExportFactTypes`, `user:getExportPreview`, `user:validateGelQuery` (212-409): export, called by Portal WS, which builds the scope from the session (see EXPORT)
  - `:relica.app/heartbeat` (65), `health` (411), `ping` (416): static answers
- **Events**: `setup-status-update`, `cache-status-update`, both sent as `{type, data}` (196-210). Portal re-broadcasts both to every client (`portal/src/shared/services/prism-websocket-client.service.ts`).
- **REST Endpoints**:
  - `GET /` (the route list) and `GET /status` (static "operational"), `app.controller.ts`;
  - `GET /health` (`health/health.controller.ts`): `{status: "healthy" | "unhealthy", services: {postgres}, timestamp}` from `PostgresService.healthCheck` (`SELECT 1`). It answered 404 until #1383, which registered the controller;
  - `GET /batch/status` (`batch/batch.controller.ts`), static.

  `app.service.spec.ts` checks that `GET /` lists only routes Prism serves.
- **Callers**: Portal only (`PrismSocketClient`). Its REST routes are under `api/prism/setup` (`portal/src/prism/prism.controller.ts`) plus `POST api/prism/debug/reset-system` (`portal/src/system/system.controller.ts`, `DebugSecretGuard`). nginx has no Prism location. Portal decides who may call what (#1381): setup actions only until setup is complete, the rebuild for admins, export scoped by the session (docs/websocket-api.md, "Authentication").
- **Dependencies**:
  - PostgreSQL: `facts`, `entities`, `setup_state`; Shutter's `users`, `user_settings` and tokens only to empty them on reset.
  - Redis: only `FLUSHALL` on reset.
  - Archivist: UID calibration, collection facts, the taxonomy and embeddings jobs, export queries.
  - Shutter: `POST api/internal/first-admin` over HTTP on loopback (`SHUTTER_HOST`/`SHUTTER_PORT`), which makes setup's admin (#1382).
  - Aperture: clearing environments on reset.
- **Data Stores**: PostgreSQL through two routes:
  - a TypeORM connection (`synchronize: false`) used only for `User`, to empty Shutter's tables on reset;
  - its own `pg` Pool (`database/postgres.service.ts`, min 5, max `POSTGRES_POOL_SIZE`) for seeding, the setup record and reset.

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: `src/main.ts`. Port `PRISM_PORT` (3005), on `127.0.0.1` unless `PRISM_BIND_HOST` or `BIND_HOST` names another address (`bindHostOf`, #95), socket.io through `IoAdapter`, REST CORS `{origin: true, credentials: true}`.
- **Gateway**: `PrismWebSocketGateway` (`src/websocket/websocket.gateway.ts`), built with `BaseGateway.createGatewayConfig()` (CORS `*`, websocket transport, connection-state recovery). It has no authentication.
- **Key Services**:
  - `SetupService`: `src/setup/setup.service.ts`, which runs the machine's activities (`processState`, 282-332)
  - `ShutterClient`: `src/setup/shutter.client.ts`, setup's one call to Shutter
  - setup machine: `src/setup/setup.machine.ts` (xstate v5)
  - `BatchService`: `src/batch/batch.service.ts`, the seed loader
  - `gellish:import`: `src/gellish-import/` (`cli.ts`, `importer.ts`), a release into seed files (#18)
  - `PostgresService`: `src/database/postgres.service.ts`. At boot it creates `setup_state` (#1382). `facts` and `entities` come only from `db/init.sql`: Prism created them too until #1383, a partial copy without the indexes and the UID sequences the system needs.
  - `UsersService`: `src/database/users/users.service.ts`, which only empties Shutter's tables on reset
  - `CacheService`: `src/cache/cache.service.ts`, which starts and polls Archivist's jobs and runs `FLUSHALL` on reset
  - `ExportService`, `ExcelExportService`, `GelQueryService`: `src/export/`
- **Archivist socket**: one. `ArchivistSocketClient` is provided only by `ServicesModule` (`src/services/services.module.ts`), which `CacheModule`, `SetupModule` and `ExportModule` import; a module that lists the client as its own provider opens another socket (Prism had three until #1383; `services.module.spec.ts` checks). Setup also opens one socket to Aperture.

## SETUP FLOW
- **States** (`setup.machine.ts`), in order:
  1. `idle`
  2. `checking_db`
  3. `awaiting_user_credentials`
  4. `seeding_db`
  5. `building_caches`:
     1. `building_taxonomy_cache`
     2. `building_embeddings`
     3. `building_caches_complete`
  6. `creating_admin_user`
  7. `setup_complete`, which is final

  - The admin is asked for first and made last (#1382): an account's collection and person are facts whose kinds come from the library and the foundation.
  - `error` goes to `checking_db` on `START_SETUP` (the wizard's Try again).
- **Setup record** (#1382): `setup_state`, one row (`started_at`, `completed_at`), in `db/init.sql` and created by `PostgresService` at every boot.
  - `markSetupStarted` when seeding starts (the first write, reached only from an empty database); `markSetupComplete` once Shutter has made the admin.
  - `inspectSetup` (`postgres.service.ts:190`): a started record with no `completed_at` is `unfinished`, whatever the tables hold; otherwise `isDatabaseEmpty` answers `empty` or `complete`; it counts `facts`, `entities` and `fact_history` (#1453), and a missing one of them is an error. Data with no record (set up before #1382) is `complete`.
  - A database without `facts` or `entities` is a failed check that names them (`missingTablesMessage`: "The facts table is missing: apply db/init.sql first"), never `empty` (#1383): as empty, setup would start and every seed row would fail.
  - It throws when it can't check (#1374). A new caller must never read a failure as empty or complete.
- **Boot check** (#1367): `onApplicationBootstrap` runs `checkForExistingSetup` (121-136) on `inspectSetup`.
  - `complete` sends `BOOT_FOUND_DATA` (`idle → setup_complete`).
  - `unfinished` sends `BOOT_FOUND_UNFINISHED` (`idle → error`, "Setup didn't finish. Press Try again …"). It never resumes by itself.
  - `empty`, or a failed check, stays `idle`.
  - It runs in `onApplicationBootstrap`, never `onModuleInit`, because Postgres isn't connected yet in `onModuleInit`.
  - Its result goes to the setup actor the check started with. A reset during the check starts a new actor, which must stay idle.
- **DB check** (`checkDatabaseActivity`, 352-377), on `inspectSetup`:
  - `complete` → `setup_complete`.
  - `unfinished`: it empties what that setup wrote, as Reset does (`emptySystem`; any failure is an error and nothing loads), then answers empty. A setup only starts on an empty database, so everything there is that setup's, the admin included: the admin is made just before the record is marked complete, so a crash in between leaves it behind, and Shutter would refuse every retry.
  - empty → `seeding_db` when the machine still holds credentials (a Try again in the same run), else `awaiting_user_credentials` (after a restart they're gone).
  - a failed check → `error`, "Database check failed: <reason>" (e.g. the missing tables); Try again checks again.
- **Credentials** (`submitCredentials` 794-806, `validateCredentials` 418-452): checked when sent, so the form shows the reason: username at least 4 characters, an email that passes `isEmail` (as Shutter's DTO checks it), password at least 8. Refused outside `awaiting_user_credentials`.
  - Held in the machine's context, in memory only, until the admin is made, then dropped. The logs redact the password (`loggable`, `sendEvent`).
- **Seeding** (454-487): marks the record started, then `BatchService.seedDatabase`.
  - It skips when the database holds data.
  - A refused seed run sends `ERROR` with the loader's own message ("Database seeding failed: Seed file …, row …: …"), even when earlier files loaded (#15); Try again empties what loaded, since the record says the setup is unfinished.
- **Foundation** (497-535, inside `seeding_db`), in order:
  1. Archivist `uid:calibrate-counters` pushes the UID sequences past the seed's UIDs.
  2. "personal collection of facts" (1146 → 970178) and "public fact collections" (1225 → 1330) are created via `fact:create`.
  3. 1227 membership facts are written for every collection classified directly as 970178.
  - Writes describe the caller as `SYSTEM_SETUP_SCOPE` (an admin that sees no collection: global only). A membership fact also names the one collection it publishes in `visibleCollections`, because Archivist lets an admin publish only a collection they can see (#182). These facts go through `fact:create`, which runs no Submit check, since the library's own facts are still loading.
  - UIDs are text (#34): every query binds them as parameters (a text column refuses `rel_type_uid = 1146`), and the step that rewrote collection 0 to NULL is gone (the loader refuses 0; an empty collection is NULL).
- **Taxonomy** (732-744): `CacheService.buildTaxonomyCache`.
  - It starts Archivist's `taxonomy:rebuild-start` and polls `taxonomy:rebuild-status` every second.
  - Anything but `complete` sends `ERROR`.
  - It fails at once when the Archivist socket isn't connected.
- **Embeddings** (751-760): `buildEmbeddings` starts `embeddings:backfill-start` and polls while the job is `running` or `waiting`. A failure sends `EMBEDDINGS_SKIPPED`; it never fails setup.
- **Admin user** (`createAdminUserActivity`, 384-411), the last step:
  - `ShutterClient.createFirstAdmin` calls Shutter's loopback-only `POST api/internal/first-admin`, which makes the account exactly as `POST /api/users` does (user, personal collection, person named after the username, environment, settings owning the default; rolled back on failure) and refuses once any account exists.
  - Then `markSetupComplete`, then `USER_CREATION_SUCCESS`.
  - A refusal, or no answer within 60 s, sends `ERROR` with Shutter's reason; Try again runs setup again.
  - Prism no longer writes Shutter's tables (only reset empties them).
- **Status** (`formatStateForClient`, 164-198):
  - Shape: `{status, stage, message, progress, error, timestamp}`, broadcast on every transition.
  - `progress` is 0–100 in every state, 0 in `error` (#1383). `setup.status.spec.ts` checks every machine state against the contract's `SetupStatusSchema`.

## SEED LOADING (BatchService)
- **The library seeds are generated** (#18): `yarn workspace @relica/prism gellish:import <release> <out dir> [--relica-from seed_xls]` (`src/gellish-import/`) turns Gellish's CSV release into `.xlsx` files the loader reads as written (no temps, UIDs and dates converted), plus `950_gellish 2020 import - moved and added rows (#18).xlsx`, and logs every change. Hand decisions for a release live in `src/gellish-import/corrections.ts`. See `docs/dev/gellish-import.md`.
- **Flow**: `seedDatabase` → `prepareSeedFiles` → `xlsToCsv` per file, in sorted order → CSVs in `PRISM_CSV_OUTPUT_DIR` → every file checked → entities, then facts, into Postgres, file by file.
- **Reading a workbook**:
  - first sheet only;
  - simple `=$H$1` formulas are resolved, and saved formula results are taken, never recomputed;
  - three header rows, with the column ids on row 2, so the first data row is row 4: every message gives a row by the spreadsheet's own number (#15);
  - a blank row inside the data is skipped and counted (`blankRows`, the rule "blank row"), however many come together; the rows after it load. Blank rows at the end of the sheet are ignored. (The loader used to stop reading after 10 blank rows in a row; `rowsAfterBlankRun10` counts the rows it would have dropped.)
- **UID cells are read by SHAPE, as text** (`classifySeedUidCell`, `src/batch/seed-uid.ts`, #34; `docs/dev/uid-predicates.md` "In the seed loader"):
  - empty stays empty: an empty collection (50) is NULL, no collection, global;
  - 1 to `PRISM_MAX_TEMP_UID` - 1 (1000), or any negative number, is a temp;
  - other digits, and a `#` number in its one form (`#34E-1`, MDR-003), pass through as written; `#5` is never temp 5;
  - anything else fails the whole run with `SeedRowRefusedError`, naming file, row and column: `0`, `-0`, a leading zero, a `#` number not in its one form (with the form meant), other text. Columns 19, 69 and 71 are checked the same way, never mapped.
  - The mapped columns are fact 1, lh 2, rh 15, rel 60, collection 50, uom 66 and successor 67. Seed temps are the files' own scheme, never `isTempUid` (1–99).
- **Temp UIDs are FILE-LOCAL**:
  - A temp is remapped to a permanent UID.
  - The temp→permanent mappings reset per file, so temp 600 in two files names two different entities (#790).
  - New seed blocks use negative temps, `-(issue×1000+n)` (#939).
- **Counters are CORPUS-WIDE**: one `nextFreeUid`/`nextFreeFactUid` pair (entities from 1e9, facts from 2e9) runs across all files, so allocations never overlap (#790).
- **Where a new seed row goes**, because of those counters: a temp in a file that sorts before `099` renumbers everything the later seed files mint. So a file before `099` holds only Gellish rows with their own fact UIDs, and Relica-authored rows go in a file sorting after `199` (a `900_…` file), with negative temps. Relica's facts never get hand-picked UIDs.
- **Seed files are `.xlsx`, never `.xls`**: SheetJS's `.xls` writer cuts every string cell at 255 characters, and LibreOffice saves a formula's text result as 0 there. The loader reads both formats, so an `.xls` left beside its replacement loads twice.
- **`@{N}` tokens**:
  - Only method-definition rows (rel 1225, `rh_object_name` "Relica method definition") are scanned.
  - `@{N}` in their `full_definition` becomes the permanent UID of temp N, which must come from an EARLIER row of the SAME file. The token is looked up by its text; a `#` number named in a body stays as written.
  - An unknown token throws `TokenSubstitutionError` and aborts the whole seed.
  - Prose definitions pass through unchanged (#790).
- **A broken file or row fails the run, never silently** (#15). Nothing is inserted until every file is converted and checked; the problems the files show are reported together, in one `SeedLoadError` (up to 10 in its message, all in the log), each naming the file and the row or column:
  - a file that can't be read, or has no data rows;
  - a column of `SEED_REQUIRED_COLUMNS` (`src/batch/seed-columns.ts`, also the Gellish import's list) the file doesn't have;
  - a row with an empty fact (1), left object (2), relation (60) or right object (15) UID (`SEED_ESSENTIAL_UID_COLUMNS`);
  - a fact UID an earlier row of the run already has, naming both rows.
  The refusals of #34 (UID cells), #1452 (statuses) and #790 (`@{N}` tokens) still stop the run at the first one, and so does a row that can't be read for any other reason (`processRow` returns null only for a blank row).
- **Loading**:
  - Entities go in as placeholder rows (`Entity_<uid>`), each once per file, `ON CONFLICT (uid) DO NOTHING`: an entity an earlier file inserted is counted as already present (the rule "entity already present"), never as loaded or refused. The `entities` table is written only here.
  - Facts go in one row at a time, `ON CONFLICT (fact_uid) DO NOTHING`, and the insert's row count is read: 0 means the fact UID is already taken in the database, which refuses the run; it is never counted as loaded. A failed insert refuses the run with the database's reason. Rows loaded before a refusal stay; Try again empties them.
  - Role columns are always null, and `approval_status` defaults to `"pending"`.
  - Columns 9 and 10 load only when the cell is a calendar day (`dateOrBlank`, #1452), passed as the day at UTC midnight (#1453); a seed row with status replaced, history or deleted fails the run (#1452); column 67 maps temp successors through the fact mappings.
- **The report** (`statistics.files`, `SeedFileReport`, logged one line per file, for a refused run too): rows read, facts loaded, rows refused, blank rows skipped, rows after a 10-blank run, entities inserted and already present; `statistics.totals` sums them. A run succeeds only when every row read loaded.
- **Checking the real seeds**: `SEED_REAL_FILES=1 NODE_OPTIONS='--max-old-space-size=1024' yarn workspace @relica/prism test src/batch/__tests__/seed-real-files.spec.ts` runs the loader over `seed_xls/` against a stub of Postgres and expects every row of every file loaded, none refused (on its own, at 1024 MB: the largest workbook takes ~360 MB to read).

## RESET
`resetSystem` (`setup.service.ts:853-894`) starts a new setup actor (`idle`, with no boot check), then `emptySystem` (815-851) runs every step even if one fails, and reports the failures. Environments go before users, because of the foreign key. It answers `{success, message, errors?}`, where `errors` names each step that failed (e.g. `Redis: …`); the gateway sends it as it is (#1383, `setup.reset.spec.ts`):
1. `clearDatabase`, in one transaction: `TRUNCATE facts CASCADE; TRUNCATE fact_history; TRUNCATE entities CASCADE` (#1453), then `entity_embeddings` (no foreign key to facts) and `setup_state`, each only if its table exists (`entity_embeddings` comes from migration 008, applied by hand).
2. Redis `FLUSHALL`, which clears every Redis database.
3. Aperture `aperture.environment/clear-all`.
4. It deletes `refresh_tokens`, `access_tokens`, `user_settings` and `users`.

The UID sequences are kept, so no UID is ever handed out twice. `chat_history` and `modelling_session` are left alone: no service code uses them.

Try again on an unfinished setup runs the same `emptySystem`, but stops on any failure.

**Callers**:
- Prism's `setup/reset-system`;
- Portal `POST /api/prism/debug/reset-system`, which works only when `DEBUG_SECRET` is set and sent as `x-debug-secret`;
- Viewfinder's `DebugPanel` on the setup wizard's welcome and error screens, in DEV.

## CACHE
Prism computes no caches. Archivist owns the taxonomy caches and `entity_embeddings` (#1047, #963).
- `buildTaxonomyCache` and `buildEmbeddings` start Archivist's jobs and poll them.
- `rebuildAllCaches` (`cache/rebuild`) runs the taxonomy job only. It keeps its own in-memory status and broadcasts it as `cache-status-update`.
- See docs/cache-management.md.

## EXPORT
- `ExportService`, `ExcelExportService` and `GelQueryService` call Archivist's `executeQuery`, `getExportPreview` and `getFactMetadataUniqueValues`.
- Exports are capped at 10,000 rows.
- Viewfinder's Settings page reaches them through Portal WS.
- The caller's scope comes in the request (#1381), filled by Portal from the session: `criteria.collections` for the data and the preview count, `visibleCollections` for the creators and relation types (refused without it). Archivist counts nothing for a preview with no collections.

## ENVIRONMENT & DEPLOYMENT
- **Port**: 3005 (`PRISM_PORT`)
- **Environment Variables** (`app.module.ts` loads `../../.env`, then `../../.env.local`):
  - `POSTGRES_HOST/PORT/USER/PASSWORD/DB`, `POSTGRES_POOL_SIZE` (20)
  - `REDIS_URL`, `REDIS_PASSWORD`
  - `ARCHIVIST_HOST/PORT` (localhost:3000), `APERTURE_HOST/PORT` (localhost:3003), read by the websocket-clients
  - `SHUTTER_HOST/PORT` (localhost:3004), read by `ShutterClient`
  - `PRISM_SEED_XLS_DIR` (`../../seed_xls`), `PRISM_CSV_OUTPUT_DIR` (`../../seed_csv`)
  - `PRISM_MIN_FREE_UID` (1e9), `PRISM_MIN_FREE_FACT_UID` (2e9), `PRISM_MAX_TEMP_UID` (1000)
  - `NODE_ENV`, which only switches TypeORM logging
- **Deployment**: PM2 (`ecosystem.config.js`, `dist/main.js`, cwd `packages/prism`).
  - The release artifact ships `seed_xls/`.
  - `seed_csv` is a shared symlink.
  - Every deploy and rollback recreates the app.
  - Seeding never runs on a deploy (the boot check finds data). See docs/deployment.md.

## TESTING
- Run `yarn workspace @relica/prism test --runInBand` at 512 MB. Every suite passes.
- Setup's specs build `SetupService` directly with stubs, not through a Nest testing module: `setup.machine`, `setup.boot-check`, `setup.admin-last`, `setup.status` (every state's status against the contract), `setup.reset`.
- The others: `postgres.service`, `batch.service`, `uid-resolution.unit`, `xls-processing.unit`, `taxonomy-cache`, `excel-export.service`, `export-scope`, `services.module` (one Archivist socket), `health.controller`, `app.service` (the routes `GET /` lists).
- #1383 deleted four suites that tested setup as it was before #1382 and failed on missing providers before any test ran (`setup.service`, `setup.integration`, `websocket.integration`, `system-reset.integration`), with their mocks; `setup.status` and `setup.reset` took over what the newer specs didn't cover.

## TROUBLESHOOTING
- **Viewfinder shows the setup wizard on a database that holds data**:
  1. Check that Prism runs the current build.
  2. Check that the boot check ran after Postgres connected (log line from `checkForExistingSetup`).
  3. An error screen saying setup didn't finish means `setup_state` has a row with no `completed_at`: a setup started there and never finished.
- **Setup in `error`**: the wizard shows the reason and Try again, which sends `setup/start`: the machine checks the database again, and an unfinished setup is emptied and run again.
- **Setup ends in `error` at `creating_admin_user`**: the message has Shutter's reason. Shutter down: start it and Try again. "first admin can only be made while no account exists": an account was there before setup started; reset.
- **`building_taxonomy_cache` fails at once**: Prism's Archivist socket isn't connected. Start Archivist, then restart Prism.
- **Embeddings skipped**: NOUS was down or had no key. Run `yarn workspace @relica/archivist embeddings:backfill` later.
- **Setup fails at `seeding_db` with "Seed file …, row …"**: a seed file is broken there; the message names the file, the row (the spreadsheet's own number) or column, and why. Fix the file (library files through `corrections.ts` and `gellish:import`, never by hand) and press Try again. The log's report lists rows read, loaded and refused per file.

---
*For the WebSocket API, see docs/websocket-api.md and the contract in `websocket-contracts/src/services/prism.ts`.*
