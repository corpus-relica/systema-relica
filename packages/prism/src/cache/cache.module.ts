import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { CacheService } from "./cache.service";
import { ServicesModule } from "../services/services.module";

@Module({
  imports: [ConfigModule, ServicesModule],
  providers: [CacheService],
  exports: [CacheService],
})
export class CacheModule {}
