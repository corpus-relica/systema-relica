import { Module } from '@nestjs/common';
import { CoreModule } from '../../../foundation/core/core.module';
import { RoleReader } from './role.reader';
import { RoleWriter } from './role.writer';
import { RoleValidator } from '../shared/role.validator';
import { NameReader } from '../../../orchestration/definition/readers/name.reader';

@Module({
  imports: [CoreModule],
  providers: [
    RoleReader,
    RoleWriter,
    RoleValidator,
    NameReader, // Provide NameReader directly to avoid circular dependency
  ],
  exports: [
    RoleReader,
    RoleWriter,
    RoleValidator,
  ],
})
export class RoleDefinitionModule {}