# Push API Design Document

## Overview

The Push API is the inverse of the Pull API, transforming hierarchical domain objects back into fact drafts for persistence. It uses the same spec structure as Pull to ensure bidirectional consistency, with additional support for semantic classification of new entities.

## Core Concepts

### UID Ranges and Fact Identity

The Push API uses specific UID ranges to distinguish between new and existing facts:

```typescript
// UID Range Semantics
1-99:     Placeholder UIDs for NEW facts (must be resolved before insert)
100+:     Real UIDs for EXISTING facts (must exist in database)
```

**Key Rules:**
1. A fact is considered **existing** when `fact_uid > 99`
2. A fact is considered **new** when `fact_uid` is in range 1-99
3. Attempting to insert facts with UIDs 1-99 is an error (must resolve first)
4. Referencing non-existent facts with UIDs > 99 is an error
5. The `isNew` flag is **not stored** - derive it from the UID range before resolving placeholder UIDs

### Processing Pipeline

```
Input Object → Generate Drafts → Collapse → Resolve UIDs → Persist
```

1. **Generate Drafts**: Walk spec and create fact drafts from object
2. **Collapse**: Merge drafts with same `fact_uid` (scalar siblings)
3. **Resolve UIDs**: Replace placeholder UIDs (1-99) with real UIDs
4. **Persist**: Create new facts, update existing ones

## Fact Draft Generation

### Spec-Driven Generation

The Push Service uses the Pull spec to determine:
- Which relations to traverse (`_via`)
- Which fields to extract (`_field`)
- How to map values to fact columns
- Which classification facts to create (`_type`)

**Key Principles:**
- **Minimal Facts**: Only generate fields explicitly mentioned in spec/payload
- **Root Entity Fields**: Fields without `_via` extract from root entity's facts
- **Root Entity _factUid**: When provided at root level, applies to root fields
- **Type Classification**: `_type` tuple generates classification facts for new entities

```typescript
// Example spec with type classification
const spec = {
  _type: [1225, 520116],  // [is classified as, Meeting]
  name: { _field: 'lh_object_name' },  // Root field (no _via)
  period: {
    _via: 4872,
    _type: [1146, 550226],  // [is a specialization of, Period]
    name: { _field: 'rh_object_name' },
    start_point: {
      _via: 1384,
      _type: [1225, 550250],  // [is classified as, Point in Time]
      value: { _via: 5025, _field: 'rh_object_name' },
      uom: { _via: 5025, _field: 'uom_name' }
    }
  }
};

// Input object (from Pull or user)
const input = {
  _uid: 1234,
  _factUid: 21234,  // Root entity's fact UID (for root fields)
  name: "Meeting",   // Simple value for root field
  period: {
    _uid: 5678,
    _factUid: 102,
    name: "Q4 Period",
    start_point: {
      _uid: 9012,
      _factUid: 103,
      value: "1704067200000",
      uom: "milliseconds"  // Scalar siblings share fact
    }
  }
};
```

### Draft Structure

Facts are generated as **partial drafts** containing only necessary fields:

```typescript
interface PushFactDraft extends Partial<FactRow> {
  fact_uid: number;           // Always required
  // Other fields only when needed:
  lh_object_uid?: number;     // When known from context
  rel_type_uid?: number;      // Only when spec has _via
  rh_object_uid?: number;     // Only for entity relations

  // Field-specific columns based on spec
  lh_object_name?: string;    // When _field: 'lh_object_name' (root fields)
  rh_object_name?: string;    // When _field: 'rh_object_name'
  uom_name?: string;          // When _field: 'uom_name'
  // ... other fields only when explicitly in spec
}
```

**Examples:**
```typescript
// Root entity field (minimal)
{
  fact_uid: 21234,
  lh_object_uid: 1234,
  lh_object_name: "Meeting"
}

// Entity relation
{
  fact_uid: 102,
  lh_object_uid: 1234,
  rel_type_uid: 4872,  // from _via
  rh_object_uid: 5678,
  rh_object_name: "Q4 Period"
}

// Scalar with siblings (collapsed)
{
  fact_uid: 104,
  lh_object_uid: 9012,
  rel_type_uid: 5025,  // from _via
  rh_object_name: "1704067200000",
  uom_name: "milliseconds"
}
```

## Type Classification Facts

When creating new entities, the `_type` field generates additional classification facts to establish semantic identity:

### Classification Relation Types

| Relation UID | Name | Usage | For Entity Type |
|-------------|------|--------|-----------------|
| **1146** | is a specialization of | Subtype/supertype hierarchy | Kinds |
| **1225** | is classified as | Instance classification | Individuals |
| **1726** | is a qualification of | Qualification relationships | Aspects |

### Classification Fact Generation

```typescript
// Input with _type classification
const input = {
  _uid: 1,  // New entity (placeholder UID)
  _type: [1225, 520116],  // [is classified as, Meeting]
  name: "Q4 Planning Meeting"
};

// Generated classification fact (in addition to name fact)
{
  fact_uid: 3,  // New placeholder UID
  lh_object_uid: 1,  // The entity being classified
  rel_type_uid: 1225,  // "is classified as" relation
  rh_object_uid: 520116  // Meeting kind
}
```

**Key Rules:**
1. `_type` only generates facts for **new entities** (UID 1-99)
2. Existing entities (UID 100+) ignore `_type` (assumed already classified)
3. Scalar nodes also generate classification facts: the scalar fact is given a placeholder `rh_object_uid`, then `_type` links that value-entity to the specified kind
4. Classification facts use new placeholder UIDs (1-99 range); scalar classifications inherit whichever name column was populated (`rh_object_name` or `lh_object_name`)
5. Relation facts reuse known parent names as `lh_object_name`, so type links and adjacency facts stay labeled
6. All placeholder UIDs resolved before persistence
7. The scaffolder pre-reserves any user-supplied `_uid`/`_factUid` placeholders to avoid collisions as new temp IDs are allocated

### Examples by Entity Type

#### Individual Classification
```typescript
// Creating a new individual
{
  _uid: 1,  // New individual
  _type: [1225, 730020],  // [is classified as, Car]
  name: "Tesla Model 3"
}
// Generates: fact linking individual 1 to Car kind via "is classified as"
```

#### Kind Specialization
```typescript
// Creating a new kind (subtype)
{
  _uid: 2,  // New kind
  _type: [1146, 730020],  // [is a specialization of, Car]
  name: "Electric Car"
}
// Generates: fact linking kind 2 to Car kind via "is a specialization of"
```

#### Aspect Qualification
```typescript
// Creating a new aspect
{
  _uid: 3,  // New aspect
  _type: [1726, 550100],  // [is a qualification of, Property]
  name: "Color"
}
// Generates: fact linking aspect 3 to Property via "is a qualification of"
```

#### Scalar Classification
```typescript
// Creating a new scalar value with explicit type
{
  timestamp: {
    _via: 5025,
    _type: [1225, 1000000021],  // [is classified as, Unix time in milliseconds]
    _field: 'rh_object_name'
  }
}
// Generates: value fact with placeholder rh_object_uid plus a classification fact
// tying that value entity to the specified kind (and copying the scalar's name)
```

> **Note**: When `_type` appears on the root spec, root fields are attached to that classification fact, so the fact that relates the entity to its kind also carries properties such as `lh_object_name`.

## Scalar Fact Collapsing

Multiple scalar values can share the same fact (sibling scalars):

```typescript
// Before collapse
[
  { fact_uid: 104, rel_type_uid: 5025, rh_object_name: "1704067200000" },
  { fact_uid: 104, rel_type_uid: 5025, uom_name: "milliseconds" }
]

// After collapse
[
  {
    fact_uid: 104,
    rel_type_uid: 5025,
    rh_object_name: "1704067200000",
    uom_name: "milliseconds"
  }
]
```

**Collapse Rules:**
1. Group drafts by `fact_uid`
2. Merge field assignments into single draft
3. Validate no conflicting values for same field
4. Result contains only explicitly specified fields

## Temp UID Resolution

Placeholder UIDs (1-99) must be resolved before persistence:

```typescript
// Step 0: Snapshot new/existing state BEFORE mutating fact UIDs
const draftsWithFlags = drafts.map(draft => ({
  ...draft,
  isNew: draft.fact_uid <= 99,
}));

// Step 1: Collect all temp UIDs
const tempUids = draftsWithFlags
  .filter(d => d.fact_uid <= 99)
  .map(d => d.fact_uid);

// Step 2: Allocate real UIDs
const uidMap = new Map();
for (const temp of tempUids) {
  uidMap.set(temp, await uidService.reserveUID());
}

// Step 3: Replace throughout drafts (except isNew flag)
draftsWithFlags.forEach(draft => {
  if (draft.fact_uid <= 99) {
    draft.fact_uid = uidMap.get(draft.fact_uid);
  }
  if (draft.lh_object_uid <= 99) {
    draft.lh_object_uid = uidMap.get(draft.lh_object_uid) || draft.lh_object_uid;
  }
  if (draft.rh_object_uid <= 99) {
    draft.rh_object_uid = uidMap.get(draft.rh_object_uid) || draft.rh_object_uid;
  }
});

// draftsWithFlags now contains real fact/object UIDs while preserving the isNew flag
```

## Persistence Strategy

### MVP Approach: Overwrite Paradigm

1. **New Facts** (UID 1-99): INSERT after UID resolution
2. **Existing Facts** (UID 100+): UPSERT (update-only)
3. **Missing Facts**: No action (no deletes in MVP)

```typescript
// Persistence logic
for (const { isNew, ...draft } of draftsWithFlags) {
  if (isNew) {
    // Create new fact (after UID resolution)
    await factService.createFact(draft);
  } else {
    // Update existing fact (fail if doesn't exist)
    const { fact_uid, ...updates } = draft;
    await factService.upsertFact(fact_uid, updates);
  }
}
```

### Error Handling

1. **Non-existent fact (UID > 99)**: Throw error
2. **Temp UID in database**: Throw error (must resolve first)
3. **Conflicting field values**: Throw error during collapse
4. **Missing required fields**: Use nulls (let DB constraints handle)

## Field Mapping

The spec's `_field` directive maps to fact columns:

```typescript
const FIELD_COLUMN_MAP = {
  'rh_object_name': 'rh_object_name',
  'lh_object_name': 'lh_object_name',
  'uom_name': 'uom_name',
  'precision': 'precision',
  'created_at': 'created_at',
  'fact_uid': 'fact_uid',
  // ... other whitelisted fields
};
```

**Important**: Only fields explicitly in the spec are included in drafts. No auto-generated metadata.

## Example: Complete Push Flow

```typescript
// 1. Input object with new entity and classification
const modified = {
  _uid: 1234,
  _factUid: 101,  // Root entity's fact
  name: "Q4 Planning REVISED",  // Changed!
  period: {
    _uid: 5678,
    _factUid: 102,
    start_point: {
      _uid: 1,  // New entity (placeholder UID)!
      _type: [1225, 550250],  // [is classified as, Point in Time]
      _factUid: 2,  // New fact (placeholder)
      value: "1704067300000",  // New!
      uom: "seconds"  // New!
    }
  }
};

// 2. Generate minimal drafts (including classification fact)
const drafts = [
  { fact_uid: 101, lh_object_uid: 1234,
    lh_object_name: "Q4 Planning REVISED" },  // Root field
  { fact_uid: 102, lh_object_uid: 1234, rel_type_uid: 4872,
    rh_object_uid: 5678 },
  { fact_uid: 3, lh_object_uid: 5678, rel_type_uid: 1384,
    rh_object_uid: 1 },  // Relation to new entity
  { fact_uid: 4, lh_object_uid: 1, rel_type_uid: 1225,
    rh_object_uid: 550250 },  // Classification fact!
  { fact_uid: 2, lh_object_uid: 1, rel_type_uid: 5025,
    rh_object_name: "1704067300000" },
  { fact_uid: 2, lh_object_uid: 1, rel_type_uid: 5025,
    uom_name: "seconds" }
];

// 3. Collapse siblings
const collapsed = [
  { fact_uid: 101, lh_object_uid: 1234,
    lh_object_name: "Q4 Planning REVISED" },
  { fact_uid: 102, lh_object_uid: 1234, rel_type_uid: 4872,
    rh_object_uid: 5678 },
  { fact_uid: 3, lh_object_uid: 5678, rel_type_uid: 1384,
    rh_object_uid: 1 },
  { fact_uid: 4, lh_object_uid: 1, rel_type_uid: 1225,
    rh_object_uid: 550250 },  // Classification fact
  { fact_uid: 2, lh_object_uid: 1, rel_type_uid: 5025,
    rh_object_name: "1704067300000",
    uom_name: "seconds" }  // Merged!
];

// 4. Snapshot isNew BEFORE resolving temp UIDs
const draftsWithFlags = collapsed.map(draft => ({
  ...draft,
  isNew: draft.fact_uid <= 99,
}));

// 5. Resolve temp UIDs (for all entities and facts with UID 1-99)
const resolved = [
  { fact_uid: 101, lh_object_uid: 1234,
    lh_object_name: "Q4 Planning REVISED", isNew: false },  // Unchanged (>99)
  { fact_uid: 102, lh_object_uid: 1234, rel_type_uid: 4872,
    rh_object_uid: 5678, isNew: false },  // Unchanged (>99)
  { fact_uid: 200001, lh_object_uid: 5678, rel_type_uid: 1384,
    rh_object_uid: 300001, isNew: true },  // Both UIDs resolved!
  { fact_uid: 200002, lh_object_uid: 300001, rel_type_uid: 1225,
    rh_object_uid: 550250, isNew: true },  // Classification fact resolved!
  { fact_uid: 200003, lh_object_uid: 300001, rel_type_uid: 5025,
    rh_object_name: "1704067300000",
    uom_name: "seconds", isNew: true }  // Resolved!
];  // (Implementation mutates draftsWithFlags in place to reach this state.)

// 6. Persist (using isNew flag captured pre-resolution)
for (const { isNew, ...draft } of resolved) {
  if (isNew) {
    await factService.createFact(draft);
  } else {
    const { fact_uid, ...updates } = draft;
    await factService.upsertFact(fact_uid, updates);
  }
}
```

## Round-Trip Guarantee

The Push API should maintain symmetry with Pull:

```
Pull(uid, spec) → object1
Push(spec, object1) → facts
Pull(uid, spec) → object2

assert(object1 === object2)  // Identical structure
```

**Note**: This assumes no external changes between operations.

## MVP Limitations

1. **No Delete Support**: Missing fields are ignored, not deleted
2. **No Conflict Resolution**: Last-write-wins for concurrent updates
3. **No Validation**: Semantic correctness not verified (e.g., valid relation types)
4. **No Cascading**: Parent/child relationships not automatically maintained
5. **No Transactions**: Partial failures possible (some facts updated, others not)
6. **Manual Classification**: `_type` must be explicitly provided for new entities

## Future Enhancements

1. **Delete Support**: Explicit deletion markers in spec
2. **Validation**: Check relation types, cardinality constraints
3. **Optimistic Locking**: Version tracking for conflict detection
4. **Batch Operations**: Process multiple objects in single transaction
5. **Audit Trail**: Track who changed what and when
6. **Auto-Classification**: Infer `_type` from context or domain model
7. **Multi-Classification**: Support entities with multiple type classifications
