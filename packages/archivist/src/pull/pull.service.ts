import { Injectable } from "@nestjs/common";

import { GraphServicePg } from "../graph/graph.service.pg";
import { CacheService } from "../cache/cache.service";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import {
  ANYTHING,
  ASPECT_UID,
  INFORMATION_UID,
  OCCURRENCE_UID,
  PHYSICAL_OBJECT_UID,
  RELATION_UID,
  ROLE_UID,
  STATE_UID,
} from "../bootstrapping";

import { buildPullQuery, parsePullSpec } from "./pull.parse";
import {
  MAX_RECURSE_NODES,
  RecursionPlan,
  Shape,
  farEnd,
} from "./pull.recursion";

import {
  AllowedEdge,
  CategoryRef,
  FactRow,
  ParsedField,
  ParsedNode,
  PullEntity,
  PullNode,
  PullResult,
  PullScalar,
  PullSpec,
  ScalarPrimitive,
  TruncationReason,
} from "./pull.types";

// Maps the bare category string returned by GellishBaseService.getCategory to
// its quintessential root UID, so `_category` can be emitted as { uid, name }.
// 'anything' (the ontology root / default-deny fallback) maps to ANYTHING.
const CATEGORY_NAME_TO_UID: Record<string, number> = {
  "physical object": PHYSICAL_OBJECT_UID,
  role: ROLE_UID,
  aspect: ASPECT_UID,
  information: INFORMATION_UID,
  occurrence: OCCURRENCE_UID,
  state: STATE_UID,
  relation: RELATION_UID,
  anything: ANYTHING,
};

const ROOT_REL_TYPE_PRIORITIES: Array<{
  relTypeUid: number;
  priority: number;
}> = [
  { relTypeUid: 1225, priority: 0 },
  { relTypeUid: 1146, priority: 1 },
  { relTypeUid: 1726, priority: 2 },
];

const ROOT_REL_TYPE_UIDS = ROOT_REL_TYPE_PRIORITIES.map(
  (entry) => entry.relTypeUid,
);

interface IndexedFacts {
  byRelation: Map<string, FactRow[]>;
}

@Injectable()
export class PullService {
  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly gellishBaseService: GellishBaseService,
  ) {}

  async pull(
    rootUid: number,
    spec: PullSpec,
    visibleCollections: number[],
  ): Promise<PullResult> {
    console.log(`[PULL] Starting pull for entity ${rootUid}`);
    const parsed = parsePullSpec(spec);
    // Expand `_cone` edges to their subtype cone before building the query.
    // Reuses the live Redis cone cache (same source as getRelatedSubtypesCone);
    // non-cone edges are left as their singleton [via], so exact-match is unchanged.
    await this.expandConeEdges(parsed.allowedEdges);
    const scopedCollections = (visibleCollections || [])
      .map((uid) => Number(uid))
      .filter((uid) => Number.isFinite(uid));

    if (scopedCollections.length === 0) {
      return { _uid: rootUid };
    }

    // `_category` is pure post-resolution enrichment — it annotates already-resolved
    // nodes with their quintessential category (from the entity's own classification
    // chain, NOT inferred from the traversing relation). Memoize per-UID within this
    // pull so an `_array` of N neighbors never re-resolves a repeated entity.
    // Cache the in-flight PROMISE (set synchronously before any await) so concurrent
    // `Promise.all` resolutions of the same UID dedupe to a single getCategory call.
    const categoryCache = new Map<number, Promise<CategoryRef>>();
    const resolveCategory = (uid: number): Promise<CategoryRef> => {
      const cached = categoryCache.get(uid);
      if (cached) {
        return cached;
      }
      const pending = this.gellishBaseService
        .getCategory(uid, scopedCollections)
        .then(
          (name): CategoryRef => ({
            uid: CATEGORY_NAME_TO_UID[name] ?? ANYTHING,
            name,
          }),
        );
      categoryCache.set(uid, pending);
      return pending;
    };

    const hasTraversals = parsed.allowedEdges.length > 0;
    const indexed = indexFacts([]);
    const inScope = (rows: FactRow[]) =>
      rows
        .map((row) => normalizeFactRow(row))
        .filter(
          (row) =>
            row.collection_uid == null ||
            scopedCollections.includes(Number(row.collection_uid)),
        );

    // `_recurse` (#1344): the main query takes each step once; the plan then
    // pulls the repeated shapes level by level from the things the steps reached.
    const plan = parsed.recursive
      ? new RecursionPlan(
          parsed.root,
          parsed.allowedEdges,
          (reverse, uid, via) =>
            indexed.byRelation.get(composeRelationKey(reverse, uid, via)) ?? [],
        )
      : undefined;
    plan?.startAt(parsed.root, rootUid);

    if (hasTraversals) {
      const query = buildPullQuery(parsed.allowedEdges, parsed.maxDepth);
      if (!query) {
        throw new Error("Pull spec produced an empty query.");
      }

      const rows = await this.graphService.execQuery(query, [rootUid]);
      const scopedRows = inScope(rows as FactRow[]);
      addToIndex(indexed, scopedRows);
      plan?.harvest(parsed.root, scopedRows);
    }

    let rootFact: FactRow | undefined;
    if (parsed.root.fields.length > 0) {
      rootFact = await this.loadRootFact(rootUid, scopedCollections);
    }

    // A step from the root repeats the root's shape, fields included: each
    // thing it reaches reads them from its own defining fact, as the root does.
    const rootFacts = new Map<number, FactRow>();
    if (rootFact) {
      rootFacts.set(Number(rootUid), rootFact);
    }
    if (plan) {
      for (
        let batches = plan.nextBatches();
        batches.length > 0;
        batches = plan.nextBatches()
      ) {
        for (const { shape, uids } of batches) {
          const query = buildPullQuery(shape.edges, shape.maxDepth, "many");
          const rows = await this.graphService.execQuery(query, [uids]);
          const scopedRows = inScope(rows as FactRow[]);
          addToIndex(indexed, scopedRows);
          plan.harvest(shape.node, scopedRows);
          if (shape.node === parsed.root && parsed.root.fields.length > 0) {
            const facts = await this.loadRootFacts(uids, scopedCollections);
            facts.forEach((fact, uid) => rootFacts.set(uid, fact));
          }
        }
      }
    }

    const recursion: RenderRecursion | undefined = plan
      ? { plan, rootFacts, shown: 0 }
      : undefined;
    const ctx: ResolveContext = {
      indexed,
      cacheService: this.cacheService,
      resolveCategory,
      recursion,
    };

    const rootResult: PullResult = {
      _uid: rootUid,
    };

    if (rootFact) {
      rootResult._factUid = rootFact.fact_uid;
    }

    parsed.root.fields.forEach((field) => {
      if (!rootFact) {
        // Omit key entirely when no fact exists
        return;
      }

      rootResult[field.key] = resolveField({ field, fact: rootFact! });
    });

    // Root-level `_category`: resolve the root entity's own category.
    if (parsed.root.category) {
      rootResult._category = await resolveCategory(rootUid);
    }

    // Process children sequentially to handle async
    const rootChains: Chains = new Map();
    if (parsed.root.recursion) {
      rootChains.set(parsed.root, {
        path: new Set([Number(rootUid)]),
        steps: 0,
      });
    }
    await resolveChildren(parsed.root, rootUid, rootResult, ctx, rootChains);

    if (recursion) {
      const reason: TruncationReason | undefined = recursion.budgetCut
        ? "budget"
        : recursion.depthCut
          ? "depth"
          : undefined;
      rootResult._pull = {
        truncated: reason !== undefined,
        ...(reason ? { reason } : {}),
        nodes: recursion.shown,
      };
    }

    // Log if period is missing time data
    if (rootResult.period && typeof rootResult.period === "object") {
      const period = rootResult.period as any;
      if (!period.start_point || !period.end_point) {
        console.warn(`[PULL] Entity ${rootUid} period missing time points:`, {
          hasStartPoint: !!period.start_point,
          hasEndPoint: !!period.end_point,
        });
      }
    }

    return rootResult;
  }

  /**
   * Expand every `_cone`-flagged edge to the subtype cone of its `_via` relation.
   * The cone is read from the canonical Redis cache (`allDescendantsOf`), the same
   * source as `getRelatedSubtypesCone` and quintessential-type detection — so the
   * pull sees the identical cone as the rest of Archivist, with no parallel mechanism.
   *
   * Invariants:
   *  - `allDescendantsOf` returns descendants ONLY, so we PREPEND the `via` itself.
   *  - Non-cone edges are untouched (their `relTypeUids` stays the singleton `[via]`),
   *    keeping exact-match behavior byte-for-byte.
   *  - A cold/empty cache degrades safely to the singleton (exact match), never wrong.
   */
  private async expandConeEdges(edges: AllowedEdge[]): Promise<void> {
    for (const edge of edges) {
      if (!edge.cone) {
        continue;
      }
      const descendants = await this.cacheService.allDescendantsOf(
        edge.relTypeUid,
      );
      edge.relTypeUids = Array.from(
        new Set<number>([edge.relTypeUid, ...descendants]),
      );
    }
  }

  private async loadRootFact(
    rootUid: number,
    visibleCollections: number[],
  ): Promise<FactRow | undefined> {
    const rows = await this.graphService.execQuery(
      `SELECT
        f.fact_uid,
        f.lh_object_uid,
        f.lh_object_name,
        f.rel_type_uid,
        f.rel_type_name,
        f.rh_object_uid,
        f.rh_object_name,
        f.rh_role_uid,
        f.rh_role_name,
        f.uom_uid,
        f.uom_name,
        f.partial_definition,
        f.full_definition,
        f.language_uid,
        f.language,
        f.collection_uid,
        f.collection_name,
        f.created_at,
        f.updated_at
      FROM facts f
      WHERE f.lh_object_uid = $1
        AND f.rel_type_uid = ANY($2::bigint[])
        AND (f.collection_uid = ANY($3::bigint[]) OR f.collection_uid IS NULL)
      ORDER BY CASE f.rel_type_uid
        ${ROOT_REL_TYPE_PRIORITIES.map(
          ({ relTypeUid, priority }) => `WHEN ${relTypeUid} THEN ${priority}`,
        ).join("\n        ")}
        ELSE 99
      END,
      f.created_at DESC
      LIMIT 1`,
      [rootUid, ROOT_REL_TYPE_UIDS, visibleCollections],
    );

    if (!rows || rows.length === 0) {
      return undefined;
    }

    return normalizeFactRow(rows[0] as FactRow);
  }

  /** `loadRootFact` for many things in one query (#1344), keyed by UID. */
  private async loadRootFacts(
    uids: number[],
    visibleCollections: number[],
  ): Promise<Map<number, FactRow>> {
    const rows = await this.graphService.execQuery(
      `SELECT DISTINCT ON (f.lh_object_uid)
        f.fact_uid,
        f.lh_object_uid,
        f.lh_object_name,
        f.rel_type_uid,
        f.rel_type_name,
        f.rh_object_uid,
        f.rh_object_name,
        f.rh_role_uid,
        f.rh_role_name,
        f.uom_uid,
        f.uom_name,
        f.partial_definition,
        f.full_definition,
        f.language_uid,
        f.language,
        f.collection_uid,
        f.collection_name,
        f.created_at,
        f.updated_at
      FROM facts f
      WHERE f.lh_object_uid = ANY($1::bigint[])
        AND f.rel_type_uid = ANY($2::bigint[])
        AND (f.collection_uid = ANY($3::bigint[]) OR f.collection_uid IS NULL)
      ORDER BY f.lh_object_uid, CASE f.rel_type_uid
        ${ROOT_REL_TYPE_PRIORITIES.map(
          ({ relTypeUid, priority }) => `WHEN ${relTypeUid} THEN ${priority}`,
        ).join("\n        ")}
        ELSE 99
      END,
      f.created_at DESC`,
      [uids, ROOT_REL_TYPE_UIDS, visibleCollections],
    );

    const facts = new Map<number, FactRow>();
    ((rows as FactRow[]) ?? []).forEach((row) => {
      facts.set(Number(row.lh_object_uid), normalizeFactRow(row));
    });
    return facts;
  }
}

function normalizeFactRow(row: FactRow): FactRow {
  const normalized: FactRow = { ...row };

  if (Array.isArray(normalized.path)) {
    normalized.path = normalized.path.map((value) => String(value));
  }

  return normalized;
}

function indexFacts(rows: FactRow[]): IndexedFacts {
  const indexed: IndexedFacts = { byRelation: new Map() };
  addToIndex(indexed, rows);
  return indexed;
}

// A fact is indexed once per key: the same fact reached along two paths (or in
// two recursion levels, #1344) is one fact, not two array entries.
function addToIndex(indexed: IndexedFacts, rows: FactRow[]): void {
  const { byRelation } = indexed;

  rows.forEach((row) => {
    const direction = getDirectionFromPath(row.path ?? []);
    const parentUid =
      direction === "reverse" ? row.rh_object_uid : row.lh_object_uid;
    // Key by the DECLARED via (the last path token), not the matched leaf
    // rel_type_uid. Under `_cone`, a fact typed at a subtype leaf (e.g. an
    // "involvement as cook") carries the parent token (e.g. F4767) in its path,
    // so it resolves under the cone node's `_via`. For non-cone edges the token
    // equals the leaf, so this is identical to the prior keying.
    const tokenUid = relTypeUidFromPathToken(row.path ?? []);
    const key = composeRelationKey(
      direction === "reverse",
      parentUid,
      tokenUid ?? row.rel_type_uid,
    );
    if (!byRelation.has(key)) {
      byRelation.set(key, []);
    }
    const bucket = byRelation.get(key)!;
    if (
      !bucket.some((fact) => String(fact.fact_uid) === String(row.fact_uid))
    ) {
      bucket.push(row);
    }
  });
}

function getDirectionFromPath(path: string[]): "forward" | "reverse" {
  const last = path[path.length - 1] ?? "";
  return last.startsWith("R") ? "reverse" : "forward";
}

// Extract the relation UID from the last path token (e.g. 'F4767' -> 4767,
// 'R5644' -> 5644). Returns undefined for an empty/malformed path.
function relTypeUidFromPathToken(path: string[]): number | undefined {
  const last = path[path.length - 1];
  if (!last || last.length < 2) {
    return undefined;
  }
  const uid = Number(last.slice(1));
  return Number.isFinite(uid) ? uid : undefined;
}

function composeRelationKey(
  reverse: boolean,
  parentUid: number,
  relTypeUid: number,
): string {
  return `${reverse ? "R" : "F"}:${parentUid}:${relTypeUid}`;
}

/**
 * Checks if an entity has a specific classification fact
 * Used for type discrimination when multiple facts share the same relation
 * Now supports specialization hierarchy: entity can be classified as subtype of requested type
 */
async function hasClassification(
  indexed: IndexedFacts,
  entityUid: number,
  classRelUid: number,
  typeUid: number,
  cacheService: CacheService,
): Promise<boolean> {
  const key = composeRelationKey(false, entityUid, classRelUid);
  const classFacts = indexed.byRelation.get(key) ?? [];

  // DEBUG: Log for timestamp values (type 1000000023)
  if (typeUid === 1000000023 && classFacts.length === 0) {
    console.warn(
      `[CLASSIFICATION] Entity ${entityUid} has NO classification facts for rel ${classRelUid}`,
    );
  }

  // Check if entity is classified as requested type OR a subtype of it
  for (const fact of classFacts) {
    const actualType = fact.rh_object_uid;

    // DEBUG: Log for timestamp values
    if (typeUid === 1000000023) {
      console.log(
        `[CLASSIFICATION] Entity ${entityUid} classified as ${actualType} (${fact.rh_object_name}), need ${typeUid}`,
      );
    }

    // Direct match
    if (actualType === typeUid) {
      return true;
    }

    // Check lineage: if actualType's ancestors include typeUid, it's a subtype
    try {
      const lineage = await cacheService.lineageOf(actualType);

      if (typeUid === 1000000023) {
        console.log(`[CLASSIFICATION] Lineage of ${actualType}:`, lineage);
      }

      if (lineage.includes(typeUid)) {
        return true;
      }
    } catch (error) {
      console.error(
        `[PULL ERROR] Failed to get lineage for type ${actualType}:`,
        error,
      );
      // Continue checking other facts
    }
  }

  return false;
}

interface ResolveContext {
  indexed: IndexedFacts;
  cacheService: CacheService;
  resolveCategory?: (uid: number) => Promise<CategoryRef>;
  recursion?: RenderRecursion;
}

// Rendering state of a recursive pull (#1344).
interface RenderRecursion {
  plan: RecursionPlan;
  rootFacts: Map<number, FactRow>; // defining facts of the root and the things its steps reached
  shown: number; // things shown by steps, loop marks included
  budgetCut?: boolean;
  depthCut?: boolean;
}

// Per enclosing node, the chain the current path is on: the things on it (to
// tell a loop) and how many steps it has taken.
type Chains = Map<ParsedNode, { path: Set<number>; steps: number }>;

interface ResolveNodeParams {
  node: ParsedNode;
  parentUid: number;
  ctx: ResolveContext;
  chains?: Chains;
}

async function resolveNode(params: ResolveNodeParams): Promise<PullNode> {
  const { node, parentUid, ctx, chains } = params;
  const { indexed, cacheService, resolveCategory } = ctx;

  if (typeof node.via !== "number") {
    return null;
  }

  const key = composeRelationKey(node.reverse === true, parentUid, node.via);
  let facts = indexed.byRelation.get(key) ?? [];

  // Filter by type constraint if present
  // This is crucial for disambiguating when multiple entities share the same relation
  // e.g., TABLE_SPEC where pos, width, depth, height all use relation 1727
  // Now supports specialization hierarchy (e.g., "man" is subtype of "person")
  if (node.type && facts.length > 0) {
    const [classRelUid, typeUid] = node.type;
    const filteredFacts: FactRow[] = [];
    const isTimeRelated = [4872, 1384, 1281, 5025].includes(node.via || 0);
    const beforeCount = facts.length;

    for (const fact of facts) {
      const targetUid =
        node.reverse === true ? fact.lh_object_uid : fact.rh_object_uid;
      const hasClass = await hasClassification(
        indexed,
        targetUid,
        classRelUid,
        typeUid,
        cacheService,
      );

      if (hasClass) {
        filteredFacts.push(fact);
      }
    }

    facts = filteredFacts;

    // Only log if time-related data was filtered out
    if (isTimeRelated && facts.length === 0 && beforeCount > 0) {
      console.warn(
        `[PULL WARNING] Time data filtered out for node '${node.key}' (via: ${node.via})`,
      );
      console.warn(`  Type constraint: [${classRelUid}, ${typeUid}]`);
      console.warn(
        `  Before filter: ${beforeCount} facts, After filter: 0 facts`,
      );
    }
  }

  if (facts.length === 0) {
    return node.array ? [] : null;
  }

  const processFact = async (fact: FactRow): Promise<PullNode> => {
    if (node.scalar) {
      return createScalar(
        fact.fact_uid,
        extractColumnValue(fact, node.fieldColumn ?? "rh_object_name"),
      );
    }

    const childUid =
      node.reverse === true ? fact.lh_object_uid : fact.rh_object_uid;
    const result: PullEntity = {
      _uid: childUid,
      _factUid: fact.fact_uid,
    };

    node.fields.forEach((field) => {
      const fieldValue = resolveField({ field, fact });
      result[field.key] = fieldValue;
    });

    // Attach this neighbor's quintessential category when requested. Resolved
    // from the entity's own classification chain, not inferred from `node.via`.
    if (node.category && resolveCategory) {
      result._category = await resolveCategory(childUid);
    }

    // A node holding a `_recurse` step starts a chain at each thing it reaches.
    let childChains = chains;
    if (node.recursion) {
      childChains = new Map(chains ?? []);
      childChains.set(node, { path: new Set([Number(childUid)]), steps: 0 });
    }

    await resolveChildren(node, childUid, result, ctx, childChains);

    return result;
  };

  if (node.array) {
    // A recursive pull renders in order, so the node budget is spent the same
    // way every time.
    if (ctx.recursion) {
      const results: PullNode[] = [];
      for (const fact of facts) {
        results.push(await processFact(fact));
      }
      return results;
    }
    return Promise.all(facts.map((fact) => processFact(fact)));
  }

  return processFact(facts[0]);
}

// Process children sequentially to maintain async. Only add a key if we got a
// result (not null); arrays are always included, even if empty.
async function resolveChildren(
  node: ParsedNode,
  uid: number,
  result: PullEntity,
  ctx: ResolveContext,
  chains?: Chains,
): Promise<void> {
  for (const childNode of node.children) {
    if (childNode.recurse && ctx.recursion) {
      await resolveStep(childNode, uid, result, ctx, chains);
      continue;
    }

    const childResult = await resolveNode({
      node: childNode,
      parentUid: uid,
      ctx,
      chains,
    });

    if (childResult !== null || childNode.array) {
      result[childNode.key] = childResult;
    }
  }
}

/**
 * A `_recurse` step from `fromUid` (#1344): each thing it reaches gets the
 * enclosing node's shape. Stops at the spec's number of steps (no mark), a
 * server cap or an unfetched thing (marked on `owner`), and at a thing already
 * on its own chain (shown once more, with no children, as `_loop`).
 */
async function resolveStep(
  step: ParsedNode,
  fromUid: number,
  owner: PullEntity,
  ctx: ResolveContext,
  chains?: Chains,
): Promise<void> {
  const recursion = ctx.recursion!;
  const shape = recursion.plan.shapeOf(step.recurseOf!)!;
  const chain = chains?.get(shape.node) ?? {
    path: new Set([Number(fromUid)]),
    steps: 0,
  };
  const facts =
    ctx.indexed.byRelation.get(
      composeRelationKey(step.reverse === true, fromUid, step.via!),
    ) ?? [];

  // At the limit the step is left out, as in a spec written out that many
  // times; the server's cap is marked when there was more to follow.
  if (chain.steps >= shape.limit) {
    if (shape.capped && facts.length > 0) {
      markTruncated(owner, "depth", recursion);
    }
    return;
  }

  if (facts.length === 0) {
    if (step.array) {
      owner[step.key] = [];
    }
    return;
  }

  const shown: PullEntity[] = [];
  for (const fact of step.array ? facts : facts.slice(0, 1)) {
    if (recursion.shown >= MAX_RECURSE_NODES) {
      markTruncated(owner, "budget", recursion);
      break;
    }
    const uid = farEnd(step, fact);
    if (chain.path.has(uid)) {
      recursion.shown += 1;
      shown.push(await renderShape(shape, fact, ctx, chains, true));
      continue;
    }
    if (!shape.fetched.has(uid)) {
      markTruncated(owner, "budget", recursion);
      continue;
    }
    recursion.shown += 1;
    const next = new Map(chains ?? []);
    next.set(shape.node, {
      path: new Set([...chain.path, uid]),
      steps: chain.steps + 1,
    });
    shown.push(await renderShape(shape, fact, ctx, next, false));
  }

  if (step.array) {
    owner[step.key] = shown;
  } else if (shown.length > 0) {
    owner[step.key] = shown[0];
  }
}

// A thing a step reached, in the shape of the step's enclosing node. Its fields
// come from the fact that reached it, except for a step from the root, which
// repeats the root's: those come from the thing's own defining fact.
async function renderShape(
  shape: Shape,
  fact: FactRow,
  ctx: ResolveContext,
  chains: Chains | undefined,
  loop: boolean,
): Promise<PullEntity> {
  const { node, step } = shape;
  const childUid =
    step.reverse === true ? fact.lh_object_uid : fact.rh_object_uid;
  const entity: PullEntity = { _uid: childUid, _factUid: fact.fact_uid };

  const fieldFact =
    node.key === "__root__"
      ? ctx.recursion!.rootFacts.get(Number(childUid))
      : fact;
  if (fieldFact) {
    node.fields.forEach((field) => {
      entity[field.key] = resolveField({ field, fact: fieldFact });
    });
  }

  if (node.category && ctx.resolveCategory) {
    entity._category = await ctx.resolveCategory(Number(childUid));
  }

  if (loop) {
    entity._loop = true;
    return entity;
  }

  await resolveChildren(node, childUid, entity, ctx, chains);
  return entity;
}

function markTruncated(
  owner: PullEntity,
  reason: TruncationReason,
  recursion: RenderRecursion,
): void {
  owner._truncated = true;
  if (owner._truncatedReason !== "budget") {
    owner._truncatedReason = reason;
  }
  if (reason === "budget") {
    recursion.budgetCut = true;
  } else {
    recursion.depthCut = true;
  }
}

interface ResolveFieldParams {
  field: ParsedField;
  fact: FactRow;
}

function resolveField(params: ResolveFieldParams): PullScalar {
  const { field, fact } = params;
  const value = extractColumnValue(fact, field.column);
  return createScalar(fact.fact_uid, value);
}

function extractColumnValue(row: FactRow, column: string): ScalarPrimitive {
  const value = row[column];
  if (value === undefined) {
    return null;
  }
  return value as ScalarPrimitive;
}

function createScalar(factUid: number, value: ScalarPrimitive): PullScalar {
  return {
    _factUid: factUid,
    value: value ?? null,
  };
}
