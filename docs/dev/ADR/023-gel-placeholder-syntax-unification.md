# ADR-023: Unify GEL Placeholder Syntax on `?`-Prefix Convention

**Date**: 2026-02-28
**Status**: Accepted
**Context**: Workflow integration exposed that GEL placeholder syntax (`N.?`) was incompatible with template systems that need named variables (`?N.Label`) for context mapping
**Decision**: Replace the `N.?` postfix convention with a `?`-prefix convention supporting three forms: `?` (anonymous), `?N` (numbered), and `?N.Label` (named)

## Context

GEL represents entities as `UID.Name` pairs (e.g., `730044.Physical Object`). For query positions where the entity is unknown, the original syntax used **postfix** notation — `N.?` — a numeric ID followed by `.?`:

```
101 > 1190 > 1.?       # Find parts of Pump 101, call result "entity 1"
1.? > 5935 > 40043     # Is entity 1 classified as a bearing?
```

Three problems converged:

1. **Syntactic ambiguity.** `1.?` is structurally identical to `730044.Physical Object` — number-dot-name. The parser must inspect the name portion to distinguish placeholders from known entities, making the grammar context-dependent rather than context-free.

2. **No support for semantic labels.** The `N.?` syntax carries no information about *what role* the unknown entity plays. In multi-statement queries, variables are referenced only by opaque numeric IDs. Query results return `{ "1": [...] }` rather than meaningful names.

3. **Disconnect with template systems.** Gellish modelling workflows use GNS (Gellish Normal Syntax) patterns that serve dual purpose — they are both search queries *and* context templates. A pattern like `?1.Supertype Concept > 1146.is a specialization of > 730044.Physical Object` uses the label "Supertype Concept" as a variable name that maps to UI form fields, fact generation context, and result binding. The old GEL syntax had no way to express this, forcing an incompatible notation that couldn't be passed to the parser without transformation.

The triggering scenario: during integration of the Reflex workflow engine into Clarity2, step definitions define `match` patterns sent to the GEL parser for knowledge graph search, and `create` patterns whose `?N.Label` variables bind to a context map for fact generation. The labels are the shared key between query results and the workflow context. Requiring a translation layer between the template format and parser format violated the design principle that GEL should be the single notation for expressing facts and queries.

## Decision

Unify all GEL placeholder syntax on a **`?`-prefix convention**. The `?` character becomes the single, unambiguous signal that an entity position is a variable.

### New Syntax

| Form | Meaning | Cross-referenceable |
|------|---------|---------------------|
| `?` | Anonymous placeholder (independent wildcard) | No — auto-assigned ID >= 100 |
| `?N` | Numbered placeholder (N = 1-99) | Yes, by number |
| `?N.Label` | Named placeholder (numbered + semantic label) | Yes, by number; label carried in results |

### Removed Syntax

| Old Form | Replacement | Notes |
|----------|-------------|-------|
| `1.?` | `?1` | Postfix → prefix |
| `?LH > REL > RH` (leading `?` on full fact) | Removed | Existence determined by whether query returns results |

### Grammar Changes (Ohm.js)

```
# Before
PlaceholderEntity = SimplePlaceholder | NumberedPlaceholder
SimplePlaceholder = "?" ("." (identifier | stringLiteral))? Role?
NumberedPlaceholder = number "." "?" ("." (identifier | stringLiteral))? Role?

# After
PlaceholderEntity = NamedPlaceholder | NumberedPlaceholder | AnonymousPlaceholder
NamedPlaceholder = "?" number "." (identifier | stringLiteral) Role?
NumberedPlaceholder = "?" number Role?
AnonymousPlaceholder = "?" Role?
```

The `?` prefix is now the first character the parser encounters, making placeholder detection a single-character lookahead — context-free.

## Consequences

### Positive

1. **Unambiguous, context-free grammar.** `?` prefix on the UID position is deterministic. No inspection of the name portion required to classify an entity. Known entities always start with a digit; placeholders always start with `?`.
2. **Named variables in queries.** `?1.Supertype Concept > 1146 > 730044.Physical Object` is simultaneously valid GEL and a self-documenting template. Query results can return `{ name: "Supertype Concept", possibleValues: [...] }`.
3. **Template-query convergence.** Workflow GNS patterns pass directly to the GEL parser without transformation. The same string serves as query, display template, and context mapping key.
4. **Consistent with convention.** The `?`-as-variable convention aligns with Prolog, SPARQL, and other query/logic languages where `?` signals a variable position.

### Negative

1. **Breaking change.** All existing `N.?` queries fail to parse after this change. Every GEL example, test, documentation reference, and UI template needed updating.
2. **Codebase-wide ripple.** 9 files across 5 packages changed — parser, SQL converter tests, query editor, fact-search-ui, Portal DTOs, and the GEL spec document.
3. **Downstream compiler impact.** ADR-019's GEL-to-SQL compiler references placeholder syntax in comments and test expectations. While no logic changed (the compiler operates on parsed AST nodes, not raw syntax), the comments and examples throughout needed updating for correctness.

## Technical Analysis

### Parser Interpreter Changes

The Ohm.js semantic actions map the three placeholder forms to a uniform AST node:

```typescript
// Named: ?1.Supertype Concept
NamedPlaceholder(_qmark, num, _dot, name, _optRole) {
  return {
    type: 'placeholder',
    number: parseInt(num.sourceString, 10),
    name: name.interpret().trim(),
  };
},

// Numbered: ?1
NumberedPlaceholder(_qmark, num, _optRole) {
  return {
    type: 'placeholder',
    number: parseInt(num.sourceString, 10),
    name: null,
  };
},

// Anonymous: ?
AnonymousPlaceholder(_qmark, _optRole) {
  return {
    type: 'placeholder',
    number: null,
    uniqueId: placeholderContext.nextId() + 100,  // Outside user range 1-99
    name: null,
  };
},
```

### ID Assignment Strategy

| Form | UID Source | Range |
|------|-----------|-------|
| `?N` / `?N.Label` | User-provided `N` | 1-99 |
| `?` | Auto-assigned counter | >= 100 |

The range separation guarantees no collision between user-defined and auto-assigned placeholder IDs.

### Downstream Pipeline Impact

```
GEL Input  →  Ohm.js Parser  →  AST { type: 'placeholder', number, name }  →  SQL Compiler
                                          ↑                                          ↑
                                   Changed (syntax)                         Unchanged (logic)
```

The SQL compiler (`GellishToSQLConverter`) consumes parsed AST nodes via `itemUID()`, which reads `item.number || item.uniqueId`. This function is syntax-agnostic — it doesn't care whether the input was `1.?` or `?1`. No SQL generation logic changed.

### Example: Template-Query Convergence

A workflow step spec defines:

```typescript
match: ['?1.Supertype Concept > 1146.is a specialization of > 730044.Physical Object']
create: ['?2.New Concept > 1146.is a specialization of > ?1.Supertype Concept']
fieldSources: [
  { field: 'Supertype Concept', source: 'knowledge-graph' },
  { field: 'New Concept', source: 'context' },
]
```

The `match` pattern is sent directly to the GEL parser as a search query. The label "Supertype Concept" appears in:
- The GEL query (for result mapping)
- The `fieldSources` (for UI field binding)
- The `create` pattern (for fact generation context lookup)

One string, three roles, zero transformation.

## Alternatives Considered

### Option 1: Transform Templates Before Querying
- **Pros**: No parser change needed. Convert `?N.Label` → `N.?` at the template-consumer boundary.
- **Cons**: Every consumer of GNS patterns needs a transformer. Loses the label before it reaches the parser, so query results can't carry it. Creates a parallel notation that must be kept in sync.
- **Why rejected**: Violated the "GEL is the single notation" principle. Added fragile translation layers.

### Option 2: Keep `N.?` and Add `N.?.Label` Extension
- **Pros**: Backward compatible with existing queries.
- **Cons**: `N.?.Label` is awkward syntax — three dot-separated segments where the middle one is always `?`. Still context-dependent (must check second segment to identify placeholder). No convention precedent.
- **Why rejected**: Syntactically worse than either the old or new convention.

### Option 3: Use a Completely Different Variable Sigil (e.g., `$N`, `%N`)
- **Pros**: Unambiguous prefix. Doesn't conflict with `?` as a query concept.
- **Cons**: `?` already meant "unknown" in GEL. Introducing a new sigil while `?` still exists for anonymous wildcards creates two different variable conventions.
- **Why rejected**: `?` was already the right concept — it just needed to move to a consistent position.

## Lessons Learned

1. **Dual-purpose strings expose parser gaps.** When the same notation serves as both a query and a template, any divergence between parser-accepted syntax and template syntax creates a translation burden that compounds across consumers.
2. **Prefix > postfix for parser lookahead.** A prefix signal (`?N`) lets the parser classify the entity in O(1) on the first character. A postfix signal (`N.?`) requires reading past the number and dot before classification.
3. **Breaking changes in DSLs are acceptable pre-1.0.** The codebase-wide update was feasible because all GEL consumers are internal. The cost of updating 9 files was far less than maintaining a translation layer indefinitely.

## Future Considerations

1. **SQL compiler label propagation.** The compiler currently ignores the `name` field on placeholder AST nodes. A future enhancement could include labels in query result column aliases (e.g., `SELECT ... AS "Supertype Concept"`), enabling structured result mapping without post-processing.
2. **Label-based placeholder deduplication.** When the same label appears on multiple `?N` values, the parser could warn or enforce that they share the same number.
3. **GEL language server.** Named placeholders enable better autocompletion and hover documentation in a future GEL editor — the label provides type hints for what kind of entity the placeholder expects.

## References

- [PR #538: Unify GEL placeholder syntax on ?-prefix convention](https://github.com/corpus-relica/systema-relica/pull/538)
- ADR-005: Ohm.js Parser Over Custom Regex Implementation for GEL
- ADR-019: GEL-to-SQL Compiler on PostgreSQL
- `packages/archivist/src/query/GEL_SPEC.md` — Updated specification
- `packages/archivist/src/query/GellishParser2.ts` — Parser implementation
- `packages/archivist/src/query/GellishParser2.spec.ts` — 33 test cases

## Decision

GEL placeholder syntax is unified on the `?`-prefix convention. `?` (anonymous), `?N` (numbered), and `?N.Label` (named) replace the former `N.?` postfix syntax. The `?` character is now the single, context-free signal for variable positions in GEL expressions, enabling template-query convergence where the same GNS pattern string serves as a search query, display template, and context mapping key without transformation.
