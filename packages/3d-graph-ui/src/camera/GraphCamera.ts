import type { Uid } from "@relica/types";
import { PerspectiveCamera, Vector3 } from "three";
import type LayoutController from "../layouts/LayoutController";
import type { LayoutBounds } from "../layouts/types";
import type CameraDepthLens from "./CameraDepthLens";

/** Fit a sphere against the narrower viewport angle, including portrait canvases. */
export function fitDistance(bounds: LayoutBounds, fov: number, aspect: number) {
  const vertical = (fov * Math.PI) / 360;
  const horizontal = Math.atan(Math.tan(vertical) * Math.max(0.01, aspect));
  return (
    (Math.max(1, bounds.radius) * 1.12) /
    Math.sin(Math.min(vertical, horizontal))
  );
}
export interface CameraControls {
  target: Vector3;
  minDistance: number;
  maxDistance: number;
  update(): unknown;
}

/** Camera motion shares the controller clock but never starts/stops physics. */
export default class GraphCamera {
  private mode: "fit" | "focus" | null = null;
  private selected: Uid | null = null;
  private destination = new Vector3();
  private target = new Vector3();
  private direction = new Vector3(1, 0.65, 1).normalize();
  private viewForward = new Vector3();
  constructor(
    private controller: LayoutController,
    private camera: PerspectiveCamera,
    private controls: CameraControls,
    private fog: { near: number; far: number },
    private projection?: CameraDepthLens,
  ) {}
  fit() {
    this.projection?.reset();
    this.mode = "fit";
    this.controller.requestCamera();
  }
  focus(uid: Uid | null) {
    // Aim at the raw node: on the view axis its projected position is identical.
    this.selected = uid;
    this.mode = uid === null ? null : "focus";
    this.direction.copy(this.camera.position).sub(this.controls.target);
    if (this.direction.lengthSq() < 1e-8) this.direction.set(1, 0.65, 1);
    this.direction.normalize();
    this.controller.requestCamera();
  }
  interrupt = () => {
    this.mode = null;
  };
  step = (delta: number): boolean => {
    const bounds = this.controller.output.bounds;
    const distance = fitDistance(bounds, this.camera.fov, this.camera.aspect);
    const radius = Math.max(1, bounds.radius);
    this.controls.minDistance = Math.max(0.1, radius * 0.02);
    this.controls.maxDistance = distance * 4;
    this.camera.near = Math.max(0.01, radius / 10000);
    this.camera.far = this.controls.maxDistance + radius * 4;
    this.camera.updateProjectionMatrix();
    if (this.mode === "fit") {
      this.target.set(bounds.center.x, bounds.center.y, bounds.center.z);
      this.destination
        .set(1, 0.65, 1)
        .normalize()
        .multiplyScalar(distance)
        .add(this.target);
    } else if (this.mode === "focus") {
      const p =
        this.selected === null
          ? null
          : this.controller.positions.getPositionOf(this.selected);
      if (!p) this.mode = null;
      else {
        this.target.set(p.x, p.y, p.z);
        const extent =
          this.controller.output.nodes.get(this.selected!)?.extent ?? 1.618;
        this.destination
          .copy(this.direction)
          .multiplyScalar(Math.max(20, extent * 8))
          .add(this.target);
      }
    }
    let active = false;
    if (this.mode) {
      const alpha = this.controller.reducedMotion
        ? 1
        : 1 - Math.exp(-10 * delta);
      this.camera.position.lerp(this.destination, alpha);
      this.controls.target.lerp(this.target, alpha);
      active =
        this.camera.position.distanceToSquared(this.destination) > 0.0001 ||
        this.controls.target.distanceToSquared(this.target) > 0.0001;
      if (!active) {
        this.camera.position.copy(this.destination);
        this.controls.target.copy(this.target);
      }
      this.controls.update();
      // Keep the intent while idle: future displayed movement can resume following.
    }
    this.camera.getWorldDirection(this.viewForward);
    this.projection?.updateCamera(
      this.camera.position,
      this.viewForward,
      distance,
      this.camera.fov,
      this.camera.aspect,
    );
    const center = bounds.center;
    const viewDistance = Math.hypot(
      this.camera.position.x - center.x,
      this.camera.position.y - center.y,
      this.camera.position.z - center.z,
    );
    // The look from before #1035: the front stays bright and the back half
    // sinks to black, nearly fully black at the graph's farthest depth. Scaled
    // to the graph, so zooming out never blacks the whole graph out.
    // Camera depth is preserved by both lenses, so they share the same fade.
    this.fog.near = Math.max(0, viewDistance - radius * 0.5);
    this.fog.far = Math.max(
      this.fog.near + radius * 0.8,
      viewDistance + radius * 1.2,
    );
    return active;
  };
}
