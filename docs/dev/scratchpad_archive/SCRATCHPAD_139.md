# Phase 4: Integrate Query Results with Environment Loading Workflow - #RLC-139

## Issue Details
- Linear URL: https://linear.app/systema-relica/issue/RLC-139/phase-4-integrate-query-results-with-environment-loading-workflow
- Status: In Progress
- Priority: High  
- Labels: []
- Parent Issue: RLC-135 - Enable GEL Query Mode in Knowledge Integrator Graph Interface
- GitHub Issue: #194

## Description

Connect GEL query results to the existing environment loading workflow so that query results seamlessly integrate with the graph visualization and user environment, just like search results do.

### Current Environment Loading Workflow

**File**: `packages/knowledge-integrator/src/pages/Graph.tsx`

**Current** `handleSearchUIClose` function (lines 118-134):

```typescript
const handleSearchUIClose = async (res: any) => {
  setSearchUIOpen(false);

  if (!res) return;

  console.log("Search UI closed with result:", authStore.userId, res);

  const identityx = await authProvider.getIdentity();
  console.log("authprovider userId:", identityx);
  const { lh_object_uid } = res;
  portalSocket.send(USER + ":loadSpecializationHierarchy", {
    uid: lh_object_uid,
    userId: authStore.userId || identityx?.id || "unknown",
    environmentId: rootStore.environmentId,
  });
  selectNode(lh_object_uid);
};
```

### Problem Statement

- **Search results**: Return single entity with `lh_object_uid` that can be directly loaded
- **Query results**: Return multiple facts/relationships that may involve multiple entities
- **Current workflow**: Designed for single entity selection from search

Current query response structure:
```typescript
{
  facts: Array<Fact>,           // Array of fact objects
  groundingFacts?: Array<Fact>, // Optional grounding facts
  vars?: Array,                 // Query variables
  totalCount: number            // Total result count
}
```

## Acceptance Criteria

- [ ] Query results load entities into the graph visualization
- [ ] Multiple entities from query results are loaded into environment
- [ ] First entity from query results is automatically selected
- [ ] Search results continue to work as before (single entity loading)
- [ ] Empty query results are handled gracefully
- [ ] Error handling works for entity loading failures
- [ ] Loaded entities appear in the graph and can be interacted with
- [ ] Query result facts are properly integrated with existing fact data
- [ ] Performance is acceptable for large query results (100+ entities)

## Branch Strategy
- Base branch: develop-ts
- Feature branch: feature/rlc-139-phase-4-integrate-query-results-with-environment-loading
- Current branch: develop-ts

## Precision Implementation Checklist

- [ ] Setup: Create and checkout feature branch from develop-ts
- [ ] Update `handleSearchUIClose` function to detect query vs search results
- [ ] Implement `loadQueryResultEntities` helper function to extract unique entity UIDs
- [ ] Add entity loading logic using `PortalUserActions.LOAD_ENTITIES`
- [ ] Update import to use `PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY` instead of string concatenation
- [ ] Add error handling and edge cases for empty/malformed query results
- [ ] Add console logging for debugging and user feedback
- [ ] Testing: Test with single entity queries, multi-entity queries, empty results
- [ ] Testing: Verify search mode compatibility
- [ ] Documentation: Add inline comments explaining query vs search handling
- [ ] Final: Self-review and cleanup

## Technical Implementation Plan

### 1. Update handleSearchUIClose Function

Replace the current function to handle both search and query results:

```typescript
const handleSearchUIClose = async (res: any) => {
  setSearchUIOpen(false);

  if (!res) return;

  console.log("Search UI closed with result:", authStore.userId, res);

  const identityx = await authProvider.getIdentity();
  const userId = authStore.userId || identityx?.id || "unknown";
  const environmentId = rootStore.environmentId;

  // Handle different result types
  if (res.lh_object_uid) {
    // Single entity result (search mode)
    portalSocket.send(PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY, {
      uid: res.lh_object_uid,
      userId,
      environmentId,
    });
    selectNode(res.lh_object_uid);
  } else if (res.facts && Array.isArray(res.facts)) {
    // Query result with multiple facts
    await loadQueryResultEntities(res, userId, environmentId);
  }
};
```

### 2. Implement loadQueryResultEntities Helper

```typescript
const loadQueryResultEntities = async (
  queryResult: any, 
  userId: string, 
  environmentId: string
) => {
  try {
    const { facts = [], groundingFacts = [] } = queryResult;
    
    if (facts.length === 0) {
      console.log("No facts in query results");
      return;
    }
    
    const allFacts = [...facts, ...groundingFacts];
    
    // Extract all unique entity UIDs
    const entityUIDs = new Set<number>();
    
    allFacts.forEach((fact: any) => {
      if (fact.lh_object_uid) entityUIDs.add(fact.lh_object_uid);
      if (fact.rh_object_uid) entityUIDs.add(fact.rh_object_uid);
    });

    const uniqueUIDs = Array.from(entityUIDs);
    
    if (uniqueUIDs.length > 0) {
      // Load all entities from query results
      portalSocket.send(PortalUserActions.LOAD_ENTITIES, {
        uids: uniqueUIDs,
        userId,
        environmentId,
      });
      
      // Select the first entity for initial focus
      selectNode(uniqueUIDs[0]);
      
      console.log(`Loaded ${uniqueUIDs.length} entities from query results:`, uniqueUIDs);
    }
    
  } catch (error) {
    console.error("Error loading query result entities:", error);
    // Could show user notification about loading failure
  }
};
```

### 3. Update Imports

Ensure proper import of Portal user actions:

```typescript
import { PortalUserActions } from "@relica/websocket-contracts";
```

## Technical Notes

### Portal Actions Available
- `PortalUserActions.LOAD_ENTITIES` - for loading multiple entities from query results  
- `PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY` - for single entity from search results

### Current State Analysis
- Current code uses string concatenation: `USER + ":loadSpecializationHierarchy"` where `USER = "user"`
- Should be updated to use the contract constant: `PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY`
- `PortalUserActions.LOAD_ENTITIES` already exists and accepts `uids: z.array(z.number())`

### Entity Selection Strategy
- Automatically load all unique entities from query results
- Select first entity for initial focus
- Could be enhanced later with user selection interface

### Performance Considerations
- Large query results (100+ entities) may impact graph performance
- Consider pagination or chunking for very large result sets
- Monitor memory usage with large entity sets

## Work Log

### 2025-07-26 - Implementation Complete

**Commit 2fe0a6a**: feat(knowledge-integrator): integrate query results with environment loading

✅ **Major Implementation Tasks Completed**:
- Added `loadQueryResultEntities` helper function that extracts unique entity UIDs from both `facts` and `groundingFacts` arrays
- Updated `handleSearchUIClose` to detect result type (search vs query) and route accordingly
- Implemented entity loading using `PortalUserActions.LOAD_ENTITIES` for query results
- Replaced string concatenation (`USER + ":loadSpecializationHierarchy"`) with proper contract constant `PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY`
- Added comprehensive console logging for debugging
- Implemented error handling with try/catch blocks
- Added inline comments explaining query vs search result handling

**Code Changes**:
- `loadQueryResultEntities`: Extracts unique UIDs from facts, loads all entities, selects first one
- `handleSearchUIClose`: Now detects `res.lh_object_uid` (search) vs `res.facts` (query) and handles appropriately
- Error handling for empty facts, malformed results, and loading failures
- Comprehensive logging for debugging workflow

**Commit 3551cd4**: fix(knowledge-integrator): correct userId type consistency

✅ **Final Implementation Tasks Completed**:
- Fixed type consistency for userId parameter (string → number)
- Removed unnecessary fallback to align with WebSocket contract schema
- Verified build compiles successfully
- Code review and cleanup completed

**Current Status**: ✅ IMPLEMENTATION COMPLETE - Ready for testing and integration

## Questions/Blockers

✅ **Resolved**: Core functionality prioritized over performance limits and progress indicators
- **Dependency**: Requires Phase 3 (WebSocket query execution) to be completed first

## Time Estimate

**2-3 hours** (medium complexity)
- 1 hour: Implement query result entity extraction and loading
- 30 minutes: Update handleSearchUIClose function  
- 30 minutes: Error handling and edge cases
- 1 hour: Testing and validation

## Testing Strategy

1. **Single Entity Query**: Test queries that return facts for one entity
2. **Multi-Entity Query**: Test queries that return facts across multiple entities
3. **Complex Query Results**: Test with queries returning many facts/entities
4. **Empty Results**: Test with queries that return no results
5. **Search Compatibility**: Verify search mode still works correctly
6. **Graph Integration**: Verify loaded entities appear and function in graph
7. **Performance**: Test with large query results
8. **Error Scenarios**: Test with malformed query results