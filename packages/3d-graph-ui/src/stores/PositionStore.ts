import type { Uid } from "@relica/types";
import type { Position } from "../types";

/** Dense, non-observable displayed coordinates shared by every renderer. */
export default class PositionStore {
  positions = new Float32Array(256 * 3);
  positionsVersion = 0;
  private slots = new Map<Uid, number>();
  private uids: Uid[] = [];
  get slotCount() {
    return this.uids.length;
  }
  slotOf = (uid: Uid) => this.slots.get(uid);
  uidAt = (slot: number) => this.uids[slot];
  add(uid: Uid) {
    if (this.slots.has(uid)) return;
    const slot = this.uids.length;
    if (slot * 3 >= this.positions.length) {
      const next = new Float32Array(this.positions.length * 2);
      next.set(this.positions);
      this.positions = next;
    }
    this.slots.set(uid, slot);
    this.uids.push(uid);
    this.positions.fill(0, slot * 3, slot * 3 + 3);
    this.positionsVersion++;
  }
  remove(uid: Uid) {
    const slot = this.slots.get(uid);
    if (slot === undefined) return;
    const last = this.uids.length - 1;
    if (slot !== last) {
      this.positions.copyWithin(slot * 3, last * 3, last * 3 + 3);
      this.uids[slot] = this.uids[last];
      this.slots.set(this.uids[slot], slot);
    }
    this.uids.pop();
    this.slots.delete(uid);
    this.positionsVersion++;
  }
  write(uid: Uid, p: Position) {
    const slot = this.slots.get(uid);
    if (slot === undefined) return;
    if (
      ![p.x, p.y, p.z].every((v) => Number.isFinite(v) && Math.abs(v) <= 3.4e38)
    ) {
      throw new RangeError(
        "Layout positions must be finite Float32 coordinates",
      );
    }
    const i = slot * 3;
    if (
      this.positions[i] === Math.fround(p.x) &&
      this.positions[i + 1] === Math.fround(p.y) &&
      this.positions[i + 2] === Math.fround(p.z)
    )
      return;
    this.positions[i] = p.x;
    this.positions[i + 1] = p.y;
    this.positions[i + 2] = p.z;
    this.positionsVersion++;
  }
  getPositionOf = (uid: Uid): Position | null => {
    const slot = this.slots.get(uid);
    if (slot === undefined) return null;
    const i = slot * 3;
    return {
      x: this.positions[i],
      y: this.positions[i + 1],
      z: this.positions[i + 2],
    };
  };
  capture(): Map<Uid, Position> {
    return new Map(this.uids.map((uid) => [uid, this.getPositionOf(uid)!]));
  }
}
