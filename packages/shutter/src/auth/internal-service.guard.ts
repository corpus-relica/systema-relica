import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { isLoopbackAddress } from "./client-address";

@Injectable()
export class InternalServiceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();

    if (!isLoopbackAddress(request.ip)) {
      throw new UnauthorizedException(
        "This endpoint is restricted to internal service calls",
      );
    }

    return true;
  }
}
