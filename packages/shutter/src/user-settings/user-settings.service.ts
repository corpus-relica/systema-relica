import { BadRequestException, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { UserSettings } from "../entities/user-settings.entity";

export interface UserSettingsData {
  default_collection_id?: number | null;
  active_environment_id?: string;
  person_uid?: number | null;
}

@Injectable()
export class UserSettingsService {
  constructor(
    @InjectRepository(UserSettings)
    private userSettingsRepository: Repository<UserSettings>,
  ) {}

  async getUserSettings(userId: number): Promise<UserSettings | null> {
    return this.userSettingsRepository.findOne({
      where: { user_id: userId },
    });
  }

  async updateUserSettings(
    userId: number,
    settings: UserSettingsData,
  ): Promise<UserSettings> {
    // Try to find existing settings
    let userSettings = await this.userSettingsRepository.findOne({
      where: { user_id: userId },
    });

    if (userSettings) {
      // Update existing settings
      Object.assign(userSettings, settings);
      return this.userSettingsRepository.save(userSettings);
    } else {
      if (!settings.active_environment_id) {
        throw new BadRequestException(
          "active_environment_id is required to initialize user settings",
        );
      }

      // Create new settings
      userSettings = this.userSettingsRepository.create({
        user_id: userId,
        ...settings,
      });
      return this.userSettingsRepository.save(userSettings);
    }
  }

  async getDefaultCollectionId(userId: number): Promise<number | null> {
    const settings = await this.getUserSettings(userId);
    return settings?.default_collection_id || null;
  }

  async setDefaultCollectionId(
    userId: number,
    collectionId: number | null,
  ): Promise<void> {
    await this.updateUserSettings(userId, {
      default_collection_id: collectionId,
    });
  }

  async getPersonUid(userId: number): Promise<number | null> {
    const settings = await this.getUserSettings(userId);
    return settings?.person_uid ?? null;
  }

  async setPersonUid(userId: number, personUid: number | null): Promise<void> {
    await this.updateUserSettings(userId, {
      person_uid: personUid,
    });
  }

  async getActiveEnvironmentId(userId: number): Promise<string | null> {
    const settings = await this.getUserSettings(userId);
    return settings?.active_environment_id || null;
  }

  async setActiveEnvironmentId(
    userId: number,
    environmentId: string,
  ): Promise<void> {
    await this.updateUserSettings(userId, {
      active_environment_id: environmentId,
    });
  }
}
