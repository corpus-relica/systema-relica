# Layout strategies

The host still supplies facts, an entity metadata resolver and UID callbacks.
`SphericalLayoutStrategy` is the default. Viewfinder's Sphere / Quintessential
control passes `layout={{ name, options }}` to GraphView. Equivalent normalized
options are a no-op. The host supplies no node formatting or plane assignments.

A strategy owns positions and ordinary node/edge appearance. It receives read-only
graph access, the shared metadata lookup, a palette accessor and seed positions.
It implements `initialize`, `update`, `step`, `writeOutput`, `capture` and `dispose`.
Its solver is private. It never fetches metadata, constructs React/Three objects,
or schedules frames.

`LayoutRegistry` stores factories per instance. A definition supplies a name,
`parseOptions(unknown)` and `create(normalizedOptions)`. Normalization validates
and fills defaults; finite JSON options are canonicalized so equivalent property
orders/defaults do not reset the active strategy. Invalid names/options are
rejected before disposing the current strategy. There is no mutable global registry.
The exported controller/registry are the extension boundary; RootStore remains internal.

`LayoutController` owns activation, batching, normalized 60 Hz solver steps (up to
four catch-up steps per frame), output publication, checkpoints and disposal.
Convergence requires a 60-step minimum followed by 30 stable steps. A 30-second
budget stops unsettled work with a distinct `budget` state; pause is also distinct
from convergence. Frame handles and generations prevent disposed callbacks from
running after restart. RootStore starts/stops this lifetime with App effects,
including React StrictMode replay. The same scheduler services camera and layout
transitions independently of physics state. Selection focus never reheats physics;
paused physics can coexist with an active transition/camera. Physical graph changes
respect an explicit pause; `wake()` or a new layout request resumes physical work.

Facts reconciliation runs within one RootStore action and controller batch.
Metadata observers therefore see final membership once. Changes distinguish graph
structure, names, metadata UIDs and palette changes, and carry coalesced edge
before/after values and spawn anchors. The sphere reconciles its private springs
against the final graph, including relation-type changes and self-loop conversions.
Renames, recoloring and metadata changes do not wake spherical physics.

## Output and rendering

`PositionStore` holds the displayed Float32Array and dense UID/slot mappings,
independent of ngraph. Removal swaps the last entry down and increments the position
revision even while paused. Position writes never create nodes. Labels, binary
links, self-loops, camera and picking use these same displayed coordinates.

`LayoutOutput` accepts positions, node/edge appearance, bounds and polyline guides.
The controller stages/validates initial output before replacing a strategy, then
keeps its target positions separate from displayed positions. Switching interpolates
from the current display to moving targets over 600ms (smoothstep); interruptions
start from that intermediate display and cancel the abandoned strategy/frame epoch.
Reduced motion removes interpolation. Appearance/guides switch directly. Presentation has
its own revision, allowing idle recoloring without fake position updates. Metadata
resolution remains shared and never changes graph membership.

Nodes remain labels, with no new marker geometry. Node output contains label scale,
background/text/border colors and a world-space physical extent. Label measurement
and minimum hit dimensions are rendering concerns. Selection enlarges the label
without changing physical extent or physics. Spherical scale also adjusts spring
length and reserves additional space at the sphere boundary. Binary edge ends clip
to endpoint extents; self-loop geometry expands for larger extents.

Edge output contains shaft radius, color and opacity. Shared hover/selection widens
edges and raises opacity while preserving their semantic color. Binary shafts and
arrowheads use instance RGB plus a custom alpha attribute on MeshBasicMaterial;
they remain two visible instanced draws and one invisible hit mesh. All-opaque
output retains opaque depth-writing materials. Mixed opacity uses ordinary Three
transparent blending without depth writes; instances are not individually depth
sorted, so overlapping translucent edges can exhibit ordering artifacts. Self-loop
materials are component-owned/disposed, not a global color cache. Hit widths have a
minimum independent of visible width. Guides are non-pickable world-space polylines.

## Retention and scope

The controller retains at most two inactive layout/options checkpoints. Saving a
view also includes the active checkpoint (three total). They contain copied target
positions, topology/category compatibility evidence and physics run state. Removed
UIDs are pruned; new UIDs seed from current display or the strategy's spawn policy.
Compatible stable/paused/budget checkpoints restore without unnecessary reheating.
Pending metadata on remount does not discard the saved arrangement; resolved changes
still pass through the strategy's update path. Interrupted transitions save strategy
targets, never positions halfway toward another layout.

For cross-mount retention, the host creates a `LayoutViewState` for one logical view
and passes it as `viewState`. Hosts do not edit the handle's checkpoint contents.
Graph controllers attach/save/release it; simultaneous canvases must use separate
handles. Clearing the handle invalidates old leases so late teardown cannot recreate
cleared session state. Omitting it leaves retention local to one mounted controller.

Viewfinder keeps these handles and the host-controlled selection above route lifetime,
keyed by environment and logical view. Its store retains three inactive views plus
currently mounted views; old inactive views are evicted on subsequent view access.
This is a bounded working-set count, not a hard byte ceiling: storage is proportional
to the latest graph size in each retained view, with at most three checkpoints per
view. There is no cumulative UID history, localStorage coordinate dump, or browser-
restart persistence. User replacement/logout clears even while the graph is unmounted.

Environment identity and its fact snapshot publish atomically. A view change binds
before facts reconciliation, saving the outgoing layout first; the graph metadata
store stays mounted for the same user. Metadata visibility is user-scoped and entirely
independent of spatial view retention. Leaving the route destroys that mounted metadata
store as before; layout toggles and same-user environment switches do not refetch it.
No `metadataScopeKey` or semantic freshness policy is introduced.

```tsx
// Create above the route lifetime, once per logical view; clear on session teardown.
const viewState = new LayoutViewState();
<GraphView {...existingProps} layout={{ name: 'quintessential' }} viewState={viewState} />
```

## Camera and motion

`CameraDriver` adapts Three/OrbitControls to the controller clock. Its generic
`GraphCamera` consumes strategy bounds and displayed coordinates; it has no layout-
name branches. Fitting uses the narrower horizontal/vertical FOV plus padding and
an oblique view direction. Orbit range, clipping and fog scale with scene bounds and
camera distance. During transition the bounds enclose source and destination layouts.
A ResizeObserver covers selection-panel and viewport size changes.

Switching fits the new layout while preserving selected node/edge state. A subsequent
node selection focuses it; focus follows displayed motion until the node/camera settle.
The origin is a valid focus target. Drag/wheel interrupts automatic camera motion,
while nodes continue transitioning/settling. Selection highlight/callbacks stay intact.
Reduced motion snaps camera destinations and position transitions; ordinary solver
settling still runs. Physics budget exhaustion remains `budget`, not `stable`.
No animation frames remain scheduled once solver, transition and camera are idle.

## Validation

Graph tests include a registered test strategy exercised through the unchanged App
reconciliation path, dense removal, complete spring data after endpoint/type edits,
self-loop conversions, cadence/convergence/cleanup, real Three instance matrices,
shader alpha injection, and the existing label/affordance and metadata tests.
Viewfinder's focused metadata suite verifies the authenticated-user lifetime.

Run `yarn workspace @relica/3d-graph-ui test:cov --runInBand`, build the graph, and run
`yarn workspace @relica/viewfinder test:metadata --runInBand`. Graph rendering is
mocked in React tests; real geometry/shader-source assertions do not replace browser
visual verification. Use `yarn lint --no-fix` for read-only root lint because several
workspace lint scripts otherwise apply fixes.

## Quintessential planes

`quintessentialDefinition` provides validated `QuintessentialOptions`. The strategy
owns eight 2D solvers, using local XY as world XZ and assigning Y from
resolved category. Crossing facts apply strong horizontal attraction between their
endpoints; no force changes category Y. Every
within-plane non-self fact is a spring, including parallel facts; self-loops and
crossing facts remain in the displayed graph and retain their original IDs.

Default order runs from low to high Y, with spacing 24 centered around zero:

| Category | Root UID | Y |
| --- | --- | --- |
| Physical object | 730044 | -84 |
| Aspect | 790229 | -60 |
| Information | 970002 | -36 |
| Role | 160170 | -12 |
| Relation | 2850 | 12 |
| State | 790123 | 36 |
| Occurrence | 193671 | 60 |
| Anything | 730000 | 84 |

This display order is independent of backend category precedence. `anything` is
selected only by returned category; universal-root ancestry does not assign a
plane. Kinds, individuals and qualifications share category Y. A displayed category
root is pinned to its matching plane center, as agreed for #1025. Missing roots are
never synthesized, and empty planes retain their identities and guides.

Options are `radius` (42), `spacing` (24), `nodeScale` (1), and `order` (a complete
permutation of the eight category strings above). Sizes must be positive finite
Float32-compatible values; radius must exceed the node's physical extent, and the
whole scene bound must remain finite. Omitted options normalize to these defaults.
The controller rejects invalid options before replacing the active strategy.

Each disk has gentle central attraction (0.006), stronger repulsion (-50 at unit
node scale), 14-unit spring rest length (strength 0.15), and an extent-aware circular
boundary. These defaults spread crowded planes; 24-unit vertical spacing separates the
strata while retaining the 42-unit radius. Repulsion scales cubically with node scale;
spring length scales linearly.

Crossing attraction uses strength 0.4 divided by the larger endpoint crossing
degree, including parallel facts. Alignment takes priority at ordinary node
separations; short-range repulsion still keeps local neighbors apart. The combined
pull on a hub remains bounded. All endpoint positions are sampled before stepping
any plane, preventing plane-order bias. This encourages shorter, aligned links;
it is not an explicit crossing-count optimizer. Pending endpoints and self-loops
produce no crossing force. Boundary correction projects nodes inward and removes outward velocity;
it does not bounce them. Same-plane spawn hints use UID-derived jitter. Compatible
seeds and category migrations preserve XZ, constrained to the destination disk.
Each plane sleeps after 30 successive steps with constrained displacement and
velocity below 0.01 times node scale. Topology changes wake affected endpoints. Coupled planes continue stepping
together while any of them is moving, so an idle plane responds to its moving
neighbors. Uncoupled sleeping planes stay idle. The controller still owns the frame chain, normalized stepping and distinct convergence/budget
states. Clearing a solver graph before detaching ngraph's listener releases its
bodies/springs on disposal.

Graph batches scan final membership/edges once and retain unchanged bodies and
springs. Metadata-only changes use UID membership and incident fact IDs to move
nodes and repair internal/crossing springs. Names, palettes and nature-only changes
update appearance without waking physics. No metadata retrieval occurs in a solver
or animation frame. Pending nodes retain a finite seed position (or origin if new)
and neutral appearance until metadata arrives; they have no local solver membership
yet. This is not an extra plane or a valid `anything` result. Removed UIDs cannot be
recreated by a late result. Seeds outside scene bounds are clipped.

Both strategies share a small semantic label helper: approved category colors,
filled kinds/qualifications, outlined individuals and white universal root. Each
strategy chooses its output. Quintessential edges retain relation-palette color,
shaft radius 0.05, and opacity 1 internally or 0.65 for resolved crossing facts.
The App observes entries in the host palette map, including in-place MobX
updates as new relation types arrive, and publishes appearance changes without
restarting physics. Replacing the map or unmounting disposes that subscription.
Pending endpoints are not assumed to cross. Shared selection raises opacity and
width without replacing semantic color. Eight closed, non-pickable circle guides
use category colors at opacity 0.25. The reported scene sphere encloses the full
stack plus physical extent. Guide/style allocation stays outside solver ticks;
only dirty plane positions publish.

### Exercise and smoke boundary

`App.test.tsx` activates the registered strategy through its captured graph store,
then supplies delayed metadata, renames, re-expresses/unloads facts and checks
original node/fact click IDs. Run the focused graph suite above. The strategy suite
covers all categories/natures, root presence, empty/small/100/1000-node graphs,
horizontal alignment, plane-order independence, degree-normalized crossing pulls,
boundary velocity and coupled sleep/disposal. `LinksInstanced.test.ts` consumes actual quintessential output and
raycasts the crossing link's real Three geometry.

Viewfinder now exposes both strategies. To exercise an internal controller fixture:

```ts
registry.register(quintessentialDefinition);
controller.activate('quintessential');
```

Using the selector, smoke a mixed loaded graph: count eight stable planes,
check roots at centers and distinct kind/individual labels, follow/select crossing
facts and self-loops, then expand/remove/re-add and rename. Verify late metadata
moves nodes to their category without changing graph membership, and inspect
translucent overlaps. Capture screenshots with the complete stack in view.
Automated geometry/React tests do not establish final browser pixels or GPU cost.


#1026 review evidence uses the public App in a standalone 24-node WebGL fixture,
with real callbacks/metadata resolution. The sphere and transition captures predate
the force refinement; the plane capture uses the revised radius 42 / spacing 24.
An additional synthetic 113-node / 157-fact fixture exercises crowded planes and
crossing links with the same defaults.
They do not substitute for authenticated Portal/context-menu integration smoke.

![Sphere fixture](images/layout-switching-sphere.png)
![Transition with selected individual retained](images/layout-switching-transition.png)
![Default eight-plane extent](images/layout-switching-planes.png)

![Revised forces in a denser synthetic graph](images/layout-switching-dense-planes.png)
