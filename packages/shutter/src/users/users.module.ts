import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { User } from "../entities/user.entity";
import { UsersService } from "./users.service";
import { UsersController } from "./users.controller";
import { UserSettingsModule } from "../user-settings/user-settings.module";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { ApertureSocketClient } from "@relica/websocket-clients";

@Module({
  imports: [TypeOrmModule.forFeature([User]), UserSettingsModule],
  controllers: [UsersController],
  providers: [UsersService, ArchivistSocketClient, ApertureSocketClient],
  exports: [UsersService],
})
export class UsersModule {}
