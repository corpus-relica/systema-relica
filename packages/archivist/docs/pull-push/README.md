# Pull/Push Mechanism Architecture

**Version:** 1.0
**Last Updated:** 2025-11-04
**Target Audience:** Experienced team members working with Archivist's bidirectional semantic transformation system

---

## Quick Navigation

This documentation is split into focused sections for easier navigation:

### Core Concepts
- **[Overview](overview.md)** - Purpose, mental model, key abstractions, core concepts

### Operations
- **[Pull Operation](pull-operation.md)** - Pull flow diagram, components, and design decisions
- **[Push Operation](push-operation.md)** - Push flow diagram, components, and design decisions

### Practical Guides
- **[Requirements & Edge Cases](requirements.md)** - Comprehensive edge case catalog and test specifications
- **[Worked Examples](examples.md)** - Step-by-step examples of Pull and Push operations
- **[Invariants](invariants.md)** - Critical system invariants and constraints
- **[Known Limitations](limitations.md)** - Current limitations and workarounds

---

## What is Pull/Push?

Pull/Push is Archivist's **bidirectional semantic transformation system** that bridges the gap between Relica's graph-based fact storage and application-layer object representations:

- **Pull**: Transforms fact graph data into structured objects using declarative specifications
- **Push**: Transforms structured objects back into fact drafts for persistence

### Key Innovation

The same `PullSpec` drives both directions, ensuring round-trip integrity:

```typescript
const spec = {
  name: { _field: 'lh_object_name' },
  manufacturer: {
    _via: 5152,  //being manufacturer of a physical object
    name: { _field: 'rh_object_name' }
  }
};

// Same spec works both ways:
const obj = await pull(rootUid, spec);           // graph → object
const { facts } = await scaffold(spec, obj);     // object → graph
```

---

## Document Structure

### [Overview](overview.md)
High-level architecture, mental models, and core concepts. **Start here** to understand the system's purpose and design philosophy.

### [Pull Operation](pull-operation.md)
Deep dive into the Pull mechanism: how specs are parsed, queries are built, facts are indexed, and results are resolved. Includes full sequence diagram and component documentation.

### [Push Operation](push-operation.md)
Deep dive into the Push mechanism: scaffolding with placeholder UIDs, fact UID resolution, preparation for persistence, and database operations. Includes full sequence diagram and component documentation.

### [Worked Examples](examples.md)
Three complete examples showing Pull and Push in action:
1. Simple Pull - Single entity with fields
2. Complex Pull - Nested entities, arrays, reverse traversal
3. Push with Placeholders - Complete lifecycle from object to persistence

### [Invariants](invariants.md)
Critical constraints that must hold for system correctness. Includes what each invariant is, why it matters, how it's enforced, and what breaks if violated.

### [Known Limitations](limitations.md)
Current system limitations with workarounds and future enhancement plans.

---

## Quick Reference

**Placeholder UIDs:** 1-99 (temporary), 100+ (real/existing)
**Relation Key Format:** `"F:parentUid:relTypeUid"` or `"R:parentUid:relTypeUid"`
**isNew Flag:** Captured before UID resolution to route CREATE vs UPDATE
**Single Query:** Recursive PostgreSQL CTE fetches entire subgraph

---

**For architectural context, see:** [ADR-014: Bidirectional Semantic Transformation](../../../../docs/dev/ADR/014-pull-push-archivist-layer.md)
