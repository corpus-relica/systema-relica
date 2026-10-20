# Archivist

Archivist is Systema Relica's fact store ("The Librarian"). It keeps the knowledge graph in PostgreSQL, keeps the taxonomy caches in Redis, and answers the other services over WebSocket on port 3000.

Everything in the graph is a Gellish fact: one row of the `facts` table relating two things through a relation, each with its own UID. Kinds form a taxonomy through 1146 "is a specialization of" (and 1726 "is a qualification of" for values), rooted at 730000 "anything"; individuals are classified under kinds through 1225.

This README is an overview. [AODF.md](./AODF.md) has the details: file references, invariants, and how each part behaves. The message contracts are in [`@relica/websocket-contracts`](../websocket-contracts/README.md).

## What it does

- **Stores and reads facts.** Every fact Archivist writes carries its names, the relation by its reading phrase (#1109). UIDs come from the Postgres sequences `fact_uid_seq` and `entity_uid_seq` (#926).
- **Checks every write before it lands.**
  - Submit's check (`FactService.checkBatch`): roles, role players, names, dates.
  - No duplicate facts (#810).
  - No thing left without a defining fact while other facts mention it (#810).
  - The caller's create, update and delete rules, from the caller description Portal sends (#1045, #1072, #1102).
- **Keeps the taxonomy caches.** Each entity's C3 lineage and its subtypes live in Redis, are reconciled after every committed write, and are correct by construction (#1047).
- **Searches.**
  - `search:general` finds names by substring.
  - `search:hybrid` ranks names by trigram similarity (#959) and adds meaning matches from `entity_embeddings` through NOUS (#963–#965).
- **Answers queries.** GEL, the Gellish query language, is converted to SQL ([src/query/GEL_SPEC.md](./src/query/GEL_SPEC.md)). Pull specs answer one thing in a given shape ([docs/pull-push/](./docs/pull-push/README.md)).
- **Runs graph methods.** Method definitions live in the graph. The method runtime:
  - dispatches a call by the target's kind;
  - runs a DSL body or a native reader;
  - dry-runs in a rolled-back transaction;
  - invokes all or nothing, refusing what Submit's check would refuse (#1054, #1266);
  - runs and commits scripts of calls (#1264, #1276).

  See [docs/METHOD_RUNTIME_API.md](../../docs/METHOD_RUNTIME_API.md).
- **Announces changes.** Committed deletions and rewrites go to the connected services, so Aperture keeps users' environments in step (#1050, #1377).

## Where it sits

```
Portal ────┐                              ┌─ PostgreSQL: facts, entity_embeddings,
Clarity2 ──┤                              │              UID sequences
Aperture ──┼── WebSocket :3000 ── Archivist ┤
Prism ─────┘                              └─ Redis: taxonomy caches (lineage, subtypes)
                                    │
                                    └── WebSocket ── NOUS :3006 (embeddings only, optional)
```

- **WebSocket only.** `ArchivistGateway` (`src/websocket/archivist.gateway.ts`) holds every socket route and hands each action to a handler in `src/websocket/handlers/`.
  - A handler with no route on the gateway is never called.
  - No REST controllers are registered, so the Swagger page at `/api` is empty.
- **No authentication at the gateway.** Portal is the auth boundary:
  - It describes the caller from the session: visible collections, writable collections, default collection, admin.
  - Archivist's rules decide at the data.
  - Only services inside the system reach port 3000; on the droplets, UFW keeps it closed.
- **NOUS is the one service Archivist calls, and it's optional** (embeddings only, #962).
  - Without it, search answers by name only (`retrieval.vectors: "unavailable"`, never an error).
  - Embedding backfills wait until NOUS is back.

## Source layout

| `src/` | What's there |
|---|---|
| `websocket/` | The gateway (the only socket routes), one handler class per domain, the change broadcasts |
| `fact/` | `FactService`: create, update, delete. Also: naming (`fact-names.ts`), duplicates, grounding, values in use, access rules, relation trees |
| `validation/` | `ValidationService`: the per-fact checks behind Submit's check |
| `graph/` | `GraphServicePg`: the pool and transaction scopes (`transaction-scope.ts`). The SQL lives in `queries.pg.ts` |
| `cache/` | `CacheService` (taxonomy caches, `reconcile`), the rebuild job, the invariant check |
| `linearization/` | C3 lineage, parent order, the core sample |
| `gellish-base/` | Ontology reads: categories, required roles, role players, hierarchies, entity metadata |
| `search/` | General and hybrid search, the merge, the never-fuzzy rules |
| `embedding/` | The NOUS client, the backfill job, the write-path refresh |
| `query/` | The GEL parser and SQL converter |
| `pull/` | Pull specs (`pull:fetch`) and push |
| `method-runtime/` | Registry, DSL parser and interpreter (`dsl/`), native readers and validators (`native/`), result hydration (`resolution/`), scripts (`script/`), checked authoring (`authoring/`) |
| `concept/`, `entity-retrieval/` | Entity deletes. Collections: create, update, drop, empty. Renames |
| `events/` | `DeletionEventBus`, `ThingChangeBus` |
| `uid/` | UID allocation from the sequences |
| `submission/` | Dates and collection creation |

## Running it

Archivist needs PostgreSQL (with pgvector, for `entity_embeddings`) and Redis. Start both with `yarn docker:up` from the repo root; the local Postgres image builds pgvector in (`docker/databases/postgres.Dockerfile`).

```bash
yarn workspace @relica/archivist start:dev   # nest watch, port 3000
yarn workspace @relica/archivist start:prod  # node dist/main
```

**Settings.** Archivist reads the root `.env`, then the root `.env.local`; exported variables win over both.

| Variable | Default | Use |
|---|---|---|
| `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `localhost`, `5432`, `postgres`, `password`, `postgres` | The fact store |
| `REDIS_URL`, `REDIS_PASSWORD` | `redis://localhost:6379`, `redis` | The taxonomy caches |
| `NOUS_HOST`, `NOUS_PORT` | `localhost`, `3006` | Embeddings |
| `EMBEDDINGS_REFRESH` | on | `off` stops re-embedding things after writes |

**Schema.**
- `db/init.sql` bootstraps an empty database.
- The migrations in `db/migrations/` are applied by hand on every environment ([README](../../db/migrations/README.md)).
- Prism loads the seed (`seed_xls/`) and then starts Archivist's cache rebuild and embeddings backfill.

## Operations

Run each of these from the repo root:

```bash
yarn workspace @relica/archivist taxonomy:reconcile <uid…>   # after a psql patch to 1146/1726 facts
yarn workspace @relica/archivist taxonomy:rebuild            # after a seed or snapshot restore only
yarn workspace @relica/archivist taxonomy:status
yarn workspace @relica/archivist embeddings:backfill [--collection <uid> | --uids a,b] [--force]
yarn workspace @relica/archivist embeddings:status
yarn workspace @relica/archivist embed:probe [--watch 5]     # is NOUS answering embeddings?
```

- The rebuild and the backfill are jobs: the command starts the job and polls it.
- Never start a second one because a request timed out.

## Tests

Run these one at a time, never in parallel, at 512 MB:

```bash
yarn workspace @relica/archivist test           # unit specs
yarn workspace @relica/archivist test:e2e       # E2E and integration specs, each file on its own database clone
yarn workspace @relica/archivist content:check  # checks of the real graph methods on a fresh clone of dev, on demand
```

- **`test:e2e`** never touches the dev database or Redis:
  - Each spec file gets a `relica_test_*` copy of the `relica_seeded` template, a `pg_dump` of dev.
  - Redis index 15 is re-copied for each file from the template's copy in index 14.
  - Rebuild the template with `yarn workspace @relica/archivist e2e:template --refresh`.
- **`content:check`** (`content-checks/`) tests what the graph holds, not the platform. Never run it alongside `test:e2e`.
- **The search eval** (`search:eval`, see [search-eval/README.md](./search-eval/README.md)) scores search against the running dev services.

AODF.md ("Testing Approach") has the rules E2E specs follow.

## More

- [AODF.md](./AODF.md): how each part works, with file references
- [docs/websocket-api.md](./docs/websocket-api.md): the WebSocket handlers
- [docs/pull-push/](./docs/pull-push/README.md): pull and push
- [docs/METHOD_RUNTIME_API.md](../../docs/METHOD_RUNTIME_API.md): the graph methods
- [docs/dev/owned-collections.md](../../docs/dev/owned-collections.md): collections and who may write where
- [docs/dev/modelling-expressions.md](../../docs/dev/modelling-expressions.md): how each construct is written as facts
- [ADR-013](../../docs/dev/ADR/013-neo4j-to-postgresql-migration.md): why the store is PostgreSQL
