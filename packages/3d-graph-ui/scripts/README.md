# Layout validation tools

Run from the repository root with existing dependencies installed. These fixtures
are local test tools; they do not add application routes or load user facts.

## CPU, settling and retained views

```sh
node --expose-gc packages/3d-graph-ui/scripts/benchmark-layouts.cjs > /tmp/layout-results.json
```

The script bundles the actual pre-epic `SimulationStore` from pinned commit
`6ad8403b406fb638694c61cb716fc28f79332721` and current sphere/plane strategies into
an automatically removed temporary directory. Both use the same installed ngraph
and MobX versions and identical deterministic graph seeds. Current publication
uses the real `PositionStore` and `LayoutOutput`. This measures solver/publication
CPU cost, not WebGL, full controller cost or FPS.

Sizes are 24, 113 and 1000 nodes, with same-category edges eight IDs apart and
cross-category edges one ID apart. Each case has two warmups and five measured
runs, a 60-step minimum, 30 consecutive stable verdicts, and a cap of 1800 steps.
A budget result is not convergence. Run without concurrent builds/tests for useful
comparisons; record machine/runtime details from the JSON.

Memory measurements explicitly collect garbage before/after 20 construction/
step/disposal cycles. The old solver and global position cache are explicitly
cleared to isolate per-mount allocation; this does not prove its original app
lifetime was leak-free. Sampled high-water heap is not a precise allocation count.
Negative retained deltas are possible because the process/JIT/GC state changes.
The additional current-controller test mounts/disposes 12 times, switches through
eight layouts/options each time, retains one logical view, inspects saved positions,
and verifies zero scheduled work after pause/disposal. It reports GC heap samples
and checkpoint bounds; it is not a browser/GPU leak proof.

## Real WebGL comparison and interaction fixture

```sh
node packages/3d-graph-ui/scripts/browser/serve.cjs --before
node packages/3d-graph-ui/scripts/browser/serve.cjs
```

Open `http://localhost:5188/?nodes=113&fixed` (before) and
`http://localhost:5187/?nodes=113&fixed` (after). Repeat with `nodes=1000`.
Keep the measured tab visible and other tabs idle. Wait for initial compilation
and text/font loading, then click **Measure active**. Read the result after ten
seconds. **Measure idle** observes three seconds without waking the solver; allow
the 30-second simulation budget to expire first. Do not run CPU benchmarks/builds
at the same time. Repeat runs when assessing variability.

The temporary Vite plugin adds a probe to the actual GraphRenderer; it times the
real renderer's `gl.render` call and records render timestamps, draw calls and
resource counts. `render_submit_cpu_*` measures JavaScript/WebGL submission time,
not GPU completion or the entire React/physics frame. Frame gaps are elapsed time
between actual renders, not a synthetic FPS estimate. Dev-mode/font/JIT noise and
other browser activity affect these observations.

`fixed` renders through a cloned camera at (160,110,160) looking at the origin,
with near/far 0.1/2000. It equalizes frustum coverage without mutating the app camera
or its lifecycle. Node billboards, native fog and formatting still use the actual
app behavior; node positions are naturally solved, not identical snapshots.
Do not use this mode to test picking: its view intentionally differs from the
interaction camera. Omit `fixed` for native fit/focus, selection, recoloring and
unload-affordance smoke. The fixture has no authenticated Portal connection.

The after fixture resolves supplied synthetic metadata (classification edges are
not loaded for individuals); before uses synthetic category arrays required by its
old API. `performance.memory` is reported only when available, as an unforced,
possibly rounded heap observation, not a retained-memory comparison. Renderer
geometry counts include labels and guides; the constant binary-edge draw count
does not imply constant total scene draws.

The servers use temporary source copies/symlinks and listen on loopback only.
SIGTERM closes the server and removes its own temporary directory. Source files
are copied at startup: restart for fixture/probe edits. Do not count HMR runs as
clean measurements. No dependency upgrade or worker physics is introduced.
