# Layout strategies

The host still supplies facts, an entity metadata resolver and UID callbacks.
`SphericalLayoutStrategy` is the default. Viewfinder's Sphere / Quintessential
control passes `layout={{ name, options }}` to GraphView. Equivalent normalized
options are a no-op. The host supplies no node formatting or plane assignments.

## Distance fading

Nodes (backings, outlines and text), link shafts, arrowheads and self-loops use
Three's material fog to blend their color toward the host background with camera
depth. This draws no fog volume and adds no layout forces or per-node React work.
As before #1035, the front stays bright and the back half sinks to black, nearly
fully black at the graph's farthest depth; unlike the old fixed 25–100 fog, the
fade scales with the graph's bounds, so zooming out never blacks it all out. It
follows camera travel even while physics is paused. Both lenses preserve camera
depth, so fading remains consistent with their projected geometry. The fade color
is black unless a host passes `distanceFadeColor`; Viewfinder doesn't.

## Camera-relative lenses

Viewfinder's Sphere control offers **No lens / Depth lens / Center lens**. No lens
is the default; Depth has the stronger foreground expansion. Switching lenses keeps the
same camera pose. The lens choice is retained per session view, separate from
layout options, so switching does not reseed, reheat or reset the solver.

Depth varies magnification across the whole view according to distance from the
camera. Scrolling/dollying closer fades it in; pulling back to the fitted overview
returns to 1:1. Equal camera depths have equal gain. Foreground gain reaches 2.2
(previously 1.45); background compression stays bounded at 0.55 as before.

Center is a circular magnifying bubble fixed to the viewport center. Its gain is
`1 + 0.45 exp(-r²)`, where r is angular distance from the view axis divided by
half the narrower viewport radius. It fades smoothly to 1 outside the center,
works in portrait and landscape, and has no radial foldovers. Glyphs use local
transverse gain, rather than an anisotropic deformation of their text/shape.

Both preserve the existing orbit, pan and wheel controls. Selecting a node moves
the camera to it again, using the original focus distance and animation. Focus
aims at the raw node; on the view axis its projected position is the same, avoiding
feedback between the moving camera and lens. Deselecting stops following; manual
camera movement interrupts focus as before.

These are experimental view projections, not hyperbolic isometries or new graph
layouts. Sphere remains the existing Euclidean ngraph simulation with unchanged
springs, forces, root pin and saved layouts. No view coordinates seed physics or
checkpoints. `RootStore.positions` stays unmodified; `CameraDepthLens` writes a
separate display buffer for rendering and picking. Camera depth is preserved.

Node glyphs and self-loops use local gain; sampled edge paths, labels, hit segments
and arrow tangents follow the projection. A distinct lens revision updates glyph
size even when an on-axis node's position does not change. The camera scheduler
updates the lens while physics is paused and stops when idle. Other graph consumers
opt in with `cameraLens="center"`, `"depth"`, or `true` (depth); default is false.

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
positions, topology/category/nature compatibility evidence and physics run state. Removed
UIDs are pruned; new UIDs seed from current display or the strategy's spawn policy.
Compatible stable/paused/budget checkpoints restore without unnecessary reheating;
a node whose category or nature changed meanwhile makes the checkpoint incompatible
(nature picks a quintessential node's tree, #1400), so the layout wakes.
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
Viewfinder's metadata tests verify the authenticated-user lifetime.

Run `yarn workspace @relica/3d-graph-ui test:cov --runInBand`, build the graph, and run
`yarn workspace @relica/viewfinder test`. Graph rendering is
mocked in React tests; real geometry/shader-source assertions do not replace browser
visual verification. Use `yarn lint --no-fix` for read-only root lint because several
workspace lint scripts otherwise apply fixes.

## Quintessential compartments

`quintessentialDefinition` provides validated `QuintessentialOptions`. The strategy
owns one solver per compartment (a cylinder, #1401): fourteen with two trees, eight
with one. Each solver works in local coordinates around its compartment centre
(local XY as world XZ, the root, if any, pinned at the origin) and takes and gives
world positions. Its physics is 2D, and each node stands at a height the strategy
sets; free individuals (below) are the one 3D case. Crossing facts apply strong
horizontal attraction between their endpoints; no crossing force changes a height. Every
within-plane non-self fact is a spring, including parallel facts; self-loops and
crossing facts remain in the displayed graph and retain their original IDs.

Since #1399 the compartments' arrangement is the `shape` option
(`quintessentialTree.ts`, `COMPARTMENT_TREE` and `treeCentres`), three shapes on
trial while the operator compares them:

- `cone` (default): the quintessential taxonomy as a cone around the vertical axis
  (below).
- `flat`: the same tree standing in one vertical plane, spread perpendicular to
  `GraphCamera`'s default fit direction (1, 0.65, 1) so the fitted view sees it
  face on (change both together); leaves take slots `2·radius + gap` apart and a
  parent sits centred over its children.
- `column`: the pre-#1399 single stack on the axis, planes `spacing` apart in
  `order` (bottom to top; default `COLUMN_ORDER`: physical object, aspect,
  information, role, relation, state, occurrence, anything).

The cone:

```
level 0   anything                                     (on the axis)
level 1   physical object | aspect | relation          (around the axis)
level 2                    role, information | state   (role, information further out)
level 3                                      occurrence (straight below state)
```

Levels are `spacing` apart and centred on y = 0 (with defaults: 108, 36, −36, −108).
`anything`'s children are spread evenly around the axis just far enough apart to
keep `gap` between rims; a lone child sits straight below its parent; several
children sit further out along their parent's direction, spread sideways by the
same clearance. Discs on one level never come closer than `gap`.

### Two trees

Since #1400 individuals stand in a tree of their own (`trees: "two"`, the default),
as in van Renssen's Figure 26, "The world of individual objects and the world of
concepts": the individuals' tree on the fitted view's left, the concepts' tree on
its right. `compartmentOf` picks an entity's compartment from its metadata
`nature`:

- `individual`: the individuals' tree, in its category's compartment. Roles are
  never instantiated and every individual is of a kind in one of the seven
  categories, so that tree has no role compartment and none for `anything`
  (#1401). An individual that quintessential modelling has no place for (a role
  individual, or one whose kinds reach no root) gets no compartment and waits
  like pending metadata.
- `kind`, `qualification` (values: colours, units, pieces of information) and
  `anything` (the root): the concepts' tree.
- Pending metadata: no compartment.

Compartments are named `concept:<category>` and `individual:<category>`. The
individuals' tree (`INDIVIDUAL_TREE`) is the concepts' tree without role, laid out
on its own in the cone and flat shapes (so `information` sits straight below
`aspect`), with `anything`'s top level kept but empty; the column keeps role's and
`anything`'s planes empty, so every plane stays level with its twin. The two trees share levels, so an individual's compartment is at the height
of its kind's. `compartmentCentres` sets them side by side along `FLAT_AXIS` (the
fitted view's right, perpendicular to `GraphCamera`'s default fit direction; change
both together), `treeGap` between their rims, the pair centred on the axis; neither
moves toward or away from the camera. In the flat shape:

```
              individuals                                concepts
                anything                                 anything
physical object | aspect | relation      physical object | aspect   | relation
            information  | state                  role, information | state
                           occurrence                                 occurrence
```

`trees: "one"` keeps every entity in the concepts' tree, as #1399 drew it.

### Cylinders and depth

Since #1401 each compartment is a cylinder five sixths of the level spacing tall
(60, or 20 in the column), so a sixth stays clear above a lone child standing
straight below its parent; node centres keep their extent inside it
(`quintessentialHeight.ts`: `cylinderHeight`, `bandOf`, `heightOf`).

Kinds, values and roots stand by `depth`, the metadata field Portal's route
answers: steps below the thing's category root along the longest route through the
user's facts. In each concept compartment the root stands at the top and the
deepest thing shown on the floor, with even steps between, so the depths shown fill
the cylinder: loading an ancestor moves nothing, a deeper kind re-spaces its
cylinder, and anything deeper than the deepest thing shown stands on the floor. A
thing of unknown depth stands at mid-height. Heights are recomputed on every graph
or metadata change, so a depth that arrives late moves its node.

`individuals` says where individuals stand:

- `kind` (default): on their kinds' cylinder's scale, by their own depth (their
  deepest kind's), so an individual is level with its kind whether or not the kind is
  shown, and its classification fact runs flat across the gap. With no kind of its
  category shown it stands at mid-height.
- `flat`: every individual at mid-height, as before #1401.
- `force`: free inside the cylinder. The individuals' solvers are 3D (ngraph's third
  axis is the height), seeded from the seed's height, held toward mid-height at 0.03
  (at the horizontal 0.006 free nodes piled on the top and bottom), with the band's
  top and bottom acting like the rim.

With one tree individuals share their kinds' cylinders, so they always stand at
their kind's height (the option normalizes to `kind`). A new node stands at its
height at once; a node already standing glides a fifth of the way each step, which
keeps its plane awake until it lands. Heights come only from depth and the mode,
never from crossing pulls (#1025).

This arrangement is independent of backend category precedence and must not be
derived from it. `anything` is selected only by returned category; universal-root
ancestry does not assign a compartment. With one tree, kinds, individuals and
qualifications share their category's compartment; with two, individuals have their
own (above). A displayed category root, a kind, is pinned to its compartment centre
in the concepts' tree, as agreed for #1025; the individuals' compartments have no
root. Missing roots are never synthesized, and
empty compartments retain their identities and guides.

Options are `radius` (42), `spacing` (between levels: 72 for the trees, 24 for the
column), `gap` (12, between discs on a level), `shape` (`cone`), `order` (a
complete permutation of the eight categories, read by the column only), `trees`
(`two`, or `one`), `treeGap` (between the two trees' rims; the radius),
`individuals` (`kind`, `force` or `flat`; always `kind` with one tree) and
`nodeScale` (1). Sizes must be positive finite Float32-compatible values, `gap`
and `treeGap` may be 0; radius must exceed the node's physical extent, and the whole scene bound
must remain finite. Omitted options normalize to these defaults.
The controller rejects invalid options before replacing the active strategy.

Each disk has gentle central attraction (0.006), stronger repulsion (-50 at unit
node scale), 14-unit spring rest length (strength 0.15), and an extent-aware circular
boundary. These defaults spread crowded planes. Repulsion scales cubically with node scale;
spring length scales linearly.

Crossing attraction uses strength 0.4 divided by the larger endpoint crossing
degree, including parallel facts. It aligns the two ends' offsets from their own
compartment centres, never their world positions, so a pull does not drag a node
toward a neighbouring compartment. Alignment takes priority at ordinary node
separations; short-range repulsion still keeps local neighbors apart. The combined
pull on a hub remains bounded. All endpoint positions are sampled before stepping
any plane, preventing plane-order bias. This encourages shorter, aligned links;
it is not an explicit crossing-count optimizer. With two trees, a classification
fact from an individual to its kind crosses between twin compartments, so the pull
lines the individual up with its kind, level across the gap between the trees. Pending endpoints and self-loops
produce no crossing force. Boundary correction projects nodes inward and removes outward velocity;
it does not bounce them. Same-plane spawn hints use UID-derived jitter. Compatible
seeds keep their world XZ, and moves to another category or tree keep their offset
from the compartment centre, constrained to the destination disk.
Each plane sleeps after 30 successive steps with constrained displacement and
velocity below 0.01 times node scale. Topology changes wake affected endpoints. Coupled planes continue stepping
together while any of them is moving, so an idle plane responds to its moving
neighbors. Uncoupled sleeping planes stay idle. The controller still owns the frame chain, normalized stepping and distinct convergence/budget
states. Clearing a solver graph before detaching ngraph's listener releases its
bodies/springs on disposal.

Graph batches scan final membership/edges once and retain unchanged bodies and
springs. Metadata-only changes use UID membership and incident fact IDs to move
nodes and repair internal/crossing springs. Names, palettes and nature changes within
a tree (a kind becoming a value) update appearance without waking physics; a nature
change between the trees (a kind becoming an individual) moves the node like a
category change, and a depth change moves it up or down its cylinder. No metadata retrieval occurs in a solver
or animation frame. Pending nodes retain a finite seed position (or the scene
bounds' centre if new)
and neutral appearance until metadata arrives; they have no local solver membership
yet. This is not an extra plane or a valid `anything` result. Removed UIDs cannot be
recreated by a late result. Seeds outside scene bounds are clipped.

Both strategies share a small semantic label helper: approved category colors,
filled kinds/qualifications, outlined individuals and white universal root. Each
strategy chooses its output. Quintessential edges retain relation-palette color,
shaft radius 0.05, and opacity 1 internally or 0.2 for resolved crossing facts
(#1401), which the renderer draws fully while either end is hovered or selected.
The App observes entries in the host palette map, including in-place MobX
updates as new relation types arrive, and publishes appearance changes without
restarting physics. Replacing the map or unmounting disposes that subscription.
Pending endpoints are not assumed to cross. Shared selection raises opacity and
width without replacing semantic color. Non-pickable tube guides, one per
compartment (fourteen, or eight with one tree), draw each cylinder as a 1.5% wall with
category-colored rims at opacity 0.25 around its top and bottom; a guide's `points`
are its mid-height ring, left undrawn. The reported
scene sphere encloses every cylinder plus physical extent. Guide/style allocation stays outside solver ticks;
only dirty plane positions publish.

### Exercise and smoke boundary

`App.test.tsx` activates the registered strategy through its captured graph store,
then supplies delayed metadata, renames, re-expresses/unloads facts and checks
original node/fact click IDs. Run the focused graph suite above. The strategy suite
covers all categories/natures and the tree and compartment of each pair, heights by depth and each individuals mode, root presence, empty/small/100/1000-node graphs,
horizontal alignment, plane-order independence, degree-normalized crossing pulls,
boundary velocity and coupled sleep/disposal. `LinksInstanced.test.ts` consumes actual quintessential output and
raycasts the crossing link's real Three geometry.

Viewfinder now exposes both strategies. To exercise an internal controller fixture:

```ts
registry.register(quintessentialDefinition);
controller.activate('quintessential');
```

Using the selector, smoke a mixed loaded graph: count fourteen stable cylinders
(individuals left, concepts right; eight with one tree), check roots at the top of
the concepts' cylinders, subtypes and values stepping down by depth, individuals
level with their kinds (At kind), at mid-height (Level) and free (Free), faint
crossing facts that show fully on hovering an end, and distinct kind/individual labels, follow/select crossing
facts and self-loops, then expand/remove/re-add and rename. Verify late metadata
moves nodes to their category without changing graph membership, and inspect
translucent overlaps. Capture screenshots with the complete stack in view.
Automated geometry/React tests do not establish final browser pixels or GPU cost.


#1026 review evidence uses the public App in a standalone 24-node WebGL fixture,
with real callbacks/metadata resolution. The sphere and transition captures predate
the force refinement; the plane capture uses the revised radius 42 / spacing 24.
All four predate #1399's taxonomy shapes and #1400's two trees.
An additional synthetic 113-node / 157-fact fixture exercises crowded planes and
crossing links with the same defaults.
They do not substitute for authenticated Portal/context-menu integration smoke.

![Sphere fixture](images/layout-switching-sphere.png)
![Transition with selected individual retained](images/layout-switching-transition.png)
![Default eight-plane extent](images/layout-switching-planes.png)

![Revised forces in a denser synthetic graph](images/layout-switching-dense-planes.png)
