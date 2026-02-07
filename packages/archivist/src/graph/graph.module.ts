// src/graph/graph.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { GraphServicePg } from './graph.service.pg';

@Module({
  imports: [ConfigModule],
  providers: [GraphServicePg],
  exports: [GraphServicePg],
})
export class GraphModule {}
