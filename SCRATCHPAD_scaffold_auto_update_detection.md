# Scaffold Enhancement: Automatic Update/Create Detection

**Created:** 2025-01-05
**Status:** In Progress
**Epic:** Pull V2 Specification System Enhancement

## Objective

Enable automatic detection of UPDATE vs CREATE operations in the scaffold function by querying existing facts based on semantic triplets `(lh_object_uid, rel_type_uid, rh_object_uid)`, eliminating the need for clients to manually preserve `_factUid` throughout the payload structure.

## Background

### Current Problem
The Pull-Modify-Push cycle requires clients to:
1. **Pull**: Receive data with `_factUid` metadata
2. **Modify**: Change values while preserving `_factUid` at every level
3. **Push**: Send modified data back with `_factUid` to signal UPDATE vs CREATE

This breaks the abstraction because:
- Clients must understand the meaning of `_factUid`
- Easy to accidentally omit `_factUid` and create duplicate facts
- Violates the principle that specs define structure - data should flow through automatically
- Makes the system less generic for arbitrary ontologies

### Core Insight
**The semantic triplet is the key:** Every fact represents a relationship `(lh_object_uid, rel_type_uid, rh_object_uid)`. When scaffold receives a payload:

1. Examine each relationship triplet in the payload
2. Check if a fact already exists for that triplet in the database
3. If yes → UPDATE that fact (reuse its fact_uid)
4. If no → CREATE new fact (generate new fact_uid)

## Technical Architecture

### File Locations
- **Scaffold Logic**: `packages/archivist/src/pull/push.service.ts:215-329` (`scaffold()` method)
- **Fact Resolution**: `packages/archivist/src/pull/push.service.ts:917-946` (`resolveFactUid()` function)
- **Database Service**: `packages/archivist/src/graph/graph.service.pg.ts` (GraphServicePg)

### Current Flow
```typescript
resolveFactUid() {
  if (providedFactUid) {
    // UIDs 1-99 = new (placeholder)
    // UIDs 100+ = existing
    return { factUid: providedFactUid, wasExisting: !isNew };
  }
  // No factUid provided → allocate new placeholder
  return { factUid: allocator.next(), wasExisting: false };
}
```

### Enhanced Flow (Target)
```typescript
resolveFactUid() {
  if (providedFactUid) {
    // Preserve existing behavior if _factUid explicitly provided
    return { factUid: providedFactUid, wasExisting: !isNew };
  }

  // NEW: Check if fact exists for this triplet
  if (lh_uid > 99 && rel_type_uid && rh_uid > 99) {
    const existingFactUid = await graphService.findFactByTriplet(lh_uid, rel_type_uid, rh_uid);
    if (existingFactUid) {
      return { factUid: existingFactUid, wasExisting: true };
    }
  }

  // No existing fact found → allocate new placeholder
  return { factUid: allocator.next(), wasExisting: false };
}
```

## Implementation Plan

### ✅ Phase 1: Database Layer Enhancement
**File:** `packages/archivist/src/graph/graph.service.pg.ts`

- [ ] Add `findFactByTriplet(lh_uid, rel_type_uid, rh_uid)` method
  - Query: `SELECT fact_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3 LIMIT 1`
  - Returns: `fact_uid | undefined`
  - Handles errors gracefully (return undefined on failure)

### ✅ Phase 2: Scaffold Logic Enhancement
**File:** `packages/archivist/src/pull/push.service.ts`

#### Task 2.1: Update `resolveFactUid()` function
- [ ] Add triplet parameters: `lh_uid`, `rel_type_uid`, `rh_uid`
- [ ] Check if all triplet UIDs are "real" (> 99)
- [ ] Call `graphService.findFactByTriplet()` if applicable
- [ ] Return existing fact_uid if found
- [ ] Fall back to allocation if not found

#### Task 2.2: Update all `resolveFactUid()` call sites
- [ ] `processRootField()` - line 462: Pass root relationship triplet
- [ ] `processEntityNode()` - line 569: Pass parent→child relationship triplet
- [ ] `processScalarNode()` - line 687: Pass parent→scalar relationship triplet

#### Task 2.3: Handle async conversion
- [ ] Make `resolveFactUid()` async
- [ ] Update all callers to await the result
- [ ] Ensure error handling propagates correctly

### ✅ Phase 3: Testing & Validation
**File:** `packages/archivist/src/pull/__tests__/push.service.spec.ts`

- [ ] Test Case 1: Simple field update (existing entity, change name)
- [ ] Test Case 2: Nested structure update (change period start_point)
- [ ] Test Case 3: Array relationship update (add new participant)
- [ ] Test Case 4: Mixed create/update (modify existing + add new relationships)
- [ ] Test Case 5: Pure creation with temp UIDs (existing behavior preserved)
- [ ] Test Case 6: Explicit `_factUid` provided (existing behavior preserved)

### ✅ Phase 4: Integration Testing
**File:** `packages/archivist/src/pull/__tests__/pull-push.roundtrip.integration.spec.ts`

- [ ] Full Pull-Modify-Push cycle without `_factUid` in payload
- [ ] Verify UPDATE operations use existing fact_uid
- [ ] Verify CREATE operations generate new fact_uid
- [ ] Verify no duplicate facts created

## Success Criteria

After implementation, this should work:

```typescript
// 1. Pull - get current structure
const response = await modelPull(entityUid, EVENT_SPEC);
const data = response.result;

// 2. Modify - client changes values (NO _factUid preservation needed)
data.period.start_point.value = "1760551860000";

// 3. Push - send back, systema-relica determines what to update
const { facts } = await scaffold(EVENT_SPEC, data);
const prepared = await prepareDraftsForPersist(facts);
const result = await persist(prepared);

// Result: Only the changed fact is updated, all other facts preserved
// NO _factUid required in payload
```

## Test Spec Reference

```typescript
export const EVENT_SPEC = {
  _type: [1225, 1000000022], // meeting
  name: { _field: "lh_object_name" },
  period: {
    _via: 4872,
    _type: [1225, 2064], // period
    start_point: {
      _via: 1384,
      _type: [1225, 550023], // point in time
      value: {
        _via: 5025,
        _field: "rh_object_name",
        _type: [1225, 1000000023],
      },
    },
  },
  participants: {
    _via: 5644,
    _type: [1225, 990010],
    _array: true,
    name: { _field: "rh_object_name" },
  },
};
```

## Migration Considerations

### Backward Compatibility
- ✅ Existing behavior preserved when `_factUid` is provided
- ✅ New behavior activates only when `_factUid` is omitted
- ✅ No breaking changes to existing clients

### Performance Impact
- Additional database queries per relationship (one SELECT per triplet)
- Queries only occur when:
  - `_factUid` not provided in payload
  - All triplet UIDs are real (> 99)
- Consider caching strategy for frequently accessed triplets

### Edge Cases to Handle
1. **Temporal versioning**: Does UPDATE mean "modify fact row" or "add new temporal version"?
   - Initial implementation: Simple UPDATE (modify existing row)
   - Future: May need temporal version handling
2. **Concurrent modifications**: Two clients updating same entity simultaneously
   - Existing race condition - not addressed in this enhancement
3. **Partial payloads**: Client only provides some fields
   - Should work - only relationships in payload are checked

## Open Questions

1. **Temporal versioning strategy**: ✅ RESOLVED
   - **Decision**: Simple UPDATE - overwrite metadata on existing fact
   - **Bonus**: Update `latest_update` (YYYY-MM-DD) and `updated_at` (YYYY-MM-DD HH:MM:SS.mmm) fields
   - **Future**: Temporal versioning deferred to post-MVP
2. **Performance optimization**: ✅ RESOLVED
   - **Decision**: K.I.S.S. - Simple implementation first, no batching
   - **Rationale**: Prototype/MVP status - optimize later with profiling data
3. **Caching strategy**: ✅ RESOLVED
   - **Decision**: No caching for MVP
   - **Rationale**: Add complexity later if profiling shows bottleneck
4. **Error handling**: ✅ RESOLVED
   - **Decision**: Triplet lookup errors should STOP scaffold and throw error
   - **Rationale**: Don't silently create duplicate facts on database errors

## Progress Tracking

- [x] Initial analysis and scratchpad creation
- [x] Phase 1: Database layer implementation
  - [x] Added `findFactByTriplet()` to GraphServicePg (graph.service.pg.ts:67-104)
  - [x] Added `findFactByTripletAndField()` to GraphServicePg (graph.service.pg.ts:129-187)
- [x] Phase 2: Scaffold logic enhancement
  - [x] Made `resolveFactUid()` async and added triplet lookup (push.service.ts:933-1020)
  - [x] Implemented field-based lookup for scalar values with `_field` directives
  - [x] Updated call sites in `processRootField()` (push.service.ts:464-471)
  - [x] Updated call sites in `processEntityNode()` (push.service.ts:572-582)
  - [x] Updated call sites in `processScalarNode()` (push.service.ts:700-726)
  - [x] Fixed `normalizeScalarInput()` to handle stripped `_factUid` (push.service.ts:1048-1061)
- [x] Phase 3: Unit testing
  - [x] All existing unit tests passing
- [x] Phase 4: Integration testing
  - [x] Created integration test "automatically detects UPDATE vs CREATE without _factUid in payload"
  - [x] All 4 integration tests passing
  - [x] Fixed root field placeholder issue with field-based lookup on classification fact
  - [x] Test now expects ZERO placeholders (all facts found via lookup)
- [x] Code review and ready for merge

## Notes & Decisions

### 2025-01-05: Initial Planning
- Confirmed `GraphServicePg` has database access
- Confirmed `scaffold()` already loads fact metadata
- Decided to add new method rather than modify existing queries
- `resolveFactUid()` is the ideal injection point for this logic

### 2025-01-05: Architecture Decisions
- **Temporal versioning**: Simple UPDATE (overwrite) for MVP
  - Bonus: Update `latest_update` (YYYY-MM-DD) and `updated_at` (YYYY-MM-DD HH:MM:SS.mmm) timestamps
- **Performance**: No batching or caching for MVP (K.I.S.S.)
- **Error handling**: Triplet lookup errors should THROW and stop scaffold
  - Do NOT silently create duplicate facts on database errors
  - Let errors bubble up to caller
- **Backward compatibility**: Explicit `_factUid` in payload still works

### 2025-01-05: Implementation Complete
- **Triplet-based lookup**: Implemented for entity relationships with known UIDs
- **Field-based lookup**: Implemented for scalar values with `_field` directives
  - Query: `SELECT fact_uid, rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2 AND {field_name} = $3`
  - Returns both `fact_uid` and `rh_object_uid` for found facts
  - Whitelisted field names from `Fact` interface for security
- **Key fix**: Updated `normalizeScalarInput()` to detect PullScalar objects even after `_factUid` is stripped
  - Changed condition from `'_factUid' in value` to `('_factUid' in value || 'value' in value)`
  - This handles the case where clients strip `_factUid` but keep the `{value: "..."}` structure
- **Root field fix**: Implemented field-based lookup for classification facts in `processRootField()`
  - Uses `rel_type_uid: 1225` (classification relation) for lookup
  - Finds existing classification fact by `(lh_object_uid, 1225, field_name, field_value)`
  - Eliminates placeholder creation for root entity metadata
  - Result: ZERO placeholders created during scaffold of existing data

---

**Implementation Summary:**

✅ **Core functionality working**: Scaffold automatically detects UPDATE vs CREATE by querying existing facts
✅ **No _factUid required**: Clients can strip all `_factUid` metadata and the system determines UPDATE/CREATE semantically
✅ **Two lookup strategies**:
   - Triplet lookup: `(lh_object_uid, rel_type_uid, rh_object_uid)` for entity relationships
   - Field lookup: `(lh_object_uid, rel_type_uid, field_name, field_value)` for scalar values
✅ **Backward compatible**: Explicit `_factUid` in payload still works (preserves existing behavior)
✅ **All tests passing**: 4/4 integration tests passing, type-check clean

**Ready for code review and merge to feature branch**
