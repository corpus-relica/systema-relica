import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SearchService } from './search.service';
import { GraphServicePg } from '../graph/graph.service.pg';
import { CoreModule } from '../core/core.module';

@Module({
  imports: [ConfigModule, CoreModule],
  providers: [
    GraphServicePg,
    SearchService,
  ],
  exports: [
    SearchService,
  ],
})
export class SearchModule {}