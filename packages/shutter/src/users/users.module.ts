import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { User } from "../entities/user.entity";
import { UsersService } from "./users.service";
import { UsersController } from "./users.controller";
import { FirstAdminController } from "./first-admin.controller";
import { AccountProvisioningService } from "./account-provisioning.service";
import { UserSettingsModule } from "../user-settings/user-settings.module";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { ApertureSocketClient } from "@relica/websocket-clients";

@Module({
  imports: [TypeOrmModule.forFeature([User]), UserSettingsModule],
  controllers: [UsersController, FirstAdminController],
  providers: [
    UsersService,
    AccountProvisioningService,
    ArchivistSocketClient,
    ApertureSocketClient,
  ],
  exports: [UsersService],
})
export class UsersModule {}
