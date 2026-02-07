# Neo4j to PostgreSQL Migration - Issue Hierarchy

## Level 1: Epic

### [EPIC] Migrate Fact Store from Neo4j to PostgreSQL
**Type:** Epic  
**Priority:** High  
**Estimated Duration:** 8-10 weeks  

**Description:**
Migrate the Systema Relica fact storage from Neo4j graph database to PostgreSQL relational database, transforming the current reified graph representation into a homogeneous tabular form while maintaining all existing functionality and API contracts.

**Acceptance Criteria:**
- [ ] All facts are stored in PostgreSQL instead of Neo4j
- [ ] All existing APIs maintain backward compatibility
- [ ] Query performance is equal or better for common operations
- [ ] Zero data loss during migration
- [ ] Neo4j can be fully decommissioned
- [ ] All tests pass with PostgreSQL backend

**Related Documentation:**
- [Migration Analysis](./NEO4J_TO_POSTGRES_MIGRATION.md)

**Child Issues:**
- [ ] Prism Service Database Migration
- [ ] Archivist Service Database Migration  
- [ ] Documentation and Cleanup Tasks

---

## Level 2: Major Component Issues

### Issue 1: Prism Service Database Migration
**Type:** Feature  
**Component:** Prism  
**Blocked By:** None  
**Estimated Duration:** 2-3 weeks  

**Description:**
Refactor Prism service to support PostgreSQL for fact initialization and loading. Implement dual-write capability during transition period.

**Acceptance Criteria:**
- [ ] PostgreSQL service implemented with connection pooling
- [ ] Facts table schema created and migrated
- [ ] CSV loading writes to PostgreSQL
- [ ] Health checks include PostgreSQL status
- [ ] Feature flag for database selection
- [ ] Backward compatibility with Neo4j maintained

**Technical Tasks (Level 3 - to be created later):**
- Create PostgreSQL service and connection management
- Implement facts table schema and migrations
- Convert CSV loading from Cypher to SQL
- Add dual-write capability with feature flags
- Update health check endpoints
- Create data validation utilities

**Files to Modify:**
- `packages/prism/src/database/postgres.service.ts` (new)
- `packages/prism/src/database/migrations/` (new)
- `packages/prism/src/database/database.module.ts`
- `packages/prism/src/database/neo4j.service.ts`
- `packages/prism/src/setup/setup.service.ts`
- `packages/prism/src/batch/batch.service.ts`

---

### Issue 2: Archivist Service Database Migration
**Type:** Feature  
**Component:** Archivist  
**Blocked By:** Prism Service Database Migration (for dual-write)  
**Estimated Duration:** 4-5 weeks  

**Description:**
Refactor Archivist service to use PostgreSQL as primary fact store while maintaining Neo4j compatibility during transition. Convert all Cypher queries to SQL equivalents.

**Acceptance Criteria:**
- [ ] PostgreSQL query service implemented
- [ ] All Cypher queries have SQL equivalents
- [ ] GEL to SQL converter implemented
- [ ] Query performance benchmarked and optimized
- [ ] Shadow read mode for validation
- [ ] All existing APIs work unchanged

**Technical Tasks (Level 3 - to be created later):**
- Create PostgreSQL service layer
- Implement SQL query builder
- Convert GEL parser to generate SQL
- Migrate fact CRUD operations
- Implement query result processing for SQL
- Add performance monitoring and optimization
- Create shadow read validation system
- Implement caching strategy

**Files to Modify:**
- `packages/archivist/src/postgres/` (new directory)
- `packages/archivist/src/fact/fact.service.ts`
- `packages/archivist/src/query/query.service.ts`
- `packages/archivist/src/query/GellishToSqlConverter.ts` (new)
- `packages/archivist/src/entity-retrieval/entity-retrieval.service.ts`
- `packages/archivist/src/graph/graph.service.ts`

**Query Conversion Patterns:**
- Graph traversals → Recursive CTEs
- Pattern matching → JOIN operations
- Text search → PostgreSQL full-text search
- Aggregations → GROUP BY with window functions

---

### Issue 3: Documentation and Cleanup Tasks
**Type:** Task  
**Component:** Multiple  
**Blocked By:** Archivist Service Database Migration  
**Estimated Duration:** 1 week  

**Description:**
Update documentation, remove Neo4j dependencies, and perform final cleanup after successful migration.

**Acceptance Criteria:**
- [ ] All Neo4j references removed from comments
- [ ] Documentation updated for PostgreSQL
- [ ] Neo4j removed from docker-compose
- [ ] Environment variables cleaned up
- [ ] Migration guide documented
- [ ] Rollback procedures documented

**Technical Tasks:**
- Update comments in websocket-clients and websocket-contracts
- Update README files and architecture documentation
- Remove Neo4j from docker-compose.yml
- Update environment variable templates
- Archive Neo4j-specific code
- Document migration procedures for other deployments

**Files to Modify:**
- `packages/websocket-clients/src/clients/ArchivistSocketClient.ts`
- `packages/websocket-contracts/src/services/clarity.ts`
- `docker-compose.yml`
- `.env.example`
- `README.md`
- Various documentation files

---

## Migration Phases (Implementation Strategy)

### Phase 1: Foundation (Weeks 1-2)
- Implement PostgreSQL services in Prism
- Create facts table schema
- Set up feature flags

### Phase 2: Dual-Write (Weeks 3-4)
- Enable writing to both databases
- Implement data validation
- Monitor for discrepancies

### Phase 3: Query Migration (Weeks 5-7)
- Convert Cypher queries to SQL
- Implement shadow reads
- Performance optimization

### Phase 4: Cutover (Weeks 8-9)
- Switch primary reads to PostgreSQL
- Monitor and validate
- Keep Neo4j as fallback

### Phase 5: Cleanup (Week 10)
- Remove Neo4j dependencies
- Update documentation
- Archive legacy code

---

## Risk Mitigation

**Rollback Strategy:**
- Feature flags for instant rollback
- Keep Neo4j data for 30 days post-migration
- Automated validation scripts
- Incremental service migration

**Validation Approach:**
- Dual-write with comparison
- Shadow read validation
- Automated testing suite
- Performance benchmarking

---

## Success Metrics

- **Performance:** Query response time ≤ current baseline
- **Reliability:** Zero data inconsistencies
- **Compatibility:** 100% API compatibility maintained
- **Testing:** All existing tests pass
- **Documentation:** Complete migration guide available