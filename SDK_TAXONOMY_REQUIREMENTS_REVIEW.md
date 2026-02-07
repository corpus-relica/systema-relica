# SDK Taxonomy Requirements - Implementation Review & Plan

## Executive Summary

The Relica SDK (Phase 1) requires two Portal API additions for taxonomy-based method resolution:
1. **HTTP endpoint for `getSpecializationHierarchy`** (Medium Priority)
2. **`_taxonomy` field in Pull API responses** (High Priority)

## Current State Analysis

### ✅ What Already Exists

1. **Archivist Implementation** (`packages/archivist/src/gellish-base/gellish-base.service.ts:31`)
   - `getSpecializationHierarchy(uid)` method is battle-tested and production-ready
   - Returns: `{ facts: [...], concepts: [{ uid },...] }`
   - Concepts array is ordered from **specific to general** (e.g., `[Car, Vehicle, PhysicalObject, Anything]`)

2. **WebSocket Client Support** (`packages/websocket-clients/src/clients/ArchivistSocketClient.ts:88`)
   - `getSpecializationHierarchy()` already exposed via ArchivistSocketClient
   - Supports both single-arg and dual-arg signatures (with/without userId)

3. **Portal Model Controller** (`packages/portal/src/model/model.controller.ts`)
   - Has comprehensive REST API structure
   - Uses ModelService → ClaritySocketClient pattern
   - Already has preview, pull, scaffold, persist endpoints

4. **Pull API Implementation** (`packages/portal/src/model/model.controller.ts:467`)
   - POST `/model/pull` endpoint exists
   - Forwards spec to Clarity via `modelService.fetchPull()`
   - Current response structure:
     ```json
     {
       "success": true,
       "result": {
         "_uid": 12345,
         "name": { "_factUid": 999, "value": "..." },
         // NO _taxonomy field currently
       }
     }
     ```

### ❌ What's Missing

1. **No HTTP endpoint for `getSpecializationHierarchy`**
   - SDK needs HTTP access (not just WebSocket)
   - Should be at `/gellish-base/specialization-hierarchy/:uid` or `/model/specialization-hierarchy/:uid`

2. **No `_taxonomy` in Pull responses**
   - Pull API doesn't include entity's taxonomy path
   - Forces SDK to make extra round-trip for hierarchy
   - SDK currently defaults to `[1]` (Anything) when missing

## Requirements Analysis

### Requirement 1: HTTP Endpoint for getSpecializationHierarchy

**Proposed Route**: `GET /model/specialization-hierarchy/:uid`

**Why Model Controller?**
- Gellish-base operations are semantic/model-level concerns
- Model controller already handles kind/individual operations
- Consistent with existing model endpoints pattern
- Alternative: Could be `/gellish-base/...` but model controller is more discoverable

**Implementation Approach**:
```typescript
// In ModelController
@Get('specialization-hierarchy/:uid')
async getSpecializationHierarchy(
  @User() user: any,
  @Param('uid', ParseIntPipe) uid: number
) {
  // Call via ArchivistSocketClient
  return this.modelService.getSpecializationHierarchy(uid);
}

// In ModelService
async getSpecializationHierarchy(uid: number) {
  // Need to add ArchivistSocketClient injection
  return await this.archivistClient.getSpecializationHierarchy(uid);
}
```

**Response Format**:
```json
{
  "success": true,
  "data": {
    "facts": [
      { "lh_object_uid": 123, "rel_type_uid": 1146, "rh_object_uid": 456 }
    ],
    "concepts": [
      { "uid": 123 },  // Car (specific)
      { "uid": 456 },  // Vehicle
      { "uid": 1 }     // Anything (general)
    ]
  }
}
```

**Notes**:
- Concepts array order is CRITICAL: specific → general
- This is how Archivist already returns it
- SDK walks this array from index 0 to find methods

### Requirement 2: Include `_taxonomy` in Pull API Responses

**Current Pull Flow**:
1. Frontend/SDK sends Pull spec to Portal
2. Portal forwards to Clarity via `fetchPull(rootUid, spec)`
3. Clarity processes spec and returns shaped object
4. Portal returns result to client

**Proposed Enhancement**:

**Option A: Modify Pull Spec (Recommended)**
```typescript
// In ModelService.fetchPull()
async fetchPull(rootUid: number, spec: any) {
  // Automatically add _taxonomy to spec if not present
  const enhancedSpec = {
    ...spec,
    _taxonomy: spec._taxonomy ?? {
      _via: 1225,      // "is classified as" relation
      _recursive: true, // Get full path to root
      _array: true      // Return as array
    }
  };

  return await this.clarityClient.fetchPull(rootUid, enhancedSpec);
}
```

**Option B: Post-Process Response**
```typescript
// In ModelService.fetchPull()
async fetchPull(rootUid: number, spec: any) {
  const result = await this.clarityClient.fetchPull(rootUid, spec);

  // If _taxonomy not in spec and not in result, fetch it
  if (!spec._taxonomy && !result?.result?._taxonomy) {
    const hierarchy = await this.archivistClient.getSpecializationHierarchy(rootUid);
    // Extract UIDs from hierarchy.concepts in order
    result.result._taxonomy = hierarchy.concepts.map(c => c.uid);
  }

  return result;
}
```

**Recommended Approach**: **Option A** (Modify Pull Spec)
- Cleaner: Leverage existing Pull spec mechanism
- No need for separate hierarchy call
- Clarity already knows how to traverse taxonomy via 1225 relation
- Maintains separation of concerns

**Expected Response**:
```json
{
  "success": true,
  "result": {
    "_uid": 12345,
    "_taxonomy": [67890, 730044, 1],  // [Meeting, Occurrence, Anything]
    "name": { "_factUid": 999, "value": "Team Standup" }
  }
}
```

**Edge Cases**:
- If entity is a kind (not individual): taxonomy should be its own specialization hierarchy
- If entity is unclassified: taxonomy should be `[1]` (Anything)
- If user explicitly provides `_taxonomy` in spec: respect their specification

## Implementation Dependencies

### Service Dependencies

**Current**:
- ModelService → ClaritySocketClient ✅

**Required**:
- ModelService → ClaritySocketClient ✅ (existing)
- ModelService → ArchivistSocketClient ⚠️ (needed for Option B or endpoint)

### Contract Dependencies

Check if Pull spec supports nested field specs with `_via`, `_recursive`, `_array`:
- Need to verify Clarity's Pull implementation handles this
- Check `packages/websocket-contracts/src/services/archivist/pull.ts`

## Testing Strategy

### 1. getSpecializationHierarchy Endpoint Testing

```bash
# Test with known entity (e.g., Meeting = 730044)
curl -H "Authorization: Bearer $TOKEN" \
  http://localhost:2204/model/specialization-hierarchy/730044

# Expected: { success: true, data: { facts: [...], concepts: [{ uid: 730044 }, { uid: 1 }] }}
```

### 2. Pull API _taxonomy Testing

```bash
# Test Pull with _taxonomy
curl -X POST http://localhost:2204/model/pull \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "rootUid": 12345,
    "spec": {
      "name": { "_field": "lh_object_name" },
      "_taxonomy": { "_via": 1225, "_recursive": true, "_array": true }
    }
  }'

# Expected: { success: true, result: { _uid: 12345, _taxonomy: [...], name: {...} }}
```

### 3. SDK Integration Testing

```typescript
// SDK should be able to:
1. Fetch entity with taxonomy
2. Walk taxonomy from specific to general
3. Find method in hierarchy
4. Execute method

const meeting = await sdk.get(12345);
// meeting._taxonomy should be [MeetingUID, OccurrenceUID, ...]
await meeting.addParticipant(personUid);
// Should find addParticipant in Occurrence behaviors
```

## Implementation Checklist

### Phase 1: getSpecializationHierarchy Endpoint
- [ ] Add ArchivistSocketClient to ModelService constructor
- [ ] Add `getSpecializationHierarchy(uid)` method to ModelService
- [ ] Add `GET /model/specialization-hierarchy/:uid` endpoint to ModelController
- [ ] Add Swagger/OpenAPI documentation
- [ ] Test endpoint with known entities
- [ ] Verify response format matches Archivist's structure

### Phase 2: _taxonomy in Pull Responses
- [ ] Verify Clarity Pull spec supports `_via`, `_recursive`, `_array` for taxonomy
- [ ] Implement Option A (modify spec) in ModelService.fetchPull()
- [ ] Add fallback logic if taxonomy not in response
- [ ] Test with various entity types (kinds, individuals, unclassified)
- [ ] Verify taxonomy order (specific → general)
- [ ] Update API documentation

### Phase 3: Integration & Documentation
- [ ] Test both features together
- [ ] Verify SDK can consume both endpoints
- [ ] Update Portal AODF documentation
- [ ] Add examples to this document
- [ ] Coordinate with SDK team for testing

## Risks & Mitigations

### Risk 1: Clarity Pull spec doesn't support taxonomy traversal
**Mitigation**: Fall back to Option B (post-process with Archivist call)

### Risk 2: Taxonomy order is incorrect
**Mitigation**: Archivist's getSpecializationHierarchy is battle-tested; trust its ordering

### Risk 3: Performance impact of extra taxonomy fetch
**Mitigation**:
- Option A avoids extra fetch by using Pull spec
- Option B can cache taxonomy results
- Consider adding taxonomy to Pull by default (opt-out rather than opt-in)

### Risk 4: Breaking changes to existing Pull API consumers
**Mitigation**:
- Adding `_taxonomy` is non-breaking (additive)
- Only include when requested in spec OR make it opt-in

## Architecture Decisions

### Decision 1: Where to place getSpecializationHierarchy endpoint?

**Options**:
1. `/model/specialization-hierarchy/:uid` (Recommended)
2. `/gellish-base/specialization-hierarchy/:uid`
3. `/archivist/specialization-hierarchy/:uid`

**Decision**: `/model/specialization-hierarchy/:uid`
**Rationale**:
- Semantic/model-level operation
- Consistent with existing model endpoints
- Model controller is the semantic API surface

### Decision 2: How to add taxonomy to Pull responses?

**Options**:
1. Modify Pull spec automatically (Recommended)
2. Post-process response with separate Archivist call
3. Add new `_includeTaxonomy` option to Pull API

**Decision**: Modify Pull spec automatically (with opt-out)
**Rationale**:
- Leverages existing Pull mechanism
- No extra service calls
- Clean separation of concerns
- Can be opt-out via spec if needed

### Decision 3: Should taxonomy be included by default?

**Options**:
1. Include by default (can opt-out)
2. Include only if requested in spec
3. Include based on entity type (individuals yes, kinds no)

**Decision**: Include only if requested in spec (explicit opt-in)
**Rationale**:
- Non-breaking for existing consumers
- SDK can explicitly request it
- Avoids unnecessary data transfer
- Can change to default-on in future if needed

## Next Steps

1. ✅ Review this document with team
2. 🔲 Implement getSpecializationHierarchy endpoint
3. 🔲 Verify Clarity Pull spec capabilities
4. 🔲 Implement _taxonomy in Pull responses
5. 🔲 Test both features
6. 🔲 Coordinate SDK integration testing
7. 🔲 Update documentation

## Reference Links

- Archivist GellishBaseService: `packages/archivist/src/gellish-base/gellish-base.service.ts:31`
- ArchivistSocketClient: `packages/websocket-clients/src/clients/ArchivistSocketClient.ts:88`
- Portal ModelController: `packages/portal/src/model/model.controller.ts`
- Portal ModelService: `packages/portal/src/model/model.service.ts`
- Pull API Endpoint: `packages/portal/src/model/model.controller.ts:467`

## Questions for Clarification

1. **Pull Spec Capabilities**: Does Clarity's Pull implementation support nested traversal with `_via`, `_recursive`, `_array`?
2. **Default Behavior**: Should `_taxonomy` be included by default or only when requested?
3. **Entity Type Handling**: Different behavior for kinds vs individuals vs unclassified entities?
4. **Performance**: Is caching taxonomy results needed for high-volume SDK usage?
5. **SDK Fallback**: Should SDK have fallback logic if `_taxonomy` missing, or make it required?
