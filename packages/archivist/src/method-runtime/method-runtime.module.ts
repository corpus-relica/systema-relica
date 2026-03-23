import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module';
import { FactModule } from '../fact/fact.module';
import { MethodRegistry } from './method-registry';
import { MethodRuntimeService } from './method-runtime.service';
import { MethodBootstrapper } from './method-bootstrapper.service';

@Module({
  imports: [CoreModule, FactModule],
  providers: [MethodRegistry, MethodRuntimeService, MethodBootstrapper],
  exports: [MethodRegistry, MethodRuntimeService],
})
export class MethodRuntimeModule {}
