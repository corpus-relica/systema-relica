import { Module } from "@nestjs/common";
import { IndividualBaseService } from "./individual-base.service";
import { ArchivistModule } from "../archivist/archivist.module";

/**
 * Foundation module for individual knowledge order
 * Provides base services and utilities for managing individual instances
 */
@Module({
  imports: [ArchivistModule],
  providers: [IndividualBaseService],
  exports: [IndividualBaseService],
})
export class IndividualModule {}
