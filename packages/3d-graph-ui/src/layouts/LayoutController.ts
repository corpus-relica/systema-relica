import { compareUids, type Uid } from "@relica/types";
import { makeObservable, observable, runInAction } from "mobx";
import PositionStore from "../stores/PositionStore";
import type { Position } from "../types";
import LayoutOutput from "./LayoutOutput";
import LayoutRegistry from "./LayoutRegistry";
import LayoutViewState, { SavedLayouts } from "./LayoutViewState";
import type {
  EdgeChange,
  LayoutChange,
  LayoutContext,
  LayoutStrategy,
} from "./types";

export interface FrameScheduler {
  request(callback: (time: number) => void): number;
  cancel(id: number): void;
}
const browserFrames: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};
export type LayoutRunState =
  | "paused"
  | "running"
  | "stable"
  | "budget"
  | "stopped";
const STEP = 1 / 60;
const emptyChange = (): LayoutChange => ({
  graph: false,
  labels: false,
  metadata: [],
  theme: false,
  anchors: new Map(),
});

/** One scheduler and strategy lifetime per graph. No host or renderer semantics. */
export default class LayoutController {
  readonly positions = new PositionStore();
  readonly output: LayoutOutput;
  state: LayoutRunState = "stopped";
  private strategy: LayoutStrategy | null = null;
  private selection = { name: "spherical", options: undefined as unknown };
  private key = "";
  private retained: SavedLayouts = new Map();
  private targets = new PositionStore();
  private origins: Map<Uid, Position> | null = null;
  private transitionElapsed = 0;
  private sourceBounds = { center: { x: 0, y: 0, z: 0 }, radius: 0 };
  private targetBounds = this.sourceBounds;
  private view: LayoutViewState | undefined;
  private lease: ReturnType<LayoutViewState["attach"]> | undefined;
  private cameraStep: ((delta: number) => boolean) | null = null;
  private cameraActive = false;
  reducedMotion = false;
  layoutRevision = 0;
  get transitioning() {
    return this.origins !== null;
  }
  get moving() {
    return this.state === "running" || this.transitioning;
  }

  setReducedMotion(value: boolean) {
    runInAction(() => {
      this.reducedMotion = value;
    });
    if (value && this.origins) this.display(1);
    this.requestCamera();
  }
  setCameraStep = (step: ((delta: number) => boolean) | null) => {
    this.cameraStep = step;
    this.cameraActive = step !== null;
    this.schedule();
  };
  requestCamera = () => {
    this.cameraActive = this.cameraStep !== null;
    this.schedule();
  };
  /** Called before the incoming view's facts are reconciled. */
  bindView(view?: LayoutViewState) {
    if (this.view === view && (view === undefined || this.lease)) return;
    const lease = view?.attach();
    this.saveView();
    this.cancelFrame();
    this.strategy?.dispose();
    this.strategy = null;
    this.origins = null;
    this.view = view;
    this.lease = lease;
    this.retained = lease?.read() ?? new Map();
    this.targets = new PositionStore();
    // A different dataset must never inherit the outgoing view's coordinates.
    for (const uid of this.positions.capture().keys())
      this.positions.remove(uid);
    runInAction(() => {
      this.output.nodes.clear();
      this.output.edges.clear();
    });
    this.setState("stopped");
  }
  private signature() {
    return JSON.stringify([
      [...this.context.nodes.keys()].sort(compareUids).map((uid) => {
        const metadata = this.context.metadata.get(uid);
        // Nature too: it picks a quintessential node's tree (#1400).
        return [uid, metadata?.category ?? null, metadata?.nature ?? null];
      }),
      [...this.context.edges.values()]
        .sort((a, b) => compareUids(a.id, b.id))
        .map((e) => [e.id, e.source, e.target, e.type]),
    ]);
  }
  private compatible(signature: string) {
    const [oldNodes, oldEdges] = JSON.parse(signature) as [
      [Uid, string | null, string | null][],
      Uid[][],
    ];
    const [nodes, edges] = JSON.parse(this.signature()) as [
      [Uid, string | null, string | null][],
      Uid[][],
    ];
    // On remount metadata may still be pending. Preserve the saved arrangement;
    // arriving metadata goes through the strategy's normal physical update path.
    return (
      JSON.stringify(oldEdges) === JSON.stringify(edges) &&
      oldNodes.length === nodes.length &&
      nodes.every(
        ([uid, category, nature], index) =>
          oldNodes[index][0] === uid &&
          (category === null ||
            (oldNodes[index][1] === category && oldNodes[index][2] === nature)),
      )
    );
  }
  private checkpoint() {
    if (!this.strategy) return;
    this.retained.delete(this.key);
    this.retained.set(this.key, {
      positions: new Map(
        [...this.strategy.capture().positions]
          .filter(([uid]) => this.context.nodes.has(uid))
          .map(([uid, p]) => [uid, { ...p }]),
      ),
      signature: this.signature(),
      state: this.state,
    });
    // Active plus two inactive named/options checkpoints, no cumulative UID history.
    while (this.retained.size > 3)
      this.retained.delete(this.retained.keys().next().value!);
  }
  private saveView() {
    this.checkpoint();
    this.lease?.save(this.retained);
    this.lease?.release();
    this.lease = undefined;
  }
  private frame: number | null = null;
  private epoch = 0;
  private lastTime: number | null = null;
  private accumulator = 0;
  private ticks = 0;
  private stableTicks = 0;
  private elapsed = 0;
  private batchDepth = 0;
  private pending = emptyChange();
  private pendingEdges = new Map<Uid, EdgeChange>();
  private pendingAnchors = new Map<Uid, Uid>();
  private invalidate: (() => void) | null = null;
  constructor(
    readonly registry: LayoutRegistry,
    private context: Omit<LayoutContext, "seeds">,
    private frames: FrameScheduler = browserFrames,
  ) {
    for (const uid of context.nodes.keys()) this.positions.add(uid);
    this.output = new LayoutOutput(this.positions, context);
    makeObservable(this, {
      state: observable,
      layoutRevision: observable,
      reducedMotion: observable,
    });
  }
  setInvalidate = (invalidate: (() => void) | null) => {
    this.invalidate = invalidate;
  };
  start = () => {
    if (!this.strategy)
      this.activate(this.selection.name, this.selection.options);
  };
  activate(name: string, options?: unknown) {
    const prepared = this.registry.prepare(name, options);
    if (this.strategy && this.key === prepared.key) return;
    const current = this.positions.capture();
    for (const uid of current.keys())
      if (!this.output.nodes.has(uid)) current.delete(uid);
    const saved = this.retained.get(prepared.key);
    const seeds = new Map(current);
    for (const [uid, p] of saved?.positions ?? [])
      if (this.context.nodes.has(uid)) seeds.set(uid, { ...p });
    const candidate = prepared.create();
    const stagedPositions = new PositionStore();
    for (const uid of this.context.nodes.keys()) stagedPositions.add(uid);
    const staged = new LayoutOutput(stagedPositions, this.context);
    try {
      candidate.initialize({ ...this.context, seeds });
      candidate.writeOutput(staged);
    } catch (error) {
      candidate.dispose();
      throw error;
    }
    this.checkpoint();
    this.cancelFrame();
    this.strategy?.dispose();
    this.sourceBounds = this.output.bounds;
    this.origins = current.size && !this.reducedMotion ? current : null;
    this.transitionElapsed = 0;
    this.targets = stagedPositions;
    for (const uid of this.context.nodes.keys()) {
      this.positions.add(uid);
      this.targets.add(uid);
    }
    this.retained.delete(prepared.key);
    while (this.retained.size > 2)
      this.retained.delete(this.retained.keys().next().value!);
    this.strategy = candidate;
    this.selection = { name, options };
    this.key = prepared.key;
    runInAction(() => {
      this.output.nodes.clear();
      this.output.edges.clear();
      for (const [uid, value] of staged.nodes) this.output.node(uid, value);
      for (const [uid, value] of staged.edges) this.output.edge(uid, value);
      this.targetBounds = staged.bounds;
      this.output.scene(staged.bounds, staged.guides);
    });
    this.publish();
    runInAction(() => {
      this.layoutRevision++;
    });
    if (
      saved &&
      this.compatible(saved.signature) &&
      saved.state !== "running" &&
      saved.state !== "stopped"
    ) {
      this.setState(saved.state);
      this.schedule();
    } else this.wake();
    this.requestCamera();
  }

  beginUpdate() {
    this.batchDepth++;
  }
  endUpdate() {
    if (this.batchDepth === 0) throw new Error("Unbalanced layout update");
    if (--this.batchDepth === 0) this.flush();
  }
  change(change: Partial<LayoutChange>) {
    this.pending.graph ||= change.graph ?? false;
    this.pending.labels ||= change.labels ?? false;
    this.pending.theme ||= change.theme ?? false;
    if (change.edgeChanges) {
      for (const value of change.edgeChanges) {
        const old = this.pendingEdges.get(value.uid);
        this.pendingEdges.set(
          value.uid,
          old
            ? { uid: value.uid, before: old.before, after: value.after }
            : value,
        );
      }
    }
    if (change.metadata)
      this.pending.metadata = [
        ...new Set([...this.pending.metadata, ...change.metadata]),
      ];
    if (change.anchors)
      for (const [uid, anchor] of change.anchors)
        this.pendingAnchors.set(uid, anchor);
    if (!this.batchDepth) this.flush();
  }
  private flush() {
    const change = {
      ...this.pending,
      edgeChanges: [...this.pendingEdges.values()],
      anchors: this.pendingAnchors,
    };
    this.pending = emptyChange();
    this.pendingEdges.clear();
    this.pendingAnchors = new Map();
    if (
      !change.graph &&
      !change.labels &&
      !change.theme &&
      !change.metadata.length
    )
      return;
    if (change.graph) {
      for (const uid of this.context.nodes.keys()) {
        this.positions.add(uid);
        this.targets.add(uid);
      }
      for (const uid of this.positions.capture().keys())
        if (!this.context.nodes.has(uid)) this.positions.remove(uid);
      for (const uid of this.targets.capture().keys())
        if (!this.context.nodes.has(uid)) {
          this.targets.remove(uid);
          this.origins?.delete(uid);
        }
      this.output.prune();
      for (const checkpoint of this.retained.values()) {
        for (const uid of checkpoint.positions.keys())
          if (!this.context.nodes.has(uid)) checkpoint.positions.delete(uid);
      }
    }
    if (!this.strategy) return;
    const physical = this.strategy.update(change);
    this.publish();
    if (physical && this.state !== "paused") this.wake();
  }
  private publish() {
    if (!this.strategy) return;
    runInAction(() =>
      this.strategy!.writeOutput({
        position: (uid, p) => this.targets.write(uid, p),
        node: (uid, a) => this.output.node(uid, a),
        edge: (uid, a) => this.output.edge(uid, a),
        scene: (bounds, guides) => {
          this.targetBounds = bounds;
          this.output.scene(bounds, guides);
        },
      }),
    );
    this.display(this.origins ? this.transitionElapsed / 0.6 : 1);
    this.requestCamera();
  }
  private display(progress: number) {
    const t = Math.min(1, progress);
    const alpha = t * t * (3 - 2 * t);
    for (let slot = 0; slot < this.targets.slotCount; slot++) {
      const uid = this.targets.uidAt(slot);
      const to = this.targets.getPositionOf(uid)!;
      const from = this.origins?.get(uid);
      this.positions.write(
        uid,
        from
          ? {
              x: from.x + (to.x - from.x) * alpha,
              y: from.y + (to.y - from.y) * alpha,
              z: from.z + (to.z - from.z) * alpha,
            }
          : to,
      );
    }
    if (t === 1) this.origins = null;
    const target = this.targetBounds;
    // A target-centered sphere enclosing both layouts covers every interpolated point.
    const radius = this.origins
      ? Math.max(
          target.radius,
          Math.hypot(
            this.sourceBounds.center.x - target.center.x,
            this.sourceBounds.center.y - target.center.y,
            this.sourceBounds.center.z - target.center.z,
          ) + this.sourceBounds.radius,
        )
      : target.radius;
    runInAction(() => {
      this.output.bounds = { center: target.center, radius };
    });
    this.invalidate?.();
  }
  wake = () => {
    if (!this.strategy) return;
    if (this.context.nodes.size === 0) {
      this.setState("stable");
      this.schedule();
      return;
    }
    this.ticks = this.stableTicks = this.elapsed = this.accumulator = 0;
    this.lastTime = null;
    this.setState("running");
    this.schedule();
  };
  pause = () => {
    this.cancelFrame();
    this.setState("paused");
    this.schedule();
  };
  private setState(state: LayoutRunState) {
    runInAction(() => {
      this.state = state;
    });
  }
  private schedule() {
    if (this.frame !== null || (!this.moving && !this.cameraActive)) return;
    if (!this.strategy) return;
    const epoch = this.epoch;
    this.frame = this.frames.request((time) => {
      if (epoch !== this.epoch) return;
      this.frame = null;
      if (!this.strategy) return;
      const delta =
        this.lastTime === null
          ? STEP
          : Math.max(0, (time - this.lastTime) / 1000);
      this.lastTime = time;
      if (this.state === "running") {
        this.elapsed += delta;
        this.accumulator += Math.min(delta, STEP * 4);
      }
      let changed = false;
      while (this.accumulator + 1e-9 >= STEP && this.state === "running") {
        const result = this.strategy.step(STEP);
        changed ||= result.changed;
        this.accumulator -= STEP;
        this.ticks++;
        this.stableTicks =
          result.stable && this.ticks > 60 ? this.stableTicks + 1 : 0;
        if (this.stableTicks >= 30) this.setState("stable");
      }
      if (changed) this.publish();
      if (this.elapsed >= 30 && this.state === "running")
        this.setState("budget");
      if (this.origins) {
        this.transitionElapsed += delta;
        this.display(this.reducedMotion ? 1 : this.transitionElapsed / 0.6);
      }
      if (this.cameraStep && (this.cameraActive || this.moving)) {
        this.cameraActive = this.cameraStep(Math.min(delta, 0.1));
        this.invalidate?.();
      }
      this.schedule();
    });
  }
  private cancelFrame() {
    this.epoch++;
    if (this.frame !== null) this.frames.cancel(this.frame);
    this.frame = null;
    this.lastTime = null;
  }
  dispose = () => {
    this.saveView();
    this.cancelFrame();
    this.strategy?.dispose();
    this.strategy = null;
    this.origins = null;
    this.cameraStep = null;
    this.cameraActive = false;
    this.retained.clear();
    this.pending = emptyChange();
    this.pendingEdges.clear();
    this.pendingAnchors.clear();
    this.setState("stopped");
  };
}
