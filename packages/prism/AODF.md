# SERVICE: PRISM - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: prism
- **Package Path**: packages/prism/
- **Namespace**: @relica/prism
- **Primary Role**: System initialization and health monitoring - manages system setup and state
- **Mental Model**: "The System Initializer" - Orchestrates system startup, configuration, and health checks

## INTEGRATION POINTS
- **WebSocket Actions**: 
  - PrismActions.GET_SETUP_STATUS -> src/websocket/websocket.gateway.ts:handleGetSetupStatus (line 80)
  - PrismActions.START_SETUP -> src/websocket/websocket.gateway.ts:handleStartSetup (line 92)
  - PrismActions.CREATE_USER -> src/websocket/websocket.gateway.ts:handleCreateUser (line 107)
  - PrismActions.RESET_SYSTEM -> src/websocket/websocket.gateway.ts:handleResetSystem (line 136)
  - ":relica.app/heartbeat" -> src/websocket/websocket.gateway.ts:handleHeartbeat (line 65)
- **REST Endpoints**: WebSocket-only service (no REST API)
- **Dependencies**: Archivist (data validation), Aperture (environment setup), all other services (health checks)
- **Dependents**: Portal (system status), Frontend applications (setup flow)
- **Data Stores**: 
  - Neo4j: System configuration and initialization state (legacy/migration source)
  - PostgreSQL: System configuration and initialization state (migration target)
  - Dual-write capability: Configurable via feature flags (RLC-257)

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: src/main.ts:bootstrap() (line 5)
- **Key Controllers**: WebSocket-only (no REST controllers)
- **Key Services**: 
  - SetupService: src/setup/setup.service.ts:SetupService (line 11)
  - DatabaseSelectorService: src/database/database-selector.service.ts:DatabaseSelectorService (line 29)
  - CacheService: src/cache/cache.service.ts
  - HealthService: src/health/health.service.ts
  - PrismWebSocketGateway: src/websocket/websocket.gateway.ts:PrismWebSocketGateway (line 22)
- **WebSocket Handlers**: 
  - setup/get-status -> src/websocket/websocket.gateway.ts:handleGetSetupStatus (line 80)
  - setup/start -> src/websocket/websocket.gateway.ts:handleStartSetup (line 92)
  - setup/create-user -> src/websocket/websocket.gateway.ts:handleCreateUser (line 107)
  - setup/reset-system -> src/websocket/websocket.gateway.ts:handleResetSystem (line 136)
- **Database Models**: No direct models (orchestrates other services)
- **Types/Interfaces**: 
  - PrismActions, SetupStatus in websocket-contracts/src/services/prism.ts
  - Setup state machine types in src/setup/setup.machine.ts

## DEVELOPMENT PATTERNS
- **Common Operations**: 
  - System Setup Flow: PrismActions.START_SETUP to initialize system from scratch
  - Status Monitoring: PrismActions.GET_SETUP_STATUS for current initialization state
  - User Creation: PrismActions.CREATE_USER for initial admin account setup
  - System Reset: PrismActions.RESET_SYSTEM to clean and reinitialize
- **State Management**: XState state machine for setup flow orchestration with broadcast updates
  - The machine lives in memory and starts `idle`. On boot (`onApplicationBootstrap`, after PostgresService has connected), `SetupService.checkForExistingSetup` reads the database: data sends `BOOT_FOUND_DATA` (`idle → setup_complete`), and an empty database, or a check that fails, stays `idle` (logged). `isDatabaseEmpty` answers "empty" only for missing tables or no rows and throws otherwise, so `START_SETUP` on a failed check lands in `error` and seeding refuses (#1374). `getSetupState` waits for that check, up to 5 s (#1367). Before it, every restart reported setup as not done until someone clicked through the wizard.
- **Error Handling**: Setup state machine with error recovery and status broadcasting
- **Testing Approach**: Integration tests with all service dependencies mocked
- **Debugging Tips**: 
  - Monitor XState setup machine state transitions in logs
  - Check service connectivity via health checks before setup
  - Verify broadcast updates reach connected clients during setup flow

## API SURFACE
### WebSocket API
- **Port**: 3005 (configurable via PRISM_PORT)
- **Actions**: See [websocket-contracts documentation](../websocket-contracts/README.md#prism-actions)
- **Message Patterns**: Setup flow orchestration with real-time status broadcasts

### REST API
- **Endpoints**: None (WebSocket-only service)

## ENVIRONMENT & DEPLOYMENT
- **Port**: 3005 (configurable via PRISM_PORT)
- **Environment Variables**: 
  - `PRISM_PORT`: Service port (default: 3005)
  - `DATABASE_MODE`: Migration phase (NEO4J_ONLY, DUAL_WRITE_NEO4J_READ, DUAL_WRITE_PG_READ, PG_ONLY)
  - `ENABLE_CONSISTENCY_VALIDATION`: Enable data consistency checks (true/false)
  - `CONSISTENCY_VALIDATION_SAMPLE_RATE`: Validation sampling rate (0.0-1.0)
  - `LOG_DATABASE_OPERATIONS`: Verbose database operation logging (true/false)
  - Neo4j connection variables: NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD
  - PostgreSQL connection variables: POSTGRES_HOST, POSTGRES_PORT, POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB
  - Service discovery configuration for health checks
- **Database Requirements**: Neo4j and/or PostgreSQL based on DATABASE_MODE configuration
- **Service Dependencies**: All services (validates connectivity during setup)
- **Docker Configuration**: WebSocket server with service discovery for health monitoring

## AI DEVELOPMENT CONTEXT
- **When to Modify**: Adding new setup steps, health checks, or system initialization features
- **Related Files**: 
  - packages/websocket-contracts/src/services/prism.ts (contract definitions)
  - Frontend setup/onboarding components
  - All service health endpoints (indirect integration)
- **Contract Integration**: Well-defined WebSocket contracts with XState integration
- **Architecture Notes**: 
  - Implements setup flow state machine with XState for reliable initialization
  - Orchestrates cross-service setup and validation
  - Real-time status broadcasting to connected clients during setup
  - Health monitoring and system diagnostics capability

## SEED LOADING (BatchService)
- **Flow**: `processSeedDirectory()` -> `xlsToCsv()` per file (sorted order) -> CSV -> `loadEntitiesToPostgres`/facts loaders — src/batch/batch.service.ts
- **Temp UIDs are FILE-LOCAL**: values below `PRISM_MAX_TEMP_UID` (1000) in UID columns (fact 1, lh 2, rh 15, rel 60, collection 50) are remapped to permanent UIDs; the temp->permanent mappings reset per file, so temp 600 in two files names two different entities (#790)
- **Counters are CORPUS-WIDE**: one `nextFreeUid`/`nextFreeFactUid` pair (entity 1B-range, fact 2B-range) threads across all files in a seed run — allocations never overlap between files (#790)
- **`@{N}` token syntax**: method-definition rows (rel 1225, rh_object_name "Relica method definition") may embed `@{N}` in their `full_definition` DSL; the loader substitutes the permanent UID allocated for temp N. Tokens may only reference temps introduced by EARLIER rows of the SAME file. Unknown token -> `TokenSubstitutionError` aborts the whole seed run. Non-method-definition rows are never scanned — prose definitions pass through byte-identical (#790)

## DATABASE MIGRATION (RLC-257)
### Feature Flag System
- **DatabaseSelectorService**: Orchestrates database operations based on feature flags
- **Database Adapters**: Neo4jAdapter and PostgresAdapter implement common DatabaseAdapter interface
- **Migration Phases**:
  1. NEO4J_ONLY: Legacy mode, all operations on Neo4j
  2. DUAL_WRITE_NEO4J_READ: Write to both, read from Neo4j
  3. DUAL_WRITE_PG_READ: Write to both, read from PostgreSQL  
  4. PG_ONLY: Target state, PostgreSQL only
- **Dual-Write Implementation**: Uses Promise.allSettled() for parallel writes with graceful failure handling
- **Consistency Validation**: Sample-based validation between databases during dual-write modes
- **BigInt Handling**: PostgreSQL adapter handles string-to-number conversion via FactEntity.toFact()

## TROUBLESHOOTING
- **Service Won't Start**: Check WebSocket port availability and service discovery configuration
- **Database Connection Issues**: Verify Neo4j/PostgreSQL connectivity based on DATABASE_MODE setting
- **Dual-Write Failures**: Check logs for "Secondary database write failed" - secondary failures are logged but don't break operations
- **Consistency Validation Warnings**: Sample-based validation logs discrepancies without failing operations
- **WebSocket Problems**: Check client connection handling and broadcast mechanism
- **Performance Issues**: Monitor state machine transitions and service health check latencies
- **Setup Flow Issues**: Check XState machine logs and inter-service communication during setup

---
*This documentation is optimized for AI development assistance. For API details, see [WebSocket Contracts](../websocket-contracts/WEBSOCKET_API_DOCS.md)*