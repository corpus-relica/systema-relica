import { Injectable, Logger } from '@nestjs/common';
import { PullService } from '../../pull/pull.service';
import { MethodResult } from '../method-runtime.types';
import { TypeDetectorService } from './type-detector';
import { getCanonicalSpec } from './canonical-specs';
import {
  ResolvedEntity,
  ResolvedFact,
  ResolvedResult,
  ResolvedReturnValue,
} from './resolution.types';

/**
 * Resolution layer that transforms raw method return UIDs into hydrated models.
 *
 * If the MethodResult contains `returnMap` (from DSL `return` / `return:` statement):
 *   → iterates keyed entries
 *   → detects each UID's quintessential type and nature
 *   → selects the canonical Pull spec
 *   → calls PullService.pull() to hydrate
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
  ) {}

  async resolve(
    result: MethodResult,
    visibleCollections: number[],
  ): Promise<ResolvedResult> {
    const rawMap = result.returnMap;

    if (!rawMap || Object.keys(rawMap).length === 0) {
      return { type: 'passthrough', raw: result };
    }

    const entities: ResolvedEntity[] = [];
    const facts: ResolvedFact[] = [];
    const returnMap: Record<string, ResolvedReturnValue | ResolvedReturnValue[]> = {};

    for (const [key, value] of Object.entries(rawMap)) {
      if (Array.isArray(value)) {
        const resolved: ResolvedReturnValue[] = [];
        for (const uid of value) {
          const item = await this.resolveUid(uid, visibleCollections, entities, facts);
          if (item) resolved.push(item);
        }
        returnMap[key] = resolved;
      } else {
        const item = await this.resolveUid(value, visibleCollections, entities, facts);
        if (item) returnMap[key] = item;
      }
    }

    return { type: 'resolved', entities, facts, returnMap, raw: result };
  }

  private async resolveUid(
    uid: number,
    visibleCollections: number[],
    entities: ResolvedEntity[],
    facts: ResolvedFact[],
  ): Promise<ResolvedReturnValue | undefined> {
    try {
      const detection = await this.typeDetector.detect(uid);

      if (detection.kind === 'fact') {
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
        const model = await this.pullService.pull(uid, spec, visibleCollections);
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
}
