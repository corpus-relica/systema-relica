import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { UserSettings } from "../entities/user-settings.entity";
import { UserSettingsService } from "./user-settings.service";
import { UserSettingsController } from "./user-settings.controller";
import { CollectionOwnersController } from "./collection-owners.controller";
import { TokensModule } from "../tokens/tokens.module";

@Module({
  imports: [
    TypeOrmModule.forFeature([UserSettings]),
    TokensModule, // Required for AuthGuard dependency injection
  ],
  providers: [UserSettingsService],
  controllers: [UserSettingsController, CollectionOwnersController],
  exports: [UserSettingsService],
})
export class UserSettingsModule {}
