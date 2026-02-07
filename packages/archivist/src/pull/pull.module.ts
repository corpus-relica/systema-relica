import { Module, forwardRef } from '@nestjs/common';

import { GraphModule } from '../graph/graph.module';
import { UIDModule } from '../uid/uid.module';
import { FactModule } from '../fact/fact.module';
import { CoreModule } from '../core/core.module';

import { PullService } from './pull.service';
import { PushService } from './push.service';

@Module({
  imports: [
    GraphModule,
    UIDModule,
    CoreModule,
    forwardRef(() => FactModule), // Use forwardRef to avoid potential circular dependency
  ],
  providers: [PullService, PushService],
  exports: [PullService, PushService],
})
export class PullModule {}
