import { Module } from '@nestjs/common';
import { QueryService } from './query.service';
import { GellishToSQLConverter } from './GellishToSQLConverter';
import { QueryResultProcessor } from './query-result-processor.service';
import { GraphModule } from '../graph/graph.module';
import { CoreModule } from '../core/core.module';

@Module({
  imports: [GraphModule, CoreModule],
  providers: [QueryService, GellishToSQLConverter, QueryResultProcessor],
  exports: [QueryService, GellishToSQLConverter, QueryResultProcessor],
})
export class QueryModule {}
