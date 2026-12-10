import type { Uid } from "@relica/types";
import type {
  EdgeData,
  EntityMetadata,
  NodeData,
  NodeLabelStyle,
  Position,
} from "../types";

export interface NodeAppearance extends NodeLabelStyle {
  /** Visible label scale; interaction enlargement does not change physical size. */
  scale: number;
  /** World-space space reserved for the node; also clips incident edges. */
  extent: number;
}
export interface EdgeAppearance {
  color: string;
  /** Shaft radius in world units. */
  width: number;
  opacity: number;
}
export interface LayoutBounds {
  center: Position;
  radius: number;
}
export interface LayoutGuide {
  id: string;
  /**
   * A closed or open polyline in world coordinates. With a tube, its
   * mid-height ring, which the renderer leaves undrawn.
   */
  points: readonly Position[];
  color: string;
  opacity: number;
  /**
   * An open cylinder standing on a vertical axis (#1401), drawn as a faint
   * wall with rims at `opacity` around its top and bottom.
   */
  tube?: LayoutTube;
}
export interface LayoutTube {
  /** The axis's middle. */
  center: Position;
  radius: number;
  height: number;
  wallOpacity: number;
}
export interface LayoutGraph {
  nodes: ReadonlyMap<Uid, Readonly<NodeData>>;
  edges: ReadonlyMap<Uid, Readonly<EdgeData>>;
}
export interface LayoutContext extends LayoutGraph {
  metadata: { get(uid: Uid): EntityMetadata | undefined };
  palette: () => ReadonlyMap<Uid, string>;
  seeds: ReadonlyMap<Uid, Position>;
}
export interface EdgeChange {
  uid: Uid;
  before?: Readonly<EdgeData>;
  after?: Readonly<EdgeData>;
}
export interface LayoutChange {
  edgeChanges?: readonly EdgeChange[];
  graph: boolean;
  labels: boolean;
  metadata: readonly Uid[];
  theme: boolean;
  /** New nodes may reference an earlier node in this same batch. */
  anchors: ReadonlyMap<Uid, Uid>;
}
export interface LayoutOutputWriter {
  position(uid: Uid, position: Position): void;
  node(uid: Uid, appearance: NodeAppearance): void;
  edge(uid: Uid, appearance: EdgeAppearance): void;
  scene(bounds: LayoutBounds, guides: readonly LayoutGuide[]): void;
}
export interface LayoutCheckpoint {
  positions: ReadonlyMap<Uid, Position>;
}
export interface LayoutStrategy {
  initialize(context: LayoutContext): void;
  /** True means physical work is required. */
  update(change: LayoutChange): boolean;
  step(deltaSeconds: number): { changed: boolean; stable: boolean };
  writeOutput(target: LayoutOutputWriter): void;
  capture(): LayoutCheckpoint;
  dispose(): void;
}
export interface LayoutDefinition<Options = unknown> {
  name: string;
  /** Validate and normalize defaults; normalized options must be JSON values. */
  parseOptions(input: unknown): Options;
  create(options: Options): LayoutStrategy;
}

/** Host-controlled request; each registered strategy validates its options. */
export interface LayoutSelection {
  name: string;
  options?: unknown;
}
