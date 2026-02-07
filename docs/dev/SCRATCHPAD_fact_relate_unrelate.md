# Implementation Scratchpad: Fact Relate/Unrelate Endpoints

**Feature**: Add `POST /fact/relate` and `POST /fact/unrelate` endpoints to Portal
**Branch**: `feature/fact-relate-unrelate`
**Base**: `develop-ts`

## Overview

Implement triple-based fact relationship management endpoints:
- **relate**: Create relationship fact from (lh_object_uid, rel_type_uid, rh_object_uid)
- **unrelate**: Delete relationship fact by triple (internally looks up fact_uid)

## Implementation Checklist

### ✅ Phase 0: Setup
- [ ] Create feature branch `feature/fact-relate-unrelate` from `develop-ts`
- [ ] Review FACT_RELATE_UNRELATE_PLAN.md for implementation details

### 📚 Phase 1: Archivist Service Layer

#### 1.1 FactService Methods
**File**: `packages/archivist/src/fact/fact.service.ts`

- [ ] Add `relateByTriple()` method
  ```typescript
  async relateByTriple(
    lh_object_uid: number,
    rel_type_uid: number,
    rh_object_uid: number,
    additionalFields?: Partial<Fact>
  ): Promise<Fact>
  ```
  - Validate lh_object_uid is grounded (has definitive facts)
  - Validate rh_object_uid is grounded
  - Create fact using existing createFact infrastructure
  - Update cache for both entities

- [ ] Add `unrelateByTriple()` method
  ```typescript
  async unrelateByTriple(
    lh_object_uid: number,
    rel_type_uid: number,
    rh_object_uid: number
  ): Promise<{ success: boolean; fact_uid?: number; message: string }>
  ```
  - Query: `SELECT fact_uid FROM facts WHERE lh_object_uid=$1 AND rel_type_uid=$2 AND rh_object_uid=$3 LIMIT 1`
  - If found: delete using existing deleteFact(fact_uid)
  - If not found: return success:false with message
  - Return fact_uid if deleted

#### 1.2 WebSocket Gateway
**File**: `packages/archivist/src/websocket/archivist.gateway.ts`

- [ ] Add handler for RELATE_BY_TRIPLE action
  ```typescript
  @SubscribeMessage(FactActions.RELATE_BY_TRIPLE)
  async handleRelateByTriple(@ConnectedSocket() client: Socket, @MessageBody() message: any)
  ```

- [ ] Add handler for UNRELATE_BY_TRIPLE action
  ```typescript
  @SubscribeMessage(FactActions.UNRELATE_BY_TRIPLE)
  async handleUnrelateByTriple(@ConnectedSocket() client: Socket, @MessageBody() message: any)
  ```

#### 1.3 Fact Handlers
**File**: `packages/archivist/src/websocket/handlers/fact.handlers.ts`

- [ ] Add `handleRelateByTriple()` implementation
  - Extract payload: { lh_object_uid, rel_type_uid, rh_object_uid, ...additionalFields }
  - Call factService.relateByTriple()
  - Return { success: true, fact }

- [ ] Add `handleUnrelateByTriple()` implementation
  - Extract payload: { lh_object_uid, rel_type_uid, rh_object_uid }
  - Call factService.unrelateByTriple()
  - Return result (success, fact_uid, message)

### 🔌 Phase 2: WebSocket Contracts

**File**: `packages/websocket-contracts/src/services/archivist/facts.ts`

- [ ] Add action constants
  ```typescript
  export const FactActions = {
    // ... existing
    RELATE_BY_TRIPLE: "fact:relateByTriple",
    UNRELATE_BY_TRIPLE: "fact:unrelateByTriple",
  } as const;
  ```

- [ ] Add FactTripleMessageSchema
  ```typescript
  export const FactTripleMessageSchema = z.object({
    lh_object_uid: z.number(),
    rel_type_uid: z.number(),
    rh_object_uid: z.number(),
  }).catchall(z.any()); // Allow additional fields for relate
  ```

- [ ] Add FactRelateByTripleRequestSchema & ResponseSchema
  ```typescript
  export const FactRelateByTripleRequestSchema = BaseRequestSchema.extend({
    service: z.literal("archivist"),
    action: z.literal("fact:relateByTriple"),
    payload: FactTripleMessageSchema,
  });

  export const FactRelateByTripleResponseSchema = BaseResponseSchema.extend({
    data: FactSchema.optional(),
  });
  ```

- [ ] Add FactUnrelateByTripleRequestSchema & ResponseSchema
  ```typescript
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

- [ ] Export new types

### 📡 Phase 3: WebSocket Client

**File**: `packages/websocket-clients/src/clients/ArchivistSocketClient.ts`

- [ ] Add `relateByTriple()` method
  ```typescript
  async relateByTriple(
    lh_object_uid: number,
    rel_type_uid: number,
    rh_object_uid: number,
    additionalFields?: any
  ): Promise<any> {
    const payload = { lh_object_uid, rel_type_uid, rh_object_uid, ...additionalFields };
    return this.sendRequestMessage(FactActions.RELATE_BY_TRIPLE, payload);
  }
  ```

- [ ] Add `unrelateByTriple()` method
  ```typescript
  async unrelateByTriple(
    lh_object_uid: number,
    rel_type_uid: number,
    rh_object_uid: number
  ): Promise<any> {
    const payload = { lh_object_uid, rel_type_uid, rh_object_uid };
    return this.sendRequestMessage(FactActions.UNRELATE_BY_TRIPLE, payload);
  }
  ```

### 🌐 Phase 4: Portal REST Endpoints

**File**: `packages/portal/src/facts/facts.controller.ts`

- [ ] Add `POST /fact/relate` endpoint
  - @ApiOperation with description
  - @ApiBody with examples (simple classification, with additional fields)
  - @ApiResponse schemas (200, 400, 500)
  - Extract { lh_object_uid, rel_type_uid, rh_object_uid, ...additionalFields } from body
  - Validate required fields
  - Call archivistClient.relateByTriple()
  - Return { success, fact }

- [ ] Add `POST /fact/unrelate` endpoint
  - @ApiOperation with description
  - @ApiBody with example (remove classification)
  - @ApiResponse schemas (200, 400, 500)
  - Extract { lh_object_uid, rel_type_uid, rh_object_uid } from body
  - Validate required fields
  - Call archivistClient.unrelateByTriple()
  - Return result (success, fact_uid, message)

### ✅ Phase 5: Testing & Validation

- [ ] Run type check: `yarn type-check`
- [ ] Test via Swagger UI:
  - POST /fact/relate with valid grounded entities
  - POST /fact/relate with non-existent entity (should fail)
  - POST /fact/unrelate with existing triple (should delete)
  - POST /fact/unrelate with non-existent triple (should return success:false)
- [ ] Verify cache invalidation (check related entities)
- [ ] Test with additional fields (collection_uid, definitions)

### 📝 Phase 6: Documentation & Commit

- [ ] Update Portal AODF with new endpoints
- [ ] Create commit with conventional format:
  ```
  🌐📚✨ feat(portal,archivist): Add fact relate/unrelate endpoints for triple-based relationship management
  ```
- [ ] Push branch and create PR

## Technical Notes

### Entity Grounding Validation
Entities must have definitive facts (where they are lh_object_uid with rel_type 1146, 1225, or 1726):
- 1146 = specialization (is a specialization of)
- 1225 = classification (is classified as)
- 1726 = qualification (is an aspect of)

### Triple → Fact Lookup Query
```sql
SELECT fact_uid
FROM facts
WHERE lh_object_uid = $1
  AND rel_type_uid = $2
  AND rh_object_uid = $3
LIMIT 1
```

### Cache Invalidation
Both operations must invalidate cache for:
- lh_object_uid entity
- rh_object_uid entity

## Test Examples

### Relate (Swagger UI)
```json
POST /fact/relate
{
  "lh_object_uid": 1000000023,
  "rel_type_uid": 1225,
  "rh_object_uid": 730000,
  "partial_definition": "Custom meeting is an occurrence"
}
```

### Unrelate (Swagger UI)
```json
POST /fact/unrelate
{
  "lh_object_uid": 1000000023,
  "rel_type_uid": 1225,
  "rh_object_uid": 730000
}
```

## Implementation Order

1. ✅ Review plan (FACT_RELATE_UNRELATE_PLAN.md)
2. Create branch
3. Archivist layer (service methods, handlers)
4. Contracts (actions, schemas)
5. Client (WebSocket methods)
6. Portal (REST endpoints)
7. Test & validate
8. Document & commit

---

**Status**: Ready to begin implementation
**Next Step**: Create feature branch `feature/fact-relate-unrelate`
