import { Module } from "@nestjs/common";
import { GraphModule } from "../graph/graph.module";
import { CoreModule } from "../core/core.module";
import { FactModule } from "../fact/fact.module";
import { EmbeddingModule } from "./embedding.module";
import { EmbeddingBackfillService } from "./embedding-backfill.service";
import { EmbeddingRefreshService } from "./embedding-refresh.service";

/**
 * The embeddings backfill (#963) and the write-path refresh (#964). Kept
 * apart from EmbeddingModule, which only talks to NOUS (the embed probe
 * boots it alone, with no database).
 */
@Module({
  imports: [EmbeddingModule, GraphModule, CoreModule, FactModule],
  providers: [EmbeddingBackfillService, EmbeddingRefreshService],
  exports: [EmbeddingBackfillService],
})
export class EmbeddingBackfillModule {}
