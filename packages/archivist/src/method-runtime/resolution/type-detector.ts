import { Injectable, Logger } from '@nestjs/common';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { CacheService } from '../../cache/cache.service';
import {
  QuintessentialType,
  EntityNature,
  TypeDetectionResult,
  ROOT_UID_TO_QUINT_TYPE,
} from './resolution.types';

/**
 * Detects the quintessential type and nature of an entity UID.
 *
 * Simple waterfall:
 *   1. Has supertype fact (1146)? → kind
 *   2. Has classification fact (1225)? → individual
 *   3. Has qualification fact (1726)? → individual aspect
 *   4. None match → error
 *
 * For kind/individual: walks the lineage chain to find which quintessential
 * root UID (730044, 790229, 193671, 160170, 2850, 790123) appears.
 */
@Injectable()
export class TypeDetectorService {
  private readonly logger = new Logger(TypeDetectorService.name);

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
  ) {}

  /**
   * Detect the quintessential type and nature of an entity.
   */
  async detect(uid: number): Promise<TypeDetectionResult> {
    // 1. Has supertype (1146)? → it's a kind
    const supertypeFact = await this.graphService.execQuery(
      'SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1146 LIMIT 1',
      [uid],
    );
    if (supertypeFact && supertypeFact.length > 0) {
      const supertypeUid = Number(supertypeFact[0].rh_object_uid);
      const lineage = await this.cacheService.lineageOf(supertypeUid);
      // Include the direct supertype in the lineage check
      const chain = [supertypeUid, ...lineage];
      const quintType = this.matchLineage(chain);
      if (quintType) {
        return { nature: EntityNature.KIND, quintType };
      }
      // Supertype found but no quintessential root in lineage — try the UID itself
      const selfLineage = await this.cacheService.lineageOf(uid);
      const selfQuintType = this.matchLineage(selfLineage);
      if (selfQuintType) {
        return { nature: EntityNature.KIND, quintType: selfQuintType };
      }
    }

    // 2. Has classification (1225)? → it's an individual
    const classFact = await this.graphService.execQuery(
      'SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1225 LIMIT 1',
      [uid],
    );
    if (classFact && classFact.length > 0) {
      const kindUid = Number(classFact[0].rh_object_uid);
      const lineage = await this.cacheService.lineageOf(kindUid);
      // Include the direct kind in the lineage check
      const chain = [kindUid, ...lineage];
      const quintType = this.matchLineage(chain);
      if (quintType) {
        return { nature: EntityNature.INDIVIDUAL, quintType };
      }
    }

    // 3. Has qualification (1726)? → individual aspect
    const qualFact = await this.graphService.execQuery(
      'SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1726 LIMIT 1',
      [uid],
    );
    if (qualFact && qualFact.length > 0) {
      return { nature: EntityNature.INDIVIDUAL, quintType: QuintessentialType.ASPECT };
    }

    // 4. Nothing matched
    throw new Error(
      `Cannot determine quintessential type for UID ${uid}: no supertype (1146), classification (1225), or qualification (1726) fact found`,
    );
  }

  /**
   * Scan a lineage chain for a known quintessential root UID.
   * Returns the first match, or undefined if none found.
   */
  private matchLineage(chain: number[]): QuintessentialType | undefined {
    for (const uid of chain) {
      const quintType = ROOT_UID_TO_QUINT_TYPE.get(uid);
      if (quintType !== undefined) {
        return quintType;
      }
    }
    return undefined;
  }
}
