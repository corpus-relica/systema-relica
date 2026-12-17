import {
  Body,
  Controller,
  Post,
  UnauthorizedException,
  UseInterceptors,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { ArrayNotEmpty, IsArray } from "class-validator";
import type { Uid } from "@relica/types";
import { IsUid } from "../shared/pipes";
import { EnvironmentManagementService } from "./environment-management.service";
import { User } from "../shared/decorators/user.decorator";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";

// UIDs are text (#32): a JSON number is a 400.
class UidDto {
  @IsUid()
  uid: Uid;
}

class UidsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsUid({ each: true })
  uids: Uid[];
}

/**
 * The agent's environment-management surface (#995, ADR-027).
 *
 * Separate from `EnvironmentController` — which does environment CRUD and is
 * unscoped — because every route here is collection-scoped and stamps the
 * change as the agent's. Mixing the two semantics in one file would leave a
 * reader unsure which applied to what.
 *
 * Environment management is not a graph write: it changes one user's working
 * set, which only that user sees and which they can already change by hand.
 * Hence no approval gate on anything here, `clear` included.
 */
@ApiTags("Environment")
@Controller("environment")
@UseInterceptors(CollectionScopeInterceptor)
export class EnvironmentManagementController {
  constructor(private readonly service: EnvironmentManagementService) {}

  private auth(user: AuthenticatedRequest["user"]): {
    userId: string;
    visibleCollections: Uid[];
  } {
    if (!user?.userId) {
      throw new UnauthorizedException("Authentication required");
    }
    // Default-deny: an empty scope means nothing is visible, never everything.
    // The interceptor resolves this from the JWT server-side, so it is never
    // something the caller asserts.
    return {
      userId: user.userId,
      visibleCollections: user.visibleCollections ?? [],
    };
  }

  @Post("load-entity")
  @ApiOperation({ summary: "Load an entity into the user's environment" })
  @ApiBearerAuth()
  async loadEntity(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: UidDto,
  ) {
    const { userId, visibleCollections } = this.auth(user);
    return this.service.loadEntity(userId, body.uid, visibleCollections);
  }

  @Post("load-entities")
  @ApiOperation({
    summary: "Load several entities into the user's environment",
  })
  @ApiBearerAuth()
  async loadEntities(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: UidsDto,
  ) {
    const { userId, visibleCollections } = this.auth(user);
    return this.service.loadEntities(userId, body.uids, visibleCollections);
  }

  @Post("load-all-related-facts")
  @ApiOperation({
    summary: "Load every fact relating an entity into the environment",
  })
  @ApiBearerAuth()
  async loadAllRelatedFacts(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: UidDto,
  ) {
    const { userId, visibleCollections } = this.auth(user);
    return this.service.loadAllRelatedFacts(
      userId,
      body.uid,
      visibleCollections,
    );
  }

  @Post("load-subtypes-cone")
  @ApiOperation({ summary: "Load a kind's whole subtype cone" })
  @ApiBearerAuth()
  async loadSubtypesCone(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: UidDto,
  ) {
    const { userId, visibleCollections } = this.auth(user);
    return this.service.loadSubtypesCone(userId, body.uid, visibleCollections);
  }

  @Post("unload-entity")
  @ApiOperation({ summary: "Remove an entity from the user's environment" })
  @ApiBearerAuth()
  async unloadEntity(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: UidDto,
  ) {
    const { userId } = this.auth(user);
    return this.service.unloadEntity(userId, body.uid);
  }

  @Post("unload-entities")
  @ApiOperation({ summary: "Remove several entities from the environment" })
  @ApiBearerAuth()
  async unloadEntities(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: UidsDto,
  ) {
    const { userId } = this.auth(user);
    return this.service.unloadEntities(userId, body.uids);
  }

  @Post("select-entity")
  @ApiOperation({ summary: "Move the user's selection to an entity" })
  @ApiBearerAuth()
  async selectEntity(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: UidDto,
  ) {
    const { userId, visibleCollections } = this.auth(user);
    return this.service.selectEntity(userId, body.uid, visibleCollections);
  }

  @Post("select-fact")
  @ApiOperation({ summary: "Move the user's selection to a fact" })
  @ApiBearerAuth()
  async selectFact(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: UidDto,
  ) {
    const { userId, visibleCollections } = this.auth(user);
    return this.service.selectFact(userId, body.uid, visibleCollections);
  }

  @Post("clear")
  @ApiOperation({ summary: "Empty the user's environment" })
  @ApiBearerAuth()
  async clearEnvironment(@User() user: AuthenticatedRequest["user"]) {
    const { userId } = this.auth(user);
    return this.service.clearEnvironment(userId);
  }
}
