import { PerspectiveCamera, Vector3 } from "three";
import GraphCamera, { fitDistance } from "./GraphCamera";
import LayoutController from "../layouts/LayoutController";
import LayoutRegistry from "../layouts/LayoutRegistry";
import { sphericalDefinition } from "../layouts/SphericalLayoutStrategy";
import { quintessentialDefinition } from "../layouts/QuintessentialLayoutStrategy";
import type { NodeData } from "../types";

function fixture() {
  const registry = new LayoutRegistry();
  registry.register(sphericalDefinition);
  registry.register(quintessentialDefinition);
  const nodes = new Map<number, NodeData>([
    [1, { id: 1, name: "one", val: 1 }],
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
  s.controller.positions.write(1, { x: 0, y: 0, z: 0 });
  s.driver.focus(1);
  s.driver.step(1 / 60);
  expect(s.camera.position.length()).toBe(20);
  expect(s.controller.state).toBe("paused");
  s.controller.positions.write(1, { x: 12, y: 30, z: 2 });
  s.driver.step(1 / 60);
  expect(s.controls.target.toArray()).toEqual([12, 30, 2]);
  s.driver.interrupt();
  const before = s.camera.position.clone();
  s.controller.positions.write(1, { x: 90, y: 70, z: 0 });
  s.driver.step(1 / 60);
  expect(s.camera.position.equals(before)).toBe(true);
  s.driver.focus(1);
  s.controller.positions.remove(1);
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
