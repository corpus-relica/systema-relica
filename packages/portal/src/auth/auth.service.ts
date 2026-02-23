import { Injectable } from "@nestjs/common";
import { ScopedTokenService } from "../shared/services/scoped-token.service";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";

@Injectable()
export class AuthService {
  constructor(
    private readonly shutterClient: ShutterRestClientService,
    private readonly scopedTokenService: ScopedTokenService,
  ) {}

  async authenticate(username: string, password: string) {
    const result = await this.shutterClient.authenticate(username, password);
    return this.scopedTokenService.enrichAuthResponse(result);
  }

  async getGuestToken() {
    return this.shutterClient.getGuestToken();
  }

  async validateToken(token: string) {
    return this.shutterClient.validateToken(token);
  }

  async refreshToken(refreshToken: string) {
    const result = await this.shutterClient.refreshToken(refreshToken);
    return this.scopedTokenService.enrichAuthResponse(result);
  }

  async logout(accessToken: string, refreshToken?: string) {
    return this.shutterClient.logout(accessToken, refreshToken);
  }
}
