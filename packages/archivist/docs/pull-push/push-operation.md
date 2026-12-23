## Push Operation

### Push Flow Diagram
```plantuml
@startuml Push Operation Flow
!theme plain
skinparam sequenceMessageAlign center

participant "Client" as Client
participant "PushService" as PushService
participant "parsePullSpec" as Parser
participant "PlaceholderAllocator" as Allocator
participant "scaffold()" as Scaffolder
participant "resolveFactUid()" as Resolver
participant "prepareDraftsForPersist()" as Preparer
participant "UIDService" as UIDService
participant "persist()" as Persister
participant "FactService" as FactService
participant "GraphService" as DB

Client -> PushService: scaffold(spec, payload, visibleCollections, options)
activate PushService

== Parse Phase ==
PushService -> Parser: parsePullSpec(spec)
activate Parser
Parser --> PushService: ParsedSpec {root, allowedEdges}
deactivate Parser

== Allocator Setup ==
PushService -> Allocator: Create (start=1, end=99)
activate Allocator
Allocator --> PushService: Placeholder allocator ready
deactivate Allocator

== Initialize State ==
PushService -> PushService: facts = []
PushService -> PushService: factRefs = Map<pathKey, factUid>
PushService -> PushService: entityNames = Map<uid, name>
PushService -> PushService: scalarCache = Map<cacheKey, draft>

== Load Metadata (if existing facts referenced) ==
alt Payload contains _factUid values
    PushService -> PushService: collectFactUids(payload)
    PushService -> DB: Query facts WHERE fact_uid IN (...), global or in visibleCollections
    activate DB
    DB --> PushService: FactRow[] metadata
    deactivate DB
    PushService -> PushService: Build metadata Map
end

== Reserve Placeholders ==
PushService -> PushService: reserveProvidedPlaceholders(payload, allocator)

== Determine Root UID ==
alt options.rootUid provided
    PushService -> PushService: rootUid = options.rootUid
else payload._uid exists
    PushService -> PushService: rootUid = payload._uid
else
    PushService --> Client: Error: Root UID required
end

== Handle Root Classification (_type at root) ==
alt spec._type exists AND rootUid is placeholder (1-99)
    PushService -> Allocator: next()
    activate Allocator
    Allocator --> PushService: classificationFactUid
    deactivate Allocator
    PushService -> DB: fetchEntityName(typeUid)
    activate DB
    DB --> PushService: typeName (or undefined)
    deactivate DB
    PushService -> PushService: Create classification draft
    PushService -> PushService: facts.push(classificationDraft)
end

== Process Root Fields ==
loop For each field in parsed.root.fields
    alt Value exists in payload
        alt Root has classificationDraft
            PushService -> PushService: Use existing classificationDraft
        else Root is existing entity (UID > 99)
            PushService -> DB: findClassificationFact(rootUid)
            activate DB
            DB --> PushService: {fact_uid, rh_object_uid}
            deactivate DB
            PushService -> PushService: Create draft for existing fact
            PushService -> PushService: facts.push(draft)
        end

        PushService -> PushService: assignColumn(draft, field.column, value)
        PushService -> PushService: applyFactMetadata(draft)
        PushService -> PushService: Update entityNames if name field
        PushService -> PushService: Store in factRefs
    end
end

== Process Child Nodes (Recursive) ==
loop For each child in parsed.root.children
    alt Value exists in payload
        PushService -> Scaffolder: processNode(node, value, rootUid, ...)
        activate Scaffolder

        alt Node is array
            loop For each array element
                Scaffolder -> Scaffolder: processEntityNode OR processScalarNode
            end
        else Node is scalar
            Scaffolder -> Scaffolder: processScalarNode(...)

            note over Scaffolder: Scalar Node Processing
            Scaffolder -> Scaffolder: Check scalarCache
            alt Not cached
                Scaffolder -> Resolver: resolveFactUid(parentUid, relTypeUid, field, value, ...)
                activate Resolver

                Resolver -> Resolver: Check providedFactUid
                alt No providedFactUid
                    Resolver -> Resolver: Check factRefs by path
                    alt Not in factRefs
                        alt graphService available AND entities exist
                            Resolver -> DB: findFactByTripletAndField(lh, rel, field, value)
                            activate DB
                            alt Fact found
                                DB --> Resolver: {fact_uid, rh_object_uid}
                                Resolver --> Scaffolder: {factUid, wasExisting: true, rh_object_uid}
                            else No fact found
                                Resolver -> Allocator: next()
                                activate Allocator
                                Allocator --> Resolver: placeholder UID
                                deactivate Allocator
                                Resolver --> Scaffolder: {factUid: placeholder, wasExisting: false}
                            end
                            deactivate DB
                        else
                            Resolver -> Allocator: next()
                            activate Allocator
                            Allocator --> Resolver: placeholder UID
                            deactivate Allocator
                            Resolver --> Scaffolder: {factUid: placeholder, wasExisting: false}
                        end
                    end
                end
                deactivate Resolver

                Scaffolder -> Scaffolder: Create draft {fact_uid, lh_object_uid, rel_type_uid}
                alt rh_object_uid resolved
                    Scaffolder -> Scaffolder: draft.rh_object_uid = resolved
                else New fact
                    Scaffolder -> Allocator: next()
                    activate Allocator
                    Allocator --> Scaffolder: rh_object_uid placeholder
                    deactivate Allocator
                end
                Scaffolder -> Scaffolder: assignColumn(draft, fieldColumn, value)
                Scaffolder -> Scaffolder: Cache draft
                Scaffolder -> Scaffolder: facts.push(draft)

                note over Scaffolder: Classification for scalar if _type specified
                alt node._type AND new scalar entity
                    Scaffolder -> Allocator: next()
                    activate Allocator
                    Allocator --> Scaffolder: classificationFactUid
                    deactivate Allocator
                    Scaffolder -> Scaffolder: Create classification draft
                    Scaffolder -> Scaffolder: facts.push(classificationDraft)
                end
            end

            Scaffolder --> PushService: PullScalar {_factUid, value}
        else Node is entity
            Scaffolder -> Scaffolder: processEntityNode(...)

            note over Scaffolder: Entity Node Processing
            alt payload._uid exists
                Scaffolder -> Scaffolder: childUid = payload._uid
            else
                Scaffolder -> Allocator: next()
                activate Allocator
                Allocator --> Scaffolder: childUid = placeholder
                deactivate Allocator
            end

            Scaffolder -> Resolver: resolveFactUid(parentUid, relTypeUid, childUid, ...)
            activate Resolver
            Resolver -> Resolver: (same resolution logic as scalar)
            Resolver --> Scaffolder: {factUid, wasExisting}
            deactivate Resolver

            Scaffolder -> Scaffolder: Create draft {fact_uid, lh, rel, rh}
            Scaffolder -> Scaffolder: facts.push(draft)

            note over Scaffolder: Classification for entity if _type specified
            alt node._type AND childUid is placeholder
                Scaffolder -> Allocator: next()
                activate Allocator
                Allocator --> Scaffolder: classificationFactUid
                deactivate Allocator
                Scaffolder -> DB: fetchEntityName(typeUid)
                activate DB
                DB --> Scaffolder: typeName
                deactivate DB
                Scaffolder -> Scaffolder: Create classification draft
                Scaffolder -> Scaffolder: facts.push(classificationDraft)
            end

            note over Scaffolder: Process entity fields
            loop For each field in node.fields
                Scaffolder -> Scaffolder: resolveField(field, draft)
                Scaffolder -> Scaffolder: assignColumn(draft, ...)
                Scaffolder -> Scaffolder: Update entityNames if name
            end

            note over Scaffolder: Recursively process children
            loop For each child of entity
                Scaffolder -> Scaffolder: processNode(childNode, childValue, childUid, ...)
            end

            Scaffolder --> PushService: PullEntity {_uid, _factUid, ...}
        end
        deactivate Scaffolder
    end
end

== Collapse Duplicate Drafts ==
PushService -> PushService: collapseDrafts(facts)
PushService -> PushService: Merge drafts with same fact_uid

PushService --> Client: {object: PullResult, facts: PushFactDraft[]}
deactivate PushService

== Prepare for Persistence ==
Client -> Preparer: prepareDraftsForPersist(drafts)
activate Preparer

note over Preparer: CRITICAL: Capture isNew BEFORE mutation
Preparer -> Preparer: Snapshot isNew for each draft
note over Preparer: isNew = (fact_uid >= 1 && fact_uid <= 99)

Preparer -> Preparer: Collect all temp UIDs (1-99)
alt Temp UIDs exist
    loop For each temp UID
        Preparer -> UIDService: reserveEntityUID(1)
        activate UIDService
        UIDService --> Preparer: real UID
        deactivate UIDService
        Preparer -> Preparer: uidMap.set(tempUid, realUid)
    end

    Preparer -> Preparer: Replace all temp UIDs with real UIDs
    note over Preparer: Mutates fact_uid, lh_object_uid, rh_object_uid
end

Preparer --> Client: draftsWithFlags (isNew preserved)
deactivate Preparer

== Persist to Database ==
Client -> Persister: persist(draftsWithFlags)
activate Persister

Persister -> Persister: Validate no temp UIDs remain
alt Temp UIDs found (1-99)
    Persister --> Client: Error: resolveTempUids() required
end

loop For each draft with isNew flag
    alt isNew = true
        Persister -> FactService: submitBinaryFact(draft)
        activate FactService
        FactService -> DB: INSERT INTO facts
        activate DB
        DB --> FactService: Created fact
        deactivate DB
        FactService --> Persister: result
        deactivate FactService
        Persister -> Persister: created.push(result)
    else isNew = false
        Persister -> FactService: upsertFact(fact_uid, updates)
        activate FactService
        FactService -> DB: UPDATE facts SET ... WHERE fact_uid = ...
        activate DB
        DB --> FactService: Updated fact
        deactivate DB
        FactService --> Persister: result
        deactivate FactService
        Persister -> Persister: updated.push(result)
    end
end

Persister --> Client: {created[], updated[], failed[]}
deactivate Persister

@enduml
```

### Push Components

#### 1. scaffold()

**Location:** `packages/archivist/src/pull/push.service.ts:217-331`

**Purpose:** Transform input object + spec into fact drafts with placeholder UIDs, ready for UID resolution and persistence.

**Input:**
```typescript
spec: PullSpec          // Declarative schema
payload: Record<string, any>  // Input object data
visibleCollections: Uid[]     // Collections the caller can see
options: PushOptions = {
  useUidService?: boolean;      // Deprecated - use placeholder mode
  placeholderStart?: number;    // Default: 1
  placeholderEnd?: number;      // Default: 99
  rootUid?: number;             // Explicit root UID (overrides payload._uid)
}
```

Every stored fact and name `scaffold()` looks up is global or in
`visibleCollections`; an empty list means global facts only. A `_factUid` the
caller can't see gets the same answer as one that doesn't exist: the draft
keeps the UID and holds only what the payload said.

**Output:**
```typescript
interface PushResult {
  object: PullResult;         // Normalized object with resolved UIDs/factUIDs
  facts: PushFactDraft[];     // Fact drafts (may contain placeholder UIDs 1-99)
}

interface PushFactDraft extends Partial<FactRow> {
  fact_uid: number;  // Required - may be placeholder (1-99) or real (100+)
}
```

**Key Logic:**

1. **Parse Spec:**
```typescript
const parsed = parsePullSpec(spec);
// Reuses Pull's parser - same spec format for bidirectional operations
```

2. **Create Allocator:**
```typescript
const allocator = new PlaceholderAllocator(
  options.placeholderStart ?? 1,
  options.placeholderEnd ?? 99
);
// Allocates temporary UIDs in 1-99 range
```

3. **Initialize State:**
```typescript
const facts: PushFactDraft[] = [];
const factRefs = new Map<string, number>();  // path → fact_uid
const entityNames = new Map<number, string>(); // uid → name
const scalarCache = new Map<string, PushFactDraft>(); // cacheKey → draft
const factMetadata = await this.loadFactMetadata(input); // Existing fact data
```

4. **Determine Root UID:**
```typescript
const rootUid = options.rootUid ?? (typeof input._uid === 'number' ? input._uid : undefined);
if (!rootUid) {
  throw new Error('Root object must include a numeric `_uid` or be provided via options.');
}
```

5. **Root Classification:**
```typescript
const rootType = spec._type as [number, number] | undefined;
let rootClassificationDraft: PushFactDraft | undefined;

if (rootType && isRootNew && Array.isArray(rootType) && rootType.length === 2) {
  const [relationUid, typeUid] = rootType;
  const classificationFactUid = allocator.next();
  const typeName = await this.fetchEntityName(typeUid);

  const classificationDraft: PushFactDraft = {
    fact_uid: classificationFactUid,
    lh_object_uid: rootUid,
    rel_type_uid: relationUid,
    rh_object_uid: typeUid,
  };

  if (typeName) {
    classificationDraft.rh_object_name = typeName;
  }

  facts.push(classificationDraft);
  rootClassificationDraft = classificationDraft;
}
```

6. **Process Root Fields:**
```typescript
for (const field of parsed.root.fields) {
  const value = (input as any)[field.key];
  if (value === undefined || value === null) continue;

  result[field.key] = await this.processRootField({
    field, value, rootUid, rootFactUid,
    pathSegments: [field.key],
    factRefs, facts, allocator, entityNames,
    classificationDraft: rootClassificationDraft,
    factMetadata,
  });
}
```

7. **Process Child Nodes:**
```typescript
for (const node of parsed.root.children) {
  const value = (input as any)[node.key];
  if (value === undefined || value === null) continue;

  result[node.key] = await this.processNode({
    node, value, parentUid: rootUid,
    pathSegments: [node.key],
    factRefs, facts, allocator, scalarCache, entityNames,
    factMetadata,
  });
}
```

8. **Collapse Drafts:**
```typescript
const collapsedFacts = this.collapseDrafts(facts);
// Merges multiple drafts with same fact_uid into single draft
```

**Example:**
```typescript
// Input:
const spec = {
  _type: [1225, 5192],  // Root is "Car"
  name: { _field: 'lh_object_name' },
  manufacturer: {
    _via: 1726,
    _type: [1225, 5001],  // "Manufacturer"
    name: { _field: 'rh_object_name' }
  }
};

const payload = {
  _uid: 1,  // Placeholder UID
  name: "Camry",
  manufacturer: {
    _uid: 2,  // Placeholder UID
    name: "Toyota"
  }
};

// Output:
{
  object: {
    _uid: 1,
    _factUid: 3,  // Classification fact UID
    name: { _factUid: 3, value: "Camry" },
    manufacturer: {
      _uid: 2,
      _factUid: 5,  // Relation fact UID
      name: { _factUid: 6, value: "Toyota" }  // Manufacturer classification fact
    }
  },
  facts: [
    { fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225, rh_object_uid: 5192, lh_object_name: "Camry" },  // Car classification
    { fact_uid: 5, lh_object_uid: 1, rel_type_uid: 1726, rh_object_uid: 2 },  // Car → Manufacturer
    { fact_uid: 6, lh_object_uid: 2, rel_type_uid: 1225, rh_object_uid: 5001, lh_object_name: "Toyota" }  // Manufacturer classification
  ]
}
```

**Design Notes:**
- **Metadata pre-loading** reduces database queries during recursive processing
- **Classification auto-generation** ensures all new entities have a type (Gellish requirement)
- **Placeholder UIDs** enable synchronous scaffold without async UID allocation
- **Draft collapse** handles cases where multiple fields write to same fact

---

#### 2. resolveFactUid()

**Location:** `packages/archivist/src/pull/push.service.ts:1080-1160`

**Purpose:** Determine fact UID for a draft, auto-detecting whether to CREATE new fact or UPDATE existing fact.

**Input:**
```typescript
interface ResolveFactUidParams {
  providedFactUid?: number;     // Explicit _factUid from payload
  factRefs: Map<string, number>; // Path → factUid cache
  pathSegments: string[];        // Current path in object tree
  allocator: IdAllocator;        // Placeholder UID allocator
  lh_object_uid?: number;        // Subject UID
  rel_type_uid?: number;         // Relation type UID
  rh_object_uid?: number;        // Object UID (for entity relationships)
  field_name?: string;           // Column name (for scalar values)
  field_value?: string;          // Column value (for scalar values)
  graphService?: GraphServicePg; // Database access
}
```

**Output:**
```typescript
interface ResolveFactUidResult {
  factUid: number;           // Resolved fact UID (placeholder or real)
  wasExisting: boolean;      // True if fact already exists
  rh_object_uid?: number;    // For scalar nodes - resolved rh UID
}
```

**Resolution Strategy:**

1. **Explicit UID Provided:**
```typescript
if (typeof providedFactUid === 'number') {
  const isNew = providedFactUid >= 1 && providedFactUid <= 99;
  if (isNew) {
    allocator.reserve(providedFactUid);
  }
  return { factUid: providedFactUid, wasExisting: !isNew };
}
```

2. **Check Path Cache:**
```typescript
const key = composePathKey(pathSegments);
const existing = factRefs.get(key);
if (existing) {
  const isNew = existing >= 1 && existing <= 99;
  return { factUid: existing, wasExisting: !isNew };
}
```

3. **Field-Based Lookup** (for scalar values):
```typescript
if (
  graphService &&
  lh_object_uid && lh_object_uid > 99 &&
  rel_type_uid && rel_type_uid > 99 &&
  field_name && field_value
) {
  const result = await graphService.findFactByTripletAndField(
    lh_object_uid,
    rel_type_uid,
    field_name,
    field_value,
    visibleCollections,
  );

  if (result) {
    // Found existing fact for this triplet+field - UPDATE
    factRefs.set(key, result.fact_uid);
    return {
      factUid: result.fact_uid,
      wasExisting: true,
      rh_object_uid: result.rh_object_uid
    };
  }
}
```

4. **Triplet-Based Lookup** (for entity relationships):
```typescript
else if (
  graphService &&
  lh_object_uid && lh_object_uid > 99 &&
  rel_type_uid && rel_type_uid > 99 &&
  rh_object_uid && rh_object_uid > 99
) {
  const existingFactUid = await graphService.findFactByTriplet(
    lh_object_uid,
    rel_type_uid,
    rh_object_uid,
    visibleCollections,
  );

  if (existingFactUid) {
    // Found existing fact for this triplet - UPDATE
    factRefs.set(key, existingFactUid);
    return { factUid: existingFactUid, wasExisting: true };
  }
}
```

5. **Allocate Placeholder** (new fact):
```typescript
// No existing fact found - allocate new placeholder for CREATE
const next = allocator.next();
allocator.reserve(next);
factRefs.set(key, next);
return { factUid: next, wasExisting: false };
```

**Auto-Detection Logic:**

| Scenario | Database Lookup | Result |
|----------|----------------|--------|
| Explicit `_factUid` provided | None | Use provided UID |
| Path already resolved | Cache hit | Reuse cached UID |
| Existing entity + scalar value | `findFactByTripletAndField` | UPDATE if found, CREATE if not |
| Existing entity relationship | `findFactByTriplet` | UPDATE if found, CREATE if not |
| New entity (placeholder UID) | None | CREATE (allocate placeholder) |

**Example:**
```typescript
// Scenario: Update existing car's manufacturer
const existing = {
  _uid: 500123,  // Existing car
  manufacturer: {
    _uid: 500789  // Existing manufacturer
  }
};

// Resolution for manufacturer relationship:
// 1. No providedFactUid
// 2. Not in factRefs cache
// 3. lh=500123, rel=1726, rh=500789 (all > 99)
// 4. graphService.findFactByTriplet(500123, 1726, 500789)
// 5. Returns fact_uid=600045 (existing)
// Result: { factUid: 600045, wasExisting: true }
```

**Design Notes:**
- **Lazy database lookups** - Only query when needed (existing entities)
- **Path caching** prevents duplicate lookups for same relationship
- **Placeholder UIDs skip lookups** - New entities (1-99) never query database
- **Field-based vs triplet-based** - Different strategies for scalars vs entities

---

#### 3. prepareDraftsForPersist()

**Location:** `packages/archivist/src/pull/push.service.ts:171-215`

**Purpose:** Convert placeholder UIDs (1-99) to real UIDs and preserve isNew state for routing CREATE vs UPDATE operations.

**Input:**
```typescript
drafts: PushFactDraft[]  // Drafts from scaffold() with placeholder UIDs
```

**Output:**
```typescript
Array<PushFactDraft & { isNew: boolean }>
// Drafts with real UIDs and isNew flag preserved
```

**CRITICAL Implementation Detail:**

The `isNew` flag **MUST** be captured **BEFORE** mutating UIDs, because placeholder UIDs (1-99) are the only way to distinguish new facts from existing facts:

```typescript
async prepareDraftsForPersist(drafts: PushFactDraft[]): Promise<Array<PushFactDraft & { isNew: boolean }>> {
  // Step 0: Snapshot new/existing state BEFORE mutating fact UIDs
  const draftsWithFlags = drafts.map(draft => ({
    ...draft,
    isNew: draft.fact_uid >= 1 && draft.fact_uid <= 99,
  }));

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

  if (tempUids.size === 0) {
    return draftsWithFlags;  // No temp UIDs to resolve
  }

  // Step 2: Allocate real entity UIDs for each temp UID
  const uidMap = new Map<number, number>();
  for (const tempUid of tempUids) {
    const realUid = this.uidService.reserveEntityUID(1);
    uidMap.set(tempUid, realUid[0]);
  }

  // Step 3: Replace temp UIDs with real UIDs (mutates draftsWithFlags in place)
  draftsWithFlags.forEach(draft => {
    draft.fact_uid = uidMap.get(draft.fact_uid) || draft.fact_uid;
    draft.lh_object_uid = uidMap.get(draft.lh_object_uid) || draft.lh_object_uid;
    draft.rh_object_uid = uidMap.get(draft.rh_object_uid) || draft.rh_object_uid;
  });

  return draftsWithFlags;
}
```

**Why isNew Captured First:**

After UID resolution, ALL UIDs are 100+. Without the isNew flag, we can't distinguish:
```typescript
// Before resolution:
{ fact_uid: 3 }  // NEW (placeholder)
{ fact_uid: 600045 }  // EXISTING (real UID)

// After resolution (LOST INFORMATION):
{ fact_uid: 700123 }  // Was this new or existing?
{ fact_uid: 600045 }  // This one was existing
```

With isNew flag:
```typescript
// After resolution (PRESERVED INFORMATION):
{ fact_uid: 700123, isNew: true }   // NEW - route to CREATE
{ fact_uid: 600045, isNew: false }  // EXISTING - route to UPDATE
```

**UID Mapping Example:**
```typescript
// Input drafts:
[
  { fact_uid: 1, lh_object_uid: 2, rel_type_uid: 1146, rh_object_uid: 500123 },
  { fact_uid: 3, lh_object_uid: 2, rel_type_uid: 1225, rh_object_uid: 5192 }
]

// Temp UIDs collected: {1, 2, 3}
// UID allocations:
// 1 → 700100
// 2 → 700101
// 3 → 700102

// Output:
[
  { fact_uid: 700100, lh_object_uid: 700101, rel_type_uid: 1146, rh_object_uid: 500123, isNew: true },
  { fact_uid: 700102, lh_object_uid: 700101, rel_type_uid: 1225, rh_object_uid: 5192, isNew: true }
]
```

**Design Notes:**
- **Batch allocation** - All temp UIDs resolved in one pass (efficient)
- **Consistent mapping** - Same temp UID always maps to same real UID
- **In-place mutation** - Modifies draft UIDs directly (avoids copying)
- **isNew preservation** - Critical for routing CREATE vs UPDATE correctly

---

#### 4. persist()

**Location:** `packages/archivist/src/pull/push.service.ts:94-141`

**Purpose:** Persist fact drafts to database using CREATE or UPDATE operations based on isNew flag.

**Input:**
```typescript
draftsWithFlags: Array<PushFactDraft & { isNew: boolean }>
```

**Output:**
```typescript
interface PersistResult {
  created: any[];  // Successfully created facts
  updated: any[];  // Successfully updated facts
  failed: Array<{  // Failed operations
    fact: PushFactDraft;
    error: string;
  }>;
}
```

**Implementation:**
```typescript
async persist(draftsWithFlags: Array<PushFactDraft & { isNew: boolean }>): Promise<PersistResult> {
  if (!this.factService) {
    throw new Error('FactService not available - cannot persist drafts');
  }

  // Validate no temp UIDs (1-99) are being persisted
  for (const { isNew, ...draft } of draftsWithFlags) {
    if (draft.fact_uid >= 1 && draft.fact_uid <= 99) {
      throw new Error(`Cannot persist temp fact_uid ${draft.fact_uid}. Call resolveTempUids() first.`);
    }
    if (draft.lh_object_uid >= 1 && draft.lh_object_uid <= 99) {
      throw new Error(`Cannot persist temp lh_object_uid ${draft.lh_object_uid}. Call resolveTempUids() first.`);
    }
    if (draft.rh_object_uid >= 1 && draft.rh_object_uid <= 99) {
      throw new Error(`Cannot persist temp rh_object_uid ${draft.rh_object_uid}. Call resolveTempUids() first.`);
    }
  }

  const created: any[] = [];
  const updated: any[] = [];
  const failed: Array<{ fact: PushFactDraft; error: string }> = [];

  for (const { isNew, ...draft } of draftsWithFlags) {
    try {
      if (isNew) {
        // New fact - use create
        const result = await this.factService.submitBinaryFact(draft as FactRow);
        created.push(result);
      } else {
        // Existing fact - use upsert (update-only)
        const { fact_uid, ...updates } = draft;
        const result = await this.factService.upsertFact(fact_uid, updates);
        updated.push(result);
      }
    } catch (error) {
      failed.push({
        fact: draft,
        error: error.message || 'Operation failed'
      });
    }
  }

  return { created, updated, failed };
}
```

**Validation:**
```typescript
// CRITICAL: Reject any temp UIDs
if (draft.fact_uid >= 1 && draft.fact_uid <= 99) {
  throw new Error('resolveTempUids() must be called before persist()');
}
```

**Routing Logic:**
```typescript
if (isNew) {
  // CREATE path
  await factService.submitBinaryFact(draft);
} else {
  // UPDATE path
  await factService.upsertFact(fact_uid, updates);
}
```

**Error Handling:**
```typescript
try {
  // Persist operation
} catch (error) {
  failed.push({ fact: draft, error: error.message });
  // Continue processing remaining drafts
}
```

**Example:**
```typescript
// Input:
const drafts = [
  { fact_uid: 700100, lh_object_uid: 700101, rel_type_uid: 1146, rh_object_uid: 500123, isNew: true },
  { fact_uid: 600045, lh_object_uid: 500123, rel_type_uid: 1726, rh_object_uid: 500789, isNew: false }
];

// Operations:
// 1. submitBinaryFact({fact_uid: 700100, ...}) → INSERT
// 2. upsertFact(600045, {lh_object_uid: 500123, ...}) → UPDATE

// Output:
{
  created: [{ fact_uid: 700100, ... }],
  updated: [{ fact_uid: 600045, ... }],
  failed: []
}
```

**Design Notes:**
- **Validation first** - Prevents accidental persistence of temp UIDs
- **Error isolation** - One failure doesn't stop other operations
- **Separate tracking** - Created vs updated vs failed clearly distinguished
- **Partial success** - Returns results even if some operations fail

---

### Push Design Decisions

#### Decision 1: Placeholder UIDs (1-99)

**Decision:** Use UIDs 1-99 as temporary placeholders during scaffold phase

**Alternatives Considered:**
1. **Async UID allocation during scaffold** - Allocate real UIDs immediately
2. **Negative UIDs** - Use -1, -2, -3, etc. as placeholders
3. **Placeholder range 1-99** ✓
4. **UUID strings** - Use UUID strings as placeholders

**Trade-off Analysis:**

✅ **Pros:**
- **Synchronous scaffold** - No async/await needed during recursive processing
- **Clear separation** - Easy to distinguish placeholders (1-99) from real UIDs (100+)
- **Small range** - 99 entities per operation is reasonable limit
- **Explicit resolution** - Forces intentional conversion via prepareDraftsForPersist()
- **Integer type** - Same type as real UIDs (no type coercion needed)

❌ **Cons:**
- **99 entity limit** - Cannot create more than 99 new entities in one operation
- **Range collision** - If real UIDs ever start at 1, conflict could occur (mitigated by Relica's UID allocation starting at 100+)
- **Extra resolution step** - Must call prepareDraftsForPersist() before persist()

**Why Placeholder Range Won:**

The 99 entity limit is acceptable for typical operations. Most Push operations create 1-10 new entities, not hundreds. The synchronous scaffold is a major win for code simplicity:

```typescript
// With placeholders (synchronous):
const result = scaffold(spec, payload);
// All UIDs allocated, no awaits needed

// Without placeholders (async hell):
const result = await scaffold(spec, payload);
// Await needed at every level of recursion
// Harder to reason about, more error-prone
```

The explicit resolution step prevents accidental persistence of temp UIDs:
```typescript
// Safe (must resolve first):
const drafts = scaffold(...);
const resolved = await prepareDraftsForPersist(drafts);
await persist(resolved);

// Unsafe (prevented by validation):
const drafts = scaffold(...);
await persist(drafts);  // Throws error - temp UIDs detected
```

---

#### Decision 2: isNew Flag Capture Timing

**Decision:** Capture isNew state BEFORE mutating fact UIDs

**Alternatives Considered:**
1. **Capture during mutation** - Set isNew while mapping UIDs
2. **Capture before mutation** ✓
3. **Derive from UID range after mutation** - Check if UID >= some threshold
4. **Separate arrays** - Split drafts into new[] and existing[] arrays

**Trade-off Analysis:**

✅ **Pros:**
- **Preservation of intent** - Original new/existing distinction is never lost
- **Clear temporal order** - Explicit step 0 before UID mutation
- **Simple predicate** - `isNew = fact_uid >= 1 && fact_uid <= 99`
- **Single pass** - One map operation captures all flags

❌ **Cons:**
- **Requires discipline** - Must be done before mutation or information is lost
- **Extra field** - Adds `isNew` boolean to each draft

**Why Before Mutation Won:**

After UID resolution, ALL UIDs are 100+. The placeholder range information is irreversibly lost:

```typescript
// WRONG - Capture after mutation:
drafts.forEach(draft => {
  draft.fact_uid = uidMap.get(draft.fact_uid) || draft.fact_uid;
});
// BUG: Now fact_uid is 700100 - can't tell if originally 3 (new) or 600045 (existing)

// RIGHT - Capture before mutation:
const draftsWithFlags = drafts.map(draft => ({
  ...draft,
  isNew: draft.fact_uid >= 1 && draft.fact_uid <= 99  // Check BEFORE mutation
}));
draftsWithFlags.forEach(draft => {
  draft.fact_uid = uidMap.get(draft.fact_uid) || draft.fact_uid;  // Mutation happens after
});
```

This prevents subtle bugs where new facts are routed to UPDATE instead of CREATE.

---

#### Decision 3: Auto-Detection of CREATE vs UPDATE

**Decision:** Automatically detect whether to CREATE or UPDATE by checking database for existing facts

**Alternatives Considered:**
1. **Explicit operation flag** - Require `_operation: "create" | "update"` in payload
2. **Auto-detection via database lookup** ✓
3. **Always CREATE** - Fail on constraint violation if exists
4. **Always UPDATE** - Fail if doesn't exist

**Trade-off Analysis:**

✅ **Pros:**
- **Declarative** - Caller specifies "what", not "how"
- **Idempotent** - Same payload yields same result regardless of database state
- **Handles mixed operations** - Some facts new, some existing in same payload
- **Reduces caller burden** - No need to track which facts exist

❌ **Cons:**
- **Database queries** - Field-based and triplet-based lookups add latency
- **Ambiguity** - If lookup fails, assumes CREATE (could be wrong if network error)
- **Complexity** - More logic than explicit operation specification

**Why Auto-Detection Won:**

The declarative benefit outweighs the query cost. Consider updating a car's manufacturer:

```typescript
// With auto-detection (simple):
const result = await push(spec, {
  _uid: 500123,  // Existing car
  manufacturer: {
    _uid: 500789  // Existing manufacturer
  }
});
// System detects relationship exists, routes to UPDATE

// With explicit operation (complex):
const result = await push(spec, {
  _uid: 500123,
  _operation: "update",  // Must know this
  manufacturer: {
    _uid: 500789,
    _operation: "update",  // And this
    _relationOperation: "update"  // And this?
  }
});
// Caller must track operation for every entity and relationship
```

Auto-detection enables simpler caller code and better aligns with the declarative Push philosophy.

---

#### Decision 4: Fact Draft Collapsing

**Decision:** Merge multiple drafts with the same fact_uid into a single draft

**Alternatives Considered:**
1. **Keep separate drafts** - Allow multiple drafts for same fact_uid
2. **Collapse into single draft** ✓
3. **Error on duplicate** - Throw error if same fact_uid appears twice
4. **Last write wins** - Overwrite earlier drafts

**Trade-off Analysis:**

✅ **Pros:**
- **Handles multiple field writes** - Root fields and entity fields both write to classification fact
- **Simpler persistence** - One upsert per fact instead of multiple
- **Conflict detection** - Warns if same field written with different values
- **Efficient** - Reduces database operations

❌ **Cons:**
- **Merge complexity** - Need to combine field assignments carefully
- **Warning-only conflicts** - Doesn't fail on conflicting writes (last value wins)
- **Hidden behavior** - Not obvious that collapsing happens

**Why Collapsing Won:**

Classification facts are written from multiple places. For a new car entity:

```typescript
// Root classification fact:
{ fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225, rh_object_uid: 5192 }

// Root name field writes to same fact:
{ fact_uid: 3, lh_object_name: "Camry" }

// Without collapsing:
facts = [
  { fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225, rh_object_uid: 5192 },
  { fact_uid: 3, lh_object_name: "Camry" }  // Incomplete - missing triplet!
]

// With collapsing:
facts = [
  { fact_uid: 3, lh_object_uid: 1, rel_type_uid: 1225, rh_object_uid: 5192, lh_object_name: "Camry" }
]
```

Collapsing ensures each draft has all required fields for persistence.

---

#### Decision 5: Scalar vs Entity Node Processing

**Decision:** Separate code paths for scalar nodes (value + _via) and entity nodes (object + _via)

**Alternatives Considered:**
1. **Unified processing** - Single function handles both scalars and entities
2. **Separate functions** ✓
3. **Type-based dispatch** - Runtime type check determines path
4. **Spec-based optimization** - Detect scalar at parse time

**Trade-off Analysis:**

✅ **Pros:**
- **Clear separation** - Scalar logic doesn't mix with entity logic
- **Optimized paths** - Each path handles only relevant cases
- **Easier testing** - Can test scalar and entity processing independently
- **Less conditionals** - No "if scalar else entity" checks in hot loops

❌ **Cons:**
- **Code duplication** - Some logic repeated between paths (UID resolution, caching)
- **Two entry points** - Must route correctly to scalar vs entity path
- **Maintenance burden** - Changes may need to be made in both places

**Why Separate Paths Won:**

Scalar and entity processing have fundamentally different needs:

**Scalar nodes:**
- Extract single column value
- Create PullScalar `{_factUid, value}`
- Cache by relation key (same scalar value reused)
- Classification fact for scalar entity (if _type specified)

**Entity nodes:**
- Create child entity UID
- Process multiple fields
- Recursively process children
- Classification fact for entity (if _type specified)

Mixing these concerns in one function creates complex conditionals:

```typescript
// Unified (complex):
function processNode(params) {
  if (node.scalar) {
    // Scalar-specific logic (30 lines)
  } else {
    // Entity-specific logic (50 lines)
  }
  // Shared logic (10 lines)
}

// Separate (clean):
function processScalarNode(params) {
  // Scalar-specific logic (30 lines)
  // Shared logic (10 lines)
}

function processEntityNode(params) {
  // Entity-specific logic (50 lines)
  // Shared logic (10 lines)
}
```

The slight duplication is worth the clarity and maintainability gains.

---

