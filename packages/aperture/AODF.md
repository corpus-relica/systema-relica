# SERVICE: APERTURE - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: aperture
- **Package Path**: packages/aperture/
- **Namespace**: @relica/aperture
- **Primary Role**: Environment management and working memory - manages collections of facts/objects
- **Mental Model**: "The Working Memory" - Maintains user's current focus set of entities and facts for exploration

## INTEGRATION POINTS
- **WebSocket Actions**: 
  - ApertureActions.ENVIRONMENT_GET -> src/websocket/aperture.gateway.ts:handleGetEnvironment (line 113)
  - ApertureActions.ENVIRONMENT_CREATE -> src/websocket/aperture.gateway.ts:handleCreateEnvironment (line 156)
  - ApertureActions.ENTITY_LOAD -> src/websocket/aperture.gateway.ts:handleLoadEntity (line 529)
  - ApertureActions.ENTITY_UNLOAD -> src/websocket/aperture.gateway.ts:handleUnloadEntity (line 596)
  - ApertureActions.SEARCH_LOAD_TEXT -> src/websocket/aperture.gateway.ts:handleSearchLoadText (line 331)
  - ApertureActions.SPECIALIZATION_LOAD -> src/websocket/aperture.gateway.ts:handleSpecializationLoad (line 481)
  - ApertureActions.CLASSIFICATION_LOAD -> src/websocket/aperture.gateway.ts:handleClassificationLoad (line 997)
- **REST Endpoints**: WebSocket-only service (no REST API)
- **Dependencies**: Archivist (fact/entity data), PostgreSQL (environment persistence)
- **Dependents**: Portal (API gateway), Frontend applications for knowledge exploration
- **Data Stores**: 
  - PostgreSQL: Environment definitions, user sessions, loaded fact collections
  - Via ArchivistSocketClient: Access to the knowledge graph (Archivist's PostgreSQL facts)

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: src/main.ts:bootstrap() (line 4)
- **Key Controllers**: WebSocket-only (no REST controllers)
- **Key Services**: 
  - EnvironmentService: src/environment/environment.service.ts:EnvironmentService (line 8)
  - ApertureGateway: src/websocket/aperture.gateway.ts:ApertureGateway (line 22)
- **WebSocket Handlers**: 
  - aperture.environment/get -> src/websocket/aperture.gateway.ts:handleGetEnvironment (line 113)
  - aperture.entity/load -> src/websocket/aperture.gateway.ts:handleLoadEntity (line 529)
  - aperture.search/load-text -> src/websocket/aperture.gateway.ts:handleSearchLoadText (line 331)
  - aperture.specialization/load -> src/websocket/aperture.gateway.ts:handleSpecializationLoad (line 481)
- **Database Models**: 
  - Environment: src/environment/entities/environment.entity.ts
- **Types/Interfaces**: 
  - ApertureActions, events in websocket-contracts/src/services/aperture.ts
  - Environment entity with fact collection management

## DEVELOPMENT PATTERNS
- **Common Operations**: 
  - Environment Management: Create/load user working environments with ApertureActions.ENVIRONMENT_CREATE
  - Entity Loading: Load facts and related entities into working memory with ApertureActions.ENTITY_LOAD
  - Search Integration: Load search results into environment with ApertureActions.SEARCH_LOAD_TEXT
  - Fact Collection Management: Track loaded facts per user environment for contextual exploration
- **State Management**: Stateful service with PostgreSQL persistence of environment state
- **Cascade eviction** (#1050): Archivist announces every committed deletion (`FactEvents.DELETED` `{ fact_uids, deletedFacts }`, `EntityEvents.DELETED` `{ uids, deletedFacts }`), whoever deleted.
  - `ApertureGateway` passes them to `EnvironmentService.evictDeleted(factUids, entityUids)`, which removes the facts, and every fact touching a deleted entity, from each environment holding them. It works from the environment's own stored facts.
  - It then broadcasts `UNLOADED_FACTS` once per changed environment, with the removed facts and the entities no remaining fact refers to, and **no `origin`** (#995).
  - Evictions run one at a time, so overlapping per-fact events can't re-save each other's facts.
- **Cascade updates** (#1377): Archivist announces every committed rewrite of existing facts, whoever made it: `FactEvents.UPDATED` `{ fact }`, `EntityEvents.RENAMED` `{ entity_uid, new_name, changes }`, `EntityEvents.COLLECTION_UPDATED` `{ collection_uid, collection_name, facts }`.
  - `ApertureGateway` parses each with its contract schema (a malformed one is logged and skipped) and passes `{ fact_uid, set }` patches to `EnvironmentService.applyChanges(patches, collection?)`: an edit replaces the row, a rename sets the name columns Archivist rewrote, a collection update also sets `collection_name` on every fact in that collection.
  - Only facts an environment already holds change: an edit never brings back a fact it evicted, or adds one it never loaded. An environment that already reads that way isn't written.
  - It then broadcasts `UPDATED_FACTS` (`aperture.facts/updated`) `{ facts, userId, environmentId }` once per changed environment, with the changed facts and **no `origin`**. Portal forwards it to `env:<id>` as `system:updatedFacts`; Viewfinder's `useUpdatedFactsSubscription` replaces the facts in place.
  - After direct SQL (#951), `facts:touched` makes Archivist send `FactEvents.RESYNCED` `{ facts, missing }`: one run per event applies the facts as patches, then evicts the missing ones (500 facts per event, so a migration is a few runs, not one per fact).
  - Evictions and updates share one queue (`serialize`), in the order Archivist announced them.
- **Cascades don't touch `updated_at`**: a user's default environment is their newest (`findDefaultForUser`), so evictions and updates store `facts` with a raw `UPDATE environments SET facts` (`saveFacts`) that leaves the timestamp alone; `save()` and TypeORM's update builders would stamp it. Requests from the environment's own user still go through `update()`.
- **Error Handling**: NestJS exception filters with BaseGateway standardized error responses
- **Testing Approach**: Unit tests with PostgreSQL test containers and mocked ArchivistSocketClient
- **Debugging Tips**: 
  - Monitor ArchivistSocketClient connection for data retrieval issues
  - Check environment fact collections for missing/stale data
  - Verify PostgreSQL environment persistence and user isolation

## UIDS ARE TEXT (#32)

Aperture holds every UID as the one `Uid` type of `@relica/types` (#26): digits or `#` and a number as written (`"#34E-1"`). A stored environment's facts are Archivist's rows, UIDs as text (#30), and Aperture compares them as text: no `Number()`, `parseInt` or number-keyed `Set`/`Map`. The UID lint rule is an error here.

- **Evictions and rewrites compare text with text** (`EnvironmentService.evictDeleted`, `applyChanges`). They used to key their sets by `Number(uid)`: `Number("#34E-1")` is NaN and a `Set` holds one NaN, so deleting any `#` number evicted every fact that mentioned any `#` number. The removed fact UIDs go out on `aperture.facts/unloaded` as text.
- **The selected entity and fact are text** (`selected_entity_id`, `selected_fact_id`), and an entity load passes the selected UID on as it is (it used `parseInt`, NaN for a `#` number, and found no relating facts).
- **Environment ids are UUID text** in the contract (`EnvironmentIdSchema` takes no number) and in `ApertureSocketClient` (about twenty signatures typed it a number, which made Portal pass NaN, and a `findOne` miss falls back to the user's default environment with no error).
- Relation literals (1190, 1487) are written as text. The specs use `#` number cases that fail on the old code.

## API SURFACE
### WebSocket API
- **Port**: 3007 (or APERTURE_PORT environment variable)
- **Actions**: See [websocket-contracts documentation](../websocket-contracts/README.md#aperture-actions)
- **Message Patterns**: Request/response with environment context, fact loading events

### REST API
- **Endpoints**: None (WebSocket-only service)

## ENVIRONMENT & DEPLOYMENT
- **Port**: 3007 (configurable via APERTURE_PORT)
- **Listens on**: `127.0.0.1`, unless `APERTURE_BIND_HOST` or `BIND_HOST` names another address (`bindHostOf`, #95). Aperture authenticates no caller.
- **Environment Variables**: 
  - `APERTURE_PORT`: Service port (default: 3007)
  - `DB_HOST`: PostgreSQL host
  - `DB_PORT`: PostgreSQL port
  - `DB_USERNAME`: PostgreSQL username
  - `DB_DATABASE`: PostgreSQL database name
  - `NODE_ENV`: Environment (development/production)
- **Database Requirements**: PostgreSQL for environment persistence
- **Service Dependencies**: Archivist service for fact/entity data access
- **Docker Configuration**: Uses TypeORM with PostgreSQL connection

## AI DEVELOPMENT CONTEXT
- **When to Modify**: Adding new environment management features, fact loading patterns, or search integration
- **Related Files**: 
  - packages/websocket-contracts/src/services/aperture.ts (contract definitions)
  - packages/websocket-clients/ (ArchivistSocketClient integration)
  - Frontend components that manage knowledge exploration sessions
- **Contract Integration**: Extensive WebSocket action set with user/environment context schemas
- **Architecture Notes**: 
  - Implements working memory pattern for knowledge exploration
  - Manages user-specific fact collections and entity focus sets
  - Event-driven updates from Archivist for fact deletion cleanup
  - Environment-based isolation for multi-user knowledge exploration

## TROUBLESHOOTING
- **Service Won't Start**: Check PostgreSQL connection and environment variables (DB_HOST, DB_PORT, etc.)
- **Database Connection Issues**: Verify PostgreSQL is running and credentials are correct
- **WebSocket Problems**: Check ArchivistSocketClient connection to Archivist service
- **Performance Issues**: Monitor environment fact collection sizes; implement pagination for large environments
- **Environment Sync Issues**: Check fact deletion event handling from Archivist service

---
*This documentation is optimized for AI development assistance. For API details, see [WebSocket Contracts](../websocket-contracts/WEBSOCKET_API_DOCS.md)*