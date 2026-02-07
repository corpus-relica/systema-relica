import { Module, forwardRef } from '@nestjs/common';
import { SetupService } from './setup.service';
import { BatchModule } from '../batch/batch.module';
import { CacheModule } from '../cache/cache.module';
import { ApertureSocketClient } from '@relica/websocket-clients';

@Module({
  imports: [
    forwardRef(() => BatchModule),
    forwardRef(() => CacheModule),
  ],
  providers: [SetupService, ApertureSocketClient],
  exports: [SetupService],
})
export class SetupModule {}