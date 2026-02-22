import { Controller, Get, Put, Body, UseGuards, Request } from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { UserSettingsService, UserSettingsData } from "./user-settings.service";

export interface UpdateUserSettingsDto {
  default_collection_id?: number;
}

@Controller("api/user-settings")
@UseGuards(AuthGuard)
export class UserSettingsController {
  constructor(private userSettingsService: UserSettingsService) {}

  @Get()
  async getUserSettings(@Request() req) {
    const userId = req.user.userId;
    const settings = await this.userSettingsService.getUserSettings(userId);

    return {
      default_collection_id: settings?.default_collection_id || null,
    };
  }

  @Put()
  async updateUserSettings(
    @Request() req,
    @Body() updateDto: UpdateUserSettingsDto,
  ) {
    const userId = req.user.userId;

    const settings: UserSettingsData = {};
    if (updateDto.default_collection_id !== undefined) {
      settings.default_collection_id = updateDto.default_collection_id;
    }

    await this.userSettingsService.updateUserSettings(userId, settings);

    return {
      message: "Settings updated successfully",
      settings: {
        default_collection_id: settings.default_collection_id,
      },
    };
  }
}
