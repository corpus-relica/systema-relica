import { Uid } from "@relica/types";
export type ScalarPrimitive = string | number | boolean | null;

export interface PullFieldSpec {
  _field: string;
}

/**
 * A spec's `_type`: [relation UID, kind UID]. A spec holds UIDs as text; one
 * that still writes them as JSON numbers is read once, by the parser
 * (`readSpecUid` in pull.parse.ts), and is text from there on.
 */
export type SpecType = [Uid, Uid];

export interface PullNodeSpec {
  _via?: Uid;
  _reverse?: boolean;
  _array?: boolean;
  _field?: string;
  _cone?: boolean; // opt-in: match the _via relation's subtype cone (parent + descendants)
  _category?: boolean; // opt-in: attach this node's quintessential category to the result
  _type?: SpecType; // [relation_uid, type_uid] for classification (Push only)
  // Repeat the ENCLOSING node's shape along this node's `_via` (#1344): `true`
  // up to the server caps, a number at most that many steps. Pull only.
  _recurse?: boolean | number;
  [key: string]:
    | PullSpecEntry
    | number
    | boolean
    | string
    | SpecType
    | undefined;
}

export type PullSpecEntry = PullFieldSpec | PullNodeSpec;

export interface PullSpec {
  _type?: SpecType; // Optional root-level type classification
  _category?: boolean; // opt-in: attach the root entity's quintessential category
  [key: string]: PullSpecEntry | SpecType | boolean | undefined;
}

export interface PathStep {
  relTypeUid: Uid;
  reverse: boolean;
}

export interface AllowedEdge {
  pathPrefix: PathStep[];
  relTypeUid: Uid; // declared _via — used for the path token and path_prefix join
  relTypeUids: Uid[]; // match set: [relTypeUid] for exact, [via, ...descendants] for cone
  reverse: boolean;
  cone: boolean; // when true, relTypeUids is expanded from the subtype cone in a pre-pass
}

export interface ParsedField {
  key: string;
  column: string;
}

export interface ParsedNode {
  key: string;
  via?: Uid;
  reverse?: boolean;
  array?: boolean;
  fieldColumn?: string;
  scalar?: boolean;
  category?: boolean; // when true, attach the resolved entity's quintessential category
  type?: SpecType; // [relation_uid, type_uid] for classification
  path: PathStep[];
  children: ParsedNode[];
  fields: ParsedField[];
  // On a `_recurse` node (#1344): how many steps the spec allows (null = `true`)
  // and the enclosing node whose shape each step repeats. A recursive node has
  // no children or fields of its own.
  recurse?: { max: number | null };
  recurseOf?: ParsedNode;
  // On an enclosing node: its one `_recurse` child.
  recursion?: ParsedNode;
}

export interface ParsedSpec {
  root: ParsedNode;
  allowedEdges: AllowedEdge[];
  maxDepth: number;
  recursive: boolean; // the spec has at least one `_recurse` node
  rootType?: SpecType; // the root's own `_type` (push classifies a new root with it)
}

export interface PullScalar {
  _factUid: Uid;
  value: ScalarPrimitive;
}

/** Quintessential category of an entity (one of the 6 roots, or 'anything'). */
export interface CategoryRef {
  uid: Uid;
  name: string;
}

export type TruncationReason = "depth" | "budget";

/** What a pull with `_recurse` did (#1344), on the root of its answer. */
export interface PullSummary {
  truncated: boolean;
  reason?: TruncationReason; // "budget" when the node budget cut anything, else "depth"
  nodes: number; // things reached by a `_recurse` step, loop marks included
}

export interface PullEntity {
  _uid?: Uid;
  _factUid?: Uid;
  _category?: CategoryRef; // present when the spec node sets `_category: true`
  _loop?: boolean; // a `_recurse` step came back to a thing on its own path (#1344)
  _truncated?: boolean; // a `_recurse` step stopped here at a server cap (#1344)
  _truncatedReason?: TruncationReason;
  _pull?: PullSummary; // root only, when the spec has `_recurse`
  [key: string]:
    | PullNode
    | Uid
    | boolean
    | TruncationReason
    | PullSummary
    | undefined;
}

export type PullNode =
  | PullScalar
  | PullEntity
  | PullNode[]
  | CategoryRef
  | null;

export type PullResult = PullEntity;

export interface FactRow {
  fact_uid: Uid;
  lh_object_uid: Uid;
  lh_object_name?: string;
  rel_type_uid: Uid;
  rel_type_name?: string;
  rh_object_uid: Uid;
  rh_object_name?: string;
  rh_role_uid?: Uid;
  rh_role_name?: string;
  uom_name?: string;
  uom_uid?: Uid;
  partial_definition?: string;
  full_definition?: string;
  language_uid?: Uid;
  language?: string;
  collection_uid?: Uid;
  collection_name?: string;
  created_at?: string;
  updated_at?: string;
  path?: string[];
  depth?: number;
  [key: string]: any;
}
