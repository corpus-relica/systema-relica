import { Injectable } from "@nestjs/common";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";

@Injectable()
export class AuthService {
  constructor(private readonly shutterClient: ShutterRestClientService) {}

  async authenticate(username: string, password: string) {
    return this.shutterClient.authenticate(username, password);
  }

  async getGuestToken() {
    return this.shutterClient.getGuestToken();
  }

  async validateToken(token: string) {
    return this.shutterClient.validateToken(token);
  }

  async refreshToken(refreshToken: string) {
    return this.shutterClient.refreshToken(refreshToken);
  }

  async logout(accessToken: string, refreshToken?: string) {
    return this.shutterClient.logout(accessToken, refreshToken);
  }
}
