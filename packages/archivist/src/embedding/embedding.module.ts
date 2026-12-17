import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { NOUSSocketClient } from "@relica/websocket-clients";
import { EmbeddingClient } from "./embedding-client.service";

/**
 * Archivist → NOUS for embeddings (#962) and, through the same socket,
 * resolve's judge (#1309, ResolveModule) and the placer (#1427,
 * PlacementModule): Archivist's only calls to another service. NOUS_HOST/NOUS_PORT (default localhost:3006) say where NOUS is.
 */
@Module({
  imports: [ConfigModule],
  providers: [NOUSSocketClient, EmbeddingClient],
  exports: [EmbeddingClient, NOUSSocketClient],
})
export class EmbeddingModule {}
