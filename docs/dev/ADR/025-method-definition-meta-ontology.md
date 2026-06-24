# ADR-025: Method Definition Meta-Ontology

**Date**: 2026-05-22  
**Status**: Accepted  
**Context**: Epic #777 requires an ontological foundation for storing method definitions in the knowledge graph  
**Decision**: Model method definitions as aspect-lineage kinds, wired via 2069 (instance) / 1727 (static), with DSL body on the 1225 classification fact

## Context

Relica's method runtime stores 75+ method definitions as TypeScript objects in memory (`MethodDefinition` interface, `method-bootstrapper.service.ts`). Epic #777 aims to move these into the knowledge graph as first-class entities — queryable via GEL, self-describing, and authorable by domain users.

This required answering several foundational questions:
- What kind name? Generic ("computational method definition") vs platform-specific?
- Which quintessential type branch in the Gellish hierarchy?
- How to wire methods to the kinds they operate on?
- Where to store the DSL body — on the wiring fact or the classification fact?

## Decision

1. **Kind name**: "Relica method definition" — platform-specific, not generic
2. **Category chain**: method (911621) → procedure → information → aspect (790229)
3. **Wiring**: 2069 for instance methods, 1727 for static methods
4. **Fact layout**: DSL body on the 1225 classification fact, not the wiring fact

## Consequences

### Positive

1. Method definitions become queryable entities in the knowledge graph via GEL
2. Domain authors can eventually create new methods by authoring graph entities
3. Multi-kind method sharing works without body duplication (single 1225 fact, multiple 2069 wiring facts)
4. The 2069/1727 distinction enables future static method support without changing existing patterns

### Negative

1. MethodRegistry (issue A4) must be refactored to query the graph instead of loading from TypeScript
2. `full_definition` JSON schema becomes a wire contract — changes require coordination across SDK/MCP consumers
3. Runtime performance depends on graph query speed for method lookup (mitigated by caching)

## Technical Analysis

### Kind Entity

```
"Relica method definition" (UID: 1000000767)
  → 1146 → method (911621)
    → 1146 → procedure (910002)
      → 1146 → information (970002)
        → 1146 → aspect (790229)
```

Resolves to `QuintessentialType.ASPECT` via `TypeDetectorService.detect()`.

### 1225 Fact Layout (Method Instance)

| Field | Content |
|-------|---------|
| `lh_object_uid` | System-assigned UID for this method instance |
| `lh_object_name` | Method name (e.g. "enterState") |
| `rel_type_uid` | 1225 (classification) |
| `rh_object_uid` | 1000000767 (Relica method definition kind) |
| `partial_definition` | Human-readable description |
| `full_definition` | JSON: `{ "params": ParamDef[], "returns": MethodReturnEntry[], "dsl": "..." }` |

### 2069 Wiring Pattern

```
kind_uid > 2069 > method_entity_uid
```

| Use case | Relation | Semantics |
|----------|----------|-----------|
| Instance method | 2069 ("can have as aspect a") | Type-level: instances of this kind can possess this method |
| Static method | 1727 ("has as aspect") | Direct: the kind itself has this method |

### Example Code

```typescript
// Constants from method-definition.constants.ts
export const RELICA_METHOD_DEFINITION_KIND_UID = 1000000767;
export const INSTANCE_METHOD_WIRING_REL_UID = 2069;
export const STATIC_METHOD_WIRING_REL_UID = 1727;
```

## Alternatives Considered

### Option 1: "computational method definition" as kind name
- **Pros**: More ontologically generic, language-neutral
- **Cons**: Vague — could describe Python functions, stored procedures, lambdas
- **Why rejected**: These definitions are specific to the Relica DSL, interpreter, and JSON schema. A broader parent kind can be added later via 1146.

### Option 2: Use 1727 for all method wiring
- **Pros**: Simpler — single relation type
- **Cons**: 1727 means direct possession, semantically incorrect for instance methods
- **Why rejected**: 2069 ("conceptual possession of an aspect by an individual thing") correctly expresses that instances *can have* the method, not that the kind itself does.

### Option 3: Store DSL body on the 2069 wiring fact
- **Pros**: Method data co-located with the kind binding
- **Cons**: Multi-kind registration duplicates the entire DSL body on each wiring fact
- **Why rejected**: Body duplication is wasteful and creates consistency risk. Single 1225 fact is the canonical source.

## Future Considerations

- When the first "static method" use case arrives, 1727 wiring can be used without changing the existing pattern
- `MethodDefinition.returns` metadata (added in #775) mirrors the `full_definition` schema but is not runtime-validated — drift is possible
- The `full_definition` JSON schema is stringly-typed; future work could express the DSL body in graph-native terms

## References

- [#779 — A1: Define "Relica method definition" meta-ontology](https://github.com/corpus-relica/systema-relica/issues/779)
- [#777 — Epic: Graph-native method definitions](https://github.com/corpus-relica/systema-relica/issues/777)
- [ADR-021 — Type discrimination / specialization hierarchy](docs/dev/ADR/021-type-discrimination-specialization-hierarchy.md)
- `packages/archivist/src/method-runtime/method-definition.constants.ts` — UID constants
- `packages/archivist/src/method-runtime/method-runtime.types.ts` — `MethodDefinition` interface
