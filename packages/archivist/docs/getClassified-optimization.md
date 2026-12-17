# getClassified Optimization Notes

## Overview
Optimized the `getClassified` method in the FactService to use a single SQL query with PostgreSQL's `ANY` operator when querying for multiple types in recursive mode.

## Performance Improvement
- **Before**: N database queries for N subtypes (e.g., 20 subtypes = 20 queries)
- **After**: 1 database query regardless of subtype count
- **Impact**: Significant performance improvement for deep type hierarchies

## Changes Made

### 1. Database Query Optimization
Added new query `classifiedMultiple` in `packages/archivist/src/graph/queries.pg.ts`:
```sql
SELECT * FROM facts
WHERE rh_object_uid = ANY($1::bigint[]) AND rel_type_uid = 1225
```

### 2. FactService Update
Modified `getClassified` method in `packages/archivist/src/fact/fact.service.ts`:
- Collects all subtype UIDs including the parent type
- Makes single query using `classifiedMultiple` with array of UIDs
- Processes all results in one pass

### 3. Portal API Enhancement
Updated Portal endpoint to accept `recursive` parameter:
- **Endpoint**: `GET /fact/classified`
- **Parameters**:
  - `uid` (required): Entity UID
  - `recursive` (optional): Include all subtypes (boolean)
- **Example**: `/fact/classified?uid=730044&recursive=true`

### 4. WebSocket Support
The WebSocket infrastructure already supported recursive flag:
- ArchivistSocketClient has both `getClassified(uid)` and `getClassifiedRecursive(uid)` methods
- WebSocket handler properly passes `recursive` flag to service

## Usage Examples

### Non-recursive (single type)
```typescript
// Get entities classified as "Physical Object" only
await factsService.getClassified(730044, false);
```

### Recursive (type and all subtypes)
```typescript
// Get entities classified as "Physical Object" or any of its subtypes
await factsService.getClassified(730044, true);
```

## Testing
Created comprehensive test suite in `packages/archivist/src/fact/__tests__/getClassified-optimization.spec.ts` that verifies:
- Single query execution in recursive mode
- Correct parameter passing
- Proper handling of empty results
- Non-recursive mode still works correctly

## Integration with client applications
This optimization is particularly beneficial to client applications when:
- Displaying all instances of a type and its subtypes
- Building type hierarchies with instance counts
- Filtering entities by classification in recursive mode

## Future Considerations
- Could add caching for frequently requested type hierarchies
- Consider batch endpoint for multiple type queries
- May want to add pagination for very large result sets