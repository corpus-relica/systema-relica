import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import type { Uid } from "@relica/types";
import { Public } from "../auth/auth.decorator";
import { InternalServiceGuard } from "../auth/internal-service.guard";
import { UserSettingsService } from "./user-settings.service";
import { parseCollectionUid } from "./collection-uid";

interface OwnershipDto {
  user_id: number;
  /** A collection's UID, as text (#29): "1000003753", never a number */
  collection_uid: Uid;
}

/**
 * Who owns which collection (#1288). Internal only: Portal records the owner
 * after Archivist creates a collection, and forgets it after a delete. A user
 * never calls this; the user-settings PUT never takes ownership either.
 * Public to the JWT guard, as mint-scoped-token is: the loopback guard is
 * what keeps it internal.
 */
@Public()
@Controller("api/internal/collection-owners")
@UseGuards(InternalServiceGuard)
export class CollectionOwnersController {
  constructor(private readonly userSettingsService: UserSettingsService) {}

  @Get(":userId")
  async owned(@Param("userId") userId: string) {
    const id = parseId(userId, "userId");
    return {
      user_id: id,
      owned_collection_ids:
        await this.userSettingsService.getOwnedCollectionIds(id),
    };
  }

  @Post()
  async add(@Body() body: OwnershipDto) {
    const userId = parseId(body?.user_id, "user_id");
    const collectionUid = parseCollectionUid(
      body?.collection_uid,
      "collection_uid",
    );
    return {
      user_id: userId,
      owned_collection_ids: await this.userSettingsService.addOwnedCollection(
        userId,
        collectionUid,
      ),
    };
  }

  @Delete(":userId/:collectionUid")
  async remove(
    @Param("userId") userId: string,
    @Param("collectionUid") collectionUid: string,
  ) {
    const id = parseId(userId, "userId");
    return {
      user_id: id,
      owned_collection_ids:
        await this.userSettingsService.removeOwnedCollection(
          id,
          parseCollectionUid(collectionUid, "collectionUid"),
        ),
    };
  }
}

/** A user's id: Shutter's own row number, not a UID. */
function parseId(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new BadRequestException(`${field} must be a positive integer`);
  }
  return n;
}
