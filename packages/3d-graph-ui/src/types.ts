import type { EntityMetadata } from '@relica/websocket-contracts';
export type { EntityMetadata } from '@relica/websocket-contracts';
export type ResolveEntities = (uids: number[]) => Promise<EntityMetadata[]>;

export interface Position {
  x: number;
  y: number;
  z: number;
}

// Per-frame positions live in the shared PositionStore typed array
// (getPositionOf/slotOf) since #908 — node/edge data is structure only.
export interface NodeData {
  id: number;
  name: string;
  val: number;
}

export interface EdgeData {
  id: number;
  type: number;
  label: string;
  source: number;
  target: number;
}

import type { ReactNode } from 'react';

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
  uid: number;
  id: string;
}

export type Fact = {
  fact_uid: number;
  language_uid: number;
  language: string;
  collection_uid: string;
  collection_name: string;
  lh_context_uid: number;
  lh_context_name: string;
  lh_object_uid: number;
  lh_object_name: string;
  rel_type_uid: number;
  rel_type_name: string;
  rh_object_uid: number;
  rh_object_name: string;
  author: string;
  effective_from: string;
  latest_update: string;
  approval_status: string;
  reference: string;
  sequence: string;
  partial_definition?: string;
  /** Legacy misspelling retained for source compatibility. */
  partial_definiton?: string;
  full_definition: string;
};

/** Label presentation, independent of semantic nature in the renderer. */
export interface NodeLabelStyle {
  background: string;
  text: string;
  border: string | null;
}
