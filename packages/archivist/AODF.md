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
- **Testing Approach**: Jest unit tests with PostgreSQL test containers for integration tests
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