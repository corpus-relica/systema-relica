import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { NOUSSocketClient } from "@relica/websocket-clients";
import { EmbeddingClient } from "./embedding-client.service";

/**
 * Archivist → NOUS for embeddings (#962): Archivist's only call to another
 * service. NOUS_HOST/NOUS_PORT (default localhost:3006) say where NOUS is.
 */
@Module({
  imports: [ConfigModule],
  providers: [NOUSSocketClient, EmbeddingClient],
  exports: [EmbeddingClient],
})
export class EmbeddingModule {}
