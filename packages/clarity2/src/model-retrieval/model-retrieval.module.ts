import { Module } from '@nestjs/common';
import { ModelRetrievalService } from './model-retrieval.service';
import { FoundationModule } from '../foundation/foundation.module';
import { DomainsModule } from '../domains/domains.module';

@Module({
  imports: [
    FoundationModule,
    DomainsModule,
  ],
  providers: [
    ModelRetrievalService,
  ],
  exports: [
    ModelRetrievalService,
  ],
})
export class ModelRetrievalModule {}