import CameraDepthLens from "./CameraDepthLens";
import PositionStore from "../stores/PositionStore";

function fixture() {
  const source = new PositionStore();
  for (const [uid, p] of [
    ["1", { x: 10, y: 0, z: 30 }],
    ["2", { x: 10, y: 0, z: -30 }],
    ["3", { x: 35, y: 20, z: 30 }],
  ] as const) {
    source.add(uid);
    source.write(uid, p);
  }
  const lens = new CameraDepthLens(source, () => ({
    center: { x: 0, y: 0, z: 0 },
    radius: 61.8,
  }));
  lens.setEnabled(true);
  return { source, lens };
}
it("magnifies near depth and compresses far depth across the whole view without changing layout or depth order", () => {
  const { source, lens } = fixture(),
    original = source.capture(),
    version = source.positionsVersion;
  lens.updateCamera({ x: 0, y: 0, z: 180 }, { x: 0, y: 0, z: -1 }, 180);
  expect(lens.positions.capture()).toEqual(original);
  lens.updateCamera({ x: 0, y: 0, z: 60 }, { x: 0, y: 0, z: -1 }, 180);
  expect(lens.positions.getPositionOf("1")!.x).toBeGreaterThan(10);
  expect(lens.positions.getPositionOf("2")!.x).toBeLessThan(10);
  expect(lens.scaleAt("1")).toBeGreaterThan(1.4);
  // Foreground expansion is stronger; background compression stays as before.
  const fade = (180 - 60) / (180 - 61.8 * 0.5);
  const strength = fade * fade * (3 - 2 * fade);
  expect(lens.scaleAt("2")).toBeCloseTo(
    1 + 0.45 * strength * Math.tanh(-30 / (61.8 * 0.75)),
  );
  expect(lens.scaleAt("2")).toBeLessThan(1);
  // Same depth = same gain even far from the middle of the screen.
  expect(lens.scaleAt("3")).toBe(lens.scaleAt("1"));
  for (const [uid, p] of original)
    expect(lens.positions.getPositionOf(uid)!.z).toBe(p.z);
  expect(source.capture()).toEqual(original);
  expect(source.positionsVersion).toBe(version);
});
it("travels with camera position and orientation and returns to exact 1:1 when pulled back", () => {
  const { source, lens } = fixture();
  lens.updateCamera({ x: 0, y: 0, z: 60 }, { x: 0, y: 0, z: -1 }, 180);
  const old = lens.positions.capture();
  lens.updateCamera({ x: 60, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, 180);
  expect(lens.positions.capture()).not.toEqual(old);
  // Viewed from +X, X is camera depth and stays unchanged.
  expect(lens.positions.getPositionOf("1")!.x).toBe(10);
  expect(lens.positions.getPositionOf("1")!.z).toBeGreaterThan(30);
  lens.updateCamera({ x: 0, y: 0, z: 180 }, { x: 0, y: 0, z: -1 }, 180);
  expect(lens.positions.capture()).toEqual(source.capture());
  for (const uid of source.capture().keys()) expect(lens.scaleAt(uid)).toBe(1);
  const revision = lens.revision;
  lens.updateCamera({ x: 0, y: 0, z: 180 }, { x: 0, y: 0, z: -1 }, 180);
  expect(lens.revision).toBe(revision);
});
it("updates glyph scale on the camera axis even when projected positions do not move", () => {
  const source = new PositionStore();
  source.add("1");
  source.write("1", { x: 0, y: 0, z: 30 });
  const lens = new CameraDepthLens(source, () => ({
    center: { x: 0, y: 0, z: 0 },
    radius: 61.8,
  }));
  lens.setEnabled(true);
  lens.updateCamera({ x: 0, y: 0, z: 80 }, { x: 0, y: 0, z: -1 }, 180);
  const positionsVersion = lens.positions.positionsVersion,
    revision = lens.revision,
    gain = lens.scaleAt("1");
  lens.updateCamera({ x: 0, y: 0, z: 40 }, { x: 0, y: 0, z: -1 }, 180);
  expect(lens.positions.positionsVersion).toBe(positionsVersion);
  expect(lens.revision).toBeGreaterThan(revision);
  expect(lens.scaleAt("1")).toBeGreaterThan(gain);
});
it("stays bounded at and behind the camera, follows edits/removals, and disables cleanly", () => {
  const { source, lens } = fixture();
  lens.updateCamera({ x: 0, y: 0, z: 30 }, { x: 0, y: 0, z: -1 }, 180);
  source.write("2", { x: 10, y: 0, z: 100 });
  source.remove("3");
  lens.updateCamera({ x: 0, y: 0, z: 30 }, { x: 0, y: 0, z: -1 }, 180);
  expect(lens.positions.getPositionOf("3")).toBeNull();
  for (const uid of ["1", "2"]) {
    expect(
      Object.values(lens.positions.getPositionOf(uid)!).every(Number.isFinite),
    ).toBe(true);
    expect(lens.scaleAt(uid)).toBeGreaterThanOrEqual(0.55);
    expect(lens.scaleAt(uid)).toBeLessThanOrEqual(2.2);
  }
  lens.setEnabled(false);
  expect(lens.positions.capture()).toEqual(source.capture());
  expect(lens.scaleAt("1")).toBe(1);
});

it("center bubble follows screen angle, keeps depth and returns exactly to the previous depth effect", () => {
  const { source, lens } = fixture();
  const raw = source.capture(),
    revision = source.positionsVersion;
  const update = (aspect = 1) =>
    lens.updateCamera(
      { x: 0, y: 0, z: 60 },
      { x: 0, y: 0, z: -1 },
      180,
      75,
      aspect,
    );
  update();
  const depth = lens.positions.capture();
  lens.setMode("center");
  update();
  expect(lens.scaleAt("1")).toBeGreaterThan(lens.scaleAt("3"));
  // Same angle at a different depth has the same bubble magnification.
  source.add("4");
  source.write("4", { x: 20, y: 0, z: 0 });
  update();
  expect(lens.scaleAt("4")).toBeCloseTo(lens.scaleAt("1"));
  const wider = lens.scaleAt("1");
  update(0.5);
  expect(lens.scaleAt("1")).toBeLessThan(wider);
  // Radial mapping stays ordered, including the bubble's shoulder.
  let previous = -1;
  for (let x = 0; x <= 100; x += 0.25) {
    const p = lens.project({ x, y: 0, z: 30 });
    expect(p.x).toBeGreaterThan(previous);
    expect(p.z).toBe(30);
    previous = p.x;
  }
  for (const z of [60, 61, 100]) {
    expect(lens.project({ x: 10, y: 0, z })).toEqual({ x: 10, y: 0, z });
  }
  source.remove("4");
  lens.setMode("depth");
  update();
  expect(lens.positions.capture()).toEqual(depth);
  expect(source.capture()).toEqual(raw);
  // Only our explicit source add/write/remove changed the source version.
  expect(source.positionsVersion).toBeGreaterThan(revision);
});

it("keeps the last projection when the canvas has no size, rather than throw in the frame loop", () => {
  const { lens } = fixture();
  const camera = (aspect: number, fov = 75) =>
    lens.updateCamera(
      { x: 0, y: 0, z: 60 },
      { x: 0, y: 0, z: -1 },
      180,
      fov,
      aspect,
    );
  camera(1);
  const projected = lens.positions.capture(),
    revision = lens.revision;
  // A hidden tab or a collapsed panel: 0×0 gives NaN, 0 high gives Infinity.
  for (const aspect of [Number.NaN, Number.POSITIVE_INFINITY, 0])
    expect(() => camera(aspect)).not.toThrow();
  expect(() => camera(1, 0)).not.toThrow();
  expect(lens.positions.capture()).toEqual(projected);
  expect(lens.revision).toBe(revision);
});
