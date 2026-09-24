import { Module } from '@nestjs/common';
import { KindsService } from '../kinds/kinds.service';
import { GraphModule } from '../graph/graph.module';
import { UIDModule } from '../uid/uid.module';
import { CoreModule } from '../core/core.module';

@Module({
  imports: [GraphModule, UIDModule, CoreModule],
  providers: [KindsService],
  exports: [KindsService],
})
export class KindModule {}
