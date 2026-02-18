# ADR-017: SpiceDB/ReBAC for Collection Sharing and Collaboration

**Date**: 2026-02-18
**Status**: Proposed
**Context**: Multi-tenancy (ADR-016) establishes isolation; sharing requires an authorization engine that can express and evaluate collection-level permissions
**Decision**: Adopt SpiceDB (Zanzibar-inspired ReBAC) as an external authorization service for collection sharing, with session-scoped permission resolution and optional materialized visibility tables

## Context

ADR-016 establishes tenant isolation: each user sees their own facts and the public ontology. But isolation is only half the story. Users need to **share** knowledge — selectively making collections visible to collaborators, publishing curated knowledge to the community, and working in shared workspaces.

The sharing problem has specific properties in a knowledge graph:

1. **The permission boundary is the collection, not the individual fact or entity** — collections already exist as first-class Gellish entities with typed membership relations
2. **There are two distinct collection types to gate**: fact collections (gate what assertions you can see) and entity collections (gate what things you can see)
3. **Visibility is conjunctive for facts** (you need access to the fact's collection AND visibility of both participating entities) **but disjunctive for entities** (membership in ANY visible collection is sufficient)
4. **The public ontology must flow through unimpeded** — permission checks must not degrade the baseline experience of browsing shared knowledge
5. **Permission computation is separate from permission enforcement** — the logic of "who can see what" (inheritance, group membership, transitive sharing) is complex, but the enforcement in SQL is a simple predicate

We need an authorization engine that can express these semantics, compute permissions efficiently, and integrate with our existing PostgreSQL query pipeline without becoming a bottleneck.

### Why Not Build It Natively?

Long-term, authorization semantics could be expressed as Gellish facts within the graph itself — `[user_marc] --(is authorized to view)--> [marc's collection]` is just another triple. This is semantically elegant and would allow the GEL query engine to evaluate permissions using the same machinery that evaluates everything else.

However, this creates a bootstrapping problem (how do you check permission to read a permission fact?) and puts permission evaluation in the hot path of every query. It also means building and maintaining a full authorization engine — permission inheritance, group resolution, caching, consistency — from scratch.

The pragmatic choice is to use a proven external engine now and migrate to native graph authorization later if the semantic benefits justify the engineering investment.

## Decision

Adopt **SpiceDB** as an external authorization service for collection sharing:

1. **SpiceDB models two resource types**: `fact_collection` and `entity_collection`, each with `owner`/`editor`/`viewer` roles
2. **Permission resolution happens at session start**: Two `LookupResources` calls resolve the user's visible fact collections and entity collections; these sets are cached for the session
3. **The query pipeline consumes permission sets, not SpiceDB calls**: Archivist receives pre-resolved collection sets and applies them as SQL predicates — no per-query SpiceDB roundtrips
4. **Sharing is implemented as collection permission grants in SpiceDB** plus metadata operations on facts/entities to move them into shared collections
5. **Entity visibility checks are enforced via membership relation subqueries**: An entity is visible if it belongs to at least one visible entity collection OR has no private collection membership (public/ontological)

## Consequences

### Positive

1. **Proven authorization model**: Zanzibar/ReBAC is battle-tested at Google scale. SpiceDB is an actively maintained open-source implementation with a clear API and schema language.
2. **Permission logic stays out of the knowledge graph**: SpiceDB is the source of truth for "who can see what." The Gellish graph stays clean of authorization concerns.
3. **Session-scoped resolution eliminates per-query latency**: Two SpiceDB calls at login, then pure SQL filtering for the session duration. No hot-path dependency on SpiceDB availability.
4. **Natural role model**: `owner`/`editor`/`viewer` on collections maps directly to common collaboration patterns. Extensible to finer roles later.
5. **Supports permission inheritance**: SpiceDB's relation model can express "if you can view parent collection, you can view child collection" — useful for organizational hierarchies.
6. **Clear migration path to native**: The SpiceDB schema documents exactly which permission relationships would need to be expressed as Gellish facts if we migrate to native graph authorization.

### Negative

1. **New infrastructure dependency**: SpiceDB requires deployment (Docker), a backing datastore (PostgreSQL), and operational monitoring. One more service to run.
2. **Consistency window on permission changes**: When a user's permissions change (shared/unshared), there's a window where their cached session collections are stale. Acceptable for early users; needs event-driven invalidation at scale.
3. **Sync problem**: Every collection create/delete in the knowledge graph needs a corresponding SpiceDB write. Drift between SpiceDB and the graph is a correctness bug. Requires disciplined write-path integration.
4. **Entity visibility subqueries add cost**: Checking entity collection membership (via rel types 1227/4730) as a subquery per fact row is more expensive than the simple fact collection `ANY()` check. May require materialized visibility tables at scale.
5. **Two authorization systems during transition**: ADR-016's simple collection list coexists with SpiceDB's richer model during migration. Clear deprecation path needed.

## Technical Analysis

### SpiceDB Schema

```zed
definition user {}

definition fact_collection {
    relation owner: user
    relation editor: user
    relation viewer: user

    permission edit = owner + editor
    permission view = owner + editor + viewer
}

definition entity_collection {
    relation owner: user
    relation editor: user
    relation viewer: user

    permission edit = owner + editor
    permission view = owner + editor + viewer
}
```

Notes:
- No `fact` or `entity` resource types — permissions are resolved at the collection level
- Public/ontological collections receive a wildcard or well-known grant so all authenticated users have `view`
- Finer roles (e.g., `commenter`, `admin`, `curator`) can be added without schema migration

### Session Initialization (Replacing ADR-016's Simple List)

```typescript
// Portal gateway — on WebSocket auth, after JWT validation
async resolveUserPermissions(userId: string): Promise<VisibleCollections> {
  // SpiceDB LookupResources: what fact_collections can this user view?
  const visibleFactCollections = await spicedb.lookupResources({
    resourceObjectType: 'fact_collection',
    permission: 'view',
    subject: { objectType: 'user', objectId: userId },
  });

  // SpiceDB LookupResources: what entity_collections can this user view?
  const visibleEntityCollections = await spicedb.lookupResources({
    resourceObjectType: 'entity_collection',
    permission: 'view',
    subject: { objectType: 'user', objectId: userId },
  });

  return {
    factCollections: visibleFactCollections.map(r => parseInt(r.resourceObjectId)),
    entityCollections: visibleEntityCollections.map(r => parseInt(r.resourceObjectId)),
  };
}
```

These two calls replace the hardcoded `[userCollection, ...publicCollections]` from ADR-016. The result is cached on the `ConnectedClient` for the session lifetime, with invalidation on permission-change events.

### Query Pipeline — Fact Filtering

Identical to ADR-016, but the collection set now comes from SpiceDB resolution:

```sql
WHERE (
    f.collection_uid = ANY($visibleFactCollections)
    OR f.collection_uid IS NULL
)
```

### Query Pipeline — Entity Filtering

This is new relative to ADR-016. Entity visibility requires checking collection membership relations:

```sql
-- Applied to both lh_object_uid and rh_object_uid in every fact query
AND (
    -- Entity is in at least one visible entity collection
    EXISTS (
        SELECT 1 FROM facts membership
        WHERE membership.lh_object_uid = f.lh_object_uid
          AND membership.rel_type_uid IN (1227, 4730)
          AND membership.rh_object_uid = ANY($visibleEntityCollections)
    )
    -- OR entity has no private collection membership (public/ontological)
    OR NOT EXISTS (
        SELECT 1 FROM facts membership
        WHERE membership.lh_object_uid = f.lh_object_uid
          AND membership.rel_type_uid IN (1227, 4730)
    )
)
```

This subquery executes per row. For the expected data scale (thousands to tens of thousands of facts), this is acceptable with proper indexing on `(lh_object_uid, rel_type_uid)`. At larger scale, materialized visibility tables become necessary (see below).

### Visibility Rules Summary

| What | Rule | Mechanism |
|------|------|-----------|
| **Fact visible** | User can view the fact's `collection_uid` AND can see both participating entities | `collection_uid = ANY($visibleFactCollections)` + entity checks |
| **Entity visible** | Entity belongs to at least one visible entity collection, OR has no private collection membership | `EXISTS` subquery on membership relations (1227, 4730) |
| **Membership fact visible** | The fact "[Entity X] is an element of [Private Collection]" is itself in a fact collection | Gated by fact collection filtering like any other fact |
| **Public content** | Facts with NULL `collection_uid` or in designated public collections | Included in every user's `visibleFactCollections` |

### Sharing Workflow

When User A wants to share knowledge with User B:

```
1. Create (or select) a shared fact collection
   → Submit binary fact: [shared_collection] --(1225)--> [970178]
   → SpiceDB: WriteRelationship(fact_collection:shared_uid, owner, user:A)

2. Grant access to User B
   → SpiceDB: WriteRelationship(fact_collection:shared_uid, viewer, user:B)
   → (or editor, depending on desired access level)

3. Move facts into the shared collection
   → Update collection_uid metadata on selected facts
   → Facts immediately visible to User B on next query

4. Share entities (if entity-level gating is active)
   → Create/select a shared entity collection
   → SpiceDB: WriteRelationship(entity_collection:shared_uid, viewer, user:B)
   → Add entity membership facts: [entity] --(1227)--> [shared_entity_collection]

5. Invalidate cached permissions for User B
   → Emit event to Portal → Portal refreshes User B's visibleCollections
```

The "move" operation (changing a fact's `collection_uid`) is lightweight — it's a metadata update, not a data copy. A fact belongs to exactly one fact collection at a time.

### Publishing vs. Sharing

| Operation | Mechanism | Reversibility |
|-----------|-----------|---------------|
| **Share** | Create ad-hoc collection, grant viewer/editor to specific users | Revocable — remove SpiceDB relationship |
| **Publish** | Move facts to a public collection (e.g., 1049 or a new "community" collection) | Effectively permanent — fact becomes visible to all users |

Both use the same collection + SpiceDB machinery. The difference is the target collection's visibility scope.

### SpiceDB Deployment

```bash
docker run -d \
  --name spicedb \
  --network systema-relica \
  -p 50051:50051 \
  -e SPICEDB_GRPC_PRESHARED_KEY="${SPICEDB_PRESHARED_KEY}" \
  -e SPICEDB_DATASTORE_ENGINE=postgres \
  -e SPICEDB_DATASTORE_CONN_URI="${SPICEDB_POSTGRES_URI}" \
  authzed/spicedb serve
```

SpiceDB uses its own PostgreSQL database (can share the same Postgres instance, different database). It exposes a gRPC API (port 50051) with Node.js client libraries available via `@authzed/authzed-node`.

### Integration Points

| Service | Role |
|---------|------|
| **Portal** | Resolves visible collections at session start via SpiceDB `LookupResources`. Caches on `ConnectedClient`. Passes collection sets to downstream services. Handles permission-change invalidation events. |
| **Archivist** | Enforces collection filtering on all query paths (GEL converter, direct queries, text search). On fact/entity writes, ensures collection assignment. Does NOT call SpiceDB directly. |
| **Shutter** | On user creation, triggers personal collection creation in Archivist and `owner` relationship in SpiceDB. Stores default collection UID in user settings. |
| **SpiceDB** | Source of truth for collection permissions. Queried at session start and on explicit permission changes. Not in the query hot path. |
| **Clarity** | Receives pre-filtered facts from Archivist. Semantic model assembly operates on already-visible data. No SpiceDB awareness needed. |

### Materialized Visibility (Optimization)

For production workloads where entity visibility subqueries become a bottleneck:

```sql
CREATE TABLE visible_entities (
    user_uid BIGINT,
    entity_uid BIGINT,
    PRIMARY KEY (user_uid, entity_uid)
);

CREATE TABLE visible_fact_collections (
    user_uid BIGINT,
    collection_uid BIGINT,
    PRIMARY KEY (user_uid, collection_uid)
);
```

Sync strategy:
- **On explicit share/unshare**: Synchronous — update SpiceDB + materialized tables in the same operation
- **On inherited permission changes**: Async via event — SpiceDB emits change, worker resolves affected users, updates tables
- **Acceptable staleness**: Seconds, not milliseconds, for early user base

With materialized tables, the entity visibility check becomes a simple join:

```sql
AND EXISTS (
    SELECT 1 FROM visible_entities ve
    WHERE ve.entity_uid = f.lh_object_uid
      AND ve.user_uid = $currentUser
)
```

This optimization is not needed on day one. Implement when entity visibility subqueries show up in query profiling.

### Bootstrap Procedure

When transitioning from ADR-016 (simple collection list) to SpiceDB:

```
1. Deploy SpiceDB, write schema
2. For each existing user:
   - Create fact_collection resource for their personal collection
   - WriteRelationship: owner
3. For each public collection:
   - Create fact_collection resource
   - WriteRelationship: viewer for all users (or use a wildcard/group)
4. Update Portal to resolve collections via SpiceDB instead of hardcoded list
5. Verify: user sees same data before and after cutover
6. Enable entity collection checks (new capability, not a migration)
```

## Alternatives Considered

### Option 1: Custom Authorization in PostgreSQL

- **Pros**: No external dependency, full control, can use Postgres RLS or application-level ACL tables
- **Cons**: Must build permission inheritance, group resolution, and caching from scratch. No audit trail. Permission computation in the query hot path or complex materialization logic to maintain.
- **Why rejected**: Reinventing a solved problem. SpiceDB provides the permission computation engine; we only need to feed it relationships and consume results.

### Option 2: Native Gellish Authorization (Graph-Internal Permissions)

- **Pros**: Semantically beautiful — permissions are just more facts. The same query engine evaluates knowledge and authorization. Self-describing, inspectable, queryable.
- **Cons**: Bootstrapping problem (checking permission to read permission facts). Performance — permission evaluation in every query's critical path. Must build consistency, caching, and invalidation from scratch. Years of engineering to do properly.
- **Why rejected**: Correct long-term vision, wrong short-term choice. SpiceDB provides an immediate, proven solution. The SpiceDB schema documents the permission model that would eventually be expressed as Gellish facts — making future migration straightforward.

### Option 3: OpenFGA (Alternative Zanzibar Implementation)

- **Pros**: Also Zanzibar-inspired, backed by Auth0/Okta, similar API model, uses a graph-based authorization model
- **Cons**: Less mature than SpiceDB for self-hosted deployments, different schema language (DSL vs. SpiceDB's Zed), smaller self-hosted community
- **Why rejected**: SpiceDB and OpenFGA are functionally equivalent for our use case. SpiceDB has a more established self-hosted story and the `authzed-node` client is well-maintained. Either would work; SpiceDB was chosen on ecosystem maturity for self-hosted deployment.

### Option 4: Keycloak / External IAM with Authorization

- **Pros**: Full-featured IAM with authorization policies, RBAC/ABAC, UI for permission management
- **Cons**: Heavyweight for our needs (we already have Shutter for authn), not relationship-based (can't express "collection membership implies visibility"), authorization model doesn't map naturally to graph structures
- **Why rejected**: Keycloak solves authentication + coarse authorization (role-based). Our problem is relationship-based authorization on graph collections. Wrong tool for the job.

## Lessons Learned

1. **Authorization is just another set of relationships**: The Zanzibar insight that maps directly to a knowledge graph platform — `object#relation@user` is structurally identical to a Gellish fact triple. Choosing ReBAC over RBAC/ABAC wasn't just pragmatic, it's philosophically aligned.
2. **Separate computation from enforcement**: SpiceDB computes permissions (complex graph traversal, inheritance, group resolution). PostgreSQL enforces them (simple `ANY()` predicate). Neither system does both, and the interface between them is just a set of UIDs.
3. **Session-scoped resolution is the key performance insight**: Permissions don't change mid-query. Resolving them once at session start and caching the result turns every subsequent query into a pure SQL operation with no authorization latency.

## Future Considerations

1. **Permission change propagation**: When User A shares a collection with User B, User B's cached `visibleCollections` is stale. Options: WebSocket event to trigger re-resolution, periodic refresh, or accept staleness until next login. Event-driven is preferred.
2. **Group/team permissions**: SpiceDB supports group membership natively. When team features are added, groups become intermediate entities: `user → member of → team → viewer of → collection`.
3. **Audit trail**: SpiceDB doesn't natively log permission checks. If audit requirements emerge, instrument the `LookupResources` calls in Portal or use SpiceDB's Watch API for relationship changes.
4. **Native graph migration**: If/when Gellish authorization is pursued, the SpiceDB schema is the specification. Each `definition` becomes an entity classification, each `relation` becomes a relation type, each `permission` becomes a derived relation. The migration is mechanical, not conceptual.
5. **Partial graph visibility UX**: When a recursive traversal crosses a visibility boundary, the user sees an incomplete subgraph. The UI should indicate that results may be filtered ("You may not have access to all related knowledge") rather than presenting the partial graph as complete.

## References

- [ADR-016: Collection-Based Multi-Tenancy](016-collection-based-multi-tenancy.md) — prerequisite, establishes the collection-as-boundary model
- [ADR-015: Refresh Token Rotation](015-refresh-token-rotation-session-management.md) — session lifecycle that this integrates with
- [Google Zanzibar Paper (USENIX ATC 2019)](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/) — foundational authorization model
- [SpiceDB Documentation](https://authzed.com/docs) — implementation of Zanzibar for self-hosted deployment
- [AuthZed Annotated Zanzibar Paper](https://authzed.com/zanzibar) — annotated version with implementation commentary
- [OpenFGA](https://openfga.dev/) — alternative Zanzibar implementation (considered, not chosen)
- [`@authzed/authzed-node`](https://github.com/authzed/authzed-node) — Node.js client for SpiceDB

## Decision

We adopt SpiceDB as the external authorization engine for collection sharing in Relica. SpiceDB models `fact_collection` and `entity_collection` resources with `owner`/`editor`/`viewer` roles. Permission resolution happens at session start via `LookupResources`, cached for the session lifetime, and consumed as SQL predicates by Archivist. Sharing is implemented as SpiceDB relationship writes plus collection metadata operations on facts/entities. This provides a proven, performant authorization layer without polluting the semantic graph, with a clear migration path to native Gellish authorization if desired.
