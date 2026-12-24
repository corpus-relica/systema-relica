# SERVICE: ARCHIVIST - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: archivist
- **Package Path**: packages/archivist/
- **Namespace**: @relica/archivist
- **Primary Role**: Data persistence and knowledge graph operations
- **Mental Model**: "The Librarian" - Manages all knowledge storage, retrieval, and graph operations

## INTEGRATION POINTS
- **WebSocket Actions**: 
  - FactActions.SUBMIT_FACT -> src/websocket/handlers/fact.handlers.ts:handleSubmitFact
  - FactActions.SUBMIT_BATCH -> src/websocket/handlers/fact.handlers.ts:handleSubmitBatch
  - FactActions.VALIDATE_BATCH (`fact:validateBatch`) -> src/websocket/handlers/fact.handlers.ts:handleFactValidateBatch — a dry run of SUBMIT_BATCH (#1105): the same name fill-in and validation (`FactService.checkBatch`, shared with SUBMIT_BATCH and the method dry runs' verdict, #1265), on copies; nothing written, no UID reserved; the payload must carry the caller's `visibleCollections`; a rejection is data, `{valid, message, validationErrors}`, in submit's own words
  - FactActions.GET_POSSIBLE_ROLE_PLAYERS (`fact:getPossibleRolePlayers`) -> src/websocket/handlers/fact.handlers.ts:handleGetPossibleRolePlayers — the kinds that can play a role, from grants in the caller's collections (#1246; the payload must carry `visibleCollections`). The one walk is `GellishBaseService.getPossibleRolePlayers` (scoped) / `_getPossibleRolePlayersInternal` (validation only): the role's cached lineage, nearest first, the first level with any grant of 5343 or its subtypes (Gellish 2020, #16; the subtypes from the cache cone), one query; each grant is oriented by its phrase (`FactNames.relationWordings` + `roleOneOnLeft`: the library's "is by definition a role of a" is role first, Relica's player first) and answered player LH, granting level RH. Required roles are 5944/5945 (`getRequiredRole1/2`, `getEffectiveRequiredRoleFacts`, `getRequiringRelations`), and Submit's check refuses, naming the relation, a fact whose relation has none (1990, 4940)
  - MethodActions.DRY_RUN_SCRIPT (`method:dry-run-script`) -> src/websocket/handlers/method.handlers.ts:handleMethodDryRunScript — a list of method calls dry-run as one run (#1264; see Method scripts)
  - SearchActions.GENERAL_SEARCH -> src/websocket/handlers/search.handlers.ts:handleGeneralSearch
  - SearchActions.HYBRID (`search:hybrid`) -> src/websocket/handlers/search.handlers.ts:handleHybridSearch — ranked trigram search over every name, one hit per thing (#959; see Name search)
  - QueryActions.EXECUTE_QUERY -> src/websocket/handlers/query.handlers.ts:handleExecuteQuery
  - EntityActions.LOAD_ENTITY -> src/websocket/handlers/entity.handlers.ts:handleLoadEntity
  - KindActions.LOAD_KIND -> src/websocket/handlers/kind.handlers.ts:handleLoadKind
  - LineageActions.GET_CORE_SAMPLE (`lineage:get-core-sample`) -> src/websocket/handlers/lineage.handlers.ts:handleLineageGetCoreSample — the core sample (`LinearizationService.getCoreSample`): the facts of ONE relation (exact UID, no cone) with the kind or one of its supertypes on EITHER end (#1251, `factsOnEitherEndQuery`), each kind read once, top of the hierarchy first, the kind's own last (#1201), each fact once, in the caller's collections (an empty list sees nothing, #1173). It decides no roles: the caller reads which end plays which role from the fact's phrase (Clarity2 `domains/kind-grants.ts`, #1248), so it gets the library's backward-stored grants (system architecture > 5738 > system) and facts in which the kind plays role 2 (coal > 5343 > fuel, sampled for fuel)
- **REST Endpoints**: none. `app.module.ts` registers no controllers, so Swagger at /api is empty; every operation goes through `ArchivistGateway` (`src/websocket/archivist.gateway.ts`)
- **Dependencies**: PostgreSQL (knowledge graph, user data), Redis (caching); NOUS, optionally, for embeddings (#962: `src/embedding/`, `EmbeddingClient.embed(texts, inputType)`, its only call to another service). The client never throws: `ok: false` with `unavailable | not_configured | invalid | provider_error` means "fall back to trigram". It answers `unavailable` at once when NOUS isn't connected (the base socket client's offline queue is bypassed: it has no timeout and floods NOUS on reconnect), and after a failure that might pass (NOUS down, a provider error or timeout, no key) it stops asking for 30 s, then lets one probe through; a request NOUS refused as `invalid` starts no pause. During the pause it answers `unavailable`, or `not_configured` again when that was the failure (#74), so a backfill started then fails at once instead of waiting out the pause; search, placement and the refresh read no reason but `invalid`. Archivist builds without `strictNullChecks`, so callers test a result with `isEmbedFailure`: `if (result.ok)` doesn't narrow there. `yarn workspace @relica/archivist embed:probe [--watch 5]` checks it live
- **Dependents**: Portal (API gateway), Clarity (semantic mapping), Aperture (media processing)
- **Data Stores**:
  - PostgreSQL: Primary knowledge graph storage, user accounts, environments, sessions
  - Redis: Query caching and performance optimization

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: src/main.ts:bootstrap() (line 7)
- **Gateway**: ArchivistGateway: src/websocket/archivist.gateway.ts (every socket route; a handler method without a route here is never called)
- **Key Services**: 
  - FactService: src/fact/fact.service.ts
  - GraphServicePg: src/graph/graph.service.pg.ts (pool, transaction scopes)
  - QueryService: src/query/query.service.ts:QueryService
  - CacheService: src/cache/cache.service.ts:CacheService
- **WebSocket Handlers**: 
  - facts/submit-fact -> src/websocket/handlers/fact.handlers.ts:handleSubmitFact
  - search/general -> src/websocket/handlers/search.handlers.ts:handleGeneralSearch
  - search:hybrid -> src/websocket/handlers/search.handlers.ts:handleHybridSearch
  - stats:get / stats:run-sweep -> src/websocket/handlers/stats.handlers.ts (#1043)
  - query/execute -> src/websocket/handlers/query.handlers.ts:handleExecuteQuery
  - entity/load -> src/websocket/handlers/entity.handlers.ts:handleLoadEntity
- **Database Models**: TypeORM entities in individual service directories
- **Types/Interfaces**: 
  - WebSocketTypes: src/websocket/types/websocket.types.ts
  - QueryDTO: src/query/queryString.dto.ts
  - SubmissionDTO: src/submission/submission.dto.ts

## DEVELOPMENT PATTERNS
- **Common Operations**: 
  - Fact Submission: Use FactActions.SUBMIT_FACT with proper fact schema validation
  - Knowledge Search: SearchActions.GENERAL_SEARCH for natural language queries
  - Graph Traversal: QueryActions.EXECUTE_QUERY with Gellish query language
  - Entity Loading: EntityActions.LOAD_ENTITY for specific node retrieval
- **State Management**: Stateful service with a PostgreSQL connection pool (20) and a Redis connection
- **Error Handling**: NestJS exception filters with standardized error responses
- **Testing Approach** (#1048):
  - `yarn test`: unit specs only. `*.e2e.spec.ts` / `*.integration.spec.ts` are excluded.
  - `yarn test:e2e`: E2E and integration specs, serial (`--runInBand`, 512 MB heap). **Each spec file runs on its own throwaway clone** and never touches the dev database or the dev Redis index:
    - Template: `relica_seeded`, a `pg_dump` of the dev DB, locked against connections, plus a copy of dev Redis db0 in index 14. It's rebuilt automatically when `db/init.sql` or `db/migrations/*.sql` change. Force a rebuild with `yarn e2e:template --refresh`; check it with `--status`.
    - **The template holds text UIDs** (#29), as `db/init.sql` does: it is built only from a text install, and the build stops when the dump's `facts.fact_uid` isn't text (`requireTextUids`). `fact-history-schema.e2e.spec.ts` checks a clone against a fresh install from `db/init.sql`, columns, collations, indexes and view, and runs `docs/dev/text-uid-schema.check.sql` on both. A schema migration reaches the clones only once it is applied to dev.
    - Per file: `CREATE DATABASE relica_test_* TEMPLATE relica_seeded`, and Redis index 15 re-copied from 14. Both are dropped after the file (about 0.5 s). A full run takes about 1 minute.
    - One run at a time: an advisory lock on the `relica_e2e` admin DB. Clones left by an interrupted run are swept at the next start.
    - **The specs and content checks expect the Gellish 2020 library** (#16–#22). Until dev is reinstalled, its 2012 template fails the ones that read 2020's relations, names and numbers (core-sample, placement, the role checks …). To run them against a fresh 2020 install on another server:
      - `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER` and `POSTGRES_PASSWORD` name that server; `E2E_SOURCE_DB` is the install's database; `E2E_REDIS_URL` its Redis, with the install's taxonomy caches in index `E2E_SOURCE_REDIS_DB` (default 0; build them with `taxonomy:rebuild` against the install).
      - Then `yarn e2e:template --refresh`: the template's hash doesn't include the source database, so without `--refresh` a template built from another source is reused, with no error.
      - Run **one spec file per Jest process** (`yarn test:e2e <file>`, one after another; the same for `content:check:fast <file>`). On the 2020 library several files in one process run out of memory at 512 MB (#13), while every file fits alone, `placement.e2e` included (#22).
      - On a fresh 2020 install from the seeds (#22), every E2E file and content check passes except `pull-push.roundtrip.integration` (#48) and the content checks `tort-evidentiary-methods` and `say`'s two tests in `document-import-methods` (#47). The `docs/dev/*.check.sql` files print 0 rows there.
  - Specs connect only through `test/e2e/harness.ts` (`e2ePool`/`e2eRedis`), which refuses anything but the file's clone.
  - Specs create fixtures through `FactService.submitBinaryFacts` (`mintKind`/`mintIndividual`/`insertFacts`), so cache maintenance is exercised. No cleanup is needed.
  - `src/__tests__/e2e-isolation-policy.spec.ts` rejects raw `INSERT/DELETE ... facts`, hand-written Redis keys, manual cache writes and connection literals in E2E specs.
  - Key files: `test/jest-e2e.json`, `test/e2e/{template,global-setup,global-teardown,clone-environment,setup-file,harness}.ts`.
- **Taxonomy caches** (#1047): `rlc:entity:<uid>:lineage` (list) and `rlc:entity:<uid>:subtypes` (set) mirror the 1146/1726 facts and are **correct by construction**.
  - Invariant:
    - for every lh X of a 1146/1726 fact, `lineage(X) = calculateLineage(X)` (X first, then its C3-ordered ancestors, unscoped; see "Kinds C3 can't order" below);
    - no other entity has a lineage key;
    - `subtypes(A) = { X : A ∈ lineage(X), X ≠ A }`.
  - Every write that creates, deletes or changes a 1146/1726 fact calls `CacheService.reconcile(uids)` **after COMMIT**, with the lh of the affected facts (old and new side):
    - `submitBinaryFact(s)`, `relateByTriple` (fact batches moved from `SubmissionService` to `FactService` in #1263);
    - `deleteFact` (DSL `deprecate:`, `unrelate`), `EntityService.deleteEntity`, `deleteCollection`, `emptyCollection`;
    - `upsertFact(sBatch)` (every fact update, #1051), via `taxonomyChange(before, after)`.
    - `reconcile` recomputes those entities and writes only what changed: each entity's lineage and its subtypes membership diff. It recomputes the subtree below an entity **only when that entity's lineage actually changed** (a descendant's lineage depends only on its ancestors'). It never throws.
    - A new write path that touches 1146/1726 facts must call it too.
  - Inside a transaction scope (a method dry run, #1046, or a real invoke, #1054), `reconcile` writes to a per-scope overlay that `lineageOf`/`allDescendantsOf`/`hasSubtype` read over Redis, so later steps see earlier taxonomy changes. Redis itself is written only after a committing scope's COMMIT: one `reconcile` of every entity the scope touched, from committed Postgres. A dry run or a rollback never writes it.
  - `src/cache/taxonomy-invariant.ts` `checkTaxonomyInvariant(uids, …)` checks the invariant for given entities. The E2E specs use it.
  - **Surgical psql patch** to 1146/1726 facts: run `yarn workspace @relica/archivist taxonomy:reconcile <uid…>` with the lh of every fact you touched. This is the WS action `taxonomy:reconcile`.
  - **Bootstrap** (after a seed or snapshot restore) and **one-time cleanup**: run `yarn workspace @relica/archivist taxonomy:rebuild`, or Prism setup / the rebuild button. These run the `taxonomy:rebuild-start` job, polled through `taxonomy:rebuild-status`, in `TaxonomyRebuildService`:
    - it computes every lineage with the same code, writing nothing, and fails the job on any query error;
    - it writes lineages, then swaps each subtypes set in;
    - it removes keys nothing implies.
    - Entities whose hierarchy has a cycle get no lineage and no key, and are reported as `c3Errors`; kinds ordered by the fallback below are reported as `c3Fallbacks` (the rebuild's status and its last-rebuild record, reconcile's summary, Prism's log, the dashboard card). Only `c3Errors` make the dashboard's last-rebuild check warn.
    - It takes about 24 s on dev-sized data. Not for routine repair; writes made during a run can be overwritten.
- **Kinds C3 can't order** (#46, `src/linearization/fallback-lineage.ts`): Gellish gives a kind a SET of supertypes, and their order is Relica's (`orderParents`: category, longest route from the root, defining fact UID, #1059). C3 also needs every parent's own lineage to agree on the order of the ancestors they share; when two disagree, c3-linearization answers "cannot find C3-linearization", and `LinearizationService` uses `fallbackLineage` instead (`lineageWithOrder` says which order it used):
  - the kind first, and every ancestor after all of its subtypes among the kind's ancestors;
  - among the ancestors that may come next, the one a depth-first walk from the kind through the ordered parents meets first, so the nearest, category-first parent's chain comes first and the kind's first quintessential root is its category, as with C3;
  - deterministic: it reads only the ordered parents.
  - It gives up C3's monotonicity (a kind's lineage keeping each parent's own order), which matters only when one method name is mounted on two of the kind's ancestors. Lineages C3 can build are unchanged, and a cycle ("circular dependency found") still throws `LineageC3Error`.
  - On a fresh Gellish 2020 install, 19 of 72,781 kinds: 4838 qualitative bounding of an aspect and three below it, 1772 positioning in a property space and three below it (including the positionings `placeIn` writes), and 11 equipment kinds (crystalliser, cyclone separator, distillation column and their subtypes).
- **Entity embeddings** (#963): `entity_embeddings` (migration 008) holds one embedding per thing, `vector(1536)` with an HNSW cosine index, plus the model id and a hash of the text it was made from. `search:hybrid` reads it for meaning matches (#965, under Name search); writes keep it fresh (#964, below).
  - Text (`src/embedding/embed-text.ts` `composeEmbedText`): `name (other names): full definition`, or `name (other names): is a <parents>` without one; up to 8 names from the 1980 family (a symbol and its full name both count); 2000-char cap; sha256 per text. The parts come from `embedTextPartsQuery`, which reads **public and global facts only**, so a private synonym on a library kind never shapes a vector other users search; a thing with no public or global defining fact reads the collections its defining facts are in.
  - Which things: the lh of every 1146/1225/1726 fact, minus what `search:hybrid` never fuzzy-matches (`src/search/never-fuzzy.ts`, shared): date UIDs, individuals of temporal kinds, values of number kinds. About 26,700 on dev.
  - `EmbeddingBackfillService` (`src/embedding/embedding-backfill.service.ts`, module `EmbeddingBackfillModule`) runs as a job: `embeddings:backfill-start` (scope: whole corpus, `collectionUid`, or `uids`; `force`), polled through `embeddings:backfill-status`. CLI: `yarn workspace @relica/archivist embeddings:backfill [--collection <uid> | --uids a,b] [--force]` / `embeddings:status`. Prism setup runs it after the taxonomy caches and never fails on it.
    - A preflight embed checks NOUS, its key and the 1536 dimensions. No key (`not_configured`, from NOUS or from the client's pause) fails the job at once and drops every backfill queued behind it (#74): they could do nothing either, and each one starting after the failure overwrote the `error` that Prism's setup waits for, so a keyless seed's 76 collection backfills kept setup on "Building entity embeddings..." for 37 minutes. `embeddings:backfill` fills the table once a key is set. A job that gives up waiting for NOUS drops the queue too (#76, below). A job failing for any other reason leaves the queue as it was.
    - It walks things in UID order (500 per page) and embeds, 256 per call, only rows whose text hash or model changed; a new model re-embeds everything. A full run that reaches the end removes rows of things that are gone.
    - NOUS unavailable (the first call after Archivist boots, or the client's 30 s cooldown): status `waiting`, the same call retried every 5 s; what was written stays. NOUS answering again within 5 minutes lets the job carry on with its queue kept. After 5 minutes the job gives up (`GaveUpWaiting`, marked where the wait runs out, in the preflight or in the middle of the walk), ends in `error` and drops every backfill queued behind it (#76): with NOUS stopped, a seed's 76 collection backfills would otherwise each wait their own 5 minutes, about 6 hours before Prism's setup could skip the step. `embeddings:backfill` fills the table once NOUS is back. A backfill queued or started after the give-up is a new job and waits its own 5 minutes; during a seed that happens only when the taxonomy build outlasts the first wait, so setup waits two budgets at most. A batch NOUS refuses as `invalid` counts as failed and the run carries on.
    - It writes a row only if the row still holds the hash it read with the text, and a full run prunes only rows written before it started, so it never undoes the refresh below. `queue()` runs a backfill after the current one (the refresh's collection backfills), and a scope already waiting isn't queued twice; `start()` reports a running job instead. "Written before it started" is read on the database's clock (`now()`), the one `updated_at` comes from.
  - Write-path refresh (#964): `EmbeddingRefreshService` (`src/embedding/embedding-refresh.service.ts`) keeps rows in step with writes, off the write's path.
    - Write paths announce committed changes on `ThingChangeBus` (`src/events/thing-change-bus.service.ts`: creations, edits, renames, collection updates), next to their taxonomy `reconcile`; deletions come from `DeletionEventBus`. Inside a transaction scope both wait for its COMMIT (`deferToCommit`), so a dry run or a failed invoke announces nothing. A new write path that changes names, definitions or defining facts must announce on one of them, or its things stay stale until a backfill. The `reconcile` calls are the right places but not the right filter: they see only 1146/1726, and a synonym, a classification or a definition edit changes a text too.
    - Which things a change re-words: `src/embedding/affected-things.ts` (a defining fact's, symbol's or self-naming fact's left side; an edit's before and after when a column the text reads changed, a collection move included; a deleted entity and what it defined). A rename adds the things the entity defines, whose text may say "is a <its name>".
    - Changes are collected for 1.5 s (at most 10 s), then each thing is re-read with the backfill's builder (`src/embedding/embed-sync.ts`, shared) and compared with its stored hash: only changed texts reach NOUS, a burst costs a few calls, and a thing no longer embeddable loses its row. At most 5,000 things wait; beyond that they're left to the next backfill.
    - NOUS unavailable, unconfigured or refusing: logged, rows left stale until the next backfill; no retries.
    - A collection joining or leaving "public fact collections" (a global 1227 fact) changes what its things' texts read: the refresh queues that collection's backfill.
    - `EMBEDDINGS_REFRESH=off` turns it off.
    - Not covered: the Prism seed and direct SQL (the post-seed backfill and `embeddings:backfill` cover them).
    - One job at a time; a write made during a run can be overwritten by the run's older text.
- **Who may change a fact** (#1051, `src/fact/update-access.ts`): `FactService.upsertFact` is the one fact update (WS `fact:update`, `fact:upsert`, `fact:upsertBatch`, `push:persist`'s existing facts, method authoring), and it decides from the caller description Portal sends (`callerScope`; `null` only in-process, after a handler's own check) before writing anything.
  - The rule is the delete rule (`classifyDeleteAccess`, #1045) on the fact's STORED collection: a user changes facts in the collections they may write (default and owned, #1288), an admin in any collection they see and global (0/NULL) facts. A fact in a collection the caller can't see answers "Fact N not found", like a missing one; one they may not change throws `UpdateDeniedError` (`UPDATE_DENIED_MESSAGE`).
  - A `collection_uid` that differs from the stored one is a MOVE, and the target must pass the same rule, so only admins make a fact global (stored NULL). The stored collection sent back (a draft round trip, 0 for NULL) is no move; an absent `collection_uid` leaves the fact where it is.
  - Only real columns of the stored row are written (`columnsToWrite`), never `fact_uid`, `updated_at` or a sent `collection_name` (named from the UID on a move); a change that writes nothing returns the stored row and announces nothing.
  - `upsertFactsBatch` and `push:persist` check every update first (`assertUpdatesAllowed`), so a denial refuses the whole request with nothing written. The wire handlers refuse a payload without `callerScope`.
  - Not covered by it, and scoped on their own: `renameEntity` (#1074) and `updateCollection` (#1072).
- **Every write of facts goes through one check, and it asks four things, in this order**: may the caller store it in this collection; may they publish what it would publish; may they define what it would define (next item); do they see everything it names. `FactService.assertCreatesAllowed` asks all four of a create, before any UID is reserved, and the update path (`upsertFact`, `assertUpdatesAllowed`) asks the last three after its own access rule. A handler that then describes a fact (`fact:submitBatch`) asks the first three with `assertMayStore`, and the check itself answers the fourth per fact. `src/__tests__/write-check-policy.spec.ts` fails on a write of facts that skips the check, and on a `null` scope that isn't listed there with its reason.
  - **What a fact names** (`src/fact/visibility-access.ts` `NAMED_COLUMNS`): both sides, the relation, both roles, the unit, both contexts and the language. Not who wrote or proposed it (`author_uid`, `creator_uid`): a person is defined only in their own private collection, so nobody could record what someone else proposed. Not its collection either, which the first question covers.
  - **A caller sees a thing** when one of its own defining facts (1146, 1225, 1726, the thing on the left) is global, in a public collection or in one of theirs. A private fact about it, or a private name, doesn't make a thing seen. Public collections count whatever list the caller sent (`seenBy`).
  - **Everyone sees** "anything" (730000), calendar days and numbers, which their UIDs define (`universalNameOf`). **New in this write**, so not asked about: temporary UIDs in the columns the route makes new things in, UIDs the running method minted, those `push:persist` allocated, and the thing an attach repairs.
  - **An update** is asked only about UIDs the stored fact doesn't already name, so swapping its sides, or editing its text, always passes. Facts written before this rule keep working. The exception is an update that makes a definition: both its ends are asked about, since the next rule says nothing about an entity the caller can't see.
  - **The answer** is `<uid> is unavailable` (`unavailableMessage`), the same for a hidden thing, one with no definition and one that doesn't exist. It is not a denial: Portal answers 422, or a bad request on a socket. `fact:submitBatch` and `fact:validateBatch` answer it as data, per fact, and say nothing else about that fact.
  - **Names follow the same rule**: the names a refusal lists, the names a write fills in, a method's names and `findOrNew` come only from facts the caller sees.
  - A `null` scope (method definitions, fixtures) skips all four.
- **Who may define an entity** (`src/fact/definition-access.ts`, #178, ADR-030): a fact of exactly 1146, 1225 or 1726 defines its left side, X, and rests on its right side, P. The caches, method dispatch and the category checks read those facts from every collection, so a private one about a public entity would change it for everyone.
  - **Public** means global or in a public collection. X is public when one of its definitions is, before or after the write; or when nothing defines it and a public defining fact builds on it (what an attach repairs). P is public when one of its definitions is, or when it is "anything", a day or a number.

    | X | The fact goes in | Refused unless |
    |---|---|---|
    | new, or private | a private collection | the caller may change every definition X has |
    | new, or private | a public collection, so X becomes public | the same, X's other definitions are public, and P is public |
    | public | a private collection | never allowed |
    | public | a public collection | the caller may change every public definition of X, and P is public |

    "May change" is `classifyDeleteAccess`, as for a rename.
  - **Judged**: every new defining fact, and every update that leaves a defining fact with another left side, relation, right side or collection. A change of text isn't. The new facts of one call are judged together; an update alone, and again when it is written, so two updates can't add up to what neither may do. `push:persist` writes its drafts one by one: a parent no fact defines yet passes when its child is written, because the whole list was judged first.
  - **"Anything"** (730000) can't be defined by anyone. **A number or a day** has one definition that anyone may write anywhere (`isCanonicalDefinition`: `number > 1726 > the kind its UID gives`, `day > 1225 > 550571`); any other needs an admin, a public collection and a public P, and never depends on what others stored (#181).
  - **An entity the caller can't see**, on either side, is passed over: the next question answers it as unavailable. Any other refusal would tell a hidden entity from a missing one.
  - **While no collection is public** (first-time setup) only the caller's authority is asked, since no P can be public yet.
  - **The answer**: the ordinary create or update denial, for want of authority and, to anyone but an admin, for any reason. An admin is told which rule it was (`DefinitionRefusedError`, "Definition refused: …"), which is not a denial: Portal answers 422, or a bad request on a socket. In a method, a library definition in the way answers that the library is read-only. An attach answers the reason as data.
  - `fact:validateBatch` and the Modelling preview don't predict this refusal, as they don't predict whether the caller may store the fact.
  - Not covered: deleting a public definition, publishing or dropping a collection (#180). `docs/dev/defining-facts.check.sql` lists private definitions of public entities written before the rule or by SQL.
- **Reads that ignore collections on purpose.** Everything else is read in the caller's collections; these are not, and no caller-facing route may reach the first one:
  - `FactService.getAllRelatedFactsImpl` with a `null` scope: only `validateReclassification` uses it. Reclassifying a thing changes it for everyone, so the check sees every fact. A violation the caller can't see only sets `restricted`, which is reported as a plain privileges denial: no fact UID, relation, collection or count. With an empty relation cone (a cold cache) the check throws, since it would otherwise find no fact to check.
  - A relation's required roles and its phrases (`handleGetRelationNames`): what a relation is, not a user's data.
- **A hidden fact is never revealed by a write**: `relateByTriple` answers an existing fact only when the caller can see it, and otherwise writes the caller's own; `unrelateByTriple` looks only at facts the caller can see.
- **Exports count what they would write** (#1381): the preview count and the field values cover the caller's collections and global facts, and no collections answers nothing, never everything.
- **Push drafts** (`src/pull/push.service.ts`): a payload's `_uid` or `_factUid` that isn't UID text is refused, since reading it as absent would make a new thing where an existing one was meant. A singular relation's stored fact is found by its left side and relation alone, so a changed value updates that fact; an array item is found by its value too. `push:scaffold` looks stored facts and names up only among global facts and the `visibleCollections` it is sent, and refuses a request without them (an empty list means global facts only); a hidden `_factUid` is answered like one that doesn't exist, never refused, so the answer doesn't tell that it exists.
- **Deletion events** (#1050): every committed deletion of facts is announced on `DeletionEventBus` (`src/events/`), which `ArchivistGateway` broadcasts to every connected service. Aperture uses them to evict the facts from user environments.
  - The services announce, not the WS handlers, so every caller is covered (methods, unrelate, collection teardown, admin tools):
    - `FactService.deleteFact` sends `FactEvents.DELETED` `{ fact_uids, deletedFacts }`. This covers DSL `deprecate:`, `unrelateByTriple`, `removeDefinition`, and WS single and batch delete. A batch sends one event per fact, since each fact commits on its own.
    - `EntityService.deleteEntity` sends `EntityEvents.DELETED` `{ uids, deletedFacts }` with every fact the entity took part in. Those facts get no fact event of their own. `uids` also names the period, points and time values the delete took along (#1392), and `deleteEntities` sends one event for the whole batch.
    - `EntityRetrievalService.deleteCollection` sends one `FactEvents.DELETED` event with everything it deleted: the collection's facts, its membership facts and its own 1225 (facts are always deleted since #1061). `emptyCollection` (#1288) announces the facts it deletes the same way.
  - Events are sent after COMMIT (next to the #1047 reconcile), never on rollback or denial, and never when nothing was deleted. Inside a transaction scope they wait for the scope's own COMMIT (#1054), so a dry run or a failed method invoke sends none. A failing listener is logged, never thrown.
  - They carry no `origin` (#995). The payload schemas are in `websocket-contracts` `services/archivist/deletion-events.ts`.
  - A new delete path must announce on the bus after its COMMIT.
- **Change events** (#1377): `ArchivistGateway` also broadcasts the committed rewrites of existing facts that `ThingChangeBus` carries (`src/websocket/change-broadcast.ts`), so Aperture can update the copies its environments hold:
  - `fact-changed` → `FactEvents.UPDATED` `{ fact }`, the row as it now reads. From `FactService.upsertFact`: WS `fact:update`/`fact:upsert`/`fact:upsertBatch`, REST `PATCH /fact/:uid`, method authoring, push.
  - `entity-renamed` → `EntityEvents.RENAMED` `{ entity_uid, new_name, changes: [{ fact_uid, set }] }`. From `EntityRetrievalService.renameEntity` (WS rename and the `rename` method). `changes` comes from its UPDATEs' `RETURNING fact_uid`, so it is the rename rule already applied (a thing's own naming row, any relation of the 1980 family, keeps its alias, and a 5523 row's phrase says which side that is, as `nameTextOf` reads it, #1450); a copy is patched with it, never by matching names.
  - `collection-updated` → `EntityEvents.COLLECTION_UPDATED` `{ collection_uid, collection_name, facts }`. From `updateCollection`: `facts` are the collection's own classification rows as rewritten; every fact with that `collection_uid` now carries the name. It rewrites `collection_name` first, so a self-classified collection's row already carries the new one.
  - `facts-resynced` → `FactEvents.RESYNCED` `{ facts, missing }`. From `facts:touched` after direct SQL (#951, see "Derived stores and write paths"): the facts as they now read and the fact UIDs gone, 500 facts per event; Aperture applies each event as one run.
  - New facts and a new collection aren't broadcast (no copy holds them yet). UID columns go out as the text Postgres holds (#30); the broadcast specs parse each payload with its contract schema. No `origin` (#995). Schemas: `websocket-contracts` `services/archivist/change-events.ts`.
  - The WS handlers broadcast none of these. A new path that rewrites existing facts in place must announce on `ThingChangeBus` with what a copy needs, or environments keep the old text.
- **Derived stores and write paths** (#951). Four stores are derived from `facts`: the taxonomy caches, `entity_embeddings`, the fact copies in Aperture's environments, and the method-definition kind UID that `MethodRegistry` and Clarity2 keep.
  - **One place to subscribe:** the services call `CacheService.reconcile` (taxonomy) and announce on `DeletionEventBus` (deletes) and `ThingChangeBus` (creates, edits, renames, collection updates, resyncs), after COMMIT and through `deferToCommit`. A new derived store listens to the two buses, as `EmbeddingRefreshService` and `ArchivistGateway` (for Aperture) do; it instruments no write path.
  - **The writers:** `FactService` (submit, relate, upsert, delete), `EntityService.deleteEntity`, `EntityRetrievalService` (rename, collection update, drop, empty) and `SubmissionService` (collection create), plus Prism's seed loader and its `collection_uid` 0→NULL fix, which setup follows with a taxonomy rebuild and an embeddings backfill. Shutter, Clarity2, Portal, Aperture and NOUS write facts only through Archivist.
  - **Guards:** `src/__tests__/fact-write-paths-policy.spec.ts` fails when a file writes SQL to `facts`, or uses a write template from `queries.pg.ts`, without being listed with how the stores follow it; `events/__tests__/thing-change-wiring.spec.ts` fails when a writing service stops being given the buses (they are `@Optional()`, so a wiring slip would otherwise be silent).
  - **Not broadcast, on purpose:** creates. An environment holds only what was loaded, so a new fact appears when its thing is loaded again; `ThingChangeBus` carries `facts-created` for a future consumer.
  - **Process-lifetime caches:** the method-definition kind UID (`MethodRegistry`, Clarity2 `ArchivistService`) and the "public fact collections" UID (`EmbeddingRefreshService.publicGroup`) are never refreshed. Only a reset and reseed with the services running could change them, and setup can't be reached once it completes.
  - **After direct SQL** (a migration, a hand patch), nothing above follows by itself. Name what changed with `yarn workspace @relica/archivist facts:touched --facts <uid…> [--entities <uid…>]` (WS `facts:touched`, `FactsTouchedService`):
    - each fact UID is read again: a 1146/1726 fact's lh is reconciled, and the rows go out on `ThingChangeBus` (`facts-resynced`), so the embeddings re-embed what they read (and a 1227 into the public collections queues that collection's backfill) and environments update their copies; a fact UID that no longer exists is dropped from environments;
    - each entity UID is reconciled (with everything below it) and re-embedded. Name the entities whose facts were deleted, or moved off a 1146/1726 fact, since the fact rows can't name them;
    - it answers `{ facts, missing, entities, taxonomy }`. `embeddings:backfill` is still the net for anything not named, and for NOUS being down.
    - The CLIs run from a checkout (`scripts/` is ts-node, not in the release tarball); on stage and prod, through an SSH tunnel to the droplet's Archivist (`ARCHIVIST_URL`; see `db/migrations/README.md`, "After applying a data migration").
- **A value in use can't lose its link to its kind** (#1122, `src/fact/value-in-use.ts`): `FactService.deleteFact` refuses deleting a 1726 fact (`value > 1726 > kind`) while any other fact mentions the value, on either side or as `uom_uid`; the value's 1726 links to other kinds don't count.
  - The uses are found unscoped, inside the delete's transaction. If all are visible, `ValueInUseError` names up to three with their fact UIDs ("Remove that fact first"); if any is hidden, the caller gets the opaque `DELETE_DENIED_MESSAGE` (#898).
  - `deleteFacts` checks every 1726 in the batch before deleting anything, and uses in the same batch don't count.
  - It covers every path through `deleteFact`: WS single and batch delete, `unrelateByTriple`, DSL `deprecate:`/`delete:`. `deleteEntity` and `deleteCollection` delete all touching facts together and don't go through it.
- **A thing can't lose its last defining fact while other facts mention it** (#810, `src/fact/grounding.ts`): `deleteFact` refuses deleting a 1146, 1225 or 1726 fact (or a subtype: `definingRelations`, from the taxonomy cache; 5020 "is qualified as" is under 1225) when its LH would keep no defining fact and is still mentioned by another fact (either side or `uom_uid`).
  - Counted across all collections, inside the delete's transaction (`staysDefinedQuery`); `LastDefinitionError` names only the thing, so nothing hidden is revealed. One of several supertypes may go, a duplicate row may go, and a delete that also removes every fact about the thing is allowed (that's how a method's definition is removed). No force flag.
  - `deleteFacts` checks the whole batch first; facts in the batch don't count.
  - `EntityService.deleteEntity`/`deleteEntities` refuse when the facts they take would leave ANOTHER thing undefined and still mentioned (a kind's individuals, a parent's subtypes), naming up to three; entities in the same batch don't count.
- **An entity delete takes the thing's place in time along** (#1392, `src/entity/time-cascade.ts`): deleting an occurrence or a state deletes its 4800-family fact (`x > 4872 > period`, a 4871 deadline, a 1785, or `x > 4800 > point` directly), so `EntityService.deleteEntity`/`deleteEntities` also delete what that leaves used by nothing.
  - In layers: the period (classified exactly `1225 > 2064`, so a date, ⊂ 2064, is never taken), its points (`1384`/`1281` to a `1225 > 550023`), and their time values (`point > 5025 > value`). A going thing that is itself a period or a point takes its points or value the same way.
  - Each goes with its own facts (period: 1225/1384/1281; point: 1225/5025; value: 1726/1225) only when no other fact mentions it (either side or `uom_uid`) and the caller may delete every fact about it (`classifyDeleteAccess`; `null` = internal, everything). Otherwise it stays, quietly: a point another period shares, a period that is also another thing's deadline, or anything in a collection the caller can't delete from. The delete of the thing still goes ahead, and nothing reveals a hidden fact (#898). These are migration 034's rules.
  - The checks run over the thing and everything taken along: access first, then #810 and #1073. The whole delete (a batch too) runs in one transaction (`runCommitted`, which joins a method run's scope, so a `delete:` step's dry run lists the cascade in `wouldDelete`); the caches and the one `EntityEvents.DELETED` follow the COMMIT.
  - Only whole-entity deletes cascade. Deleting one time link (`deleteFact`: `setDeadline`'s reschedule, the reanchor methods, a hand delete) still leaves the old period or point behind (#126).
- **No delete or edit may cut a thing off from 730000 "anything"** (#1073, `src/fact/grounding.ts`): a thing is grounded when its own 1146/1726 chain (read exactly, as the caches read it: 5277 and the other subtypes don't count, #45) reaches 730000, or a kind it is classified as (1225) does; this covers kinds, individuals and values alike.
  - `groundingQuery` judges a change BEFORE it is made: the graph minus the facts it removes, plus the triples it adds (`GraphChange`). `cutOffBy` takes the left sides of the touched exact 1146/1726/1225 facts that are grounded now and wouldn't be (a thing the change removes entirely, mentioned nowhere afterwards, isn't counted; "mentioned" includes the relation, role and unit columns). Only when none is lost and a side's own chain unhooks does it search below it (`belowQuery`: subtypes, values, and what's classified as them).
  - `assertNoneCutOff` throws `CutOffError`, naming up to three, or the caller's opaque denial when one of them is hidden (visibility = a defining fact in their collections or a global one, before the change). Things already cut off never block anything. It applies to every caller, internal `null` included.
  - Wired into `deleteFact` (DSL `deprecate:`, unrelate), `deleteFacts` (the whole batch first), `EntityService.deleteEntity`/`deleteEntities`, `upsertFact`, `upsertFactsBatch` and `push:persist`. Batches are judged as a whole (`assertUpdatesKeepGrounded` answers the batch's change, which each `upsertFact` of it uses), so a re-parent in two steps passes in either order. The definition-edit methods add before they remove, so they pass.
  - Collection drops and empties: `EntityRetrievalService.dropRefusal`, rules in [`docs/dev/owned-collections.md`](../../docs/dev/owned-collections.md) (#1073 also removed the confirmation that let references dangle, #1288 D3).
- **A duplicate fact is refused** (#810, `src/fact/duplicates.ts`): the same relation relating the same two things in the same roles, where the writer can see it. Roles are read from each fact's stored phrase (`FactNames.relationWordings` → `RelationReadings`, as Clarity2's readers read them, #1248), so a library fact stored the other way round with its inverse phrase is the same fact, while the same phrase the other way round is a different one (a cycle, for 1146). "Can see" means their visible collections and global facts (`null` = everywhere, internal only); for a name fact (a thing related to itself) the names count too, so two different synonyms are both allowed.
  - `submitBinaryFact` and `submitBinaryFacts` (forms' submit, method fact steps, `fact:submitBatch`) throw `DuplicateFactError` ("… already exists (fact N)", or "is given twice" within a batch), writing nothing. `relateByTriple` still answers the existing fact the same way round.
  - `checkBatch(facts, visible, duplicatesIn?)` reports the same as `field: "general"` errors when given the caller's collections, as `fact:submitBatch` and `fact:validateBatch` do. The method dry runs' verdict doesn't look (their writes already refused). A fact never matches itself (the facts checked are left out of the lookup).
- **Temporary UIDs are 1–99, on every path** (#1263, `@relica/types` `isTempUid`/`MAX_TEMP_UID`): in a batch (`submitBinaryFacts`), a single create (`submitBinaryFact`), a draft push, fact naming, the duplicate check and validation, each temporary UID becomes one new thing; 0 and anything from 100 up name an existing thing (a single create used to take 0–100 as new). Clarity2, Portal and Viewfinder read the same constant, and a method body can make at most 99 new things (the DSL parser refuses a 100th `new()`/`findOrNew()`).
- **`unrelateByTriple` refuses a triple several visible facts share** (#810): it deletes nothing and answers `matches` (each fact UID with its names) so the caller deletes the one meant by UID (WS `user:deleteFact`, REST `DELETE /fact/:uid`).
- **Name search** (#959, `src/search/search.service.ts`, `src/graph/queries.pg.ts`): both searches read every name a thing has, the naming families 1146, 1225 and 1980, each with its subtypes from the taxonomy cache (1726 is under 1146), so a new kind of name needs no code change.
  - **The name text** is `nameTextOf`: `lh_object_name`, except a library symbol (5523 "is symbolised by"), whose symbol is in `rh_object_name`. The trigram index `idx_facts_name_text_trgm` (`db/init.sql`) is built on that exact expression; change both together. Since #29 the expression compares text, `rel_type_uid = '5523'`: Postgres won't use an index built with the unquoted `5523` for it, so on a database that still holds `bigint` UIDs name search scans every fact, with no error.
  - **`search:general`** (`searchGeneral`) matches `ILIKE '%term%'` on it (index-served), as fact rows sorted by name.
  - **`search:hybrid`** (`searchHybrid`, `hybridSearchQuery`) is ranked:
    - **Ranking:** `word_similarity` with the index's `<%` at 0.5 (`TRIGRAM_THRESHOLD`, set per query with `set_config`, because `<%` reads the setting; Postgres's default 0.6 missed half the typos, #953); one hit per thing; ties by whole-name `similarity`, then own name over alias. A term under 3 letters matches names starting with it.
    - **Values** (a 1726 fact and no 1146 fact, decided per thing, in scope) are left out unless `valuesOf` asks for one kind's. Units and currencies are values too. Pieces of information are the exception (#1186): a value of a kind under information (970002) is found by default, by name and by meaning, unless a constraint cone (a kind picker) is asked for (`thingRules`' `kindCone` and `informationKinds`).
    - **Numbers** (the number, numeric array and representation-of-time cones) match by exact name only. Dates, points and periods never match.
    - **Each hit** carries nature and category (`getEntitiesMetadata`, without the graph's `depth`, #1401) and the defining fact's `partial_definition` (3,299 library `full_definition`s are "0").
    - **Parents (#1208):** each hit also carries `parents`, the other side of each of its defining facts in the caller's collections, as `{uid, name, via}`: a kind's supertypes (1146), an individual's kind (1225), a value's kind (1726), lowest fact UID first, each once. The same query (`entityDefinitionsQuery`) reads the definition and the parents; the names are the facts' stored `rh_object_name`.
    - **Scope:** an empty scope queries nothing.
    - **Meaning matches (#965):** the term is embedded (`src/search/query-embedder.service.ts` `QueryEmbedder`, through the same `EmbeddingClient`, `inputType: "query"`) while the names are found, then compared with `entity_embeddings` (`vectorSearchQuery`), and `src/search/merge-hybrid.ts` `mergeHybrid` puts names first. The merge and its numbers were chosen by a bake-off on eval set 1; plain RRF lowered exact names and buried meaning matches (#961).
      - **Order:** strong name matches (trigram ≥ 0.8) in name order; one weak name match the meaning side also found; up to 5 meaning-only matches; the other agreeing names; the weak name-only matches; the other meaning matches. A thing found both ways is listed once with both `sources`; `score` only orders the answer. A meaning-only hit's `matchedName` is its own name, `matchedVia` its defining relation.
      - **Rules inside the scan:** `vectorSearchQuery` applies the scope, the constraint cone, individuals-of, value hiding / `valuesOf`, the number and temporal rules (the shared `thingRules` fragment) and `collectionUID` (the thing must be defined in it) inside the HNSW scan, before `LIMIT` (100 candidates), so hidden things never take a place; it compares only rows of the query vector's model, and cuts at cosine similarity 0.35 (`VECTOR_MIN_SIMILARITY`), absolute, never relative to the best hit. Per-statement settings (`VECTOR_SEARCH_SETTINGS`): `hnsw.ef_search` 100, `hnsw.iterative_scan` `relaxed_order`, `hnsw.max_scan_tuples` 50,000 (above dev's 26.7k rows; revisit when the table passes it). About 10 ms on dev.
      - **Skipped** (`retrieval.vectors: "skipped"`): `vectors: false`, terms under 3 letters, numbers, a number kind's values, an empty scope, and when the strong name matches already fill `limit` (no wait for NOUS then).
      - **Names only** (`"unavailable"`), never an error: no vector within 0.8 s (`QUERY_EMBED_DEADLINE_MS`; NOUS answers in ~190 ms at the median, ~2% take longer), NOUS down, failing or unconfigured (`EmbeddingClient`'s 30 s pause), or the vector query failing (e.g. no `entity_embeddings` before migration 008; logged once). A slow answer affects only that search; 3 in a row pause meaning search for 30 s.
      - `QueryEmbedder` keeps the last 500 terms' vectors (a picker's repeated searches don't ask NOUS again), joins a call already on the way for the same term, and drops them all when NOUS answers with another model.
    - **Routes:** `ArchivistGateway` `search:hybrid` → `SearchHandlers.handleHybridSearch`; Portal `GET /generalSearch/hybrid` and WS `user:hybridSearch`.
    - **Callers:**
      - NOUS's `search_text` (#1208).
      - fact-search-ui, when the host passes `executeHybridSearch` (#1209; Viewfinder's Graph page, Modelling pickers, session picker and FactPanel relation picker). Only typed terms are ranked: with nothing typed, the picker browses with `search:general`. Its `values` mode sends `valuesOf`, and session fields ask for it with the search type `values-of`.
- **Search eval set** (#960, `search-eval/`, README there): a frozen list of test searches, each paired with the entity it should find, scored against a search endpoint as benson (the test account) through Portal. It is on demand only, never in CI, against the running dev services.
  - Run: `yarn workspace @relica/archivist search:eval [--adapter portal-rest|portal-hybrid|portal-hybrid-vectors] [--compare <report>]`. `portal-hybrid` asks for names only; `portal-hybrid-vectors` (#965) needs NOUS with a key and fails on an `unavailable` answer. Check against dev with `search:eval:verify`, freeze with `search:eval:verify --freeze`, and write benson's private fixtures once with `search:eval:fixtures`.
  - A frozen set (`sets/<n>/MANIFEST.json`) is never edited: `src/__tests__/search-eval-frozen.spec.ts` fails, and the runner refuses it. A change is `sets/<n+1>` frozen with `--supersedes <n>`.
  - Adapters declare a stage (`substring` for portal-rest, `trigram` for portal-hybrid (#959), `embeddings` for portal-hybrid-vectors (#965), `rerank` #955), and a case expected to fail names the stage it should pass at (`expectedToFail.until`), never an adapter.
  - Kept reports, the baseline included, are not in this repository. 30% of each bucket is hold-out, unread while tuning.
  - A new search endpoint gets an adapter (`search-eval/adapters/`): `search({query, filter, valuesOf, limit}) → Hit[]`, one hit per entity, best first, with errors thrown as `AdapterError`, never returned as an empty answer.
- **Debugging Tips**:
  - Use pgAdmin or psql for database visualization and debugging
  - Enable query logging in GraphService for performance debugging
  - Check Redis cache hit rates in CacheService for optimization

## API SURFACE
### WebSocket API
- **Port**: 3000
- **Actions**: See [websocket-contracts documentation](../websocket-contracts/README.md#archivist-actions)
- **Message Patterns**: Request/response with correlation IDs, event broadcasting for updates
- **Routes live on `ArchivistGateway` only.** The handler classes under `src/websocket/handlers/` are providers, and their `@SubscribeMessage` decorators do nothing (#146): an action is routed only by a `@SubscribeMessage` on the gateway that hands it to the handler. A handler method with no gateway route gets no message, and its caller times out after 30 s with no error, which a handler's own unit test can't see. The `*-route.spec.ts` specs in `src/websocket/__tests__/` check that each action is a gateway route; a new action gets one.

### REST API
- None. Portal exposes REST to clients and calls Archivist over WebSocket.
- **Authentication**: none at Archivist. Portal authenticates and sends a caller description (`callerScope`/`deleteScope`); Archivist's rules decide at the data

## ENVIRONMENT & DEPLOYMENT
- **Port**: 3000
- **Listens on**: `127.0.0.1`, unless `ARCHIVIST_BIND_HOST` or `BIND_HOST` names another address (`bindHostOf` in `@relica/websocket-contracts`, #95). Archivist authenticates no caller and answers for whatever collections a message names, so only processes on the same host may reach it; never set it to an address other machines can reach.
- **Environment Variables**:
  - `POSTGRES_HOST`: PostgreSQL host (default: localhost)
  - `POSTGRES_PORT`: PostgreSQL port (default: 5432)
  - `POSTGRES_USER`: PostgreSQL username (default: postgres)
  - `POSTGRES_PASSWORD`: PostgreSQL password
  - `POSTGRES_DB`: PostgreSQL database name (default: postgres)
  - `REDIS_URL`: Redis connection string
  - `REDIS_PASSWORD`: Redis password
  - `NOUS_HOST` / `NOUS_PORT`: where NOUS is, for embeddings (default localhost:3006)
  - `EMBEDDINGS_REFRESH`: `off` stops re-embedding things after writes (#964); on by default
- **Database Requirements**: PostgreSQL 13+, Redis 6+
- **Service Dependencies**: PostgreSQL (with pgvector) and Redis must be running; NOUS optional (embeddings)
- **Deployment**: PM2 on the droplets (`ecosystem.config.js`); migrations in `db/migrations/` are applied by hand

## METHOD DEFINITION META-ONTOLOGY

### "Relica method definition" Kind

**UID**: 1000000767 (system-assigned)
**Supertype chain**: Relica method definition → method (911621) → procedure (910002) → information (970002) → aspect (790229)
**Quintessential type**: aspect
**Constants**: `packages/archivist/src/method-runtime/method-definition.constants.ts`

### 1225 Fact Layout (Method Instance)

Each method definition is an individual classified (1225) against "Relica method definition" (1000000767):

| Field | Content |
|-------|---------|
| `lh_object_uid` | System-assigned UID for this method instance |
| `lh_object_name` | Method name (e.g. "enterState") |
| `rel_type_uid` | 1225 (classification) |
| `rh_object_uid` | 1000000767 (Relica method definition kind) |
| `partial_definition` | Human-readable description |
| `full_definition` | JSON: `{ "params": ParamDef[], "returns": MethodReturnEntry[], "dsl": "..." }` |

**Source of truth for JSON shape**: `MethodDefinition` interface in `method-runtime.types.ts`

### 2069 Wiring Pattern (Instance Methods)

Instance methods are wired to target kinds via **2069** ("can have as aspect a"):

```
kind_uid > 2069 > method_entity_uid
```

This is a type-level declaration: "instances of this kind can possess this method."

**Example**: `730044 (Physical Object) > 2069 > {addAspect method UID}`

**Why 2069, not 1727**: 2069 is conceptual possession — it declares what's *available* to individuals of a kind. 1727 ("has as aspect") means the entity *directly* possesses it, which is the semantic for future static/class methods that operate on the kind itself.

| Use case | Relation | Reads as |
|----------|----------|----------|
| Instance method | 2069 | `PhysicalObject can have as aspect a addAspect` |
| Static method (future) | 1727 | `PhysicalObject has as aspect addAspect` |

### Key Design Decision

The DSL body lives on the **1225 classification fact** (not the 2069 wiring fact), so multi-kind registration doesn't duplicate the method body. A single method entity can be wired to multiple kinds via separate 2069 facts, all pointing to the same 1225-carrying entity.

### Looking a method up

`MethodRegistry.lookup(kindUid, methodName, side?)`: with a side (#1304), only that side's wiring counts, 1727 for the kind itself and 2069 for its individuals; without one either does, which is for presence checks only, never dispatch. If two methods of one name are mounted on a kind (authoring refuses that since #1327; older data may have it), the lowest definition entity UID wins, so every caller gets the same one. `mountsOf` lists a method's 2069/1727 wirings, lowest fact UID first.

## THE NATIVE CATALOG (`src/method-runtime/native/native-registry.ts`)

Three maps of TypeScript operations at the base of the method runtime (#871). A method body or a stored definition names only a map's string KEY (`{ native: "getRequiredRoles" }`, `assert: reclassificationValid(...)`, `let $x = dateOf(...)`), never a file, so moving a backing function changes one line there. Entries reach Nest's services through `ctx`. Which readers should be TypeScript rather than DSL is #148.

- **`NATIVE_READERS`** are dispatched as native methods (`{ native: key }`, `MethodAuthorService.defineNativeMethod`). A reader gets the context (`ctx.entityUid` is the receiver, `ctx.params` the arguments) and answers a returnMap of UIDs and fact UIDs, which the shared resolution hydrates like a DSL method's; a key with no value is left out. `getRequiredRoles` (on relation 2850: the effective 5944/5945 facts, as fact refs), `renameEntity` (the `rename` method: entity rename with the invoker's scope, so its rules apply unchanged), `getVersions` and `getCurrentVersions` (the 1393 tree from `fact:getRelationTree`, at most 100; current = the branch ends).
- **`BINDING_FUNCTIONS`** (#1269) give a `let` a value the DSL can't compute (it has no arithmetic or string operations): `let $x = fn($a, 6)` passes each `$ref` resolved (a param's raw value, else the ref's `{uid, name}`), `undefined` for an absent `$ref?`, numbers as numbers. A function may READ the graph through `ctx`, inside the run's scope, but never writes (a native write would be invisible to dry runs). A thrown Error aborts the method with its message; `null` leaves the `let` unset, so `if: $x exists` is false.
  - Dates and text: `dateOf(year, month, day)` (a date's UID and `MM/DD/YYYY` name, years 1500–2999, impossible dates refused; the date rule's other copies are Clarity2 `dayDate` and validation's date range), `firstWords(text, n)` (MDR-002 51's short names; "…" only when words were left out).
  - Definition edits (#1262): `definitionOr`, `carriedPartial`, `carriedFull` (see DEFINITION EDITS).
  - `unusedValueOf($self, $aspect)` (#1315, `removeAspect`): the aspect's number when nothing else uses it and the caller may delete it all (`EntityService.onlyUsedBy`); read before the aspect is deleted, so the aspect's own facts don't count.
  - Numbers (#28, MDR-003): `numberOf(text)` (the `#` UID and its written name), `numberKindOf(text)` (the kind follows from how the number is written; its name is read from the graph). The text is strict; a JS number is taken as JavaScript writes it, so a JSON 3.40 has already lost its zero (send "3.40").
  - Shapes (#1395, Part 8): `numberText`, `tripleText`, `angleTripleText` name a number, a triple or three angles as the library names its values, exactly (millionths, at most 6 decimals; more is float noise; ".5" and "5." are refused, trailing zeros dropped, angles turned into [0, 360)), so equal values are one value; `coordinateSystemOf` (refuses a thing with none, or with two shapes, models or systems), `findCoordinateSystem` (the same, but nothing when there is none), `unitOfSpace` (refuses a system with no unit; two units are refused).
- **When a `let` gets its value**: all of them before the first step, in this order: UIDs and params, binding functions, names (`str`, `new`, `findOrNew`), `query:` lines in their own order, then `first()`, then `last()`. So a query can start from an earlier query's result, but not from a `first()` of one, and never sees what the same body writes.
- **When a step takes effect**: steps run in the order the body gives them. Facts that follow each other are written together, just before the next step of another kind (or at the end), so a `deprecate:`, `delete:`, `invoke:` or `for_each` sees every fact written above it.
- **A query whose facts a body deletes takes `=` on its relation** (`$self > =4872 > *`). Without it the query also finds facts of the relation's subtypes, and the body deletes those too.
- **`numeric`, `not_numeric` and `gte`** (in `guard:` and `if:`) read the parameter as it was sent, never the entity it names: a resolved ref is a UID, which would pass as a number.
- **`ASSERT_VALIDATORS`** run at a body's `assert:` step and answer a verdict; a false one aborts the whole method (Portal 422) with its message. Their value never reaches the caller.
  - `kindMayBeInstantiated` (#1268: not a role or relation kind; "anything", an orphan or a cold cache passes), `kindInCategoryOf($kind, $root)` (the kind's category equals the root's; categories read UNSCOPED, since the scoped read answers "anything" for an empty scope and would pass every kind).
  - `factMayBeWritten` (#1269, `relateTo`): refuses 1726, 1146, 1225 and 1980 with every subtype (the caches read 1146/1726 exactly, so a subtype would slip past them), naming the method for each, as Clarity2's Create Binary Fact refuses them (`REFUSED_RELATIONS` in both: change together); then duplicates by Submit's rule, then Submit's own check. `nameMayBeGiven` (#1269, `addAlias`): Add Name's relations and rules (`NAME_RELATIONS`, copied from Clarity2 `name.writer.ts`: change both together).
  - `supertypeChangeValid`, `classificationChangeValid` (an individual keeps its category, #1338; one classified as a kind in no category may move to a real one), `endsGrounded` (see DEFINITION EDITS).
  - `periodMayEnd` (#1349, `closePeriod`): a period has one end; refuses one that already ends, naming what it is the period of and its end (an empty scope passes).
  - `unitMatches`, `mayTakeBlockShape`, `notOwnSpace` (#1395): a thing's coordinate system keeps one unit; only a part (a thing modelled by a solid block, or with no shape) gets a block shape; a thing isn't placed in itself or in its own coordinate system.
  - `reclassificationValid` (#868): delta-checked, so only a fact the swap turns from valid to invalid counts; it runs in `FactService`. A violating fact the caller can't see gives one generic denial, with no count, no detail and no hint that a hidden fact exists (#898), so the denial is not an oracle for hidden data.
  - A thing's name in a refusal comes from a defining fact the caller can see, else its UID only (#898).

## UIDS ARE TEXT (#30)

Archivist holds every UID as the one `Uid` type from `@relica/types`: digits (`"730000"`) or `#` and a number as written (`"#34E-1"`, #28). Nothing converts one: no `Number()`, no `parseInt`, no `String()` "to be safe". Rules and predicates: [`docs/dev/uid-predicates.md`](../../docs/dev/uid-predicates.md).

- **Rows keep what Postgres holds.** `GraphServicePg.execQuery<T>` takes SQL and its parameters as a list, and answers rows as they are (the numeric-column list is gone); a call says its row type (`execQuery<Fact>`, `execQuery<{ uid: Uid; name: string }>`), and an untyped row is `Record<string, unknown>`. A query that counts casts in SQL (`count(*)::int`), since `count` comes back as text.
- **SQL.** Parameters are `::text[]`; a UID literal is quoted (`'1146'`), and `text = integer` is an error in Postgres. Order by UID goes through `byFactUid()` / `byUid()` (`src/graph/uid-order.ts`, over `uidOrderSql`): plain `ORDER BY fact_uid` puts `'1000'` before `'999'`, with no error, and `MAX()` answers `'999'` over `'1000'`. Ranges are the SQL predicates (`isDateUidSql`, `isMintedFactUidSql`, `isLibraryCollectionSql` …), never `<`, `>` or `BETWEEN`. A recursive query seeded from a literal or a parameter needs `COLLATE "C"` on the seed (`SELECT '730000' COLLATE "C"`), or Postgres refuses it. A keyset page over a UID column starts from `''`.
- **No UID is `null`, never `0`.** A fact with no collection is global (`collection_uid` NULL); `0` and `"0"` are not global in the create, update, delete and library rules, and an update that names `collection_uid: 0` is refused. A method ref that names text and no entity has `uid: null`.
- **New UIDs** come from the sequences as text (`nextval(...)::text`, `UIDService`); a temporary UID is `tempUid(n)`, the counter stays a number.
- **A `#` number** is a value by shape, typed before any query (`getEntityType`, `TypeDetector`); `FactNames.complete` names one by its written text when no name is given or stored; the caches, the rebuild and `reconcile` keep it like any other value. GEL reads it in any slot (`#34E-1 > =1726 > ?1`, `query/GEL_SPEC.md` 2.2a), and the DSL parser reads it where it reads a UID (`let $x = #34E-1`, `value=#34E-1`).
- **At the edges.** Handlers guard with `isUid`, never `typeof … "number"`: a handler that refuses text makes its caller fall back with no error. A JSON number where a UID is wanted is refused (the method interpreter, push's `_uid` / `_factUid`, the CLIs' `--facts` / `--uids`). Two places read a JSON whole number as its digits, each once, at the edge: a pull spec's `_via` / `_type` (`readSpecUid`, `pull/pull.parse.ts`; specs are the client's JSON, which Portal and Clarity2 pass on untouched, so this stayed until the clients sent text: Viewfinder does since #33, and the SDK (7.0.0) and relica-mcp (2.0.0) since #36, while NOUS builds no specs; it can go once no older client is in use) and a frozen search-eval case (`caseFromFile`; the sets are never edited).
- **The lint rule is an error** (`.eslintrc.js` extends `eslint/uid-rules.cjs`). It only sees UID-named values, and a row typed `any` hides the rest, so the tests carry the weight: `src/graph/__tests__/text-uids.e2e.spec.ts` (rows as text, `'999'` before `'1000'`), `taxonomy-reconcile.e2e` and `taxonomy-rebuild.e2e` (`#` numbers keep their lineages), `number-uid-method.e2e` (a method writes a number by its `#` UID past Submit's check), the GEL specs.

## ATOMIC INVOKE (#1054)

A real `MethodRuntimeService.invoke` writes all or nothing: `GraphServicePg.runCommitted(fn, {timeoutMs})` (`src/graph/graph.service.pg.ts`, scope in `src/graph/transaction-scope.ts`) runs the whole invoke, nested `invoke:` steps included, on one transaction and commits it only if the invoke succeeds.

- **Same primitive as the dry run**: one pooled connection held in AsyncLocalStorage; each statement under its own savepoint; a service's own BEGIN/COMMIT/ROLLBACK become savepoints, so nothing is visible to anyone else until the outer COMMIT. Calls nested in any scope join it, so an invoke inside a dry run stays rolled back; a dry run inside a committing run is refused.
- **After the COMMIT, never before or on rollback** (`deferToCommit`): first one taxonomy `reconcile` of everything the invoke touched, then the `DeletionEventBus`/`ThingChangeBus` announcements in order. They run outside the scope, before `invoke` returns. A new write path gets this by announcing and reconciling as before; nothing at its call site changes.
- **Submit's check before the COMMIT** (#1266): `invoke` passes `runCommitted` a `verify` step (`assertWritesAccepted`): the invoke's created facts (`raw.createdFacts`, nested steps included; a fact it created and deleted again has no row and isn't checked) go through `verdictOf`, inside the scope and the time limit. A failing verdict, or a check that can't run, throws `MethodWritesRefused` (`src/method-runtime/invoke-refusal.ts`), the scope rolls back, and Portal answers 422 with the message: the headline "Submit's check refuses what this method would write. Nothing was written." and one line per refused fact (the first 10, then "and N more"). Only the call that OPENS the scope verifies (`runCommitted` ignores `verify` when it joins), so an invoke inside a dry run only reports, a nested `invoke:` step is checked with its caller, and a script commit checks its totals. No override. Methods that write facts outside invoke (`MethodAuthorService.defineMethod`) are not checked.
- **Only admins author methods** (#1326): `MethodHandlers` refuses `method:define`/`method:update-definition` without an admin `callerScope` and `method:remove-definition` without an admin `deleteScope` (`ADMIN_REQUIRED_MESSAGE`), before anything is written. The check is in the handlers, not `MethodAuthorService`, so in-process callers (E2E fixtures, content checks) define methods without a caller description.
- **Checked method authoring** (#1327): `MethodAuthoringGate` (`method-runtime/authoring/`) previews a define, update or remove (every check, nothing written) and writes only with the preview's key, one write at a time; the handlers route every wire write through it (`method:preview-*`). Checks: `lintMethodDSL` (bracket keys from `dsl/bracket-metadata.ts`, the interpreter's own list; `assert:` validators), `invoke:` targets mounted, the kind a kind, no same name + kind + side, `checkMount` (`mount-check.ts`: an individuals'-side method that writes `self` into a relation is mounted on a kind whose things can play the relation's role, via `getRequiredRoles` + `canPlayRoleP`, 5138 read role 2 first; a role only at 2850 warns), and for remove, no caller of the last method of a name. The key hashes the body, the mounts (wiring fact UIDs) and the stored definition it replaces. `MethodAuthorService` stays unchecked for in-process callers. `MethodRegistry.lookup` orders by entity UID, so a duplicate (from older data) resolves the same way every time.
- **Time limit**: `INVOKE_TIME_LIMIT_MS` (105 s: the dry runs' 90 s budget plus Submit's check). Past it the run is rolled back (`ScopeTimeoutError`, nothing written); `SET LOCAL statement_timeout` keeps one statement from outlasting it. Portal's 30 s request timeout still answers the caller first.
- **Costs**: UIDs drawn by a rolled-back invoke are burned (#926). A committing run holds its connection until it ends (pool of 20, 2 s wait); a warning is logged when 10 hold one at once (`COMMITTING_SCOPES_WARNING`). Row locks are held for the whole invoke.
- **E2E**: `src/method-runtime/__tests__/method-runtime.atomic-invoke.e2e.spec.ts`, `method-runtime.invoke-validation.e2e.spec.ts` (#1266). A spec that invokes methods builds FactService with the REAL ValidationService (`withRealValidation`, `test/e2e/method-services.ts`): a validator stub refuses every invoke.

## METHOD SCRIPTS (dry run, #1264)

`MethodRuntimeService.dryRunScript(steps, visibleCollections, defaultCollectionId, collectionUid, isAdmin, ownedCollections)` runs a list of method calls in ONE `runRolledBack` scope, each through the normal `invoke` with the caller's scope, so a step sees what earlier steps made (their facts, and new kinds through the taxonomy overlay) and nothing persists. The steps run in the private `runScript`, which runs inside whatever scope its caller opened; the commit (#1276, below) is the same runner in a committing scope.

- **Steps**: `{let?, target, method, args?}` (contract `MethodScriptStepSchema`, at most 500, `MAX_SCRIPT_STEPS`). `src/method-runtime/script/script-refs.ts` checks references before anything runs (an unknown or later step, a duplicate name) and fills them in: `$name` is the step's first raw return value (the first item of a list), else the entity it made; `$name.key` a named one. Raw UIDs only (`resolved.raw.returnMap`, #929), never the hydrated return values. Whole strings only; `$$` is a literal `$`.
- **Answer**: per step `wouldCreate` (read right after it, in the scope), `wouldDelete` (read after the rollback, except rows an earlier step made, kept from the scope), `values` (raw UIDs) and `returnMap` (hydrated); totals netted like `dryRunInvoke` (made then deleted: in neither). Rows are read in one `fact_uid = ANY($1)` query per step.
- **Failures**: a failing step stops the run with `ok: false`, `failedStep` and the steps before it. A named step that returns nothing fails. The three opaque denials (delete, update, create) are rethrown, so Portal answers 403. A malformed script or a bad reference throws before the scope opens. Once `SCRIPT_TIME_BUDGET_MS` (90 s) has passed, the run stops before its next step, leaving time for the verdict within the dry runs' 120 s request timeout (`DRY_RUN_TIMEOUT_MS`, websocket-clients; every other request keeps 30 s).
- **UIDs** minted in a dry run are burned: a later commit (#1276) mints different ones.
- **Key** (#1276): a run whose every step ran answers `key`, what committing it must write (`src/method-runtime/script/script-key.ts`): sha256 of the canonical JSON of the steps, `collectionUid`, the net created rows and the deleted pre-existing fact UIDs. In the rows, write-time columns (`fact_uid`, `created_at`, `updated_at`, `effective_from`, `latest_update`) are left out, and the run's own UIDs are replaced by their order of first appearance (by fact UID): entity UIDs minted in the scope (`UIDService.reserveEntityUID` records them on it, `mintedInScope()`) become `new#1…`, its fact UIDs `fact#1…`. So two runs of the same script give the same key, and anything else that changes what it writes (a renamed thing's name, a point someone interned since, an edited method) changes it.
- **Verdict** (#1265): see below; it checks the totals' created rows at the end of the scope, whether a step failed or not.

## METHOD SCRIPT COMMIT (#1276)

`MethodRuntimeService.commitScript(steps, key, …caller)` (`method:commit-script`, Portal `POST /method/commit-script`) commits a reviewed script all or nothing: `runScript` inside `runCommitted(…, {timeoutMs: SCRIPT_COMMIT_TIME_LIMIT_MS})` (105 s: the steps' 90 s budget plus the verdict and key, under the client's 120 s), with the #1054 machinery (nested invokes join, `deferToCommit` holds the reconcile and both buses until COMMIT).

- **Checks, inside the transaction, in order**: every step ran; the run's key equals the `key` sent (the reviewed dry run's); Submit's check (`verdictOf`) accepts the net created rows. A failed check throws `ScriptCommitRefused` inside the scope, so it rolls back, and is answered as data: `{outcome: "refused", reason: failed-step | changed | invalid, message, failedStep?, validation?}`. The steps run again; the dry run's rows are never replayed.
- **One at a time** (operator): `committingScript` refuses a second commit while one runs (`reason: "busy"`, `SCRIPT_COMMIT_BUSY_MESSAGE`). Measured on dev: Matrix 115 steps / 282 facts 18 s, RoboCop 249 / 449 29 s (~0.12 s a step), holding one of the pool's 20 connections; both overflow Postgres's 64-subtransaction cache, with no measurable effect on another session's reads.
- **Uncertain**: a COMMIT that throws with no SQLSTATE (the connection broke) is `CommitOutcomeUnknownError` (`graph.service.pg.ts`, also for single invokes): it may have committed, answered `{outcome: "uncertain"}` (`SCRIPT_COMMIT_UNCERTAIN_MESSAGE`). The Archivist client answers the same when no answer comes within 120 s, and refuses at once when Archivist isn't connected (a commit is never queued to send later). Nothing records commits (operator): the person checks the graph before committing again, or every new thing is made twice. Past its limit (`ScopeTimeoutError`) the commit is `refused`/`timeout`, nothing written.
- **Answer** on success: `{outcome: "committed", steps: [{…, created (rows, real UIDs), deleted (fact UIDs), values, returnMap}], created, deleted, validation}`. Portal answers every outcome with 201; a malformed script or missing key is 400, a denial 403.
- **E2E**: `src/method-runtime/__tests__/method-runtime.commit-script.e2e.spec.ts` (same facts, caches and events as the steps invoked one by one; nothing left by a failure at step N; a rename between dry run and commit refused as changed).

## FACT NAMES (#1109)

Every fact Archivist writes carries its names: `FactNames.complete` (`src/fact/fact-names.ts`) runs in `submitBinaryFact`, `submitBinaryFacts`, `relateByTriple` and `checkBatch`, so methods, Portal creates, MCP and Clarity2 persist all get it.

- **The relation** is named by the forms' reading phrase (`@relica/types` `relationReadings`, the rule Clarity2's forms and readers use, #1124/#1248): its first phrase reading the stored role first (lowest fact UID; Gellish 2020's 6066 base phrases read role 1 first and 1986 role 2 first, #17; for 5138 and its subtypes, stored role 2 first, the first 1986 phrase "is located in", and for 4692, 5880, 5895 and 5896, whose tags are still 2012's, the first 6066), counting global and public phrases and those in the writer's own collections (a `null` scope adds none), else its name. An empty name gets it, and so does a sent FORMAL name (a 1146 name) or a 1981 name of the relation (a noun name on 2020, "part-whole relation"): they read in no direction. Any other sent name is kept (synonyms, the forms' phrases). The 13 swapped-tag relations keep the formal name: `simpleValidateBinaryFact` reads their role-1-first phrase, tagged 1986, as inverse (until #102).
- **The things**: an empty left/right name gets the thing's name from another fact of the batch, its defining names (`getNames`), else any name it carries, all from facts the writer sees; "anything", a day and a number are named by their UID. A name row (both ends the same thing) keeps its left side, the name; a symbol row (5523) its right side, the symbol. Temporary UIDs 1–99 are the writer's to name.
- **Which phrases count**: a relation's names and its 6066/1986/1981 phrases when global, in a public collection, or in the writer's visible collections, so a check and the write it precedes name a fact alike. For an internal writer (`null`) its 1146 names count from any collection, and only the phrases everyone sees. A relation made in the same batch is named by the batch's own facts; a relation with no name or phrase in reach takes any name it carries.
- **The naming exceptions have three copies**: the swapped-tag relations keep their formal name, and 1985 "active form" takes its 1986 phrase ("is an active form of": the library tagged it like the swapped-tag relations, and a name row skips validation's role checks), in `src/fact/fact-names.ts`, migration 014 (deleted with the pre-040 migrations in #57; git history keeps it) and `docs/dev/fact-names.check.sql`. #102, which fixes the tags, changes them together.
- **Method fact steps send no relation name** (the interpreter used to send `getNames()[0]`, the formal name); method definitions are named here too.
- **Check**: `docs/dev/fact-names.check.sql` (no rows = clean); migration 014 fixed the rows written before.

## WHICH END OF A GRANT IS THE PLAYER

A role grant is a fact of 5343 or one of its subtypes: role 1 is the player, role 2 the role. The library writes a grant role first, Relica player first, so which end is which is read from the fact's phrase, never from its side; a phrase the relation doesn't record reads player first. `getPossibleRoles` and `getPossibleRolePlayers` answer every grant with the player on the left, whichever way it is stored.

## START OF VALIDITY (#1451)

`effective_from` is Gellish's start of validity (column 9, "when the fact became valid", *Formal English* §16.23), not the clock at typing time. The same three create paths decide it through one helper, `startOfValidity` (`src/fact/start-of-validity.ts`), so methods follow it too: a start the writer states is kept; otherwise a new fact whose relation is exactly 1146 or 1726 (a concept being proposed) starts now, and every other fact gets none (NULL). `latest_update` keeps the write time; when Relica recorded a fact is `created_at` (column 22), which FactPanel's "Created", Prism's export and the export's date range read.

On the wire (#1452) the history columns are the platform's: every wire create and edit handler (`fact.handlers.ts`, `pull.handlers.ts` `handlePushPersist`) passes the client's fact through `forWireCreate` / `forWireEdit` (`src/fact/wire-columns.ts`), which drop `successor_uid`, `latest_update` and `created_at` (an edit `effective_from` too) and throw `HistoryStatusRefusedError` on a status of replaced, history or deleted. In-process writers (method steps, method authoring, the attach service) call `FactService` directly and still set them.

Since #1453 (migrations 036 to 039) `effective_from` and `latest_update` are `timestamptz`: a stated value reaches Postgres only through `statedTimestamp` (`src/fact/start-of-validity.ts`: an ISO date or date-time, no offset meaning UTC, else null), and a read gives a `Date`, which serialises as ISO text. `facts` also has `reason` (Gellish col 24, written by nobody yet), `creator_uid` (col 13, who first proposed the fact: kept on a wire create, ignored on an edit) and `author_uid` (col 6, the UID half of `author`: Portal stamps it from the session; an edit ignores it); the three create paths write the two UIDs when stated. `fact_history` has the same columns and stays empty until something ends a fact; `fact_rows` shows both tables with `ended`. A column change is made on both tables in one migration (`db/migrations/README.md`).

## DRY-RUN VALIDATION VERDICT (#1265)

Both dry runs (`dryRunInvoke`, `dryRunScript`) answer `validation` (`DryRunValidationSchema`): what `fact:submitBatch` would say about `wouldCreate`.

- **The check is Submit's own**: `MethodRuntimeService.verdictOf(rows, visible)` runs `FactService.checkBatch` (complete the names as a write would, then `validateFacts` → `simpleValidateBinaryFact`) on copies of the rows. The same function backs `fact:submitBatch` and `fact:validateBatch` (#1105), so all three agree.
- **Inside the rolled-back scope**, after the rows are read: the run's new things exist there with their real UIDs and classifications, and new kinds' lineages are in the taxonomy overlay, so every role is checked (the Modelling preview's temp UIDs 1–99 skip the role checks). An individual of a kind made earlier in the same run is checked against that kind's lineage.
- **Shape**: `{valid, message?, validationErrors, checked}`, `validationErrors[].index` into `wouldCreate`, each with the fact's `fact_uid`. Nothing to check → `{valid: true, validationErrors: [], checked: 0}` without a check. A check that fails outright is `valid: false` with `message` "Validation error: …" and no errors; it is never thrown (so a commit refuses: fail closed).
- **Report only in a dry run**: a failing verdict changes nothing else (`ok`, Portal's status codes, the #977 Commit gate). A real invoke (#1266, see ATOMIC INVOKE) and a script commit (#1276) refuse on the same verdict, so a dry run's verdict says whether the commit will go through.
- `validateFacts` catches per fact (#1265): a fact that makes the validator throw (e.g. a relation with no required role) is that fact's `field: "general"` error, for Submit and the preview too.
- **Cost**: a 50-fact script with its verdict took ~2 s on a dev clone (`method-runtime.dry-run-verdict.e2e.spec.ts`).

## DEFINITION EDITS (#1262)

Changing what a thing IS goes through three graph methods (migration 016), each adding before it removes, checking the end state, and refusing with a reason; under #1054 a refusal writes nothing.

- **`changeSupertype(fromUid, toUid, definition?)`** (1727 on 730000): `assert: supertypeChangeValid` (`src/method-runtime/native/native-registry.ts`: `from` is a current supertype in the caller's collections; `to` a kind reaching 730000, not the kind, `from`, a current supertype or under the kind; the category stays, except leaving a supertype in no category), then `kind > 1146 > to [definedAs=$clause]`, then `deprecate:` the old 1146, then `assert: endsGrounded`. `$clause` is `definitionOr($definition?, $self, $from)`: the given text, else the old fact's `partial_definition`.
- **`reclassify(fromKindUid, newKindUid)`** (2069 on 730000): `classificationChangeValid` (since #1338 also: the new kind is in the old kind's category, unless the old one is in none; a car can't become a meeting or a priority), `kindMayBeInstantiated`, `reclassificationValid`, then the new 1225 with the old one's text (`carriedPartial`/`carriedFull`: "is a <old kind>" made the new kind), then `deprecate:` the old 1225 only (others stay), then `endsGrounded`.
- **`rename(name)`** (2069 on 730000): the native reader `renameEntity`, `EntityRetrievalService.renameEntity(uid, name, callerScopeOf(ctx))`, so #1074's rules apply. It joins the run's scope (a dry run rolls it back) and creates or deletes no fact, so a dry run lists nothing and a script commit's key doesn't see it. `MethodRuntimeService` takes `EntityRetrievalService` as its last, optional argument and passes it on `MethodContext`.
- **`endsGrounded($self)`** checks the end state (lineage or a 1225 kind reaches 730000), with the same rule as #1073's (`isGrounded`, read from Postgres on the run's transaction, so it sees the run's own writes). Since #810 `FactService.deleteFact` also refuses a thing's last defining fact on its own, and since #1073 a delete that would cut a thing off, which an add-first edit never meets.
- **Exact in every slot**: the old fact is found with a block-form query, `=$self > =1146 > =$from`. A kind given as a UID also matches its SUBTYPES, so `poodle > 1146 > dog` would find `mini > 1146 > poodle` too, and the delete loop would remove it (the inline `query:` form takes `=` on the relation only).
- **Dispatch reaches things in no category**: `resolveDispatchChain` asks `TypeDetector.detect` first and, where it throws for want of a quintessential root on the lineage, `TypeDetector.natureOf` (kind, individual or neither); the thing then dispatches along its own lineage, so a kind under "anything" or an upper-ontology kind (95 on dev) and its individuals run the methods mounted on "anything". Hydration still skips such a thing (it needs a category for its Pull spec).
- **Binding functions read the graph** since #1262: `BindingFunction(args, ctx)` may be async; still never a write (a native write is invisible to dry runs). `$x?` passes undefined for an absent param.
- **E2E**: `src/method-runtime/__tests__/definition-edit.e2e.spec.ts` (fixture methods with the shipped bodies: caches after a move, multi-parent kinds, rollback on a denied delete or an ungrounded end), `rename-method.e2e.spec.ts`; unit `native/__tests__/edit-validators.spec.ts`, `binding-functions.spec.ts`.

## INFORMATION AS VALUES (#1186)

A piece of information is a value of an information kind (`note > 1726 > kind`, #1121), and the information methods make and read values (migration 030); dev's hand-made information individuals became values (migration 031).

- **Dispatch on a value** (`src/method-runtime/resolution/individual-dispatch.ts`, `individualDispatchOf`, used by `resolveDispatchChain` and the resolver's `dispatchOf` (its spec and `_taxonomy`)): a thing that isn't a kind dispatches on side "individual" by its 1225 (lowest fact UID), or, with no 1225, as a value whose lineage reaches information: by its lowest-fact-UID 1726 kind under information, along its own lineage without itself. Any other value is refused naming what it is a value of (`… is a value of "colour" (550003), so it takes no methods: of the values, only pieces of information do`).
- **Relation trees** (`src/fact/relation-tree.ts`, `relationTreeOf`; `FactService.relationTree`; WS `fact:getRelationTree`, #1358): the tree a thing belongs to along ONE relation, either way, in the caller's collections and global facts, at most 100 members, each fact read by role (`FactService.readingsOf` + `roleOneOnLeft`). It knows nothing of what the relation means and answers `members` (in order: steps from the members that are role 1 of no link, each step from a link's role 2 to its role 1, then UID; a loop's members last), `links` (by role, with the stored names), `ends` (the members that are role 2 of no fact at all, even one past the cap) and `truncated`. A thing in no such fact is a tree of one.
- **Version tree readers** (`NATIVE_READERS.getVersions` / `getCurrentVersions`, `native-registry.ts`): the relation tree along 1393 (`NEXT_VERSION_OF`): the versions are its members (oldest first) and the current versions its ends. Clarity2's value model reads the same tree through `fact:getRelationTree`, so the panel and the methods answer alike.
- **Resolution** (`src/method-runtime/resolution/`, #1360): a returned piece of information (in any method's return, e.g. `getEntity`) is hydrated with `INFORMATION_SPEC` (`canonical-specs.ts`), not the individual-aspect spec its category gives: `name`, `text` (its 1726 fact's `partial_definition`), `kinds` (each 1726 target), `subjects` (`subject > 1273 cone > info`, each with `relationUid` and the stored phrase `relation`) and `carriers` (`carrier > 4996 > info`), read as stored. The resolver picks it when `individualDispatchOf` marks the thing `value: true`, read once for the spec and `_taxonomy`; information individuals keep the aspect spec. `_taxonomy` is the dispatch kind, then its chain, each kind once. The canonical specs (`canonical-specs.ts`, one per category and nature, from the SDK's specs in https://github.com/corpus-relica/systema-relica-sdk) match an occurrence's period points' time values by lineage, `_type: ["1726", "4690"]` (a value of a representation of time), never by the UID of Relica's "time in milliseconds", which the seed loader allocates.
- **Search** finds pieces of information by default (see Name search).
- **Exceptions**: method definitions and image data sets stay individuals. Nothing refuses an information individual at write time; `docs/dev/information-individuals.check.sql` reports any (0 rows = clean).
- **Tests**: unit `method-runtime.service.spec.ts` (values), `resolution/__tests__/information-resolution.spec.ts`, `fact/__tests__/relation-tree.spec.ts`, `native/__tests__/version-readers.spec.ts`, `websocket/__tests__/relation-tree-route.spec.ts`; E2E `information-value-dispatch.e2e.spec.ts`, `resolution/__tests__/information-resolution.e2e.spec.ts`, `search-hybrid.e2e.spec.ts`; content checks `information-values`, `envelope-document-version-lifecycle`, `tort-evidentiary-methods`.

## DASHBOARD STATS (#1043)

Archivist describes its own data for Viewfinder's dashboard (`src/stats/`, `StatsModule`, WS `stats:get` / `stats:run-sweep` through Portal). Nothing here runs on a timer.

- **Counters** (`stats-counters.service.ts`): subscribe to `ThingChangeBus` and `DeletionEventBus`, so only committed writes count (a dry run or a rolled-back invoke counts nothing) and no write path counts for itself. One MULTI per announcement into the UTC hour's hash `rlc:stats:counters:<yyyymmddhh>` (25 h TTL): `created|updated|deleted:<collection or global>`, `renamed`, `resynced`; the last write's time, author and collection in `rlc:stats:last-write`. A write that announces nothing is not counted (the #951 policy spec keeps write paths on the buses); `thing-changed` (a new collection's own facts) isn't counted. `read(scope)` answers 24 hours: the caller's visible collections by name (names from `facts.collection_name`), global facts as `uid: null`, the rest summed into `other`, the last writer's name only for a write the caller can see.
- **Checks** (`stats-checks.service.ts`, SQL in `checks.sql.ts`): run when asked and the stored result (`rlc:stats:check:<name>`, 1 day TTL) is older than the request's `maxAge` (0 always runs); concurrent askers share one run; a check that fails answers `unavailable` with the reason. Taxonomy coverage and the last rebuild run again, however young their stored result, while a rebuild runs or once one has finished after it; `stats:get` also answers the rebuild's live status (`TaxonomyRebuildService.status()`), so the page can follow it. Postgres is the truth; Redis is only inspected: taxonomy coverage COUNTS lineage keys against distinct 1146/1726 left sides and subtypes keys against right sides (SCAN, never KEYS; no content comparison, the caches are correct by construction, #1047), amber while a rebuild runs, red over 1% short. Others: row counts, UID sequences behind their range's max (red), kinds not reaching 730000 (red, #1073), facts in a collection that is no collection (red), relation types in use not reaching 2850 (amber), embeddings against `countEmbeddableThingsQuery`, the last rebuild (`TaxonomyRebuildService.lastRebuild()`, kept in `rlc:stats:last-rebuild` when a rebuild ends). Each under 250 ms on dev.
- **Sweeps** (`stats-sweeps.service.ts`): `rootless-kinds`, `undefined-things` (named in other facts, no defining fact: 1,045 library references on dev), `name-drift` (left names disagree, leaving out lh = rh rows, #894). Run only by `stats:run-sweep` (admins: Portal and the handler both check), 30 s statement timeout, kept in `rlc:stats:sweep:<name>` with the collections of the facts naming each item; reading lists only items a visible or global fact names, the rest counted as `hidden`.
- **Scope**: whole-graph numbers are the same for everyone; anything naming a collection, a thing or a user follows the caller description Portal sends (`callerScope`).
- **Tests**: unit `stats/__tests__/stats-counters.service.spec.ts`, `stats-checks.service.spec.ts`, `stats-sweeps.service.spec.ts`; E2E `stats.e2e.spec.ts` (counters on commit only, red on a rootless kind and on lost lineage keys).

## THINGS CUT OFF FROM "ANYTHING" (#1397)

Finding and re-attaching things that don't reach 730000 (`src/reconciliation/`, `ReconciliationModule`, WS `reconcile:list-cut-off`, `reconcile:preview-attach`, `reconcile:attach` through Portal). A person's repair from Viewfinder's dashboard, never a graph method, so agents can't call it.

- **List** (`cut-off.service.ts`, SQL in `cut-off.sql.ts`): #1073's grounding rule (`fact/grounding.ts`) run over the whole graph, DOWN from 730000 (~1 s on dev, 30 s statement timeout; nothing on a timer). Each cut-off thing hangs below a BREAK: a dead end (something cut-off things point at by 1146/1726/1225 that has no 1146/1726 of its own, usually never defined) or a loop (kinds that are each other's supertypes, once, by the lowest member). Per break: what hangs below (kinds, values, individuals), up to 5 direct examples, the collection of the lowest visible fact pointing at it, and whether the caller may attach it (`classifyDeleteAccess` on that collection; a loop never). Deciding is unscoped; a break or thing is NAMED only when a defining fact naming it is in a visible collection or global, the rest is counted (`hidden`, `hiddenBelow`).
- **Attach** (`attach.service.ts`): writes `break > 1146 > target` with `FactService.submitBinaryFacts` and the caller's scope. That writer runs no Submit check, on purpose: a never-defined thing is unavailable to everyone, so Submit (and every method or form) refuses its first supertype. The attach tells the writer that this one thing is introduced here. Create access, the rule for definitions, the duplicate refusal, the cache reconcile and the `ThingChangeBus` announcement still apply. Refused as data, writing nothing: the break has a supertype (a loop member included) or nothing cut off below it; the target isn't a kind (a 1146 on its left, or 730000), is cut off itself, is the break or below it; individuals hang below and the target is a role, or a relation not under 4679 "correlation"; the target isn't public while the break is, or would be; the caller may not write the break's collection, which is that of a public fact pointing at it if there is one (no fallback to their default: a link only they could see would ground the thing in the caches while it looks broken to everyone else). An unseen break or target gets `CREATE_DENIED_MESSAGE`. Attaches run one at a time and re-check; afterwards the stored `rootless-kinds` check and sweep (`rlc:stats:check:rootless-kinds`, `rlc:stats:sweep:rootless-kinds`) are dropped. The optional "that …" clause is written with the library split (`fact/definition-split.ts`, shared with the interpreter's `definedAs`).
- **Tests**: unit `reconciliation/__tests__/cut-off.service.spec.ts`, `reconcile.handlers.spec.ts`; E2E `cut-off-list.e2e.spec.ts` (dead end, loop, hidden break and hidden things), `cut-off-attach.e2e.spec.ts` (grounds everything below, every refusal, opaque denial, admin).

## WHO WRITES A METHOD'S FACTS (#1454)

- **The caller rides beside the scope**: `MethodAuthor {username, personUid}` (`method-runtime.types.ts`) is threaded like `isAdmin`, `ownedCollections` and `libraryEdit`: in the trailing options object of `invoke`, `invokeWithFactDetails`, `dryRunInvoke`, `dryRunScript` and `commitScript` (and `ScriptCaller.author`), then `_invoke`'s last argument, `MethodContext.author`, and every nested-invoke closure (`_invoke`'s own and the DSL-override dry run's). A new entry point or nested path must pass it on, or its facts say "system" with no error.
- **The interpreter** writes `author = ctx.author?.username ?? METHOD_AUTHOR` ("system") and `author_uid = ctx.author?.personUid ?? null` at both fact-build sites (fact steps, so `for_each` bodies too, and fact captures). No bracket key overrides it. Method facts don't go through `forWireCreate`.
- **The wire needs it**: `callerOf` (`method-runtime/method-caller.ts`) reads `author`/`authorUid` from the payload; the four method handlers and the two library handlers refuse one without an author (`METHOD_CALLER_REQUIRED_MESSAGE`) before anything runs, so no wire call falls back to "system". Only in-process callers (fixtures, content checks) write "system".
- **The script key** hashes `author` (a plain column) and `author_uid` (a UID column), so the same caller gives the same key and another caller's commit is refused as `changed`. `LibraryEditService.preview`/`commit` take the admin as `author` the same way.
- **Tests**: unit `dsl/__tests__/method-caller-author.spec.ts`, `script/__tests__/script-key.spec.ts` (`scriptKey caller`), `websocket/__tests__/method-caller-routes.spec.ts`, `library/__tests__/library-edit-caller.spec.ts`; E2E `method-runtime/__tests__/method-caller-author.e2e.spec.ts`.

## THE LIBRARY IN METHOD CALLS (#1340)

The library is every collection setup loads from Gellish (UIDs below 1,000,000,000, `isLibraryCollection` in contracts' `delete-scope.ts`) and global facts. Inside a method call it is read-only for everyone, admins included: methods are what apps and agents call, so an admin's account used by one can't change the library by accident (an app running on an admin's account once renamed "physical object" through `rename`).

- **Guard** (`fact/library.ts`, `fact/delete-access.ts`): `callerScopeOf` marks every method call `libraryReadOnly`, and `classifyDeleteAccess` then answers `forbidden` for a library collection (`unseen` still wins for one the caller can't see). So every create, delete, update and rename a method reaches refuses it: `rename`, `changeSupertype`, `reclassify`, every `deprecate:`/`delete:` step and any write into the library, dry runs and script commits included. Where a site denies a row it holds (`assertCreateAccess`, `FactService.upsertFact`/`assertUpdatesAllowed`/`deleteFact`/`deleteFacts`, `EntityService.assertEntityDeletable`, `renameEntity`), `libraryDenial` gives the refusal that says why and names the collection (`LibraryReadOnlyError`, a method error: REST 422, a script's failed step); a hidden fact anywhere keeps the opaque denial. Outside methods (FactPanel, forms, `null` internal callers) the rules are #1045's, unchanged.
- **Rename's denial names the collection** when the caller can see every defining fact (`namedUpdateDeniedMessage`, which starts with `UPDATE_DENIED_MESSAGE`, so `isDenialMessage` still maps it to 403 in Portal and rethrows it from a script).
- **Library edits** (`src/library/`, `LibraryModule`, WS `library:preview-edit` / `library:commit-edit` through Portal, admins only): the deliberate way. Each runs the stored method (`rename`, `changeSupertype`, `reclassify`) as a one-step script with `libraryEdit` set (threaded from `dryRunScript`/`commitScript` through `invoke`, `_invoke`, the method context and nested invokes; `callerScopeOf` then leaves the library writable), so every check the method makes still applies, and writes in the collection of the fact it replaces. The preview is the script's dry run (plus, for a rename, the name now and how many facts carry it); the commit is a script commit (all or nothing, one at a time), refused as `changed` unless the preview's key (the script key, the current name and that count) still matches. Only for library things (something else is pointed back at the method); a thing the caller can't fully see gets `UPDATE_DENIED_MESSAGE`; a global replaced fact is refused (they can't write global yet).
- **Tests**: unit `fact/__tests__/library.spec.ts`, `entity-retrieval/__tests__/rename-entity-scope.spec.ts`, `library/__tests__/library-edit.service.spec.ts`; E2E `method-runtime/__tests__/library-read-only.e2e.spec.ts` (730044 for a user and an admin, dry run, delete, write, `libraryEdit`); content check `content-checks/library-edits.content.spec.ts` (the stored methods through the edits). E2E specs pick their collection with `collection_uid >= 1000000000`: an arbitrary pick was library collection 1042.

## ENTITY RENAME AND COLLECTIONS (#1074, #1072, #1288)

- **Entity rename** (`EntityRetrievalService.renameEntity`): a thing's name is copied into many fact columns, so a rename rewrites each name column, in one transaction, only on rows whose paired UID column is the thing, never by matching the old name: a homonym (same name, another UID) is untouched.
  - The pairs are a fixed list in the method (lh/rh object, relation, lh/rh role, unit, lh context, validity context). A new name column on `facts` must join it, or that column keeps the old name after a rename. The column names are interpolated into the SQL, which is safe only because the list is the code's own, never input.
  - The left pass skips a thing's self rows of the 1980 naming family (and its subtypes): their `lh_object_name` is an alias (synonym, abbreviation, code, inverse phrase …), and their right side, the thing's name, is renamed by the right pass. The exception is 5523 read "is symbolised by": the name is on the left and the symbol on the right, so the left pass renames it and the right pass skips it. This is `nameTextOf`'s rule (`src/graph/queries.pg.ts`): change both together.
  - Checked before any write, in this order: every defining fact (1146/1225/1726, the thing on the left) must be in a collection the caller may change (`classifyDeleteAccess`; no defining fact is refused, a hidden one gets the opaque `UPDATE_DENIED_MESSAGE`); only then `renameRefusal`, so a thing the caller can't see never reveals what it is.
  - `renameRefusal` refuses for everyone: collection entities (renamed through collection update, which also rewrites `collection_name`), method definitions (`RENAME_METHOD_REFUSAL`) and three system kinds the platform finds by NAME (`RENAME_SYSTEM_KIND_REFUSAL`). Its predicates mirror those lookups exactly: `MethodRegistry.resolveMethodDefKindUid` ("Relica method definition", 1146 → 911621), `publicGroupQuery` ("public fact collections", 1225 → 1330) and `SubmissionService.createPersonalCollection` ("personal collection of facts", 1146 → 970178). Change a lookup and its predicate together. #99 (identity by UID) removes the refusal and the name lookups.
- **Collection update** (`updateCollection`, rename or redescribe): `classifyDeleteAccess` on the collection itself (own default, owned, or admin + visible; renaming loses nothing, so one's own default is allowed), and on its 1225's own stored collection, which may be elsewhere or global. System collections are refused for everyone; every denial is the opaque `UPDATE_DENIED_MESSAGE`. Who may drop or empty a collection, and when it is refused: [`docs/dev/owned-collections.md`](../../docs/dev/owned-collections.md).
- **The collection list** (`getCollections`): with a caller description, each collection carries `writable`, the fact-create rule (#1102); the Modelling dropdown lists only those, so the rule stays in Archivist. `isPublic` is marked for everyone (#1312).
- **Public collections** (`src/fact/public-collections.ts`): the members (1227) of "public fact collections" (1225 → 1330, found by name), counting only GLOBAL facts for the membership and for the group itself, since only an admin may write a global fact. Every reader uses this one query: `getPublicCollectionUids`, `FactNames`, the embeddings refresh and the search eval; `docs/dev/fact-names.check.sql` and `docs/dev/public-memberships.check.sql` repeat it in SQL.
  - **Who may publish** (`src/fact/publication-access.ts`, #182): a membership fact is refused on every create and update unless the caller is an admin who can see the collection it names (else the ordinary create or update denial) and the fact is global (else `PUBLICATION_NOT_GLOBAL_MESSAGE`). An update is judged by the fact it would leave. A `null` scope (in-process) is exempt. A new write path calls `FactService.assertCreatesAllowed` or `assertUpdatesAllowed`, never `assertCreateAccess` alone.
- **New collections** (`SubmissionService.createCollection` and the signup default, `createPersonalCollection`): private, classified as a "personal collection of facts" by one INSERT stored in the collection itself, with the fact's UID reserved first, so the classification is never global, not even for a moment. Never directly under 970178 "collection of facts": Prism's setup makes every such collection that holds facts public.
- **Optional buses**: `EntityRetrievalService` and `SubmissionService` take `DeletionEventBus` and `ThingChangeBus` as `@Optional()`, so specs can build them without; `CoreModule` provides both. A module that builds these services without them writes with no announcements and no error.

## RESOLVE (#1309)

`search:resolve` answers which existing thing each mention means, for programs (an importer filling a method's parameter, the modeller agent filling a session field). Designed and measured in the resolve lab (its evaluation sets and harness are in a private repository, not published here).

- **Flow** (`src/resolve/`, `ResolveModule`, `ResolveService.resolve`, routed on `ArchivistGateway` through `SearchHandlers.handleResolve`):
  1. Refuse a hidden `under` or a hidden related or end UID (`resolveHiddenThingMessage`); an empty scope reads nothing.
  2. Find candidates (`candidate-nets.ts`).
  3. Keep, for a relation with both `ends` known, only the relations whose roles the ends can play (`fitsEnds`).
  4. Write an evidence card for each (`evidence-card.ts`).
  5. Ask NOUS's judge (`JudgeClient` → `nous.ai/judge`).
  6. For a matched relation, say which wording it used (`relation-reading.ts`, through `@relica/types` `relationReadings`; `via` is "name", "6066" or "1986"; 5138 and its subtypes read their 1986 phrases role 2 first, 4692, 5880, 5895 and 5896 their 6066 ones).
- **Reads** go through `ResolveReads` (`reads.ts`): one `memoised` instance per call, already scoped, so a batch's mentions share their reads, and the nets and cards are unit-tested on a fake graph (`__tests__/fake-reads.ts`).
- **The nets:**
  - **Name:** `search:hybrid` on the mention and its variants (`mention-normalise.ts`), with `searchFilterOf(want, under)` (`want-filter.ts`):

    | want | filter |
    |---|---|
    | `kind` | constraint, `under` or 730000 |
    | `individual` | individuals-of |
    | `value` | `valuesOf` |
    | `relation` | constraint 2850, excluding 790123 (state is under relation) |
    | `any` | none; plain values dropped |

  - **Description:** the same search on `context.description`.
  - **Neighbour:** a related thing's neighbours named close to the mention: one step, and a second step through 4767 (involvement) and 5138 (location) only, never through a kind.
  - **Cross:** the batch's other mentions' top 2 candidates' neighbours.
  - **Ranking** (`CandidatePool`): name hits first in their order, the rest by how many nets found them, cut at `RESOLVE_MAX_CANDIDATES` (8). In the lab the other nets added evidence, not recall, which is why each card's `signals.foundBy` lists them.
- **A card** holds:
  - names (1981/1982/1983/6066/1986 self-rows, 5523 symbols);
  - nature, category, definition, collection;
  - kinds and kind chain;
  - for a relation: readings and required roles;
  - up to 10 facts as stored sentences. Those touching a related thing come first, including through a shared scene or place, written "(with Morpheus)"; then the facts that describe it; then the rest;
  - signals.

  The text NOUS renders from a card must stay the lab's, field for field.
- **The judge** (`judge-client.service.ts`) never throws. NOUS away is `unavailable` at once; after a failure that might pass, it pauses 30 s, like `EmbeddingClient`. With no judge, every verdict is `ambiguous` and the candidates are still answered. NOUS owns the verdict rules; Archivist re-checks two of them: never `probably-new` when meaning search was `unavailable`, and never a UID off the list.
- **Tests:** unit specs in `resolve/__tests__/` (variants, filters, closeness, pool, nets, cards, readings, ends, judge client); `websocket/__tests__/search-resolve-route.spec.ts`; E2E `resolve/__tests__/resolve.e2e.spec.ts` (two same-named people told apart by context, no context → ambiguous, no judge, hidden UIDs, a relation's reading, empty scope).

## SUGGEST A SUPERTYPE (#1427)

`search:suggest-supertype` answers which existing kinds a new concept is a kind of. The pipeline was measured in the placement lab, place-eval (#1426; its evaluation sets and harness are in a private repository, not published here) and runs in NOUS's placer; Archivist reads and writes the cards.

- **Flow** (`src/placement/`, `PlacementModule`, `PlacementService.suggest`, routed on `ArchivistGateway` through `SearchHandlers.handleSuggestSupertype`):
  1. An empty scope reads nothing (every status `review`).
  2. Read the spine (`spine.ts` `spineQuery`): every 1146 fact in the caller's collections and global ones, by fact UID, definition = `full_definition` else `partial_definition` (the one measured). The order is part of what was measured too: the placer's questions show a kind's first few subtypes, in spine order. Over `PLACE_MAX_SPINE_ROWS` is refused.
  3. Find each concept's nearest kinds (`retrieval.ts`): `search:hybrid` on the word (constraint 730000, 40 hits) and `nearestKindsQuery` (the stored embedding nearest "term: definition", NO similarity cut, among the spine's kinds), each kept to the spine's kinds, cut to 24, merged by reciprocal rank (`mergeRanks`, names first in ties). The concepts are embedded in one call with a 3 s deadline; late or failing, the search is names only and `retrieval.vectors` is `unavailable`.
  4. Ask NOUS's placer (`PlacementClient` → `nous.ai/place`) with the whole spine. No kind is left out since #21: place-eval left out the 2012 "to occur" verb tree (192806, #1426), which Gellish 2020 doesn't have.
  5. Write each candidate's card from the spine (`Spine.card`).
- **The placer** (`placement-client.service.ts`) never throws, like `JudgeClient`: NOUS away is `unavailable` at once, a failure pauses 30 s. With no placer, the search's kinds come back as candidates, every status `review`. NOUS owns the status rules; Archivist re-checks two: a candidate (and an `existsAs`) must be a kind of the spine it sent, and nothing is `confident` without meaning search.
- **Time limits** nest: NOUS gives a call 22 s, `PLACE_TIMEOUT_MS` is 24 s, so with the search first the answer fits a WS request's 30 s.
- **Tests:** `placement/__tests__/spine.spec.ts` (order, the verb tree's pruning, cards, the merge), `placement.service.spec.ts`, `websocket/__tests__/search-suggest-supertype-route.spec.ts`; E2E `placement.e2e.spec.ts` (the real spine and its scope, the verb tree out of the search, the no-cut meaning scan, cards).

## SHARED QUERIES
`src/graph/queries.pg.ts` holds the SQL that several services share. `GraphServicePg.execQuery` takes the SQL and a list of parameters in the order below. A query there must be used by Archivist's own code (`src/__tests__/queries-used-policy.spec.ts`); import each one by name.

**The scope** is the caller's collections; global facts always count. In the queries marked *null reads all*, a null scope reads every collection, so only internal callers may pass one. The others answer only global facts for an empty scope.

| Query | Parameters, in order |
|---|---|
| `textSearchQuery` | relation types; exact match (boolean); the term; one collection (`''` = any); kinds the thing must be (empty = any); skip; page size; scope (*null reads all*) |
| `countTextSearchQuery` | the same without skip and page size |
| `uidSearchQuery` | relation types; the UID; one collection (`''` = any); skip; page size; scope (*null reads all*) |
| `countUIDSearchQuery` | the same without skip and page size |
| `individualsOfKindsQuery` | kinds (null = any); the term; one collection (`''` = any); scope; skip; page size. One row per individual, its lowest-UID classification |
| `countIndividualsOfKindsQuery` | the same without skip and page size |
| `hybridSearchQuery` | 1 the term; 2 relation types searched; 3 name relations (1980 and its subtypes); 4 scope, never empty; 5 `fuzzy`, `prefix` (names starting with the term) or `exact` (the whole name, any case); 6 kinds the thing must be (null = any); 7 only individuals (boolean); 8 the kinds of those individuals (null = any); 9 the kinds whose values are asked for (null = no values but pieces of information, and those only when 6 is null too); 10 number kinds, whose values never match fuzzily; 11 temporal kinds, whose individuals never match; 12 how many; 13 the collections names are matched in (null = all of 4). It narrows only which names match, and global names don't count then: what a thing is still reads all of 4; 14 information and the kinds under it |
| `vectorSearchQuery` | 1 the term's vector as text (`[0.1,…]`); 2 the model that made it, since only rows of that model compare; 3 how many; 4 scope, never empty; 5 kinds the thing must be (null = any); 6 only individuals (boolean); 7 the kinds of those individuals (null = any); 8 the kinds whose values are asked for (null as in 9 above); 9 number kinds, whose values never match; 10 temporal kinds, whose individuals never match; 11 the collections the thing must be defined in (null = any of 4); 12 the lowest cosine similarity that counts; 13 information and the kinds under it. Run it with `VECTOR_SEARCH_SETTINGS`: with pgvector's defaults a filtered scan comes back short (40 candidates can't fill the limit, and it stops after 20,000 rows) |
| `entityDefinitionsQuery` | things; scope. A filled `partial_definition` is preferred, then a 1146 over a 1225 over a 1726, then the lowest fact UID |
| `embeddableThingsQuery` | after this UID (`''` = the first page); how many; only these things (null = any); only things with a fact in this collection (null = any); temporal kinds; number kinds. Pages follow the text order of the UID column, not the numeric one |
| `countEmbeddableThingsQuery` | the last four of `embeddableThingsQuery` |
| `embedTextPartsQuery` | things; the public collections; name relations (1980 and its subtypes). A thing with no public or global defining fact is read from the collections that define it |
| `supertypes`, `subtypes`, `classified`, `factsAboutIndividual`, `allFactsInvolvingEntity` | the thing; scope (*null reads all*) |
| `classifiedMultiple` | kinds; scope (*null reads all*) |
| `allRelatedFactsQuery`, `allRelatedFactsQueryb` | two things, the facts from the first to the second (`b`: from the second to the first); scope (*null reads all*) |
| `allRelatedFactsQueryc`, `allRelatedFactsQueryd` | the thing, on the left (`d`: on the right); relation types; scope (*null reads all*) |
| `factsOnEitherEndQuery` | the thing; exact relation types; scope. Each fact once; which end plays which role is the caller's to read |
| `factsByRelationTypeQuery`, `countFactsByRelationTypeQuery` | relation types; scope (*null reads all*); skip and how many (not the count) |
| `specializationHierarchyInline` | the thing; relation types; scope (*null reads all*). Every ancestor's full set of parents; the order within a level is unspecified, so sort before taking "the first parent" |
| `getFactsBatch`, `getFactsBatchOnRelationType` | (relation types;) skip; how many. No scope: every collection |

## READS ACROSS COLLECTIONS
A caller sees global facts and the facts of their visible collections. This is every place Archivist reads facts, or something built from facts, where that rule could be broken, with what it means for other users. `src/__tests__/unscoped-read-policy.spec.ts` compares the list with the code both ways, so a new read fails the unit tests until it is added here, and a removed one until it is taken out.

**What is listed.** One entry for each symbol and kind of read, with `×N` when there are several:
- `sql`: SQL that names `facts`, `fact_history`, `fact_rows`, `entities` or `entity_embeddings` after `FROM` or `JOIN`, filtered or not;
- `cache`: a read of the lineage and subtype caches in Redis, which hold one answer for everyone;
- `helper`: a use of a name listed below, or of any `_…Internal` method;
- `scope`: `null` or `undefined` where a scope belongs, which many queries read as "every collection".

**The columns.** *Affects others* says what a fact in a collection the user can't see can change for them: what they **see**, what they **are refused**, or what **runs** when they call a method; or no. *Covered by* names the open issue that settles it, or says why it is safe. "The caller's collections are passed in" was decided by following the callers, because the SQL can't show it.

**Adding a read.** Pass the caller's collections if you can. Then add its row, and say what it does to other users. Portal is the only way in from outside, and having few callers, or none, doesn't make a read safe.

**What the test can't tell:**
- whether a verdict here is true;
- that a listed query was changed from filtered to unfiltered;
- that a variable holds `null` or `undefined`, when nothing at that spot looks like a scope;
- a table name put together at run time;
- that a call leaves out an optional scope;
- that an issue named here has been closed;
- reads in other packages.

### The reads
| File | Symbols | Reads | Affects others | Covered by |
|---|---|---|---|---|
| `cache/cache.service.ts` | `lineageKey` cache; `subtypesKey` cache | the names of the lineage and subtype keys | no | safe: they only build a key; each read through one is listed where it happens |
| `cache/cache.service.ts` | `reconcile` cache; `reconcileEntity` scope | the 1146 and 1726 facts above a changed thing, to rewrite its lineage and subtypes | sees, is refused, runs | #180: the caches are one copy for everyone, built from the facts of every collection. No private fact defines a public entity (#178), but a public definition can still be deleted or stop being public |
| `cache/taxonomy-invariant.ts` | `checkTaxonomyInvariant` cache ×6, scope | the caches and the facts they are built from, compared | no | safe: a check that E2E specs run on their own database; it answers no request |
| `cache/taxonomy-rebuild.service.ts` | `computeLineages` sql ×2, scope | every 1146 and 1726 fact | sees, is refused, runs | #180: the rebuild gives the caches the same content as `reconcile` |
| `cache/taxonomy-rebuild.service.ts` | `prune` cache ×2 | the lineage and subtype keys, to remove stale ones | no | safe: maintenance; it removes keys and answers how many |
| `embedding/embed-sync.ts` | `loadEmbedSources` cache ×3 | the subtypes of time, numbers and names, which decide what is never embedded | sees | #180: a supertype that stops being public can still leave an entity out of meaning search |
| `embedding/embed-sync.ts` | `storedRowsQuery` sql; `upsertUnchangedEmbeddingsQuery` sql | the stored text hashes | no | safe: maintenance; hashes are compared and never answered |
| `embedding/embedding-refresh.service.ts` | `definedByQuery` sql; `sync` scope | the things to embed again after a write | no | safe: only UIDs are read here; the text comes from `embedTextPartsQuery`, and the search over it is scoped |
| `entity-retrieval/entity-retrieval.service.ts` | `getCollections` cache, sql, helper | every individual classified as a kind of collection, then filtered by the caller's collections | sees | #133: an empty scope answers every collection |
| `entity-retrieval/entity-retrieval.service.ts` | `getCollectionFactCount` sql | the number of facts in one collection | no | safe: called only for a collection `getCollections` has decided to answer |
| `entity-retrieval/entity-retrieval.service.ts` | `updateCollection` sql; `deleteCollection` sql ×2 | the collection's own classification and membership facts, wherever they are stored | is refused | safe: a fact can only be written about a thing its writer sees, so a hidden use belongs to someone who sees this thing too; it stops the owner with the generic denial |
| `entity-retrieval/entity-retrieval.service.ts` | `renameEntity` sql | the thing's defining facts, wherever they are stored | is refused, sees | #195: a hidden defining fact stops the owner, with the generic denial. Once allowed, a rename changes the name in everyone's facts on purpose, and answers how many it changed, hidden ones included |
| `entity-retrieval/entity-retrieval.service.ts` | `renameEntity` cache | the subtypes of the naming relations, whose facts hold a name rather than the thing's own | sees | #180 |
| `entity-retrieval/entity-retrieval.service.ts` | `renameRefusal` cache, sql | whether the thing is a collection, a method or a system kind | is refused | #99, #180 |
| `entity-retrieval/entity-retrieval.service.ts` | `collectionReferencesOf` sql | facts elsewhere that name things defined only in this collection | is refused | #195: examples and counts come from the caller's collections, but a hidden definition of a thing makes a drop pass that would be refused, which tells that it exists |
| `entity-retrieval/entity-retrieval.service.ts` | `cutOffRefusal` sql ×2 | the facts a drop or an empty would delete, for the "anything" rule | is refused | #195: a hidden fact that mentions the thing makes it count as still in use, so the change is refused and the refusal tells that the fact exists. It stops the owner dropping or emptying the collection |
| `entity-retrieval/entity-retrieval.service.ts` | `emptyCollection` sql | the collection's own name | sees | safe: only who may change a collection's classification can give it another (#178) |
| `entity-retrieval/entity-retrieval.service.ts` | `getEntityType` sql | the first defining fact of any thing | sees, is refused | #195, #104: it answers what a hidden UID is, and the role checks use it |
| `entity/entity.service.ts` | `assertEntityDeletable` scope, helper | every fact that mentions the thing | is refused | safe: a fact can only be written about a thing its writer sees, so a hidden use belongs to someone who sees this thing too; it stops the delete with the generic denial |
| `entity/entity.service.ts` | `assertLeavesOthersDefined` helper | whether another thing would be left undefined and still mentioned | is refused | #195: the refusal tells the caller that a hidden fact mentions the thing |
| `entity/entity.service.ts` | `onlyUsedBy` scope, helper | every fact that mentions a value | sees | #195: a period, point or value that a hidden fact uses is kept, which tells that something uses it |
| `entity/entity.service.ts` | `factsInvolving` scope, helper; `deleteAll` helper | every fact that mentions what is deleted, and its periods, points and time values | sees | #195: the access check comes first, but a period, point or value that a hidden fact uses is kept, which tells that something uses it |
| `entity/entity.service.ts` | `timeRelations` cache | the subtypes of "location in time" | is refused | #180 |
| `entity/time-cascade.ts` | `factsMentioningAnyQuery` sql | every fact that mentions a period, point or time value | sees | #195: a period, point or value that a hidden fact uses is kept, which tells that something uses it |
| `events/facts-touched.service.ts` | `factsByUidQuery` sql | the facts named by UID after direct SQL | no | safe: maintenance from the server's own network, which Portal doesn't offer; it answers counts |
| `fact/duplicates.ts` | `storedFactsQuery` sql | facts with the same relation and ends | no | safe: the caller's collections are passed in. Internal writers pass none and compare with everything |
| `fact/fact-names.ts` | `relationWordingQuery` sql; `relationWordings` helper | a relation's names and phrases | no | safe: only those global, public or the caller's are kept; null, for internal writers, counts formal names from everywhere |
| `fact/fact-names.ts` | `anyStoredNameQuery` sql; `fillEntityNames` helper | the names of entities a write left unnamed | sees | #196: a name comes only from what the writer sees, but the fact's readers may not see it |
| `fact/fact-names.ts` | `exceptionKinds` cache | the subtypes of the relations stored the other way round | sees | #180 |
| `fact/fact.service.ts` | `getSubtypesCone` cache; `getClassified` cache; `getAllRelatedFactsImpl` cache ×2; `getRelatedOnUIDSubtypeCone` cache; `getFactInstancesOfRelation` cache | the subtypes of a kind or relation; the facts themselves are read in the caller's collections | sees | #180 |
| `fact/fact.service.ts` | `getFactsAboutKind` helper ×3; `getFactsAboutRole` helper; `getFactsAboutOccurrence` helper ×2; `getFactsAboutRelation` helper ×2 | a kind's partial definitions and role rules, beside facts that are scoped | sees | #195, #104: these four parts ignore the collections the action is given. Portal, the only way in from outside, has no route to it |
| `fact/fact.service.ts` | `assertUpdatesAllowed` helper | the stored fact an update names | no | safe: access is decided on it before anything is answered, and a hidden fact answers as not found |
| `fact/fact.service.ts` | `upsertFact` helper | the stored fact an update names | is refused | #195: a fact the caller can't see answers as not found, but in the check for "anything" a hidden fact that mentions the thing makes it count as still in use, so the change is refused and the refusal tells that the fact exists |
| `fact/fact.service.ts` | `assertUpdatesKeepGrounded` helper | the stored facts a batch of updates names | is refused | #195: a hidden fact takes part in the check, so a refusal can tell that it exists and something of what it says |
| `fact/fact.service.ts` | `confirmFact` sql; `confirmFactInRelationCone` cache, sql | a fact by its triple, or by lists of ends and relations | no | #195: no request reaches them today; they take no collections, so a route to them would answer hidden facts |
| `fact/fact.service.ts` | `deleteFact` helper ×3; `deleteFacts` helper ×3 | the stored fact, the uses of a value, and whether the thing stays defined | is refused | #195: a hidden use stops the delete with the generic denial, but a hidden mention of a thing losing its last definition is told, and `deleteFacts` counts hidden facts in the request as gone |
| `fact/fact.service.ts` | `collectionNameOf` scope | the name of the collection a fact is written to | no | safe: the caller's collections are passed in; null only for internal writers |
| `fact/fact.service.ts` | `submitBinaryFact` scope ×2; `submitBinaryFacts` scope ×2 | phrases and duplicates | no | safe: the caller's collections are passed in; null only for internal writers, which describe no caller |
| `fact/fact.service.ts` | `validateReclassification` cache, scope ×3 | every fact the individual takes part in, and the subtypes of "relation" | is refused | safe: on purpose, a hidden fact that the new kind would break stops the change, with the generic denial, which tells nothing |
| `fact/fact.service.ts` | `getBatchFacts` helper ×2 | pages of all facts, for an export | sees | #195: the action takes no collections. A client method for it exists, and Portal, the only way in from outside, has no route to it |
| `fact/fact.service.ts` | `getFactsCount` helper | how many facts there are | no | safe: one number about the whole graph, which the dashboard shows everyone |
| `fact/fact.service.ts` | `getUniqueFactValues` sql ×2; `buildFilteredExportQuery` sql | the facts an export would hold | no | safe: the caller's collections are passed in; an empty list answers nothing |
| `fact/fact.service.ts` | `relateByTriple` sql, scope ×3; `unrelateByTriple` sql, scope | the facts with this triple | no | safe: the caller's collections are passed in; null only for internal writers |
| `fact/fact.service.ts` | `relatedName` helper | a thing's first defining fact | no | safe: for internal writers only; a caller's names come from what they see |
| `fact/grounding.ts` | `staysDefinedQuery` sql | whether a thing keeps a definition, and whether anything mentions it | is refused | #195 |
| `fact/definition-access.ts` | `definitionsQuery` sql | the definitions of what a write defines or rests on, and what builds on an entity with none | is refused | safe: a public entity is judged by its public definitions; a hidden definition of the caller's own entity, older than the rule, refuses with the plain denial; an entity the caller can't see is passed over |
| `fact/visibility-access.ts` | `seenDefinitionsQuery` sql | whether each thing a write names has a definition the caller sees | no | safe: the caller's collections are passed in; a hidden and a missing thing answer alike |
| `fact/grounding.ts` | `definingRelations` cache | the subtypes of the defining relations | is refused | #180 |
| `fact/grounding.ts` | `groundingQuery` sql; `belowQuery` sql; `groundingOf` helper; `isGrounded` helper; `cutOffBy` helper; `beforeAndAfter` helper ×2 | every chain of supertypes up to "anything" | is refused | #195: the rule is about the whole graph, and a hidden thing in the way gives the generic denial, but a hidden fact that mentions the thing makes it count as still in use, so the change is refused and the refusal tells that the fact exists |
| `fact/grounding.ts` | `visibleNamesQuery` sql; `assertNoneCutOff` scope | the names of the things in the way | no | safe: the caller's collections are passed in; null only for internal deletes |
| `fact/public-collections.ts` | `publicGroupQuery` sql; `publicCollectionsQuery` sql | the public group and its members | no | safe: only global facts count, and only an admin can write one of these |
| `fact/relation-tree.ts` | `relationTreeOf` sql | the tree a thing belongs to along one relation | no | safe: the caller's collections are passed in |
| `fact/value-in-use.ts` | `valueUsesQuery` sql | every fact that uses a value | is refused | safe: a fact can only be written about a thing its writer sees, so a hidden use belongs to someone who sees this thing too; it stops the delete with the generic denial |
| `gellish-base/entity-metadata.query.ts` | `SEEDS` sql; `ENTITY_METADATA_QUERY` sql; `ENTITY_METADATA_DEPTH_QUERY` sql | nature, category and depth, from facts rather than the caches | no | safe: the caller's collections are passed in |
| `gellish-base/gellish-base.service.ts` | `_getSpecializationHierarchyImpl` cache | the lineage, which decides which steps are read; the facts are scoped | sees | #180 |
| `gellish-base/gellish-base.service.ts` | `_getSpecializationHierarchyInternal` scope | the whole chain above a thing | sees, is refused | #104, #195 |
| `gellish-base/gellish-base.service.ts` | `getSH` helper | the whole chain above a thing, as UIDs | sees | #195: the action takes no collections, and Portal, the only way in from outside, has no route to it |
| `gellish-base/gellish-base.service.ts` | `getEntities` cache | each thing's subtypes | sees | #180 |
| `gellish-base/gellish-base.service.ts` | `getEntities` sql, scope; `getSpecializationFacts` scope; `getQualifications` sql; `getFacts` sql; `getDefinitiveFactsBatch` sql; `_getTaxonomyFactsImpl` sql; `_getSpecializationFactImpl` sql; `_getQualificationFactImpl` sql; `_getClassificationFactImpl` sql; `_getSynonymsImpl` sql; `_getInversesImpl` sql; `_getFactImpl` sql | a thing's facts of one kind | no | safe: the caller's collections are passed in; the `…Internal` twins that pass null are listed on their own |
| `gellish-base/gellish-base.service.ts` | `basePhrasesOf` sql | a relation's base phrases | no | safe: the caller's collections are passed in with every name `getNamesWithInverses` reads; null only from the callers listed here |
| `gellish-base/gellish-base.service.ts` | `_getClassificationFactInternal` scope; `_getQualificationFactInternal` scope | what a thing is classified or qualified as | sees, is refused | #104, #196: used as the kind a role is checked against, and as a name |
| `gellish-base/gellish-base.service.ts` | `getClassificationFacts` helper | the classification of one thing | sees | #195: the action takes no collections, and Portal, the only way in from outside, has no route to it |
| `gellish-base/gellish-base.service.ts` | `getGroundingFacts` sql | the defining facts of what a query matched | sees | #194 |
| `gellish-base/gellish-base.service.ts` | `findEntityByClassificationAndName` sql | a thing by its kind and name | no | safe: only what the caller sees is found, the lowest fact UID first |
| `gellish-base/gellish-base.service.ts` | `_getCategoryInternal` scope; `_getCategoryImpl` cache ×7 | a thing's classification and the subtypes of each category's root | sees, is refused, runs | #180 |
| `gellish-base/gellish-base.service.ts` | `getPossibleRoles` cache, sql; `getPartialDefs` sql | a kind's role grants and the partial definitions up its chain | sees | #195, #104: only `getFactsAboutKind` uses them |
| `gellish-base/gellish-base.service.ts` | `getRequiredRole` helper, sql; `getEffectiveRequiredRoleFacts` helper, sql; `getRequiredRole1` helper; `getRequiredRole2` helper; `getRequiredRoles` helper; `getRequiringRelations` cache, sql | the roles a relation requires, and the relations that require a role | sees, is refused | #104 |
| `gellish-base/gellish-base.service.ts` | `_getPossibleRolePlayersInternal` scope; `grantRelations` cache; `_getPossibleRolePlayersImpl` cache, sql | who may play a role | sees, is refused | #104, #180 |
| `gellish-base/gellish-base.service.ts` | `withPlayerOnLeft` scope | which end of a grant is the player | no | safe: null means public and global phrases only; a relation's private names are listed under `fact/fact-names.ts` |
| `gellish-base/gellish-base.service.ts` | `_getFactInternal` scope | one stored fact by its UID | is refused | #195: its callers decide access on the fact before answering, except `assertUpdatesKeepGrounded` |
| `gellish-base/gellish-base.service.ts` | `_getDefinitiveFactsInternal` scope | a thing's defining facts | no | safe: used by `relatedName`, for internal writers only |
| `graph/graph.service.pg.ts` | `findFactByTriplet` sql; `findFactByTripletAndField` sql; `findClassificationFact` sql; `findFactByRelationship` sql; `findNameOf` sql; `findClassifiedEntityByName` sql | stored facts, names and things by their kind and name, for scaffold | no | safe: the caller's collections are passed in |
| `graph/queries.pg.ts` | `getFactsBatch` sql; `getFactsBatchOnRelationType` sql | pages of all facts | sees | #195: see `getBatchFacts` |
| `graph/queries.pg.ts` | `getFactsCount` sql | how many facts there are | no | safe: one number about the whole graph |
| `graph/queries.pg.ts` | `allFactsInvolvingEntity` sql | every fact that mentions a thing | is refused | #195: its callers pass null on purpose, and are listed in `entity/entity.service.ts` |
| `graph/queries.pg.ts` | `textSearchQuery` sql; `countTextSearchQuery` sql; `uidSearchQuery` sql; `countUIDSearchQuery` sql | names that match a search | sees | #133: null, which an empty scope becomes, reads every collection |
| `graph/queries.pg.ts` | `embeddableThingsWhere` sql; `embedTextPartsQuery` sql | the things to embed and their text | sees | safe: a public entity's text comes from public and global facts, any other's from the collections that define it, and only who may change all of those can add one (#178) |
| `graph/queries.pg.ts` | `hybridSearchQuery` sql; `vectorSearchQuery` sql; `has` sql; `entityDefinitionsQuery` sql; `individualsOfKindsQuery` sql; `countIndividualsOfKindsQuery` sql; `factsOnEitherEndQuery` sql | search matches, their definitions and a kind's facts | no | safe: the caller's collections are passed in; an empty list answers nothing |
| `graph/queries.pg.ts` | `specializationHierarchyInline` sql | the chain above a thing | sees, is refused, runs | #180: the caches are built with null; the other callers pass the caller's collections |
| `graph/queries.pg.ts` | `supertypes` sql; `subtypes` sql; `classified` sql; `classifiedMultiple` sql; `factsAboutIndividual` sql; `factsByRelationTypeQuery` sql; `countFactsByRelationTypeQuery` sql; `allRelatedFactsQuery` sql; `allRelatedFactsQueryb` sql; `allRelatedFactsQueryc` sql; `allRelatedFactsQueryd` sql | facts about a thing, a kind or a relation | no | safe: the caller's collections are passed in, by the services listed here; the reclassification check passes null, and has its own entry |
| `kinds/kinds.service.ts` | `getList` scope, sql ×2 | the list of kinds | no | safe: the caller's collections are passed in; the handler turns a missing list into an empty one, which answers nothing |
| `library/library-edit.service.ts` | `definingQuery` sql; `namingFactsQuery` sql | a library thing's defining facts, and how many facts carry its name | is refused, sees | #195: admins only. A hidden defining fact gives the generic denial, and the number counts hidden facts, because the rename changes them |
| `linearization/linearization.service.ts` | `calculateSpecializationHierarchy` scope; `calculateLineage` scope; `lineageWithOrder` scope | the chain above a thing | sees, is refused, runs | #133, #180: null builds the caches, and is also what the lineage handler makes of a missing scope |
| `method-runtime/authoring/method-authoring-gate.ts` | `checkDefine` scope | nothing: null is a method that doesn't exist yet | no | safe: not a scope |
| `method-runtime/authoring/method-authoring-gate.ts` | `lookups.requiredRoles` helper; `lookups.canPlay` helper | role rules, to check where a method is mounted | is refused | #104 |
| `method-runtime/authoring/method-authoring-gate.ts` | `lookups.lineageOf` cache | a relation's lineage | is refused | #180 |
| `method-runtime/authoring/method-authoring-gate.ts` | `checkDefine` helper; `checkRemove` helper; `checkBody` helper; `stored` helper; `mounts` helper; `kindName` sql; `answer` helper | installed methods, and the name of the kind one is mounted on | is refused, sees | #174, #195: admins only. Any definition counts as a method, whoever wrote it, and the name of the kind can come from a hidden fact |
| `method-runtime/authoring/mount-check.ts` | `checkMount` cache | a relation's lineage | is refused | #180 |
| `method-runtime/dsl/method-interpreter.service.ts` | `executeQueryBinding` scope; `executeGelQueryBinding` scope | the facts a `query:` binding matches | sees | #133, #194 |
| `method-runtime/method-author.service.ts` | `defineMethod` scope; `defineNativeMethod` scope | nothing: null writes without a caller's scope | no | safe: runs after the handler's admin check, or in-process |
| `method-runtime/method-author.service.ts` | `updateDefinition` scope | the stored definition an update changes | sees | #174: admins only. It takes any definition of the method and writes to it, in a hidden collection too |
| `method-runtime/method-author.service.ts` | `defineMethod` helper; `defineNativeMethod` helper; `updateDefinition` helper; `removeDefinition` helper, sql; `findMethodByName` helper, sql | installed methods by name or UID | is refused | #174: admins only. Any definition counts as a method, whoever wrote it; one stored in a hidden collection gives the generic denial |
| `method-runtime/method-registry.ts` | `resolveMethodDefKindUid` sql | the kind of method definitions, by name | runs | #99 |
| `method-runtime/method-registry.ts` | `lookup` helper, sql; `listForKind` helper, sql; `lookupByEntityUid` helper, sql; `mountsOf` sql; `listAll` helper, sql | method definitions and mounts, whoever wrote them | sees, runs | #174, #99 |
| `method-runtime/method-runtime.service.ts` | `hydrateFactRows` sql; `readFactRows` sql | facts a run created or deleted | no | safe: the run could write or delete them only because the caller may |
| `method-runtime/method-runtime.service.ts` | `getMethodDefKindUid` helper; `_invoke` helper; `listMethods` helper ×2; `resolve` helper; `dryRunInvoke` helper; `findOnChain` helper; `dispatchNatureOf` helper ×2; `resolveDispatchChain` cache, helper | what a thing is, its lineage, and the methods along it | sees, runs | #174, #180, #195: a refusal names a hidden value and its kind, and the lineage's UIDs |
| `method-runtime/native/native-registry.ts` | `kindLabel` sql; `isVisible` sql; `hasFact` sql; `shapeChainOf` sql ×4; `unitOfSpaceIn` sql; `BINDING_FUNCTIONS.definitionOr` sql; `BINDING_FUNCTIONS.unusedValueOf` sql; `carriedClassificationText` sql; `ASSERT_VALIDATORS.periodMayEnd` sql ×2; `ASSERT_VALIDATORS.mayTakeBlockShape` sql | facts of the thing a method works on | no | safe: the caller's collections are passed in; an empty list finds nothing |
| `method-runtime/native/native-registry.ts` | `BINDING_FUNCTIONS.unusedValueOf` helper | whether anything else uses a value | sees | #195: a value that a hidden fact uses is kept, which tells that something uses it |
| `method-runtime/native/native-registry.ts` | `NATIVE_READERS.getRequiredRoles` helper | the roles a relation requires | sees | #104 |
| `method-runtime/native/native-registry.ts` | `ASSERT_VALIDATORS.endsGrounded` helper | the chain up to "anything" | is refused | #180: a supertype or classification that stopped being public makes the change pass; the message names the thing only when the caller sees it |
| `method-runtime/native/native-registry.ts` | `reachesAnything` cache; `isKind` sql; `categoryOf` helper; `ASSERT_VALIDATORS.factMayBeWritten` cache; `ASSERT_VALIDATORS.nameMayBeGiven` sql ×2; `ASSERT_VALIDATORS.supertypeChangeValid` cache | whether a thing is a kind or a language, its category and its lineage | is refused | #180, #195: a definition that stopped being public can change the answer, and the refusal tells what a hidden UID is |
| `method-runtime/resolution/individual-dispatch.ts` | `individualDispatchOf` sql ×2, cache ×3 | a thing's first classification, its qualifications and their lineages | sees, runs | #180, #195 |
| `method-runtime/resolution/method-resolution.service.ts` | `buildTaxonomy` cache | the lineage shown with a returned thing | sees | #180 |
| `method-runtime/resolution/method-resolution.service.ts` | `resolveUid` helper; `dispatchOf` helper | what a returned UID is | sees | #195, #180 |
| `method-runtime/resolution/type-detector.ts` | `natureOf` sql ×3; `detect` sql ×4, cache ×2 | whether a UID is a fact, a kind or an individual, the fact itself, and its lineage | sees, runs | #195, #180 |
| `placement/placement.service.ts` | `embed` scope | nothing: null clears a timeout | no | safe: not a scope |
| `placement/retrieval.ts` | `nearestKindsQuery` sql | the stored vectors nearest to a text | no | safe: limited to the kinds of the spine, which is read in the caller's collections |
| `placement/spine.ts` | `spineQuery` sql | every supertype fact the caller sees | no | safe: the caller's collections are passed in |
| `pull/pull.parse.ts` | `buildPullQuery` sql | the facts a pull spec follows, in every collection | sees | #194: hidden facts are dropped from the answer, but the walk goes through them, so a visible fact reached that way can show under another part of the answer |
| `pull/pull.service.ts` | `loadRootFact` sql; `loadRootFacts` sql | the defining fact of the thing pulled | no | safe: the caller's collections are passed in |
| `pull/pull.service.ts` | `expandConeEdges` cache; `hasClassification` cache | the subtypes of a relation, and the lineage a `_type` is matched with | sees | #180 |
| `pull/push.service.ts` | `loadFactMetadata` sql | the stored facts a scaffold's payload names by UID | no | safe: the caller's collections are passed in, and a hidden fact is answered like a missing one |
| `query/GellishToSQLConverter.ts` | `generateLineageCTE` sql; `generateConeCTE` sql; `generateDescendantsCTE` sql | the subtypes or supertypes a query expands to | sees | #194 |
| `query/GellishToSQLConverter.ts` | `buildFilterOnlyQuery` sql; `processGellishQuery` sql | the facts of a query with one statement | no | safe: the caller's collections are passed in, as the query's filter. The handler answers nothing for an empty list; a missing one is on #133 |
| `query/GellishToSQLConverter.ts` | `processOrStatements` sql; `processMultiStatementQuery` sql ×4; `generateNegatedPattern` sql; `generatePlaceholderCTE` sql | the facts each statement of a query matches | sees | #194 |
| `query/query.service.ts` | `interpretQuery` helper | the defining facts of what a query matched | sees | #194 |
| `reconciliation/attach.service.ts` | `judge` helper ×4 | the chains below and above the two things, and the target's category | is refused | safe: on purpose, what is hidden below is only counted, and names are given only when the caller sees them |
| `reconciliation/attach.service.ts` | `underCorrelation` cache | the target's lineage | is refused | #180 |
| `reconciliation/cut-off.sql.ts` | `attachEndQuery` sql | one end of an attach, its name in the caller's collections | is refused | #180: whether it already has a supertype is read in every collection, so one that stopped being public counts |
| `reconciliation/cut-off.sql.ts` | `cutOffBreaksQuery` sql; `thingClassesQuery` sql | everything cut off from "anything" | sees | #180: a supertype that stopped being public can put an entity on the list or take it off. Names and samples come from the caller's collections, and what is hidden is only counted, on purpose |
| `resolve/candidate-nets.ts` | `kindsOf` cache ×3 | the subtypes of naming, involvement and location relations | sees | #180 |
| `resolve/reads.ts` | `limited` cache; `memoised` cache | subtypes, passed through | sees | #180 |
| `resolve/relation-reading.ts` | `readingsOf` cache | the subtypes of "located in" | sees | #180 |
| `resolve/resolve.service.ts` | `readsFor.requiredRoles` helper | the roles a relation requires, shown on its card | sees | #104 |
| `resolve/resolve.service.ts` | `readsFor.coneOf` cache; `readsFor.canPlay` cache | subtypes and lineages; players are read in the caller's collections | sees | #180 |
| `search/never-fuzzy.ts` | `coneOf` cache; `conesOf` cache | a kind's subtypes | sees | #180 |
| `search/search.service.ts` | `executeSearch` scope | names that match a plain search | sees | #133 |
| `search/search.service.ts` | `searchHybrid` scope | nothing: null means no narrowing to one collection | no | safe: the caller's collections are passed beside it, and an empty list answers nothing |
| `search/search.service.ts` | `searchHybrid` cache ×5; `conesOf` cache; `namingRelTypes` cache ×2; `kindCone` cache ×2; `coneOf` cache | the subtypes a search is limited to | sees | #180 |
| `stats/checks.sql.ts` | `rootlessKindsSweepQuery` sql | kinds that never reach "anything" | sees | #134 |
| `stats/checks.sql.ts` | `undefinedThingsSweepQuery` sql; `nameDriftSweepQuery` sql; `sweepItemsContextQuery` sql | undefined things, differing names, and what each is called | sees | #134 |
| `stats/checks.sql.ts` | `taxonomyEntitiesQuery` sql; `rowCountsQuery` sql; `uidSequencesQuery` sql; `rootlessKindsCountsQuery` sql; `danglingCollectionsQuery` sql; `unrootedRelationsQuery` sql; `embeddedCountQuery` sql | counts over the whole graph | no | safe: numbers only, the same for everyone by design |
| `stats/stats-checks.service.ts` | `taxonomyCoverage` cache ×2; `embeddingsCoverage` cache ×2, scope | how many cache keys and embeddings there are | no | safe: numbers only, the same for everyone by design |
| `stats/stats-counters.service.ts` | `collectionNames` sql | the names of collections | no | safe: asked only for the collections the caller sees |
| `submission/submission.service.ts` | `insertOwnedCollection` sql | the kind "personal collection of facts", by name | runs | #99 |
| `uid/uid.service.ts` | `syncWithDatabase` sql ×2 | the highest fact and entity UIDs | no | safe: maintenance; it sets the sequences and answers nothing about a fact |
| `validation/validation.service.ts` | `isNameFactP` helper | a relation's lineage | is refused | #180 |
| `validation/validation.service.ts` | `canPlayRoleP` helper ×5; `simpleValidateBinaryFact` helper ×4; `isClassifiedAsP` helper ×2 | role rules, and what a thing is classified as | sees, is refused | #104 |
| `websocket/handlers/entity.handlers.ts` | `handleEntityTypeGet` helper | what a UID is | sees | #195 |
| `websocket/handlers/fact.handlers.ts` | `handleGetRelationNames` scope | every name of a UID | sees | #195 |
| `websocket/handlers/fact.handlers.ts` | `handleGetRequiredRoles` helper | the roles a relation requires | sees | #104 |
| `websocket/handlers/fact.handlers.ts` | `handleFactCount` helper | how many facts there are | no | safe: one number about the whole graph |
| `websocket/handlers/fact.handlers.ts` | `handleFactBatchGet` helper; `handleGetClassificationFacts` helper; `handleGetSH` helper; `handleGetFactsAboutKind` helper; `handleGetFactsAboutRelation` helper | the reads of the same names above | sees | #195, #104: Portal, the only way in from outside, has no route to these actions |
| `websocket/handlers/lineage.handlers.ts` | `handleLineageGet` scope | the chain above a thing | sees | #133: a missing scope becomes null. Portal has no route to it |
| `websocket/handlers/search.handlers.ts` | `handleUidSearch` scope | nothing: null means no narrowing to one collection | no | safe: the caller's collections are passed beside it; a missing list is `executeSearch`'s entry |

### Names that read every collection
Using one of these is a read of its own, so add a new method or query here when it reads without a scope: `getGroundingFacts`, `getPartialDefs`, `getPossibleRoles`, `getRequiringRelations`, `getRequiredRole`, `getRequiredRole1`, `getRequiredRole2`, `getRequiredRoles`, `getEffectiveRequiredRoleFacts`, `canPlayRoleP`, `individualDispatchOf`, `natureOf`, `typeDetector.detect`, `getEntityType`, `getFactsCount`, `getFactsBatch`, `getFactsBatchOnRelationType`, `getBatchFacts`, `getSH`, `getClassificationFacts`, `getFactsAboutKind`, `getFactsAboutRelation`, `allFactsInvolvingEntity`, `valueUsesQuery`, `staysDefinedQuery`, `groundingQuery`, `belowQuery`, `groundingOf`, `isGrounded`, `factsMentioningAnyQuery`, `relationWordingQuery`, `anyStoredNameQuery`, `resolveMethodDefKindUid`, `registry.lookup`, `registry.listForKind`, `registry.lookupByEntityUid`, `registry.mountsOf`, `registry.listAll`, `confirmFact`, `confirmFactInRelationCone`, `onlyUsedBy`, `resolveDispatchChain`, `getCollectionFactCount`.

## AI DEVELOPMENT CONTEXT
- **When to Modify**: Adding new knowledge graph operations, fact types, search capabilities, or query features
- **Related Files**: 
  - packages/websocket-contracts/src/services/archivist/ (contract definitions)
  - packages/types/src/ (shared TypeScript types)
  - CLAUDE.md patterns for service responsibilities
- **Contract Integration**: All WebSocket actions defined in websocket-contracts with Zod validation
- **Architecture Notes**: 
  - Gellish ontological modeling language for semantic relationships
  - Fact-based knowledge representation with UIDs
  - Taxonomy caches in Redis, correct by construction (see Taxonomy caches); other reads go to PostgreSQL
  - Event-driven updates to connected clients via WebSocket broadcasts

## TROUBLESHOOTING
- **Service Won't Start**: Check the PostgreSQL and Redis connections; verify environment variables
- **Database Connection Issues**: Ensure all databases are running; check connection strings and credentials
- **WebSocket Problems**: Verify websocket-contracts alignment; check that the action has a route on `ArchivistGateway`
- **Performance Issues**: `EXPLAIN` the slow query in PostgreSQL; review graph query patterns (recursive CTEs over 1146)
- **Memory Issues**: Large graph traversals can consume memory; implement pagination for large result sets

---
*This documentation is optimized for AI development assistance. For API details, see [WebSocket Contracts](../websocket-contracts/WEBSOCKET_API_DOCS.md)*