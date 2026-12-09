import { Injectable, Logger } from "@nestjs/common";
import type {
  FactsTouchedPayload,
  FactsTouchedSummary,
} from "@relica/websocket-contracts";

import { CacheService, taxonomyLhUids } from "../cache/cache.service";
import type { FactRow } from "../embedding/affected-things";
import { GraphServicePg } from "../graph/graph.service.pg";
import { ThingChangeBus } from "./thing-change-bus.service";
import { Uid } from "@relica/types";

const factsByUidQuery = `
  SELECT * FROM facts WHERE fact_uid = ANY($1::text[])
`;

type StoredFact = FactRow & { fact_uid: Uid };

/** Fact UIDs read per query. */
const READ_CHUNK = 1_000;

/** Facts per `fact:resynced` announcement: each is one change in Aperture. */
export const RESYNC_CHUNK = 500;

/**
 * After direct SQL (#951): a migration or a hand patch changed facts without
 * Archivist's services, so no store derived from them followed. This names
 * what changed and announces it the way the services announce their own
 * writes, so every listener follows: the taxonomy caches are reconciled here,
 * and `ThingChangeBus` carries the rest (embeddings re-embed, Aperture's
 * environments update or drop their copies). A new derived store that
 * listens to the bus needs nothing here.
 */
@Injectable()
export class FactsTouchedService {
  private readonly logger = new Logger(FactsTouchedService.name);

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly thingChanges: ThingChangeBus,
  ) {}

  async touch(payload: FactsTouchedPayload): Promise<FactsTouchedSummary> {
    const factUids = distinct(payload.factUids ?? []);
    const entityUids = distinct(payload.entityUids ?? []);

    const rows: StoredFact[] = [];
    for (let i = 0; i < factUids.length; i += READ_CHUNK) {
      rows.push(
        ...(await this.graphService.execQuery(factsByUidQuery, [
          factUids.slice(i, i + READ_CHUNK),
        ])),
      );
    }
    const found = new Set(rows.map((row) => Number(row.fact_uid)));
    const missing = factUids.filter((uid) => !found.has(uid));

    const reconcileUids = distinct([...taxonomyLhUids(rows), ...entityUids]);
    const taxonomy = reconcileUids.length
      ? await this.cacheService.reconcile(reconcileUids)
      : null;

    for (
      let i = 0;
      i < Math.max(rows.length, missing.length);
      i += RESYNC_CHUNK
    ) {
      this.thingChanges.factsResynced(
        rows.slice(i, i + RESYNC_CHUNK),
        missing.slice(i, i + RESYNC_CHUNK),
      );
    }
    for (const uid of entityUids) this.thingChanges.thingChanged(uid);

    this.logger.log(
      `facts:touched: ${rows.length} facts announced, ${missing.length} missing, ${entityUids.length} entities`,
    );
    return {
      facts: rows.length,
      missing,
      entities: entityUids.length,
      taxonomy,
    };
  }
}

function distinct(uids: Uid[]): Uid[] {
  return [...new Set(uids.map(Number))];
}
