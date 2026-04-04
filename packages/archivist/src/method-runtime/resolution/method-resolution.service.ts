import { Injectable, Logger } from '@nestjs/common';
import { PullService } from '../../pull/pull.service';
import { MethodResult } from '../method-runtime.types';
import { TypeDetectorService } from './type-detector';
import { getCanonicalSpec } from './canonical-specs';
import { ResolvedEntity, ResolvedResult } from './resolution.types';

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

    for (const uid of returnUids) {
      try {
        // Detect type
        const detection = await this.typeDetector.detect(uid);

        this.logger.debug(
          `Resolving UID ${uid}: ${detection.nature} ${detection.quintType}`,
        );

        // Get canonical spec
        const spec = getCanonicalSpec(detection.quintType, detection.nature);

        // Pull hydrated model
        const model = await this.pullService.pull(uid, spec, visibleCollections);

        entities.push({
          uid,
          quintType: detection.quintType,
          nature: detection.nature,
          model,
        });
      } catch (error) {
        this.logger.warn(
          `Failed to resolve UID ${uid}: ${error.message}. Skipping.`,
        );
        // Skip unresolvable UIDs rather than failing the entire result
      }
    }

    return {
      type: 'resolved',
      entities,
      raw: result,
    };
  }
}
