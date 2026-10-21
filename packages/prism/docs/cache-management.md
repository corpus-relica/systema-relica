# Caches and Prism

Prism builds no caches. Archivist owns the taxonomy caches and the entity embeddings. Prism asks Archivist to build them during setup and when an admin presses the rebuild button, and it polls Archivist until the job is done.

## The taxonomy caches

The caches are kept in Redis by Archivist (#1047):
- `rlc:entity:<uid>:lineage`: an entity's C3 lineage;
- `rlc:entity:<uid>:subtypes`: everything under it.

Every Archivist write path reconciles them after its COMMIT, so they are correct by construction. A rebuild is for bootstrap only: after a seed, after a snapshot restore, or for a one-time cleanup. Routine maintenance needs none. See Archivist's [AODF](../../archivist/AODF.md) ("Taxonomy caches").

There is no per-entity facts cache. Which facts an entity takes part in is answered by Postgres (#1044).

### Rebuild sequence

Setup and the rebuild button run Archivist's `taxonomy:rebuild` job and poll its status, so a build produces exactly what Archivist's write paths maintain:

1. **Computing** (0–70%): every taxonomy entity's lineage, with the same code Archivist's write paths use. Nothing is written yet. A query error fails the job. Entities with no C3 lineage are reported and skipped.
2. **Writing** (70–90%): `rlc:entity:<uid>:lineage` for each entity, and each `rlc:entity:<uid>:subtypes` set swapped in whole.
3. **Pruning** (90–100%): lineage and subtypes keys that no taxonomy fact implies are removed.

It takes about 24 s on dev-sized data. Writes made during a run can be overwritten, so don't rebuild a busy system.

## Entity embeddings after setup (#963)

After the taxonomy caches, setup runs Archivist's embeddings backfill (the `building_embeddings` stage) and waits for it:
- It makes one embedding per thing in `entity_embeddings`, embedded by NOUS.
- It never fails setup. When NOUS is down or has no `OPENAI_API_KEY`, the stage ends as skipped, search stays trigram-only, and the operator runs `yarn workspace @relica/archivist embeddings:backfill` later.
- A rerun re-embeds only what changed.

The rebuild button doesn't run it.

## Where Prism starts the jobs

| Caller | Prism code | Archivist job |
|---|---|---|
| Setup, `building_taxonomy_cache` | `CacheService.buildTaxonomyCache` (`src/cache/cache.service.ts`) | `taxonomy:rebuild-start`, polled every second through `taxonomy:rebuild-status`. Anything but `complete` fails setup. |
| Setup, `building_embeddings` | `CacheService.buildEmbeddings` | `embeddings:backfill-start`, polled while `running` or `waiting`. A failure skips the stage. |
| `cache/rebuild` (the rebuild button on Viewfinder's Settings page; Portal lets only admins call it, #1381) | `CacheService.rebuildAllCaches` | `taxonomy:rebuild-start` only |

- `cache/rebuild` answers as soon as the job starts. Follow it with `cache/get-status`, or listen for `cache-status-update` (see [websocket-api.md](./websocket-api.md)).
- Only one rebuild runs at a time; a second request is answered "Cache rebuild already in progress".
- Prism's status (`idle | rebuilding | complete | error`, with `progress` and `message`) lives in memory and starts `idle` on every restart.

## Rebuilding without Prism

From the Archivist machine, the CLI does the same and waits for the result:

```bash
yarn workspace @relica/archivist taxonomy:rebuild   # start and poll; exits 1 on failure
yarn workspace @relica/archivist taxonomy:status
```

- **After a psql patch:** if it touched 1146 or 1726 facts, reconcile the entities you touched instead of rebuilding: `yarn workspace @relica/archivist taxonomy:reconcile <uid…>`.
- **Never start a second rebuild because a request timed out.** Starting while one runs just reports the running job.

## Prism's own use of Redis

Prism connects to Redis (`REDIS_URL`, `REDIS_PASSWORD`) only to run `FLUSHALL`: on reset, and when Try again empties a setup that never finished (#1382). That clears every Redis database, the taxonomy caches included, so a new setup rebuilds them.
