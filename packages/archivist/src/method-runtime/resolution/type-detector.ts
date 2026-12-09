import { Injectable, Logger } from "@nestjs/common";
import { isNumberUid, type Uid } from "@relica/types";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import {
  QuintessentialType,
  EntityNature,
  TypeDetectionResult,
  ROOT_UID_TO_QUINT_TYPE,
} from "./resolution.types";

/**
 * Detects the quintessential type and nature of an entity UID.
 *
 * A `#` UID is a number (#28, MDR-003): a value by its shape, answered like
 * a stored 1726 value with nothing looked up, since a new number has no
 * fact yet.
 *
 * Otherwise a simple waterfall:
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
   * What method dispatch needs, whatever the thing's category (#1262): a kind
   * (it has a 1146 fact), an individual (a 1225, or a 1726 value), or neither.
   * `detect` also wants a quintessential root on the lineage and throws
   * without one, so a kind in no category (under "anything", or under an
   * upper-ontology kind) and its individuals could run no method, not even
   * those mounted on "anything". A fact UID is neither.
   */
  async natureOf(given: Uid | number): Promise<EntityNature | undefined> {
    if (typeof given === "string" && isNumberUid(given)) {
      return EntityNature.INDIVIDUAL;
    }
    // Every other UID is still a number here until #30.
    const uid = given as number;
    const has = async (sql: string) =>
      ((await this.graphService.execQuery(sql, [uid])) ?? []).length > 0;
    if (await has("SELECT 1 FROM facts WHERE fact_uid = $1 LIMIT 1")) {
      return undefined;
    }
    if (
      await has(
        "SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1146' LIMIT 1",
      )
    ) {
      return EntityNature.KIND;
    }
    if (
      await has(
        "SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid IN ('1225', '1726') LIMIT 1",
      )
    ) {
      return EntityNature.INDIVIDUAL;
    }
    return undefined;
  }

  /**
   * Detect the quintessential type and nature of an entity, or identify a fact UID.
   */
  async detect(given: Uid | number): Promise<TypeDetectionResult> {
    // A number: a value, as step 3 answers a stored one.
    if (typeof given === "string" && isNumberUid(given)) {
      return {
        kind: "entity",
        nature: EntityNature.INDIVIDUAL,
        quintType: QuintessentialType.ASPECT,
      };
    }
    // Every other UID is still a number here until #30.
    const uid = given as number;
    // 0. Is this a fact UID? Check the facts table by primary key.
    const factRow = await this.graphService.execQuery(
      "SELECT fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name FROM facts WHERE fact_uid = $1 LIMIT 1",
      [uid],
    );
    if (factRow && factRow.length > 0) {
      const row = factRow[0];
      return {
        kind: "fact",
        row: {
          fact_uid: Number(row.fact_uid),
          lh_object_uid: Number(row.lh_object_uid),
          lh_object_name: row.lh_object_name,
          rel_type_uid: Number(row.rel_type_uid),
          rel_type_name: row.rel_type_name,
          rh_object_uid: Number(row.rh_object_uid),
          rh_object_name: row.rh_object_name,
        },
      };
    }

    // 1. Has supertype (1146)? → it's a kind, typed by its OWN lineage (which
    // starts with the kind itself). Lineage parents are ordered category first
    // (#1059), so the first root on it is the kind's category. Typing by one
    // parent's lineage instead picked an arbitrary parent (LIMIT 1, no order).
    const supertypeFact = await this.graphService.execQuery(
      "SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1146' LIMIT 1",
      [uid],
    );
    if (supertypeFact && supertypeFact.length > 0) {
      const quintType = this.matchLineage(
        await this.cacheService.lineageOf(uid),
      );
      if (quintType) {
        return { kind: "entity", nature: EntityNature.KIND, quintType };
      }
    }

    // 2. Has classification (1225)? → it's an individual
    const classFact = await this.graphService.execQuery(
      "SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1225' LIMIT 1",
      [uid],
    );
    if (classFact && classFact.length > 0) {
      const kindUid = Number(classFact[0].rh_object_uid);
      const lineage = await this.cacheService.lineageOf(kindUid);
      // Include the direct kind in the lineage check
      const chain = [kindUid, ...lineage];
      const quintType = this.matchLineage(chain);
      if (quintType) {
        return { kind: "entity", nature: EntityNature.INDIVIDUAL, quintType };
      }
    }

    // 3. Has qualification (1726)? → individual aspect
    const qualFact = await this.graphService.execQuery(
      "SELECT 1 FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1726' LIMIT 1",
      [uid],
    );
    if (qualFact && qualFact.length > 0) {
      return {
        kind: "entity",
        nature: EntityNature.INDIVIDUAL,
        quintType: QuintessentialType.ASPECT,
      };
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
