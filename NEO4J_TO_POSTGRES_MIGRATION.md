# Neo4j to PostgreSQL Migration Analysis

## Executive Summary

This document provides a comprehensive analysis of migrating the Systema Relica fact store from Neo4j's graph database to PostgreSQL's relational model. The migration would transform the current reified graph representation (Entity nodes connected by Fact nodes) into a homogeneous single tabular form.

## Current Architecture

### Neo4j Implementation
- **Structure**: Graph database with two node types:
  - `Entity` nodes: Represent concepts/objects (uid property)
  - `Fact` nodes: Represent relationships with ~40 properties
- **Relationships**: Entity → Fact → Entity (connected via 'role' edges)
- **Storage Pattern**: Facts are stored as nodes with edges to their left-hand and right-hand entities
- **Access**: Cypher queries through Archivist's GraphService

### Current Fact Properties (from Fact interface)
```typescript
- Core triple: lh_object_uid, rel_type_uid, rh_object_uid, fact_uid
- Names: lh_object_name, rel_type_name, rh_object_name
- Metadata: language_uid, collection_uid, collection_name
- Temporal: effective_from, latest_update
- Context: lh_context_uid, rh_context_uid, validity_context_uid
- Roles: lh_role_uid, rh_role_uid
- Cardinalities: lh_cardinalities, rh_cardinalities
- Definitions: partial_definition, full_definition
- Additional: ~20 more properties for qualifications, approvals, etc.
```

## Proposed PostgreSQL Schema

### Facts Table Design
```sql
CREATE TABLE public.facts (
    -- Primary key
    fact_uid BIGINT PRIMARY KEY,
    
    -- Core triple
    lh_object_uid BIGINT NOT NULL,
    rel_type_uid BIGINT NOT NULL,
    rh_object_uid BIGINT NOT NULL,
    
    -- Names (denormalized for query performance)
    lh_object_name VARCHAR(500),
    rel_type_name VARCHAR(500),
    rh_object_name VARCHAR(500),
    
    -- Context and roles
    lh_context_uid BIGINT,
    lh_context_name VARCHAR(500),
    lh_role_uid BIGINT,
    lh_role_name VARCHAR(500),
    rh_role_uid BIGINT,
    rh_role_name VARCHAR(500),
    
    -- Cardinalities
    lh_cardinalities VARCHAR(50),
    rh_cardinalities VARCHAR(50),
    
    -- Language and collection
    language_uid BIGINT,
    language VARCHAR(50),
    collection_uid BIGINT,
    collection_name VARCHAR(500),
    
    -- Definitions
    partial_definition TEXT,
    full_definition TEXT,
    
    -- Temporal
    effective_from DATE,
    latest_update DATE,
    
    -- Metadata
    sequence INTEGER,
    uom_uid BIGINT,
    uom_name VARCHAR(500),
    remarks TEXT,
    approval_status VARCHAR(100),
    successor_uid BIGINT,
    author VARCHAR(255),
    reference VARCHAR(500),
    validity_context_uid BIGINT,
    validity_context_name VARCHAR(500),
    intention VARCHAR(500),
    
    -- Indexes for performance
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Critical indexes for query performance
CREATE INDEX idx_facts_lh_uid ON facts(lh_object_uid);
CREATE INDEX idx_facts_rh_uid ON facts(rh_object_uid);
CREATE INDEX idx_facts_rel_type ON facts(rel_type_uid);
CREATE INDEX idx_facts_collection ON facts(collection_uid);
CREATE INDEX idx_facts_lh_name ON facts(lh_object_name);
CREATE INDEX idx_facts_rh_name ON facts(rh_object_name);
CREATE INDEX idx_facts_triple ON facts(lh_object_uid, rel_type_uid, rh_object_uid);

-- Full-text search indexes
CREATE INDEX idx_facts_partial_def_fts ON facts USING gin(to_tsvector('english', partial_definition));
CREATE INDEX idx_facts_full_def_fts ON facts USING gin(to_tsvector('english', full_definition));
```

### Entities Table (Optional but Recommended)
```sql
CREATE TABLE public.entities (
    uid BIGINT PRIMARY KEY,
    name VARCHAR(500),
    type_uid BIGINT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_entities_name ON entities(name);
CREATE INDEX idx_entities_type ON entities(type_uid);
```

## Migration Work Breakdown

### 1. Database Setup (Prism Service)
- **Location**: `packages/prism/src/database/`
- **New Files**:
  - `postgres.service.ts` - PostgreSQL connection and query execution
  - `migrations/001_create_facts_table.sql` - Schema creation
- **Modified Files**:
  - `database.module.ts` - Add PostgreSQL provider
  - `neo4j.service.ts` - Keep for backward compatibility during transition
- **Tasks**:
  - Create PostgreSQL service with connection pooling
  - Implement schema creation and migration system
  - Update CSV loading to insert into PostgreSQL instead of Neo4j
  - Modify `loadNodesFromCsv` → `loadEntitiesFromCsv` (insert into entities table)
  - Modify `loadRelationshipsFromCsv` → `loadFactsFromCsv` (insert into facts table)

### 2. Archivist Service Refactoring
- **Location**: `packages/archivist/src/`
- **New Files**:
  - `postgres/postgres.service.ts` - PostgreSQL query service
  - `postgres/fact-postgres.service.ts` - Fact operations for PostgreSQL
  - `postgres/query-builder.service.ts` - SQL query construction
- **Modified Files**:
  - `fact/fact.service.ts` - Abstract interface, delegate to PostgreSQL
  - `query/query.service.ts` - Replace Cypher with SQL
  - `query/GellishToCypherConverter.ts` → `GellishToSqlConverter.ts`
  - `graph/graph.service.ts` - Keep for transition, add PostgreSQL alternative methods
- **Tasks**:
  - Create SQL equivalents for all Cypher queries
  - Implement fact CRUD operations with PostgreSQL
  - Convert GEL parser output to SQL instead of Cypher
  - Update entity retrieval to use PostgreSQL
  - Maintain backward compatibility with feature flags

### 3. Query Pattern Conversions

#### Graph Traversal → SQL Joins
```sql
-- Neo4j: MATCH (a:Entity)-[:role]-(f:Fact)-[:role]-(b:Entity) WHERE f.rel_type_uid = 1146
-- PostgreSQL:
SELECT * FROM facts WHERE rel_type_uid = 1146;

-- Neo4j: Path queries for hierarchies
-- PostgreSQL: Recursive CTEs
WITH RECURSIVE hierarchy AS (
    SELECT * FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1146
    UNION ALL
    SELECT f.* FROM facts f
    JOIN hierarchy h ON f.lh_object_uid = h.rh_object_uid
    WHERE f.rel_type_uid = 1146
)
SELECT * FROM hierarchy;
```

#### Text Search
```sql
-- Neo4j: Complex MATCH with text contains
-- PostgreSQL:
SELECT * FROM facts 
WHERE (lower(lh_object_name) LIKE lower('%searchterm%')
   OR to_tsvector('english', partial_definition) @@ plainto_tsquery('english', 'searchterm'))
AND collection_uid = $1
ORDER BY lh_object_name
LIMIT $2 OFFSET $3;
```

### 4. Performance Optimizations

#### Caching Strategy
- Keep Redis for frequently accessed facts
- Implement materialized views for common query patterns
- Use PostgreSQL's built-in query caching

#### Batch Operations
```sql
-- Bulk insert with COPY for CSV loading
COPY facts FROM '/path/to/facts.csv' WITH (FORMAT csv, HEADER true);

-- Or using INSERT with multiple values
INSERT INTO facts (fact_uid, lh_object_uid, rel_type_uid, rh_object_uid, ...)
VALUES 
  ($1, $2, $3, $4, ...),
  ($5, $6, $7, $8, ...),
  ...
ON CONFLICT (fact_uid) DO UPDATE SET ...;
```

### 5. Migration Strategy

#### Phase 1: Dual-Write (2-3 weeks)
1. Implement PostgreSQL schema and services
2. Add feature flag: `USE_POSTGRES_FACTS`
3. Write to both Neo4j and PostgreSQL
4. Read from Neo4j by default

#### Phase 2: Shadow Reads (2-3 weeks)
1. Compare query results between databases
2. Log discrepancies for investigation
3. Optimize PostgreSQL queries
4. Build confidence in new system

#### Phase 3: Gradual Cutover (2-3 weeks)
1. Switch read operations to PostgreSQL by service
2. Monitor performance metrics
3. Keep Neo4j as fallback
4. Implement rollback procedures

#### Phase 4: Cleanup (1 week)
1. Remove Neo4j write operations
2. Archive Neo4j data
3. Remove Neo4j dependencies
4. Update documentation

## Risk Analysis

### Technical Risks
1. **Query Performance**: Some graph traversals may be slower in SQL
   - Mitigation: Recursive CTEs, materialized views, proper indexing
2. **Data Consistency**: During dual-write phase
   - Mitigation: Transaction coordination, validation checks
3. **Memory Usage**: Large result sets in PostgreSQL
   - Mitigation: Pagination, streaming results, connection pooling

### Operational Risks
1. **Downtime**: Migration could require maintenance windows
   - Mitigation: Blue-green deployment, feature flags
2. **Data Loss**: Potential for facts to be lost during migration
   - Mitigation: Comprehensive backup strategy, validation scripts
3. **Rollback Complexity**: Difficult to revert after Phase 3
   - Mitigation: Keep Neo4j data for 30 days post-migration

## Benefits of Migration

### Performance
- **Faster Simple Queries**: Direct table lookups vs graph traversals
- **Better Aggregations**: SQL GROUP BY more efficient than Cypher
- **Improved Concurrency**: PostgreSQL's MVCC vs Neo4j's locking

### Operational
- **Unified Database**: All data in PostgreSQL (users, facts, environments)
- **Simpler Backup**: Single database backup strategy
- **Better Tooling**: Mature PostgreSQL ecosystem
- **Cost Reduction**: One less database system to maintain

### Development
- **Familiar Technology**: More developers know SQL than Cypher
- **Better ORM Support**: Can use TypeORM/Prisma if desired
- **Simpler Testing**: Easier to mock and test SQL queries

## Challenges and Considerations

### Loss of Graph Features
- **No Native Path Queries**: Must use recursive CTEs
- **No Automatic Relationship Traversal**: Must explicitly join
- **Loss of Visual Graph Tools**: Neo4j Browser useful for debugging

### Query Complexity
- **Hierarchy Queries**: More complex in SQL
- **Many-to-Many Relations**: Require careful indexing
- **Dynamic Schemas**: Harder to extend fact properties

### Migration Effort
- **Estimated Time**: 8-10 weeks for full migration
- **Team Resources**: 2-3 developers
- **Testing Overhead**: Extensive validation required

## Recommendations

1. **Proceed with Migration** if:
   - Current Neo4j performance is a bottleneck
   - Operational simplicity is a priority
   - Team has strong SQL expertise

2. **Defer Migration** if:
   - Complex graph algorithms are planned
   - Current performance is acceptable
   - Resources needed for other priorities

3. **Hybrid Approach** (Alternative):
   - Keep Neo4j for complex graph operations
   - Use PostgreSQL for simple fact storage
   - Sync between systems as needed

## Next Steps

If proceeding with migration:

1. **Create Detailed Design Document**
   - Finalize PostgreSQL schema
   - Document all query conversions
   - Define rollback procedures

2. **Build Proof of Concept**
   - Implement core fact operations in PostgreSQL
   - Benchmark performance comparisons
   - Validate query equivalence

3. **Create Migration Issues**
   - Database schema creation
   - Prism service updates
   - Archivist service refactoring
   - Testing and validation
   - Documentation updates

## Appendix: Key Files to Modify

### Prism Service
- `/packages/prism/src/database/neo4j.service.ts`
- `/packages/prism/src/setup/setup.service.ts`
- `/packages/prism/src/batch/batch.service.ts`

### Archivist Service
- `/packages/archivist/src/graph/graph.service.ts`
- `/packages/archivist/src/graph/queries.ts`
- `/packages/archivist/src/fact/fact.service.ts`
- `/packages/archivist/src/query/query.service.ts`
- `/packages/archivist/src/query/GellishToCypherConverter.ts`
- `/packages/archivist/src/entity-retrieval/entity-retrieval.service.ts`

### Configuration
- `/docker-compose.yml` - Remove Neo4j after migration
- `/.env` - Update database configuration
- `/packages/dataplex/init_scripts/postgres/init.sql` - Add facts table

### Testing
- All test files using Neo4j mocks
- Integration tests for data consistency
- Performance benchmarking scripts