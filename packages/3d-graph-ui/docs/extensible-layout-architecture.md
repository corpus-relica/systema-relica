# Extensible graph layouts and quintessential stratification

Status: Implemented on `epic/graph-layout-strategies` through #1026 (PRs #1028–#1032). #1027 validates integration and prepares the user's roll-up decision; see [integration evidence](epic-integration-validation.md) for measured results and remaining checks. This document records the architecture; [layout-strategies.md](layout-strategies.md) describes the runtime API.

Updated: 2026-09-08

## GitHub tracking and branch workflow

Epic: [#1021 — extensible graph layout strategies](https://github.com/corpus-relica/systema-relica/issues/1021).

- [#1022 — Batch metadata API](https://github.com/corpus-relica/systema-relica/issues/1022)
- [#1023 — Injected graph metadata resolver and coloring](https://github.com/corpus-relica/systema-relica/issues/1023)
- [#1024 — Layout strategy/controller extraction](https://github.com/corpus-relica/systema-relica/issues/1024)
- [#1025 — Eight-plane quintessential strategy](https://github.com/corpus-relica/systema-relica/issues/1025)
- [#1026 — Named layout switching and camera](https://github.com/corpus-relica/systema-relica/issues/1026)
- [#1027 — Integration validation and roll-up decision](https://github.com/corpus-relica/systema-relica/issues/1027)

The epic started at develop-ts commit `6ad8403b406fb638694c61cb716fc28f79332721`. Each child branches from and targets `epic/graph-layout-strategies`; #1022–#1026 are merged there. #1027 continues on its own child branch. A final roll-up PR targets develop-ts only after the user accepts the experiment. Discarding or deleting branches is also a separate user decision.

## Agreed direction

The host says “display this graph in this named layout.” A layout strategy is a class, or cooperating classes, that manages grouping, positioning, node/edge appearance, and updates for that layout.

Preserve the existing facts-based graph input and ID-based interaction callbacks. Replace the category-cone injection with an injected batch metadata resolver. Add named layout selection. The caller does not assign planes or format individual nodes and edges.

There are three principal responsibilities:

| Component | Responsibility |
| --- | --- |
| Layout strategy | Arrange and style the graph; own its physics helpers and layout-specific rules |
| Layout controller | Select and update the strategy; manage scheduling, transitions, and retained layout state |
| Renderer | Draw strategy output and apply shared interaction treatment such as hover and selection |

A solver is an internal strategy helper. There is no separate host-owned “view preset” concept. Shared graph data, entity metadata, and position/presentation buffers support these components.

Success means adding a third strategy without adding layout-name branches to node/edge components, graph reconciliation, or Viewfinder's loading operations.

## Existing communication stays intact

The context menu belongs to Viewfinder. The graph reports right-click and entity UID; Viewfinder handles the menu and sends load/unload requests through Portal to Aperture.

```text
Load/unload action in Viewfinder
  → Portal → Aperture (loads facts from Archivist or removes environment facts)
  → LOADED_FACTS / UNLOADED_FACTS through Portal
  → Viewfinder FactDataStore
  → facts prop on GraphView
  → App reconciles nodes/edges into RootStore
  → active layout strategy receives the resulting changes
```

“Load subtypes” fetches choices before sending LOAD_ENTITIES; “load subtypes cone” sends LOAD_SUBTYPES_CONE directly. Unloading removes incident facts from the environment, not the database. Graph nodes are inferred from fact endpoints, so nodes no longer referenced by any remaining fact disappear too.

Keep that behavior. Explicit isolated-node inputs and a replacement atomic scene protocol are not prerequisites for layouts. Internally, finish each facts reconciliation before notifying the strategy, avoiding repeated wakes for every individual mutation.

Layout selection does not resubmit facts, load classification edges, change environment membership, or change entity/fact IDs.

Viewfinder may later choose context-menu options based on the active layout as well as entity nature. It already owns both layout selection and the menu, so no new menu protocol is required for this increment. Menu configuration is separate follow-up design; graph strategies do not construct Viewfinder menus.

## Public interface

The public component keeps the existing facts and UID callback protocol:

```tsx
<GraphView
  facts={facts}
  resolveEntities={resolveEntities}
  layout={{ name: 'quintessential', options: {} }}
  viewState={viewState} // Optional graph-owned handle, retained above route lifetime.
  // Existing selection, context-menu, and affordance props remain.
/>
```

- `facts`: existing data input.
- `resolveEntities(uids)`: injected asynchronous function returning UID, nature, and category. Viewfinder implements it using Portal; the graph module has no Portal dependency.
- `layout`: named strategy plus its typed, validated options. Equivalent new object identities must not reset a strategy. Only actual selection/option changes do so.

The controller exposes `activate(name, options)`; the React `layout` prop is the host-controlled selection source. `viewState` is an optional `LayoutViewState` for one logical view, with exclusive attachment and copied, bounded checkpoints. Simultaneous canvases require separate handles. Viewfinder owns handle lifetime and layout choice; strategies do not own a competing host selection state.

## Metadata resolution replaces category cones

Resolve metadata for all displayed entity UIDs, independently of which classification facts happen to be rendered. A shared metadata store inside the graph module batches requests, deduplicates them, and caches results across layout changes. Every strategy reads this same store.

Collection visibility belongs to the authenticated user, not the environment. Switching environments as the same user does not require metadata invalidation. Clear metadata on logout/user change, using component teardown where the host lifecycle provides it; SessionGraphView keys the graph by authenticated user and unmounts it on logout. No `metadataScopeKey` prop is needed. Retained layout positions may still be view/environment-specific because graph arrangements differ, independently of metadata visibility.

### New endpoint

```http
POST /retrieveEntities/metadata
Content-Type: application/json

{ "uids": [123, 456] }
```

```json
{
  "entities": [
    { "uid": 123, "nature": "individual", "category": "physical-object" },
    { "uid": 456, "nature": "kind", "category": "anything" }
  ]
}
```

The implemented batch operation runs in Archivist through Portal and the existing WebSocket client/contracts. Scope is derived from the authenticated caller, not trusted from request-supplied collection IDs. Apply the same scope to both nature and category resolution.

Use the existing semantic rules for kinds, individuals, qualifications, and category membership. Preserve the existing universal-root `anything` nature special case in the typed contract. A kind outside the seven quintessential categories can return `nature: kind, category: anything`; it is a valid entity, not an unresolved semantic error.

Normalize category naming once at the API boundary, including the existing `physical object` spelling. Document the actual response schema in Swagger and the shared contracts. Do not infer category from the graph's currently displayed relations.

Existing endpoints verified in the running Portal Swagger document and source:

| Endpoint | Existing behavior |
| --- | --- |
| GET /retrieveEntity/type | Per-entity nature; current implementation does not pass collection scope |
| GET /retrieveEntity/category | Per-entity category with collection scope; handles individual classification and seven categories |
| GET / POST /concept/entities | Batch UID + descendant-cone retrieval, not batch nature/category |

The new endpoint leaves these existing routes available for other callers. Reuse the existing batch definitive-facts query where suitable; avoid a Portal loop making two remote calls per UID. Resolve needed taxonomy membership server-side without sending cones to the browser. Requests are deduplicated with a 500-UID batch limit; the graph chunks work with concurrency two and retains all displayed metadata plus up to 2000 inactive entries. Storage limits do not imply semantic freshness.

### Fetch lifecycle

- Request metadata when a UID first enters the displayed graph; reuse cached results if it returns.
- Layout changes reuse metadata and never trigger indiscriminate refetching.
- While a request is pending, keep nodes visible at valid positions with neutral appearance. The strategy applies final styling/placement when results arrive. There is no dedicated “unresolved” plane or holding region.
- Request failures use ordinary error/retry handling, not `category: anything`. Retain previously known metadata; avoid an automatic retry loop. Collection scope must never be bypassed to fill missing data.
- Logout/user changes and unmount invalidate outstanding requests. Removed nodes must not be recreated by a late metadata response.
- Keep metadata replacement/invalidation behind the shared store so future refreshes can notify the active strategy. Designing and wiring semantic cache coherence is a separate engineering task, not a prerequisite for layout extensibility. This increment does not promise automatic freshness after semantic edits; cached metadata remains until the store is explicitly refreshed or its authenticated-user/lifetime boundary ends.

Assume supplied UIDs represent existing entities. A special missing/deleted/ambiguous-entity response taxonomy and deletion-race recovery are deferred. This does not change collection authorization or turn transport failures into valid metadata.

## Strategy contract and output

Ship `SphericalLayoutStrategy` and `QuintessentialLayoutStrategy`. Register factories in an instance-scoped registry, with a small exported contract for future strategies. Avoid a mutable global registry.

A strategy receives read-only graph access, shared resolved metadata, options, current seed positions, and a theme/palette context. It receives batched graph changes and metadata changes. It does not fetch metadata independently or start its own animation loop.

Illustrative lifecycle:

```ts
interface LayoutStrategy {
  initialize(context: LayoutContext): void;
  update(change: LayoutChange): void;
  step(deltaSeconds: number): { changed: boolean; stable: boolean };
  writeOutput(target: LayoutOutputWriter): void;
  capture(): LayoutCheckpoint;
  dispose(): void;
}
```

`LayoutChange` distinguishes graph additions/removals, edge endpoint/type changes, metadata updates, options, and theme changes. Each strategy applies only the work the change requires. Label/color-only changes need not reheat physics; changes to physical extents can.

Output includes positions, node size/color, edge color/width/opacity, layout guide geometry, and scene bounds. Output is declarative; strategies do not construct React components or mutate Three objects. Physics helpers and rendering primitives can be reused between strategies without making the host assemble a layout.

The renderer applies shared selection/hover treatment over strategy appearance. Keep the underlying category/semantic encoding recognizable. Distinguish visible node/label size, collision extents, and hit-target size; strategy positioning must account for the physical extents it chooses. Existing theme and palette props may remain as shared context, but callers need not supply per-node formatting or plane assignments.

## First layout transition

Start in the existing taxonomy-oriented spherical 3D view. Select `quintessential`; arrange the same graph into eight horizontal XZ planes: the seven quintessential categories plus `anything`. Y selects the category plane.

| Category | Root UID |
| --- | --- |
| Physical object | 730044 |
| Aspect | 790229 |
| Information | 970002 |
| Role | 160170 |
| Relation | 2850 |
| State | 790123 |
| Occurrence | 193671 |
| Anything / outside the seven categories | 730000 |

The `anything` plane uses the resolved category value, not the universal root's descendant cone (which would include the other seven categories).

This is a provisional display order, not semantic rank. The strategy owns plane assignment from resolved metadata, order, centering, radius, root anchors, and appearance. Plane definitions remain stable when empty. Do not synthesize category roots absent from the loaded graph.

Current defaults, adjustable within the strategy: radius 42, plane spacing 24, horizontal crossing strength 0.4 divided by maximum endpoint crossing degree. This supersedes the initial no-cross-plane-force proposal.

- A 2D force simulation per plane, coupled horizontally by crossing facts, with gentle central attraction and a circular boundary. Map local `(u, v)` to world `(center.x + u, plane.y, center.z + v)`.
- All internal non-self edges act as springs. Cross-plane edges remain visible/selectable and, following user feedback during #1026, apply strong degree-normalized horizontal attraction. They never change category Y. Keep them in the shared graph even though they are absent from local physics graphs.
- Kinds, individuals, and qualifications share their category plane. Further taxonomy/nature arrangements within each plane are deferred; no nature-specific Y offset.
- Category roots can be centered when present. The spherical strategy's downward taxonomy force does not apply to this strategy.
- Entities whose category is `anything` occupy the eighth plane with the same 2D force/boundary behavior, retaining their returned nature and connections to the other planes. No separate 3D context region is needed.

The Spherical strategy initially preserves the current radius-61.8 boundary, universal-root anchor, directed specialization force, and springs for all non-self facts. Its appearance uses resolved metadata, including individual category colors. These conventions live in that strategy, not in the shared controller or renderer.

## Shared positions and lifecycle

Extract the dense UID/slot position buffer from SimulationStore. Nodes, links, labels, self-loops, picking, and camera read one displayed position field independent of strategy. Preserve typed-array updates and instanced binary links; avoid per-frame host props or observable position objects.

The controller keeps target positions separate from displayed positions during transitions. Switching layouts captures current positions, restores compatible target-layout state or seeds from current positions, and interpolates while the target strategy settles. Interrupted switches start from the current displayed positions. During interpolation a node may be between planes; its final position satisfies the target plane constraints.

One controller scheduler coordinates all local simulations, transitions, and camera animation. Dispose old strategies and cancel obsolete updates. Distinguish convergence from pause or budget exhaustion. Normalize solver steps rather than making the result directly depend on display refresh rate.

Keep retained positions scoped to dataset/view and strategy/options; bound their storage and avoid cross-instance mutable caches. Reconcile additions/removals and changed category membership when restoring a layout. Late async work cannot restore removed nodes or write to a replacement instance.

Camera fitting, orbit limits, and fog extent consume strategy bounds. Selecting a node can animate camera focus without reheating physics. Camera/picking follow displayed positions during transitions. Stop scheduling frames when layout, transition, and camera are idle; respect reduced motion.

## Implementation sequence

1. **Batch metadata service.** Add collection-scoped POST /retrieveEntities/metadata through Portal, WebSocket contracts/client, and Archivist. Cover category roots, individuals, qualifications, State, and category-anything kinds.
2. **Replace graph cone injection.** Inject the Viewfinder resolver, introduce the shared graph metadata store, migrate current coloring, and remove graph-only cone initialization and category props once the new path works. Other consumers of cone endpoints remain unchanged.
3. **Extract the strategy boundary.** Separate shared positions and lifecycle from SimulationStore; wrap existing behavior in SphericalLayoutStrategy; route renderer appearance through strategy output. Preserve existing graph reconciliation and interaction callbacks.
4. **Add quintessential stratification.** Implement eight-plane grouping, local physics, and node/edge formatting inside QuintessentialLayoutStrategy.
5. **Exercise switching.** Add minimal named layout selection, transitions, state restoration, and bounds-based camera behavior. Verify existing loading, unloading, re-expression, selection, and affordances under both layouts.

## Verification

- Metadata batches return nature/category under the same collection scope, without descendant arrays or per-UID remote fan-out. Test allowed/disallowed scope, empty input, duplicates, request limits, category roots, nested categories, individuals, qualifications, and category-anything kinds.
- Metadata retrieval works without displayed classification edges; categories and colors are correct for individuals. Switching layouts reuses metadata; changing environments does not require invalidation for the same user. Logout/user changes clear metadata and invalidate pending requests; delayed responses cannot resurrect removed nodes.
- Existing context-menu loads/unloads and fact reconciliation continue working. Endpoint-derived node removal remains intact. Same-count relation edits and unary/binary changes update strategy physics and visual output correctly.
- All eight planes have finite bounded positions and exact target Y after transition. All original node/fact IDs remain present, including category-anything nodes and cross-plane edges.
- Size/color/edge styling comes from strategy output; shared hover/selection remains functional. Position, label, edge, and hit-test geometry agree throughout transitions.
- Rapid A→B→C changes, A→B→A restoration, mid-transition graph updates, independent canvas instances, pause/unmount, and reduced motion leave no stale sessions or scheduled frames.
- A minimal third strategy can provide positions and node/edge appearance without changing renderer, reconciliation, or host loading code. This is the extensibility acceptance test.
- Compare representative graph performance before/after extraction; preserve dense buffers, instanced links, and idle rendering behavior. No semantic retrieval occurs per frame.

These are acceptance criteria. Individual tests, browser evidence, performance measurements and still-unverified rows are distinguished in [the integration report](epic-integration-validation.md).

## Remaining choices

The initial plane order, force/size defaults, filled-kind/outlined-individual treatment, batch limits and bounded retention policy are implemented. Future ergonomic work may revisit plane proportions, node-label readability and taxonomy/nature arrangements within a plane. Layout-specific context-menu configuration and semantic cache freshness remain separate tasks; the current experiment does not promise them.

No new semantic ambiguity system, host plane-assignment protocol, or replacement graph data API is required before proceeding.

## Separate engineering task: semantic cache coherence

Keeping derived metadata current across the system deserves its own design. Distinguish surgical real-time updates for affected entities from retrospective batch reconciliation that repairs missed updates or recomputes broader dependencies. Taxonomy changes can affect many descendants and classified individuals; this is larger than refreshing a single graph node.

That task should establish change propagation, dependency tracking, ordering/versioning, and reconciliation policy, including changes to the same user's collection visibility. Do not substitute blanket graph-wide invalidation as the decided solution here. The layout work only leaves a shared metadata update boundary available; authenticated-user isolation and protection against stale in-flight responses remain part of this increment.
