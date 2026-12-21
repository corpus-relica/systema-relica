import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "./auth.guard";
import { InternalServiceGuard } from "./internal-service.guard";
import { AuthService, LoginDto, MintScopedTokenDto } from "./auth.service";
import { Public } from "./auth.decorator";
import { CLIENT_ADDRESS_HEADER, clientAddressOf } from "./client-address";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";

@ApiTags("Authentication")
@Controller()
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post("api/login")
  @ApiOperation({ summary: "User login" })
  signIn(@Body() loginDto: LoginDto, @Request() req) {
    return this.authService.signIn(
      loginDto,
      clientAddressOf(req.ip, req.headers?.[CLIENT_ADDRESS_HEADER]),
    );
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post("api/guest-auth")
  @ApiOperation({ summary: "Guest authentication for setup" })
  guestAuth() {
    return this.authService.createGuestToken();
  }

  @UseGuards(AuthGuard)
  @Post("auth/validate")
  @ApiOperation({ summary: "Validate JWT token" })
  @ApiBearerAuth()
  validateToken(@Request() req) {
    return {
      valid: true,
      user: req.user,
    };
  }

  @UseGuards(AuthGuard)
  @Get("auth/profile")
  @ApiOperation({ summary: "Get user profile" })
  @ApiBearerAuth()
  getProfile(@Request() req) {
    return this.authService.getProfile(req.user.userId);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post("auth/refresh")
  @ApiOperation({ summary: "Refresh access token using refresh token" })
  async refresh(@Body() body: { refresh_token: string }) {
    return this.authService.refreshAccessToken(body.refresh_token);
  }

  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post("auth/logout")
  @ApiOperation({ summary: "Logout — revoke refresh token(s)" })
  @ApiBearerAuth()
  async logout(@Request() req, @Body() body: { refresh_token?: string }) {
    if (body.refresh_token) {
      await this.authService.revokeRefreshToken(body.refresh_token);
    } else {
      await this.authService.revokeAllUserTokens(req.user.userId);
    }
    return { success: true, message: "Logged out" };
  }

  @Public()
  @UseGuards(InternalServiceGuard)
  @HttpCode(HttpStatus.OK)
  @Post("auth/mint-scoped-token")
  @ApiOperation({
    summary: "Mint enriched scoped JWT (internal service use only)",
  })
  mintScopedToken(@Body() payload: MintScopedTokenDto) {
    return this.authService.mintScopedToken(payload);
  }

  @Public()
  @Get("health")
  @ApiOperation({ summary: "Health check" })
  healthCheck() {
    return {
      status: "healthy",
      service: "shutter",
      timestamp: new Date().toISOString(),
    };
  }
}
