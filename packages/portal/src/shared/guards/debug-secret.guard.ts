import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class DebugSecretGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    // VITE_ prefix so the same env var is available to both Portal (backend)
    // and Viewfinder (frontend, where Vite only exposes VITE_* vars).
    const secret = this.configService.get<string>("VITE_DEBUG_SECRET");

    if (!secret) {
      throw new ForbiddenException(
        "Debug endpoints are disabled (VITE_DEBUG_SECRET not configured)",
      );
    }

    const request = context.switchToHttp().getRequest();
    const header = request.headers["x-debug-secret"];

    if (header !== secret) {
      throw new ForbiddenException("Invalid debug secret");
    }

    return true;
  }
}
