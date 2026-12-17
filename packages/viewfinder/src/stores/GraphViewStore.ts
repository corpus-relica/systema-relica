import { makeAutoObservable, reaction } from "mobx";
import {
  COLUMN_ORDER,
  INDIVIDUAL_MODES,
  LayoutViewState,
} from "@relica/3d-graph-ui";
import type {
  CameraLensMode,
  CompartmentShape,
  EntityMetadata,
  IndividualMode,
  Trees,
} from "@relica/3d-graph-ui";

type EntityCategory = EntityMetadata["category"];
import type AuthStore from "./AuthStore";

export class GraphView {
  layoutName = "spherical";
  /** View-only trial, off unless chosen; kept separate from the solver
   * selection and checkpoints. */
  sphereLens: CameraLensMode | "off" = "off";
  /** Trial switches while the compartment arrangement is tried out (#1399). */
  quintessentialShape: CompartmentShape = "cone";
  /** The column's planes, bottom to top. */
  columnOrder: EntityCategory[] = [...COLUMN_ORDER];
  /** Individuals in their own tree, or one tree as before (#1400 trial). */
  quintessentialTrees: Trees = "two";
  /** Where individuals stand in their cylinders (#1401 trial). */
  quintessentialIndividuals: IndividualMode = "kind";
  readonly checkpoints = new LayoutViewState();
  constructor() {
    makeAutoObservable(this, { checkpoints: false });
  }
  get layout() {
    if (this.layoutName !== "quintessential") return { name: this.layoutName };
    const shape = this.quintessentialShape;
    return {
      name: this.layoutName,
      options: {
        shape,
        ...(shape === "column" && { order: [...this.columnOrder] }),
        // Two trees is the layout's default, so only one tree is passed.
        ...(this.quintessentialTrees === "one" && { trees: "one" as const }),
        // At kind height is the default, and the only way with one tree.
        ...(this.quintessentialTrees === "two" &&
          this.quintessentialIndividuals !== "kind" && {
            individuals: this.quintessentialIndividuals,
          }),
      },
    };
  }
  setSphereLens(mode: string) {
    if (mode === "off" || mode === "depth" || mode === "center")
      this.sphereLens = mode;
  }
  setLayout(name: string) {
    if (name === "spherical" || name === "quintessential")
      this.layoutName = name;
  }
  setQuintessentialShape(shape: string) {
    if (shape === "cone" || shape === "flat" || shape === "column")
      this.quintessentialShape = shape;
  }
  setQuintessentialTrees(trees: string) {
    if (trees === "two" || trees === "one") this.quintessentialTrees = trees;
  }
  setQuintessentialIndividuals(mode: string) {
    if ((INDIVIDUAL_MODES as readonly string[]).includes(mode))
      this.quintessentialIndividuals = mode as IndividualMode;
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
