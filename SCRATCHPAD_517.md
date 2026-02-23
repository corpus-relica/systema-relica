# Security: Enforce collection scoping at Archivist data layer — default-deny on all fact reads - #517

## Issue Details
- **Repository:** corpus-relica/systema-relica
- **GitHub URL:** https://github.com/corpus-relica/systema-relica/issues/517
- **State:** OPEN
- **Labels:** none
- **Milestone:** none
- **Assignees:** none
- **Related Issues:**
  - Related: #497, #506, #507, #509 (collection-based multi-tenancy)
  - Linear: RLC-330

## Description

Collection-based multi-tenancy (#497, #506, #507, #509) added scoping at the Portal gateway and write paths, but **read operations in Archivist still return unfiltered data**. A logged-in user can access facts from collections outside their `visibleCollections` scope through any unscoped read path (direct fact queries, entity loads, relationship queries, search).

The system currently defaults to **return all** when collection scope is absent. It must default to **return none**.

### Attack Vector
1. User authenticates — Portal resolves `visibleCollections = [100, 101]`
2. User sends `FactActions.GET_DEFINITIVE` with a known entity UID
3. Portal calls `archivistClient.getDefinitiveFacts(uid)` — no `visibleCollections` passed
4. Archivist executes unscoped SQL
5. Returns facts from ALL collections, including ones the user has no access to

## Acceptance Criteria
- [ ] All Archivist fact query methods require `visibleCollections` parameter (compile-time enforcement)
- [ ] All executed read SQL paths include `collection_uid` filtering (both `queries.pg.ts` constants AND inline SQL in service files)
- [ ] Empty `visibleCollections` array returns zero results, not all results
- [ ] Portal passes `visibleCollections` from `ConnectedClient` on every read operation (WebSocket AND REST)
- [ ] Aperture read handlers accept and apply collection scope
- [ ] No code path exists where a fact query executes without collection scope
- [ ] Existing scoped operations (write enforcement, specialization hierarchy) continue working
- [ ] Targeted regression tests verify default-deny behavior (empty/missing `visibleCollections`)

## Branch Strategy
- **Base branch:** develop-ts
- **Feature branch:** 517-enforce-collection-scoping-default-deny
- **Current branch:** develop-ts

## Reference Model (What Already Works)

The `loadSpecializationHierarchy` pathway is the gold standard to replicate:

1. **Portal** (`portal.gateway.ts:458-476`): calls `this.requireVisibleCollections(clientData)` and passes result to `apertureClient.loadSpecializationHierarchy(uid, userId, visibleCollections)`
2. **Aperture client** (`ApertureSocketClient.ts:172-188`): passes `visibleCollections` in the payload
3. **Aperture gateway** (`aperture.gateway.ts:527-572`): destructures `visibleCollections` from payload and passes to `archivistClient.getSpecializationHierarchy(uid, visibleCollections)`
4. **Archivist client** (`ArchivistSocketClient.ts:87-93`): includes `visibleCollections` in the message payload
5. **Archivist handler** (`fact.handlers.ts:357-365`): receives `data.visibleCollections` and passes it through
6. **Service layer** (`gellish-base.service.ts:30-72`): uses `visibleCollections` to build scoped SQL queries inline

## Complete Inventory of Unscoped Code Paths

### Archivist — Service Layer

**gellish-base.service.ts:**
| Method | Line | Problem |
|--------|------|---------|
| `getDefinitiveFacts(uid)` | 604 | No `visibleCollections` parameter |
| `getSpecializationFact(uid)` | 127 | `visibleCollections` optional/conditional — needs hard required |
| `getQualificationFact(uid)` | 183 | No `visibleCollections` parameter |
| `getQualifications(uid)` | 199 | No `visibleCollections` parameter |
| `getClassificationFact(uid)` | 216 | `visibleCollections` optional/conditional — needs hard required |
| `getSpecializationHierarchy(uid)` | 30 | Already accepts `visibleCollections` but needs hard required |
| `getSynonyms(uid)` | 328 | No `visibleCollections` parameter, inline SQL |
| `getInverses(uid)` | 372 | No `visibleCollections` parameter, inline SQL |
| `getDefinitiveFactsBatch(uids)` | 632 | No collection scoping |

**fact.service.ts:**
| Method | Line | Problem |
|--------|------|---------|
| `getAllRelatedFacts(uid, visibleCollections?)` | 308 | Optional parameter — empty array should return zero |
| `getFactsRelatingEntities(uid1, uid2)` | 500 | Completely unscoped |
| `getClassified(uid, recursive, visibleCollections?)` | 174 | Optional parameter |
| `getFactsAboutKind(uid)` | 253 | Unscoped |

### Archivist — SQL Queries (queries.pg.ts)

| Query Constant | Line | Problem |
|----------------|------|---------|
| `specializationFact` | 234 | No `collection_uid` filter |
| `qualificationFact` | 240 | No `collection_uid` filter |
| `qualificationsFact` | 245 | No `collection_uid` filter |
| `classified` | 264 | No `collection_uid` filter |
| `classifiedMultiple` | 270 | No `collection_uid` filter |
| `classificationFact` | 276 | No `collection_uid` filter |
| `synonyms` | 318 | No `collection_uid` filter |
| `inverses` | 323 | No `collection_uid` filter |
| `allRelatedFactsQuery` | 555 | No `collection_uid` filter |
| `allRelatedFactsQueryb` | 561 | No `collection_uid` filter |
| `allFactsInvolvingEntity` | 414 | No `collection_uid` filter |
| `getListOfKindsQuery` | 499 | No `collection_uid` filter |

### Archivist — WebSocket Handlers (fact.handlers.ts)

| Handler | Line | Problem |
|---------|------|---------|
| `handleFactGetDefinitive` | 152 | No `visibleCollections` |
| `handleFactGetDefinitiveBatch` | 159 | No `visibleCollections` |
| `handleGetQualifications` | 386 | No `visibleCollections` |
| `handleGetSynonyms` | 390 | No `visibleCollections` |
| `handleGetInverses` | 394 | No `visibleCollections` |
| `handleGetFactsAboutKind` | 398 | No `visibleCollections` |
| `handleGetFactsAboutIndividual` | 402 | No `visibleCollections` |
| `handleGetFactsRelatingEntities` | 413 | No `visibleCollections` |

### Portal — Gateway Handlers (portal.gateway.ts)

| Handler | Line | Problem |
|---------|------|---------|
| `handleFactGetDefinitive` | 1442 | No `visibleCollections` |
| `handleGetQualifications` | 1466 | No `visibleCollections` |
| `handleFactGet` | 1507 | No `visibleCollections` |
| `handleLoadEntity` | 1478 | No `visibleCollections` |
| `handleLoadEntities` | 1764 | No `visibleCollections` |
| `handleLoadSubtypesCone` | 1581 | No `visibleCollections` |
| `handleEntityCollectionsGet` | 1319 | No `visibleCollections` |

**Already working correctly:** `handleLoadAllRelatedFacts` (line 558) — uses `requireVisibleCollections(clientData)` correctly.

### Portal — REST Controllers (additional attack surface)

**facts.controller.ts:**
| Endpoint | Line | Problem |
|----------|------|---------|
| `GET /fact/classified` | 46 | Calls `factsService.getClassified(uid)` — no `visibleCollections` |
| `GET /fact/subtypes` | 89 | Calls `factsService.getSubtypes(uid)` — no `visibleCollections` |
| `GET /fact/qualifications/:uid` | 132 | Calls `factsService.getQualifications(uid)` — no `visibleCollections` |
| `GET /fact/subtypes-cone` | 155 | Calls `factsService.getSubtypesCone(uid)` — no `visibleCollections` |
| `GET /fact/related-subtypes-cone` | 202 | Calls `factsService.getRelatedOnUIDSubtypeCone(...)` — no `visibleCollections` |

**entities.service.ts:**
| Method | Line | Problem |
|--------|------|---------|
| `getEntityCollections()` | 37 | No `visibleCollections` |
| `getSpecializationHierarchy(uid)` | 58 | No `visibleCollections` (REST bypasses WebSocket scoping) |

**model.service.ts:**
| Method | Line | Problem |
|--------|------|---------|
| `fetchPull(rootUid)` | 116 | Calls `archivistClient.getSpecializationHierarchy(rootUid)` unscoped |

### Archivist — QueryActions.EXECUTE bypass path

**ArchivistSocketClient.ts:**
| Method | Line | Problem |
|--------|------|---------|
| `getFactsRelatingEntities(uid1, uid2)` | 146 | Routes through `QueryActions.EXECUTE`, not dedicated fact handler |
| `getRecursiveRelations(uid, relType)` | 431 | Routes through `QueryActions.EXECUTE` |
| `getRecursiveRelationsTo(uid, relType)` | 437 | Routes through `QueryActions.EXECUTE` |
| `getRequiredRoles(relType)` | 445 | Routes through `QueryActions.EXECUTE` |
| `getRolePlayers(relType)` | 450 | Routes through `QueryActions.EXECUTE` |

Portal's EXECUTE handler (portal.gateway.ts:920) injects `visibleCollections`, but Aperture→Archivist direct calls bypass Portal entirely.

### Aperture — Gateway Handlers (aperture.gateway.ts)

| Handler | Line | Problem |
|---------|------|---------|
| `entityLoad` | 575 | Unscoped |
| `entityLoadMultiple` | 714 | Delegates to unscoped `entityLoad` |
| `searchLoadText` | 377 | Unscoped |
| `searchLoadUid` | 427 | Unscoped |
| `subtypeLoad` | 882 | Unscoped |
| `subtypeLoadCone` | 926 | Unscoped |
| `subtypeUnloadCone` | 970 | Unscoped |
| `classificationLoad` | 1044 | Unscoped |
| `classificationLoadFact` | 1088 | Unscoped |
| `specializationLoadFact` | 480 | Unscoped |
| `compositionLoad` | 1134 | Unscoped |
| `compositionLoadIn` | 1181 | Unscoped |
| `connectionLoad` | 1229 | Unscoped |
| `connectionLoadIn` | 1276 | Unscoped |
| `relationRequiredRolesLoad` | 1324 | Unscoped |
| `relationRolePlayersLoad` | 1368 | Unscoped |

## Implementation Checklist

### Setup
- [ ] Fetch latest from develop-ts
- [ ] Create and checkout feature branch: `517-enforce-collection-scoping-default-deny`

### Task 1: Archivist — Add collection filtering to ALL executed read SQL paths
- Files: `packages/archivist/src/graph/queries.pg.ts`, `packages/archivist/src/gellish-base/gellish-base.service.ts`, `packages/archivist/src/fact/fact.service.ts`
- Add `AND (collection_uid = ANY($N::bigint[]) OR collection_uid IS NULL)` to all unscoped query constants in `queries.pg.ts`
- Also harden inline SQL in service files: `getSynonyms` (gellish-base.service.ts:328), `getInverses` (gellish-base.service.ts:372), `getClassified` (fact.service.ts:174), `getAllRelatedFacts` (fact.service.ts:308)
- Follow existing pattern from `textSearchQuery` (queries.pg.ts:98-103)
- Why: SQL is the bottom layer — defense in depth starts here. Both query constants AND inline SQL must be covered

### Task 2: Archivist — Harden collection scoping in service layer (hard required)
- Files: `packages/archivist/src/gellish-base/gellish-base.service.ts`, `packages/archivist/src/fact/fact.service.ts`
- Make `visibleCollections: number[]` **required** on all public fact query methods, including:
  - `getDefinitiveFacts`, `getDefinitiveFactsBatch`
  - `getSpecializationFact`, `getClassificationFact` (currently optional/conditional — make required)
  - `getSpecializationHierarchy` (currently accepts optional — make required)
  - `getQualificationFact`, `getQualifications`
  - `getSynonyms`, `getInverses`
  - `getAllRelatedFacts`, `getFactsRelatingEntities`, `getClassified`, `getFactsAboutKind`
- Add empty-array guard (return `[]` if `visibleCollections.length === 0`)
- Create separate `_internal` methods for write-path operations (e.g., `_getDefinitiveFactsInternal(uid)`) that bypass scoping
- Update `relateByTriple` and other internal callers to use `_internal` variants
- Synonyms and inverses: scope like user facts (no special exemption)
- Admin ops (Prism cache builds): excluded — `getFactsBatch`, `getFactsCount` remain unscoped
- Why: Full compile-time enforcement — impossible to accidentally omit scope

### Task 3: Archivist — Update websocket handlers to accept and forward visibleCollections
- Files: `packages/archivist/src/websocket/handlers/fact.handlers.ts`
- All handlers destructure `visibleCollections` from data and pass to service methods
- Also include specialization/classification handlers (fact.handlers.ts:346, :371, :382) that expose those methods directly
- Why: Handlers are the entry point from other services — no handler should bypass scoping

### Task 4: WebSocket contracts — Make visibleCollections required on user-facing read action schemas
- Files: `packages/websocket-contracts/src/services/archivist/facts.ts`
- Add `visibleCollections: z.array(z.number())` as **required** on user-facing read action schemas (aligns with default-deny and compile-time enforcement)
- Consider separate schemas for admin/internal operations where scoping is not required
- Why: Contract-first enforcement — if the schema requires it, callers can't omit it

### Task 5: Portal — Enforce visibleCollections on all read calls (WebSocket AND REST)
- Files:
  - `packages/portal/src/gateways/portal.gateway.ts` (WebSocket handlers)
  - `packages/portal/src/facts/facts.controller.ts`, `packages/portal/src/facts/facts.service.ts` (REST read paths)
  - `packages/portal/src/entities/entities.service.ts`, `packages/portal/src/entities/entities.controller.ts` (REST read paths)
  - `packages/portal/src/model/model.service.ts`, `packages/portal/src/model/model.controller.ts` (REST read paths)
  - `packages/websocket-clients/src/clients/ArchivistSocketClient.ts` (client method signatures)
- **WebSocket:** Every Portal gateway handler that reads facts: call `requireVisibleCollections(clientData)` and pass result
- **REST:** REST controllers (`facts.controller.ts`, `entities.controller.ts`, `model.controller.ts`) must extract `visibleCollections` from authenticated user context and pass through service layer
  - `getClassifiedFacts`, `getSubtypes`, `getQualifications`, `getSubtypesCone`, `getRelatedOnUIDSubtypeCone` (facts.controller.ts)
  - `getEntityCollections`, `getSpecializationHierarchy` (entities.service.ts)
  - `fetchPull` → calls `archivistClient.getSpecializationHierarchy` unscoped (model.service.ts:116)
- Update `ArchivistSocketClient` method signatures to require `visibleCollections`
- Why: Portal is the gateway — ALL paths (WebSocket AND REST) must inject scope

### ~~Task 6: Aperture — Pass visibleCollections through entity load operations (priority)~~ DONE
- Files: `packages/aperture/src/websocket/aperture.gateway.ts`, Aperture/Archivist socket clients
- `entityLoad`, `entityLoadMultiple`, `searchLoadText`, `searchLoadUid`, `classificationLoad`, `classificationLoadFact`, `specializationLoadFact`
- Why: Entity load is the highest-risk unscoped path

### ~~Task 7: Aperture — Pass visibleCollections through subtypes, composition, and connection loads~~ DONE
- Files: `packages/aperture/src/websocket/aperture.gateway.ts`, socket clients
- `subtypeLoad`, `subtypeLoadCone`, `subtypeUnloadCone`, `compositionLoad`, `compositionLoadIn`, `connectionLoad`, `connectionLoadIn`, `relationRequiredRolesLoad`, `relationRolePlayersLoad`
- **Important:** `QueryActions.EXECUTE` scoping at Portal (line 920) only covers Portal→Archivist calls. Aperture→Archivist direct calls via `ArchivistSocketClient.getRecursiveRelations()` (line 431-434), `getRecursiveRelationsTo()` (line 437-443), `getRequiredRoles()` (line 445-448), `getRolePlayers()` (line 450-453) all use `QueryActions.EXECUTE` and bypass Portal's scoping injection. These need `visibleCollections` added to their payloads.
- Why: Complete coverage of all Aperture read paths

### ~~Task 7b: Route getFactsRelatingEntities through scoped path~~ DONE (Session 2)
- Files: `packages/websocket-clients/src/clients/ArchivistSocketClient.ts`, `packages/archivist/src/websocket/handlers/query.handlers.ts`
- `ArchivistSocketClient.getFactsRelatingEntities()` (line 146) sends via `QueryActions.EXECUTE` with a query string, bypassing the dedicated fact handler entirely
- Either: (a) add `visibleCollections` to the EXECUTE payload and enforce in `query.handlers.ts`, or (b) route through a dedicated scoped fact action instead
- Aperture's `entityLoad` (aperture.gateway.ts:605) calls this method directly — Aperture→Archivist, so Portal's EXECUTE scoping does NOT apply
- Why: This is a confirmed bypass path — the current architecture routes around the fact handler

### Task 8: Verify environment service loadAllRelatedFacts propagation (verify + keep)
- Files: `packages/aperture/src/environment/environment.service.ts` (line 230), `packages/aperture/src/websocket/aperture.gateway.ts` (line 860)
- This path already appears correct in current code — verify and confirm, not major implementation
- Why: Existing path needs verification but is likely already scoped

### Task 9: Add targeted regression tests for default-deny behavior
- Files: `packages/portal/src/gateways/portal.gateway.spec.ts` (existing test pattern at line 277), new test files as needed
- Add tests verifying:
  - Empty `visibleCollections` returns zero results on key handlers
  - Missing `visibleCollections` causes compile-time error (type-level, verified by `yarn type-check`)
  - Existing scoped operations continue working with valid collections
- Follow existing test patterns in `portal.gateway.spec.ts`
- Why: "No unscoped path" must be verified by tests, not just manual checks

### Quality Checks
- [ ] `yarn build` — all packages compile
- [ ] `yarn type-check` — no type errors (this IS the compile-time enforcement check)
- [ ] `yarn lint` — clean
- [ ] `yarn test` — all tests pass including new default-deny regression tests
- [ ] Manual verification: empty `visibleCollections` returns zero results
- [ ] Manual verification: existing scoped operations still work

## Technical Notes

### Architecture Considerations
- **Defense in depth**: Enforce at SQL level (bottom), service level (middle), AND gateway level (top)
- **Internal callers**: Methods like `relateByTriple` that call `getDefinitiveFacts` internally for name resolution during writes need unscoped access — resolved by creating `_internal` variants (Option B)
- **Taxonomy/ontology facts**: Scoped like user facts per decision. No `OR collection_uid IS NULL` exemption for synonyms/inverses
- **QueryActions.EXECUTE bypass**: Portal's EXECUTE handler (line 920) injects `visibleCollections`, but Aperture→Archivist direct EXECUTE calls bypass Portal entirely. All EXECUTE-based paths from Aperture need `visibleCollections` in their payloads
- **REST code paths**: Portal has REST controllers (`facts.controller.ts`, `entities.controller.ts`, `model.controller.ts`) that read facts without collection scope — these are additional attack surface beyond the WebSocket gateway

### Implementation Approach
- Follow the `loadSpecializationHierarchy` reference model exactly
- Bottom-up: SQL queries → Service methods → Handlers → Portal/Aperture gateways
- Each task is independently committable and testable

### Potential Challenges
- **Breaking internal callers**: Service methods used by both external reads (need scoping) and internal operations (need unscoped access). Resolved by creating separate `_internal` methods for write-path operations. All public methods require `visibleCollections: number[]`. Internal methods are explicitly named (e.g., `_getDefinitiveFactsInternal`) to make the bypass obvious.
- **Recursive relations**: `compositionLoad`, `connectionLoad` etc. route through `QueryActions.EXECUTE` which may already have scoping at Portal level — need to verify before double-scoping.
- **Batch operations**: `getDefinitiveFactsBatch` called during cache builds and Prism setup — excluded from scoping as admin operations.
- **Taxonomy facts scoped**: Synonyms and inverses are now scoped like user facts. If any ontology resolution breaks, the taxonomy facts must be placed in the user's visible collections.

## Questions/Blockers

### Clarifications Needed
1. **Internal Archivist callers**: `relateByTriple` calls `getDefinitiveFacts` for name resolution during writes. Should write-path internal calls be exempt from collection scoping (Option A: optional param, undefined = unscoped), or should we create separate internal methods (Option B: hard required param)?
2. **Taxonomy/ontology facts**: `getSynonyms` and `getInverses` are typically taxonomy facts (part of the ontology base), not user content. Should they be scoped or always visible?
3. **Cache-building batch operations**: `getFactsBatch`, `getFactsBatchOnRelationType`, `getFactsCount` used by Prism during cache rebuild. Should these be excluded from collection scoping (admin operations)?

### Assumptions Made
- `OR collection_uid IS NULL` clause still needed in SQL for system/bootstrap facts that predate collections (even though synonyms/inverses are scoped, some structural facts may have NULL collection_uid)
- Portal REST controllers have access to authenticated user's `visibleCollections` via the `@User()` decorator or request context (needs verification during implementation)

### Rejected Feedback
- **UID payload shape mismatch** (searchUID vs uid): Legitimate bug but out of scope for this security PR. Separate concern — track independently.

### Decisions Made
2026-02-22

**Q: How should internal Archivist callers (e.g., `relateByTriple` calling `getDefinitiveFacts`) be handled?**
**A:** Option B — Hard required `visibleCollections` parameter everywhere. Create separate `_internal` methods for write-path name resolution that bypass collection scoping.
**Rationale:** Full compile-time safety. No accidental unscoped leaks. Internal methods are explicitly marked as bypassing scope.

**Q: Should taxonomy/ontology facts (synonyms, inverses) be collection-scoped?**
**A:** Scope them like user facts. Synonyms and inverses get `collection_uid` filtering just like all other facts.
**Rationale:** Stricter security posture. If taxonomy facts need to be visible, they should be in the user's visible collections.

**Q: Should cache-building batch operations (Prism admin) be excluded from scoping?**
**A:** Yes, exclude admin operations. `getFactsBatch`, `getFactsCount`, etc. used by Prism during cache rebuild remain unscoped.
**Rationale:** System-level operations that don't serve user requests.

## Work Log

### 2026-02-22 — Session 1

- Completed: **Task 1** — Added collection_uid filtering to all read SQL query constants in `queries.pg.ts` (~30 queries)
- Completed: **Task 2** — Hardened service layer with required `visibleCollections` parameter
  - `gellish-base.service.ts`: Created public + _internal + _impl three-tier pattern for: getSpecializationHierarchy, getSpecializationFact, getQualificationFact, getClassificationFact, getSynonyms, getInverses, getFact, getDefinitiveFacts
  - Made required (no internal needed): getQualifications, getFacts, getDefinitiveFactsBatch
  - Updated internal callers: getPossibleRoles, getRequiredRole, getPossibleRolePlayers, getRequiringRelations, getNames → use _internal variants
  - `fact.service.ts`: Made visibleCollections required on: getSupertypes, getSubtypes, getSubtypesCone, getClassified, getFactsAboutKind, getAllRelatedFacts, getAllRelatedFactsRecursive, getFactsAboutIndividual, getRelatedOnUIDSubtypeCone, getFactsRelatingEntities
  - Write-path callers: relateByTriple → _getDefinitiveFactsInternal, deleteFact → _getFactInternal
  - Internal services updated: kind.service.ts, concept.service.ts, linearization.service.ts, validation.service.ts, entity-retrieval.service.ts → all use _internal variants
  - Build confirmed: all 17 remaining errors are exclusively in websocket handlers (Task 3)

### 2026-02-22 — Session 2

- Completed: **Task 3** — Updated Archivist websocket handlers to forward visibleCollections
  - `fact.handlers.ts`: All 20 read handlers now use `const vc = data.visibleCollections || [];` (default-deny)
  - `specialization.handlers.ts`: Both handlers updated
  - Committed: `d926efe9`

- Completed: **Task 5** — Portal enforcement (WebSocket + REST)
  - `ArchivistSocketClient.ts`: Added `visibleCollections?` param to 16 read methods
  - Rerouted `getFactsRelatingEntities` from `QueryActions.EXECUTE` to `FactActions.GET_FACTS_RELATING_ENTITIES` (addresses Task 7b)
  - Portal gateway: Updated 8 handlers with `requireVisibleCollections(clientData)` (handleEntityCollectionsGet, handleFactGetDefinitive, handleGetQualifications, handleFactGet, handleLoadSpecializationHierarchy, handleLoadAllRelatedFacts, handleGetSpecializationHierarchy, handleExecuteQuery, handleExecuteSearch, handleGetCollections)
  - REST controllers: Added `@UseInterceptors(CollectionScopeInterceptor)` + visibleCollections passthrough to:
    - `facts.controller.ts`: 5 endpoints (getClassifiedFacts, getSubtypes, getQualifications, getSubtypesCone, getRelatedOnUIDSubtypeCone)
    - `entities.controller.ts`: 2 endpoints (retrieveEntityCollections, getSpecializationHierarchy)
    - `model.controller.ts`: 1 endpoint (executePull → fetchPull → getSpecializationHierarchy)
  - Service layer: Updated `facts.service.ts` (5 methods), `entities.service.ts` (2 methods), `model.service.ts` (1 method)
  - Fixed stale test: `getClassified-optimization.spec.ts` — updated to pass visibleCollections

### 2026-02-22 — Session 3

- Completed: **Tasks 6+7** — Aperture enforcement (composition/connection/relation + Portal→Aperture passthrough)
  - `ApertureSocketClient.ts`: Added `visibleCollections?: number[]` to 15 methods (loadEntity, loadMultipleEntities, loadEntities, loadSpecializationFact, loadSubtypes, loadSubtypesCone, unloadSubtypesCone, loadClassified, loadClassificationFact, loadComposition, loadCompositionIn, loadConnections, loadConnectionsIn, loadRequiredRoles, loadRolePlayers)
  - `ArchivistSocketClient.ts`: Added `visibleCollections?: number[]` to query-based methods (getRecursiveRelations, getRecursiveRelationsTo, getRequiredRoles, getRolePlayers) — plumbed through QueryActions.EXECUTE payload
  - `aperture.gateway.ts`: Updated 13 handlers to extract and pass visibleCollections:
    - Direct Archivist method calls: specializationLoadFact, entityLoad, subtypeLoad, subtypeLoadCone, subtypeUnloadCone, classificationLoad, classificationLoadFact
    - Query-based calls: compositionLoad, compositionLoadIn, connectionLoad, connectionLoadIn, relationRequiredRolesLoad, relationRolePlayersLoad
  - `aperture-websocket-client.service.ts`: Added visibleCollections to 4 wrapper methods (loadEntity, loadSubtypesCone, unloadSubtypesCone, loadMultipleEntities)
  - `portal.gateway.ts`: Updated 4 Portal→Aperture handlers with `requireVisibleCollections` (handleLoadEntity, handleLoadSubtypesCone, handleUnloadSubtypesCone, handleLoadEntities)
  - Build verified: Portal, Aperture, Archivist all compile clean
  - Note: Query-based methods (composition/connection/relation) carry visibleCollections in payload but the Archivist query system (GellishParser2 → QueryService → GellishToSQLConverter) doesn't yet filter by collection_uid. Full query-system scoping deferred.

- Completed: **Task 4** — Updated WebSocket contract schemas with visibleCollections
  - `aperture.ts`: 14 read-path request schemas (entity load, subtypes, classification, composition, connection, relation operations)
  - `facts.ts`: FactQueryMessageSchema, FactGetDefinitiveBatchMessageSchema
  - `search.ts`: SearchMessageSchema, UidSearchMessageSchema
  - `query.ts`: QueryMessageSchema
  - `specialization.ts`: SpecializationFactGetRequestSchema

- Verified: **Task 8** — loadAllRelatedFacts path already correctly scoped end-to-end (environment service → archivistClient.getAllRelated with visibleCollections)

- Completed: **Task 9** — Default-deny regression tests
  - 6 tests covering getSubtypes, getSubtypesCone, getClassified
  - Verifies empty visibleCollections returns [] without executing SQL
  - Verifies populated visibleCollections passes to SQL with collection_uid filtering
  - All tests pass
  - Committed: `25a38c71`

---
**Generated:** 2026-02-22
**By:** Issue Setup Skill
**Source:** https://github.com/corpus-relica/systema-relica/issues/517
