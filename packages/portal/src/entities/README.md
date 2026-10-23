# Batch entity metadata

`POST /retrieveEntities/metadata` is an authenticated read returning entity nature, quintessential category and depth.

```json
{ "uids": [123, 456] }
```

```json
{
  "entities": [
    { "uid": 123, "nature": "individual", "category": "physical-object", "depth": 6 },
    { "uid": 456, "nature": "kind", "category": "anything" }
  ]
}
```

- Maximum **500 input entries**, counted before deduplication. Each UID must be a positive JavaScript safe integer. Chunk larger requests at the caller.
- Duplicate UIDs produce one result, in first-occurrence order. Empty input returns `{ "entities": [] }`.
- Portal resolves collection visibility from the authenticated user. Request-supplied scope is ignored. Both defining facts and every taxonomy edge are scoped. NULL-collection reference facts retain existing read behavior when scope is nonempty; empty scope returns no entities.
- Entities without visible defining facts are omitted. Universal root 730000 is a special case: it returns nature/category `anything` when referenced by visible facts. No missing/deleted/ambiguous status variants are returned.
- Nature is `kind`, `individual`, `qualification`, or `anything` (universal root only).
- Category precedence is `physical-object`, `role`, `information`, `aspect`, `occurrence`, `state`, `relation`, then `anything`. For individuals, consider all visible classifiers using that same precedence. No classifier-depth calculation is performed. Qualification ancestry includes relation 1726 alongside specialization 1146.
- `anything` is a successful category for an accessible entity outside the seven categories; it is never a substitute for a failed request.
- `depth` (#1401) is how many steps the entity stands below its category root (`anything`: below 730000) along the longest route through the caller's 1146/1726 facts. The roots and 730000 are 0, a value is one below its kind, and an individual stands at its deepest kind. It is omitted when no visible route reaches the root (a hidden middle fact, or a cycle on the way up). The graph places kinds by it, so this route always asks for it.

Success uses HTTP **200** and exactly the `{ entities }` envelope. Invalid input uses **400**, absent authentication **401**, and upstream metadata failures **502**, with ordinary Nest error bodies (`statusCode`, `message`, `error`). Scope-service authentication/authorization failures retain their normal HTTP errors. Swagger at `/api/docs` describes the request/response schemas.

The internal action is `EntityActions.METADATA_GET` (`entity:metadata-get`). `ArchivistSocketClient.getEntitiesMetadata(uids, visibleCollections, { depth })` sends one request, validates the result and rejects failed acknowledgements. Depth is opt-in there (`withDepth` in the message), since Archivist's search and Clarity2's checks don't need it. Shared Zod schemas/types and `ENTITY_METADATA_BATCH_LIMIT` are exported by `@relica/websocket-contracts`.

Archivist uses one parameterized SQL query per nonempty authorized batch, with cycle-safe ancestry deduplication. It neither downloads Redis cones nor performs per-UID remote requests. Existing singular type/category and `concept/entities` endpoints remain unchanged. Semantic cache coherence is outside this endpoint's scope.

## Validation

Run the PostgreSQL fixture suite explicitly:

```sh
ENTITY_METADATA_PG_TEST=1 yarn workspace @relica/archivist test --runInBand --testPathPattern=entity-metadata
```

It loads PostgreSQL connection configuration from the environment/root `.env`, uses a connection-local temporary `facts` table, and leaves persistent facts untouched. It covers scopes, all roots, individual/qualification/category precedence, cycles and batch query counts, and prints fixture timings for 1 versus 500 resolved UIDs. These are fixture measurements, not production-scale benchmarks.
