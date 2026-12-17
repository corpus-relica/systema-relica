import {
  INDIVIDUAL_MODES,
  bandOf,
  cylinderHeight,
  heightOf,
} from "./quintessentialHeight";

it("makes a cylinder five sixths of the level spacing tall", () => {
  expect(cylinderHeight(72)).toBe(60);
  expect(cylinderHeight(24)).toBe(20);
});

it("keeps node centres a node's extent inside the cylinder, never below zero", () => {
  expect(bandOf(72, 1.618)).toBeCloseTo(28.382);
  expect(bandOf(24, 1.618)).toBeCloseTo(8.382);
  expect(bandOf(12, 1.618 * 1.5)).toBeCloseTo(2.573);
  expect(bandOf(6, 3)).toBe(0);
});

it("puts the root at the top and the deepest thing shown at the floor, with even steps", () => {
  const band = 28;
  expect(heightOf(0, 7, band)).toBe(band);
  expect(heightOf(7, 7, band)).toBe(-band);
  expect(heightOf(6, 7, band)).toBeCloseTo(-20);
  expect(heightOf(1, 2, band)).toBe(0);
  const steps = [0, 1, 2, 3, 4].map((depth) => heightOf(depth, 4, band));
  for (let i = 1; i < steps.length; i++)
    expect(steps[i - 1] - steps[i]).toBeCloseTo(14);
});

it("stands anything deeper than the scale on the floor", () => {
  expect(heightOf(12, 7, 28)).toBe(-28);
  // Only the root shown: it stands at the top, anything deeper on the floor.
  expect(heightOf(0, 0, 28)).toBe(28);
  expect(heightOf(3, 0, 28)).toBe(-28);
});

it("stands everything at mid-height without a band", () => {
  for (const depth of [0, 1, 5]) expect(heightOf(depth, 5, 0)).toBe(0);
});

it("offers three modes for individuals", () => {
  expect(INDIVIDUAL_MODES).toEqual(["kind", "force", "flat"]);
});
