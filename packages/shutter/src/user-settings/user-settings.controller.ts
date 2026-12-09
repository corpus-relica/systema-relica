import {
  Controller,
  Get,
  Put,
  Body,
  UseGuards,
  Request,
  BadRequestException,
  ForbiddenException,
} from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import type { Uid } from "@relica/types";
import { UserSettingsService, UserSettingsData } from "./user-settings.service";
import { parseCollectionUid } from "./collection-uid";

export interface UpdateUserSettingsDto {
  /** A collection's UID as text (#29), or null for none */
  default_collection_id?: Uid | null;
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
        owned_collection_ids: [],
      };
    }

    const settings = await this.userSettingsService.getUserSettings(userId);

    return {
      default_collection_id: settings?.default_collection_id || null,
      active_environment_id: settings?.active_environment_id || null,
      // Deliberately NOT accepted on PUT: person_uid stays non-client-settable.
      person_uid: settings?.person_uid ?? null,
      // Deliberately NOT accepted on PUT either: only Portal's internal calls
      // change ownership (#1288).
      owned_collection_ids: [...(settings?.owned_collection_ids ?? [])],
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
      // Your default is visible and writable to you, so it can only be a
      // collection you own (#1288); before, any collection could be named.
      const wanted =
        updateDto.default_collection_id == null
          ? null
          : parseCollectionUid(
              updateDto.default_collection_id,
              "default_collection_id",
            );
      if (
        wanted != null &&
        !(await this.userSettingsService.ownsCollection(userId, wanted))
      ) {
        throw new ForbiddenException(
          "Only a collection you own can be your default",
        );
      }
      settings.default_collection_id = wanted;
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
