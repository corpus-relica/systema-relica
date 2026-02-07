# Entity-Retrieval Module PostgreSQL Migration Plan

## Current State Analysis

### Module Overview
The entity-retrieval module provides functionality for:
- Retrieving and managing collections
- Determining entity types (kind/individual/qualification)
- Updating and deleting collections with transactional consistency
- Counting facts within collections

### Current Usage
- **REST Controller**: `/retrieveEntity/*` endpoints - appears unused in Archivist but called from Portal
- **WebSocket Handlers**: Actively used through `entity.handlers.ts`
- **Service Dependencies**:
  - CacheService (for descendants)
  - GraphService (Neo4j queries)
  - FactService (for classification data)

### Active Methods Used
1. `getEntityType(uid)` - WebSocket handler
2. `getCollections(includeCounts)` - WebSocket handler
3. `updateCollection(uid, name, description)` - WebSocket handler
4. `deleteCollection(uid, factHandling)` - WebSocket handler

## Migration Strategy

### Phase 1: Service Migration to PostgreSQL

#### 1.1 Update GraphService Usage
**Current**: Uses `GraphService` (Neo4j)
**Target**: Use `GraphServicePg` (PostgreSQL)

```typescript
// Change import
import { GraphServicePg } from '../graph/graph.service.pg';

// Update constructor
constructor(
  private readonly cacheService: CacheService,
  private readonly graphService: GraphServicePg,  // Changed
  private readonly factService: FactService,
)
```

#### 1.2 Convert Cypher Queries to PostgreSQL

##### getCollectionFactCount
**Current Neo4j**:
```cypher
MATCH (f:Fact {collection_uid: $collectionUid})
RETURN count(f) as factCount
```

**PostgreSQL Equivalent**:
```sql
SELECT COUNT(*) as "factCount"
FROM facts
WHERE collection_uid = $1
```

##### getEntityType
**Current Neo4j**:
```cypher
MATCH ()--(r)-->()
WHERE r.lh_object_uid = $uid
  AND (r.rel_type_uid = 1146 OR r.rel_type_uid = 1726 OR r.rel_type_uid = 1225)
RETURN r
```

**PostgreSQL Equivalent**:
```sql
SELECT rel_type_uid
FROM facts
WHERE lh_object_uid = $1
  AND rel_type_uid IN (1146, 1726, 1225)
LIMIT 1
```

##### updateCollection (Transaction)
**Current Neo4j Transaction**:
```cypher
// Update collection entity
MATCH (f:Fact {lh_object_uid: $collectionUid, rel_type_uid: 1225})
SET f.lh_object_name = $newName,
    f.partial_definition = $newDescription,
    f.full_definition = $newDescription
RETURN f

// Update referencing facts
MATCH (f:Fact {collection_uid: $collectionUid})
SET f.collection_name = $newName
RETURN count(f) as updatedFactCount
```

**PostgreSQL Transaction**:
```sql
BEGIN;

-- Update collection entity
UPDATE facts
SET lh_object_name = $2,
    partial_definition = $3,
    full_definition = $3
WHERE lh_object_uid = $1 AND rel_type_uid = 1225
RETURNING *;

-- Update referencing facts
UPDATE facts
SET collection_name = $2
WHERE collection_uid = $1
RETURNING COUNT(*) as "updatedFactCount";

COMMIT;
```

##### deleteCollection (Transaction)
**Current Neo4j Transaction with move_to_default**:
```cypher
// Move facts to default collection
MATCH (f:Fact {collection_uid: $collectionUid})
SET f.collection_uid = 1049,
    f.collection_name = "facts about concepts"
RETURN count(f) as movedCount

// Delete collection entity
MATCH (f:Fact {lh_object_uid: $collectionUid, rel_type_uid: 1225})
DETACH DELETE f
```

**PostgreSQL Transaction**:
```sql
BEGIN;

-- Move facts to default collection
UPDATE facts
SET collection_uid = 1049,
    collection_name = 'facts about concepts'
WHERE collection_uid = $1;

-- Delete collection entity
DELETE FROM facts
WHERE lh_object_uid = $1 AND rel_type_uid = 1225;

COMMIT;
```

**Current Neo4j Transaction with clear**:
```cypher
// Clear collection references
MATCH (f:Fact {collection_uid: $collectionUid})
REMOVE f.collection_uid, f.collection_name
RETURN count(f) as clearedCount
```

**PostgreSQL Transaction**:
```sql
BEGIN;

-- Clear collection references
UPDATE facts
SET collection_uid = NULL,
    collection_name = NULL
WHERE collection_uid = $1;

-- Delete collection entity
DELETE FROM facts
WHERE lh_object_uid = $1 AND rel_type_uid = 1225;

COMMIT;
```

### Phase 2: Transaction Handling Updates

#### Current Neo4j Transaction Pattern:
```typescript
const session = this.graphService.getWriteSession();
const transaction = session.beginTransaction();
try {
  // operations
  await transaction.commit();
} catch (error) {
  await transaction.rollback();
} finally {
  await session.close();
}
```

#### PostgreSQL Transaction Pattern:
```typescript
const client = await this.graphService.getClient();
try {
  await client.query('BEGIN');
  // operations
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
}
```

### Phase 3: Parameter Format Updates

#### Neo4j Named Parameters:
```typescript
await this.graphService.execQuery(query, {
  collectionUid,
  newName,
  newDescription
});
```

#### PostgreSQL Positional Parameters:
```typescript
await this.graphService.execQuery(query, [
  collectionUid,
  newName,
  newDescription
]);
```

### Phase 4: Result Processing Updates

#### Neo4j Result Processing:
```typescript
const result = await this.graphService.execQuery(query, params);
if (result[0]) {
  const record = result[0].toObject();
  const count = this.graphService.resolveNeo4jInt(record.factCount);
}
```

#### PostgreSQL Result Processing:
```typescript
const result = await this.graphService.execQuery(query, params);
if (result.rows[0]) {
  const count = parseInt(result.rows[0].factCount);
}
```

### Phase 5: Remove REST Controller

Since the REST controller appears unused (only WebSocket handlers are active):
1. Delete `entity-retrieval.controller.ts`
2. Delete `entity-retrieval.controller.spec.ts.disabled`
3. Remove controller from FactModule providers

### Phase 6: Testing Strategy

1. **Unit Tests**:
   - Test each query conversion independently
   - Verify transaction rollback behavior
   - Test parameter passing

2. **Integration Tests**:
   - Test WebSocket handlers still work
   - Verify collections CRUD operations
   - Test entity type detection

3. **Data Verification**:
   - Compare results between Neo4j and PostgreSQL versions
   - Verify transaction atomicity
   - Test edge cases (system collections, empty collections)

## Implementation Order

1. **Branch Setup**: Create feature branch for migration
2. **Service Migration**:
   - Update imports and constructor
   - Convert all queries to PostgreSQL
   - Update transaction handling
   - Fix parameter formats
   - Update result processing
3. **Controller Removal**: Remove unused REST endpoints
4. **Testing**: Run tests through WebSocket handlers
5. **Documentation**: Update inline comments and docs
6. **PR Creation**: Submit for review

## Risk Mitigation

1. **System Collections Protection**: Maintain list of protected collection UIDs (1049, 970178)
2. **Transaction Safety**: Ensure proper rollback on errors
3. **Data Integrity**: Test that collection updates cascade properly to facts
4. **Performance**: Consider adding indexes for collection_uid if not present

## Success Criteria

- [ ] All WebSocket handlers continue to work
- [ ] Collections can be created, updated, listed, and deleted
- [ ] Entity type detection returns correct values
- [ ] Transactions maintain data consistency
- [ ] No Neo4j dependencies remain in the module
- [ ] REST controller removed (if confirmed unused)
- [ ] All tests pass