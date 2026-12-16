import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { User } from "../shared/decorators/user.decorator";
import { AuthenticatedRequest } from "../shared/middleware/auth.middleware";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";
import { userSessionJwt } from "../shared/user-session";

/**
 * The signed-in user's API tokens (`srt_…`), at /api/tokens. Portal checks
 * the session and calls Shutter with the caller's own JWT; Shutter's answer
 * and status come back as they are.
 */
@ApiTags("API Tokens")
@ApiBearerAuth()
@Controller("api/tokens")
@ApiResponse({
  status: 403,
  description: "A guest session, or a session signed in with an API token",
})
export class TokensController {
  constructor(private readonly shutter: ShutterRestClientService) {}

  @Post("create")
  @ApiOperation({ summary: "Create an API token for the signed-in user" })
  @ApiBody({
    schema: {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" } },
    },
  })
  @ApiResponse({
    status: 201,
    description: "{ token, tokenInfo }: the token is shown only this once",
  })
  async create(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: { name?: unknown },
  ) {
    return this.shutter.createApiToken(userSessionJwt(user), body?.name);
  }

  @Get()
  @ApiOperation({ summary: "The signed-in user's active API tokens" })
  @ApiResponse({ status: 200, description: "{ tokens }" })
  async list(@User() user: AuthenticatedRequest["user"]) {
    return this.shutter.listApiTokens(userSessionJwt(user));
  }

  @Delete(":id")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Revoke one of the signed-in user's API tokens" })
  @ApiResponse({ status: 200, description: "{ message }" })
  async revoke(
    @User() user: AuthenticatedRequest["user"],
    @Param("id", ParseIntPipe) id: number,
  ) {
    return this.shutter.revokeApiToken(userSessionJwt(user), id);
  }
}
