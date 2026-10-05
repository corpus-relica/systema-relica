import { Injectable } from "@nestjs/common";
import {
  EmbeddingBackfillPayloadSchema,
  EmbeddingBackfillStatus,
} from "@relica/websocket-contracts";
import { EmbeddingBackfillService } from "../../embedding/embedding-backfill.service";

/**
 * Entity embeddings backfill (#963). Routed on ArchivistGateway, like every
 * handler: decorators on handler classes are inert.
 */
@Injectable()
export class EmbeddingHandlers {
  constructor(private readonly backfill: EmbeddingBackfillService) {}

  /** Starts a backfill, or reports the one running; the caller polls. */
  handleBackfillStart(payload: unknown): EmbeddingBackfillStatus {
    const parsed = EmbeddingBackfillPayloadSchema.safeParse(payload ?? {});
    if (!parsed.success) {
      throw new Error(
        "embeddings:backfill-start takes { uids?: positive integers[] | collectionUid?: positive integer, force?: boolean }, not both uids and collectionUid",
      );
    }
    const { uids, collectionUid, force } = parsed.data;
    return this.backfill.start({ uids, collectionUid, force });
  }

  handleBackfillStatus(): EmbeddingBackfillStatus {
    return this.backfill.status();
  }
}
