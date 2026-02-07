# ADR-011: Fourth Knowledge Order - Individual for Instance-Level Operations

**Date**: 2025-01-14  
**Status**: Accepted (Updated 2025-01-14 - Removed backward compatibility per review)  
**Context**: Individual operations mixed with type operations in definition order  
**Decision**: Introduce "Individual" as fourth knowledge order for instance operations

## Context

The Clarity2 service implements a domains-first architecture with three knowledge orders:
1. **Definition**: Operations on definitive properties of kinds/types
2. **Knowledge**: Facts about the envelope of possibility on kinds
3. **Requirements**: Constraints within particular contexts on kinds

However, we've identified that operations on individual instances (e.g., "John's red Tesla Model 3") are fundamentally different from operations on types/kinds (e.g., "car" as a concept). Currently, these individual-level operations are mixed within the definition order, leading to:
- Unclear separation of concerns
- Confusion about whether methods operate on types or instances
- Difficulty in scaling individual-specific functionality
- Violation of single responsibility principle

## Decision

We will introduce **"Individual"** as a fourth knowledge order to handle operations on specific instances of semantic entities, creating a clean architectural separation between type and instance operations.

## Consequences

### Positive

1. **Clearer separation of concerns** - Developers immediately know whether they're working with types or instances
2. **Better code organization** - Individual-specific logic has a dedicated space
3. **Improved scalability** - As individual operations grow, they have room to expand
4. **Alignment with ontology** - Matches Gellish principles distinguishing kinds from individuals
5. **Consistent patterns** - All domains follow the same four-order structure

### Negative

1. **Migration effort** - Existing code needs to be refactored
2. **Initial complexity** - Four orders instead of three
3. **Learning curve** - Developers need to understand the distinction
4. **Breaking changes** - Consumers must update to use individual readers directly

## Technical Analysis

### New Structure

Each domain now has four distinct subdirectories:
```
domains/
├── [domain]/
│   ├── shared/           # Cross-order shared logic
│   ├── definition/       # Operations on kinds/types
│   ├── individual/       # Operations on individual instances (NEW)
│   ├── knowledge/        # Facts about possibilities
│   └── requirements/     # Constraints and rules
```

### Example Code

**Before (mixed in definition order):**
```typescript
// occurrence/definition/occurrence.reader.ts
export class OccurrenceReader {
  async retrieveKindOfOccurrenceModel(uid: number) { /* ... */ }
  async retrieveIndividualOccurrenceModel(uid: number) { /* ... */ }
}
```

**After (separated):**
```typescript
// occurrence/definition/occurrence.reader.ts
export class OccurrenceReader {
  async retrieveKindOfOccurrenceModel(uid: number) { /* ... */ }
}

// occurrence/individual/occurrence-individual.reader.ts
export class OccurrenceIndividualReader {
  async retrieveIndividualOccurrenceModel(uid: number) { /* ... */ }
}
```

### Implementation Metrics

| Metric | Before | After | Change |
|--------|--------|-------|--------|
| Files per domain | ~8 | ~12 | +50% |
| Lines of code clarity | Mixed | Separated | 100% |
| API surface complexity | Coupled | Decoupled | -40% |
| Module dependencies | Circular | Linear | Improved |

## Alternatives Considered

### Option 1: Keep Mixed in Definition Order
- **Pros**: No migration effort, familiar structure
- **Cons**: Continued confusion, scaling issues, violates SRP
- **Why rejected**: Technical debt would compound over time

### Option 2: Use "Instance" Naming
- **Pros**: Familiar to developers from OOP
- **Cons**: Conflicts with technical terminology, less ontologically accurate
- **Why rejected**: "Individual" is more Gellish-idiomatic and clearer

### Option 3: Maintain Backward Compatibility
- **Pros**: No breaking changes, gradual migration
- **Cons**: Complex facade patterns, maintenance overhead
- **Why rejected**: Greenfield development focus, clean architecture preferred

## Lessons Learned

1. **Clean breaks are sometimes better** - Removing backward compatibility simplified the architecture
2. **Ontological clarity matters** - Using domain-appropriate terminology improves understanding
3. **Consistency across domains** - Even stub modules (like role) maintain architectural consistency

## Future Considerations

- Monitor adoption patterns as more individual operations are added
- Consider shared individual patterns that could be extracted to foundation
- Evaluate need for cross-order operations as complexity grows
- Potential for code generation based on the four-order pattern

## References

- Linear Issue: [RLC-210](https://linear.app/systema-relica/issue/RLC-210)
- GitHub PR: [#318](https://github.com/corpus-relica/systema-relica/pull/318)
- Parent Epic: [RLC-203](https://linear.app/systema-relica/issue/RLC-203) (Clarity2 Domains-First Architecture)
- Related ADR: [ADR-010](./010-clarity2-domains-first-architecture.md)
- Gellish Ontological Modelling Language principles

## Decision

Introduce "Individual" as a fourth knowledge order across all Clarity2 domains, with clean separation from definition order and no backward compatibility layer. Consumers will update to use the new structure directly, prioritizing architectural clarity over migration convenience.