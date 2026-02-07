# UID Service Refactoring Plan

**Branch**: `feature/uid-service-range-separation`
**Date**: 2025-01-28
**Status**: In Progress

---

## Executive Summary

Fix UID reuse bug and implement proper range separation between fact UIDs and entity UIDs. Move from in-memory counter to database-first allocation strategy for correctness and simplicity.

---

## Problem Statement

### Root Cause
The UID service only initializes from the `lh_object_uid` column, but UIDs are stored in three columns:
- `fact_uid` - identifies the fact/relationship itself
- `lh_object_uid` - left-hand entity in the relationship
- `rh_object_uid` - right-hand entity in the relationship

When the service allocates new UIDs, it can return UIDs already in use in the `fact_uid` or `rh_object_uid` columns, causing UID conflicts.

### Additional Issue
No separation between fact UIDs and entity UIDs, making it impossible to manage different ranges or query patterns for different UID types.

---

## Solution Architecture

### Range Definitions
- **Entity UIDs**: `1000000000` to `1999999999` (1 billion range)
- **Fact UIDs**: `2000000000` to `2999999999` (1 billion range)

### Allocation Strategy
- **Database-first**: Query database for MAX(uid) before every allocation
- **No caching**: Keep implementation simple, add caching later if needed
- **Async throughout**: All allocation methods are async for database queries

---

## Implementation Details

### Phase 1: UID Service Core Changes

**File**: `packages/archivist/src/uid/uid.service.ts`

#### 1.1 Update Class State
```typescript
@Injectable()
export class UIDService implements OnModuleInit {
  // Remove single highestValue, track both ranges separately
  private factUidHighest: number = 2000000000;
  private entityUidHighest: number = 1000000000;

  constructor(private readonly graphService: GraphServicePg) {}
  // ...
}
```

#### 1.2 Update `onModuleInit()` (lines 14-53)

**Current code**:
```typescript
async onModuleInit() {
  const minThreshold = 1000000000;
  const maxThreshold = 2000000000;

  const query = `
    SELECT MAX(lh_object_uid) as highest_value
    FROM facts
    WHERE lh_object_uid >= $1 AND lh_object_uid < $2
  `;

  const result = await this.graphService.execQuery(query, [minThreshold, maxThreshold]);

  if (result && result.length > 0 && result[0].highest_value) {
    this.highestValue = parseInt(result[0].highest_value) + 1;
  } else {
    this.highestValue = minThreshold + 1;
  }
}
```

**New code**:
```typescript
async onModuleInit() {
  console.log('UIDService (PostgreSQL): onModuleInit called.');

  // Initialize fact UID range
  const factMin = 2000000000;
  const factMax = 2999999999;

  try {
    const factQuery = `
      SELECT MAX(fact_uid) as max_uid
      FROM facts
      WHERE fact_uid >= $1 AND fact_uid <= $2
    `;

    const factResult = await this.graphService.execQuery(factQuery, [factMin, factMax]);

    if (factResult && factResult.length > 0 && factResult[0].max_uid) {
      this.factUidHighest = parseInt(factResult[0].max_uid);
    } else {
      this.factUidHighest = factMin;
    }
  } catch (error) {
    console.error('Error initializing fact UID range:', error);
    this.factUidHighest = factMin;
  }

  // Initialize entity UID range
  const entityMin = 1000000000;
  const entityMax = 1999999999;

  try {
    const entityQuery = `
      SELECT GREATEST(
        COALESCE(MAX(lh_object_uid), 0),
        COALESCE(MAX(rh_object_uid), 0)
      ) as max_uid
      FROM facts
      WHERE (lh_object_uid >= $1 AND lh_object_uid <= $2)
         OR (rh_object_uid >= $1 AND rh_object_uid <= $2)
    `;

    const entityResult = await this.graphService.execQuery(entityQuery, [entityMin, entityMax]);

    if (entityResult && entityResult.length > 0 && entityResult[0].max_uid) {
      this.entityUidHighest = parseInt(entityResult[0].max_uid);
    } else {
      this.entityUidHighest = entityMin;
    }
  } catch (error) {
    console.error('Error initializing entity UID range:', error);
    this.entityUidHighest = entityMin;
  }

  console.log(
    `UIDService initialized - Fact UID: ${this.factUidHighest}, Entity UID: ${this.entityUidHighest}`
  );
}
```

#### 1.3 Update `reserveFactUID()` (lines 81-123)

**Current code**: Already exists but queries in wrong range and has caching logic

**New code**:
```typescript
/**
 * Reserve UIDs for fact_uid column (facts/relationships)
 * Range: 2000000000-2999999999
 * Queries database before each allocation for correctness
 */
async reserveFactUID(n = 1): Promise<number[]> {
  const MIN = 2000000000;
  const MAX = 2999999999;

  try {
    // Always query database for current highest
    const query = `
      SELECT MAX(fact_uid) as max_uid
      FROM facts
      WHERE fact_uid >= $1 AND fact_uid <= $2
    `;

    const result = await this.graphService.execQuery(query, [MIN, MAX]);

    let startValue = MIN;
    if (result && result.length > 0 && result[0].max_uid) {
      startValue = parseInt(result[0].max_uid);
    }

    // Allocate n sequential UIDs
    const uids: number[] = [];
    for (let i = 0; i < n; i++) {
      startValue++;
      if (startValue > MAX) {
        throw new Error(`Fact UID range exhausted! Exceeded ${MAX}`);
      }
      uids.push(startValue);
    }

    // Update in-memory tracker
    this.factUidHighest = Math.max(this.factUidHighest, startValue);

    return uids;
  } catch (error) {
    console.error('Error reserving fact UIDs:', error);
    throw error;
  }
}
```

#### 1.4 Create `reserveEntityUID()` (new method)

**New code**:
```typescript
/**
 * Reserve UIDs for entity columns (lh_object_uid, rh_object_uid)
 * Range: 1000000000-1999999999
 * Queries database before each allocation for correctness
 */
async reserveEntityUID(n = 1): Promise<number[]> {
  const MIN = 1000000000;
  const MAX = 1999999999;

  try {
    // Always query database for current highest across both entity columns
    const query = `
      SELECT GREATEST(
        COALESCE(MAX(lh_object_uid), 0),
        COALESCE(MAX(rh_object_uid), 0)
      ) as max_uid
      FROM facts
      WHERE (lh_object_uid >= $1 AND lh_object_uid <= $2)
         OR (rh_object_uid >= $1 AND rh_object_uid <= $2)
    `;

    const result = await this.graphService.execQuery(query, [MIN, MAX]);

    let startValue = MIN;
    if (result && result.length > 0 && result[0].max_uid) {
      startValue = parseInt(result[0].max_uid);
    }

    // Allocate n sequential UIDs
    const uids: number[] = [];
    for (let i = 0; i < n; i++) {
      startValue++;
      if (startValue > MAX) {
        throw new Error(`Entity UID range exhausted! Exceeded ${MAX}`);
      }
      uids.push(startValue);
    }

    // Update in-memory tracker
    this.entityUidHighest = Math.max(this.entityUidHighest, startValue);

    return uids;
  } catch (error) {
    console.error('Error reserving entity UIDs:', error);
    throw error;
  }
}
```

#### 1.5 Update `reserveUID()` (lines 60-75)

**Decision**: Keep for backward compatibility but add deprecation notice

**New code**:
```typescript
/**
 * @deprecated Use reserveFactUID() or reserveEntityUID() instead
 * Generic UID reservation - defaults to entity UIDs for backward compatibility
 */
reserveUID = async (n = 1): Promise<number[]> => {
  console.warn('reserveUID() is deprecated. Use reserveFactUID() or reserveEntityUID() instead.');
  return this.reserveEntityUID(n);
};
```

#### 1.6 Update `syncWithDatabase()` (lines 136-165)

**New code**:
```typescript
/**
 * Sync with database to ensure we have the latest highest UIDs
 * Useful after batch operations or when multiple services are writing
 */
async syncWithDatabase(): Promise<void> {
  // Sync fact UID range
  const factMin = 2000000000;
  const factMax = 2999999999;

  try {
    const factQuery = `
      SELECT MAX(fact_uid) as max_uid
      FROM facts
      WHERE fact_uid >= $1 AND fact_uid <= $2
    `;

    const factResult = await this.graphService.execQuery(factQuery, [factMin, factMax]);

    if (factResult && factResult.length > 0 && factResult[0].max_uid) {
      const dbHighest = parseInt(factResult[0].max_uid);
      if (dbHighest > this.factUidHighest) {
        this.factUidHighest = dbHighest;
        console.log(`UIDService: Synced fact UIDs, new highest: ${this.factUidHighest}`);
      }
    }
  } catch (error) {
    console.error('Error syncing fact UID range:', error);
  }

  // Sync entity UID range
  const entityMin = 1000000000;
  const entityMax = 1999999999;

  try {
    const entityQuery = `
      SELECT GREATEST(
        COALESCE(MAX(lh_object_uid), 0),
        COALESCE(MAX(rh_object_uid), 0)
      ) as max_uid
      FROM facts
      WHERE (lh_object_uid >= $1 AND lh_object_uid <= $2)
         OR (rh_object_uid >= $1 AND rh_object_uid <= $2)
    `;

    const entityResult = await this.graphService.execQuery(entityQuery, [entityMin, entityMax]);

    if (entityResult && entityResult.length > 0 && entityResult[0].max_uid) {
      const dbHighest = parseInt(entityResult[0].max_uid);
      if (dbHighest > this.entityUidHighest) {
        this.entityUidHighest = dbHighest;
        console.log(`UIDService: Synced entity UIDs, new highest: ${this.entityUidHighest}`);
      }
    }
  } catch (error) {
    console.error('Error syncing entity UID range:', error);
  }
}
```

---

### Phase 2: Update Callsites

#### 2.1 Fact UID Allocations (7 locations)

**File**: `packages/archivist/src/fact/fact.service.ts`

**Location 1 - Line 654**: `submitBinaryFact()`
```typescript
// BEFORE
const [lh_object_uid, rh_object_uid, fact_uid] = this.uidService.reserveUID(3);

// AFTER
const [lh_object_uid, rh_object_uid] = await this.uidService.reserveEntityUID(2);
const [fact_uid] = await this.uidService.reserveFactUID(1);
```

**Location 2 - Line 764**: `submitBinaryFacts()` loop
```typescript
// BEFORE
fact_uid: this.uidService.reserveUID()[0],

// AFTER
fact_uid: (await this.uidService.reserveFactUID(1))[0],
```

**Location 3 - Line 1259**: `relateByTriple()` - **Already correct!** ✓
```typescript
// Already using reserveFactUID - no change needed
const [fact_uid] = await this.uidService.reserveFactUID(1);
```

**File**: `packages/archivist/src/submission/submission.service.ts`

**Location 4 - Line 32**: `submitBinaryFact()`
```typescript
// BEFORE
const [lh_object_uid, rh_object_uid, fact_uid] = this.uidService.reserveUID(3);

// AFTER
const [lh_object_uid, rh_object_uid] = await this.uidService.reserveEntityUID(2);
const [fact_uid] = await this.uidService.reserveFactUID(1);
```

**Location 5 - Line 144**: `submitBinaryFacts()` loop
```typescript
// BEFORE
fact_uid: this.uidService.reserveUID()[0],

// AFTER
fact_uid: (await this.uidService.reserveFactUID(1))[0],
```

**Location 6 - Line 239**: `submitDate()`
```typescript
// BEFORE
const [lh_object_uid, fact_uid, rh_object_uid] = this.uidService.reserveUID(3);

// AFTER
const [lh_object_uid, rh_object_uid] = await this.uidService.reserveEntityUID(2);
const [fact_uid] = await this.uidService.reserveFactUID(1);
```

**File**: `packages/archivist/src/kind/kind.service.ts`

**Location 7 - Line 44**: `addSupertype()`
```typescript
// BEFORE
fact_uid: this.uidService.reserveUID()[0],

// AFTER
fact_uid: (await this.uidService.reserveFactUID(1))[0],
```

#### 2.2 Entity UID Allocations (6 locations)

**File**: `packages/archivist/src/fact/fact.service.ts`

**Location 1 - Line 755**: `submitBinaryFacts()` temp UID mapping
```typescript
// BEFORE
newUIDMap[tempUID] = this.uidService.reserveUID()[0];

// AFTER
newUIDMap[tempUID] = (await this.uidService.reserveEntityUID(1))[0];
```

**File**: `packages/archivist/src/submission/submission.service.ts`

**Location 2 - Line 135**: `submitBinaryFacts()` temp UID mapping
```typescript
// BEFORE
newUIDMap[tempUID] = this.uidService.reserveUID()[0];

// AFTER
newUIDMap[tempUID] = (await this.uidService.reserveEntityUID(1))[0];
```

**File**: `packages/archivist/src/pull/push.service.ts`

**Location 3 - Line 76**: `resolveTempUids()` temp UID mapping
```typescript
// BEFORE
realUids[tempUid] = this.uidService.reserveUID()[0];

// AFTER
realUids[tempUid] = (await this.uidService.reserveEntityUID(1))[0];
```

**Location 4 - Line 201**: `prepareDraftsForPersist()` temp UID mapping
```typescript
// BEFORE
const realUid = await this.uidService.reserveUID();

// AFTER
// Temp UIDs represent entities (confirmed type-consistent across uses)
const realUid = await this.uidService.reserveEntityUID(1);
```

Add comment above the loop:
```typescript
// Step 2: Allocate real entity UIDs for each temp UID
// Note: Temp UIDs (1-99) consistently represent entities across all uses in input facts
const uidMap = new Map<number, number>();
for (const tempUid of tempUids) {
  const realUid = await this.uidService.reserveEntityUID(1);
  uidMap.set(tempUid, realUid[0]);
}
```

#### 2.3 Ambiguous Cases - Add TODOs

**File**: `packages/archivist/src/pull/push.service.ts`

**Location - Line 968**: `createAllocator()`
```typescript
private createAllocator(options: PushOptions): IdAllocator {
  if (options.useUidService) {
    // TODO: This should be type-aware (fact vs entity UIDs)
    // Currently defaults to entity UIDs for backward compatibility
    // See: docs/dev/uid-service-ambiguous-cases-analysis.md
    return {
      next: async () => (await this.uidService.reserveEntityUID(1))[0],
      reserve: () => { /* noop */ },
    };
  }

  const start = options.placeholderStart ?? 1;
  const end = options.placeholderEnd ?? 99;
  return new PlaceholderAllocator(start, end);
}
```

**File**: `packages/archivist/src/websocket/handlers/uid.handlers.ts`

**Locations - Lines 15, 30, 48**: WebSocket handlers
```typescript
@SubscribeMessage(UIDActions.GENERATE)
async handleUIDGenerate(client: Socket, data: any) {
  // TODO: Add type parameter to allow clients to specify fact vs entity UIDs
  // Currently defaults to entity UIDs (most common use case)
  // See: docs/dev/uid-service-ambiguous-cases-analysis.md
  const uid = await this.uidService.reserveEntityUID(1);
  client.emit(UIDActions.GENERATE, { uid: uid[0] });
}

@SubscribeMessage(UIDActions.BATCH)
async handleUIDBatch(client: Socket, data: any) {
  // TODO: Add type parameter to allow clients to specify fact vs entity UIDs
  // See: docs/dev/uid-service-ambiguous-cases-analysis.md
  const count = data?.count || 1;
  const uids = await this.uidService.reserveEntityUID(count);
  client.emit(UIDActions.BATCH, { uids });
}

@SubscribeMessage(UIDActions.RANGE_RESERVE)
async handleUIDRangeReserve(client: Socket, data: any) {
  // TODO: Add type parameter to allow clients to specify fact vs entity UIDs
  // See: docs/dev/uid-service-ambiguous-cases-analysis.md
  const count = data?.count || 1;
  const uids = await this.uidService.reserveEntityUID(count);
  client.emit(UIDActions.RANGE_RESERVE, {
    uids,
    start: uids[0],
    end: uids[uids.length - 1],
  });
}
```

**File**: `packages/archivist/src/uid/uid.controller.ts`

**Location - Line 14**: REST endpoint
```typescript
@Get('reserve/:n')
async getReserveUID(@Param('n') n: string) {
  // TODO: Add type parameter to allow clients to specify fact vs entity UIDs
  // Currently defaults to entity UIDs (most common use case)
  // See: docs/dev/uid-service-ambiguous-cases-analysis.md
  return this.uidService.reserveEntityUID(parseInt(n));
}
```

---

## Testing & Verification

### Pre-Implementation Verification

Run these queries to understand current UID distribution:

```sql
-- Check fact_uid range
SELECT
  MIN(fact_uid) as min_fact_uid,
  MAX(fact_uid) as max_fact_uid,
  COUNT(*) as fact_count
FROM facts
WHERE fact_uid IS NOT NULL;

-- Check lh_object_uid range
SELECT
  MIN(lh_object_uid) as min_lh_uid,
  MAX(lh_object_uid) as max_lh_uid,
  COUNT(DISTINCT lh_object_uid) as unique_lh_count
FROM facts
WHERE lh_object_uid IS NOT NULL;

-- Check rh_object_uid range
SELECT
  MIN(rh_object_uid) as min_rh_uid,
  MAX(rh_object_uid) as max_rh_uid,
  COUNT(DISTINCT rh_object_uid) as unique_rh_count
FROM facts
WHERE rh_object_uid IS NOT NULL;

-- Check for UIDs outside designated ranges (potential conflicts)
SELECT COUNT(*) as fact_uids_outside_range
FROM facts
WHERE fact_uid IS NOT NULL
  AND (fact_uid < 2000000000 OR fact_uid > 2999999999);

SELECT COUNT(*) as entity_uids_outside_range
FROM facts
WHERE ((lh_object_uid IS NOT NULL AND (lh_object_uid < 1000000000 OR lh_object_uid > 1999999999))
   OR (rh_object_uid IS NOT NULL AND (rh_object_uid < 1000000000 OR rh_object_uid > 1999999999)));
```

### Post-Implementation Testing

1. **Build & Type Check**:
   ```bash
   yarn workspace @relica/archivist type-check
   yarn workspace @relica/archivist build
   ```

2. **Unit Tests** (if they exist):
   ```bash
   yarn workspace @relica/archivist test
   ```

3. **Integration Testing**:
   - Test scaffold endpoint: Portal → Clarity → Archivist flow
   - Test fact creation with new entities
   - Test fact creation with existing entities
   - Test temp UID resolution
   - Test concurrent UID allocation

4. **Manual Verification**:
   ```sql
   -- Verify new fact UIDs are in correct range
   SELECT fact_uid FROM facts
   WHERE fact_uid >= 2000000000 AND fact_uid <= 2999999999
   ORDER BY fact_uid DESC LIMIT 10;

   -- Verify new entity UIDs are in correct range
   SELECT lh_object_uid, rh_object_uid FROM facts
   WHERE (lh_object_uid >= 1000000000 AND lh_object_uid <= 1999999999)
      OR (rh_object_uid >= 1000000000 AND rh_object_uid <= 1999999999)
   ORDER BY fact_uid DESC LIMIT 10;

   -- Check for UID collisions (should return 0)
   SELECT fact_uid, COUNT(*)
   FROM facts
   GROUP BY fact_uid
   HAVING COUNT(*) > 1;
   ```

---

## Rollout Plan

### Step 1: Documentation ✓
- [x] Create ambiguous cases analysis
- [x] Create refactoring plan
- [x] Create feature branch

### Step 2: Core Implementation
- [ ] Update uid.service.ts
- [ ] Update fact.service.ts
- [ ] Update submission.service.ts
- [ ] Update kind.service.ts
- [ ] Update push.service.ts
- [ ] Add TODOs to ambiguous cases

### Step 3: Verification
- [ ] Run pre-implementation SQL queries
- [ ] Type check
- [ ] Build
- [ ] Test scaffold operations
- [ ] Run post-implementation SQL queries

### Step 4: Commit & Review
- [ ] Commit changes with descriptive message
- [ ] Test on development environment
- [ ] Code review
- [ ] Merge to develop-ts

---

## Risk Mitigation

| Risk | Impact | Mitigation |
|------|--------|------------|
| Existing UIDs outside ranges | HIGH | Run verification queries first, document findings |
| Performance degradation from DB queries | MEDIUM | Monitor query performance, add caching later if needed |
| Breaking changes to public APIs | MEDIUM | Default to entity UIDs, add TODOs for future type parameters |
| Async conversion breaks sync code | LOW | Most code is already async, compiler will catch issues |

---

## Future Enhancements

1. **Performance Optimization**: Add short-lived caching layer if DB queries become bottleneck
2. **Type-Aware Public APIs**: Add fact/entity type parameter to WebSocket and REST endpoints
3. **Migration Tool**: Create script to move existing UIDs into correct ranges if needed
4. **Monitoring**: Add metrics for UID allocation rate and range utilization
5. **Call Chain Analysis**: Trace `createAllocator()` usage to determine proper UID type

---

## Related Documentation

- Ambiguous cases analysis: `docs/dev/uid-service-ambiguous-cases-analysis.md`
- Service architecture: `SERVICE_DEPENDENCY_DIAGRAMS.md`
- Archivist service docs: `packages/archivist/AODF.md`

---

## Commit Message Template

```
fix(archivist): Separate fact and entity UID ranges with database-first allocation

Root cause: UID service only checked lh_object_uid column during initialization,
missing UIDs in fact_uid and rh_object_uid columns, causing UID reuse.

Changes:
- Separate UID ranges: facts (1B-2B), entities (2B-3B)
- Database-first allocation: query MAX(uid) before every allocation
- Update all 17 callsites to use reserveFactUID() or reserveEntityUID()
- Add TODOs for ambiguous cases (public APIs, createAllocator)
- Remove caching for simplicity, can add later if needed

Closes #[issue-number]
```
