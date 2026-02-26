import { Body, Controller, Delete, Get, Param, Post } from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from "@nestjs/swagger";
import { IsNotEmpty, IsString } from "class-validator";
import { EnvironmentService } from "./environment.service";
import { User } from "../shared/decorators/user.decorator";

class CreateEnvironmentDto {
  @IsString()
  @IsNotEmpty()
  name: string;
}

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

  @Post("create")
  @ApiOperation({ summary: "Create a new environment for authenticated user" })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "Environment created successfully",
  })
  async createEnvironment(
    @User() user: any,
    @Body() body: CreateEnvironmentDto,
  ) {
    try {
      if (!user?.userId) {
        return {
          success: false,
          error: "Authentication required",
        };
      }

      const result = await this.environmentService.createEnvironment(
        user.userId.toString(),
        body.name,
      );

      return result;
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to create environment",
      };
    }
  }

  @Delete(":environmentId")
  @ApiOperation({ summary: "Delete an environment for authenticated user" })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "Environment deleted successfully",
  })
  async deleteEnvironment(
    @User() user: any,
    @Param("environmentId") environmentId: string,
  ) {
    try {
      if (!user?.userId) {
        return {
          success: false,
          error: "Authentication required",
        };
      }

      if (!environmentId?.trim()) {
        return {
          success: false,
          error: "environmentId is required",
        };
      }

      const result = await this.environmentService.deleteEnvironment(
        user.userId.toString(),
        environmentId,
      );

      return result;
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to delete environment",
      };
    }
  }
}
