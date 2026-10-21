import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

/** Making an account calls Archivist and Aperture, so allow it a while. */
const FIRST_ADMIN_TIMEOUT_MS = 60_000;

export interface AdminCredentials {
  username: string;
  email: string;
  password: string;
}

/**
 * Prism's one call to Shutter (#1382): setup's admin is made by Shutter, like
 * any other account, through its loopback-only first-admin route. Prism and
 * Shutter run on the same machine (SHUTTER_HOST/SHUTTER_PORT, as Portal).
 */
@Injectable()
export class ShutterClient {
  private readonly baseUrl: string;

  constructor(configService: ConfigService) {
    const host = configService.get<string>("SHUTTER_HOST", "localhost");
    const port = configService.get<number>("SHUTTER_PORT", 3004);
    this.baseUrl = `http://${host}:${port}`;
  }

  /**
   * Makes setup's admin, with a person and an owned default. Throws with
   * Shutter's reason when it refuses, or when it doesn't answer.
   */
  async createFirstAdmin(
    credentials: AdminCredentials,
  ): Promise<{ id: number; username: string }> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/internal/first-admin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
        signal: AbortSignal.timeout(FIRST_ADMIN_TIMEOUT_MS),
      });
    } catch (error) {
      throw new Error(`Shutter didn't answer: ${error.message}`);
    }

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = Array.isArray(body?.message)
        ? body.message.join("; ")
        : body?.message || response.statusText;
      throw new Error(`Shutter refused setup's admin: ${reason}`);
    }
    return body;
  }
}
