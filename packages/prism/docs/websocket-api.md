# Prism WebSocket API

Prism speaks socket.io on port 3005. Its only client is Portal (`PrismSocketClient` in `@relica/websocket-clients`); Viewfinder reaches Prism through Portal's REST routes and Portal's own WebSocket. The action names and payload schemas are in [`websocket-contracts/src/services/prism.ts`](../../websocket-contracts/src/services/prism.ts) (`PrismActions`, `PrismEvents`).

Each action is a socket.io event whose name is the action, as with every service (actions are topics). The gateway (`src/websocket/websocket.gateway.ts`) answers with:

```json
{ "id": "…", "type": "response", "success": true, "data": { … }, "correlationId": "…", "timestamp": 1729440000000 }
```

A failure has `success: false` and `error` instead of `data`.

## Actions

### `setup/get-status`

No payload. It answers the setup status, and waits up to 5 s for the boot check first:

```json
{ "status": "awaiting_user_credentials", "stage": null, "message": "…", "progress": 10, "timestamp": "2026-10-20T18:00:00.000Z" }
```

- `status` is the machine's state, in order: `idle`, `checking_db`, `awaiting_user_credentials`, `seeding_db`, `building_caches` (its stages `building_taxonomy_cache`, `building_embeddings`, `building_caches_complete`), `creating_admin_user`, `setup_complete`; or `error`. The admin is made last (#1382).
- `stage` is set only inside `building_caches`; `progress` runs from 0 to 100 (0 in `error`).
- `error` carries the message. Right after a restart, a setup that never finished answers `error` ("Setup didn't finish. Press Try again …").

Callers:
- Portal `GET /api/prism/setup/status` (no sign-in needed), which Viewfinder calls on load;
- Portal WS `setup/get-status` and its alias `prism/getSetupStatus`.

### `setup/start`

No payload. It sends `START_SETUP`, and the machine checks the database, from `idle` or from `error` (the wizard's Try again, #1382):
- a setup that never finished is emptied, as reset does, and run again: with the admin's details if Prism still holds them, otherwise it asks for them (after a restart);
- an empty database asks for the admin's details;
- a set-up database goes to `setup_complete`.

It answers `{message}`. Progress follows as `setup-status-update` events.

Callers: Portal `POST /api/prism/setup/start` (Viewfinder's wizard, with a guest token); Portal WS `setup/start`, `prism/startSetup`. Once setup is complete, Portal refuses all of them without calling Prism (#1381).

### `setup/create-user`

Payload: `{ "username": "…", "email": "…", "password": "…" }`. The rules: username at least 4 characters, a valid email (checked as Shutter checks it), password at least 8.

Details that break a rule are refused with the reason, e.g. "Email isn't a valid address", and so is a request outside `awaiting_user_credentials` ("Setup isn't waiting for the admin's details"). Otherwise it answers `{message, user: {username, role}}` and setup goes on to seeding. Prism holds the details in memory; Shutter makes the admin at the end of setup (#1382), and a refusal from Shutter then lands in `error` with its reason.

Callers: Portal `POST /api/prism/setup/create-admin-user`; Portal WS `setup/create-user`, `prism/createUser`. Once setup is complete, Portal refuses all of them without calling Prism (#1381).

### `setup/reset-system`

No payload. It empties the graph (`facts`, `entities`, with `entity_embeddings` and the setup record), flushes every Redis database, clears Aperture's environments, deletes the users and their tokens and settings, and starts setup again from `idle`. The UID sequences are kept.

It answers `{success, message, errors?}`. Each step runs even if an earlier one failed, and `errors` names each step that failed, e.g. `["Redis: Redis is down"]`.

Callers: Portal `POST /api/prism/debug/reset-system`, which works only when `VITE_DEBUG_SECRET` is set and sent as `x-debug-secret`. It answers `{success: true, result}`, or `{success: false, error, errors}` with Prism's message and the failed steps. Viewfinder's DebugPanel uses it, on the setup wizard in development only, and shows both on a failure.

### `cache/rebuild`

No payload. It starts Archivist's taxonomy rebuild in the background and answers `{success, message, status}` at once. While one runs, it answers `success: false`, "Cache rebuild already in progress". See [cache-management.md](./cache-management.md).

Callers: Portal WS `cache/rebuild` (Viewfinder's Settings page), for admins only (#1381).

### `cache/get-status`

No payload. It answers `{status: "idle" | "rebuilding" | "complete" | "error", progress, message?, error?}`, Prism's in-memory status of the last rebuild.

Callers: Portal WS `cache/get-status`.

### Export

Viewfinder's Settings page uses these, through Portal WS (signed in). They run queries on Archivist and cap exports at 10,000 rows:
- `user:startBulkExport`: CSV or Excel;
- `user:getExportCreators`, `user:getExportFactTypes`: the filter lists;
- `user:getExportPreview`;
- `user:validateGelQuery`.

Their names are Portal user actions (`PortalUserActions`), not Prism's.

Prism reads the caller's scope from the request, so Portal builds these fields from the session (#1381):
- `criteria.collections` (start, preview): the collections read. Portal sends the caller's whole scope when the request names none, and refuses a request that names any collection outside it.
- `visibleCollections` (creators, fact types): required. The lists come from these collections and global facts.
- `userId`: the session's user.

Archivist counts nothing for a preview with no collections, rather than every fact.

### Static

These answer without doing anything:
- `:relica.app/heartbeat`;
- `health`, which always answers "healthy" and checks nothing;
- `ping`.

## Events

| Event | Sent | Body |
|---|---|---|
| `setup-status-update` | on every setup state change | `{type: "setup-status-update", data: <setup status>}` |
| `cache-status-update` | while a `cache/rebuild` runs | `{type: "cache-status-update", data: <cache status>}` |

Portal relays both to every connected client. Viewfinder's setup wizard listens for `setup-status-update`, and polls the status as a fallback.

On connect Prism also emits `message` (`:relica.connection/open`) and `connection:established`.

## Authentication

Prism checks no credentials. It is reachable only from inside the system (UFW, no nginx route), and Portal decides who may call which route (#1381):
- setup status and cache status: anyone;
- setup start and create user: anyone until setup is complete, then no one ("Setup is already complete");
- cache rebuild: admins;
- export: anyone signed in, scoped by the session as above;
- reset: whoever sends the debug secret.
