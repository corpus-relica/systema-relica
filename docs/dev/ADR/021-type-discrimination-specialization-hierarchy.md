# ADR-021: Type Discrimination via Specialization Hierarchy in Pull

**Date**: 2025-11-06
**Status**: Accepted
**Context**: Pull mechanism type filtering used flat matching — querying for "person" would not match entities classified as "man" or "woman"
**Decision**: Type constraints in Pull specs resolve against the full Gellish specialization hierarchy, not just direct classification

## Context

The Pull mechanism (ADR-014) materializes domain objects from the knowledge graph using a specification (PullSpec). Specs can include `_type` constraints that filter which entities are returned for a given relationship. For example, a spec for an "occurrence" might request `participants` constrained to `_type: "person"`.

The initial implementation used **flat type matching**: an entity had to be directly classified as the exact requested type UID. This violated a fundamental Gellish principle — the specialization hierarchy. In Gellish, "man" specializes "person," and "woman" specializes "person." A query for "persons" should return men, women, and any other subtypes.

Without hierarchy-aware type discrimination:
- Querying for "physical objects" wouldn't return "pumps" or "tables"
- Querying for "persons" wouldn't return "men" or "women"
- Every query had to specify leaf-level types explicitly, defeating the purpose of a taxonomy

This wasn't a bug to fix — it was a design decision about how deeply the platform commits to Gellish semantic fidelity.

## Decision

Type discrimination in Pull resolves against the full specialization hierarchy using the existing `CacheService.lineageOf()` mechanism:

1. When a `_type` constraint is encountered during Pull, retrieve the entity's classification fact
2. If the entity's direct type matches the constraint, include it (fast path)
3. If not, retrieve the entity type's full **lineage** (ancestor chain via specialization relation 1146)
4. If the requested type appears anywhere in the lineage, the entity is a subtype — include it
5. If the requested type is not in the lineage, exclude the entity

This means the platform commits to **Gellish-correct type semantics** as a core guarantee of the Pull API, not as an optional feature.

## Consequences

### Positive

1. **Semantic fidelity**: The platform honors Gellish specialization — the fundamental organizing principle of the ontology
2. **Query simplicity**: Consumers specify the level of abstraction they want; the platform handles the taxonomy traversal
3. **Taxonomy agnosticism**: New subtypes added to the knowledge graph are automatically included in ancestor-type queries without client changes
4. **Foundation for SDK**: Higher-level APIs (SDK, NOUS) can rely on type-correct results without reimplementing hierarchy logic

### Negative

1. **CacheService dependency**: Pull now requires `CacheService` with pre-loaded lineage data. Cache misses or stale lineage could produce incorrect results.
2. **Performance overhead**: Each type check potentially requires a lineage lookup. Mitigated by in-memory cache, but adds latency for uncached types.
3. **Implicit behavior**: A query for "physical object" returning 10,000 subtypes might surprise users who expected a narrow result set. The breadth of results depends on the taxonomy depth.

## Technical Analysis

### Type Resolution Algorithm

```
hasClassification(entityUid, requestedTypeUid):
  │
  ├─ Get entity's classification fact (rel_type_uid = 1225)
  │   → classifiedAsUid
  │
  ├─ Direct match?
  │   classifiedAsUid === requestedTypeUid → INCLUDE (fast path)
  │
  ├─ Lineage lookup
  │   CacheService.lineageOf(classifiedAsUid) → [parent, grandparent, ...]
  │
  └─ requestedTypeUid in lineage? → INCLUDE : EXCLUDE
```

### Example: Querying for "person" Participants

```
Knowledge Graph:
  "man"    ──specializes──→ "person"
  "woman"  ──specializes──→ "person"
  "person" ──specializes──→ "physical object"

Pull Spec: { participants: { _type: personUid, _fields: [...] } }

Entity "John" classified as "man":
  1. Direct match: "man" ≠ "person" → no
  2. Lineage of "man": ["person", "physical object", ...]
  3. "person" in lineage → INCLUDE ✓

Entity "Table-5" classified as "table":
  1. Direct match: "table" ≠ "person" → no
  2. Lineage of "table": ["furniture", "physical object", ...]
  3. "person" not in lineage → EXCLUDE ✗
```

### Integration with CacheService

The `CacheService` maintains in-memory lineage data loaded from the specialization hierarchy in the knowledge graph. The `lineageOf(uid)` method returns the full ancestor chain, walking the `1146` (specialization) relation upward. This data is populated during Prism's startup initialization and cached for the lifetime of the service.

## Alternatives Considered

### Option 1: Flat Type Matching Only
- **Pros**: Simple, fast, predictable
- **Cons**: Violates Gellish semantics, forces clients to enumerate all subtypes explicitly
- **Why rejected**: Defeats the purpose of having a taxonomy. If the platform doesn't honor specialization, what value does the ontology provide?

### Option 2: Query-Time Recursive CTE (Like GEL)
- **Pros**: Always fresh (no cache), consistent with GEL approach (ADR-019)
- **Cons**: Recursive CTE per type check during Pull would multiply query count significantly. Pull already issues multiple queries per entity; adding recursive type checks to each would be prohibitive.
- **Why rejected**: Performance. The CacheService lineage approach is O(1) lookup after initial load, vs. O(depth) database queries per entity per type check.

### Option 3: Client-Side Type Filtering
- **Pros**: Zero server complexity, clients filter results themselves
- **Cons**: Over-fetching (Pull returns everything, client discards), pushes ontology knowledge to clients, every client must re-implement hierarchy traversal
- **Why rejected**: Violates service ownership — Archivist owns the knowledge graph semantics, not the client.

## Lessons Learned

1. **Ontology fidelity is not optional**: Cutting corners on specialization hierarchy created a system that looked like a semantic platform but didn't behave like one. The taxonomy is either respected everywhere or it's decoration.
2. **Cache-first for hot-path lookups**: Lineage data is read-heavy and rarely changes. In-memory cache is the right strategy — recursive queries are for cold paths (GEL, exploratory queries).

## Future Considerations

1. **Cache invalidation**: When specialization facts are added or modified, the CacheService lineage must be refreshed. Currently requires service restart — consider event-driven cache invalidation.
2. **Inverse discrimination**: "Find all types that specialize X" (downward cone) vs. current "is X an ancestor of this type?" (upward lineage). The GEL compiler already handles downward cones; Pull may need it too.
3. **Multiple classification**: An entity classified under multiple types should satisfy any of them. Current implementation checks the primary classification fact only.

## References

- [PR #429: Type discrimination with specialization hierarchy in Pull](https://github.com/corpus-relica/systema-relica/pull/429)
- [Issue #415: Test fixtures and type discrimination](https://github.com/corpus-relica/systema-relica/issues/415)
- ADR-014: Pull/Push Archivist Layer
- ADR-018: Declarative Scaffold (uses the same type system)

## Decision

Type constraints in Pull specs resolve against the full Gellish specialization hierarchy. This is a platform commitment: any API that filters by type will respect subtype relationships. The CacheService lineage mechanism provides O(1) type checking for the Pull hot path, while the GEL compiler (ADR-019) handles hierarchy expansion for ad-hoc queries via recursive CTEs.
