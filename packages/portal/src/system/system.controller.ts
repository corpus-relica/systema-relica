import { Controller, Get, Post, UseGuards } from "@nestjs/common";
import { ApiTags, ApiOperation, ApiResponse, ApiHeader } from "@nestjs/swagger";
import { Public } from "../shared/decorators/public.decorator";
import { DebugSecretGuard } from "../shared/guards/debug-secret.guard";
import { SystemService } from "./system.service";

@ApiTags("System")
@Controller()
export class SystemController {
  constructor(private readonly systemService: SystemService) {}

  @Get("health")
  @Public()
  @ApiOperation({ summary: "Health check endpoint" })
  @ApiResponse({ status: 200, description: "Service is healthy" })
  getHealth(): string {
    return "healthy";
  }

  @Post("api/prism/debug/reset-system")
  @Public()
  @UseGuards(DebugSecretGuard)
  @ApiOperation({ summary: "!! Completely reset the system !!" })
  @ApiHeader({ name: "x-debug-secret", required: true })
  @ApiResponse({ status: 200, description: "Successfully reset system" })
  @ApiResponse({ status: 403, description: "Missing or invalid debug secret" })
  async resetSystem() {
    try {
      console.log("🚨 Resetting system via Portal → Prism...");

      // Prism's answer: {success, message, errors?}, where errors names each
      // step that failed (#1383).
      const result = await this.systemService.resetSystem();

      if (!result.success) {
        return {
          success: false,
          error: result.message || "Failed to reset system",
          errors: result.errors,
        };
      }

      return {
        success: true,
        result,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to reset system",
      };
    }
  }
}
