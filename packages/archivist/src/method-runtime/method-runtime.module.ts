import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module';
import { FactModule } from '../fact/fact.module';
import { GraphModule } from '../graph/graph.module';
import { PullModule } from '../pull/pull.module';
import { QueryModule } from '../query/query.module';
import { MethodRegistry } from './method-registry';
import { MethodRuntimeService } from './method-runtime.service';
import { MethodInterpreterService } from './dsl';
import { MethodBootstrapper } from './method-bootstrapper.service';
import { MethodResolutionService } from './resolution';
import { TypeDetectorService } from './resolution';

@Module({
  imports: [CoreModule, FactModule, GraphModule, PullModule, QueryModule],
  providers: [
    MethodRegistry,
    MethodRuntimeService,
    MethodInterpreterService,
    MethodBootstrapper,
    MethodResolutionService,
    TypeDetectorService,
  ],
  exports: [MethodRegistry, MethodRuntimeService],
})
export class MethodRuntimeModule {}
