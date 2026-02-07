# UID Service Ambiguous Cases Analysis

**Date**: 2025-01-28
**Context**: UID Service Range Separation Refactoring
**Related Branch**: `feature/uid-service-range-separation`

## Overview

During the UID service refactoring to separate fact UIDs (1000000000-1999999999) and entity UIDs (2000000000-2999999999), we identified several callsites where the context doesn't clearly indicate whether a fact UID or entity UID is needed. This document captures our analysis and decisions for future reference.

---

## Ambiguous Cases

### 1. `push.service.ts:968` - `createAllocator()`

**Location**: `/home/marc/Relica/dev/systema-relica/packages/archivist/src/pull/push.service.ts:968`

**Code Context**:
```typescript
private createAllocator(options: PushOptions): IdAllocator {
  if (options.useUidService) {
    return {
      next: () => this.uidService.reserveUID(1)[0],  // ← AMBIGUOUS
      reserve: () => { /* noop */ },
    };
  }

  // Default: placeholder allocator (1-99 range)
  const start = options.placeholderStart ?? 1;
  const end = options.placeholderEnd ?? 99;
  return new PlaceholderAllocator(start, end);
}
```

**Usage**: This allocator is used in scaffold operations (`PushService.scaffold()` at line 223). The allocator can be called for allocating UIDs during draft creation.

**Problem**: The allocator is generic and doesn't specify what type of UID it's allocating. It could be:
- Fact UIDs (`fact_uid` column)
- Entity UIDs (`lh_object_uid` or `rh_object_uid` columns)
- A mix of both depending on what's being scaffolded

**Analysis**: The call chain would need to be traced to determine the intended UID type. The allocator's `next()` method is called by code that doesn't distinguish between fact and entity allocation.

**Decision for v1**:
- **Keep current behavior** (use generic `reserveUID()` or default to entity UIDs)
- Add TODO comment marking this as needing type-aware allocation
- Future work: Add `uidType: 'fact' | 'entity'` parameter to `PushOptions` interface

**Future Investigation Needed**:
1. Trace all calls to `scaffold()` to understand what types of UIDs are allocated
2. Determine if allocator needs to support both types or if operations are type-specific
3. Consider refactoring to use separate allocators for facts vs entities

---

### 2. `push.service.ts:169-213` - `prepareDraftsForPersist()` Temp UID Resolution

**Location**: `/home/marc/Relica/dev/systema-relica/packages/archivist/src/pull/push.service.ts:169-213`

**Code Context**:
```typescript
async prepareDraftsForPersist(drafts: PushFactDraft[]): Promise<Array<PushFactDraft & { isNew: boolean }>> {
  // Step 1: Collect all temp UIDs (1-99 range)
  const tempUids = new Set<number>();
  for (const draft of draftsWithFlags) {
    if (draft.fact_uid >= 1 && draft.fact_uid <= 99) {
      tempUids.add(draft.fact_uid);
    }
    if (draft.lh_object_uid >= 1 && draft.lh_object_uid <= 99) {
      tempUids.add(draft.lh_object_uid);
    }
    if (draft.rh_object_uid >= 1 && draft.rh_object_uid <= 99) {
      tempUids.add(draft.rh_object_uid);
    }
  }

  // Step 2: Allocate real UIDs for each temp UID
  const uidMap = new Map<number, number>();
  for (const tempUid of tempUids) {
    const realUid = await this.uidService.reserveUID();  // ← AMBIGUOUS?
    uidMap.set(tempUid, Array.isArray(realUid) ? realUid[0] : realUid);
  }

  // Step 3: Replace temp UIDs with real UIDs
  draftsWithFlags.forEach(draft => {
    draft.fact_uid = uidMap.get(draft.fact_uid) || draft.fact_uid;
    draft.lh_object_uid = uidMap.get(draft.lh_object_uid) || draft.lh_object_uid;
    draft.rh_object_uid = uidMap.get(draft.rh_object_uid) || draft.rh_object_uid;
  });
}
```

**Problem**: A single temp UID (e.g., "5") appears in `tempUids` set but could be used in multiple columns:
- As `fact_uid` in one draft → needs fact UID
- As `lh_object_uid` in another draft → needs entity UID
- As `rh_object_uid` in yet another draft → needs entity UID

**Critical Question**: Can a single temp UID represent BOTH a fact and an entity?

**Analysis & Decision**:
- **Confirmed with user**: Temp UIDs are **type-consistent** - each temp UID consistently represents the same **entity** across all uses in the input facts
- A temp UID "5" appearing in multiple places all refers to the same entity being created
- Temp UIDs do NOT represent facts - they represent entities (objects) that are being related by facts

**Decision for v1**:
- **Allocate entity UIDs** for all temp UID mappings
- Change `reserveUID()` to `reserveEntityUID()`
- Add comment documenting the assumption that temp UIDs represent entities

**Semantic Model**:
```
Temp UID "5" = Some new entity (e.g., "Car X")
- Appears as lh_object_uid in Fact A: "Car X <is-a> Vehicle"
- Appears as rh_object_uid in Fact B: "Red <is-color-of> Car X"
- Same entity, different roles in different facts
- Maps to ONE entity UID (e.g., 2000000042)
```

---

### 3. Public API Endpoints - WebSocket & REST

**Locations**:
- `/home/marc/Relica/dev/systema-relica/packages/archivist/src/websocket/handlers/uid.handlers.ts:15, 30, 48`
- `/home/marc/Relica/dev/systema-relica/packages/archivist/src/uid/uid.controller.ts:14`

**Code Context**:
```typescript
// WebSocket handler
@SubscribeMessage(UIDActions.GENERATE)
handleUIDGenerate(client: Socket, data: any) {
  const uid = this.uidService.reserveUID(1);  // ← AMBIGUOUS
  return { uid };
}

// REST controller
@Get('reserve/:n')
getReserveUID(@Param('n') n: string) {
  return this.uidService.reserveUID(parseInt(n));  // ← AMBIGUOUS
}
```

**Problem**: External clients can request UIDs through these endpoints, but don't specify what type they need.

**Analysis**:
- These are public-facing APIs - the client knows what they need
- Current implementation provides generic UIDs without type distinction
- No indication in the request of intended use case

**Decision for v1**:
- **Default to entity UIDs** (most common use case in practice)
- Add TODO comments indicating these need type-aware parameters
- Change to use `reserveEntityUID()`

**Future Enhancement Options**:
1. **Add type parameter**:
   ```typescript
   // WebSocket
   @SubscribeMessage(UIDActions.GENERATE)
   handleUIDGenerate(@MessageBody() data: { type: 'fact' | 'entity', count?: number }) {
     if (data.type === 'fact') {
       return this.uidService.reserveFactUID(data.count || 1);
     } else {
       return this.uidService.reserveEntityUID(data.count || 1);
     }
   }

   // REST
   @Get('reserve/:type/:n')
   getReserveUID(@Param('type') type: 'fact' | 'entity', @Param('n') n: string) {
     return type === 'fact'
       ? this.uidService.reserveFactUID(parseInt(n))
       : this.uidService.reserveEntityUID(parseInt(n));
   }
   ```

2. **Separate endpoints**:
   ```typescript
   UIDActions.GENERATE_FACT_UID
   UIDActions.GENERATE_ENTITY_UID
   ```

3. **Keep backward compatibility**: Add new typed endpoints while deprecating generic ones

---

## Summary of Decisions

| Location | Current Call | Decision | Rationale |
|----------|-------------|----------|-----------|
| `createAllocator()` | `reserveUID()` | Keep as-is, add TODO | Need call chain analysis |
| `prepareDraftsForPersist()` | `reserveUID()` | Change to `reserveEntityUID()` | Temp UIDs are type-consistent entities |
| WebSocket/REST endpoints | `reserveUID()` | Change to `reserveEntityUID()`, add TODO | Default to most common use case |

---

## Recommendations for Future Work

1. **Trace createAllocator() usage**: Understand the full call chain for scaffold operations to determine proper UID type allocation

2. **Add type parameters to public APIs**: Enable clients to specify fact vs entity UIDs

3. **Consider validation layer**: Add runtime checks to ensure UIDs are being used in appropriate columns (facts in fact_uid, entities in lh/rh_object_uid)

4. **Performance monitoring**: Track database query performance after moving to query-first allocation

5. **Migration verification**: Run queries to ensure no existing UIDs violate range boundaries

---

## Related Documentation

- Main refactoring plan: `docs/dev/UID_SERVICE_REFACTOR_PLAN.md`
- UID Service implementation: `packages/archivist/src/uid/uid.service.ts`
- Root cause analysis: See commit history on `feature/uid-service-range-separation` branch
