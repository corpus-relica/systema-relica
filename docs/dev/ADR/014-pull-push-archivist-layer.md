# ADR-014: Bidirectional Semantic Transformation via Pull/Push APIs

**Date**: 2025-09-18 (Updated: 2025-09-22)
**Status**: Implemented
**Context**: Need for bidirectional transformation between knowledge graph facts and domain objects
**Decision**: Implement symmetric Pull/Push APIs enabling complete semantic round-tripping with automatic ontological classification

## Context

Following the Neo4j → PostgreSQL migration (ADR-013), we faced a critical challenge: applications needed to work with domain objects, not raw facts, but also needed to preserve semantic integrity when modifying data.

### The Problem
- Applications (client applications, domain services) think in objects, not facts
- Traditional ORMs lose semantic relationships and meaning
- Manual fact management is error-prone and breaks domain abstraction
- Need for true bidirectional transformation, not just read/write

### Constraints
- Must work within PostgreSQL (no external graph engine)
- Preserve full semantic traceability for updates
- Support both new entity creation and existing entity modification
- Maintain ontological integrity automatically

## Decision

Build a **Semantic ORM** at the Archivist layer that treats the knowledge graph as a first-class, mutable data structure while preserving all semantic richness.

### Architecture Overview

```
Domain Objects ←→ Pull/Push APIs ←→ Knowledge Graph Facts
     (Clean)        (Transform)         (Semantic)
```

### Key Innovations

1. **Symmetric Specifications**: Same spec drives both Pull and Push operations
2. **UID Range Semantics**: 1-99 for new entities, 100+ for existing (placeholder pattern)
3. **Automatic Classification**: `_type` field generates ontological facts automatically
4. **Fact-Level Traceability**: Every value traces to its source fact via `_factUid`
5. **Entity Name Resolution**: Enriches classification facts with database lookups

## Implementation Details

### Pull API
Materializes nested domain objects from the knowledge graph in a single query:

```typescript
const spec: PullSpec = {
  name: { _field: 'lh_object_name' },
  period: {
    _via: 4872,  // "occurs during" relation
    name: { _field: 'rh_object_name' },
    start_point: {
      _via: 1384,
      value: { _via: 5025, _field: 'rh_object_name' }
    }
  }
};

const result = await pullService.pull(rootUid, spec);
// Returns shaped object with _uid and _factUid annotations
```

### Push API
Transforms modified objects back into facts with intelligent diff detection:

```typescript
// Scaffold: Analyze changes and generate fact drafts
const { object, facts } = await pushService.scaffold(spec, modifiedObject);

// Persist: Apply changes to database
const { created, updated, failed } = await pushService.persist(facts);
```

### Semantic Classification System
New entities automatically receive classification facts based on `_type`:

```typescript
const spec = {
  _type: [1225, 520116],  // [relation: "is classified as", type: "Meeting"]
  name: { _field: 'lh_object_name' }
};
// Automatically generates: "X is classified as Meeting" fact
```

### UID Management Strategy

| UID Range | Meaning | Behavior |
|-----------|---------|----------|
| 1-99 | Placeholder for new | Reserved, replaced with real UIDs |
| 100-999 | User-provided new | Reserved to prevent collisions |
| 1000+ | Existing entities | Preserved as-is |

## Consequences

### Positive (Achieved)
1. **True Bidirectional Transformation**: Complete round-tripping verified by integration tests
2. **Semantic Preservation**: All meaning maintained through transformations
3. **Developer Experience**: Work with clean objects, get semantic power
4. **Performance**: Single-query materialization (15ms for complex objects)
5. **Ontological Awareness**: Automatic classification maintains graph integrity

### Negative (Accepted Trade-offs)
1. **Complexity**: Spec language has learning curve
2. **Convention Dependence**: Relies on UID range conventions
3. **Async Operations**: Entity name lookups require database queries

## Technical Architecture

### Core Components

```
PullService                    PushService
    ↓                              ↓
parsePullSpec()          scaffold() + persist()
    ↓                              ↓
buildPullQuery()         prepareDraftsForPersist()
    ↓                              ↓
PostgreSQL CTE            FactService.upsertFact()
```

### Critical Decisions During Implementation

1. **UPSERT vs UPDATE**: Chose UPSERT to fail fast on missing facts (data integrity)
2. **isNew Flag Snapshot**: Capture before UID resolution to prevent state loss
3. **Async Scaffold**: Made async to support entity name enrichment
4. **Fact Collapsing**: Merge partial drafts to prevent duplicate facts

## Performance Characteristics

| Operation | Latency | Notes |
|-----------|---------|-------|
| Pull (Meeting, 3 levels) | ~15ms | Single recursive CTE |
| Push scaffold (10 facts) | ~25ms | Includes name lookups |
| Round-trip test | ~40ms | Full cycle verified |
| Database round trips | 1 | Down from 6+ |

## Lessons Learned

1. **Semantic ORMs are Possible**: Can preserve meaning while providing object abstraction
2. **Specs as Contracts**: Shared specs ensure Pull/Push symmetry
3. **Placeholder Patterns Work**: UID ranges elegantly solve the new/existing problem
4. **Type System Integration**: `_type` field provides clean ontological integration
5. **Round-Trip Testing Critical**: Integration tests caught subtle state management bugs

## Future Enhancements

- **GEL Pattern Integration**: Enable flexible non-adjacent traversal (RLC-265)
- **Spec Validation**: Add compile-time spec validation
- **Performance Optimization**: Cache popular specs and results
- **Batch Operations**: Optimize for bulk Push operations
- **Conflict Resolution**: Add strategies for concurrent modifications

## Migration Path

For teams adopting Pull/Push:
1. Define Pull specs for read operations
2. Test with existing data
3. Add `_type` annotations for new entities
4. Implement Push for write operations
5. Verify with round-trip tests

## References

- [Pull API Design Document](supporting-docs/PULL_API_DESIGN.md) - Detailed specification
- [Push API Design Document](supporting-docs/PUSH_API_DESIGN.md) - Implementation patterns
- [Integration Notes](supporting-docs/pull-push-integration-notes.md) - Testing approach
- PR #404: Initial implementation
- Linear RLC-263: Original requirements
- ADR-013: PostgreSQL migration context

## Decision Record

**Original Decision (2025-09-18)**: Implement Pull API for efficient fact materialization.

**Evolved Decision (2025-09-22)**: Implement complete bidirectional semantic transformation system with Pull/Push APIs, automatic classification, and full round-trip integrity. This creates a foundational capability for knowledge-driven applications.

The implementation exceeded original requirements by solving the broader problem of semantic data manipulation while preserving ontological integrity. This positions Systema Relica as a true knowledge management platform rather than just a fact store.