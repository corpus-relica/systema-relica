export type ScalarPrimitive = string | number | boolean | null;

export interface PullFieldSpec {
  _field: string;
}

export interface PullNodeSpec {
  _via?: number;
  _reverse?: boolean;
  _array?: boolean;
  _field?: string;
  _cone?: boolean; // opt-in: match the _via relation's subtype cone (parent + descendants)
  _category?: boolean; // opt-in: attach this node's quintessential category to the result
  _type?: [number, number]; // [relation_uid, type_uid] for classification (Push only)
  [key: string]:
    | PullSpecEntry
    | number
    | boolean
    | string
    | [number, number]
    | undefined;
}

export type PullSpecEntry = PullFieldSpec | PullNodeSpec;

export interface PullSpec {
  _type?: [number, number]; // Optional root-level type classification
  _category?: boolean; // opt-in: attach the root entity's quintessential category
  [key: string]: PullSpecEntry | [number, number] | boolean | undefined;
}

export interface PathStep {
  relTypeUid: number;
  reverse: boolean;
}

export interface AllowedEdge {
  pathPrefix: PathStep[];
  relTypeUid: number; // declared _via — used for the path token and path_prefix join
  relTypeUids: number[]; // match set: [relTypeUid] for exact, [via, ...descendants] for cone
  reverse: boolean;
  cone: boolean; // when true, relTypeUids is expanded from the subtype cone in a pre-pass
}

export interface ParsedField {
  key: string;
  column: string;
}

export interface ParsedNode {
  key: string;
  via?: number;
  reverse?: boolean;
  array?: boolean;
  fieldColumn?: string;
  scalar?: boolean;
  category?: boolean; // when true, attach the resolved entity's quintessential category
  type?: [number, number]; // [relation_uid, type_uid] for classification
  path: PathStep[];
  children: ParsedNode[];
  fields: ParsedField[];
}

export interface ParsedSpec {
  root: ParsedNode;
  allowedEdges: AllowedEdge[];
  maxDepth: number;
}

export interface PullScalar {
  _factUid: number;
  value: ScalarPrimitive;
}

/** Quintessential category of an entity (one of the 6 roots, or 'anything'). */
export interface CategoryRef {
  uid: number;
  name: string;
}

export interface PullEntity {
  _uid?: number;
  _factUid?: number;
  _category?: CategoryRef; // present when the spec node sets `_category: true`
  [key: string]: PullNode | number | undefined;
}

export type PullNode =
  | PullScalar
  | PullEntity
  | PullNode[]
  | CategoryRef
  | null;

export type PullResult = PullEntity;

export interface FactRow {
  fact_uid: number;
  lh_object_uid: number;
  lh_object_name?: string;
  rel_type_uid: number;
  rel_type_name?: string;
  rh_object_uid: number;
  rh_object_name?: string;
  rh_role_uid?: number;
  rh_role_name?: string;
  uom_name?: string;
  uom_uid?: number;
  partial_definition?: string;
  full_definition?: string;
  language_uid?: number;
  language?: string;
  collection_uid?: number;
  collection_name?: string;
  created_at?: string;
  updated_at?: string;
  path?: string[];
  depth?: number;
  [key: string]: any;
}
