import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ArchivistSocketClient } from "@relica/websocket-clients";

/**
 * Prism's one Archivist socket. A module that talks to Archivist imports this
 * module rather than listing the client as its own provider: each provider is
 * a separate client with its own socket, and Prism used to open three (#1383).
 */
@Module({
  imports: [ConfigModule],
  providers: [ArchivistSocketClient],
  exports: [ArchivistSocketClient],
})
export class ServicesModule {}
