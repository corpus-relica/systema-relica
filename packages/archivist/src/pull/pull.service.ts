import { Injectable } from '@nestjs/common';

import { GraphServicePg } from '../graph/graph.service.pg';
import { CacheService } from '../cache/cache.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import {
  ANYTHING,
  ASPECT_UID,
  INFORMATION_UID,
  OCCURRENCE_UID,
  PHYSICAL_OBJECT_UID,
  RELATION_UID,
  ROLE_UID,
  STATE_UID,
} from '../bootstrapping';

import { buildPullQuery, parsePullSpec } from './pull.parse';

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
} from './pull.types';

// Maps the bare category string returned by GellishBaseService.getCategory to
// its quintessential root UID, so `_category` can be emitted as { uid, name }.
// 'anything' (the ontology root / default-deny fallback) maps to ANYTHING.
const CATEGORY_NAME_TO_UID: Record<string, number> = {
  'physical object': PHYSICAL_OBJECT_UID,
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
    let indexed = indexFacts([]);

    if (hasTraversals) {
      const query = buildPullQuery(parsed.allowedEdges, parsed.maxDepth);
      if (!query) {
        throw new Error('Pull spec produced an empty query.');
      }

      const rows = await this.graphService.execQuery(query, [rootUid]);
      const normalizedRows = (rows as FactRow[])
        .map((row) => normalizeFactRow(row))
        .filter(
          (row) =>
            row.collection_uid == null ||
            scopedCollections.includes(Number(row.collection_uid)),
        );
      indexed = indexFacts(normalizedRows);
    }

    let rootFact: FactRow | undefined;
    if (parsed.root.fields.length > 0) {
      rootFact = await this.loadRootFact(rootUid, scopedCollections);
    }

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
    for (const childNode of parsed.root.children) {
      const nodeResult = await resolveNode({
        node: childNode,
        parentUid: rootUid,
        indexed,
        cacheService: this.cacheService,
        resolveCategory,
      });

      // Only add the key if we got a result (not null)
      // Arrays are always included even if empty
      if (nodeResult !== null || childNode.array) {
        rootResult[childNode.key] = nodeResult;
      }
    }

    // Log if period is missing time data
    if (rootResult.period && typeof rootResult.period === 'object') {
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
        ).join('\n        ')}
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
}

function normalizeFactRow(row: FactRow): FactRow {
  const normalized: FactRow = { ...row };

  if (Array.isArray(normalized.path)) {
    normalized.path = normalized.path.map((value) => String(value));
  }

  return normalized;
}

function indexFacts(rows: FactRow[]): IndexedFacts {
  const byRelation = new Map<string, FactRow[]>();

  rows.forEach((row) => {
    const direction = getDirectionFromPath(row.path ?? []);
    const parentUid =
      direction === 'reverse' ? row.rh_object_uid : row.lh_object_uid;
    // Key by the DECLARED via (the last path token), not the matched leaf
    // rel_type_uid. Under `_cone`, a fact typed at a subtype leaf (e.g. an
    // "involvement as cook") carries the parent token (e.g. F4767) in its path,
    // so it resolves under the cone node's `_via`. For non-cone edges the token
    // equals the leaf, so this is identical to the prior keying.
    const tokenUid = relTypeUidFromPathToken(row.path ?? []);
    const key = composeRelationKey(
      direction === 'reverse',
      parentUid,
      tokenUid ?? row.rel_type_uid,
    );
    if (!byRelation.has(key)) {
      byRelation.set(key, []);
    }
    byRelation.get(key)!.push(row);
  });

  return { byRelation };
}

function getDirectionFromPath(path: string[]): 'forward' | 'reverse' {
  const last = path[path.length - 1] ?? '';
  return last.startsWith('R') ? 'reverse' : 'forward';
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
  return `${reverse ? 'R' : 'F'}:${parentUid}:${relTypeUid}`;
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

interface ResolveNodeParams {
  node: ParsedNode;
  parentUid: number;
  indexed: IndexedFacts;
  cacheService: CacheService;
  resolveCategory?: (uid: number) => Promise<CategoryRef>;
}

async function resolveNode(params: ResolveNodeParams): Promise<PullNode> {
  const { node, parentUid, indexed, cacheService, resolveCategory } = params;

  if (typeof node.via !== 'number') {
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
        extractColumnValue(fact, node.fieldColumn ?? 'rh_object_name'),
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

    // Process children sequentially to maintain async
    for (const childNode of node.children) {
      const childResult = await resolveNode({
        node: childNode,
        parentUid:
          node.reverse === true ? fact.lh_object_uid : fact.rh_object_uid,
        indexed,
        cacheService,
        resolveCategory,
      });

      // Only add the key if we got a result (not null)
      // Arrays are always included even if empty
      if (childResult !== null || childNode.array) {
        result[childNode.key] = childResult;
      }
    }

    return result;
  };

  if (node.array) {
    return Promise.all(facts.map((fact) => processFact(fact)));
  }

  return processFact(facts[0]);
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
