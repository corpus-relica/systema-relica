import { makeAutoObservable, reaction } from "mobx";
import { LayoutViewState } from "@relica/3d-graph-ui";
import type AuthStore from "./AuthStore";

export class GraphView {
  layoutName = "spherical";
  readonly checkpoints = new LayoutViewState();
  constructor() {
    makeAutoObservable(this, { checkpoints: false });
  }
  setLayout(name: string) {
    if (name === "spherical" || name === "quintessential")
      this.layoutName = name;
  }
}

/** One host session's spatial views, independent of semantic metadata visibility. */
export default class GraphViewStore {
  private views = new Map<string, GraphView>();
  private stopAuth: () => void;
  constructor(auth: AuthStore) {
    this.stopAuth = reaction(
      () => (auth.hasValidAuth ? auth.userId : null),
      () => this.clear(),
    );
  }
  get(environment: string | null, view = "environment-graph") {
    const key = JSON.stringify([environment, view]);
    const entry = this.views.get(key) ?? new GraphView();
    this.views.delete(key);
    this.views.set(key, entry);
    // Keep three recently used inactive views plus any currently mounted canvases.
    const inactive = Array.from(this.views).filter(
      ([, item]) => !item.checkpoints.isAttached,
    );
    for (const [oldKey, old] of inactive.slice(
      0,
      Math.max(0, inactive.length - 3),
    )) {
      old.checkpoints.clear();
      this.views.delete(oldKey);
    }
    return entry;
  }
  clear() {
    for (const entry of Array.from(this.views.values()))
      entry.checkpoints.clear();
    this.views.clear();
  }
  dispose() {
    this.stopAuth();
    this.clear();
  }
}
