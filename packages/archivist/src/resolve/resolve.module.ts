import { Module } from "@nestjs/common";
import { CoreModule } from "../core/core.module";
import { EmbeddingModule } from "../embedding/embedding.module";
import { FactModule } from "../fact/fact.module";
import { SearchModule } from "../search/search.module";
import { JudgeClient } from "./judge-client.service";
import { ResolveService } from "./resolve.service";

/**
 * search:resolve (#1309). The judge is NOUS's, reached on the socket
 * EmbeddingModule already holds (one NOUS socket per Archivist).
 */
@Module({
  imports: [CoreModule, FactModule, SearchModule, EmbeddingModule],
  providers: [JudgeClient, ResolveService],
  exports: [ResolveService],
})
export class ResolveModule {}
