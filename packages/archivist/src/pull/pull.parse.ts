import {
  AllowedEdge,
  ParsedField,
  ParsedNode,
  ParsedSpec,
  PathStep,
  PullFieldSpec,
  PullNodeSpec,
  PullSpec,
  PullSpecEntry,
  SpecType,
} from "./pull.types";
import { byFactUid } from "../graph/uid-order";
import { isUid, Uid } from "@relica/types";

const ALLOWED_FIELD_COLUMNS = new Set<string>([
  "rh_object_name",
  "lh_object_name",
  "rh_object_uid",
  "lh_object_uid",
  "rel_type_uid",
  "rel_type_name",
  "uom_name",
  "uom_uid",
  "precision",
  "created_at",
  "updated_at",
  "fact_uid",
  "full_definition",
  "partial_definition",
  "effective_from",
  "latest_update",
  "created_at",
  "updated_at",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isFieldSpec(value: PullSpecEntry): value is PullFieldSpec {
  if (!isPlainObject(value)) {
    return false;
  }

  const keys = Object.keys(value);
  if (!keys.length) {
    return false;
  }

  return keys.every((key) => key === "_field");
}

function serializeStep(step: PathStep): string {
  return `${step.reverse ? "R" : "F"}${step.relTypeUid}`;
}

export function serializePath(path: PathStep[]): string {
  return path.map(serializeStep).join(".");
}

// Keys a `_recurse` node may carry: the step it takes. Its shape is its
// enclosing node's (#1344).
const RECURSE_STEP_KEYS = new Set<string>([
  "_via",
  "_reverse",
  "_array",
  "_cone",
  "_recurse",
]);

function nodeName(node: ParsedNode): string {
  return node.key === "__root__" ? "the root" : `'${node.key}'`;
}

/**
 * The ONE place a spec's UID is read (#30). A UID is text ("1146", "#34E-1").
 * A spec that still writes a relation or a kind as a JSON number (1146) is
 * read here as its digits, so everything after the parser holds text and
 * nothing later converts. Anything that isn't a UID answers undefined, and
 * the caller refuses it.
 */
export function readSpecUid(raw: unknown): Uid | undefined {
  const text =
    typeof raw === "number" && Number.isSafeInteger(raw) ? String(raw) : raw;
  return isUid(text) ? text : undefined;
}

/** A `_type` as [relation UID, kind UID]; undefined when the spec has none. */
function readSpecType(where: string, raw: unknown): SpecType | undefined {
  if (!Array.isArray(raw) || raw.length !== 2) {
    return undefined;
  }
  const relation = readSpecUid(raw[0]);
  const kind = readSpecUid(raw[1]);
  if (relation === undefined || kind === undefined) {
    throw new Error(
      `${where}: _type must be [relation UID, kind UID], not ${JSON.stringify(raw)}.`,
    );
  }
  return [relation, kind];
}

function parseRecurse(
  key: string,
  raw: unknown,
): { max: number | null } | undefined {
  if (raw === undefined || raw === false) {
    return undefined;
  }
  if (raw === true) {
    return { max: null };
  }
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) {
    return { max: raw };
  }
  throw new Error(
    `Node '${key}': _recurse must be true or a positive whole number, not ${JSON.stringify(raw)}.`,
  );
}

export function parsePullSpec(spec: PullSpec): ParsedSpec {
  const allowedEdges: AllowedEdge[] = [];
  const edgeIndex = new Map<string, AllowedEdge>();

  const rootNode: ParsedNode = {
    key: "__root__",
    path: [],
    children: [],
    fields: [],
  };
  let recursive = false;

  const addEdge = (
    pathPrefix: PathStep[],
    relTypeUid: Uid,
    reverse: boolean,
    cone = false,
  ) => {
    const key = `${serializePath(pathPrefix)}:${relTypeUid}:${reverse ? "R" : "F"}`;
    const existing = edgeIndex.get(key);
    if (existing) {
      // same traversal edge declared twice — cone subsumes exact, so upgrade
      if (cone) {
        existing.cone = true;
      }
      return;
    }
    const edge: AllowedEdge = {
      pathPrefix,
      relTypeUid,
      relTypeUids: [relTypeUid], // singleton default; cone edges expanded in the async pre-pass
      reverse,
      cone,
    };
    allowedEdges.push(edge);
    edgeIndex.set(key, edge);
  };

  const ensureAllowedColumn = (column: string, context: string) => {
    if (!ALLOWED_FIELD_COLUMNS.has(column)) {
      throw new Error(
        `Field '${context}' references unsupported column '${column}'.`,
      );
    }
  };

  const parseField = (key: string, value: PullFieldSpec): ParsedField => {
    ensureAllowedColumn(value._field, key);
    return { key, column: value._field };
  };

  const parseNode = (
    key: string,
    value: PullNodeSpec,
    parent: ParsedNode,
    pathPrefix: PathStep[],
  ) => {
    const via = readSpecUid(value._via);
    if (via === undefined) {
      throw new Error(
        `Node '${key}' requires a _via: the UID of a relation, not ${JSON.stringify(value._via)}.`,
      );
    }

    const recurse = parseRecurse(key, value._recurse);
    if (recurse) {
      const own = Object.keys(value).filter(
        (k) => !RECURSE_STEP_KEYS.has(k) && value[k] !== undefined,
      );
      if (own.length) {
        throw new Error(
          `Node '${key}' has _recurse, so it repeats the shape of ${nodeName(parent)} and can't have keys of its own: ${own.join(", ")}.`,
        );
      }
      if (parent.type) {
        throw new Error(
          `Node '${key}' can't repeat ${nodeName(parent)}: _recurse doesn't repeat a node with _type.`,
        );
      }
      if (parent.recursion) {
        throw new Error(
          `${nodeName(parent)} has two _recurse nodes ('${parent.recursion.key}' and '${key}'); only one is allowed.`,
        );
      }
    }

    const reverse = value._reverse === true;
    const nodePath = [...pathPrefix, { relTypeUid: via, reverse }];
    addEdge(pathPrefix, via, reverse, value._cone === true);

    const node: ParsedNode = {
      key,
      via,
      reverse,
      array: value._array === true,
      category: value._category === true,
      fieldColumn: typeof value._field === "string" ? value._field : undefined,
      type: readSpecType(`Node '${key}'`, value._type),
      path: nodePath,
      children: [],
      fields: [],
      scalar: false,
    };

    if (recurse) {
      node.recurse = recurse;
      node.recurseOf = parent;
      parent.recursion = node;
      recursive = true;
    }

    // Add classification edge when _type constraint is present
    // This allows the query to fetch classification facts for type filtering
    if (node.type) {
      const [classRelUid] = node.type;
      addEdge(nodePath, classRelUid, false);
    }

    if (node.fieldColumn) {
      ensureAllowedColumn(node.fieldColumn, `${key}._field`);
    }

    Object.entries(value).forEach(([childKey, raw]) => {
      if (childKey.startsWith("_")) {
        return;
      }

      if (raw === undefined) {
        return;
      }

      const childValue = raw as PullSpecEntry;

      if (isFieldSpec(childValue)) {
        node.fields.push(parseField(childKey, childValue));
        return;
      }

      if (!isPlainObject(childValue)) {
        throw new Error(`Unsupported spec value for '${childKey}'.`);
      }

      parseNode(childKey, childValue as PullNodeSpec, node, nodePath);
    });

    node.scalar =
      typeof node.fieldColumn === "string" &&
      node.children.length === 0 &&
      node.fields.length === 0;

    parent.children.push(node);
  };

  Object.entries(spec).forEach(([key, value]) => {
    // Skip root-level _type directive
    if (key === "_type") {
      return;
    }

    if (key === "_recurse") {
      throw new Error(
        "_recurse goes on a child node: the child's _via is the step, and the node holding it is the shape repeated.",
      );
    }

    // Root-level _category directive: attach the root entity's category to the
    // result (mirrors the per-node `_category` directive, applied to the root).
    if (key === "_category") {
      if (value === true) {
        rootNode.category = true;
      }
      return;
    }

    const entry = value as PullSpecEntry;

    if (isFieldSpec(entry)) {
      rootNode.fields.push(parseField(key, entry));
      return;
    }

    if (!isPlainObject(entry)) {
      throw new Error(`Invalid pull spec entry for '${key}'.`);
    }

    parseNode(key, entry as PullNodeSpec, rootNode, []);
  });

  const maxDepth = allowedEdges.reduce((acc, edge) => {
    const depth = edge.pathPrefix.length + 1;
    return Math.max(acc, depth);
  }, 0);

  return {
    root: rootNode,
    allowedEdges,
    maxDepth,
    recursive,
    rootType: readSpecType("The root", spec._type),
  };
}

/**
 * The edges below `prefix`, with `prefix` taken off, so the subtree of the node
 * at `prefix` can be pulled from other things (#1344: each `_recurse` step pulls
 * its enclosing node's shape from the things it reached). Copies keep the edges'
 * match sets, so call this after the `_cone` pre-pass.
 */
export function edgesBelow(
  edges: AllowedEdge[],
  prefix: PathStep[],
): { edges: AllowedEdge[]; maxDepth: number } {
  const head = serializePath(prefix);
  const below = edges
    .filter(
      (edge) =>
        edge.pathPrefix.length >= prefix.length &&
        serializePath(edge.pathPrefix.slice(0, prefix.length)) === head,
    )
    .map((edge) => ({
      ...edge,
      pathPrefix: edge.pathPrefix.slice(prefix.length),
      relTypeUids: [...edge.relTypeUids],
    }));
  const maxDepth = below.reduce(
    (acc, edge) => Math.max(acc, edge.pathPrefix.length + 1),
    0,
  );
  return { edges: below, maxDepth };
}

/**
 * `anchors: "many"` binds `$1` to an array of UIDs and pulls from each of them
 * (#1344); the default pulls from the one UID in `$1`, as before.
 */
export function buildPullQuery(
  edges: AllowedEdge[],
  maxDepth: number,
  anchors: "one" | "many" = "one",
): string {
  if (edges.length === 0) {
    return "";
  }

  const allowedValues = edges
    .map(({ pathPrefix, relTypeUid, relTypeUids, reverse }) => {
      const pathLiteral =
        pathPrefix.length === 0
          ? `'{}'::text[]`
          : `ARRAY[${pathPrefix.map((step) => `'${serializeStep(step)}'`).join(", ")}]::text[]`;
      const matchSet =
        relTypeUids && relTypeUids.length ? relTypeUids : [relTypeUid];
      const matchLiteral = `ARRAY[${matchSet.map((u) => `'${u}'`).join(", ")}]::text[]`;
      return `(${pathLiteral}, '${relTypeUid}', ${matchLiteral}, ${reverse ? "true" : "false"})`;
    })
    .join(",\n    ");

  const depthLimit = Math.max(maxDepth, 1);
  const anchor = anchors === "many" ? "= ANY($1::text[])" : "= $1";

  return `WITH RECURSIVE allowed_edges(path_prefix, rel_type_uid, rel_type_uids, reverse) AS (\n    VALUES\n    ${allowedValues}\n  ),\n  pull_tree AS (\n    SELECT\n      f.fact_uid,\n      f.lh_object_uid,\n      f.lh_object_name,\n      f.rel_type_uid,\n      f.rel_type_name,\n      f.rh_object_uid,\n      f.rh_object_name,\n      f.rh_role_uid,\n      f.rh_role_name,\n      f.uom_uid,\n      f.uom_name,\n      f.partial_definition,\n      f.full_definition,\n      f.language_uid,\n      f.language,\n      f.collection_uid,\n      f.collection_name,\n      f.created_at,\n      f.updated_at,\n      CASE WHEN ae.reverse THEN f.lh_object_uid ELSE f.rh_object_uid END AS current_uid,\n      ARRAY[(CASE WHEN ae.reverse THEN 'R' ELSE 'F' END) || ae.rel_type_uid::text]::text[] AS path,\n      1 AS depth\n    FROM facts f\n    JOIN allowed_edges ae\n      ON cardinality(ae.path_prefix) = 0\n     AND f.rel_type_uid = ANY(ae.rel_type_uids)\n    WHERE (ae.reverse = false AND f.lh_object_uid ${anchor})\n       OR (ae.reverse = true AND f.rh_object_uid ${anchor})\n\n    UNION ALL\n\n    SELECT\n      f.fact_uid,\n      f.lh_object_uid,\n      f.lh_object_name,\n      f.rel_type_uid,\n      f.rel_type_name,\n      f.rh_object_uid,\n      f.rh_object_name,\n      f.rh_role_uid,\n      f.rh_role_name,\n      f.uom_uid,\n      f.uom_name,\n      f.partial_definition,\n      f.full_definition,\n      f.language_uid,\n      f.language,\n      f.collection_uid,\n      f.collection_name,\n      f.created_at,\n      f.updated_at,\n      CASE WHEN ae.reverse THEN f.lh_object_uid ELSE f.rh_object_uid END AS current_uid,\n      pt.path || ARRAY[(CASE WHEN ae.reverse THEN 'R' ELSE 'F' END) || ae.rel_type_uid::text],\n      pt.depth + 1\n    FROM pull_tree pt\n    JOIN allowed_edges ae\n      ON ae.path_prefix = pt.path\n    JOIN facts f\n      ON f.rel_type_uid = ANY(ae.rel_type_uids)\n     AND (\n        (ae.reverse = false AND f.lh_object_uid = pt.current_uid)\n        OR (ae.reverse = true AND f.rh_object_uid = pt.current_uid)\n      )\n    WHERE cardinality(pt.path) < ${depthLimit}\n  )\nSELECT\n  fact_uid,\n  lh_object_uid,\n  lh_object_name,\n  rel_type_uid,\n  rel_type_name,\n  rh_object_uid,\n  rh_object_name,\n  rh_role_uid,\n  rh_role_name,\n  uom_uid,\n  uom_name,\n  partial_definition,\n  full_definition,\n  language_uid,\n  language,\n  collection_uid,\n  collection_name,\n  created_at,\n  updated_at,\n  path\nFROM pull_tree\nORDER BY path, ${byFactUid()};`;
}
