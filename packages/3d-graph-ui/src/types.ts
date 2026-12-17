import type { Uid } from "@relica/types";
import type { EntityMetadata } from "@relica/websocket-contracts";
export type { EntityMetadata } from "@relica/websocket-contracts";
export type ResolveEntities = (uids: Uid[]) => Promise<EntityMetadata[]>;

export interface Position {
  x: number;
  y: number;
  z: number;
}

// Per-frame positions live in the shared PositionStore typed array
// (getPositionOf/slotOf) since #908 — node/edge data is structure only.
export interface NodeData {
  id: Uid;
  name: string;
  val: number;
}

export interface EdgeData {
  id: Uid;
  type: Uid;
  label: string;
  source: Uid;
  target: Uid;
}

import type { ReactNode } from "react";

// #1013: a hover-revealed action icon on a node label. The graph package only
// renders the glyph and reports clicks by id — the consumer owns what the id
// means (e.g. "unload"). The strip is a screen-space DOM element (drei Html),
// so a glyph is any React node: a string, an SVG, an MUI icon.
export interface NodeAffordance {
  id: string;
  glyph: ReactNode;
  title?: string;
}

export interface HoveredAffordance {
  uid: Uid;
  id: string;
}

/** Label presentation, independent of semantic nature in the renderer. */
export interface NodeLabelStyle {
  background: string;
  text: string;
  border: string | null;
}
