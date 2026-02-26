# ADR-018: Declarative Scaffold with Automatic UPDATE/CREATE Detection

**Date**: 2025-10-06
**Status**: Accepted
**Context**: Clients of the Pull/Push API were forced to preserve opaque `_factUid` metadata through edit cycles to avoid duplicate fact creation
**Decision**: The scaffold system auto-detects UPDATE vs CREATE by querying for existing semantic triplets, making the API declarative

## Context

The Pull/Push pipeline (ADR-014) establishes a bidirectional transformation between the knowledge graph and domain objects. The original implementation required clients to preserve `_factUid` on every fact in the payload when pushing changes back. This metadata is an internal Archivist concern — it means nothing to the domain — but losing it caused the system to create duplicate facts instead of updating existing ones.

This created several problems:

1. **Leaky abstraction**: Clients needed to understand Archivist internals (`_factUid` semantics, placeholder ranges 1-99 vs. 100+) to avoid data corruption
2. **Fragile round-trips**: Any transformation that stripped metadata (JSON serialization, UI form binding, LLM modification) broke the update path
3. **Impedance mismatch**: The API appeared declarative ("here's the desired state") but was secretly imperative ("here are the specific facts to mutate")
4. **AI agent incompatibility**: LLMs modifying semantic models couldn't be expected to preserve internal metadata

We needed the scaffold system to answer the question "does this fact already exist?" from the data itself, not from client-provided bookkeeping.

## Decision

Implement a three-strategy lookup system in `resolveFactUid()` that automatically determines whether each fact in a scaffold payload represents an UPDATE or a CREATE, by querying the knowledge graph for existing semantic triplets. The API becomes truly declarative: clients describe the desired state, and the system figures out what to persist.

### The Three Strategies (Priority Order)

1. **Explicit `_factUid`** — If provided, use it directly. Preserves backward compatibility and allows explicit control when needed.

2. **Path-based cache** — If the same logical path was already resolved within this scaffold operation, reuse the result. Prevents duplicate database lookups within a single push.

3. **Semantic triplet lookup** — Query the database using the fact's semantic content:
   - **Field-based**: `(lh_object_uid, rel_type_uid, field_name, field_value)` — for scalar properties with `_field` directives (name, definition, etc.)
   - **Triplet-based**: `(lh_object_uid, rel_type_uid, rh_object_uid)` — for entity relationships where all three UIDs are known
   - **Relationship-only**: `(lh_object_uid, rel_type_uid)` — for singular (non-array) relationships where only one fact can exist

If no existing fact is found by any strategy, allocate a new placeholder UID (1-99 range) and mark it as CREATE.

## Consequences

### Positive

1. **Declarative API**: Clients describe desired state without managing internal metadata. "Set the name to X" works whether the name fact exists or not.
2. **Stateless round-trips**: Pull → modify → Push works without preserving any Archivist metadata through the modification step.
3. **AI/LLM compatibility**: Language models can modify pulled objects and push them back without understanding fact identity.
4. **Backward compatible**: Explicit `_factUid` still works — existing clients don't break.
5. **No duplicate facts**: The system never creates a second fact for the same semantic triplet.
6. **Ontology-agnostic**: The lookup strategies work for any domain model, not just specific entity types.

### Negative

1. **Database queries during scaffold**: Each unresolved fact requires a database lookup. Mitigated by path-based caching (avoids redundant lookups within a single operation) and indexed queries on primary/foreign keys.
2. **Ambiguity in array relationships**: For array relationships (e.g., multiple participants), the system can only detect existing facts, not determine which to remove. Array deletions remain additive-only — explicit delete operations required.
3. **UID range convention**: The 1-99 placeholder range is a system-wide convention that must be respected by all consumers of the scaffold API.

## Technical Analysis

### Strategy Selection Flow

```
resolveFactUid(params)
  │
  ├─ _factUid provided?
  │   YES → return it (1-99 = CREATE, 100+ = UPDATE)
  │
  ├─ Path in factRefs cache?
  │   YES → return cached result
  │
  ├─ Have (lh ≥ 100, rel ≥ 100, field_name, field_value)?
  │   YES → findFactByTripletAndField() → found? UPDATE : fall through
  │
  ├─ Have (lh ≥ 100, rel ≥ 100, rh ≥ 100)?
  │   YES → findFactByTriplet() → found? UPDATE : fall through
  │
  └─ No match → allocate placeholder → CREATE
```

### Client Experience

```typescript
// Pull an entity (includes _factUid metadata internally)
const occurrence = await pull(occurrenceUid, spec);

// Modify values — NO need to preserve _factUid
occurrence.start_point.value = "1759694460000";
occurrence.name = "Updated Meeting";

// Push — system auto-detects UPDATE vs CREATE
const result = await scaffold(spec, occurrence);
await persist(result.facts);
// Existing facts updated, no duplicates created
```

### Database Queries

All lookup queries use indexed columns (`fact_uid`, `lh_object_uid`, `rel_type_uid`, `rh_object_uid`) and are parameterized to prevent injection. The field-based lookup uses a whitelist of 20+ allowed field names.

| Query Method | Indexed Columns Used | Use Case |
|-------------|---------------------|----------|
| `findFactByTriplet` | lh, rel, rh | Entity relationships |
| `findFactByTripletAndField` | lh, rel + field match | Scalar properties |
| `findClassificationFact` | lh + rel=1225 | Root entity type |
| `findFactByRelationship` | lh, rel | Singular relationships |

## Alternatives Considered

### Option 1: Require Clients to Preserve `_factUid`
- **Pros**: No database lookups during scaffold, simpler implementation
- **Cons**: Leaky abstraction, breaks on any transformation that strips metadata, incompatible with AI agents
- **Why rejected**: Pushes Archivist internals onto every consumer — exactly the wrong direction for a platform API

### Option 2: Version Tokens (ETags)
- **Pros**: Standard HTTP pattern, explicit concurrency control
- **Cons**: Still requires clients to manage opaque tokens, adds HTTP header complexity to WebSocket flows
- **Why rejected**: Solves concurrency (which we don't need yet) but not the declarative API problem

### Option 3: Full Diff-Based Reconciliation
- **Pros**: Pull the entire current state, diff against desired state, apply minimal changes
- **Cons**: Requires an extra pull before every scaffold (doubling latency), complex diff logic for graph structures
- **Why rejected**: Performance cost of pre-fetch is unnecessary when triplet lookups can answer the question per-fact

## Lessons Learned

1. **Ontology IS the API**: The semantic triplet (subject-predicate-object) is sufficient to identify a fact — no surrogate key needed at the client layer
2. **Placeholder UIDs as type markers**: The 1-99 convention for "new" vs. 100+ for "existing" is simple but effective — avoids boolean flags and works across the entire pipeline
3. **Cache within operations, query across operations**: Path-based caching within a single scaffold prevents redundant lookups; database queries handle cross-session identity

## Future Considerations

1. **Array deletion semantics**: Add a `_fullSet: true` hint to support replacement semantics for array relationships (replace all items instead of additive-only)
2. **Concurrent modification**: If two clients modify the same entity simultaneously, last-write-wins currently. May need optimistic locking (fact version counters) post-V1.0.
3. **Temporal versioning**: The triplet lookup pattern is a natural foundation for fact versioning — future "as-of" queries could extend the lookup to consider temporal validity

## References

- [PR #409: Automatic UPDATE/CREATE detection via semantic triplet lookup](https://github.com/corpus-relica/systema-relica/pull/409)
- [PR #405: Complete Pull/Push API with scaffold and persist](https://github.com/corpus-relica/systema-relica/pull/405)
- [PR #404: Implement Pull/Push API](https://github.com/corpus-relica/systema-relica/pull/404)
- ADR-014: Pull/Push Archivist Layer

## Decision

The scaffold system uses semantic triplet queries to automatically determine UPDATE vs CREATE for each fact in a payload, making the Pull/Push API fully declarative. Clients describe the desired state of the knowledge graph; Archivist determines what changes to make. Explicit `_factUid` remains supported for backward compatibility but is no longer required.
