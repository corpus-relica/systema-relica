import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Request,
  UseGuards,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { IsString, IsEmail, IsOptional, IsBoolean } from "class-validator";
import { UsersService } from "./users.service";
import { UserSettingsService } from "../user-settings/user-settings.service";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { ApertureSocketClient } from "@relica/websocket-clients";
import { AdminGuard } from "../auth/admin.guard";
import type { DeleteScope } from "@relica/websocket-contracts";

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsString()
  username: string;

  @IsString()
  password: string;

  @IsString()
  first_name: string;

  @IsString()
  last_name: string;

  @IsOptional()
  @IsBoolean()
  is_admin?: boolean;
}

/**
 * Account teardown describes itself to Archivist as an admin that sees only
 * the collection being removed, with no default of its own: the account's
 * default collection is exactly what goes away (#1061), and since #1288 each
 * collection the account owns, one at a time. Archivist applies its
 * collection-delete rules to this like any other caller.
 */
function accountTeardownScope(collectionUid: number): DeleteScope {
  return {
    visibleCollections: [collectionUid],
    writableCollections: [],
    isAdmin: true,
  };
}

/**
 * The signup person mint describes itself to Archivist as the new account
 * writing into its own fresh collection (#1102): the one collection it can
 * see and write, no admin authority. Archivist applies its create rules to
 * this like any other caller.
 */
function accountProvisioningScope(collectionUid: number): DeleteScope {
  return {
    visibleCollections: [collectionUid],
    writableCollections: [collectionUid],
    isAdmin: false,
  };
}

@ApiTags("Users")
@Controller("api/users")
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly userSettingsService: UserSettingsService,
    private readonly archivistClient: ArchivistSocketClient,
    private readonly apertureClient: ApertureSocketClient,
  ) {}

  @UseGuards(AdminGuard)
  @Get()
  @ApiOperation({ summary: "List all users (admin only)" })
  @ApiBearerAuth()
  async findAll() {
    return this.usersService.findAll();
  }

  @UseGuards(AdminGuard)
  @Post()
  @ApiOperation({ summary: "Create a new user (admin only)" })
  @ApiBearerAuth()
  async create(@Body() createUserDto: CreateUserDto) {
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
    let defaultCollectionId: number | null = null;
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
        990010,
        "person",
        displayName,
        `person; holder of platform account ${createUserDto.username}`,
        defaultCollectionId,
        accountProvisioningScope(defaultCollectionId),
      );
      const personUid: number | null =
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
            true,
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

  @UseGuards(AdminGuard)
  @Delete(":id")
  @ApiOperation({ summary: "Delete a user (admin only)" })
  @ApiBearerAuth()
  async delete(@Request() req, @Param("id") id: string) {
    const userId = Number(id);

    if (userId === req.user.userId) {
      throw new ForbiddenException("Cannot delete your own account");
    }

    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException("User not found");
    }

    const settings = await this.userSettingsService.getUserSettings(userId);
    const defaultCollectionId = settings?.default_collection_id ?? null;
    // Every collection the account owns goes with it (#1288), the default
    // last, so a failure part-way leaves the account and its default.
    const owned = (settings?.owned_collection_ids ?? []).map(Number);
    const toDelete = [
      ...owned.filter((uid) => uid !== Number(defaultCollectionId)),
      ...(defaultCollectionId != null ? [Number(defaultCollectionId)] : []),
    ];

    if (toDelete.length > 0 && !this.archivistClient.isConnected()) {
      throw new ServiceUnavailableException(
        "Archivist is unavailable; cannot safely delete user with personal collection",
      );
    }

    for (const collectionUid of toDelete) {
      try {
        await this.archivistClient.deleteCollection(
          collectionUid,
          accountTeardownScope(collectionUid),
          true,
        );
      } catch (error) {
        // Idempotent behavior: if the collection is already gone, allow user
        // deletion. The client rejects on any failure response, so "not
        // found" arrives here as an error.
        const alreadyGone =
          error instanceof Error &&
          error.message.toLowerCase().includes("not found");
        if (!alreadyGone) {
          this.logger.error(
            `Failed deleting collection ${collectionUid} for user ${userId}`,
            error,
          );
          throw new InternalServerErrorException(
            "Failed to delete the user's collections; user was not deleted",
          );
        }
        this.logger.warn(
          `Collection ${collectionUid} not found during user deletion; continuing`,
        );
      }
    }

    await this.usersService.delete(userId);
    return {
      message: "User deleted",
      deleted_collection_id: defaultCollectionId,
      deleted_collection_ids: toDelete,
    };
  }
}
