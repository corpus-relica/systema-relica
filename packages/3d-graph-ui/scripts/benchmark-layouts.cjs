#!/usr/bin/env node
// Actual solver/publication timings, not rendered FPS. Run with node --expose-gc.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { performance } = require("node:perf_hooks");
const { createRequire } = require("node:module");
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();
const req = createRequire(path.join(root, "package.json"));
const esbuild = req("esbuild");
const baseline = "6ad8403b406fb638694c61cb716fc28f79332721";
const temporary = fs.mkdtempSync(
  path.join(os.tmpdir(), "graph-layout-benchmark-"),
);
fs.symlinkSync(
  path.join(root, "node_modules"),
  path.join(temporary, "node_modules"),
  "dir",
);
function bundle(contents, name, resolveDir) {
  const file = path.join(temporary, name + ".cjs");
  esbuild.buildSync({
    stdin: { contents, resolveDir, loader: "ts" },
    outfile: file,
    bundle: true,
    platform: "node",
    format: "cjs",
    packages: "external",
    logLevel: "silent",
  });
  return require(file);
}
const source = path.join(root, "packages/3d-graph-ui/src");
const old = bundle(
  execFileSync(
    "git",
    ["show", baseline + ":packages/3d-graph-ui/src/stores/SimulationStore.ts"],
    { encoding: "utf8" },
  ),
  "before",
  path.join(source, "stores"),
);
const current = bundle(
  `export { sphericalDefinition } from './layouts/SphericalLayoutStrategy';
export { quintessentialDefinition } from './layouts/QuintessentialLayoutStrategy';
export { default as PositionStore } from './stores/PositionStore';
export { default as LayoutOutput } from './layouts/LayoutOutput';
export { default as LayoutController } from './layouts/LayoutController';
export { default as LayoutRegistry } from './layouts/LayoutRegistry';
export { default as LayoutViewState } from './layouts/LayoutViewState';`,
  "after",
  source,
);
const categories = [
  "physical-object",
  "aspect",
  "information",
  "role",
  "relation",
  "state",
  "occurrence",
  "anything",
];
function fixture(count) {
  const nodes = new Map(),
    edges = new Map(),
    metadata = new Map(),
    seeds = new Map();
  for (let uid = 1; uid <= count; uid++) {
    nodes.set(uid, { id: uid, name: "Entity " + uid, val: 0.25 });
    metadata.set(uid, {
      uid,
      nature: "kind",
      category: categories[(uid - 1) % 8],
    });
    seeds.set(uid, { x: (uid % 17) - 8, y: (uid % 7) - 3, z: (uid % 13) - 6 });
    if (uid + 8 <= count)
      edges.set(uid, {
        id: uid,
        source: uid,
        target: uid + 8,
        type: 1146,
        label: "subtype",
      });
    if (uid < count)
      edges.set(count + uid, {
        id: count + uid,
        source: uid,
        target: uid + 1,
        type: 4907,
        label: "related",
      });
  }
  return {
    nodes,
    edges,
    metadata,
    seeds,
    palette: () =>
      new Map([
        [1146, "#bbaadd"],
        [4907, "#55aaaa"],
      ]),
  };
}
function construct(mode, context) {
  if (mode === "before-sphere") {
    old.nodePositionCache.clear();
    for (const [uid, p] of context.seeds) old.nodePositionCache.set(uid, p);
    const sim = new old.default();
    for (const n of context.nodes.values()) sim.addEntity(n);
    for (const e of context.edges.values())
      sim.addLink(e, { rel_type_uid: e.type });
    return {
      step: () => sim.stepLayout(),
      positions: () => sim.positions,
      dispose: () => {
        sim.graph.clear();
        sim.layout.dispose();
        sim.layout.simulator.removeForce("hello");
        old.nodePositionCache.clear();
      },
    };
  }
  const definition =
    mode === "after-sphere"
      ? current.sphericalDefinition
      : current.quintessentialDefinition;
  const strategy = definition.create(definition.parseOptions());
  const positions = new current.PositionStore();
  for (const uid of context.nodes.keys()) positions.add(uid);
  const writer = new current.LayoutOutput(positions, context);
  strategy.initialize(context);
  strategy.writeOutput(writer);
  return {
    step: () => {
      const result = strategy.step(1 / 60);
      strategy.writeOutput(writer);
      return result.stable;
    },
    positions: () => positions.positions,
    dispose: () => strategy.dispose(),
  };
}
const percentile = (values, fraction) =>
  [...values].sort((a, b) => a - b)[
    Math.min(values.length - 1, Math.floor(values.length * fraction))
  ];
function retention(count) {
  const context = fixture(count),
    view = new current.LayoutViewState();
  const frames = new Map();
  let id = 0;
  const scheduler = {
    request: (fn) => {
      frames.set(++id, fn);
      return id;
    },
    cancel: (key) => frames.delete(key),
  };
  const registry = new current.LayoutRegistry();
  registry.register(current.sphericalDefinition);
  registry.register(current.quintessentialDefinition);
  const samples = [];
  let maxCheckpoints = 0,
    maxRetainedNodes = 0;
  for (let cycle = 0; cycle < 12; cycle++) {
    let controller = new current.LayoutController(registry, context, scheduler);
    controller.bindView(view);
    controller.setReducedMotion(true);
    controller.start();
    for (let i = 0; i < 8; i++) {
      controller.activate(i % 2 ? "spherical" : "quintessential", {
        radius: 42 + i,
      });
      controller.pause();
      if (frames.size)
        throw Error("Paused reduced-motion controller scheduled idle work");
    }
    controller.dispose();
    controller = null;
    if (frames.size || view.isAttached)
      throw Error("Disposed controller retains scheduler/lease");
    let lease = view.attach(),
      saved = lease.read();
    maxCheckpoints = Math.max(maxCheckpoints, saved.size);
    const nodes = [...saved.values()].reduce(
      (n, item) => n + item.positions.size,
      0,
    );
    maxRetainedNodes = Math.max(maxRetainedNodes, nodes);
    if (saved.size > 3 || nodes > count * 3)
      throw Error("Checkpoint bound exceeded");
    lease.release();
    lease = null;
    saved = null;
    if (global.gc) global.gc();
    samples.push(process.memoryUsage().heapUsed);
  }
  view.clear();
  if (global.gc) global.gc();
  return {
    nodes: count,
    cycles: 12,
    switches_per_cycle: 8,
    max_checkpoints: maxCheckpoints,
    max_saved_position_entries: maxRetainedNodes,
    pending_frames_after_pause_and_dispose: frames.size,
    post_gc_heap_bytes_by_cycle: global.gc ? samples : null,
    retained_heap_delta_last_minus_third_bytes: global.gc
      ? samples.at(-1) - samples[2]
      : null,
    heap_after_clear_bytes: global.gc ? process.memoryUsage().heapUsed : null,
  };
}
const results = [];
try {
  for (const count of [24, 113, 1000])
    for (const mode of ["before-sphere", "after-sphere", "after-planes"]) {
      const context = fixture(count),
        runs = [];
      for (let repeat = 0; repeat < 7; repeat++) {
        const start = performance.now();
        let system = construct(mode, context);
        const setup = performance.now() - start,
          samples = [];
        let stableStreak = 0,
          settledAt = null;
        for (let tick = 1; tick <= 1800; tick++) {
          const begin = performance.now();
          const stable = system.step();
          samples.push(performance.now() - begin);
          stableStreak = tick >= 60 && stable ? stableStreak + 1 : 0;
          if (stableStreak >= 30) {
            settledAt = tick;
            break;
          }
        }
        const coordinates = system.positions();
        for (let i = 0; i < count * 3; i++)
          if (!Number.isFinite(coordinates[i]))
            throw Error("Nonfinite positions");
        if (mode === "after-planes")
          for (let i = 0; i < count; i++) {
            if (
              coordinates[i * 3 + 1] !== ((i % 8) - 3.5) * 24 ||
              Math.hypot(coordinates[i * 3], coordinates[i * 3 + 2]) > 42.001
            )
              throw Error("Plane constraint violated");
          }
        system.dispose();
        system = null;
        if (repeat >= 2)
          runs.push({
            setup_ms: setup,
            step_median_ms: percentile(samples, 0.5),
            step_p95_ms: percentile(samples, 0.95),
            steps: samples.length,
            settled_at: settledAt,
            state: settledAt ? "stable" : "budget",
          });
      }
      let memory = null;
      if (global.gc) {
        global.gc();
        const before = process.memoryUsage().heapUsed;
        let peak = before;
        for (let i = 0; i < 20; i++) {
          let system = construct(mode, context);
          for (let j = 0; j < 10; j++) system.step();
          peak = Math.max(peak, process.memoryUsage().heapUsed);
          system.dispose();
          system = null;
        }
        global.gc();
        memory = {
          cycles: 20,
          retained_heap_delta_bytes: process.memoryUsage().heapUsed - before,
          sampled_peak_heap_delta_bytes: peak - before,
        };
      }
      results.push({
        mode,
        nodes: count,
        edges: context.edges.size,
        setup_median_ms: percentile(
          runs.map((r) => r.setup_ms),
          0.5,
        ),
        step_median_ms: percentile(
          runs.map((r) => r.step_median_ms),
          0.5,
        ),
        step_p95_ms: percentile(
          runs.map((r) => r.step_p95_ms),
          0.5,
        ),
        runs,
        memory,
      });
    }
  const retainedViews = [113, 1000].map(retention);
  console.log(
    JSON.stringify(
      {
        retainedViews,
        baseline,
        after: execFileSync("git", ["rev-parse", "HEAD"], {
          encoding: "utf8",
        }).trim(),
        node: process.version,
        cpu: os.cpus()[0].model,
        methodology:
          "CPU only; real solver + position publication (after uses actual LayoutOutput); 2 warmups, 5 measured runs; 60-step minimum + 30 stable verdicts, cap1800. Identical deterministic input seeds; no rendering/controller/camera timing. GC heap deltas are process observations, not allocation counts or leak proof. Baseline lifecycle explicitly clears solver/cache to isolate per-mount allocation. Current sphere and baseline have same physics settings; planes are new.",
        results,
      },
      null,
      2,
    ),
  );
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
