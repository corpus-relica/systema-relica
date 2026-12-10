import { uidFraction, uidSeed } from "./uidSeed";

it("seeds a digit UID by its value, as before text UIDs (#33)", () => {
  expect(uidSeed("730044")).toBe(730044);
  expect(uidSeed("9007199254740991")).toBe(9007199254740991);
});

it("seeds a # number with a finite, stable value of its own (#33)", () => {
  // Number("#34E-1") is NaN, which put a node nowhere and a link's label
  // offset at NaN.
  const a = uidSeed("#34E-1");
  expect(Number.isFinite(a)).toBe(true);
  expect(uidSeed("#34E-1")).toBe(a);
  // 3.4 and 3.40 are different numbers, so different things.
  expect(uidSeed("#340E-2")).not.toBe(a);
});

it("gives every UID a fraction in [0, 1) (#33)", () => {
  for (const uid of ["1", "10", "730000", "#34E-1", "#12000"]) {
    const f = uidFraction(uid);
    expect(f).toBeGreaterThanOrEqual(0);
    expect(f).toBeLessThan(1);
  }
  expect(uidFraction("#34E-1")).not.toBe(uidFraction("#340E-2"));
});
