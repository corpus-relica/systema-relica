# Pull/Push Integration Notes

_Informal reference for agents working across a client application, Portal, Clarity, and Archivist._

## High-Level Flow

1. **The client application's backend** owns pull specs. It sends `{ rootUid, spec }` either via Portal WebSocket (`clarity/pull-fetch`) or the new REST endpoint `POST /model/pull`.
2. **Portal** proxies the request. REST calls hit `ModelController.executePull`, which forwards to the Portal WebSocket gateway. The gateway relays `clarity/pull-fetch` unchanged to Clarity.
3. **Clarity** takes the request in `DefinitionReadHandlers.handlePullFetch`, delegates to `PullReader.fetchPull`, and keeps room for future caching/spec management.
4. **Archivist** receives `pull:fetch` in `PullHandlers.handlePullFetch`, calls `PullService.pull`, and returns the shaped object with `_factRefs` and `_uid` metadata. Push scaffolding lives next to this service for future write flows.

## Key Modules

- `packages/websocket-contracts`: Holds action constants and Zod schemas for `clarity/pull-fetch` and `pull:fetch`.
- `packages/websocket-clients`: Adds `fetchPull` helpers to `ClaritySocketClient` and `ArchivistSocketClient` so middle tiers only forward the payload.
- `packages/archivist/src/pull`: Core logic for spec parsing (`pull.parse.ts`), pull execution (`pull.service.ts`), push scaffolding (`push.service.ts`), and type definitions.
- `packages/archivist/src/websocket/handlers/pull.handlers.ts`: Bridges the websocket layer to `PullService`.
- `packages/clarity2/src/orchestration/definition/readers/pull.reader.ts`: Thin orchestration wrapper that will later host caching/spec governance.
- `packages/portal/src/model/model.controller.ts`: New REST endpoint (`POST /model/pull`) for client convenience.

## Spec Responsibilities

- Specs live with the caller (the client application). Archivist treats them as instructions and validates basic shape (numeric `_via`, etc.).
- `_factRefs` use JSONPath-like keys (arrays keyed by `uid`) to keep references stable even if order changes.

## Push Scaffolding

- `PushService` mirrors the pull traversal, assigning placeholder UIDs (1–99) by default.
- Returned structure includes `_factUid` per node and a `facts` array containing draft fact rows. Swap to `UIDService.reserveUID` when the write path is ready.

## Communication Paradigm

- Existing websocket mesh remains authoritative. Portal’s REST endpoint is a thin façade for clients.
- For local development, ensure Portal, Clarity, and Archivist sockets are running; `POST /model/pull` will fail gracefully if any hop is unavailable.

## Future Hooks

- Clarity can cache spec results or store canonical specs without changing Archivist.
- Portal REST layer can accept additional flags (e.g., cache hints) once Clarity supports them.
- Push endpoint exposure should follow the same pattern (`pull/scaffold` action + optional REST façade) once the write flow is finalized.
