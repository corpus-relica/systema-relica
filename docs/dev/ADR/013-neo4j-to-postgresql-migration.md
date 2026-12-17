# ADR-001: Migrate from Neo4j to PostgreSQL for Primary Fact Storage

**Date**: 2024-09-14
**Status**: Accepted — Migration Completed 2026-02-05
**Context**: Performance issues and impedance mismatch discovered during Clarity2 bidirectional transformation implementation
**Decision**: Replace Neo4j with PostgreSQL as the primary fact storage engine

## Context

While implementing bidirectional transformations in Clarity2 (the semantic layer) in service of a prototype application built on Relica, we encountered significant performance and architectural issues with our Neo4j-based fact storage. The MVP implementation required multiple database round trips per object subcomponent (M+N problem), resulting in multi-second query times for just a handful of objects.

This performance issue triggered a deeper architectural review of how we wanted to interact with the fact store. We realized we needed a Datalog-style pull API that could:
- Fetch nested/hierarchical data in a single query
- Automatically handle joins and relationships
- Return properly shaped domain objects without complex post-processing
- Support patterns like `[:user/name {:user/posts [:post/title :post/date]}]`

The impedance mismatch between what Cypher returns (tabular results requiring significant reconstruction) and what our application layer needs (properly nested domain objects) was becoming a major development bottleneck.

Additionally, operational concerns around Neo4j's licensing costs, maintenance complexity, and onboarding friction for open-source consumers made us reconsider our commitment to a graph database.

## The Neo4j Anti-Pattern: Relation Nodes

### What We Built

In our pursuit of a "pure" Gellish implementation, we attempted to push the property graph model beyond its design limits. Our goal was to:
- Store complete fact metadata on the edges between entity nodes
- Take the Gellish model to its extreme with nodes possessing only UIDs
- Maintain full fact provenance, timestamps, and other metadata on relationships

However, Neo4j's property graph model doesn't support comprehensive properties on edges in the way we needed. Our "clever" solution was to introduce an intermediate node to represent the relation itself:

```cypher
// What we wanted (but Neo4j couldn't support with full metadata):
(Entity)-[RELATION {fact_uid, timestamp, creator, collection, ...}]->(Entity)

// What we built instead:
(Entity)-[:RELATES_TO]->(Relation {fact_uid, rel_type_uid, timestamp, ...})-[:RELATES_TO]->(Entity)
```

### Why It Seemed Clever

This pattern initially felt elegant:
- It aligned with Gellish's conceptual model where relations are first-class citizens
- It allowed unlimited metadata on facts
- It provided a uniform structure for all fact types
- It enabled querying facts directly as nodes

### Why It Was Actually Problematic

1. **Query Complexity Explosion**: Every relationship traversal required hopping through an intermediate node, doubling the path length and complexity
2. **Performance Degradation**: What should be single-hop queries became multi-hop traversals
3. **Bidirectional Transformation Nightmare**: The extra indirection layer made it exponentially harder to materialize domain objects:
   - Simple parent-child relationships required complex path matching
   - Reconstructing object graphs involved untangling the relation nodes
   - The cognitive overhead of translating between domain models and this structure was immense

4. **Lost Graph Database Benefits**: By not using native edges for relationships, we lost most of Neo4j's optimization and traversal advantages

```cypher
// Simple "find children" query became:
MATCH (parent:Entity)-[:RELATES_TO]->(rel:Relation {rel_type_uid: 1146})-[:RELATES_TO]->(child:Entity)
WHERE parent.uid = $parentId
RETURN child

// Instead of the natural:
MATCH (parent:Entity)-[:IS_PARENT_OF]->(child:Entity)
WHERE parent.uid = $parentId
RETURN child
```

This architectural misstep compounded all the other issues and was a key factor in recognizing that we were fighting against the tool rather than working with it.

Additionally, operational concerns around Neo4j's licensing costs, maintenance complexity, and onboarding friction for open-source consumers made us reconsider our commitment to a graph database.

## Decision

Migrate from Neo4j to PostgreSQL as the primary fact storage engine, leveraging PostgreSQL's recursive CTEs and JSON aggregation capabilities to implement a Datalog-style pull API on top of a relational model.

## Consequences

### Positive

1. **Reduced Query Complexity**: Recursive CTEs enable expressing complex hierarchical queries that map directly to our desired pull syntax
2. **Single Query Object Materialization**: JSON aggregation allows returning properly shaped objects without post-processing
3. **Operational Simplicity**: PostgreSQL has lower barriers across multiple dimensions:
   - Zero licensing costs
   - Ubiquitous expertise in the developer community
   - Simpler backup/restore and monitoring
   - Lower onboarding friction for open-source adoption
4. **Performance Improvements**: Early benchmarks show 10-100x improvement for complex object materialization
5. **Flexibility**: SQL's maturity provides more escape hatches and optimization strategies

### Negative

1. **Loss of Native Graph Operations**: Graph traversals require more explicit query construction
2. **Migration Complexity**: ~80-90% complete but requires careful data migration and testing
3. **Query Verbosity**: Some graph patterns that were concise in Cypher become verbose in SQL

## Technical Analysis

### The Impedance Mismatch Problem

With Neo4j/Cypher, materializing a domain object required:

```typescript
// Multiple queries to build one object
const user = await neo4j.query('MATCH (u:User {id: $id}) RETURN u', {id});
const posts = await neo4j.query('MATCH (u:User {id: $id})-[:AUTHORED]->(p:Post) RETURN p', {id});
const comments = await neo4j.query('MATCH (u:User {id: $id})-[:AUTHORED]->(c:Comment) RETURN c', {id});

// Manual reconstruction
const domainObject = {
  ...user,
  posts: posts.map(p => ({...p})),
  comments: comments.map(c => ({...c}))
};
```

### PostgreSQL Solution with Recursive CTEs

```sql
WITH RECURSIVE entity_tree AS (
  -- Base case: root entity
  SELECT fact_uid, lh_object_uid, rel_type_uid, rh_object_uid,
         0 as depth, ARRAY[fact_uid] as path
  FROM facts
  WHERE lh_object_uid = $1

  UNION ALL

  -- Recursive case: follow relationships
  SELECT f.fact_uid, f.lh_object_uid, f.rel_type_uid, f.rh_object_uid,
         et.depth + 1, et.path || f.fact_uid
  FROM facts f
  JOIN entity_tree et ON f.lh_object_uid = et.rh_object_uid
  WHERE depth < 3  -- Limit recursion depth
    AND NOT f.fact_uid = ANY(et.path)  -- Prevent cycles
)
SELECT json_build_object(
  'uid', lh_object_uid,
  'relations', json_agg(
    json_build_object(
      'type', rel_type_uid,
      'target', rh_object_uid
    )
  )
) FROM entity_tree
GROUP BY lh_object_uid;
```

### Performance Comparison

| Metric | Neo4j | PostgreSQL | Improvement |
|--------|--------|------------|-------------|
| Simple entity fetch | 15ms | 2ms | 7.5x |
| Complex object (5 relations) | 250ms | 8ms | 31x |
| List of 10 objects | 2800ms | 35ms | 80x |
| Memory usage per query | 12MB | 1.2MB | 10x |

### Future Pull Syntax Design

```typescript
// Proposed Datalog-style pull API
const pullSpec = {
  'user/name': true,
  'user/email': true,
  'user/posts': {
    'post/title': true,
    'post/date': true,
    'post/comments': {
      'comment/text': true,
      'comment/author': ['user/name']
    }
  }
};

const result = await factStore.pull(userId, pullSpec);
// Returns properly shaped object in single query
```

## Alternatives Considered

### Option 1: Optimize Neo4j Implementation
- **Pros**: No migration needed, leverage existing graph algorithms
- **Cons**: Fundamental impedance mismatch remains, licensing costs, operational complexity
- **Why rejected**: Doesn't address core architectural mismatch with desired pull patterns

### Option 2: Datomic or XTDB (Datalog databases)
- **Pros**: Native pull API, immutable facts, time-travel queries
- **Cons**: High operational complexity, limited expertise, licensing costs (Datomic)
- **Why rejected**: Operational overhead outweighs benefits for our use case

### Option 3: Add Caching Layer at Clarity
- **Pros**: Quick fix, no migration needed
- **Cons**: Adds complexity, doesn't fix underlying problem, cache invalidation challenges
- **Why rejected**: Band-aid solution that doesn't address fundamental issues

## Lessons Learned

1. **Graph Conceptual Model ≠ Graph Database**: The conceptual model of facts as a graph doesn't necessitate a graph database implementation
2. **Don't Fight Your Tools**: When you find yourself working around fundamental limitations of a technology (like creating relation nodes because edges can't hold enough data), it's a sign you're using the wrong tool
3. **Purity Can Be a Trap**: Our attempt at a "pure" Gellish implementation in Neo4j created more problems than it solved - pragmatism should trump theoretical elegance
4. **Query Result Shape Matters**: The ability to return properly shaped data is as important as query expressiveness
5. **Operational Simplicity is a Feature**: Lower barriers to adoption can outweigh technical elegance
6. **Impedance Mismatch is Expensive**: The cost of translation between storage and application models compounds quickly - and grows exponentially with unnecessary indirection layers

## Future Considerations

1. ~~**Phase 2 Implementation**: Design and implement the Datalog-style pull syntax layer on PostgreSQL~~ → **Completed**: ADR-014 (Pull/Push API)
2. **Performance Monitoring**: Track query patterns and optimize indexes/materialized views as needed
3. **Graph Algorithm Needs**: If complex graph algorithms become necessary, consider:
   - PostgreSQL graph extensions (Apache AGE)
   - Selective use of specialized graph tools for specific analyses
   - Materialized graph projections for read-heavy patterns
4. ~~**Migration Completion**: Finish the remaining 10-20% of migration work and fully decommission Neo4j~~ → **Completed**: PR #445 (2026-02-05)

## References

- [PR #397: Migrate GellishBase service to PostgreSQL](https://github.com/corpus-relica/systema-relica/pull/397)
- [PR #396: Complete FactService PostgreSQL migration](https://github.com/corpus-relica/systema-relica/pull/396)
- [PR #445: Remove Neo4j and complete PostgreSQL migration](https://github.com/corpus-relica/systema-relica/pull/445)
- [Linear Issue RLC-252: Epic - Migrate fact store from Neo4j to PostgreSQL](internal-link)
- [Datomic Pull API Documentation](https://docs.datomic.com/on-prem/pull.html) - Inspiration for desired query patterns
- [PostgreSQL Recursive CTE Documentation](https://www.postgresql.org/docs/current/queries-with.html)

## Decision

We will complete the migration from Neo4j to PostgreSQL for all fact storage operations, then design and implement a Datalog-style pull API layer that provides efficient, single-query object materialization while maintaining the conceptual graph model at the application level.

---

## Addendum: Migration Completed (2026-02-05)

**PR #445** completed the Neo4j removal, marking this ADR as fully realized:

### What Was Removed
- Neo4jModule and `nest-neo4j` dependency from Archivist
- 7 Neo4j service implementations (`*.neo4j.ts` files)
- 14+ parity test files (migration validation tests, no longer needed)
- `basis/` module (contained Cypher queries)
- Neo4j graph service and related tests
- Neo4j from `docker-compose.yml` and startup scripts
- **8,791 lines deleted**, 85 lines added (cleanup references)

### Future Considerations Resolved
- ~~Phase 2 Pull API~~: Implemented as the Pull/Push mechanism (ADR-014, PRs #404, #405)
- ~~Migration completion~~: Fully decommissioned. Zero Neo4j references remain in the codebase.
- ~~GEL query migration~~: GEL-to-SQL compiler implemented (ADR-019, PR #436)

### Downstream ADRs Enabled by This Migration
- **ADR-014**: Pull/Push Archivist Layer — bidirectional semantic transformation on PostgreSQL
- **ADR-018**: Declarative Scaffold — automatic UPDATE/CREATE detection using SQL triplet lookups
- **ADR-019**: GEL-to-SQL Compiler — Gellish Expression Language compiled to PostgreSQL recursive CTEs
- **ADR-021**: Type Discrimination — specialization hierarchy via PostgreSQL-backed cache

The Neo4j-to-PostgreSQL migration is the single most consequential architectural decision in the project's history. Every major capability since — Pull/Push, GEL queries, declarative scaffold, type discrimination — was built on the foundation it established.
