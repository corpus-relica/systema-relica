import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { SearchService } from "./search.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import { CoreModule } from "../core/core.module";
import { EmbeddingModule } from "../embedding/embedding.module";
import { QueryEmbedder } from "./query-embedder.service";

@Module({
  imports: [ConfigModule, CoreModule, EmbeddingModule],
  providers: [GraphServicePg, SearchService, QueryEmbedder],
  exports: [SearchService],
})
export class SearchModule {}
