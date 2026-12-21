import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export const DEBUG_SECRET_SETTING = "DEBUG_SECRET";

@Injectable()
export class DebugSecretGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const secret = this.configService.get<string>(DEBUG_SECRET_SETTING);

    if (!secret) {
      throw new ForbiddenException(
        `Debug endpoints are disabled (${DEBUG_SECRET_SETTING} not configured)`,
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
