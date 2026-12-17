import type { Uid } from "@relica/types";
import { PerspectiveCamera, Vector3 } from "three";
import GraphCamera, { fitDistance } from "./GraphCamera";
import LayoutController from "../layouts/LayoutController";
import LayoutRegistry from "../layouts/LayoutRegistry";
import { sphericalDefinition } from "../layouts/SphericalLayoutStrategy";
import { quintessentialDefinition } from "../layouts/QuintessentialLayoutStrategy";
import type { NodeData } from "../types";
import CameraDepthLens from "./CameraDepthLens";

function fixture() {
  const registry = new LayoutRegistry();
  registry.register(sphericalDefinition);
  registry.register(quintessentialDefinition);
  const nodes = new Map<Uid, NodeData>([
    ["1", { id: "1", name: "one", val: 1 }],
  ]);
  const controller = new LayoutController(
    registry,
    {
      nodes,
      edges: new Map(),
      metadata: { get: () => undefined },
      palette: () => new Map(),
    },
    { request: () => 1, cancel: () => {} },
  );
  controller.activate("quintessential");
  controller.pause();
  const camera = new PerspectiveCamera(75, 1.6, 0.01, 10000);
  camera.position.set(0, 0, 45);
  const controls = {
    target: new Vector3(),
    minDistance: 0,
    maxDistance: 0,
    update: () => camera.lookAt(controls.target),
  };
  const fog = { near: 0, far: 0 };
  const driver = new GraphCamera(controller, camera, controls, fog);
  return { controller, camera, controls, fog, driver };
}

it("fits full default plane extent and portrait viewports with bounds-based clipping/orbit/fog", () => {
  const s = fixture();
  for (const aspect of [0.35, 1, 2.5]) {
    s.camera.aspect = aspect;
    s.controller.setReducedMotion(true);
    s.driver.fit();
    s.driver.step(1 / 60);
    const bounds = s.controller.output.bounds;
    expect(bounds.radius).toBeGreaterThan(90);
    const d = s.camera.position.distanceTo(
      new Vector3(...Object.values(bounds.center)),
    );
    expect(d).toBeCloseTo(fitDistance(bounds, 75, aspect));
    expect(s.controls.maxDistance).toBeGreaterThan(d);
    expect(s.camera.far).toBeGreaterThan(d + bounds.radius);
    expect(s.fog.near).toBeLessThan(d);
    expect(s.fog.far).toBeGreaterThan(d);
    expect(s.fog.far).toBeGreaterThan(d + bounds.radius);
    const vertical = (75 * Math.PI) / 360;
    const horizontal = Math.atan(Math.tan(vertical) * aspect);
    expect(Math.asin(bounds.radius / d)).toBeLessThan(
      Math.min(vertical, horizontal),
    );
  }
  s.controller.dispose();
});

it("focuses origin and moving displayed nodes without resuming physics, and respects interruption", () => {
  const s = fixture();
  s.controller.setReducedMotion(true);
  s.controller.positions.write("1", { x: 0, y: 0, z: 0 });
  s.driver.focus("1");
  s.driver.step(1 / 60);
  expect(s.camera.position.length()).toBe(20);
  expect(s.controller.state).toBe("paused");
  s.controller.positions.write("1", { x: 12, y: 30, z: 2 });
  s.driver.step(1 / 60);
  expect(s.controls.target.toArray()).toEqual([12, 30, 2]);
  s.driver.interrupt();
  const before = s.camera.position.clone();
  s.controller.positions.write("1", { x: 90, y: 70, z: 0 });
  s.driver.step(1 / 60);
  expect(s.camera.position.equals(before)).toBe(true);
  s.driver.focus("1");
  s.controller.positions.remove("1");
  expect(s.driver.step(1 / 60)).toBe(false);
  expect(s.camera.position.equals(before)).toBe(true);
  s.controller.dispose();
});

it("camera converges independently and fit is interruptible without a physics pause", () => {
  const s = fixture();
  s.driver.fit();
  let active = true;
  for (let i = 0; i < 180; i++) active = s.driver.step(1 / 60);
  expect(active).toBe(false);
  expect(s.controller.state).toBe("paused");
  s.controller.wake();
  s.driver.fit();
  s.driver.step(1 / 60);
  s.driver.interrupt();
  expect(s.driver.step(1 / 60)).toBe(false);
  expect(s.controller.state).toBe("running");
  s.controller.dispose();
});

it.each(["depth", "center"] as const)(
  "restores selection focus with %s lens while preserving Sphere physics and manual controls",
  (mode) => {
    const s = fixture();
    s.controller.setReducedMotion(true);
    s.controller.activate("spherical");
    s.controller.pause();
    s.controller.positions.write("1", { x: 10, y: 0, z: 30 });
    const source = s.controller.positions.capture(),
      revision = s.controller.positions.positionsVersion;
    const lens = new CameraDepthLens(
      s.controller.positions,
      () => s.controller.output.bounds,
    );
    lens.setMode(mode);
    lens.setEnabled(true);
    const driver = new GraphCamera(
      s.controller,
      s.camera,
      s.controls,
      s.fog,
      lens,
    );
    s.controls.update();
    driver.step(1 / 60);
    expect(lens.positions.capture()).not.toEqual(source);
    driver.focus("1");
    driver.step(1 / 60);
    expect(s.controls.target.toArray()).toEqual([10, 0, 30]);
    expect(s.camera.position.distanceTo(s.controls.target)).toBeCloseTo(20);
    // The focused point stays at the control target even with the view lens.
    const focused = lens.positions.getPositionOf("1")!;
    expect(focused.x).toBeCloseTo(10);
    expect(focused.y).toBeCloseTo(0);
    expect(focused.z).toBeCloseTo(30);
    const cameraPosition = s.camera.position.clone();
    driver.focus(null);
    expect(driver.step(1 / 60)).toBe(false);
    expect(s.camera.position.equals(cameraPosition)).toBe(true);
    const projected = lens.positions.capture();
    s.controls.target.set(0, 0, 0);
    // Existing wheel/orbit controls move the camera; the lens follows its pose.
    s.camera.position.set(0, 0, 70);
    s.controls.update();
    driver.interrupt();
    driver.step(1 / 60);
    expect(lens.positions.capture()).not.toEqual(projected);
    expect(s.camera.position.toArray()).toEqual([0, 0, 70]);
    s.camera.position.set(60, 0, 0);
    s.controls.update();
    driver.step(1 / 60);
    expect(lens.positions.getPositionOf("1")!.x).toBe(10);
    expect(s.controller.positions.capture()).toEqual(source);
    expect(s.controller.positions.positionsVersion).toBe(revision);
    expect(s.controller.state).toBe("paused");
    s.controller.setReducedMotion(true);
    driver.fit();
    expect(driver.step(1 / 60)).toBe(false);
    if (mode === "depth") expect(lens.positions.capture()).toEqual(source);
    s.controller.dispose();
  },
);

it("fades the far side nearly to black and follows camera travel while physics stays paused", () => {
  const s = fixture();
  s.controller.setReducedMotion(true);
  s.controller.activate("spherical");
  s.controller.pause();
  s.driver.fit();
  s.driver.step(1 / 60);
  const bounds = s.controller.output.bounds;
  const distance = s.camera.position.distanceTo(
    new Vector3().copy(bounds.center),
  );
  const fadeAt = (depth: number) => {
    const t = Math.max(
      0,
      Math.min(1, (depth - s.fog.near) / (s.fog.far - s.fog.near)),
    );
    return t * t * (3 - 2 * t); // Three's linear fog uses smoothstep in camera depth.
  };
  expect(fadeAt(distance - bounds.radius)).toBe(0);
  expect(fadeAt(distance)).toBeGreaterThan(0.1);
  expect(fadeAt(distance)).toBeLessThan(0.4);
  expect(fadeAt(distance + bounds.radius)).toBeGreaterThan(0.9);
  const source = s.controller.positions.capture();
  const far = s.fog.far;
  s.driver.interrupt();
  s.camera.position
    .copy(new Vector3().copy(bounds.center))
    .add(new Vector3(0, 0, 10));
  s.driver.step(1 / 60);
  expect(s.fog.near).toBe(0);
  expect(s.fog.far).toBeLessThan(far);
  expect(s.fog.far).toBeGreaterThan(s.fog.near);
  expect(fadeAt(10 + bounds.radius)).toBeGreaterThan(0.9);
  expect(s.controller.positions.capture()).toEqual(source);
  expect(s.controller.state).toBe("paused");
  s.controller.dispose();
});
