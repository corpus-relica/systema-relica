# SERVICE: PRISM - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: prism
- **Package Path**: packages/prism/
- **Namespace**: @relica/prism
- **Primary Role**: Sets the system up from an empty database. It creates the first admin, seeds the library, lays the collection foundation and has Archivist build its caches. It also resets the system and serves the bulk export.
- **Mental Model**: "The System Initializer"

## INTEGRATION POINTS
- **WebSocket Actions** (`src/websocket/websocket.gateway.ts`, contract `websocket-contracts/src/services/prism.ts`):
  - `setup/get-status` → `handleGetSetupStatus` (82): the status, after the boot check (waits up to 5 s)
  - `setup/start` → `handleStartSetup` (94): sends `START_SETUP`
  - `setup/create-user` → `handleCreateUser` (109): sends the credentials. It answers at once, and the machine ignores the event outside `awaiting_user_credentials`.
  - `setup/reset-system` → `handleResetSystem` (141): see RESET
  - `cache/rebuild` → `handleRebuildCache` (160): starts a taxonomy rebuild in the background (one at a time); Portal lets only admins call it (#1381)
  - `cache/get-status` → `handleGetCacheStatus` (189): `CacheRebuildStatus`
  - `user:startBulkExport`, `user:getExportCreators`, `user:getExportFactTypes`, `user:getExportPreview`, `user:validateGelQuery` (217-414): export, called by Portal WS, which builds the scope from the session (see EXPORT)
  - `:relica.app/heartbeat` (67), `health` (416), `ping` (421): static answers
- **Contract action with no handler**: `setup/import-data`. Portal's `POST /api/prism/setup/import-data` sends it and waits until it times out (Portal refuses it once setup is complete).
- **Events**: `setup-status-update`, `cache-status-update`, both sent as `{type, data}` (201-215). Portal re-broadcasts both to every client (`portal/src/shared/services/prism-websocket-client.service.ts`).
- **REST Endpoints**: only static ones:
  - `GET /`, `GET /status` (`app.controller.ts`);
  - `GET /batch/status` (`batch/batch.controller.ts`).

  `HealthController` is not registered (`health/health.module.ts` has no `controllers`), so `/health` answers 404.
- **Callers**: Portal only (`PrismSocketClient`). Its REST routes are under `api/prism/setup` (`portal/src/prism/prism.controller.ts`) plus `POST api/prism/debug/reset-system` (`portal/src/system/system.controller.ts`, `DebugSecretGuard`). nginx has no Prism location. Portal decides who may call what (#1381): setup actions only until setup is complete, the rebuild for admins, export scoped by the session (docs/websocket-api.md, "Authentication").
- **Dependencies**:
  - PostgreSQL: `facts`, `entities`, `users`, `user_settings`, tokens.
  - Redis: only `FLUSHALL` on reset.
  - Archivist: UID calibration, collection facts, the taxonomy and embeddings jobs, export queries.
  - Aperture: environments.
- **Data Stores**: PostgreSQL through two routes:
  - a TypeORM connection (`synchronize: false`) used only for `User`;
  - its own `pg` Pool (`database/postgres.service.ts`, min 5, max `POSTGRES_POOL_SIZE`) for seeding, emptiness checks and reset.

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: `src/main.ts`. Port `PRISM_PORT` (3005), all interfaces, socket.io through `IoAdapter`, REST CORS `{origin: true, credentials: true}`.
- **Gateway**: `PrismWebSocketGateway` (`src/websocket/websocket.gateway.ts`), built with `BaseGateway.createGatewayConfig()` (CORS `*`, websocket transport, connection-state recovery). It has no authentication.
- **Key Services**:
  - `SetupService`: `src/setup/setup.service.ts`, which runs the machine's activities (`processState`, 242-302)
  - setup machine: `src/setup/setup.machine.ts` (xstate v5)
  - `BatchService`: `src/batch/batch.service.ts`, the seed loader
  - `PostgresService`: `src/database/postgres.service.ts`. At boot it creates `facts`/`entities` and their indexes when neither exists, a partial copy of `db/init.sql`.
  - `UsersService`: `src/database/users/users.service.ts`
  - `CacheService`: `src/cache/cache.service.ts`, which starts and polls Archivist's jobs and runs `FLUSHALL` on reset
  - `ExportService`, `ExcelExportService`, `GelQueryService`: `src/export/`
- **Not wired**:
  - `HealthController` and `HealthService.checkSystemHealth` (never called);
  - `GellishEntity`/`FactEntity` (registered with TypeORM, never injected).
- **Archivist sockets**: `ArchivistSocketClient` is a provider in three modules (`services`, `cache`, `setup`), so Prism opens three Archivist sockets plus one to Aperture.

## SETUP FLOW
- **States** (`setup.machine.ts`), in order:
  1. `idle`
  2. `checking_db`
  3. `awaiting_user_credentials`
  4. `creating_admin_user`
  5. `seeding_db`
  6. `building_caches`:
     1. `building_taxonomy_cache`
     2. `building_embeddings`
     3. `building_caches_complete`
  7. `setup_complete`, which is final

  - `error` returns to `idle` on `START_SETUP`.
  - `USER_CREATION_ERROR` returns to `awaiting_user_credentials`, with the reason as the status message.
  - `SEEDING_SKIPPED` is declared but never sent.
- **Boot check** (#1367): `onApplicationBootstrap` runs `checkForExistingSetup`.
  - Data sends `BOOT_FOUND_DATA` (`idle → setup_complete`).
  - An empty database, or a failed check, stays `idle`.
  - It runs in `onApplicationBootstrap`, never `onModuleInit`, because Postgres isn't connected yet in `onModuleInit`.
  - Any data counts as set up, so a restart after a setup that failed past seeding reports `setup_complete`.
- **DB check**: `isDatabaseEmpty` counts rows in `facts` and `entities`.
  - Missing tables count as empty.
  - Any other error throws, which sends `ERROR` (#1374). A new caller must never read a failure as empty.
- **Admin user** (323-413):
  - Validation: username at least 4 characters, password at least 8, email required.
  - The `users` row: bcrypt (12 rounds), `first_name "Admin"`, `last_name "User"`, `is_admin`.
  - Aperture `aperture.environment/get` supplies the environment, then the `user_settings` row is written.
  - Prism mints no person entity and records no `owned_collection_ids`. Shutter backfills ownership on its next boot.
- **Seeding** (451-512): `BatchService.seedDatabase`.
  - It skips when the database holds data.
  - If anything loaded, setup continues past row errors. If nothing loaded, it sends `ERROR`.
- **Foundation** (523-563, inside `seeding_db`), in order:
  1. Archivist `uid:calibrate-counters` pushes the UID sequences past the seed's UIDs.
  2. `collection_uid` 0 becomes NULL.
  3. "personal collection of facts" (1146 → 970178) and "public fact collections" (1225 → 1330) are created via `fact:create`.
  4. 1227 membership facts are written for every collection classified directly as 970178.
  5. Each user gets a personal collection ("<username>'s Facts"), an environment and settings.
  - Writes describe the caller as `SYSTEM_SETUP_SCOPE` (an admin that sees no collection: global only), except the personal-collection create, which carries no scope.
- **Taxonomy** (907-919): `CacheService.buildTaxonomyCache`.
  - It starts Archivist's `taxonomy:rebuild-start` and polls `taxonomy:rebuild-status` every second.
  - Anything but `complete` sends `ERROR`.
  - It fails at once when the Archivist socket isn't connected.
- **Embeddings** (926-935): `buildEmbeddings` starts `embeddings:backfill-start` and polls while the job is `running` or `waiting`. A failure sends `EMBEDDINGS_SKIPPED`; it never fails setup.
- **Status** (`formatStateForClient`, 112-146):
  - Shape: `{status, stage, message, progress, error, timestamp}`, broadcast on every transition.
  - `progress` is −1 in `error`, although the contract says 0–100.

## SEED LOADING (BatchService)
- **Flow**: `seedDatabase` → `processSeedDirectory` → `xlsToCsv` per file, in sorted order → CSVs in `PRISM_CSV_OUTPUT_DIR` → entities, then facts, into Postgres.
- **Reading a workbook**:
  - first sheet only;
  - simple `=$H$1` formulas are resolved, and saved formula results are taken, never recomputed;
  - three header rows, with the column ids on row 2;
  - it stops after 10 empty rows in a row.
- **Temp UIDs are FILE-LOCAL**:
  - Any integer below `PRISM_MAX_TEMP_UID` (1000), negatives included, in a UID column is temporary. The columns are fact 1, lh 2, rh 15, rel 60, collection 50 and uom 66.
  - It is remapped to a permanent UID.
  - The temp→permanent mappings reset per file, so temp 600 in two files names two different entities (#790).
  - New seed blocks use negative temps, `-(issue×1000+n)` (#939).
- **Counters are CORPUS-WIDE**: one `nextFreeUid`/`nextFreeFactUid` pair (entities from 1e9, facts from 2e9) runs across all files, so allocations never overlap (#790).
- **`@{N}` tokens**:
  - Only method-definition rows (rel 1225, `rh_object_name` "Relica method definition") are scanned.
  - `@{N}` in their `full_definition` becomes the permanent UID of temp N, which must come from an EARLIER row of the SAME file.
  - An unknown token throws `TokenSubstitutionError` and aborts the whole seed.
  - Prose definitions pass through unchanged (#790).
- **Loading**:
  - Entities go in as placeholder rows (`Entity_<uid>`).
  - Facts go in one row at a time, `ON CONFLICT (fact_uid) DO NOTHING`.
  - Role columns are always null, and `approval_status` defaults to `"pending"`.
  - A conflict counts as loaded and an insert error as skipped. Both are silent apart from the counts, so check a new seed file at the loader's read path.

## RESET
`resetSystem` (`setup.service.ts:967-1047`) runs every step even if one fails, and reports the failures:
1. A new setup actor, `idle`, with no boot check.
2. `TRUNCATE facts CASCADE; TRUNCATE entities CASCADE`. Sequences are not reset.
3. Redis `FLUSHALL`, which clears every Redis database.
4. Aperture `aperture.environment/clear-all`.
5. It deletes `refresh_tokens`, `access_tokens`, `user_settings` and `users`.

It leaves `entity_embeddings`, `chat_history` and `modelling_session` alone.

**Callers**:
- Prism's `setup/reset-system`;
- Portal `POST /api/prism/debug/reset-system`, which works only when `VITE_DEBUG_SECRET` is set and sent as `x-debug-secret`;
- Viewfinder's `DebugPanel` on the setup wizard's welcome screen, in DEV.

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
  - `PRISM_SEED_XLS_DIR` (`../../seed_xls`), `PRISM_CSV_OUTPUT_DIR` (`../../seed_csv`)
  - `PRISM_MIN_FREE_UID` (1e9), `PRISM_MIN_FREE_FACT_UID` (2e9), `PRISM_MAX_TEMP_UID` (1000)
  - `NODE_ENV`, which only switches TypeORM logging
- **Deployment**: PM2 (`ecosystem.config.js`, `dist/main.js`, cwd `packages/prism`).
  - The release artifact ships `seed_xls/`.
  - `seed_csv` is a shared symlink.
  - Every deploy and rollback recreates the app.
  - Seeding never runs on a deploy (the boot check finds data). See docs/deployment.md.

## TESTING
- Run `yarn workspace @relica/prism test`, one suite at a time, at 512 MB.
- Red on develop-ts before any test runs (missing DI providers in their test modules):
  - `setup.service`, `setup.integration` and `websocket.integration`, which lack `ArchivistSocketClient`;
  - `system-reset.integration`, which lacks `BatchService`.
- Green:
  - `postgres.service`, `batch.service`, `uid-resolution.unit`, `xls-processing.unit`;
  - `setup.boot-check`, `setup.machine`;
  - `taxonomy-cache`, `excel-export.service`.
- `test:e2e` points at `./test/jest-e2e.json`, which doesn't exist.

## TROUBLESHOOTING
- **Viewfinder shows the setup wizard on a database that holds data**:
  1. Check that Prism runs the current build.
  2. Check that the boot check ran after Postgres connected (log line from `checkForExistingSetup`).
- **Setup stuck in `error`**: the wizard has no retry button there. Send `setup/start` (the machine goes back to `idle`), or reset.
- **`building_taxonomy_cache` fails at once**: Prism's Archivist socket isn't connected. Start Archivist, then restart Prism.
- **Embeddings skipped**: NOUS was down or had no key. Run `yarn workspace @relica/archivist embeddings:backfill` later.
- **Seed rows missing**: check the loaded/skipped counts in the log. A `fact_uid` clash or a failed insert is skipped silently.

---
*For the WebSocket API, see docs/websocket-api.md and the contract in `websocket-contracts/src/services/prism.ts`.*
