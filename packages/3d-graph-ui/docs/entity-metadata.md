# Entity metadata for graph display

`GraphView` requires `resolveEntities: (uids: Uid[]) => Promise<EntityMetadata[]>`
in place of the old `categories` prop. `EntityMetadata` is the shared contract's
`{ uid, nature, category, depth? }`; `depth` (#1401) is how many steps the entity
stands below its category root along the longest route through the user's facts
(0 for the roots, a value one below its kind, an individual at its deepest kind),
absent when unknown. Portal's route always answers it. Viewfinder supplies a stable adapter over its authenticated
Axios client to `POST /retrieveEntities/metadata`, validates the response, and unwraps
`entities`. The graph has no Portal, collection-scope or authentication implementation.

Every UID the graph takes or hands back is text (`Uid` from `@relica/types`, #33): node
and edge ids, `selectedNode`, `paletteMap` keys, the click and affordance callbacks, and
the metadata. A `#` number UID ("#34E-1") is a node like any other. Layouts never read a
UID as a number: a node's starting jitter comes from `uidSeed` (a digit UID's own value,
any other UID a hash of its text, always finite), and an order over UIDs uses
`compareUids`, so a layout's signature is the same whatever order nodes arrive in.

Facts still determine membership: only their left/right endpoints become nodes.
After each reconciliation, the graph requests metadata for displayed endpoints,
regardless of whether classification relations are displayed. Metadata never adds
facts, classifiers, nodes or edges. The standalone demo supplies explicit fixtures.

## Store and request lifecycle

Each graph RootStore owns one EntityMetadataStore, shared by current and future
layouts. It coalesces demand in a microtask, chunks at the shared 500-UID limit,
and permits two simultaneous batches. Requests for a UID are deduplicated, including
remove/re-add while a request is pending. Viewfinder applies a 10-second HTTP timeout.

Displayed entries are retained. At most 2,000 inactive entries are retained in LRU
order (most recently displayed/explicitly replaced); eviction removes status as
well as data. Storage is O(displayed UIDs + 2,000 + in-flight batch data), so a large
scene does not thrash by evicting its own visible nodes. Removed queued nodes are
not fetched. Late results can populate retained metadata, never graph membership.

`get(uid)` is an observable lookup; rendering it does not mutate caches. Operational
status is queued, pending, ready, failed or omitted. Failed/malformed requests and
successful responses omitting inaccessible UIDs do not invent `anything` metadata.
They settle without automatic retry loops. Unsuccessful entries without known data
may retry on removal/re-entry; successful cached entries are reused.

Internal extension boundaries:

- `replace(entities)` publishes supplied metadata and supersedes older responses.
- `refresh(uids)` queues displayed UIDs, preserving their known data during the
  request and on failure; inactive entries are invalidated for their next use.
- `start()` / `stop()` manage a graph lifetime. Stop clears cache/demand and retires
  completions by generation. Already-issued promises keep their concurrency slots
  until they settle; they cannot publish into a restarted lifetime.

There is no live semantic cache coherence. Taxonomy/classification edits and changes
to the same user's collection visibility need a separate refresh design. Environment
changes, callback identity changes, token refresh and future layout switches do not
invalidate metadata. Unmount ends the cache lifetime. Viewfinder's SessionGraphView
renders only while authenticated and keys GraphView by user identity; logout removes
it, and user changes remount it. It passes no `metadataScopeKey` to the graph.

## Appearance

The graph owns category colors. Individuals, kinds and qualifications use their
resolved category. State uses `#607D8B`; resolved `anything` uses the lighter tan `#C5A58D`. Pending
or unavailable metadata is gray (`#999`), and the universal root remains white.
A failed refresh retains the last known category/color. Existing relation palettes,
physics and interaction callbacks are unchanged. Kinds use solid category-colored
backings and dark text. Individuals use dark `#08090D` backings, a category-colored
border and matching text. Selection enlarges the label and reveals its UID while
retaining these treatments. Presentation is computed by the active layout strategy and published through
LayoutOutput to NodeLabel; the renderer does not interpret semantic nature. The border is a planar
ring around an inset fill (no overlapping backing surfaces), and both preserve
the node picking UID. Observable resolution rerenders colors
without waking physics; the normal React/r3f demand-render path requests a frame.
In the quintessential layout nature also picks the tree (#1400): individuals stand
in the individuals' tree; kinds, qualifications and the root in the concepts' tree.
A node whose nature changes between individual and the others moves to the other
tree.

## Validation

Run `yarn workspace @relica/3d-graph-ui test --runInBand` and
`yarn workspace @relica/viewfinder test`, which runs every Viewfinder test, the adapter
and authenticated-user boundary among them. Tests keep real graph reconciliation/stores
and mock WebGL drawing.

Build the graph library before validating Viewfinder; Viewfinder consumes its built
`dist`, including public declarations. Its dev server may need Vite dependency
re-optimization (`--force`) to display a rebuilt graph. Browser smoke should check
individual coloring without classification edges, unchanged endpoint membership,
load/unload/re-add, demand rendering while idle, interactions, and logout/user changes.

See [Layout strategies](layout-strategies.md) for presentation ownership and controller lifecycle.
