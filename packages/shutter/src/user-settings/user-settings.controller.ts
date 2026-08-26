import {
  Controller,
  Get,
  Put,
  Body,
  UseGuards,
  Request,
  BadRequestException,
} from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { UserSettingsService, UserSettingsData } from "./user-settings.service";

export interface UpdateUserSettingsDto {
  default_collection_id?: number;
  active_environment_id?: string;
}

@Controller("api/user-settings")
@UseGuards(AuthGuard)
export class UserSettingsController {
  constructor(private userSettingsService: UserSettingsService) {}

  private getNumericUserId(req: any): number | null {
    const rawUserId = req?.user?.userId ?? req?.user?.sub;
    const userId = Number(rawUserId);
    return Number.isInteger(userId) ? userId : null;
  }

  @Get()
  async getUserSettings(@Request() req) {
    const userId = this.getNumericUserId(req);
    if (userId === null) {
      return {
        default_collection_id: null,
        active_environment_id: null,
        person_uid: null,
      };
    }

    const settings = await this.userSettingsService.getUserSettings(userId);

    return {
      default_collection_id: settings?.default_collection_id || null,
      active_environment_id: settings?.active_environment_id || null,
      // Deliberately NOT accepted on PUT: person_uid stays non-client-settable.
      person_uid: settings?.person_uid ?? null,
    };
  }

  @Put()
  async updateUserSettings(
    @Request() req,
    @Body() updateDto: UpdateUserSettingsDto,
  ) {
    const userId = this.getNumericUserId(req);
    if (userId === null) {
      throw new BadRequestException(
        "Guest sessions cannot update user settings",
      );
    }

    const settings: UserSettingsData = {};
    if (updateDto.default_collection_id !== undefined) {
      settings.default_collection_id = updateDto.default_collection_id;
    }
    if (updateDto.active_environment_id !== undefined) {
      settings.active_environment_id = updateDto.active_environment_id;
    }

    const updatedSettings = await this.userSettingsService.updateUserSettings(
      userId,
      settings,
    );

    return {
      message: "Settings updated successfully",
      settings: {
        default_collection_id: updatedSettings.default_collection_id ?? null,
        active_environment_id: updatedSettings.active_environment_id,
      },
    };
  }
}
