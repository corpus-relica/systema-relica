import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  HttpStatus,
  HttpCode,
  UnauthorizedException,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiBearerAuth } from "@nestjs/swagger";
import { TokensService } from "./tokens.service";
import { AuthGuard } from "../auth/auth.guard";
import { Public } from "../auth/auth.decorator";

export class CreateTokenDto {
  name: string;
}

@ApiTags("API Tokens")
@Controller("api/tokens")
export class TokensController {
  constructor(private readonly tokensService: TokensService) {}

  @UseGuards(AuthGuard)
  @Post("create")
  @ApiOperation({ summary: "Create a new API token" })
  @ApiBearerAuth()
  async createToken(@Request() req, @Body() createTokenDto: CreateTokenDto) {
    const userId = req.user.userId;
    if (!userId) {
      throw new UnauthorizedException("User ID not found in token");
    }

    return this.tokensService.createToken({
      name: createTokenDto.name,
      userId,
    });
  }

  @UseGuards(AuthGuard)
  @Get()
  @ApiOperation({
    summary: "List all active tokens for the authenticated user",
  })
  @ApiBearerAuth()
  async listTokens(@Request() req) {
    const userId = req.user.userId;
    if (!userId) {
      throw new UnauthorizedException("User ID not found in token");
    }

    return {
      tokens: await this.tokensService.listTokens(userId),
    };
  }

  @UseGuards(AuthGuard)
  @Delete(":id")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Revoke an API token" })
  @ApiBearerAuth()
  async revokeToken(@Request() req, @Param("id") id: string) {
    const userId = req.user.userId;
    if (!userId) {
      throw new UnauthorizedException("User ID not found in token");
    }

    await this.tokensService.revokeToken(parseInt(id, 10), userId);
    return {
      message: "Token revoked successfully",
    };
  }

  @Public()
  @Post("validate-token")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Validate an API token (for internal service use)" })
  async validateToken(@Request() req) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return { valid: false };
    }

    const token = authHeader.substring(7);
    const validation = await this.tokensService.validateToken(token);

    if (!validation.valid) {
      return { valid: false };
    }

    return {
      valid: true,
      user_id: validation.userId,
      token_id: validation.tokenId,
      username: validation.username,
    };
  }
}
