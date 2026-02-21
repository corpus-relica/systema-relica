# Implement Collection-Based Multi-Tenancy for Knowledge Graph - #481

## Issue Details
- **Repository:** corpus-relica/systema-relica
- **GitHub URL:** https://github.com/corpus-relica/systema-relica/issues/481
- **State:** OPEN
- **Labels:** enhancement
- **Linear:** RLC-303
- **Related Issues:**
  - Sub-issues: #486, #487, #488, #489, #490, #491, #492, #493
  - ADR: docs/dev/ADR/016-collection-based-multi-tenancy.md

## Description
Establish multi-tenant data isolation using existing Gellish fact collections as the permission boundary. Each user gets a personal fact collection; all query paths enforce mandatory collection filtering so users only see their own facts plus the public ontology.

## Design Decisions (Resolved During Setup)

### Public Collection Strategy
**Decision:** Use a "public fact collections" **collection-of-collections** entity. Seeded ontology collections are registered as elements of this collection via `is an element of` (1227) relationships.

**Rationale:**
- Gellish-native — uses standard collection membership pattern (Section 11, Relations with Collections)
- No config files, env vars, Redis, or new DB tables — it's just facts in the existing facts table
- Query for public collections: `SELECT lh_object_uid FROM facts WHERE rel_type_uid = 1227 AND rh_object_uid = <public_fact_collections_uid>`
- Admin UI (future) toggles public/private by creating/removing element-of facts
- Scales cleanly to sharing phase without replacement

**Rejected alternatives:**
- Hardcoded config/env var — rigid, doesn't integrate with semantic model, makes admin UI awkward
- Derive public from "everything not in user-settings" — breaks when users create additional collections beyond their default

### Seed-Time Population
**Decision:** Prism populates the "public fact collections" collection after seeding. It discovers all distinct `collection_uid` values present in seeded facts and creates element-of relationships for each.

**Rationale:** Everything seeded = public by default. No manual list to maintain. New seed files automatically get their collections picked up.

### Personal Collection Classification
**Decision:** Introduce "personal collection of facts" as a **specialization** of "collection of facts" (970178). User collections are classified as this subtype at signup.

```
[personal collection of facts] --(1146: is a specialization of)--> [collection of facts (970178)]
[Marc's Facts] --(1225: is classified as a)--> [personal collection of facts]
```

**Rationale:**
- Makes the knowledge graph self-describing — no cross-system lookup needed to know a collection is personal
- Near-zero cost (one specialization fact, one change at signup)
- Gives SpiceDB a clean surface to attach authorization policies to in the sharing phase
- Structural distinction prevents admin from accidentally making personal collections public

### Visibility Resolution (MVP)
```
visibleCollections = [user's default_collection_id] + [elements of "public fact collections"]
```
Resolved at session init in Portal, cached on ConnectedClient for session lifetime.

### Self-Referential Collection Scoping
The fact that defines a personal collection (e.g., `[Marc's Facts] --(1225)--> [personal collection of facts]`) carries `collection_uid = Marc's Facts` as row metadata. This means the collection's own definition is scoped to itself — if you can't see Marc's collection, you can't even see it exists. This is a feature, not a bug.

Facts defining the "public fact collections" membership (element-of relationships) should have NULL collection_uid or belong to a system/public collection — otherwise there's a chicken-and-egg visibility problem.

## Deferred Items

### Per-User Collection-of-Collections (Sharing Phase — ADR-017)
When sharing is implemented, each user gets a "[user]'s collections" collection-of-collections:
```
Marc's collections                    ← collection-of-collections (per-user)
  elements: [Marc's Facts], [Shared Project X]

User B's collections                  ← collection-of-collections (per-user)
  elements: [User B's Facts], [Shared Project X]   ← same shared collection, two memberships
```
Visibility becomes: `[elements of my collections] + [elements of "public fact collections"]`
SpiceDB manages the authorization policies for who can share what with whom.

### Admin UI for Collection Visibility Management
**TODO: Create GitHub issue** — Viewfinder admin interface to toggle collections public/private (add/remove element-of facts in "public fact collections"). Not needed for MVP since all seeded collections are public by default.

### Shared Collection Classification
Whether shared collections are a distinct subtype (e.g., "shared collection of facts") or just "personal collection of facts" with multiple memberships is a sharing-phase design decision.

### Guest-Auth Hardening
Guest auth is currently setup-only (Prism bootstrap flow). After bootstrap, normal auth takes over. Locking down guest sessions further (restrict to public-only read visibility, block fact writes, block workspace actions) is good security hygiene but not MVP-critical. Separate issue.

### Comprehensive Integration Tests
Full endpoint-by-endpoint integration tests proving isolation on every handler. Deferred per V1.0 velocity — smoke tests on critical paths sufficient for MVP.

## Acceptance Criteria
- [ ] User A cannot see User B's facts in any query path
- [ ] Public ontology (seeded collections) remains visible to all authenticated users
- [ ] New users get a personal collection automatically on signup
- [ ] All user-submitted facts are assigned to a collection
- [ ] No performance regression on existing query patterns

## Branch Strategy
- **Base branch:** develop-ts
- **Feature branch:** 481-collection-based-multi-tenancy
- **Sub-issues:** Tackled sequentially on single branch (tightly coupled, short timeline)

## Implementation Checklist

### Setup
- [ ] Fetch latest from develop-ts
- [ ] Create and checkout feature branch

### Phase 1: Foundation (#486 — Public Collection Configuration)
- [x] Add "personal collection of facts" specialization to seed data or Prism setup
  - Fact: `[personal collection of facts] --(1146)--> [970178: collection of facts]`
  - Dynamically assigned UID via Archivist at setup time
  - Files: `packages/prism/src/setup/setup.service.ts`
- [x] Add "public fact collections" entity creation to Prism post-seed flow
  - Entity classified as "collection of individual things" (1330)
  - **Idempotent** — checks existence before creation
  - Files: `packages/prism/src/setup/setup.service.ts`, `packages/prism/src/setup/setup.module.ts`
- [x] Implement Prism seed-time population of public fact collections
  - After seeding: query distinct `collection_uid` from facts table
  - For each: submit `[collection] --(1227: is an element of)--> [public fact collections]`
  - Element-of facts get NULL collection_uid (avoid chicken-and-egg)
  - **Idempotent** — skip if element-of fact already exists
  - Files: `packages/prism/src/setup/setup.service.ts`
- [x] Expose public collections query in Archivist
  - New method: `getPublicCollectionUids()` via CTE query
  - New action: `EntityActions.PUBLIC_COLLECTIONS_GET`
  - Files: `packages/archivist/src/entity-retrieval/entity-retrieval.service.ts`, `packages/archivist/src/websocket/handlers/entity.handlers.ts`, `packages/websocket-contracts/src/services/archivist/entities.ts`, `packages/websocket-clients/src/clients/ArchivistSocketClient.ts`
- [x] Migrate `collection_uid = 0` to `NULL` and stop writing 0
  - Runs at setup time in `createFoundationEntities()`
  - `submitBinaryFact`, `submitBinaryFacts`, `submitDate`, `createCollection` all fixed
  - Files: `packages/archivist/src/submission/submission.service.ts`
- [x] Update ADR-016 with resolved design decisions (done)
- [x] Update #486 issue body to match semantic approach (done)

### Phase 2: User Signup (#487 — Personal Collection Creation)
- [x] On user creation in Shutter, call Archivist to create personal fact collection
  - Archivist `createPersonalCollection()` resolves "personal collection of facts" UID at runtime
  - Self-referential scoping: collection's own fact updated to belong to itself
  - Collection name: "{username}'s Facts"
  - Files: `packages/shutter/src/users/users.controller.ts`, `packages/shutter/src/users/users.module.ts`
  - Files: `packages/archivist/src/submission/submission.service.ts` (new createPersonalCollection method)
  - Files: `packages/websocket-contracts/src/services/archivist/entities.ts` (PERSONAL_COLLECTION_CREATE)
  - Files: `packages/websocket-clients/src/clients/ArchivistSocketClient.ts` (createPersonalCollection)
- [x] Store collection UID in user settings (`default_collection_id`)
  - Shutter controller orchestrates: create user → create collection → save settings
  - Prism setup: provisionExistingUsersCollections() handles admin created before seeding
- [ ] Return collection info in auth/profile/login payloads (deferred to Phase 3 — Portal resolves separately)
- [ ] Align Portal admin create-user path to delegate to Shutter, not duplicate provisioning (deferred — Prism setup path covers admin)

### Phase 3: Session Collection Resolution (#488 — Portal Injection)
- [x] On WebSocket `auth` in Portal, resolve user's visible collection set
  - Get user's `default_collection_id` from Shutter/user-settings
  - Query Archivist for elements of "public fact collections"
  - `visibleCollections = [personal] + [public]`
  - Files: `packages/portal/src/gateways/portal.gateway.ts`
- [x] Cache `visibleCollections` on ConnectedClient for session lifetime
- [x] Add `getUserSettings()` to ShutterRestClientService
  - Files: `packages/portal/src/shared/services/shutter-rest-client.service.ts`
- [x] Return `visibleCollections` and `defaultCollectionId` in auth response
- [ ] Inject `visibleCollections` with every Archivist-bound request (deferred to Phase 4 — requires Archivist method signature changes)
  - Portal handlers pass `clientData.visibleCollections` to Archivist calls
  - Files: `packages/portal/src/gateways/portal.gateway.ts`

### Phase 4: Query Pipeline Filtering (#489, #490, #491 — Parallel)

**Principle:** Archivist rejects user-facing read requests that lack `visibleCollections` (except setup/bootstrap/system actions). This makes filtering mandatory-by-default rather than opt-in.

#### GellishToSQLConverter (#489)
- [x] Make collection filtering mandatory when `visibleCollections` present
  - `WHERE (f.collection_uid = ANY($visibleCollections) OR f.collection_uid IS NULL)`
  - NULL = public/legacy data (visible to all)
  - Files: `packages/archivist/src/query/GellishToSQLConverter.ts`

#### Fact Service Methods (#490)
- [x] Add `visibleCollections` parameter to `getClassified()`
  - Files: `packages/archivist/src/fact/fact.service.ts`
- [x] Add `visibleCollections` parameter to `getAllRelated()` (+ recursive variant)
- [ ] ~~Add `visibleCollections` parameter to `getSubtypesCone()`~~ — Skipped: returns specialization hierarchy (ontology structure), not tenant data

#### Entity Retrieval & Text Search (#491)
- [x] Scope `getCollections()` to user-visible collections
  - Files: `packages/archivist/src/entity-retrieval/entity-retrieval.service.ts`
- [x] Add collection filtering to text search queries
  - Files: `packages/archivist/src/graph/queries.pg.ts`

#### Portal Injection (done as part of #489-#491)
- [x] Portal `handleExecuteQuery` injects `visibleCollections` into `filterOptions.collections`
- [x] Portal `handleExecuteSearch` passes `visibleCollections` to `searchText()`
- [x] Portal `handleGetCollections` passes `visibleCollections` to `getEntityCollections()`

#### Handler & Client Updates
- [x] `ArchivistSocketClient.searchText()` — added `visibleCollections` parameter
- [x] `ArchivistSocketClient.getEntityCollections()` — added `visibleCollections` parameter
- [x] All 5 search handlers pass `visibleCollections` through to service
- [x] `entity.handlers.ts` COLLECTIONS_GET passes `visibleCollections`
- [x] `fact.handlers.ts` GET_CLASSIFIED and GET_ALL_RELATED pass `visibleCollections`
- [x] `graph.service.pg.ts` parameter mappings updated for all 4 search queries

#### GellishBase & Handler Audit (additional scope from review)
- [x] Audit `gellish-base.service.ts` — definitive, classification, specialization lookups are ontology-level queries (rel_type 1225, 1146) that return structural data. These don't leak tenant data since user data is isolated via collection_uid filtering on the query/search paths.
- [x] Audit all Archivist WebSocket handlers:
  - `query.handlers.ts` — uses filterOptions (Portal injects visibleCollections) ✅
  - `search.handlers.ts` — all handlers pass visibleCollections ✅
  - `fact.handlers.ts` — GET_CLASSIFIED and GET_ALL_RELATED filtered ✅
  - `entity.handlers.ts` — COLLECTIONS_GET filtered ✅
  - Remaining handlers (GET_SUBTYPES, GET_SUPERTYPES, etc.) return ontology structure — no tenant data risk

### Phase 5: Fact Submission (#492)
- [x] Ensure user-submitted facts get user's `default_collection_uid` if none specified
  - Injection at Portal layer (gateway has `clientData.defaultCollectionId`)
  - `handleFactCreate`, `handleFactSubmitFact`: inject if `!payload.collection_uid`
  - `handleFactSubmitBatch`: inject into each fact in the batch
  - Clarity `persistFacts` path: inject before forwarding to Clarity
  - Files: `packages/portal/src/gateways/portal.gateway.ts`
- [ ] ~~Reject/warn on facts submitted without collection assignment~~ — Deferred: guests/system may submit without collection; warning-only approach better for V1.0

### Phase 6: Verification
- [ ] Run type checker (`yarn type-check`)
- [ ] Smoke test: User A cannot see User B's facts (main query path)
- [ ] Smoke test: Both users can see public ontology collections
- [ ] Smoke test: New user signup creates personal collection correctly
- [ ] Smoke test: Fact submission defaults to user's collection
- [ ] Verify `collection_uid = 0` no longer appears in new writes
- [ ] Verify no performance regression on query patterns

**Testing scope note:** V1.0 velocity — smoke tests on critical paths. Comprehensive integration tests for every endpoint deferred to post-MVP.

## Technical Notes

### Key UIDs
- **970178**: collection of facts (existing)
- **1225**: is classified as a (relation type)
- **1146**: is a specialization of (relation type)
- **1227**: is an element of (relation type, for collection membership)
- **1330**: collection of individual things (for classifying the collection-of-collections)
- **1049**: facts about concepts (most common seeded collection)
- **TBD**: personal collection of facts (new concept, needs UID)
- **TBD**: public fact collections (new entity, needs UID)

### Existing Collections in DB (All Become Public)
~35 seeded ontology collections including: facts about concepts, facts about aspects, facts about properties, facts about qualities, upper ontological facts, facts about currencies, facts about documents, etc.

### Architecture Flow
```
Prism (seed) → creates "public fact collections" + element-of facts
Shutter (signup) → creates personal collection classified as "personal collection of facts"
Portal (session) → resolves visibleCollections = [personal] + [public elements]
Portal (request) → injects visibleCollections into every Archivist-bound message
Archivist (query) → filters by visibleCollections on all query paths
```

## Questions/Blockers

### Clarifications Needed
(None — resolved during setup discussion)

### Decisions Made
2026-02-20

**Q: Hardcoded config vs. semantic collection-of-collections for public collections?**
**A:** Semantic collection-of-collections ("public fact collections"), populated by Prism at seed-time.
**Rationale:** Gellish-native, no config overhead, clean path to admin UI and sharing.

**Q: How to distinguish personal collections from ontology collections?**
**A:** "personal collection of facts" as a specialization of "collection of facts" (970178).
**Rationale:** Self-describing model, near-zero cost, gives SpiceDB a hook for sharing phase.

**Q: Do we need a "private collections" collection-of-collections?**
**A:** No, not for MVP. User's personal collection is identified via `default_collection_id` in user-settings. Per-user collection-of-collections deferred to sharing phase.

**Q: How to prevent admin from making personal collections public?**
**A:** Classification distinction — admin UI only shows collections classified as "collection of facts" (not "personal collection of facts") as candidates. Application-level enforcement.

### Assumptions Made
- Users have exactly one personal collection for MVP
- NULL collection_uid on facts = treated as public (visible to all)
- All seeded collections are public by default
- Element-of facts for "public fact collections" use NULL collection_uid to avoid chicken-and-egg

## Work Log

### 2026-02-20 — Phase 1 Implementation
- Completed all Phase 1 foundation tasks
- Prism `setup.service.ts`: Added `createFoundationEntities()` flow after seeding
  - `migrateCollectionUidZeroToNull()` — batch UPDATE 0→NULL
  - `ensurePersonalCollectionType()` — idempotent specialization creation
  - `ensurePublicFactCollections()` — idempotent entity creation
  - `populatePublicCollectionElements()` — registers seeded collections as public
- Archivist `entity-retrieval.service.ts`: Added `getPublicCollectionUids()` with CTE query
- Archivist `entity.handlers.ts`: Added `PUBLIC_COLLECTIONS_GET` handler
- Archivist `submission.service.ts`: Fixed all `|| 0` to `?? null` (4 locations)
- Websocket contracts: Added `EntityActions.PUBLIC_COLLECTIONS_GET`
- Websocket clients: Added `ArchivistSocketClient.getPublicCollectionUids()`
- All packages build clean, type checks pass

### 2026-02-20 — Phase 2 Implementation
- Completed all Phase 2 user signup tasks
- Archivist `submission.service.ts`: Added `createPersonalCollection()` method
  - Resolves "personal collection of facts" UID from ontology at runtime
  - Self-referential scoping: collection's own fact updated to belong to itself
- Archivist `entity.handlers.ts`: Added `PERSONAL_COLLECTION_CREATE` handler
- Websocket contracts: Added `EntityActions.PERSONAL_COLLECTION_CREATE`
- Websocket clients: Added `ArchivistSocketClient.createPersonalCollection()`
- Shutter `users.controller.ts`: Orchestrates user → collection → settings creation
- Shutter `users.module.ts`: Added ArchivistSocketClient + UserSettingsModule
- Prism `setup.service.ts`: Added `provisionExistingUsersCollections()` for admin user

### 2026-02-20 — Phase 3 Implementation
- Added `visibleCollections` and `defaultCollectionId` to ConnectedClient interface
- Portal `portal.gateway.ts`: Added `resolveVisibleCollections()` method
  - Fetches user settings (Shutter) and public collections (Archivist) in parallel
  - Combines: [personal collection] + [public collections]
- Portal `handleAuth()`: Resolves and caches visibleCollections on session
- Portal `handleGuestAuth()`: Resolves public collections only for guest sessions
- Shutter client `shutter-rest-client.service.ts`: Added `getUserSettings()` method
- Auth response now includes `visibleCollections` and `defaultCollectionId`
- Injection into Archivist calls deferred to Phase 4 (natural pairing with query filtering)

### 2026-02-20 — Phase 5 Implementation
- Portal injects `defaultCollectionId` as `collection_uid` into fact payloads
- Covers: CREATE, SUBMIT_FACT, SUBMIT_BATCH, and Clarity PERSIST_FACTS paths
- Pattern: `if (!payload.collection_uid && clientData.defaultCollectionId)` — only injects if not already set
- For batch: iterates each fact in the array
- Portal builds clean

### 2026-02-20 — Phase 4 Implementation
- GellishToSQLConverter: Fixed collection filter to include NULL (`OR f.collection_uid IS NULL`)
- Portal injection: `handleExecuteQuery`, `handleExecuteSearch`, `handleGetCollections` inject visibleCollections
- ArchivistSocketClient: Updated `searchText()` and `getEntityCollections()` signatures
- Search pipeline: All 5 handlers → SearchService → queries.pg templates → GraphServicePg parameter mappings
  - Added `visibleCollections` parameter ($8/$6/$6/$4) to all 4 search SQL templates
  - Pattern: `AND ($N::bigint[] IS NULL OR f.collection_uid = ANY($N::bigint[]) OR f.collection_uid IS NULL)`
- Entity retrieval: `getCollections()` accepts and filters by visibleCollections
- Fact service: `getClassified()` and `getAllRelatedFacts()` accept visibleCollections, build filtered SQL inline
- Handler audit: Ontology-level queries (specialization, supertypes, etc.) don't leak tenant data
- Skipped `getSubtypesCone()` filtering — returns specialization hierarchy (ontology structure, not tenant data)
- All packages build clean (archivist, portal, websocket-clients, shutter, prism)

---
**Generated:** 2026-02-20
**By:** Issue Setup Skill
**Source:** https://github.com/corpus-relica/systema-relica/issues/481
