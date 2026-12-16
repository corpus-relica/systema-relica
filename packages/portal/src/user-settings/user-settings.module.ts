import { Module } from "@nestjs/common";
import { SharedModule } from "../shared/shared.module";
import { UserSettingsController } from "./user-settings.controller";

@Module({
  imports: [SharedModule],
  controllers: [UserSettingsController],
})
export class UserSettingsModule {}
