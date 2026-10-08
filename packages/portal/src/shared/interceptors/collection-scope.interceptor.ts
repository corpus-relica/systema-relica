import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UnauthorizedException,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { AuthenticatedRequest } from "../middleware/auth.middleware";
import { CollectionScopeService } from "../services/collection-scope.service";

@Injectable()
export class CollectionScopeInterceptor implements NestInterceptor {
  constructor(
    private readonly collectionScopeService: CollectionScopeService,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const jwt = request.user?.jwt;

    if (!jwt) {
      throw new UnauthorizedException("Authenticated JWT is required");
    }

    const { visibleCollections, defaultCollectionId, ownedCollections } =
      await this.collectionScopeService.resolveForJwt(jwt);

    request.user = {
      ...request.user,
      visibleCollections,
      defaultCollectionId,
      ownedCollections,
    };

    return next.handle();
  }
}
