import type { Uid } from "@relica/types";
import PositionStore from "../stores/PositionStore";
import type { Position } from "../types";
import type { LayoutBounds } from "../layouts/types";

export type CameraLensMode = "depth" | "center";

const dot = (a: Position, b: Position) => a.x * b.x + a.y * b.y + a.z * b.z;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Camera-relative lens, not a physical layout or a hyperbolic isometry.
 * Depth mode varies magnification by distance; center mode uses a smooth circular
 * magnifying bubble fixed to the viewport center. Camera depth is preserved.
 * The layout source is read-only and never receives the projected coordinates.
 */
export default class CameraDepthLens {
  readonly positions = new PositionStore();
  enabled = false;
  mode: CameraLensMode = "depth";
  private angularWidth = 1;
  revision = 0;
  private eye: Position = { x: 0, y: 0, z: 0 };
  private forward: Position = { x: 0, y: 0, z: -1 };
  private strength = 0;
  private referenceDepth = 0;
  private depthRange = 1;
  private cameraKey = "";
  private dirty = true;
  private sourceVersion = -1;
  constructor(
    readonly source: PositionStore,
    private bounds: () => LayoutBounds,
  ) {}

  setMode(mode: CameraLensMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.reset();
  }
  setEnabled(enabled: boolean) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.reset();
  }
  reset() {
    this.strength = 0;
    this.cameraKey = "";
    this.dirty = true;
    this.sync();
  }
  updateCamera(
    eye: Position,
    forward: Position,
    overviewDistance: number,
    fov = 75,
    aspect = 1,
  ) {
    if (!this.enabled) return;
    const bounds = this.bounds(),
      radius = Math.max(1, bounds.radius);
    const magnitude = Math.hypot(forward.x, forward.y, forward.z);
    if (
      ![eye.x, eye.y, eye.z, magnitude, overviewDistance, fov, aspect].every(
        Number.isFinite,
      ) ||
      magnitude < 1e-12 ||
      overviewDistance <= 0 ||
      fov <= 0 ||
      fov >= 180 ||
      aspect <= 0
    )
      // A canvas with no size (a hidden tab, a collapsed panel) has no usable
      // aspect. This runs in the frame loop, so keep the last projection
      // rather than throw and stop every later frame.
      return;
    const direction = {
      x: forward.x / magnitude,
      y: forward.y / magnitude,
      z: forward.z / magnitude,
    };
    const offset = {
      x: bounds.center.x - eye.x,
      y: bounds.center.y - eye.y,
      z: bounds.center.z - eye.z,
    };
    const distance = Math.hypot(offset.x, offset.y, offset.z);
    const proximity = Math.max(
      0,
      Math.min(
        1,
        (overviewDistance - distance) /
          Math.max(radius * 0.25, overviewDistance - radius * 0.5),
      ),
    );
    const strength =
      this.mode === "center" ? 0.45 : proximity < 1e-6 ? 0 : smooth(proximity);
    // Half the narrower viewport radius: circular in portrait and landscape.
    const angularWidth =
      0.5 * Math.tan((fov * Math.PI) / 360) * Math.min(1, aspect);
    const referenceDepth = Math.max(radius * 0.5, dot(offset, direction));
    const depthRange = radius * 0.75;
    const key = JSON.stringify([
      eye.x,
      eye.y,
      eye.z,
      direction.x,
      direction.y,
      direction.z,
      strength,
      referenceDepth,
      depthRange,
      angularWidth,
      this.mode,
    ]);
    if (key !== this.cameraKey) {
      this.eye = { ...eye };
      this.forward = direction;
      this.strength = strength;
      this.referenceDepth = referenceDepth;
      this.depthRange = depthRange;
      this.angularWidth = angularWidth;
      this.cameraKey = key;
      this.dirty = true;
    }
    this.sync();
  }
  private depth(p: Position) {
    return (
      (p.x - this.eye.x) * this.forward.x +
      (p.y - this.eye.y) * this.forward.y +
      (p.z - this.eye.z) * this.forward.z
    );
  }
  private gain(p: Position, depth: number) {
    if (this.mode === "center") {
      if (depth <= 0) return 1;
      const dx = p.x - this.eye.x,
        dy = p.y - this.eye.y,
        dz = p.z - this.eye.z;
      const transverseSquared = Math.max(
        0,
        dx * dx + dy * dy + dz * dz - depth * depth,
      );
      const width = depth * this.angularWidth;
      // r * (1 + .45 exp(-r²)) is strictly increasing: no radial foldovers.
      return 1 + this.strength * Math.exp(-transverseSquared / (width * width));
    }
    const profile = Math.tanh((this.referenceDepth - depth) / this.depthRange);
    // Open up the foreground more, without further squeezing distant context.
    const foreground = Math.max(0, profile);
    return (
      1 + this.strength * (0.45 * profile + 0.75 * foreground * foreground)
    );
  }
  project(p: Position): Position {
    if (!this.enabled || this.strength === 0) return { ...p };
    const depth = this.depth(p),
      extra = this.gain(p, depth) - 1;
    return {
      x: p.x + (p.x - this.eye.x - this.forward.x * depth) * extra,
      y: p.y + (p.y - this.eye.y - this.forward.y * depth) * extra,
      z: p.z + (p.z - this.eye.z - this.forward.z * depth) * extra,
    };
  }
  scaleAt(uid: Uid) {
    const p = this.source.getPositionOf(uid);
    return this.enabled && p ? this.gain(p, this.depth(p)) : 1;
  }
  sync() {
    if (!this.dirty && this.sourceVersion === this.source.positionsVersion)
      return;
    const present = new Set<Uid>();
    for (let slot = 0; slot < this.source.slotCount; slot++) {
      const uid = this.source.uidAt(slot);
      present.add(uid);
      this.positions.add(uid);
      this.positions.write(uid, this.project(this.source.getPositionOf(uid)!));
    }
    for (const uid of this.positions.capture().keys())
      if (!present.has(uid)) this.positions.remove(uid);
    this.sourceVersion = this.source.positionsVersion;
    this.dirty = false;
    this.revision++;
  }
}
