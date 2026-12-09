import { edgesBelow, serializePath } from "./pull.parse";
import { AllowedEdge, FactRow, ParsedNode } from "./pull.types";
import { compareUids, Uid } from "@relica/types";

/**
 * `_recurse` (#1344): a node's `_recurse` child is a STEP, and each thing a step
 * reaches gets the enclosing node's shape again. The steps are fetched level by
 * level: one query per level pulls the shape from every thing that level
 * reached (`= ANY($1)`), so a chain costs one small query per link and a
 * branching tree one per depth, never one per thing.
 *
 * The server caps an answer at MAX_RECURSE_NODES things reached by steps and
 * MAX_RECURSE_DEPTH steps along one chain; `_recurse: n` asks for at most n
 * steps. Hitting a server cap is marked in the answer, reaching n is not.
 */
export const MAX_RECURSE_NODES = 2000;
export const MAX_RECURSE_DEPTH = 500;

/** One repeated shape: an enclosing node and its `_recurse` step. */
export interface Shape {
  node: ParsedNode; // the enclosing node (the root, for a step at the top)
  step: ParsedNode; // its `_recurse` child
  limit: number; // steps allowed along one chain
  capped: boolean; // the limit is the server's cap, not the spec's number
  edges: AllowedEdge[]; // the node's subtree, relative to it
  maxDepth: number;
  steps: Map<Uid, number>; // fewest steps any route takes to each thing
  fetched: Set<Uid>; // things whose shape rows are in the index
  pending: Set<Uid>; // things to fetch the shape for
}

export type FactsFrom = (
  reverse: boolean,
  parentUid: Uid,
  relTypeUid: Uid,
) => FactRow[];

/** The thing at the far end of a fact for a node walked forward or reverse. */
export function farEnd(node: ParsedNode, fact: FactRow): Uid {
  return node.reverse === true ? fact.lh_object_uid : fact.rh_object_uid;
}

function nearEnd(node: ParsedNode, fact: FactRow): Uid {
  return node.reverse === true ? fact.rh_object_uid : fact.lh_object_uid;
}

function startsWith(path: string, prefix: string): boolean {
  return prefix === "" || path === prefix || path.startsWith(`${prefix}.`);
}

/**
 * What to fetch for a recursive pull, and what has been fetched. A thing is
 * fetched once per shape; how many steps it is from the start of its chain is
 * the fewest any route takes, so rendering, which counts the steps on its own
 * path, never needs a thing that wasn't fetched unless the node budget ran out.
 */
export class RecursionPlan {
  readonly shapes: Shape[] = [];
  private readonly byNode = new Map<ParsedNode, Shape>();
  private fetchedTotal = 0;

  constructor(
    root: ParsedNode,
    edges: AllowedEdge[],
    private readonly factsFrom: FactsFrom,
  ) {
    const visit = (node: ParsedNode) => {
      if (node.recursion) {
        const requested = node.recursion.recurse?.max ?? null;
        const capped = requested === null || requested > MAX_RECURSE_DEPTH;
        const below = edgesBelow(edges, node.path);
        const shape: Shape = {
          node,
          step: node.recursion,
          limit: capped ? MAX_RECURSE_DEPTH : requested,
          capped,
          edges: below.edges,
          maxDepth: below.maxDepth,
          steps: new Map(),
          fetched: new Set(),
          pending: new Set(),
        };
        this.shapes.push(shape);
        this.byNode.set(node, shape);
      }
      node.children.forEach(visit);
    };
    visit(root);
  }

  shapeOf(node: ParsedNode): Shape | undefined {
    return this.byNode.get(node);
  }

  /** The pull's root starts its own chain when the root holds a step. */
  startAt(root: ParsedNode, rootUid: Uid): void {
    const shape = this.byNode.get(root);
    if (shape) {
      shape.fetched.add(rootUid);
      this.reach(shape, rootUid, 0);
    }
  }

  /**
   * Record what one query reached. `from` is the node the query pulled from
   * (the root, or a shape's node); rows carry paths relative to it. Call after
   * the rows are in the index.
   */
  harvest(from: ParsedNode, rows: FactRow[]): void {
    const base = from.path.length;
    const head = serializePath(from.path);
    const byPath = new Map<string, FactRow[]>();
    rows.forEach((row) => {
      const key = (row.path ?? []).join(".");
      if (!byPath.has(key)) {
        byPath.set(key, []);
      }
      byPath.get(key)!.push(row);
    });
    const rowsAt = (node: ParsedNode): FactRow[] =>
      byPath.get(serializePath(node.path.slice(base))) ?? [];

    const inQuery = this.shapes.filter((shape) =>
      startsWith(serializePath(shape.node.path), head),
    );

    // Things a shape's node reached the ordinary way start a chain: no steps
    // yet, and their shape came with this query.
    inQuery.forEach((shape) => {
      if (shape.node === from) {
        return;
      }
      rowsAt(shape.node).forEach((row) => {
        const uid = farEnd(shape.node, row);
        shape.fetched.add(uid);
        shape.pending.delete(uid);
        this.reach(shape, uid, 0);
      });
    });

    // Steps taken from those things, or from the things this query pulled from.
    inQuery.forEach((shape) => {
      rowsAt(shape.step).forEach((row) => {
        const from = nearEnd(shape.step, row);
        const steps = shape.steps.get(from) ?? 0;
        this.reach(shape, farEnd(shape.step, row), steps + 1);
      });
    });
  }

  /** The next things to fetch, per shape, within the node budget. */
  nextBatches(): Array<{ shape: Shape; uids: Uid[] }> {
    const batches: Array<{ shape: Shape; uids: Uid[] }> = [];
    for (const shape of this.shapes) {
      let uids = [...shape.pending].filter((uid) => !shape.fetched.has(uid));
      shape.pending.clear();
      if (!uids.length) {
        continue;
      }
      uids.sort(
        (a, b) =>
          shape.steps.get(a)! - shape.steps.get(b)! || compareUids(a, b),
      );
      const allowance = MAX_RECURSE_NODES - this.fetchedTotal;
      // Past the budget, the rest stay unfetched; rendering marks where.
      if (uids.length > allowance) {
        uids = uids.slice(0, Math.max(allowance, 0));
      }
      if (!uids.length) {
        continue;
      }
      uids.forEach((uid) => shape.fetched.add(uid));
      this.fetchedTotal += uids.length;
      batches.push({ shape, uids });
    }
    return batches;
  }

  private reach(shape: Shape, uid: Uid, steps: number): void {
    if (steps > shape.limit) {
      return;
    }
    const known = shape.steps.get(uid);
    if (known !== undefined && known <= steps) {
      return;
    }
    shape.steps.set(uid, steps);
    if (!shape.fetched.has(uid)) {
      shape.pending.add(uid);
      return;
    }
    // Already fetched by a longer route: carry the shorter count on to the
    // things it steps to, which may now be within the limit.
    const { step } = shape;
    this.factsFrom(step.reverse === true, uid, step.via!).forEach((fact) =>
      this.reach(shape, farEnd(step, fact), steps + 1),
    );
  }
}
