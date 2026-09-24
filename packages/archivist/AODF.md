# SERVICE: ARCHIVIST - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: archivist
- **Package Path**: packages/archivist/
- **Namespace**: @relica/archivist
- **Primary Role**: Data persistence and knowledge graph operations
- **Mental Model**: "The Librarian" - Manages all knowledge storage, retrieval, and graph operations

## INTEGRATION POINTS
- **WebSocket Actions**: 
  - FactActions.SUBMIT_FACT -> src/websocket/handlers/fact.handlers.ts:handleSubmitFact
  - FactActions.SUBMIT_BATCH -> src/websocket/handlers/fact.handlers.ts:handleSubmitBatch
  - SearchActions.GENERAL_SEARCH -> src/websocket/handlers/search.handlers.ts:handleGeneralSearch
  - QueryActions.EXECUTE_QUERY -> src/websocket/handlers/query.handlers.ts:handleExecuteQuery
  - EntityActions.LOAD_ENTITY -> src/websocket/handlers/entity.handlers.ts:handleLoadEntity
  - KindActions.LOAD_KIND -> src/websocket/handlers/kind.handlers.ts:handleLoadKind
- **REST Endpoints**: Full REST API with Swagger docs at /api
- **Dependencies**: PostgreSQL (knowledge graph, user data), Redis (caching)
- **Dependents**: Portal (API gateway), Clarity (semantic mapping), Aperture (media processing)
- **Data Stores**:
  - PostgreSQL: Primary knowledge graph storage, user accounts, environments, sessions
  - Redis: Query caching and performance optimization

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: src/main.ts:bootstrap() (line 7)
- **Key Controllers**: 
  - FactController: src/fact/fact.controller.ts
  - QueryController: src/query/query.controller.ts
  - SearchController: src/general-search/general-search.controller.ts
- **Key Services**: 
  - FactService: src/fact/fact.service.ts
  - GraphService: src/graph/graph.service.ts:GraphService
  - QueryService: src/query/query.service.ts:QueryService
  - CacheService: src/cache/cache.service.ts:CacheService
- **WebSocket Handlers**: 
  - facts/submit-fact -> src/websocket/handlers/fact.handlers.ts:handleSubmitFact
  - search/general -> src/websocket/handlers/search.handlers.ts:handleGeneralSearch
  - query/execute -> src/websocket/handlers/query.handlers.ts:handleExecuteQuery
  - entity/load -> src/websocket/handlers/entity.handlers.ts:handleLoadEntity
- **Database Models**: TypeORM entities in individual service directories
- **Types/Interfaces**: 
  - WebSocketTypes: src/websocket/types/websocket.types.ts
  - QueryDTO: src/query/queryString.dto.ts
  - SubmissionDTO: src/submission/submission.dto.ts

## DEVELOPMENT PATTERNS
- **Common Operations**: 
  - Fact Submission: Use FactActions.SUBMIT_FACT with proper fact schema validation
  - Knowledge Search: SearchActions.GENERAL_SEARCH for natural language queries
  - Graph Traversal: QueryActions.EXECUTE_QUERY with Gellish query language
  - Entity Loading: EntityActions.LOAD_ENTITY for specific node retrieval
- **State Management**: Stateful service with persistent Neo4j/PostgreSQL connections
- **Error Handling**: NestJS exception filters with standardized error responses
- **Testing Approach** (#1048):
  - `yarn test`: unit specs only. `*.e2e.spec.ts` / `*.integration.spec.ts` are excluded.
  - `yarn test:e2e`: E2E and integration specs, serial (`--runInBand`, 512 MB heap). **Each spec file runs on its own throwaway clone** and never touches the dev database or the dev Redis index:
    - Template: `relica_seeded`, a `pg_dump` of the dev DB, locked against connections, plus a copy of dev Redis db0 in index 14. It's rebuilt automatically when `dataplex` `init.sql`/`migrations/*.sql` change. Force a rebuild with `yarn e2e:template --refresh`; check it with `--status`.
    - Per file: `CREATE DATABASE relica_test_* TEMPLATE relica_seeded`, and Redis index 15 re-copied from 14. Both are dropped after the file (about 0.5 s). A full run takes about 1 minute.
    - One run at a time: an advisory lock on the `relica_e2e` admin DB. Clones left by an interrupted run are swept at the next start.
  - Specs connect only through `test/e2e/harness.ts` (`e2ePool`/`e2eRedis`), which refuses anything but the file's clone.
  - Specs create fixtures through `FactService.submitBinaryFacts` (`mintKind`/`mintIndividual`/`insertFacts`), so cache maintenance is exercised. No cleanup is needed.
  - `src/__tests__/e2e-isolation-policy.spec.ts` rejects raw `INSERT/DELETE ... facts`, hand-written Redis keys, manual cache writes and connection literals in E2E specs.
  - Key files: `test/jest-e2e.json`, `test/e2e/{template,global-setup,global-teardown,clone-environment,setup-file,harness}.ts`.
- **Debugging Tips**:
  - Use pgAdmin or psql for database visualization and debugging
  - Enable query logging in GraphService for performance debugging
  - Check Redis cache hit rates in CacheService for optimization

## API SURFACE
### WebSocket API
- **Port**: 3000
- **Actions**: See [websocket-contracts documentation](../websocket-contracts/README.md#archivist-actions)
- **Message Patterns**: Request/response with correlation IDs, event broadcasting for updates

### REST API
- **Endpoints**: Full CRUD operations for facts, entities, queries, and search
- **Authentication**: JWT validation via Portal service
- **Documentation**: Swagger UI available at http://localhost:3000/api

## ENVIRONMENT & DEPLOYMENT
- **Port**: 3000
- **Environment Variables**:
  - `POSTGRES_HOST`: PostgreSQL host (default: localhost)
  - `POSTGRES_PORT`: PostgreSQL port (default: 5432)
  - `POSTGRES_USER`: PostgreSQL username (default: postgres)
  - `POSTGRES_PASSWORD`: PostgreSQL password
  - `POSTGRES_DB`: PostgreSQL database name (default: postgres)
  - `REDIS_URL`: Redis connection string
  - `REDIS_PASSWORD`: Redis password
- **Database Requirements**: PostgreSQL 13+, Redis 6+
- **Service Dependencies**: All databases must be running; Portal for auth validation
- **Docker Configuration**: Uses multi-stage build with health checks

## METHOD DEFINITION META-ONTOLOGY

### "Relica method definition" Kind

**UID**: 1000000767 (system-assigned)
**Supertype chain**: Relica method definition → method (911621) → procedure (910002) → information (970002) → aspect (790229)
**Quintessential type**: aspect
**Constants**: `packages/archivist/src/method-runtime/method-definition.constants.ts`

### 1225 Fact Layout (Method Instance)

Each method definition is an individual classified (1225) against "Relica method definition" (1000000767):

| Field | Content |
|-------|---------|
| `lh_object_uid` | System-assigned UID for this method instance |
| `lh_object_name` | Method name (e.g. "enterState") |
| `rel_type_uid` | 1225 (classification) |
| `rh_object_uid` | 1000000767 (Relica method definition kind) |
| `partial_definition` | Human-readable description |
| `full_definition` | JSON: `{ "params": ParamDef[], "returns": MethodReturnEntry[], "dsl": "..." }` |

**Source of truth for JSON shape**: `MethodDefinition` interface in `method-runtime.types.ts`

### 2069 Wiring Pattern (Instance Methods)

Instance methods are wired to target kinds via **2069** ("can have as aspect a"):

```
kind_uid > 2069 > method_entity_uid
```

This is a type-level declaration: "instances of this kind can possess this method."

**Example**: `730044 (Physical Object) > 2069 > {addAspect method UID}`

**Why 2069, not 1727**: 2069 is conceptual possession — it declares what's *available* to individuals of a kind. 1727 ("has as aspect") means the entity *directly* possesses it, which is the semantic for future static/class methods that operate on the kind itself.

| Use case | Relation | Reads as |
|----------|----------|----------|
| Instance method | 2069 | `PhysicalObject can have as aspect a addAspect` |
| Static method (future) | 1727 | `PhysicalObject has as aspect addAspect` |

### Key Design Decision

The DSL body lives on the **1225 classification fact** (not the 2069 wiring fact), so multi-kind registration doesn't duplicate the method body. A single method entity can be wired to multiple kinds via separate 2069 facts, all pointing to the same 1225-carrying entity.

## AI DEVELOPMENT CONTEXT
- **When to Modify**: Adding new knowledge graph operations, fact types, search capabilities, or query features
- **Related Files**: 
  - packages/websocket-contracts/src/services/archivist/ (contract definitions)
  - packages/types/src/ (shared TypeScript types)
  - CLAUDE.md patterns for service responsibilities
- **Contract Integration**: All WebSocket actions defined in websocket-contracts with Zod validation
- **Architecture Notes**: 
  - Gellish ontological modeling language for semantic relationships
  - Fact-based knowledge representation with UIDs
  - Hierarchical caching strategy (Redis -> Neo4j -> computation)
  - Event-driven updates to connected clients via WebSocket broadcasts

## TROUBLESHOOTING
- **Service Won't Start**: Check Neo4j/PostgreSQL/Redis connections; verify environment variables
- **Database Connection Issues**: Ensure all databases are running; check connection strings and credentials
- **WebSocket Problems**: Verify websocket-contracts alignment; check CORS configuration
- **Performance Issues**: Monitor Neo4j query performance; check Redis cache hit rates; review graph query patterns
- **Memory Issues**: Large graph traversals can consume memory; implement pagination for large result sets

---
*This documentation is optimized for AI development assistance. For API details, see [WebSocket Contracts](../websocket-contracts/WEBSOCKET_API_DOCS.md)*