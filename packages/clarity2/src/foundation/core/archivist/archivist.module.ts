import { Module } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { ArchivistService } from "./archivist.service";

/**
 * Archivist Module - Provides centralized ArchivistService
 * Single source of truth for Archivist WebSocket client
 */
@Module({
  providers: [
    ArchivistSocketClient,
    {
      provide: "ARCHIVIST_CLIENT",
      useExisting: ArchivistSocketClient,
    },
    ArchivistService,
  ],
  exports: [ArchivistService, "ARCHIVIST_CLIENT"],
})
export class ArchivistModule {}
