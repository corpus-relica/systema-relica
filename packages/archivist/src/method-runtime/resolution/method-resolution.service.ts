import { Injectable, Logger } from '@nestjs/common';
import { PullService } from '../../pull/pull.service';
import { MethodResult } from '../method-runtime.types';
import { TypeDetectorService } from './type-detector';
import { getCanonicalSpec } from './canonical-specs';
import { ResolvedEntity, ResolvedFact, ResolvedResult } from './resolution.types';

/**
 * Resolution layer that transforms raw method UIDs into hydrated models.
 *
 * If the MethodResult contains `returnUids` (from DSL `return` statement):
 *   → detects each UID's quintessential type and nature
 *   → selects the canonical Pull spec
 *   → calls PullService.pull() to hydrate
 *   → returns ResolvedResult with `type: 'resolved'`
 *
 * If no `returnUids`:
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

  /**
   * Resolve a method result into hydrated models.
   */
  async resolve(
    result: MethodResult,
    visibleCollections: number[],
  ): Promise<ResolvedResult> {
    const returnUids = result.returnUids;

    if (!returnUids || returnUids.length === 0) {
      return { type: 'passthrough', raw: result };
    }

    const entities: ResolvedEntity[] = [];
    const facts: ResolvedFact[] = [];

    for (const uid of returnUids) {
      try {
        // Detect type (may be entity or fact)
        const detection = await this.typeDetector.detect(uid);

        if (detection.kind === 'fact') {
          // Assemble fact envelope from the row data — no Pull call needed
          const row = detection.row;
          this.logger.debug(
            `Resolving UID ${uid} as fact: ${row.lh_object_name} > ${row.rel_type_name} > ${row.rh_object_name}`,
          );
          facts.push({
            _factUid: row.fact_uid,
            lh: { _uid: row.lh_object_uid, name: row.lh_object_name },
            rel: { _uid: row.rel_type_uid, name: row.rel_type_name },
            rh: { _uid: row.rh_object_uid, name: row.rh_object_name },
          });
        } else {
          // Entity — detect type, select spec, Pull
          this.logger.debug(
            `Resolving UID ${uid}: ${detection.nature} ${detection.quintType}`,
          );

          const spec = getCanonicalSpec(detection.quintType, detection.nature);
          const model = await this.pullService.pull(uid, spec, visibleCollections);

          entities.push({
            uid,
            quintType: detection.quintType,
            nature: detection.nature,
            model,
          });
        }
      } catch (error) {
        this.logger.warn(
          `Failed to resolve UID ${uid}: ${error.message}. Skipping.`,
        );
      }
    }

    return {
      type: 'resolved',
      entities,
      facts,
      raw: result,
    };
  }
}
