import { Injectable, UnauthorizedException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import * as bcrypt from "bcrypt";
import * as crypto from "crypto";
import { AccessToken } from "../entities/access-token.entity";

export interface CreateTokenDto {
  name: string;
  userId: number;
}

export interface TokenResponse {
  token: string;
  tokenInfo: {
    id: number;
    name: string;
    createdAt: Date;
  };
}

export interface TokenListItem {
  id: number;
  name: string;
  createdAt: Date;
  lastUsedAt?: Date;
}

@Injectable()
export class TokensService {
  constructor(
    @InjectRepository(AccessToken)
    private accessTokenRepository: Repository<AccessToken>,
  ) {}

  async createToken(createTokenDto: CreateTokenDto): Promise<TokenResponse> {
    // Generate a secure random token with srt_ prefix
    const rawToken = `srt_${crypto.randomBytes(32).toString("hex")}`;

    // Hash the token for storage
    const tokenHash = await bcrypt.hash(rawToken, 10);

    // Create and save the token entity
    const accessToken = this.accessTokenRepository.create({
      userId: createTokenDto.userId,
      name: createTokenDto.name,
      tokenHash,
    });

    const savedToken = await this.accessTokenRepository.save(accessToken);

    return {
      token: rawToken,
      tokenInfo: {
        id: savedToken.id,
        name: savedToken.name,
        createdAt: savedToken.createdAt,
      },
    };
  }

  async listTokens(userId: number): Promise<TokenListItem[]> {
    const tokens = await this.accessTokenRepository.find({
      where: { userId, isActive: true },
      order: { createdAt: "DESC" },
    });

    return tokens.map((token) => ({
      id: token.id,
      name: token.name,
      createdAt: token.createdAt,
    }));
  }

  async revokeToken(tokenId: number, userId: number): Promise<void> {
    const result = await this.accessTokenRepository.update(
      { id: tokenId, userId },
      { isActive: false },
    );

    if (result.affected === 0) {
      throw new UnauthorizedException("Token not found or unauthorized");
    }
  }

  async validateToken(
    token: string,
  ): Promise<{
    valid: boolean;
    userId?: number;
    tokenId?: number;
    username?: string;
  }> {
    if (!token.startsWith("srt_")) {
      return { valid: false };
    }

    // Get all active tokens (we'll need to check each one since we're using bcrypt)
    const activeTokens = await this.accessTokenRepository.find({
      where: { isActive: true },
      relations: ["user"],
    });

    for (const accessToken of activeTokens) {
      const isValid = await bcrypt.compare(token, accessToken.tokenHash);
      if (isValid) {
        return {
          valid: true,
          userId: accessToken.userId,
          tokenId: accessToken.id,
          // Stamped as the author of the token holder's facts (#1102)
          username: accessToken.user?.username,
        };
      }
    }

    return { valid: false };
  }
}
