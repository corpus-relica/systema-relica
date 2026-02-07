# Pull/Push Requirements & Edge Cases

**Version:** 1.0
**Last Updated:** 2025-11-05
**Purpose:** Comprehensive requirements catalog and edge case specifications for Pull/Push bidirectional semantic transformation
**Target Audience:** Test authors writing the test suite (#412) and future maintainers understanding system behavior

---

## 1. Context & Overview

### What This Document Covers

This document catalogs **requirements, edge cases, and expected behaviors** for the Pull/Push mechanism. It complements the existing architecture documentation:

- **[Overview](overview.md)** - System purpose and mental models
- **[Pull Operation](pull-operation.md)** - How Pull works internally
- **[Push Operation](push-operation.md)** - How Push works internally
- **[Examples](examples.md)** - Worked examples of usage
- **[Invariants](invariants.md)** - Formal system constraints
- **[Limitations](limitations.md)** - Current known limitations

**This document focuses on:** Edge cases that have caused bugs, expected behaviors for test specifications, and the catalog of scenarios that the test suite must cover.

### Why This Document Exists

**Problem:** Recent changes to support type disambiguation (TABLE_SPEC) broke backward compatibility (EVENT_SPEC). Root cause was insufficient documentation of edge cases and expected behaviors.

**Solution:** Document all known edge cases with test-ready specifications (Given/When/Then format) to:
- Enable comprehensive test suite development (#412)
- Prevent future regressions
- Clarify expected behavior for implementers
- Explain WHY decisions were made (for future maintainers)

### Quick Reference

**Key Concepts:**
- **Type Disambiguation:** Same `rel_type_uid` can point to different target types (needs `_type` in spec)
- **Backward Compatibility:** Specs without `_type` must continue working
- **Index/Lookup Symmetry:** How facts are indexed must match how they're resolved

**Critical Edge Cases:**
1. TABLE_SPEC - Type disambiguation requirement
2. EVENT_SPEC - Backward compatibility requirement
3. Empty/missing relationships - Graceful handling
4. Classification patterns - Multiple Gellish patterns (1225 vs 1726)

---

## 2. Functional Requirements

### 2.1 Pull Operation Requirements

**FR-P1: Declarative Retrieval**
- GIVEN a valid PullSpec and root UID
- WHEN Pull is executed
- THEN the returned object MUST match the spec shape exactly

**FR-P2: Single-Query Efficiency**
- GIVEN a nested PullSpec with multiple levels
- WHEN Pull is executed
- THEN all data MUST be retrieved in a single recursive PostgreSQL query

**FR-P3: Fact Indexing**
- GIVEN retrieved facts from the query
- WHEN facts are indexed
- THEN relation keys MUST uniquely identify each relationship for O(1) lookup

**FR-P4: Type Filtering**
- GIVEN a PullSpec node with `_type` constraint
- WHEN resolving that node
- THEN only facts matching the target type MUST be returned

**FR-P5: Backward Compatibility**
- GIVEN a PullSpec node WITHOUT `_type` constraint
- WHEN resolving that node
- THEN ALL facts for that relationship MUST be returned (no filtering)

### 2.2 Push Operation Requirements

**FR-PU1: Object Scaffolding**
- GIVEN a PullSpec and domain object
- WHEN Push scaffold is executed
- THEN fact drafts MUST be generated with placeholder UIDs (1-99)

**FR-PU2: UID Resolution**
- GIVEN fact drafts with placeholder UIDs
- WHEN facts are persisted
- THEN placeholder UIDs MUST be resolved to real UIDs (100+) from UIDService

**FR-PU3: CREATE vs UPDATE Detection**
- GIVEN fact drafts for an entity
- WHEN checking existence in database
- THEN system MUST auto-detect whether to CREATE new facts or UPDATE existing ones

**FR-PU4: Classification Facts**
- GIVEN an entity being created
- WHEN classification type is specified
- THEN classification fact (rel_type 1225 or 1726) MUST be created automatically

### 2.3 Round-trip Integrity Requirements

**FR-RT1: Lossless Round-trip**
- GIVEN an object retrieved via Pull
- WHEN modified and pushed back
- THEN subsequent Pull MUST return the modified values exactly

**FR-RT2: Key Consistency**
- GIVEN a PullSpec used for Pull
- WHEN the same spec is used for Push
- THEN relation keys MUST be consistent in both directions

**FR-RT3: No False Positives/Negatives**
- GIVEN a query for specific relationships
- WHEN facts are indexed and resolved
- THEN result MUST include all matching facts AND exclude all non-matching facts

---

## 3. Edge Case Catalog (Test-Ready Specifications)

### 3.1 Type Disambiguation (TABLE_SPEC Scenario)

**Context:** Multiple relationships with SAME `rel_type_uid` but DIFFERENT target types.

**Example Entity:** Physical Table
```
Table (uid: 100)
├── pos:    via 1727 → Point3D    (type: 5718)
├── width:  via 1727 → Magnitude  (type: 550464)
├── depth:  via 1727 → Magnitude  (type: 550095)
└── height: via 1727 → Magnitude  (type: 550126)
```

**Edge Case EC-TD1: Type Filtering With _type Constraint**

```typescript
GIVEN: Entity 100 with multiple 1727 relationships to different types
  AND: PullSpec with _type constraint for specific target

WHEN: Spec is {
  width: {
    _via: 1727,
    _type: 550464,  // Magnitude for width
    value: { _field: 'partial_definition' }
  }
}

THEN:
  - MUST return ONLY the relationship pointing to type 550464
  - MUST NOT return relationships to other types (5718, 550095, 550126)
  - Result width.value MUST equal the partial_definition of the 550464 entity
```

**Edge Case EC-TD2: All Relationships Without _type Constraint**

```typescript
GIVEN: Entity 100 with multiple 1727 relationships to different types

WHEN: Spec is {
  dimensions: {
    _via: 1727,
    _array: true,
    // NO _type constraint
    name: { _field: 'rh_object_name' }
  }
}

THEN:
  - MUST return ALL relationships via 1727
  - Result dimensions[] MUST include pos, width, depth, AND height
  - MUST NOT filter by type when _type is absent
```

**Why This Matters:** Original bug was TABLE_SPEC couldn't disambiguate. Fix must work without breaking backward compatibility.

---

### 3.2 Backward Compatibility (EVENT_SPEC Scenario)

**Context:** Specs written before `_type` support must continue working.

**Example Entity:** Event with Multiple Relationships
```
Event (uid: 200)
├── participants: via 5526 → [Person 301, Person 302]
├── startTime:    via ??? → Point in Time 400
├── endTime:      via ??? → Point in Time 401
└── information:  via ??? → Text "Team standup"
```

**Edge Case EC-BC1: Multiple Relationships Without _type**

```typescript
GIVEN: Event 200 with participants, times, and information
  AND: Legacy spec without _type constraints

WHEN: Spec is {
  participants: {
    _via: 5526,
    _array: true,
    name: { _field: 'rh_object_name' }
  },
  startTime: {
    _via: RELATION_X,
    datetime: { _field: 'partial_definition' }
  },
  information: {
    _via: RELATION_Y,
    text: { _field: 'partial_definition' }
  }
}

THEN:
  - ALL relationships MUST work correctly
  - participants[] MUST include all linked individuals
  - startTime MUST be retrieved
  - information MUST be retrieved
  - MUST NOT require _type for any of these
```

**Edge Case EC-BC2: Adding _type Doesn't Break Existing Specs**

```typescript
GIVEN: Event 200 with working legacy spec
  AND: Developer adds _type to ONE field

WHEN: Spec is modified to add _type: {
  participants: {
    _via: 5526,
    _type: 990010,  // person type
    _array: true,
    name: { _field: 'rh_object_name' }
  },
  // Other fields unchanged, no _type
  startTime: { ... },
  information: { ... }
}

THEN:
  - participants filtering MUST work with _type
  - startTime and information MUST still work WITHOUT _type
  - MUST NOT require _type on all fields once used on one
```

**Why This Matters:** Regression broke EVENT_SPEC when type filtering was added. Must ensure backward compatibility.

---

### 3.3 Arrays and Collections

**Edge Case EC-A1: Empty Arrays**

```typescript
GIVEN: Entity with relationship that exists but has no targets

WHEN: Spec with _array: true for that relationship

THEN:
  - MUST return empty array []
  - MUST NOT return null
  - MUST NOT return undefined
  - MUST NOT throw error
```

**Edge Case EC-A2: Single-Item Arrays**

```typescript
GIVEN: Entity with relationship that has exactly one target

WHEN: Spec with _array: true

THEN:
  - MUST return array with one item [item]
  - MUST NOT return scalar (unwrapped)
  - Array shape MUST be consistent with multi-item case
```

**Edge Case EC-A3: Large Arrays (100+ Items)**

```typescript
GIVEN: Entity with 100+ targets via same relationship

WHEN: Spec with _array: true

THEN:
  - MUST return all items
  - MUST maintain performance (single query, efficient indexing)
  - MUST NOT paginate or truncate without explicit limit
```

---

### 3.4 Missing Relationships

**Edge Case EC-MR1: Optional Scalar Fields**

```typescript
GIVEN: Entity where optional relationship doesn't exist

WHEN: Spec includes that optional field (no _array)

THEN:
  - MUST return null
  - MUST NOT return undefined
  - MUST NOT throw error
  - Parent object MUST still be returned
```

**Edge Case EC-MR2: Optional Array Fields**

```typescript
GIVEN: Entity where optional relationship doesn't exist

WHEN: Spec includes that optional field with _array: true

THEN:
  - MUST return empty array []
  - MUST NOT return null
  - MUST NOT return undefined
```

**Edge Case EC-MR3: Reverse Relationships With No Matches**

```typescript
GIVEN: Entity with _reverse relationship specified

WHEN: No facts exist with entity as target (rh_object_uid)

THEN:
  - For scalar: MUST return null
  - For array: MUST return []
  - MUST NOT throw error
```

---

### 3.5 Deep Nesting

**Edge Case EC-DN1: 3-Level Nesting**

```typescript
GIVEN: Entity A → Entity B → Entity C (3 levels deep)

WHEN: Spec nests relationships to third level

THEN:
  - MUST retrieve all three levels in single query
  - MUST resolve relationships correctly at each level
  - MUST maintain fact indexing performance
```

**Edge Case EC-DN2: 4+ Level Nesting (If Supported)**

```typescript
GIVEN: Entity chain deeper than 3 levels

WHEN: Spec nests relationships beyond 3 levels

THEN:
  - If supported: MUST work correctly
  - If not supported: MUST fail with clear error message
  - MUST document depth limit
```

**Edge Case EC-DN3: Circular References**

```typescript
GIVEN: Entity A → Entity B → Entity A (circular)

WHEN: Spec could create infinite loop

THEN:
  - MUST detect circular reference
  - MUST terminate traversal
  - MUST NOT infinite loop
  - Behavior: TBD (return null? return reference?)
```

---

### 3.6 Classification Patterns

**Edge Case EC-CP1: Only Classification (1225)**

```typescript
GIVEN: Entity with classification fact (rel_type 1225)
  AND: No qualification fact (rel_type 1726)

WHEN: Pull with _type constraint

THEN:
  - MUST use 1225 fact for type resolution
  - MUST filter correctly based on classification target
```

**Edge Case EC-CP2: Only Qualification (1726)**

```typescript
GIVEN: Entity with qualification fact (rel_type 1726)
  AND: No classification fact (rel_type 1225)

WHEN: Pull with _type constraint

THEN:
  - MUST use 1726 fact for type resolution
  - MUST filter correctly based on qualification target
```

**Edge Case EC-CP3: Both Classification and Qualification**

```typescript
GIVEN: Entity with BOTH 1225 and 1726 facts

WHEN: Pull with _type constraint

THEN:
  - MUST check BOTH relationship types
  - MUST match if EITHER matches target type
  - Priority: TBD (1225 first? 1726 first? both equal?)
```

**Edge Case EC-CP4: Neither Classification Nor Qualification**

```typescript
GIVEN: Entity with neither 1225 nor 1726 fact

WHEN: Pull with _type constraint

THEN:
  - MUST NOT match (no type to filter on)
  - MUST return null/empty based on cardinality
  - MUST NOT throw error
```

---

## 4. Failure Mode Analysis

### 4.1 Known Regressions

**FM-R1: EVENT_SPEC Regression (Recent)**

**What Broke:**
- Participants, start/end times, and information stopped updating correctly
- Pull worked on `develop-ts`, broken on `debug/pull-mechanism`

**Root Cause:**
```
Index keys included targetTypeUid when it existed:
  Key format: "F:{parentUid}:{relTypeUid}:{targetTypeUid}"

Lookup only included targetTypeUid when _type specified in spec:
  With _type:    "F:{parentUid}:{relTypeUid}:{targetTypeUid}" ✓ matches
  Without _type: "F:{parentUid}:{relTypeUid}" ✗ doesn't match

Result: Specs without _type couldn't find their facts (false negatives)
```

**Why It Happened:**
- Type filtering was added to index keys unconditionally
- Lookup logic only added type when `_type` was in spec
- Index/lookup asymmetry caused key mismatch

**FM-R2: TABLE_SPEC Original Bug**

**What Broke:**
- Couldn't distinguish between pos, width, depth, height (all via 1727)
- All dimensions returned regardless of which was requested

**Root Cause:**
```
No type filtering at all:
  All facts with rel_type 1727 indexed under same key
  No way to distinguish targets by type
```

**Why It Happened:**
- Original implementation didn't consider multiple same-rel_type relationships
- Assumed rel_type was sufficient to identify relationship uniquely

### 4.2 Core Pattern: Index/Lookup Asymmetry

**The Fundamental Issue:**

Both regressions stem from **mismatch between how facts are indexed vs how they're looked up**.

**Correct Pattern:**
```typescript
// Indexing and lookup MUST use same key format
const indexKey = composeRelationKey(parentUid, relTypeUid, targetTypeUid?);
const lookupKey = composeRelationKey(parentUid, relTypeUid, targetTypeUid?);
// Keys MUST match for successful lookup
```

**Incorrect Pattern:**
```typescript
// WRONG: Different key formats
const indexKey = composeRelationKey(parentUid, relTypeUid, targetTypeUid); // always includes type
const lookupKey = composeRelationKey(parentUid, relTypeUid);              // omits type
// Keys DON'T match → false negatives
```

### 4.3 Prevention Strategies

**PS-1: Test-Driven Development**
- Write tests for edge cases BEFORE implementation
- Tests document expected behavior
- Regressions caught immediately

**PS-2: Symmetric Key Generation**
- Use same function for index and lookup keys
- Pass same parameters to both
- Make asymmetry impossible by design

**PS-3: Comprehensive Edge Case Coverage**
- Test with _type constraint
- Test without _type constraint
- Test mixed specs (some nodes with _type, some without)

**PS-4: Roundtrip Testing**
```typescript
// For every spec, verify:
const original = await pull(uid, spec);
const modified = { ...original, field: newValue };
await push(uid, spec, modified);
const result = await pull(uid, spec);
assert.deepEqual(result, modified); // MUST pass
```

---

## 5. Behavior Specification Matrix

| Edge Case | Input Scenario | Expected Output | Test ID |
|-----------|----------------|-----------------|---------|
| **Type Disambiguation** | Entity with multiple 1727 rels, spec with `_type: 550464` | Only 550464 target returned | EC-TD1 |
| | Entity with multiple 1727 rels, spec WITHOUT `_type` | ALL targets returned | EC-TD2 |
| **Backward Compat** | EVENT_SPEC without `_type` constraints | All relationships work | EC-BC1 |
| | Mixed spec (some `_type`, some not) | Both filtered and unfiltered work | EC-BC2 |
| **Arrays** | Relationship exists but no targets | Empty array `[]` | EC-A1 |
| | Relationship has exactly one target | Array with one item `[item]` | EC-A2 |
| | Relationship has 100+ targets | All items returned | EC-A3 |
| **Missing** | Optional scalar relationship missing | `null` | EC-MR1 |
| | Optional array relationship missing | Empty array `[]` | EC-MR2 |
| | Reverse relationship no matches | `null` or `[]` based on cardinality | EC-MR3 |
| **Nesting** | 3-level nested spec | All levels resolved correctly | EC-DN1 |
| | 4+ level nested spec | Works or clear error | EC-DN2 |
| | Circular reference | Detects and terminates | EC-DN3 |
| **Classification** | Only 1225 fact, `_type` filter | Type resolved from 1225 | EC-CP1 |
| | Only 1726 fact, `_type` filter | Type resolved from 1726 | EC-CP2 |
| | Both 1225 and 1726, `_type` filter | Matches if either matches | EC-CP3 |
| | Neither 1225 nor 1726, `_type` filter | No match, returns null/`[]` | EC-CP4 |

---

## 6. Test Suite Implementation Guidance

### 6.1 Test Structure

Each edge case should have:

1. **Setup:** Seed database with test fixtures
2. **Execute:** Run Pull/Push with specific spec
3. **Assert:** Verify expected behavior
4. **Teardown:** Clean up test data

### 6.2 Test Data Fixtures

Use predictable UID ranges for test data:
- Test entities: 9000000 - 9999999
- Avoid collision with real data

Example fixture:
```typescript
const TEST_TABLE = {
  uid: 9000100,
  pos: { uid: 9000110, type: 5718 },
  width: { uid: 9000120, type: 550464, value: 120 },
  depth: { uid: 9000130, type: 550095, value: 80 },
  height: { uid: 9000140, type: 550126, value: 75 }
};
```

### 6.3 Test Priority

**High Priority (Must Test):**
1. EC-TD1, EC-TD2 (Type disambiguation)
2. EC-BC1, EC-BC2 (Backward compatibility)
3. EC-A1, EC-A2 (Arrays)
4. EC-MR1, EC-MR2 (Missing relationships)
5. EC-CP1-CP4 (Classification patterns)

**Medium Priority:**
6. EC-A3 (Large arrays)
7. EC-DN1 (3-level nesting)
8. EC-MR3 (Reverse relationships)

**Lower Priority:**
9. EC-DN2, EC-DN3 (Deep/circular nesting)

---

## 7. Success Criteria

The Pull/Push mechanism meets requirements when:

- ✅ All edge cases in Section 3 pass tests
- ✅ No regressions in existing functionality
- ✅ Round-trip integrity guaranteed (FR-RT1)
- ✅ Key consistency maintained (FR-RT2)
- ✅ No false positives or false negatives (FR-RT3)
- ✅ Type disambiguation works (EC-TD1)
- ✅ Backward compatibility preserved (EC-BC1, EC-BC2)
- ✅ Graceful handling of edge cases (arrays, missing, nesting)

---

## Appendix: References

- **Parent Issue:** [#412 - Pull/Push comprehensive test suite](https://github.com/corpus-relica/systema-relica/issues/412)
- **Architecture:** [Pull Operation](pull-operation.md), [Push Operation](push-operation.md)
- **Invariants:** [System Invariants](invariants.md)
- **Examples:** [Worked Examples](examples.md)

---

**Document Status:** Complete
**Next Steps:** Use this document to write test suite for issue #412
