# ADR-019: GEL-to-SQL Compiler — Gellish Expression Language on PostgreSQL

**Date**: 2026-01-15
**Status**: Accepted
**Context**: ADR-013 migrated fact storage from Neo4j to PostgreSQL, but the GEL query system still required a Cypher backend
**Decision**: Build a custom GEL-to-SQL compiler that generates PostgreSQL queries with recursive CTEs for type expansion and cross-statement placeholder resolution

## Context

The Gellish Expression Language (GEL) is Relica's domain-specific query language for the knowledge graph. Users write semantic patterns like `101 > 1190 > ?` ("find everything that entity 101 has relationship 1190 with") and the system translates these into executable database queries.

When ADR-013 decided to migrate from Neo4j to PostgreSQL, it addressed the *storage* layer but left the *query* layer dependent on Cypher. The `GellishToCypherConverter` translated GEL patterns into Cypher graph traversals — with Neo4j removed, this converter had no backend.

The question was not *whether* to replace the Cypher converter, but *how* to implement GEL queries on PostgreSQL. Three specific challenges made this non-trivial:

1. **Type expansion**: GEL queries are subtype-aware. Querying for "pump" must match "centrifugal pump," "rotary pump," and all descendants in the specialization hierarchy. In Cypher, this was a natural graph traversal. In SQL, it requires recursive machinery.
2. **Numbered placeholders**: GEL supports cross-statement variable binding (`1.? > 1190 > 201` then `1.? > 5935 > 40043`). The `1.?` placeholder must capture results from the first statement and feed them into the second. This is fundamentally a multi-pass query plan.
3. **Boolean OR operators**: GEL supports `|` (OR within a query — alternatives in WHERE) and `||` (OR across queries — UNION of independent blocks).

## Decision

Build a `GellishToSQLConverter` that compiles GEL patterns into PostgreSQL queries, using recursive CTEs for type expansion and intermediate CTEs for placeholder resolution. The converter generates a single SQL query (or UNION) per GEL expression, with named parameters converted to positional parameters at the query service layer.

### Key Design Choices

**Recursive CTEs for type expansion**: Each concrete UID in a GEL pattern generates a `{position}{index}_descendants` CTE that walks the specialization hierarchy (rel_type_uid 1146) downward. The WHERE clause then uses `IN (SELECT uid FROM descendants_cte)` instead of exact UID matching.

**Two-pass placeholder resolution**: Numbered placeholders (UIDs 1-99) are processed in two passes:
- **Pass 1**: First occurrence captures matching UIDs into a `placeholder_{n}` CTE
- **Pass 2**: Subsequent references constrain against the existing CTE

**OR as WHERE vs. OR as UNION**: The `|` operator generates `WHERE (alt1) OR (alt2)` within a single query (shared CTEs). The `||` operator generates separate queries joined by `UNION` (independent CTEs, isolated parameter namespaces).

**Feature flag for rollout**: `USE_POSTGRES_FOR_QUERIES` environment variable (defaulted to `false` initially) allowed gradual cutover from Cypher to SQL without breaking existing deployments.

## Consequences

### Positive

1. **Completes the PostgreSQL migration**: GEL queries execute entirely on PostgreSQL — Neo4j dependency fully eliminated
2. **Subtype-aware queries preserved**: Recursive CTEs correctly expand type hierarchies, maintaining Gellish semantic fidelity
3. **Single-query execution**: Complex multi-statement GEL expressions compile to a single SQL query, avoiding round-trip overhead
4. **Testable compilation**: The converter can be unit-tested by inspecting generated SQL without executing against a database — 34 tests cover all pattern combinations
5. **Performance**: Indexed recursive CTEs on PostgreSQL outperform Cypher graph traversals for our access patterns (see ADR-013 benchmarks)

### Negative

1. **Custom compiler maintenance**: A bespoke SQL compiler is a long-term maintenance commitment. Parser changes (new GEL syntax) require corresponding compiler changes.
2. **SQL verbosity**: Complex GEL expressions generate large SQL strings with many CTEs. Debugging requires reading generated SQL.
3. **Deferred features**: Taxonomic queries (`^UID` ancestors, `vUID` descendants) deferred because the GEL parser doesn't support the prefix syntax yet.
4. **PostgreSQL-specific**: Generated SQL uses PostgreSQL-specific features (recursive CTEs, `::BIGINT` casts). Not portable to other SQL databases without modification.

## Technical Analysis

### Compilation Pipeline

```
GEL Input                    Ohm.js Parser              SQL Compiler
───────────                  ──────────                 ────────────
"101 > 1190 > 1.?"    →     GELParserResult      →     WITH RECURSIVE
"1.? > 5935 > 40043"        { type, facts[] }          rel0_descendants AS (...),
                                                         placeholder_1 AS (...),
                                                         rel1_descendants AS (...)
                                                         SELECT f.* FROM facts f
                                                         WHERE ...
                                                         LIMIT $pageSize OFFSET $offset
```

### Generated SQL Example

**Input**: `101 > 1190 > 1.?` then `1.? > 5935 > 40043`

```sql
WITH RECURSIVE
  -- Type expansion: all subtypes of relation 1190
  rel0_descendants AS (
    SELECT 1190::BIGINT as uid
    UNION ALL
    SELECT f.lh_object_uid FROM facts f
    INNER JOIN rel0_descendants d ON f.rh_object_uid = d.uid
    WHERE f.rel_type_uid = 1146 AND f.lh_object_uid != d.uid
  ),
  -- Placeholder 1: capture rh results from first pattern
  placeholder_1 AS (
    SELECT DISTINCT f.rh_object_uid as uid
    FROM facts f
    WHERE f.lh_object_uid = 101
      AND f.rel_type_uid IN (SELECT uid FROM rel0_descendants)
  ),
  -- Type expansion: all subtypes of relation 5935
  rel1_descendants AS (
    SELECT 5935::BIGINT as uid
    UNION ALL
    SELECT f.lh_object_uid FROM facts f
    INNER JOIN rel1_descendants d ON f.rh_object_uid = d.uid
    WHERE f.rel_type_uid = 1146 AND f.lh_object_uid != d.uid
  )
SELECT f.*
FROM facts f
WHERE f.lh_object_uid IN (SELECT uid FROM placeholder_1)
  AND f.rel_type_uid IN (SELECT uid FROM rel1_descendants)
  AND f.rh_object_uid = 40043
LIMIT $pageSize OFFSET $offset
```

### OR Operator Strategies

| Operator | Semantics | SQL Strategy | CTE Isolation |
|----------|----------|--------------|---------------|
| `\|` | Alternatives within one query | `WHERE (alt1) OR (alt2)` | Shared CTEs |
| `\|\|` | Independent query blocks | `(block1) UNION (block2)` | Separate CTEs, prefixed params |

### Converter Architecture

```
processParserResult()          ← Entry point, dispatches by result type
  ├─ processGellishQuery()     ← Simple fact sequence
  ├─ processOrStatements()     ← | operator → OR'd WHERE clauses
  └─ processOrBlocks()         ← || operator → UNION queries
       │
       ├─ generateSQLPattern()    ← Per-statement: CTEs + WHERE
       │    ├─ Pass 1: Concrete UIDs → descendant CTEs
       │    └─ Pass 2: Placeholders → capture/reference CTEs
       │
       ├─ buildFilterClauses()    ← Collection, date range, text search
       └─ buildVariableColumns()  ← SELECT aliases for placeholder results
```

## Alternatives Considered

### Option 1: Drop GEL, Use Pull API Only
- **Pros**: No compiler to maintain, Pull API already works on PostgreSQL
- **Cons**: GEL serves a different purpose (exploratory queries, ad-hoc pattern matching) than Pull (structured object materialization). Removing it eliminates a core user-facing capability.
- **Why rejected**: GEL and Pull solve different problems. Both are needed.

### Option 2: Use an Existing SQL Query Builder (Knex, TypeORM QueryBuilder)
- **Pros**: Less custom code, established ecosystem
- **Cons**: No query builder supports recursive CTEs with cross-statement placeholder binding. We'd be fighting the abstraction to generate the SQL we need.
- **Why rejected**: The SQL patterns required (recursive CTEs, placeholder CTEs, UNION blocks) are too specialized for generic query builders.

### Option 3: Intermediate Query IR
- **Pros**: Clean separation between GEL parsing and SQL generation, potential for multiple backends
- **Cons**: Additional abstraction layer for a single backend (PostgreSQL). YAGNI — we don't have and don't plan other backends.
- **Why rejected**: Over-engineering for a single target. Direct GEL→SQL compilation is simpler and sufficient.

## Lessons Learned

1. **Recursive CTEs are the relational answer to graph traversal**: The specialization hierarchy that was "natural" in Cypher maps cleanly to recursive CTEs — the SQL is more verbose but equally expressive
2. **Feature flags for query backends are essential**: The ability to switch between Cypher and SQL during migration prevented a big-bang cutover
3. **Unit-test the SQL, not just the results**: Testing generated SQL strings (not just query results) catches structural regressions early

## Future Considerations

1. **Taxonomic query operators**: When the GEL parser adds `^UID` (ancestors) and `vUID` (descendants) prefix syntax, the compiler needs corresponding `lineage` and `cone` CTEs (stubs already exist)
2. **Query plan caching**: Frequently-used GEL patterns could be pre-compiled to prepared statements for faster execution
3. **EXPLAIN analysis**: Add optional EXPLAIN output for GEL queries to support performance debugging in development
4. **PostgreSQL AGE extension**: If graph-native query patterns become important beyond what recursive CTEs handle well, Apache AGE could provide Cypher-on-PostgreSQL as a hybrid approach

## References

- [PR #436: Complete GEL-to-SQL converter (Phases 1 & 2)](https://github.com/corpus-relica/systema-relica/pull/436)
- [Issue #435: GEL query system migration](https://github.com/corpus-relica/systema-relica/issues/435)
- ADR-013: Neo4j to PostgreSQL Migration
- ADR-005: Ohm.js Parser for GEL (the parser this compiler consumes)
- [PostgreSQL Recursive CTE Documentation](https://www.postgresql.org/docs/current/queries-with.html)

## Decision

GEL queries are compiled to PostgreSQL SQL by a custom `GellishToSQLConverter` that uses recursive CTEs for type expansion and intermediate CTEs for cross-statement placeholder resolution. This completes the query-layer migration begun by ADR-013 and preserves GEL as a first-class query language for the knowledge graph.
