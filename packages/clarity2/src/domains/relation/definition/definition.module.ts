import { Module } from '@nestjs/common';
import { CoreModule } from '../../../foundation/core/core.module';
import { RelationReader } from './relation.reader';
import { RelationWriter } from './relation.writer';
import { RelationValidator } from '../shared/relation.validator';
import { NameReader } from '../../../orchestration/definition/readers/name.reader';

@Module({
  imports: [
    CoreModule,
  ],
  providers: [
    RelationReader,
    RelationWriter,
    RelationValidator,
    NameReader, // Provide NameReader directly to avoid circular dependency
  ],
  exports: [
    RelationReader,
    RelationWriter,
    RelationValidator,
  ],
})
export class RelationDefinitionModule {}