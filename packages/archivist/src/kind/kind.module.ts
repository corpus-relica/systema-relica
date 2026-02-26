import { Module } from '@nestjs/common';
import { KindService } from './kind.service';
import { KindsService } from '../kinds/kinds.service';
import { GraphModule } from '../graph/graph.module';
import { UIDModule } from '../uid/uid.module';
import { CoreModule } from '../core/core.module';

@Module({
  imports: [GraphModule, UIDModule, CoreModule],
  providers: [KindService, KindsService],
  exports: [KindService, KindsService],
})
export class KindModule {}
