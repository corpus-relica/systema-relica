# ADR-016: Collection-Based Multi-Tenancy for Knowledge Graph

**Date**: 2026-02-18
**Status**: Proposed
**Context**: Platform readiness for multiple users requires data isolation without architectural overhaul
**Decision**: Use existing Gellish fact collections as tenant isolation boundaries, enforced via mandatory collection filtering in the query pipeline

## Context

Systema Relica has operated as a single-tenant system. As we approach the point of putting multiple users on the platform, we need data isolation — User A's knowledge should not leak into User B's queries.

The platform already has a rich collection model baked into the Gellish ontology:

- **Fact collections**: Every fact row carries `collection_uid` and `collection_name` metadata. Collections are themselves entities classified (rel type 1225) as "collection of facts" (970178).
- **Entity collections**: Entities can be explicit members of collections via "is an element of" (1227) and "is an element in collection of concepts" (4730) relations. Collection types include "collection of individual things" (1330) and "collection of kinds of things" (2848).

The encyclopedic/ontological content (Gellish base ontology, shared knowledge) is inherently public. The access control problem is specifically about **user-contributed facts and entities** — when a user adds knowledge to their workspace, other users should not see it.

### Current State (What's Missing)

1. **Archivist has no user context**: Query handlers receive a GEL string and filter options, but no concept of "who is asking." The `GellishToSQLConverter` supports optional collection filtering (`ExportFilterOptions.collections`), but it's opt-in, not enforced.
2. **No per-user default collection**: When a user signs up, no personal fact collection is created. User settings in Shutter have a `default_collection_id` field, but nothing populates it.
3. **Multiple query paths bypass GEL**: Direct query methods in `fact.service.ts` (`getClassified`, `getAllRelated`, `getSubtypesCone`) and raw SQL in `queries.pg.ts` have no collection filtering.
4. **No entity-level isolation**: Entity visibility is implicit — entities exist because facts reference them. There's no mechanism to restrict which entities a user can see.

## Decision

Implement multi-tenant data isolation using fact collections as the permission boundary:

1. **Each user gets a default fact collection at signup**, stored in their user settings
2. **All user-submitted facts are assigned to their default collection** (or an explicitly chosen one)
3. **All query paths enforce collection filtering** — the user's visible collection set (their own + public) is injected as a mandatory predicate
4. **Entity visibility is derived from fact visibility** — if you can't see any facts about an entity, the entity is effectively invisible to you
5. **Public/ontological content flows through unimpeded** — facts in designated public collections (e.g., 1049 "facts about concepts") or with NULL `collection_uid` are visible to all authenticated users

Entity-level access control (explicit entity collection membership checks) is deferred to the sharing phase (see ADR-017). For tenant isolation, fact collection filtering provides sufficient data segregation.

## Consequences

### Positive

1. **Leverages existing infrastructure**: The `collection_uid` column, collection CRUD operations, and GEL collection filtering all exist. This is activation, not invention.
2. **Minimal query pipeline changes**: The `GellishToSQLConverter` already supports `WHERE collection_uid = ANY($collections)`. The change is making this mandatory rather than optional.
3. **Clean semantic model**: No authorization-specific columns or tables pollute the facts schema. Collections are first-class Gellish entities with proper classification relationships.
4. **No new external dependencies**: Phase 1 requires no SpiceDB, no Redis session store, no new infrastructure. It's a filtering predicate and a user setup flow.
5. **Natural path to sharing**: When sharing is needed (ADR-017), the mechanism is the same — granting visibility to additional collections. The isolation model becomes a subset of the sharing model.

### Negative

1. **All query paths must be audited**: Every SQL query that touches the `facts` table needs collection filtering. Missing even one path creates a data leak. This includes `fact.service.ts`, `queries.pg.ts`, `entity-retrieval.service.ts`, and the GEL converter.
2. **Entity visibility is indirect**: A user can't see Entity X if they can't see any facts about it, but there's no explicit "this entity is private" assertion. Edge cases exist — e.g., if a public fact references a private entity's UID, the UID leaks even if the entity's name and details don't.
3. **No per-entity granularity yet**: Two users who can both see a collection see all its entities. Fine-grained "Alice can see Entity X but not Entity Y within the same collection" requires entity-level access control (Phase 2).
4. **Performance overhead**: Adding `WHERE collection_uid = ANY(...)` to every query adds a small cost. The existing `idx_facts_collection` index mitigates this, but complex recursive CTEs with this additional predicate need benchmarking.

## Technical Analysis

### User Signup Flow

When a new user is created via Shutter:

```
1. Shutter creates user record (existing)
2. NEW: Shutter (or Portal) calls Archivist to create a personal fact collection:
   - Submit binary fact: [new_collection] --(1225)--> [970178: collection of facts]
   - Collection name: "{username}'s Knowledge" or similar
3. NEW: Store the collection UID in user settings (default_collection_id)
4. Return user + collection info to client
```

### Visible Collection Resolution

On session initialization (WebSocket `auth` handler in Portal):

```typescript
// After JWT validation, resolve the user's visible collections
const userSettings = await shutter.getUserSettings(userId);
const userCollectionUid = userSettings.default_collection_id;

// Public collections — well-known UIDs or flagged in a config
const publicCollections = [1049, /* other public collection UIDs */];

const visibleCollections = [userCollectionUid, ...publicCollections];

// Stash on the connected client for the session lifetime
this.connectedClients.set(client.id, {
  userId,
  socketToken,
  visibleCollections,  // NEW
  socket: client,
});
```

### Query Pipeline Integration

Portal passes `visibleCollections` with every Archivist-bound request:

```typescript
// Portal gateway handler (e.g., handleQueryExecute)
const clientData = this.requireAuth(client);
const payload = {
  ...message,
  visibleCollections: clientData.visibleCollections,  // injected by Portal
};
await this.archivistClient.executeQuery(payload);
```

Archivist's query handlers enforce it:

```typescript
// query.handlers.ts
@SubscribeMessage(FactActions.EXECUTE_QUERY)
async handleQueryExecute(client, data) {
  const visibleCollections = data.visibleCollections;
  // visibleCollections is now REQUIRED — reject if missing
  if (!visibleCollections?.length) {
    throw new Error('visibleCollections required for query execution');
  }

  const filterOptions = {
    ...data.filterOptions,
    collections: visibleCollections,  // mandatory injection
  };

  return this.queryService.interpretQuery(
    data.query, data.page, data.pageSize, filterOptions
  );
}
```

### CTE Modification

The `GellishToSQLConverter` already generates this when `collections` is present in filter options:

```sql
WHERE f.collection_uid = ANY($collections)
```

The change is ensuring this is always present. For facts with NULL `collection_uid` (legacy/orphaned data), the predicate becomes:

```sql
WHERE (
  f.collection_uid = ANY($visibleCollections)
  OR f.collection_uid IS NULL
)
```

Whether `NULL` means "public" or "unclassified-treat-as-public" is a deployment decision. For V1.0, treating NULL as public is the safe default to avoid breaking existing data.

### Non-GEL Query Paths

These methods in `fact.service.ts` and `entity-retrieval.service.ts` also need collection filtering:

| Method | File | Current State |
|--------|------|---------------|
| `getClassified()` | fact.service.ts | No collection filter |
| `getAllRelated()` | fact.service.ts | No collection filter |
| `getSubtypesCone()` | fact.service.ts | No collection filter |
| `getCollections()` | entity-retrieval.service.ts | Returns ALL collections (no user scoping) |
| Text search queries | queries.pg.ts | Has optional collection filter (`$4`) |
| Submission read-back | submission.service.ts | Returns submitted facts unfiltered |

Each must accept a `visibleCollections` parameter and apply it. The pattern is uniform — append `AND collection_uid = ANY($visibleCollections)` to WHERE clauses.

### Fact Submission

When a user submits facts (via `facts/submit-fact` or `facts/submit-batch`):

```typescript
// submission.service.ts — before persisting
if (!fact.collection_uid || fact.collection_uid === 0) {
  fact.collection_uid = userDefaultCollectionUid;  // from session context
  fact.collection_name = userDefaultCollectionName;
}
```

This ensures no user-created fact is "orphaned" without a collection assignment.

### Public Collection Strategy

Options for designating public collections:

| Approach | Pros | Cons |
|----------|------|------|
| **Hardcoded well-known UIDs** (e.g., 1049) | Simple, no infrastructure | Rigid, requires code change to add public collections |
| **`is_public` flag on collection entity** | Flexible, queryable | Requires schema addition or metadata convention |
| **Public collection list in config/env** | Configurable per deployment | One more env var to manage |

Recommendation: Start with a **config-based list** of public collection UIDs. Migrate to a semantic flag (a Gellish fact: `[collection] --(is classified as)--> [public collection]`) when the sharing model (ADR-017) is implemented.

## Alternatives Considered

### Option 1: Row-Level Security (Postgres RLS)

- **Pros**: Database-enforced, impossible to bypass from application code, no query modification needed
- **Cons**: Requires a Postgres role per user or session-level variable (`SET app.current_user`), complicates connection pooling, hard to debug, doesn't integrate with the Gellish semantic model
- **Why rejected**: RLS is powerful but opaque. Our query pipeline is already application-managed (GEL → CTE), so application-level filtering is more natural and debuggable. RLS could be a hardening layer later.

### Option 2: Separate Database Per Tenant

- **Pros**: Complete isolation, no filtering needed, simple mental model
- **Cons**: Shared ontology must be duplicated or cross-database queried, operational complexity scales linearly with users, breaks the shared knowledge graph concept entirely
- **Why rejected**: Fundamentally incompatible with a shared knowledge graph where users collaborate on overlapping domains.

### Option 3: Per-Fact ACL Column

- **Pros**: Fine-grained control at the fact level
- **Cons**: Every fact needs an owner/ACL, massive write amplification on permission changes, complex join logic, doesn't leverage existing collection model
- **Why rejected**: Over-engineered for tenant isolation. Collections already group facts naturally. Per-fact ACLs are a Phase 2+ concern if ever needed.

### Option 4: Defer Multi-Tenancy (Keep Single-Tenant)

- **Pros**: Zero effort, no risk
- **Cons**: Can't put multiple users on the platform, blocks V1.0 demonstration scenarios
- **Why rejected**: This is the thing we're trying to stop doing.

## Lessons Learned

1. **The collection model was designed for this**: Gellish's "collection of facts" concept with explicit membership relations was built to support exactly this kind of scoping. Van Renssen's language design anticipated the need for fact partitioning.
2. **Optional filtering becomes mandatory filtering**: The `ExportFilterOptions.collections` mechanism was built for user-driven filtering ("show me only facts in this collection"). Repurposing it as a security boundary requires treating it as mandatory, not optional — a subtle but critical distinction.
3. **The query pipeline has many entry points**: Securing the GEL converter is necessary but not sufficient. Every method that touches the `facts` table is a potential leak. A systematic audit of all query paths is essential.

## Future Considerations

1. **Entity-level access control**: Phase 1 derives entity visibility from fact visibility. When sharing is introduced (ADR-017), explicit entity collection membership checks become necessary to handle cases where an entity should be visible but specific facts about it should not.
2. **Collection hierarchy**: Collections could have parent-child relationships, with visibility inheriting downward. Not needed for tenant isolation, but natural for organizational structures.
3. **Migration of existing data**: Current facts have various `collection_uid` values. A migration strategy is needed to classify existing collections as public vs. private and ensure no unintended data exposure.
4. **Performance at scale**: The `idx_facts_collection` index covers simple lookups, but complex recursive CTEs with collection predicates on every recursion step need load testing with realistic data volumes.
5. **Caching**: The visible collection set per user is stable within a session. Caching this at the Archivist level (keyed by userId) avoids re-resolution on every query.

## References

- [ADR-013: Neo4j to PostgreSQL Migration](013-neo4j-to-postgresql-migration.md) — established the facts table schema and CTE-based query approach
- [ADR-015: Refresh Token Rotation](015-refresh-token-rotation-session-management.md) — session management that this builds on
- [GEL Specification](../../packages/archivist/src/query/GEL_SPEC.md) — query language that generates the CTEs being modified
- [Google Zanzibar Paper (2019)](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/) — foundational reading for the sharing phase (ADR-017)

## Decision

We adopt collection-based tenant isolation as the multi-tenancy strategy for Relica. Every user gets a personal fact collection at signup. All query paths enforce collection filtering using the user's visible collection set (personal + public). Entity visibility is derived from fact visibility. This establishes the data isolation foundation that the sharing model (ADR-017) will extend with SpiceDB and explicit entity-level controls.
