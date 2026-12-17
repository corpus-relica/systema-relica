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
import type { Uid } from "@relica/types";
import { UsersService } from "./users.service";
import { UserSettingsService } from "../user-settings/user-settings.service";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { AdminGuard } from "../auth/admin.guard";
import { AccountProvisioningService } from "./account-provisioning.service";
import { CreateUserDto } from "./create-user.dto";
import { accountTeardownScope } from "./account-scopes";
import { DELETE_DENIED_MESSAGE } from "@relica/websocket-contracts";

/**
 * Archivist refuses a collection teardown that would leave facts elsewhere
 * pointing at things that no longer exist, or cut a thing off from
 * "anything" (#1073). Teardown sees only the collection it deletes, so what
 * depends on it is hidden and the refusal arrives as the opaque denial; a
 * named one is matched too.
 */
const isTeardownRefusal = (message: string) =>
  message === DELETE_DENIED_MESSAGE || /off from "anything"/.test(message);

@ApiTags("Users")
@Controller("api/users")
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly userSettingsService: UserSettingsService,
    private readonly archivistClient: ArchivistSocketClient,
    private readonly accountProvisioning: AccountProvisioningService,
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
    return this.accountProvisioning.createAccount(createUserDto);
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
    const owned = settings?.owned_collection_ids ?? [];
    const toDelete: Uid[] = [
      ...owned.filter((uid) => uid !== defaultCollectionId),
      ...(defaultCollectionId != null ? [defaultCollectionId] : []),
    ];

    if (toDelete.length > 0 && !this.archivistClient.isConnected()) {
      throw new ServiceUnavailableException(
        "Archivist is unavailable; cannot safely delete user with personal collection",
      );
    }

    const deleted: Uid[] = [];
    for (const collectionUid of toDelete) {
      try {
        await this.archivistClient.deleteCollection(
          collectionUid,
          accountTeardownScope(collectionUid),
        );
        deleted.push(collectionUid);
      } catch (error) {
        // Idempotent behavior: if the collection is already gone, allow user
        // deletion. The client rejects on any failure response, so "not
        // found" arrives here as an error.
        const alreadyGone =
          error instanceof Error &&
          error.message.toLowerCase().includes("not found");
        if (
          !alreadyGone &&
          error instanceof Error &&
          isTeardownRefusal(error.message)
        ) {
          this.logger.warn(
            `Collection ${collectionUid} of user ${userId} can't be deleted: ${error.message}`,
          );
          throw new ConflictException(
            `The user's collection ${collectionUid} can't be deleted, so the ` +
              `user was not deleted: facts or kinds in other collections ` +
              `depend on it. Move or delete them first.` +
              (deleted.length
                ? ` Already deleted: collection ${deleted.join(", ")}.`
                : ""),
          );
        }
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
