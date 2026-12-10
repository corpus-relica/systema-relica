import PositionStore from "./PositionStore";

it("keeps moved tail coordinates and identities coherent through growth and dense removal", () => {
  const positions = new PositionStore();
  // The store doesn't read its keys: count 0 … 599 and key by the count's text.
  for (let n = 0; n < 600; n++) {
    positions.add(String(n));
    positions.write(String(n), { x: n, y: -n, z: 0.5 });
  }
  const version = positions.positionsVersion;
  positions.remove("3");
  expect(positions.uidAt(3)).toBe("599");
  expect(positions.slotOf("599")).toBe(3);
  expect(positions.getPositionOf("599")).toEqual({ x: 599, y: -599, z: 0.5 });
  expect(positions.getPositionOf("3")).toBeNull();
  expect(positions.positionsVersion).toBeGreaterThan(version);
  positions.add("600");
  positions.add("600");
  expect(positions.slotCount).toBe(600);
  expect(positions.getPositionOf("600")).toEqual({ x: 0, y: 0, z: 0 });
  positions.remove("600");
  expect(positions.slotCount).toBe(599);
  expect(new PositionStore().slotCount).toBe(0);
});
it("ignores stale UIDs and rejects nonfinite or overflowing solver output", () => {
  const positions = new PositionStore();
  positions.add("1");
  expect(() => positions.write("1", { x: Infinity, y: 0, z: 0 })).toThrow(
    RangeError,
  );
  expect(() => positions.write("1", { x: 1e40, y: 0, z: 0 })).toThrow(
    RangeError,
  );
  positions.remove("1");
  positions.write("1", { x: 5, y: 0, z: 0 });
  expect(positions.slotCount).toBe(0);
});
it("keeps a # number apart from the digit UID that reads like it (#33)", () => {
  const positions = new PositionStore();
  positions.add("#34E-1");
  positions.add("34");
  positions.write("#34E-1", { x: 1, y: 2, z: 3 });
  positions.write("34", { x: 4, y: 5, z: 6 });
  expect(positions.getPositionOf("#34E-1")).toEqual({ x: 1, y: 2, z: 3 });
  expect(positions.getPositionOf("34")).toEqual({ x: 4, y: 5, z: 6 });
  expect([...positions.capture().keys()]).toEqual(["#34E-1", "34"]);
});
