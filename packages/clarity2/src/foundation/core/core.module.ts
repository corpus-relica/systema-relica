import { Module } from '@nestjs/common';
import { ArchivistModule } from './archivist/archivist.module';
import { EntityModule } from './entity/entity.module';
import { IndividualModule } from './individual/individual.module';

/**
 * Core Module - Provides foundational services
 * Including ArchivistService, EntityBaseService, and IndividualBaseService
 */
@Module({
  imports: [
    ArchivistModule,
    EntityModule,
    IndividualModule,
  ],
  exports: [
    ArchivistModule,
    EntityModule,
    IndividualModule,
  ],
})
export class CoreModule {}