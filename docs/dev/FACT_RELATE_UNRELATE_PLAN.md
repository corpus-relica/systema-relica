# Fact Relate/Unrelate Implementation Plan

## Executive Summary

Implement two new Portal endpoints for semantic relationship management: `POST /fact/relate` and `POST /fact/unrelate`. These endpoints provide simple triple-based (lh_object_uid, rel_type_uid, rh_object_uid) fact creation and deletion, assuming entities are already grounded in the database.

## Requirements Analysis

### User Requirements
1. **Relate endpoint** (`POST /fact/relate`): Create a fact establishing a relationship between two entities
2. **Unrelate endpoint** (`POST /fact/unrelate`): Delete a fact representing a relationship between two entities
3. **Input**: Triple of (lh_object_uid, rel_type_uid, rh_object_uid) in both cases
4. **Assumption**: All UIDs are grounded (have facts where they are lh_object_uid with rel_type 1146, 1225, or 1726)

### Current State Analysis

#### ✅ Existing Infrastructure
- **FactActions.CREATE** (`fact:create`) - Creates facts at Archivist
- **FactActions.DELETE** (`fact:delete`) - Deletes facts by fact_uid at Archivist
- **FactCreateMessageSchema** - Already validates triple structure (lh_object_uid, rel_type_uid, rh_object_uid)
- **FactDeleteMessageSchema** - Requires fact_uid (not triple-based)
- **Portal FactsController** - Exists at `packages/portal/src/facts/facts.controller.ts`
- **ArchivistSocketClient.createFact()** - Exposes fact creation via WebSocket

#### ❌ Missing Functionality
1. **Triple-based deletion** - Current deletion requires fact_uid, we need triple → fact_uid lookup
2. **Dedicated relate/unrelate actions** - Semantic naming for SDK/UI clarity
3. **Portal REST endpoints** - No existing `/fact/relate` or `/fact/unrelate` endpoints

## Implementation Strategy

### Option A: Portal-Only Implementation (Lookup fact_uid at Portal)
```typescript
// Portal does triple → fact_uid lookup, then uses existing DELETE
async unrelate(triple) {
  const fact = await this.archivistClient.findFactByTriple(triple); // NEW method needed
  return await this.archivistClient.deleteFact(fact.fact_uid);
}
```
**Pros**: Minimal Archivist changes
**Cons**: New findFactByTriple method still needed, extra round-trip

### Option B: Archivist-Level Implementation (Recommended) ✅
Create dedicated triple-based operations at Archivist level:
```typescript
// New Archivist methods
async relateByTriple(lh_uid, rel_type_uid, rh_uid) { ... }
async unrelateByTriple(lh_uid, rel_type_uid, rh_uid) { ... }
```
**Pros**:
- Clean semantics
- Single round-trip
- Reusable by other services
- Proper abstraction level

**Cons**: Requires Archivist changes (acceptable - this IS fact management)

### Decision: Option B - Implement at Archivist Level

## Detailed Implementation Plan

### Phase 1: Archivist Service Layer

#### 1.1 Add Methods to FactService
**File**: `packages/archivist/src/fact/fact.service.ts`

```typescript
/**
 * Create a fact establishing a relationship between two entities
 * Assumes entities are already grounded (have definitive facts)
 */
async relateByTriple(
  lh_object_uid: number,
  rel_type_uid: number,
  rh_object_uid: number,
  additionalFields?: Partial<Fact>
): Promise<Fact> {
  // Validate entities exist (have definitive facts)
  const lhEntity = await this.gellishBaseService.getDefinitiveFacts(lh_object_uid);
  const rhEntity = await this.gellishBaseService.getDefinitiveFacts(rh_object_uid);

  if (!lhEntity || lhEntity.length === 0) {
    throw new Error(`Left-hand entity ${lh_object_uid} not found or not grounded`);
  }
  if (!rhEntity || rhEntity.length === 0) {
    throw new Error(`Right-hand entity ${rh_object_uid} not found or not grounded`);
  }

  // Create the fact
  const params = {
    lh_object_uid,
    rel_type_uid,
    rh_object_uid,
    ...additionalFields
  };

  const result = await this.graphService.execWriteQuery(createFact, params);

  if (!result || result.length === 0) {
    throw new Error('Failed to create relationship fact');
  }

  const newFact = result[0];

  // Update cache
  await Promise.all([
    this.cacheService.updateFactsInvolvingEntity(lh_object_uid),
    this.cacheService.updateFactsInvolvingEntity(rh_object_uid)
  ]);

  return newFact;
}

/**
 * Delete a fact by triple (lh_object_uid, rel_type_uid, rh_object_uid)
 * Looks up the fact_uid internally
 */
async unrelateByTriple(
  lh_object_uid: number,
  rel_type_uid: number,
  rh_object_uid: number
): Promise<{ success: boolean; fact_uid?: number; message: string }> {
  // Find the fact by triple
  const query = `
    SELECT fact_uid
    FROM facts
    WHERE lh_object_uid = $1
      AND rel_type_uid = $2
      AND rh_object_uid = $3
    LIMIT 1
  `;

  const result = await this.graphService.execQuery(query, [
    lh_object_uid,
    rel_type_uid,
    rh_object_uid
  ]);

  if (!result || result.length === 0) {
    return {
      success: false,
      message: `No fact found with triple (${lh_object_uid}, ${rel_type_uid}, ${rh_object_uid})`
    };
  }

  const fact_uid = result[0].fact_uid;

  // Delete the fact
  await this.deleteFact(fact_uid);

  return {
    success: true,
    fact_uid,
    message: `Successfully deleted fact ${fact_uid}`
  };
}
```

#### 1.2 Add WebSocket Handlers to ArchivistGateway
**File**: `packages/archivist/src/websocket/archivist.gateway.ts`

```typescript
@SubscribeMessage(FactActions.RELATE_BY_TRIPLE)
async handleRelateByTriple(
  @ConnectedSocket() client: Socket,
  @MessageBody() message: any,
) {
  return this.handleMessage(
    (payload) => this.factHandlers.handleRelateByTriple(payload, client),
    message,
    client,
  );
}

@SubscribeMessage(FactActions.UNRELATE_BY_TRIPLE)
async handleUnrelateByTriple(
  @ConnectedSocket() client: Socket,
  @MessageBody() message: any,
) {
  return this.handleMessage(
    (payload) => this.factHandlers.handleUnrelateByTriple(payload, client),
    message,
    client,
  );
}
```

#### 1.3 Add Handlers to FactHandlers
**File**: `packages/archivist/src/websocket/handlers/fact.handlers.ts`

```typescript
async handleRelateByTriple(payload: any, client: Socket) {
  const { lh_object_uid, rel_type_uid, rh_object_uid, ...additionalFields } = payload;

  const fact = await this.factService.relateByTriple(
    lh_object_uid,
    rel_type_uid,
    rh_object_uid,
    additionalFields
  );

  return { success: true, fact };
}

async handleUnrelateByTriple(payload: any, client: Socket) {
  const { lh_object_uid, rel_type_uid, rh_object_uid } = payload;

  const result = await this.factService.unrelateByTriple(
    lh_object_uid,
    rel_type_uid,
    rh_object_uid
  );

  return result;
}
```

### Phase 2: WebSocket Contracts

#### 2.1 Add Action Constants
**File**: `packages/websocket-contracts/src/services/archivist/facts.ts`

```typescript
export const FactActions = {
  // ... existing actions
  RELATE_BY_TRIPLE: "fact:relateByTriple",
  UNRELATE_BY_TRIPLE: "fact:unrelateByTriple",
} as const;
```

#### 2.2 Add Message Schemas
**File**: `packages/websocket-contracts/src/services/archivist/facts.ts`

```typescript
// Triple-based fact message
export const FactTripleMessageSchema = z.object({
  lh_object_uid: z.number(),
  rel_type_uid: z.number(),
  rh_object_uid: z.number(),
}).catchall(z.any()); // Allow additional fields for relate

export type FactTripleMessage = z.infer<typeof FactTripleMessageSchema>;

// Relate by triple request/response
export const FactRelateByTripleRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:relateByTriple"),
  payload: FactTripleMessageSchema,
});

export const FactRelateByTripleResponseSchema = BaseResponseSchema.extend({
  data: FactSchema.optional(),
});

// Unrelate by triple request/response
export const FactUnrelateByTripleRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal("fact:unrelateByTriple"),
  payload: FactTripleMessageSchema.pick({
    lh_object_uid: true,
    rel_type_uid: true,
    rh_object_uid: true,
  }),
});

export const FactUnrelateByTripleResponseSchema = BaseResponseSchema.extend({
  data: z.object({
    success: z.boolean(),
    fact_uid: z.number().optional(),
    message: z.string(),
  }),
});
```

### Phase 3: WebSocket Client

#### 3.1 Add Methods to ArchivistSocketClient
**File**: `packages/websocket-clients/src/clients/ArchivistSocketClient.ts`

```typescript
async relateByTriple(
  lh_object_uid: number,
  rel_type_uid: number,
  rh_object_uid: number,
  additionalFields?: any
): Promise<any> {
  const payload = {
    lh_object_uid,
    rel_type_uid,
    rh_object_uid,
    ...additionalFields
  };
  return this.sendRequestMessage(FactActions.RELATE_BY_TRIPLE, payload);
}

async unrelateByTriple(
  lh_object_uid: number,
  rel_type_uid: number,
  rh_object_uid: number
): Promise<any> {
  const payload = {
    lh_object_uid,
    rel_type_uid,
    rh_object_uid
  };
  return this.sendRequestMessage(FactActions.UNRELATE_BY_TRIPLE, payload);
}
```

### Phase 4: Portal REST Endpoints

#### 4.1 Add Endpoints to FactsController
**File**: `packages/portal/src/facts/facts.controller.ts`

```typescript
@Post('relate')
@ApiOperation({
  summary: 'Create a relationship fact between two entities',
  description:
    'Establishes a semantic relationship by creating a fact with the specified triple. ' +
    'Assumes all entities (lh_object_uid, rel_type_uid, rh_object_uid) are already grounded in the database.'
})
@ApiBearerAuth()
@ApiBody({
  description: 'Relationship triple',
  examples: {
    example1: {
      summary: 'Simple classification',
      value: {
        lh_object_uid: 1000000023,
        rel_type_uid: 1225,
        rh_object_uid: 730000
      }
    },
    example2: {
      summary: 'With additional fields',
      value: {
        lh_object_uid: 1000000023,
        rel_type_uid: 1225,
        rh_object_uid: 730000,
        partial_definition: 'My custom meeting is an occurrence',
        collection_uid: 500001
      }
    }
  },
  schema: {
    type: 'object',
    required: ['lh_object_uid', 'rel_type_uid', 'rh_object_uid'],
    properties: {
      lh_object_uid: { type: 'number', description: 'UID of left-hand entity' },
      rel_type_uid: { type: 'number', description: 'UID of relation type' },
      rh_object_uid: { type: 'number', description: 'UID of right-hand entity' },
      partial_definition: { type: 'string', description: 'Optional partial definition' },
      full_definition: { type: 'string', description: 'Optional full definition' },
      collection_uid: { type: 'number', description: 'Optional collection UID' }
    }
  }
})
@ApiResponse({
  status: 200,
  description: 'Relationship fact created successfully',
  schema: {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      fact: {
        type: 'object',
        description: 'Created fact object'
      }
    }
  }
})
@ApiResponse({ status: 400, description: 'Invalid triple or entities not grounded' })
@ApiResponse({ status: 500, description: 'Failed to create relationship fact' })
async relateFacts(
  @User() user: any,
  @Body() body: {
    lh_object_uid: number;
    rel_type_uid: number;
    rh_object_uid: number;
    [key: string]: any;
  }
) {
  try {
    const { lh_object_uid, rel_type_uid, rh_object_uid, ...additionalFields } = body;

    if (!lh_object_uid || !rel_type_uid || !rh_object_uid) {
      throw new BadRequestException('lh_object_uid, rel_type_uid, and rh_object_uid are required');
    }

    const fact = await this.archivistClient.relateByTriple(
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      additionalFields
    );

    return {
      success: true,
      fact,
    };
  } catch (error) {
    if (error instanceof BadRequestException) {
      throw error;
    }
    return {
      success: false,
      error: error.message || 'Failed to create relationship fact',
    };
  }
}

@Post('unrelate')
@ApiOperation({
  summary: 'Delete a relationship fact between two entities',
  description:
    'Removes a semantic relationship by deleting the fact with the specified triple. ' +
    'Internally looks up the fact_uid from the triple and deletes it.'
})
@ApiBearerAuth()
@ApiBody({
  description: 'Relationship triple to delete',
  examples: {
    example1: {
      summary: 'Remove classification',
      value: {
        lh_object_uid: 1000000023,
        rel_type_uid: 1225,
        rh_object_uid: 730000
      }
    }
  },
  schema: {
    type: 'object',
    required: ['lh_object_uid', 'rel_type_uid', 'rh_object_uid'],
    properties: {
      lh_object_uid: { type: 'number', description: 'UID of left-hand entity' },
      rel_type_uid: { type: 'number', description: 'UID of relation type' },
      rh_object_uid: { type: 'number', description: 'UID of right-hand entity' }
    }
  }
})
@ApiResponse({
  status: 200,
  description: 'Relationship fact deleted successfully or not found',
  schema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      fact_uid: { type: 'number', description: 'UID of deleted fact (if found)' },
      message: { type: 'string' }
    }
  }
})
@ApiResponse({ status: 400, description: 'Invalid triple' })
@ApiResponse({ status: 500, description: 'Failed to delete relationship fact' })
async unrelateFacts(
  @User() user: any,
  @Body() body: {
    lh_object_uid: number;
    rel_type_uid: number;
    rh_object_uid: number;
  }
) {
  try {
    const { lh_object_uid, rel_type_uid, rh_object_uid } = body;

    if (!lh_object_uid || !rel_type_uid || !rh_object_uid) {
      throw new BadRequestException('lh_object_uid, rel_type_uid, and rh_object_uid are required');
    }

    const result = await this.archivistClient.unrelateByTriple(
      lh_object_uid,
      rel_type_uid,
      rh_object_uid
    );

    return result;
  } catch (error) {
    if (error instanceof BadRequestException) {
      throw error;
    }
    return {
      success: false,
      error: error.message || 'Failed to delete relationship fact',
    };
  }
}
```

## Testing Strategy

### Unit Testing
1. **FactService.relateByTriple()**
   - Test with valid grounded entities
   - Test with non-existent lh_object_uid (should throw)
   - Test with non-existent rh_object_uid (should throw)
   - Test with additional fields (collection_uid, definitions)

2. **FactService.unrelateByTriple()**
   - Test with existing fact (should delete and return fact_uid)
   - Test with non-existent triple (should return success: false)
   - Test cache invalidation

### Integration Testing (Swagger UI)
```bash
# 1. Create relationship
POST http://localhost:2204/fact/relate
{
  "lh_object_uid": 1000000023,
  "rel_type_uid": 1225,
  "rh_object_uid": 730000
}

# 2. Verify fact exists
GET http://localhost:2204/fact/classified?uid=1000000023

# 3. Delete relationship
POST http://localhost:2204/fact/unrelate
{
  "lh_object_uid": 1000000023,
  "rel_type_uid": 1225,
  "rh_object_uid": 730000
}

# 4. Verify fact deleted
GET http://localhost:2204/fact/classified?uid=1000000023
```

### SDK Integration Testing
```typescript
// SDK usage example
const meeting = sdk.entity(1000000023);
const occurrence = sdk.entity(730000);

// Relate (classify meeting as occurrence)
await meeting.relate(1225, occurrence.uid); // Uses POST /fact/relate

// Unrelate
await meeting.unrelate(1225, occurrence.uid); // Uses POST /fact/unrelate
```

## Implementation Checklist

### Phase 1: Archivist Service Layer
- [ ] Add `relateByTriple()` method to FactService
- [ ] Add `unrelateByTriple()` method to FactService
- [ ] Add validation for grounded entities
- [ ] Add cache invalidation logic
- [ ] Add WebSocket handlers to ArchivistGateway
- [ ] Add handler methods to FactHandlers

### Phase 2: WebSocket Contracts
- [ ] Add `RELATE_BY_TRIPLE` and `UNRELATE_BY_TRIPLE` actions
- [ ] Add `FactTripleMessageSchema`
- [ ] Add request/response schemas
- [ ] Export new types

### Phase 3: WebSocket Client
- [ ] Add `relateByTriple()` to ArchivistSocketClient
- [ ] Add `unrelateByTriple()` to ArchivistSocketClient

### Phase 4: Portal REST Endpoints
- [ ] Add `POST /fact/relate` endpoint to FactsController
- [ ] Add `POST /fact/unrelate` endpoint to FactsController
- [ ] Add comprehensive Swagger documentation
- [ ] Add request validation

### Phase 5: Testing
- [ ] Unit tests for FactService methods
- [ ] Integration tests via Swagger UI
- [ ] Test cache invalidation
- [ ] Test error handling (non-existent entities, triples)
- [ ] Verify SDK integration

### Phase 6: Documentation
- [ ] Update Portal AODF with new endpoints
- [ ] Update Archivist AODF with new service methods
- [ ] Add usage examples to API documentation
- [ ] Update WebSocket contracts README

## Risks & Mitigations

### Risk 1: Triple matches multiple facts
**Scenario**: Multiple facts exist with same triple
**Mitigation**: Current implementation uses LIMIT 1, deletes first match. Consider:
- Add warning in docs that only first match is deleted
- Future: Add `unrelateAll()` variant for bulk deletion

### Risk 2: Entity validation overhead
**Scenario**: Checking if entities are grounded adds latency
**Mitigation**:
- Make validation optional via flag (default: on for safety)
- Cache definitive facts for recently accessed entities

### Risk 3: Cache invalidation coverage
**Scenario**: Related entities may have cached data affected by new/deleted facts
**Mitigation**: Current implementation invalidates both lh and rh entity caches - sufficient for direct relationships

## Architecture Decisions

### Decision 1: Implement at Archivist vs Portal?
**Chosen**: Archivist level
**Rationale**:
- Proper abstraction - fact management belongs in data layer
- Reusable by other services
- Single source of truth for triple → fact_uid logic
- Consistent with existing fact operations

### Decision 2: Validate entity grounding?
**Chosen**: Yes, validate by default
**Rationale**:
- Prevents orphaned relationships
- Clear error messages for debugging
- Can be disabled if needed for performance

### Decision 3: Triple lookup strategy for unrelate?
**Chosen**: Direct SQL query with LIMIT 1
**Rationale**:
- Simplest implementation
- Handles common case (single fact per triple)
- Document limitation for edge cases
- Can extend with `unrelateAll()` later if needed

## Next Steps

1. ✅ Review this plan
2. 🔲 Create feature branch `feature/fact-relate-unrelate`
3. 🔲 Implement Phase 1: Archivist service methods
4. 🔲 Implement Phase 2: WebSocket contracts
5. 🔲 Implement Phase 3: WebSocket client
6. 🔲 Implement Phase 4: Portal endpoints
7. 🔲 Test via Swagger UI
8. 🔲 Create PR with comprehensive documentation
