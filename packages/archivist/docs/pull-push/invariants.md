## Invariants

This section documents critical constraints that MUST hold for correct operation of the Pull/Push mechanism.

### Pull Invariants

#### INV-PULL-1: Fact Indexing Before Resolution

**What:** `indexFacts()` MUST be called before any `resolveNode()` calls.

**Why:** Resolution depends on indexed facts for O(1) lookup. Without indexing, lookups will fail.

**Enforcement:** `pullService.pull()` calls `indexFacts()` before `resolveNode()` (`pull.service.ts:49`)

**Violation Impact:**
```typescript
// BUG: Resolve without indexing
const indexed = indexFacts([]);  // Empty index!
resolveNode({ node, parentUid, indexed });
// Result: All lookups fail, returns null/[] for all nodes
```

---

#### INV-PULL-2: Relation Keys Are Unique Per (Direction, Parent, RelType)

**What:** For a given parent UID and relation type UID, there can be at most:
- One forward key: `F:parentUid:relTypeUid`
- One reverse key: `R:parentUid:relTypeUid`

**Why:** Relation keys must uniquely identify a relationship from parent's perspective. Multiple facts with same key are grouped in array.

**Enforcement:** `composeRelationKey()` always produces same key for same inputs (`pull.service.ts:166-168`)

**Violation Impact:**
If keys weren't unique, facts would overwrite each other in the index instead of being grouped.

---

#### INV-PULL-3: Scalar Values Always Include _factUid

**What:** All scalar results MUST have the shape `{_factUid: number, value: ScalarPrimitive}`.

**Why:** Fact UID enables bidirectional operation - Pull result can be used as Push input.

**Enforcement:** 
- `resolveField()` returns `createScalar(fact.fact_uid, value)` (`pull.service.ts:235-239`)
- `createScalar()` always includes `_factUid` (`pull.service.ts:249-254`)

**Violation Impact:**
```typescript
// BUG: Missing _factUid
result.name = { value: "Camry" };  // No _factUid!

// Later Push fails:
push(spec, result);  // Can't determine if UPDATE or CREATE
```

---

#### INV-PULL-4: Arrays Always Included When _array=true

**What:** If spec node has `_array: true`, result MUST include the key even if array is empty.

**Why:** Distinguishes "no data" from "not in spec". Empty array means "relationship exists but no facts found".

**Enforcement:** `resolveNode()` returns `[]` when `node.array && facts.length === 0` (`pull.service.ts:186-188`)

**Violation Impact:**
```typescript
// Correct: _array: true, no facts
result.vehicles = [];  // Clearly: no vehicles

// Wrong: Omit key
result = { name: {...} };  // Ambiguous: vehicles not in spec or no vehicles?
```

---

#### INV-PULL-5: ParsedSpec Must Be Valid

**What:** `parsePullSpec()` MUST validate:
- All `_field` columns are in ALLOWED_FIELD_COLUMNS
- All nodes with children have `_via` specified
- Path serialization is deterministic

**Why:** Invalid specs lead to SQL injection or incorrect queries.

**Enforcement:** 
- `ensureAllowedColumn()` throws on invalid column (`pull.parse.ts:77-83`)
- `parseNode()` requires `_via` (`pull.parse.ts:96-98`)

**Violation Impact:**
```typescript
// BUG: Invalid column
spec = { malicious: { _field: "'; DROP TABLE facts; --" } };
parsePullSpec(spec);  // Throws: "unsupported column"
```

---

### Push Invariants

#### INV-PUSH-1: UIDs 1-99 Are Always Placeholders

**What:** Any UID in the range [1, 99] MUST be treated as a temporary placeholder, never a real entity/fact UID.

**Why:** This range separation enables:
- Synchronous scaffold without async UID allocation
- Clear distinction between new and existing entities
- Validation that prevents accidental persistence of temp UIDs

**Enforcement:**
- `PlaceholderAllocator` only allocates 1-99 (`push.service.ts:1044-1074`)
- `persist()` validates no UIDs in 1-99 range (`push.service.ts:104-114`)
- Real UIDs start at 100+ (by Relica convention)

**Violation Impact:**
```typescript
// BUG: Real UID in placeholder range
const realEntity = { _uid: 42 };  // Real entity with UID 42
push(spec, realEntity);
// System treats as placeholder, tries to allocate new UID
// Result: Entity 42 treated as new, duplicate created
```

**Mitigation:** Relica's UID allocation starts at 100+, so collision cannot occur in practice.

---

#### INV-PUSH-2: UIDs 100+ Are Always Real (Never Placeholders)

**What:** Any UID >= 100 MUST be treated as a real, persisted entity/fact UID.

**Why:** Enables auto-detection of UPDATE operations. If UID >= 100, entity exists and should be updated.

**Enforcement:**
- `isPlaceholder()` returns false for UID >= 100 (`push.service.ts:1076-1078`)
- `resolveFactUid()` performs database lookup for real UIDs (`push.service.ts:1117-1152`)

**Violation Impact:**
```typescript
// BUG: Placeholder logic for real UID
const draft = { fact_uid: 600045 };  // Real fact
// System should UPDATE, but if treated as placeholder:
allocator.next();  // Allocates new UID, creates duplicate
```

---

#### INV-PUSH-3: isNew Flag Must Be Captured BEFORE UID Resolution

**What:** The `isNew` boolean flag MUST be set based on placeholder range BEFORE calling `prepareDraftsForPersist()`.

**Why:** After UID resolution, all UIDs are 100+. The original new/existing distinction is lost without the flag.

**Enforcement:** `prepareDraftsForPersist()` Step 0 captures isNew first (`push.service.ts:173-176`)

**Violation Impact:**
```typescript
// WRONG: Capture isNew after mutation
const resolved = resolveUids(drafts);
const withFlags = resolved.map(d => ({ ...d, isNew: d.fact_uid < 100 }));
// BUG: All fact_uids are now >= 100, isNew always false
// Result: All facts routed to UPDATE instead of CREATE

// RIGHT: Capture before mutation
const withFlags = drafts.map(d => ({ ...d, isNew: d.fact_uid < 100 }));
const resolved = resolveUids(withFlags);
// isNew preserved even after UIDs change to 100+
```

---

#### INV-PUSH-4: Placeholder UIDs Must Be Resolved Before Persistence

**What:** `persist()` MUST NOT be called with any UIDs in the [1, 99] range.

**Why:** Database expects real UIDs. Placeholders are internal scaffolding only.

**Enforcement:** `persist()` validates and throws error if temp UIDs detected (`push.service.ts:104-114`)

**Violation Impact:**
```typescript
// BUG: Persist without resolution
const { facts } = scaffold(spec, payload);
persist(facts);  // Throws: "Cannot persist temp fact_uid 3"

// Correct flow:
const { facts } = scaffold(spec, payload);
const resolved = await prepareDraftsForPersist(facts);
persist(resolved);  // All UIDs are real (100+)
```

---

#### INV-PUSH-5: Classification Facts Generated Only for New Entities with _type

**What:** Classification facts (via `_type` directive) MUST only be created for new entities (placeholder UIDs), not existing entities.

**Why:** Existing entities already have classification facts. Creating duplicates violates uniqueness constraints.

**Enforcement:**
- Root classification: `if (rootType && isRootNew && ...)` (`push.service.ts:252`)
- Node classification: `if (node.type && isNewEntity && ...)` (`push.service.ts:648`)

**Violation Impact:**
```typescript
// BUG: Classification for existing entity
const existingCar = { _uid: 500123 };  // Existing
spec = { _type: [1225, 5192] };  // Car type

// If classification generated:
// Creates fact: (500123, 1225, 5192)
// But fact already exists!
// Result: Duplicate classification or constraint violation
```

---

#### INV-PUSH-6: UID Mapping Must Be Consistent

**What:** During UID resolution, each temp UID MUST map to exactly one real UID across all drafts.

**Why:** If temp UID 1 maps to different real UIDs in different drafts, facts will reference wrong entities.

**Enforcement:** `prepareDraftsForPersist()` builds single uidMap used for all drafts (`push.service.ts:201-205`)

**Violation Impact:**
```typescript
// BUG: Inconsistent mapping
tempUid 1 → realUid 700100 in draft1
tempUid 1 → realUid 700101 in draft2  // WRONG!

// Fact1: (700100, 1146, 500123)  // Correct
// Fact2: (700101, 1225, 5192)    // WRONG! Should be 700100
// Result: Orphaned facts, broken relationships
```

---

#### INV-PUSH-7: Draft Collapse Preserves Required Fields

**What:** When collapsing drafts with same `fact_uid`, the merged draft MUST include all required fields:
- `fact_uid` (required)
- `lh_object_uid` (for persistence)
- `rel_type_uid` (for persistence)
- `rh_object_uid` (for persistence)

**Why:** Persistence requires complete fact triple. Missing fields cause INSERT/UPDATE failures.

**Enforcement:** `collapseDrafts()` merges all non-undefined fields (`push.service.ts:553-559`)

**Violation Impact:**
```typescript
// BUG: Incomplete merge
draft1 = { fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225 };  // Missing rh_object_uid
draft2 = { fact_uid: 3, lh_object_name: "Camry" };

// After collapse:
merged = { fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225, lh_object_name: "Camry" };
// Still missing rh_object_uid!

persist([merged]);  // Fails: NOT NULL constraint on rh_object_uid
```

**Current Implementation:** Collapse merges all fields, but doesn't validate completeness. Caller must ensure drafts are complete before collapse.

---

### Cross-Cutting Invariants

#### INV-CROSS-1: PullSpec Format Is Bidirectional

**What:** The same spec format MUST work for both Pull and Push operations.

**Why:** Enables round-trip transformations: `pull(uid, spec)` → object → `push(spec, object)` → facts

**Enforcement:** 
- Both Pull and Push use `parsePullSpec()` (`pull.service.ts:36`, `push.service.ts:222`)
- Spec structure defines object shape in both directions

**Violation Impact:**
If spec formats diverged, round-trip would fail:
```typescript
const obj = await pull(uid, pullSpec);
await push(pushSpec, obj);  // Different spec format!
// Result: Shape mismatch, data loss
```

---

#### INV-CROSS-2: _factUid Enables Bidirectional Operation

**What:** Every node in Pull result MUST include `_factUid` to support Push UPDATE operations.

**Why:** Push uses `_factUid` to determine if fact already exists.

**Enforcement:**
- Pull: `createScalar()` always includes _factUid (`pull.service.ts:249-254`)
- Push: `resolveFactUid()` checks for provided _factUid (`push.service.ts:1095-1103`)

**Violation Impact:**
```typescript
// Pull without _factUid:
const obj = { _uid: 500123, name: { value: "Camry" } };  // Missing _factUid!

// Push (UPDATE attempt):
push(spec, obj);
// Can't find existing fact, creates duplicate instead of updating
```

---

