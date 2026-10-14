import { Injectable, Logger } from "@nestjs/common";
import { PullService } from "../../pull/pull.service";
import { CacheService } from "../../cache/cache.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { MethodResult } from "../method-runtime.types";
import { TypeDetectorService } from "./type-detector";
import { getCanonicalSpec } from "./canonical-specs";
import {
  EntityNature,
  ResolvedEntity,
  ResolvedFact,
  ResolvedResult,
  ResolvedReturnValue,
} from "./resolution.types";

/**
 * Resolution layer that transforms raw method return UIDs into hydrated models.
 *
 * If the MethodResult contains `returnMap` (from DSL `return` / `return:` statement):
 *   → iterates keyed entries
 *   → detects each UID's quintessential type and nature
 *   → selects the canonical Pull spec
 *   → calls PullService.pull() to hydrate
 *   → enriches with `_taxonomy` (supertype chain for method dispatch)
 *   → preserves scalar-vs-array distinction from interpreter
 *   → returns ResolvedResult with `type: 'resolved'`
 *
 * If no `returnMap`:
 *   → passes through the raw MethodResult unchanged
 *   → returns ResolvedResult with `type: 'passthrough'`
 */
@Injectable()
export class MethodResolutionService {
  private readonly logger = new Logger(MethodResolutionService.name);

  constructor(
    private readonly pullService: PullService,
    private readonly typeDetector: TypeDetectorService,
    private readonly cacheService: CacheService,
    private readonly graphService: GraphServicePg,
  ) {}

  async resolve(
    result: MethodResult,
    visibleCollections: number[],
  ): Promise<ResolvedResult> {
    const rawMap = result.returnMap;

    if (!rawMap || Object.keys(rawMap).length === 0) {
      return { type: "passthrough", raw: result };
    }

    const entities: ResolvedEntity[] = [];
    const facts: ResolvedFact[] = [];
    // A fact the run deleted is gone from the table: it is answered from the
    // row the delete handed back (#1315), so a remove can say what it removed.
    const deleted = new Map(
      (result.deletedRows ?? []).map((row) => [Number(row.fact_uid), row]),
    );
    const returnMap: Record<
      string,
      ResolvedReturnValue | ResolvedReturnValue[]
    > = {};

    for (const [key, value] of Object.entries(rawMap)) {
      if (Array.isArray(value)) {
        const resolved: ResolvedReturnValue[] = [];
        for (const uid of value) {
          const item = await this.resolveUid(
            uid,
            visibleCollections,
            entities,
            facts,
            deleted,
          );
          if (item) resolved.push(item);
        }
        returnMap[key] = resolved;
      } else {
        const item = await this.resolveUid(
          value,
          visibleCollections,
          entities,
          facts,
          deleted,
        );
        if (item) returnMap[key] = item;
      }
    }

    return { type: "resolved", entities, facts, returnMap, raw: result };
  }

  private async resolveUid(
    uid: number,
    visibleCollections: number[],
    entities: ResolvedEntity[],
    facts: ResolvedFact[],
    deleted: Map<number, Record<string, unknown>> = new Map(),
  ): Promise<ResolvedReturnValue | undefined> {
    const gone = deleted.get(Number(uid));
    if (gone) {
      const fact: ResolvedFact = {
        _factUid: Number(gone.fact_uid),
        lh: {
          _uid: Number(gone.lh_object_uid),
          name: String(gone.lh_object_name ?? ""),
        },
        rel: {
          _uid: Number(gone.rel_type_uid),
          name: String(gone.rel_type_name ?? ""),
        },
        rh: {
          _uid: Number(gone.rh_object_uid),
          name: String(gone.rh_object_name ?? ""),
        },
      };
      facts.push(fact);
      return fact;
    }
    try {
      const detection = await this.typeDetector.detect(uid);

      if (detection.kind === "fact") {
        const row = detection.row;
        this.logger.debug(
          `Resolving UID ${uid} as fact: ${row.lh_object_name} > ${row.rel_type_name} > ${row.rh_object_name}`,
        );
        const fact: ResolvedFact = {
          _factUid: row.fact_uid,
          lh: { _uid: row.lh_object_uid, name: row.lh_object_name },
          rel: { _uid: row.rel_type_uid, name: row.rel_type_name },
          rh: { _uid: row.rh_object_uid, name: row.rh_object_name },
        };
        facts.push(fact);
        return fact;
      } else {
        this.logger.debug(
          `Resolving UID ${uid}: ${detection.nature} ${detection.quintType}`,
        );
        const spec = getCanonicalSpec(detection.quintType, detection.nature);
        const model = await this.pullService.pull(
          uid,
          spec,
          visibleCollections,
        );

        // Enrich with _taxonomy so SDK consumers can resolve behavior methods.
        // Individuals: classification kind + its lineage; Kinds: own lineage.
        try {
          const taxonomy = await this.buildTaxonomy(uid, detection.nature);
          if (taxonomy.length > 0) {
            (model as any)._taxonomy = taxonomy;
          }
        } catch (e) {
          this.logger.warn(
            `Failed to build _taxonomy for ${uid}: ${e.message}`,
          );
        }

        const entity: ResolvedEntity = {
          uid,
          quintType: detection.quintType,
          nature: detection.nature,
          model,
        };
        entities.push(entity);
        return entity;
      }
    } catch (error) {
      this.logger.warn(
        `Failed to resolve UID ${uid}: ${error.message}. Skipping.`,
      );
      return undefined;
    }
  }

  private async buildTaxonomy(
    uid: number,
    nature: EntityNature,
  ): Promise<number[]> {
    if (nature === EntityNature.KIND) {
      return this.cacheService.lineageOf(uid);
    }
    // Individual: find classification kind, then walk its lineage.
    const rows = await this.graphService.execQuery(
      "SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1225 LIMIT 1",
      [uid],
    );
    if (!rows || rows.length === 0) return [];
    const kindUid = Number(rows[0].rh_object_uid);
    const lineage = await this.cacheService.lineageOf(kindUid);
    return [kindUid, ...lineage];
  }
}
