import type { Uid } from "@relica/types";
import PlaneSolver from "./PlaneSolver";

const centre = { x: 3, y: 5, z: -2 };
const plane = () => new PlaneSolver(centre, null, 40, 1);
const add = (solver: PlaneSolver, n: number, height?: number) => {
  const uid = String(n);
  solver.beginUpdate();
  solver.add(uid, { x: centre.x + n, y: 99, z: centre.z });
  if (height !== undefined) solver.setHeight(uid, height);
  solver.endUpdate();
};
const settle = (solver: PlaneSolver) => {
  for (let i = 0; i < 2000 && solver.awake; i++) solver.step();
};

it("stands a node at the centre's height until told otherwise (#1401)", () => {
  const solver = plane();
  add(solver, 1);
  expect(solver.position("1")?.y).toBe(5);
  solver.dispose();
});

it("stands a new node at its height at once", () => {
  const solver = plane();
  add(solver, 1, 12);
  expect(solver.position("1")?.y).toBe(17);
  settle(solver);
  expect(solver.position("1")?.y).toBe(17);
  solver.dispose();
});

it("glides a standing node to a new height, then sleeps", () => {
  const solver = plane();
  add(solver, 1, 12);
  settle(solver);
  expect(solver.awake).toBe(false);
  solver.setHeight("1", -8);
  expect(solver.awake).toBe(true);
  expect(solver.position("1")?.y).toBe(17);
  solver.step();
  const first = solver.position("1")!.y;
  expect(first).toBeLessThan(17);
  expect(first).toBeGreaterThan(-3);
  settle(solver);
  expect(solver.position("1")?.y).toBe(-3);
  expect(solver.awake).toBe(false);
  // The same height again is no change.
  solver.setHeight("1", -8);
  expect(solver.awake).toBe(false);
  solver.dispose();
});

it("never moves a node's height by horizontal forces", () => {
  const solver = plane();
  add(solver, 1, 6);
  add(solver, 2, -6);
  for (let i = 0; i < 50; i++) {
    solver.clearHorizontalForces();
    solver.addHorizontalForce("1", 3, -2);
    solver.addHorizontalForce("2", -3, 2);
    solver.step(true);
    expect(solver.position("1")?.y).toBe(11);
    expect(solver.position("2")?.y).toBe(-1);
  }
  solver.dispose();
});

it("forgets a removed node's height", () => {
  const solver = plane();
  add(solver, 1, 6);
  solver.beginUpdate();
  solver.remove("1");
  solver.endUpdate();
  add(solver, 1);
  expect(solver.position("1")?.y).toBe(5);
  solver.dispose();
});

it("lets a free node keep its height under horizontal pulls, inside the band", () => {
  const solver = new PlaneSolver(centre, null, 40, 1, 10);
  solver.beginUpdate();
  solver.add("1", { x: centre.x, y: centre.y + 4, z: centre.z });
  solver.add("2", { x: centre.x + 1, y: centre.y + 50, z: centre.z });
  solver.setHeight("1", -9);
  solver.endUpdate();
  // A free node finds its own height: setHeight is no command.
  expect(solver.position("1")?.y).toBe(9);
  expect(solver.position("2")?.y).toBe(15);
  for (let i = 0; i < 100; i++) {
    solver.clearHorizontalForces();
    solver.addHorizontalForce("1", 40, 0);
    solver.step(true);
    const p = solver.position("1")!;
    expect(Math.abs(p.y - centre.y)).toBeLessThanOrEqual(10);
    // Pushed against the rim, it stays on the disc without losing height.
    expect(Math.hypot(p.x - centre.x, p.z - centre.z)).toBeLessThanOrEqual(
      40 + 1e-9,
    );
  }
  expect(solver.position("1")!.y).not.toBe(centre.y);
  solver.dispose();
});
it("spreads new # number UIDs around the centre like digit UIDs (#33)", () => {
  // The jitter angle came from Number(uid): NaN for "#34E-1", which the
  // solver zeroed, so every new # number stacked on the centre.
  const solver = plane();
  solver.beginUpdate();
  solver.add("#34E-1");
  solver.add("#340E-2");
  solver.add("34");
  solver.endUpdate();
  const offset = (uid: string) =>
    Math.hypot(solver.local(uid)!.x, solver.local(uid)!.z);
  expect(offset("#34E-1")).toBeCloseTo(offset("34"), 6);
  expect(offset("#34E-1")).toBeGreaterThan(0);
  expect(solver.local("#34E-1")).not.toEqual(solver.local("#340E-2"));
});
