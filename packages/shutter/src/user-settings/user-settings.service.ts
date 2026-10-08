import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { UserSettings } from "../entities/user-settings.entity";

export interface UserSettingsData {
  default_collection_id?: number | null;
  active_environment_id?: string;
  person_uid?: number | null;
  owned_collection_ids?: number[];
}

@Injectable()
export class UserSettingsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(UserSettingsService.name);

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

  // ---------- Owned collections (#1288) ----------

  /**
   * Every account owns its default collection. Accounts made before #1288
   * have no record of it, so record it at boot. Idempotent.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const result = await this.userSettingsRepository.query(
        `UPDATE user_settings
            SET owned_collection_ids = array_append(owned_collection_ids, default_collection_id)
          WHERE default_collection_id IS NOT NULL
            AND NOT (default_collection_id = ANY(owned_collection_ids))`,
      );
      const changed = Array.isArray(result) ? result[1] : 0;
      if (changed) {
        this.logger.log(`Recorded ${changed} default collection(s) as owned`);
      }
    } catch (error) {
      this.logger.error("Failed to record default collections as owned", error);
    }
  }

  async getOwnedCollectionIds(userId: number): Promise<number[]> {
    const settings = await this.getUserSettings(userId);
    return ownedOf(settings);
  }

  async ownsCollection(
    userId: number,
    collectionUid: number,
  ): Promise<boolean> {
    return (await this.getOwnedCollectionIds(userId)).includes(collectionUid);
  }

  /**
   * Record that `userId` owns `collectionUid`. A collection has one owner:
   * a collection someone else owns is refused.
   */
  async addOwnedCollection(
    userId: number,
    collectionUid: number,
  ): Promise<number[]> {
    const others: { user_id: number }[] =
      await this.userSettingsRepository.query(
        `SELECT user_id FROM user_settings
          WHERE $1 = ANY(owned_collection_ids) AND user_id <> $2`,
        [collectionUid, userId],
      );
    if (others.length > 0) {
      throw new ConflictException("That collection already has an owner");
    }
    const settings = await this.getUserSettings(userId);
    if (!settings) {
      throw new BadRequestException("The user has no settings");
    }
    const owned = ownedOf(settings);
    if (!owned.includes(collectionUid)) {
      settings.owned_collection_ids = [...owned, collectionUid];
      await this.userSettingsRepository.save(settings);
    }
    return ownedOf(settings);
  }

  /** Forget that `userId` owns `collectionUid` (after it was deleted). */
  async removeOwnedCollection(
    userId: number,
    collectionUid: number,
  ): Promise<number[]> {
    const settings = await this.getUserSettings(userId);
    if (!settings) return [];
    const owned = ownedOf(settings);
    if (owned.includes(collectionUid)) {
      settings.owned_collection_ids = owned.filter(
        (uid) => uid !== collectionUid,
      );
      await this.userSettingsRepository.save(settings);
    }
    return ownedOf(settings);
  }
}

function ownedOf(settings: UserSettings | null): number[] {
  return (settings?.owned_collection_ids ?? []).map(Number);
}
