import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseInterceptors,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { COLLECTION_REFERENCED_MESSAGE } from "@relica/websocket-contracts";
import { User } from "../shared/decorators/user.decorator";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";
import { DENIAL_MESSAGES } from "../shared/services/collection-scope.service";
import {
  CollectionCaller,
  CollectionCallerRefusal,
  CollectionsService,
} from "../shared/services/collections.service";

/**
 * Collections the caller owns (#1288), at /api/collections: create one, see what dropping it
 * would leave dangling, empty it, drop it. Archivist decides who may do
 * what; the scope is read per request (CollectionScopeInterceptor), so a
 * collection created a moment ago is usable at once.
 */
@ApiTags("Collections")
@ApiBearerAuth()
// Under /api: nginx already forwards /api to Portal, while /collections is a
// Viewfinder page that must stay with the SPA
@Controller("api/collections")
@UseInterceptors(CollectionScopeInterceptor)
export class CollectionsController {
  constructor(private readonly collectionsService: CollectionsService) {}

  @Post()
  @ApiOperation({ summary: "Create a collection the caller owns (private)" })
  @ApiBody({
    schema: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string" },
        description: { type: "string" },
      },
    },
  })
  @ApiResponse({ status: 201, description: "{ success, data: { uid, name } }" })
  async create(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: { name?: string; description?: string },
  ) {
    return answer(() =>
      this.collectionsService.create(callerOf(user), {
        name: body?.name as string,
        description: body?.description,
      }),
    );
  }

  @Get(":uid/references")
  @ApiOperation({
    summary:
      "Facts in other collections that use things defined only in this one",
  })
  async references(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
  ) {
    return answer(() =>
      this.collectionsService.references(callerOf(user), uid),
    );
  }

  @Post(":uid/empty")
  @ApiOperation({ summary: "Delete a collection's facts, keep the collection" })
  @ApiQuery({
    name: "confirmReferences",
    required: false,
    description:
      "Empty even though facts in other collections use things defined in it",
  })
  @ApiResponse({ status: 409, description: "Still referenced; not confirmed" })
  async empty(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
    @Query("confirmReferences") confirmReferences?: string,
  ) {
    return answer(() =>
      this.collectionsService.empty(
        callerOf(user),
        uid,
        confirmReferences === "true",
      ),
    );
  }

  @Delete(":uid")
  @ApiOperation({
    summary: "Delete a collection the caller owns, and its facts",
  })
  @ApiQuery({
    name: "confirmReferences",
    required: false,
    description:
      "Delete even though facts in other collections use things defined in it",
  })
  @ApiResponse({ status: 409, description: "Still referenced; not confirmed" })
  async drop(
    @User() user: AuthenticatedRequest["user"],
    @Param("uid", ParseIntPipe) uid: number,
    @Query("confirmReferences") confirmReferences?: string,
  ) {
    return answer(() =>
      this.collectionsService.drop(
        callerOf(user),
        uid,
        confirmReferences === "true",
      ),
    );
  }
}

function callerOf(user: AuthenticatedRequest["user"]): CollectionCaller {
  return user ?? { userId: "" };
}

/** `{success: true, data}`, or the refusal as an HTTP status. */
async function answer<T>(call: () => Promise<T>) {
  try {
    return { success: true, data: await call() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      error instanceof CollectionCallerRefusal ||
      DENIAL_MESSAGES.includes(message)
    ) {
      throw new ForbiddenException(message);
    }
    if (message === COLLECTION_REFERENCED_MESSAGE) {
      throw new HttpException(message, HttpStatus.CONFLICT);
    }
    if (/not found/i.test(message)) {
      throw new HttpException(message, HttpStatus.NOT_FOUND);
    }
    if (/required|must be/i.test(message)) {
      throw new HttpException(message, HttpStatus.BAD_REQUEST);
    }
    throw new HttpException(message, HttpStatus.UNPROCESSABLE_ENTITY);
  }
}
