import { Module } from '@nestjs/common';
import { CoreModule } from '../../../foundation/core/core.module';
import { OccurrenceReader } from './occurrence.reader';
import { OccurrenceWriter } from './occurrence.writer';
import { OccurrenceValidator } from '../shared/occurrence.validator';
import { NameReader } from '../../../orchestration/definition/readers/name.reader';

@Module({
  imports: [
    CoreModule,
  ],
  providers: [
    OccurrenceReader,
    OccurrenceWriter,
    OccurrenceValidator,
    NameReader, // Provide NameReader directly to avoid circular dependency
  ],
  exports: [
    OccurrenceReader,
    OccurrenceWriter,
    OccurrenceValidator,
  ],
})
export class OccurrenceDefinitionModule {}