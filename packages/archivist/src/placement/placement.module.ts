import { Module } from "@nestjs/common";
import { EmbeddingModule } from "../embedding/embedding.module";
import { GraphModule } from "../graph/graph.module";
import { SearchModule } from "../search/search.module";
import { PlacementClient } from "./placement-client.service";
import { PlacementService } from "./placement.service";

/**
 * search:suggest-supertype (#1427). The placer is NOUS's, reached on the
 * socket EmbeddingModule already holds (one NOUS socket per Archivist).
 */
@Module({
  imports: [GraphModule, SearchModule, EmbeddingModule],
  providers: [PlacementClient, PlacementService],
  exports: [PlacementService],
})
export class PlacementModule {}
