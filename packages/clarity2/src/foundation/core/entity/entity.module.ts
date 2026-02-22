import { Module } from "@nestjs/common";
import { EntityBaseService } from "./entity-base.service";
import { ArchivistModule } from "../archivist/archivist.module";

/**
 * Entity Module - Foundation layer
 * Provides base entity operations used by domain modules
 */
@Module({
  imports: [ArchivistModule],
  providers: [EntityBaseService],
  exports: [EntityBaseService],
})
export class EntityModule {}
