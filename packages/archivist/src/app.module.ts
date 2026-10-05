import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AppService } from "./app.service";

import { RedisModule } from "@nestjs-modules/ioredis";
import { TypeOrmModule } from "@nestjs/typeorm";

// Import all domain modules
// BasisModule temporarily disabled - requires Neo4j migration to PostgreSQL
// TODO: Issue needed to migrate basis/ module Cypher queries to SQL
// import { BasisModule } from './basis/basis.module';
import { WebSocketModule } from "./websocket/websocket.module";
import { UIDModule } from "./uid/uid.module";
import { GraphModule } from "./graph/graph.module";
import { FactModule } from "./fact/fact.module";
import { SearchModule } from "./search/search.module";
import { QueryModule } from "./query/query.module";
import { KindModule } from "./kind/kind.module";
import { CoreModule } from "./core/core.module";
import { PullModule } from "./pull/pull.module";
import { MethodRuntimeModule } from "./method-runtime/method-runtime.module";
import { EmbeddingModule } from "./embedding/embedding.module";

@Module({
  imports: [
    // Global configuration
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", "../../.env.local"],
    }),

    // Database connections
    RedisModule.forRoot({
      type: "single",
      url: process.env.REDIS_URL || "redis://localhost:6379",
      options: {
        password: process.env.REDIS_PASSWORD || "redis",
      },
    }),
    TypeOrmModule.forRoot({
      type: "postgres",
      host: process.env.POSTGRES_HOST || "localhost",
      port: parseInt(process.env.POSTGRES_PORT, 10) || 5432,
      username: process.env.POSTGRES_USER || "postgres",
      password: process.env.POSTGRES_PASSWORD || "password",
      database: process.env.POSTGRES_DB || "postgres",
      entities: [__dirname + "/**/*.entity{.ts,.js}"],
      synchronize: true,
    }),

    // Domain modules - services provided by modules, no duplicates
    // BasisModule, // Disabled - requires PostgreSQL migration
    UIDModule,
    GraphModule,
    FactModule,
    SearchModule,
    QueryModule,
    KindModule,
    CoreModule,
    PullModule,
    MethodRuntimeModule,
    EmbeddingModule,

    // WebSocket module imports all domain modules
    WebSocketModule,
  ],
  controllers: [], // No REST controllers - WebSocket only
  providers: [
    AppService, // Only app service, all others come from modules
  ],
})
export class AppModule {}
