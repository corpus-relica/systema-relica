# ADR-016: Collection-Based Multi-Tenancy for Knowledge Graph

**Date**: 2026-02-18
**Updated**: 2026-02-20
**Status**: Accepted
**Context**: Platform readiness for multiple users requires data isolation without architectural overhaul
**Decision**: Use existing Gellish fact collections as tenant isolation boundaries, enforced via mandatory collection filtering in the query pipeline. Public collections registered via a Gellish collection-of-collections entity; personal collections distinguished via a classification subtype.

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

### Personal Collection Classification

User-created collections are structurally distinguished from ontology collections via a specialization subtype:

```
[personal collection of facts] --(1146: is a specialization of)--> [970178: collection of facts]
```

This makes the knowledge graph self-describing — no cross-system lookup is needed to determine whether a collection is personal or ontological. The classification also provides:

- A **structural guard** against accidentally making personal collections public (admin UI only shows collections classified as `collection of facts` directly, not the personal subtype)
- A **clean surface for SpiceDB** to attach authorization policies to in the sharing phase (ADR-017)

### User Signup Flow

When a new user is created via Shutter:

```
1. Shutter creates user record (existing)
2. NEW: Shutter (or Portal) calls Archivist to create a personal fact collection:
   - Submit binary fact: [new_collection] --(1225)--> [personal collection of facts]
   - Collection name: "{username}'s Facts" or similar
   - The classification fact itself carries collection_uid = new_collection (self-scoping)
3. NEW: Store the collection UID in user settings (default_collection_id)
4. Return user + collection info to client
```

Note: the collection is classified as `personal collection of facts` (the subtype), NOT `collection of facts` (970178) directly. This is what distinguishes it from ontology collections in the semantic model.

### Visible Collection Resolution

On session initialization (WebSocket `auth` handler in Portal):

```typescript
// After JWT validation, resolve the user's visible collections
const userSettings = await shutter.getUserSettings(userId);
const userCollectionUid = userSettings.default_collection_id;

// Public collections — queried from "public fact collections" collection-of-collections
// This queries for all entities that are elements of the public fact collections entity
const publicCollections = await archivist.getPublicCollectionUids();

const visibleCollections = [userCollectionUid, ...publicCollections];

// Stash on the connected client for the session lifetime
this.connectedClients.set(client.id, {
  userId,
  socketToken,
  visibleCollections,  // NEW
  socket: client,
});
```

**Sharing phase extension** (ADR-017): The resolution becomes `[elements of user's collections] + [elements of public fact collections]`, where per-user collection-of-collections replace the single `default_collection_id`. The MVP formula above extends naturally without replacement.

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

#### Approaches Considered

| Approach | Pros | Cons |
|----------|------|------|
| **Hardcoded well-known UIDs** (e.g., 1049) | Simple, no infrastructure | Rigid, requires code change to add public collections |
| **`is_public` flag on collection entity** | Flexible, queryable | Requires schema addition or metadata convention |
| **Public collection list in config/env** | Configurable per deployment | One more env var to manage. Makes admin UI awkward — what does the toggle write to? |
| **New classification kind "public collection"** | Queryable via classification | Semantically incorrect — public-ness isn't a *kind* of collection, it's a *membership* question. Gellish distinguishes kinds from collections (Section 11). |
| **Derive public from "everything not in user-settings"** | Zero new modeling | Breaks when users create additional collections beyond their default. Data leak on path to sharing. |
| **Collection-of-collections entity** | Gellish-native, uses standard membership relations (1227). No new tables/config. Admin UI = fact CRUD. Scales to sharing. | Requires Prism seed-time population step. |

#### Decision: Collection-of-Collections

Following the Gellish pattern for relations between collections (Gellish Formal English, Section 11.2), we create a **"public fact collections"** entity — a collection-of-collections. Each public collection is registered as an element via standard `is an element of` (1227) relationships:

```
[public fact collections]  --(1225: is classified as a)--> [1330: collection of individual things]

[facts about concepts]     --(1227: is an element of)--> [public fact collections]
[facts about aspects]      --(1227: is an element of)--> [public fact collections]
[upper ontological facts]  --(1227: is an element of)--> [public fact collections]
...etc for all seeded ontology collections
```

**No new tables, no Redis, no config files.** The "registry" of public collections is just facts in the existing facts table, using standard Gellish collection membership relations.

**Seed-time population:** After Prism finishes seeding the XLS files, it:
1. Creates the "public fact collections" entity (if not already present)
2. Queries for all distinct `collection_uid` values present in seeded facts
3. For each, submits an `is an element of` (1227) fact linking it to "public fact collections"

Everything seeded = public by default. No manual list maintenance. New seed files automatically get their collections picked up.

**Important:** The element-of facts that define public collection membership must have `NULL` `collection_uid` metadata to avoid a chicken-and-egg visibility problem — you need to read the visibility rules before you can determine visibility.

**Query for public collections:**
```sql
SELECT lh_object_uid FROM facts
WHERE rel_type_uid = 1227
AND rh_object_uid = <public_fact_collections_uid>
```

**Admin management (future):** Toggle public/private by creating or removing element-of facts. Standard fact CRUD via a Viewfinder admin interface.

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

## Self-Referential Collection Scoping

A key property of this design: fact rows carry `collection_uid` metadata indicating which collection they belong to. This applies to *all* facts, including the facts that *define* collections themselves.

The fact `[Marc's Facts] --(1225)--> [personal collection of facts]` carries `collection_uid = <Marc's Facts UID>` as row metadata. This means a collection's own definition is scoped to itself. If a user cannot see Marc's collection in their `visibleCollections`, they cannot even see that it *exists* — the classification fact is invisible to them.

This recursive self-scoping is a feature: collections hide their own existence from unauthorized users without any explicit access control on the entity level.

The exception is facts that define the "public fact collections" membership (the element-of relationships). These must have `NULL` `collection_uid` so they are visible to all users — otherwise no one could discover which collections are public, creating a chicken-and-egg problem.

## Lessons Learned

1. **The collection model was designed for this**: Gellish's "collection of facts" concept with explicit membership relations was built to support exactly this kind of scoping. Van Renssen's language design anticipated the need for fact partitioning.
2. **Optional filtering becomes mandatory filtering**: The `ExportFilterOptions.collections` mechanism was built for user-driven filtering ("show me only facts in this collection"). Repurposing it as a security boundary requires treating it as mandatory, not optional — a subtle but critical distinction.
3. **The query pipeline has many entry points**: Securing the GEL converter is necessary but not sufficient. Every method that touches the `facts` table is a potential leak. A systematic audit of all query paths is essential.
4. **Public-ness is membership, not classification**: The initial instinct was to create a "public collection" kind and classify collections as it. But in Gellish, public-ness is not a *kind* of collection — it's a *membership* question (which collections belong to the public set). The correct pattern is a collection-of-collections with element-of relationships, following Gellish Section 11.2.
5. **The semantic model should be self-describing**: Rather than storing the personal/public distinction in application config or relational cross-references, encoding it in the knowledge graph itself (via classification subtypes and collection membership) keeps the model self-describing and gives future authorization systems (SpiceDB) clean surfaces to attach to.

## Future Considerations

1. **Entity-level access control**: Phase 1 derives entity visibility from fact visibility. When sharing is introduced (ADR-017), explicit entity collection membership checks become necessary to handle cases where an entity should be visible but specific facts about it should not.
2. **Collection hierarchy**: Collections could have parent-child relationships, with visibility inheriting downward. Not needed for tenant isolation, but natural for organizational structures.
3. **Migration of existing data**: Current facts have various `collection_uid` values. A migration strategy is needed to classify existing collections as public vs. private and ensure no unintended data exposure.
4. **Performance at scale**: The `idx_facts_collection` index covers simple lookups, but complex recursive CTEs with collection predicates on every recursion step need load testing with realistic data volumes.
5. **Caching**: The visible collection set per user is stable within a session. Caching this at the Archivist level (keyed by userId) avoids re-resolution on every query.
6. **Per-user collection-of-collections (sharing phase)**: When sharing is implemented (ADR-017), each user gets a personal collection-of-collections containing their own collections plus any shared with them:
   ```
   [Marc's collections]   elements: [Marc's Facts], [Shared Project X]
   [User B's collections] elements: [User B's Facts], [Shared Project X]  ← same shared collection, two memberships
   ```
   Visibility becomes: `[elements of my collections] + [elements of public fact collections]`. The MVP formula (`[default_collection_id] + [public elements]`) is a degenerate case of this — the per-user collection-of-collections simply isn't materialized yet. SpiceDB manages the authorization policies for sharing grants.
7. **Admin UI for collection visibility**: A Viewfinder admin interface to toggle collections public/private by creating/removing element-of facts in "public fact collections." The classification subtype ensures personal collections are never shown as candidates for public designation.
8. **Shared collection classification**: Whether shared collections warrant a distinct subtype (e.g., "shared collection of facts") or remain classified as "personal collection of facts" with multiple collection-of-collections memberships is a sharing-phase design decision.

## References

- [ADR-013: Neo4j to PostgreSQL Migration](013-neo4j-to-postgresql-migration.md) — established the facts table schema and CTE-based query approach
- [ADR-015: Refresh Token Rotation](015-refresh-token-rotation-session-management.md) — session management that this builds on
- [GEL Specification](../../packages/archivist/src/query/GEL_SPEC.md) — query language that generates the CTEs being modified
- [Google Zanzibar Paper (2019)](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/) — foundational reading for the sharing phase (ADR-017)

## Decision

We adopt collection-based tenant isolation as the multi-tenancy strategy for Relica, with two semantic model additions:

1. **"public fact collections" collection-of-collections**: A Gellish entity whose elements (via `is an element of` / 1227) are the collections visible to all authenticated users. Populated by Prism at seed-time by discovering all distinct `collection_uid` values in seeded facts. No config files, env vars, or new database tables — the registry is standard Gellish facts.

2. **"personal collection of facts" classification subtype**: A specialization of "collection of facts" (970178) via relation 1146. User collections are classified as this subtype at signup, structurally distinguishing them from ontology collections in the knowledge graph itself.

Every user gets a personal fact collection at signup (classified as "personal collection of facts"). All query paths enforce collection filtering using the user's visible collection set (`[user's default_collection_id] + [elements of "public fact collections"]`). Entity visibility is derived from fact visibility. Facts with `NULL` `collection_uid` are treated as public.

This establishes the data isolation foundation that the sharing model (ADR-017) will extend with per-user collection-of-collections, SpiceDB authorization policies, and explicit entity-level controls. The MVP formula is a degenerate case of the full sharing model — it extends rather than requires replacement.
