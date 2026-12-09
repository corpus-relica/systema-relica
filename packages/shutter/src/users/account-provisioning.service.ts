import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  ArchivistSocketClient,
  ApertureSocketClient,
} from "@relica/websocket-clients";
import type { Uid } from "@relica/types";
import { UsersService } from "./users.service";
import { UserSettingsService } from "../user-settings/user-settings.service";
import { CreateUserDto } from "./create-user.dto";
import {
  accountProvisioningScope,
  accountTeardownScope,
} from "./account-scopes";

/** 990010 person: the kind of every account's person (#1019). */
const PERSON_KIND: Uid = "990010";

/**
 * Makes an account: the user, its personal collection, its person (#1019),
 * its default environment, and settings recording that it owns the
 * collection (#1288). The one place accounts are made: the admin's
 * `POST /api/users` and setup's first admin (#1382) both call it.
 *
 * The collection and the person are facts whose kinds come from the library
 * ("personal collection of facts", person 990010), so it works only once the
 * library is loaded.
 */
@Injectable()
export class AccountProvisioningService {
  private readonly logger = new Logger(AccountProvisioningService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly userSettingsService: UserSettingsService,
    private readonly archivistClient: ArchivistSocketClient,
    private readonly apertureClient: ApertureSocketClient,
  ) {}

  async createAccount(createUserDto: CreateUserDto) {
    const existingByUsername = await this.usersService.findByUsername(
      createUserDto.username,
    );
    if (existingByUsername) {
      throw new ConflictException("Username already exists");
    }

    const existingByEmail = await this.usersService.findByEmail(
      createUserDto.email,
    );
    if (existingByEmail) {
      throw new ConflictException("Email already exists");
    }

    // Step 1: Create user
    const user = await this.usersService.create(createUserDto);

    // Step 2: Create personal fact collection via Archivist (required)
    let defaultCollectionId: Uid | null = null;
    let activeEnvironmentId: string | null = null;
    try {
      if (!this.archivistClient.isConnected()) {
        throw new ServiceUnavailableException(
          "Archivist is unavailable; cannot provision personal collection",
        );
      }

      const collResult = await this.archivistClient.createPersonalCollection({
        name: `${createUserDto.username}'s Facts`,
        description: `Personal fact collection for ${createUserDto.username}`,
      });
      defaultCollectionId = collResult?.uid ?? null;

      if (defaultCollectionId == null) {
        throw new Error("Archivist did not return a collection UID");
      }

      this.logger.log(
        `Created personal collection for ${createUserDto.username} (UID: ${defaultCollectionId})`,
      );

      // Step 2.5: Mint the user's person individual (#1019) — the graph
      // entity for the HUMAN behind this account (classified at person
      // 990010; gender unknown at signup). Written into the fresh personal
      // collection so the existing delete_facts rollback below covers it
      // with no extra cleanup code.
      const displayName =
        `${createUserDto.first_name ?? ""} ${createUserDto.last_name ?? ""}`.trim() ||
        createUserDto.username;
      const mintResult = await this.archivistClient.createIndividual(
        PERSON_KIND,
        "person",
        displayName,
        `person; holder of platform account ${createUserDto.username}`,
        defaultCollectionId,
        accountProvisioningScope(defaultCollectionId),
      );
      const personUid: Uid | null =
        mintResult?.lh_object_uid ?? mintResult?.fact?.lh_object_uid ?? null;
      if (personUid == null) {
        throw new Error(
          "Archivist did not return a person UID for the signup mint",
        );
      }

      this.logger.log(
        `Minted person individual ${personUid} for ${createUserDto.username}`,
      );

      // Step 3: Provision default environment via Aperture (required)
      if (!this.apertureClient.isConnected()) {
        throw new ServiceUnavailableException(
          "Aperture is unavailable; cannot provision default environment",
        );
      }

      const environment = await this.apertureClient.getEnvironment(
        user.id.toString(),
      );
      activeEnvironmentId = environment?.id ?? null;
      if (!activeEnvironmentId) {
        throw new Error("Aperture did not return a default environment ID");
      }

      this.logger.log(
        `Provisioned default environment ${activeEnvironmentId} for ${createUserDto.username}`,
      );

      // Step 4: Create user settings with required scope defaults
      await this.userSettingsService.updateUserSettings(user.id, {
        default_collection_id: defaultCollectionId,
        active_environment_id: activeEnvironmentId,
        person_uid: personUid,
        // Every account owns its default collection (#1288).
        owned_collection_ids: [defaultCollectionId],
      });

      const { password_hash, ...result } = user;
      return {
        ...result,
        default_collection_id: defaultCollectionId,
        active_environment_id: activeEnvironmentId,
        person_uid: personUid,
      };
    } catch (error) {
      this.logger.error(
        `Failed to fully provision user ${createUserDto.username}; rolling back user creation`,
        error,
      );

      // Best-effort cleanup of created collection if user provisioning failed mid-way.
      if (defaultCollectionId != null && this.archivistClient.isConnected()) {
        try {
          await this.archivistClient.deleteCollection(
            defaultCollectionId,
            accountTeardownScope(defaultCollectionId),
          );
        } catch (cleanupError) {
          this.logger.warn(
            `Failed to cleanup collection ${defaultCollectionId} after provisioning failure`,
            cleanupError,
          );
        }
      }

      await this.usersService.delete(user.id);

      if (error instanceof ServiceUnavailableException) {
        throw error;
      }

      throw new InternalServerErrorException(
        "Failed to provision personal collection and user settings",
      );
    }
  }
}
