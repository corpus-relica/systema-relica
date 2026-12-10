import type { Uid } from "@relica/types";
import type { Position } from "../types";
import type { LayoutRunState } from "./LayoutController";

export interface SavedLayout {
  positions: Map<Uid, Position>;
  signature: string;
  state: LayoutRunState;
}
export type SavedLayouts = Map<string, SavedLayout>;
const copy = (layouts: SavedLayouts): SavedLayouts =>
  new Map(
    [...layouts].map(([key, value]) => [
      key,
      {
        ...value,
        positions: new Map(
          [...value.positions].map(([uid, p]) => [uid, { ...p }]),
        ),
      },
    ]),
  );

/** Session-memory checkpoint handle for ONE logical view, never live solver state. */
export default class LayoutViewState {
  private layouts: SavedLayouts = new Map();
  private generation = 0;
  private owner: symbol | null = null;

  get isAttached() {
    return this.owner !== null;
  }

  /** A handle cannot be shared by simultaneously mounted canvases. */
  attach() {
    if (this.owner)
      throw new Error("Use a separate LayoutViewState for each canvas");
    const owner = Symbol();
    const generation = this.generation;
    this.owner = owner;
    return {
      read: () =>
        this.owner === owner && this.generation === generation
          ? copy(this.layouts)
          : new Map<string, SavedLayout>(),
      save: (layouts: SavedLayouts) => {
        if (this.owner === owner && this.generation === generation)
          this.layouts = copy(layouts);
      },
      release: () => {
        if (this.owner === owner) this.owner = null;
      },
    };
  }
  /** Invalidates late unmount writes as well as already saved positions. */
  clear() {
    this.layouts.clear();
    this.generation++;
    this.owner = null;
  }
}
