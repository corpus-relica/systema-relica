import { Body, Controller, Get, Put } from "@nestjs/common";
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

type SettingsChange = {
  default_collection_id?: unknown;
  active_environment_id?: unknown;
};

/**
 * The signed-in user's settings, at /api/user-settings. Portal checks the
 * session and calls Shutter with the caller's own JWT; Shutter decides (a
 * default must be a collection the user owns) and its answer and status come
 * back as they are.
 */
@ApiTags("User settings")
@ApiBearerAuth()
@Controller("api/user-settings")
@ApiResponse({
  status: 403,
  description:
    "A guest session, a session signed in with an API token, or a default the user doesn't own",
})
export class UserSettingsController {
  constructor(private readonly shutter: ShutterRestClientService) {}

  @Get()
  @ApiOperation({ summary: "The signed-in user's settings" })
  @ApiResponse({
    status: 200,
    description:
      "{ default_collection_id, active_environment_id, person_uid, owned_collection_ids }",
  })
  async get(@User() user: AuthenticatedRequest["user"]) {
    return this.shutter.userSettingsOf(userSessionJwt(user));
  }

  @Put()
  @ApiOperation({ summary: "Change the signed-in user's settings" })
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        default_collection_id: {
          type: "string",
          nullable: true,
          description: "A collection the user owns, as UID text",
        },
        active_environment_id: { type: "string" },
      },
    },
  })
  @ApiResponse({ status: 200, description: "{ message, settings }" })
  @ApiResponse({ status: 400, description: "A collection UID that isn't text" })
  async put(
    @User() user: AuthenticatedRequest["user"],
    @Body() body: SettingsChange,
  ) {
    return this.shutter.putUserSettings(
      userSessionJwt(user),
      changeOf(body ?? {}),
    );
  }
}

function changeOf(body: SettingsChange): SettingsChange {
  const change: SettingsChange = {};
  if (body.default_collection_id !== undefined) {
    change.default_collection_id = body.default_collection_id;
  }
  if (body.active_environment_id !== undefined) {
    change.active_environment_id = body.active_environment_id;
  }
  return change;
}
