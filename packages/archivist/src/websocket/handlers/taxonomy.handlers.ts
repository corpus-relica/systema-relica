import { Injectable } from "@nestjs/common";
import {
  TaxonomyReconcilePayloadSchema,
  TaxonomyReconcileSummary,
  TaxonomyRebuildStatus,
} from "@relica/websocket-contracts";
import { CacheService } from "../../cache/cache.service";
import { TaxonomyRebuildService } from "../../cache/taxonomy-rebuild.service";

/**
 * Taxonomy cache administration (#1047). Routed on ArchivistGateway, like
 * every handler: decorators on handler classes are inert.
 */
@Injectable()
export class TaxonomyHandlers {
  constructor(
    private readonly cacheService: CacheService,
    private readonly rebuild: TaxonomyRebuildService,
  ) {}

  /** For surgical patches: reconcile the entities a patch touched. */
  async handleReconcile(payload: unknown): Promise<TaxonomyReconcileSummary> {
    const parsed = TaxonomyReconcilePayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error("taxonomy:reconcile needs { uids: positive integers[] }");
    }
    return this.cacheService.reconcile(parsed.data.uids);
  }

  handleRebuildStart(): TaxonomyRebuildStatus {
    return this.rebuild.start();
  }

  handleRebuildStatus(): TaxonomyRebuildStatus {
    return this.rebuild.status();
  }
}
