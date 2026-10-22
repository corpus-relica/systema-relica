import { makeAutoObservable, reaction } from "mobx";
import { COLUMN_ORDER, LayoutViewState } from "@relica/3d-graph-ui";
import type { CompartmentShape, EntityMetadata } from "@relica/3d-graph-ui";

type EntityCategory = EntityMetadata["category"];
import type AuthStore from "./AuthStore";

export class GraphView {
  layoutName = "spherical";
  /** Trial switches while the compartment arrangement is tried out (#1399). */
  quintessentialShape: CompartmentShape = "cone";
  /** The column's planes, bottom to top. */
  columnOrder: EntityCategory[] = [...COLUMN_ORDER];
  readonly checkpoints = new LayoutViewState();
  constructor() {
    makeAutoObservable(this, { checkpoints: false });
  }
  get layout() {
    if (this.layoutName !== "quintessential") return { name: this.layoutName };
    const shape = this.quintessentialShape;
    return {
      name: this.layoutName,
      options:
        shape === "column"
          ? { shape, order: [...this.columnOrder] }
          : { shape },
    };
  }
  setLayout(name: string) {
    if (name === "spherical" || name === "quintessential")
      this.layoutName = name;
  }
  setQuintessentialShape(shape: string) {
    if (shape === "cone" || shape === "flat" || shape === "column")
      this.quintessentialShape = shape;
  }
  /** Move a plane up (+1) or down (−1) the column. */
  moveColumnPlane(category: EntityCategory, by: 1 | -1) {
    const from = this.columnOrder.indexOf(category),
      to = from + by;
    if (from < 0 || to < 0 || to >= this.columnOrder.length) return;
    const order = [...this.columnOrder];
    [order[from], order[to]] = [order[to], order[from]];
    this.columnOrder = order;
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
