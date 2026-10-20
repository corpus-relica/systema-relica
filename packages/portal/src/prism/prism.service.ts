import { ForbiddenException, Injectable, Logger } from "@nestjs/common";
import {
  PrismWebSocketClientService,
  SETUP_COMPLETE_MESSAGE,
} from "../shared/services/prism-websocket-client.service";

@Injectable()
export class PrismService {
  private readonly logger = new Logger(PrismService.name);

  constructor(private readonly prismClient: PrismWebSocketClientService) {}

  async getSetupStatus() {
    try {
      return await this.prismClient.getSetupStatus();
    } catch (error) {
      this.logger.error("Failed to get setup status:", error);
      throw error;
    }
  }

  /**
   * Setup actions answer only while setup isn't complete (#1381), as on
   * Portal's WebSocket. Throws when Prism can't say.
   */
  private async requireSetupOpen(): Promise<void> {
    if (await this.prismClient.isSetupComplete()) {
      throw new ForbiddenException(SETUP_COMPLETE_MESSAGE);
    }
  }

  async startSetup() {
    await this.requireSetupOpen();
    try {
      return await this.prismClient.startSetup();
    } catch (error) {
      this.logger.error("Failed to start setup:", error);
      throw error;
    }
  }

  async createUser(userData: {
    username: string;
    email: string;
    password: string;
  }) {
    await this.requireSetupOpen();
    try {
      return await this.prismClient.createUser(userData);
    } catch (error) {
      this.logger.error("Failed to create user:", error);
      throw error;
    }
  }

  async importData(importData: { dataSource: string; options?: any }) {
    await this.requireSetupOpen();
    try {
      return await this.prismClient.importData(importData);
    } catch (error) {
      this.logger.error("Failed to import data:", error);
      throw error;
    }
  }
}
