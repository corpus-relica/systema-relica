import PositionStore from "./PositionStore";

it("keeps moved tail coordinates and identities coherent through growth and dense removal", () => {
  const positions = new PositionStore();
  for (let uid = 0; uid < 600; uid++) {
    positions.add(uid);
    positions.write(uid, { x: uid, y: -uid, z: 0.5 });
  }
  const version = positions.positionsVersion;
  positions.remove(3);
  expect(positions.uidAt(3)).toBe(599);
  expect(positions.slotOf(599)).toBe(3);
  expect(positions.getPositionOf(599)).toEqual({ x: 599, y: -599, z: 0.5 });
  expect(positions.getPositionOf(3)).toBeNull();
  expect(positions.positionsVersion).toBeGreaterThan(version);
  positions.add(600);
  positions.add(600);
  expect(positions.slotCount).toBe(600);
  expect(positions.getPositionOf(600)).toEqual({ x: 0, y: 0, z: 0 });
  positions.remove(600);
  expect(positions.slotCount).toBe(599);
  expect(new PositionStore().slotCount).toBe(0);
});
it("ignores stale UIDs and rejects nonfinite or overflowing solver output", () => {
  const positions = new PositionStore();
  positions.add(1);
  expect(() => positions.write(1, { x: Infinity, y: 0, z: 0 })).toThrow(
    RangeError,
  );
  expect(() => positions.write(1, { x: 1e40, y: 0, z: 0 })).toThrow(RangeError);
  positions.remove(1);
  positions.write(1, { x: 5, y: 0, z: 0 });
  expect(positions.slotCount).toBe(0);
});
