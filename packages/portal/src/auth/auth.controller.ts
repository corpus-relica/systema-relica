import {
  BadRequestException,
  Controller,
  Post,
  Body,
  UnauthorizedException,
  Headers,
  HttpException,
  HttpStatus,
  Req,
  Res,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
} from "@nestjs/swagger";
import { AuthService } from "./auth.service";
import { User } from "../shared/decorators/user.decorator";
import { Public } from "../shared/decorators/public.decorator";
import { clientAddressOf } from "../shared/client-address";
import { SignInLimitedError } from "../shared/services/shutter-rest-client.service";

class LoginDto {
  username: string;
  password: string;
}

class SwitchEnvironmentDto {
  environmentId: string;
  refresh_token?: string;
}

@ApiTags("Authentication")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("login")
  @Public()
  @ApiOperation({
    summary: "User login - Get access token for API authentication",
  })
  @ApiBody({
    type: LoginDto,
    description: "Login credentials (use email as username)",
    examples: {
      example1: {
        summary: "Sample login",
        value: {
          username: "user@example.com",
          password: "your-password",
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: "Login successful - Returns access_token",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean", example: true },
        access_token: {
          type: "string",
          description: "JWT access token - Copy this to the Authorize button",
        },
        token_type: {
          type: "string",
          example: "Bearer",
          description: "Token type (always Bearer)",
        },
        user: {
          type: "object",
          properties: {
            id: { type: "number" },
            username: { type: "string" },
            email: { type: "string" },
            is_admin: { type: "boolean" },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: "Invalid credentials",
  })
  @ApiResponse({
    status: 429,
    description:
      "Too many failed sign-ins for this username; retryAfterSeconds and Retry-After say how long to wait",
  })
  async login(
    @Body() credentials: LoginDto,
    @Req() req,
    @Res({ passthrough: true }) res,
  ) {
    try {
      const result = await this.authService.authenticate(
        credentials.username,
        credentials.password,
        clientAddressOf(req.socket?.remoteAddress, req.headers?.["x-real-ip"]),
      );
      return {
        success: true,
        ...result,
      };
    } catch (error) {
      if (error instanceof SignInLimitedError) {
        res.setHeader("Retry-After", String(error.retryAfterSeconds));
        throw new HttpException(
          {
            success: false,
            message: error.message,
            retryAfterSeconds: error.retryAfterSeconds,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new UnauthorizedException("Invalid credentials");
    }
  }

  @Post("guest")
  @Public()
  @ApiOperation({ summary: "Get guest token for setup flow" })
  @ApiResponse({
    status: 200,
    description: "Guest token retrieved successfully",
  })
  async getGuestToken() {
    try {
      const result = await this.authService.getGuestToken();
      return {
        success: true,
        ...result,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Failed to get guest token",
      };
    }
  }

  @Post("refresh")
  @Public()
  @ApiOperation({ summary: "Refresh access token using refresh token" })
  @ApiResponse({ status: 200, description: "Token refreshed successfully" })
  @ApiResponse({ status: 401, description: "Invalid or expired refresh token" })
  async refresh(@Body() body: { refresh_token: string }) {
    try {
      const result = await this.authService.refreshToken(body.refresh_token);
      return {
        success: true,
        ...result,
      };
    } catch (error) {
      throw new UnauthorizedException(error.message || "Token refresh failed");
    }
  }

  @Post("switch-environment")
  @ApiOperation({
    summary:
      "Switch active environment and return a newly minted scoped access token",
  })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "Environment switched and new scoped token issued",
  })
  @ApiResponse({
    status: 400,
    description: "Invalid switch-environment payload",
  })
  @ApiResponse({
    status: 401,
    description: "Invalid or missing token",
  })
  @ApiResponse({
    status: 403,
    description: "Requested environment is not accessible",
  })
  async switchEnvironment(
    @Headers("authorization") authHeader: string,
    @Body() body: SwitchEnvironmentDto,
  ) {
    const accessToken = authHeader?.replace("Bearer ", "");
    if (!accessToken) {
      throw new UnauthorizedException("No token provided");
    }

    if (!body?.environmentId?.trim()) {
      throw new BadRequestException("environmentId is required");
    }

    const result = await this.authService.switchEnvironment(
      accessToken,
      body.environmentId,
      body.refresh_token,
    );
    return {
      success: true,
      ...result,
    };
  }

  @Post("logout")
  @ApiOperation({
    summary:
      "User logout — access JWT required in bearer; revokes refresh token(s)",
  })
  @ApiBearerAuth()
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        refresh_token: {
          type: "string",
          description:
            "Optional refresh token to revoke a specific session. If omitted, all user refresh tokens are revoked.",
        },
      },
    },
  })
  @ApiResponse({ status: 200, description: "Logout successful" })
  @ApiResponse({
    status: 401,
    description:
      "Unauthorized: missing/invalid token or wrong token type in Authorization bearer",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean", example: false },
        code: { type: "string", example: "invalid_token_type" },
        message: {
          type: "string",
          example: "Access token required in Authorization bearer",
        },
      },
    },
  })
  async logout(
    @Headers("authorization") authHeader: string,
    @Body() body: { refresh_token?: string },
  ) {
    const accessToken = authHeader?.replace("Bearer ", "");
    const result = await this.authService.logout(
      accessToken,
      body.refresh_token,
    );
    return {
      success: true,
      ...result,
    };
  }

  @Post("websocket")
  @ApiOperation({ summary: "Authenticate for WebSocket connections" })
  @ApiBearerAuth()
  @ApiResponse({
    status: 200,
    description: "WebSocket authentication successful",
  })
  async authenticateWebSocket(
    @User() user: any,
    @Headers("authorization") authHeader: string,
  ) {
    try {
      const token = authHeader?.replace("Bearer ", "");
      if (!token) {
        throw new UnauthorizedException("No token provided");
      }

      const validationResult = await this.authService.validateToken(token);
      if (!validationResult.valid) {
        throw new UnauthorizedException(
          validationResult.error || "Invalid token",
        );
      }

      const socketToken = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      return {
        success: true,
        token: socketToken,
        userId: validationResult.user?.userId,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || "Invalid JWT token",
      };
    }
  }
}
