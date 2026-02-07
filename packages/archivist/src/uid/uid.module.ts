import { Module } from '@nestjs/common';
import { UIDService } from './uid.service';
import { GraphModule } from '../graph/graph.module';

@Module({
  imports: [GraphModule],
  providers: [UIDService],
  exports: [UIDService],
})
export class UIDModule {}
