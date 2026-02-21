import { Controller, Get } from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from "@nestjs/swagger";
import { EnvironmentService } from "./environment.service";
import { User } from "../shared/decorators/user.decorator";

@ApiTags("Environment")
@Controller("environment")
export class EnvironmentController {
  constructor(private readonly environmentService: EnvironmentService) {}

  @Get("retrieve")
  @ApiOperation({ summary: "Retrieve environment for authenticated user" })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "Environment retrieved successfully",
  })
  async retrieveEnvironment(@User() user: any) {
    try {
      if (!user?.userId) {
        return {
          success: false,
          error: "Authentication required",
        };
      }

      const result = await this.environmentService.getEnvironment(
        user.userId.toString(),
      );

      return result;
    } catch (error) {
      return {
        success: false,
        error: error.message || "Environment not found",
      };
    }
  }
}
